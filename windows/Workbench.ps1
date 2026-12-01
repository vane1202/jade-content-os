param([ValidateSet('start','stop','check','backup','import')][string]$Action='start',[string]$BackupFile,[switch]$NoBrowser,[switch]$NoPause)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $MyInvocation.MyCommand.Path
$node=Join-Path $root 'runtime\node.exe'
$server=Join-Path $root 'scripts\local-server.mjs'
$helper=Join-Path $root 'scripts\portable-data.mjs'
$url='http://127.0.0.1:4318/'
function WorkbenchProcess {
 $connections=@(Get-NetTCPConnection -LocalPort 4318 -State Listen -ErrorAction SilentlyContinue)
 if(!$connections.Count){return $null}
 $owner=Get-CimInstance Win32_Process -Filter "ProcessId=$($connections[0].OwningProcess)"
 if(!$owner -or $owner.ExecutablePath -ne $node -or !$owner.CommandLine.Contains($server)){throw 'Port 4318 is used by another application or workbench folder. Close that instance first.'}
 return $owner
}
try {
 if(!(Test-Path -LiteralPath $node)){throw 'Bundled runtime missing. Extract the whole ZIP first.'}
 if($Action -eq 'check'){
  Write-Host "Workbench: $root"
  & $node --version
  if($LASTEXITCODE){throw 'Node runtime check failed (Windows x64 required).'}
  foreach($entry in @('scripts\local-server.mjs','node_modules\opencc-js\dist\umd\t2cn.js','local-data\workspace.json')){if(!(Test-Path -LiteralPath (Join-Path $root $entry))){throw "Missing file: $entry"}}
  $probe=Join-Path $root 'local-data\.write-test';[IO.File]::WriteAllText($probe,'test');Remove-Item -LiteralPath $probe
  $codexRoot=Join-Path $env:LOCALAPPDATA 'OpenAI\Codex\bin'
  Write-Host "Codex installed: $(Test-Path -LiteralPath $codexRoot) (sign in separately)"
  $chrome=@('C:\Program Files\Google\Chrome\Application\chrome.exe','C:\Program Files (x86)\Google\Chrome\Application\chrome.exe') | Where-Object {Test-Path -LiteralPath $_}
  Write-Host "Chrome installed: $([bool]$chrome)"
  Write-Host "Agent-Reach installed: $(Test-Path -LiteralPath (Join-Path $env:USERPROFILE '.agent-reach-venv\Scripts\agent-reach.exe'))"
  Write-Host "OpenCLI installed: $(Test-Path -LiteralPath (Join-Path $env:USERPROFILE '.agent-reach\tools\npm\node_modules\@jackwener\opencli\dist\src\main.js'))"
  Write-Host "Source search installed: $(Test-Path -LiteralPath (Join-Path $env:USERPROFILE '.agent-reach\tools\npm\node_modules\mcporter\dist\cli.js'))"
  $null=WorkbenchProcess
  Write-Host 'Core files and write access: OK. See usage notes for optional tools and material report.'
  if(!$NoPause){Read-Host 'Press Enter to close'};exit 0
 }
 $process=WorkbenchProcess
 if($Action -eq 'stop'){
  if($process){Stop-Process -Id $process.ProcessId;Write-Host 'Workbench stopped.'}else{Write-Host 'Workbench is not running.'}
  exit 0
 }
 if($Action -eq 'backup'){
  & $node $helper export
  if($LASTEXITCODE){throw 'Backup failed.'}
  Write-Host 'Records and settings backed up. Media files stay in assets; copy the whole folder for migration.'
  if(!$NoPause){Read-Host 'Press Enter to close'};exit 0
 }
 if($Action -eq 'import'){
  if($process){throw 'Stop the workbench before importing data.'}
  if(!$BackupFile){Add-Type -AssemblyName System.Windows.Forms;$dialog=New-Object System.Windows.Forms.OpenFileDialog;$dialog.Filter='Workbench data backup (*.json)|*.json';if($dialog.ShowDialog() -ne 'OK'){exit 0};$BackupFile=$dialog.FileName}
  & $node $helper import $BackupFile
  if($LASTEXITCODE){throw 'Import failed. See message above.'}
  Write-Host 'Data imported. Start the workbench to continue.'
  if(!$NoPause){Read-Host 'Press Enter to close'};exit 0
 }
 if(!$process){
  & $node $helper relocate
  if($LASTEXITCODE){throw 'Material path update failed.'}
  $logs=Join-Path $root 'logs';[IO.Directory]::CreateDirectory($logs) | Out-Null
  $process=Start-Process -FilePath $node -ArgumentList ('"'+$server+'"') -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput (Join-Path $logs 'server.log') -RedirectStandardError (Join-Path $logs 'server.err.log') -PassThru
  $ready=$false
  for($attempt=0;$attempt -lt 30;$attempt++){
   Start-Sleep -Milliseconds 300
   if($process.HasExited){throw 'Startup failed. See logs\server.err.log.'}
   try{$response=Invoke-WebRequest -Uri ($url+'api/items') -UseBasicParsing -TimeoutSec 2;if($response.StatusCode -eq 200){$ready=$true;break}}catch{}
  }
  if(!$ready){throw 'Startup timed out. See logs\server.err.log.'}
 }
 Write-Host "Workbench ready: $url"
 if(!$NoBrowser){Start-Process $url}
}catch{Write-Host $_.Exception.Message -ForegroundColor Red;exit 1}
