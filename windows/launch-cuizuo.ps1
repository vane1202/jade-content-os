param(
  [ValidateSet('start', 'stop', 'restart', 'status')][string]$Action = 'start',
  [switch]$NoBrowser,
  [switch]$NoGui
)

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$serverScript = Join-Path $repoRoot 'scripts\local-server.mjs'
$dataDir = Join-Path $repoRoot 'local-data'
$logDir = Join-Path $dataDir 'logs'
$outLog = Join-Path $logDir 'server.log'
$errLog = Join-Path $logDir 'server.err.log'
$launcherLog = Join-Path $logDir 'launcher.log'
$baseUrl = 'http://127.0.0.1:4318/'

[System.IO.Directory]::CreateDirectory($logDir) | Out-Null

function Write-LauncherLog {
  param([string]$Message)
  try {
    if (Test-Path -LiteralPath $launcherLog) {
      $fi = Get-Item -LiteralPath $launcherLog -ErrorAction SilentlyContinue
      if ($fi -and $fi.Length -gt 262144) {
        $prev = Join-Path $logDir 'launcher.prev.log'
        Move-Item -LiteralPath $launcherLog -Destination $prev -Force -ErrorAction SilentlyContinue
      }
    }
    $line = "[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
    [System.IO.File]::AppendAllText($launcherLog, $line + [Environment]::NewLine, (New-Object System.Text.UTF8Encoding($false)))
  } catch {
  }
}

function Show-LaunchError {
  param([string]$Message)
  Write-LauncherLog ("ERROR: " + $Message)
  if ($NoGui) {
    [Console]::Error.WriteLine($Message)
  } else {
    try {
      Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop
      [void][System.Windows.Forms.MessageBox]::Show(
        $Message,
        '翠作启动失败',
        [System.Windows.Forms.MessageBoxButtons]::OK,
        [System.Windows.Forms.MessageBoxIcon]::Error
      )
    } catch {
      [Console]::Error.WriteLine($Message)
    }
  }
}

function Resolve-NodeExecutable {
  $candidates = @(
    'D:\Codex\tools\node-runtime\node-v22.14.0-win-x64\node.exe',
    (Join-Path $repoRoot 'runtime\node.exe')
  )
  $cmdNode = Get-Command node -ErrorAction SilentlyContinue
  if ($cmdNode -and $cmdNode.Source) {
    $candidates += $cmdNode.Source
  }
  $resolved = $null
  foreach ($candidate in $candidates) {
    if ($candidate -and (Test-Path -LiteralPath $candidate -PathType Leaf)) {
      $resolved = (Resolve-Path -LiteralPath $candidate).Path
      break
    }
  }
  if (-not $resolved) {
    return $null
  }

  $nodeDir = Split-Path -Parent $resolved
  $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
  $parts = New-Object 'System.Collections.Generic.List[string]'

  $rawSources = @(
    $nodeDir,
    [Environment]::GetEnvironmentVariable('Path', 'User'),
    [Environment]::GetEnvironmentVariable('Path', 'Machine'),
    $env:PATH
  )
  foreach ($raw in $rawSources) {
    if ([string]::IsNullOrWhiteSpace($raw)) { continue }
    foreach ($entry in ($raw -split ';')) {
      $trimmed = $entry.Trim()
      if ([string]::IsNullOrWhiteSpace($trimmed)) { continue }
      if ($seen.Add($trimmed)) {
        [void]$parts.Add($trimmed)
      }
    }
  }
  $env:PATH = ($parts -join ';')
  return $resolved
}

function Invoke-LocalJsonGet {
  param(
    [string]$Url,
    [int]$TimeoutMs = 2000
  )
  $response = $null
  $reader = $null
  try {
    $req = [System.Net.HttpWebRequest]::Create($Url)
    $req.Method = 'GET'
    $req.Proxy = $null
    $req.Timeout = $TimeoutMs
    $req.ReadWriteTimeout = $TimeoutMs
    $req.KeepAlive = $false
    $response = [System.Net.HttpWebResponse]$req.GetResponse()
    if ([int]$response.StatusCode -ne 200) {
      return $null
    }
    $stream = $response.GetResponseStream()
    if (-not $stream) { return $null }
    $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::UTF8)
    $text = $reader.ReadToEnd()
    if ([string]::IsNullOrWhiteSpace($text)) { return $null }
    return ($text | ConvertFrom-Json)
  } catch {
    return $null
  } finally {
    if ($reader) { try { $reader.Dispose() } catch {} }
    if ($response) { try { $response.Close() } catch {} }
  }
}

function Test-CuizuoHealth {
  $status = Invoke-LocalJsonGet -Url ($baseUrl + 'api/local-status') -TimeoutMs 2000
  if (-not $status -or -not $status.storage) {
    return $false
  }
  try {
    $actualDir = [System.IO.Path]::GetFullPath([string]$status.storage).TrimEnd('\')
    $expectedDir = [System.IO.Path]::GetFullPath($dataDir).TrimEnd('\')
    if (-not ($actualDir -ieq $expectedDir)) {
      return $false
    }
  } catch {
    return $false
  }

  $charHealth = Invoke-LocalJsonGet -Url ($baseUrl + 'api/character-lab/health') -TimeoutMs 2000
  if (-not $charHealth -or $charHealth.ok -ne $true) {
    return $false
  }
  return $true
}

function Get-Port4318Owners {
  $owners = @()
  $connections = @(Get-NetTCPConnection -LocalPort 4318 -State Listen -ErrorAction SilentlyContinue)
  if (-not $connections.Count) {
    return $owners
  }
  $pids = $connections | ForEach-Object { [int]$_.OwningProcess } | Where-Object { $_ -gt 0 } | Select-Object -Unique
  foreach ($procId in $pids) {
    $procInfo = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $procId) -ErrorAction SilentlyContinue
    if ($procInfo) {
      $owners += $procInfo
    } else {
      $owners += [PSCustomObject]@{
        ProcessId = $procId
        Name = 'unknown'
        CommandLine = ''
      }
    }
  }
  return $owners
}

function Test-IsCuizuoProcess {
  param($Proc)
  if (-not $Proc) { return $false }
  if (-not ($Proc.Name -ieq 'node.exe')) { return $false }
  $cmdLine = [string]$Proc.CommandLine
  if ([string]::IsNullOrWhiteSpace($cmdLine)) { return $false }
  $cmdNorm = $cmdLine.Replace('/', '\')
  $serverNorm = ([string]$serverScript).Replace('/', '\')
  if ($cmdNorm.IndexOf($serverNorm, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
    return $true
  }
  if ($cmdNorm -match '(?i)(^|[\s"''`])scripts\\local-server\.mjs($|[\s"''`])') {
    return $true
  }
  return $false
}

function Stop-CuizuoProcesses {
  param([switch]$FailOnForeign)
  $owners = @(Get-Port4318Owners)
  if (-not $owners.Count) {
    return $true
  }
  $foreign = @($owners | Where-Object { -not (Test-IsCuizuoProcess $_) })
  if ($foreign.Count) {
    $details = ($foreign | ForEach-Object {
      $cmd = if ($_.CommandLine) { $_.CommandLine } else { '(无命令行信息)' }
      "进程: $($_.Name) (PID: $($_.ProcessId))`n命令: $cmd"
    }) -join "`n`n"
    $msg = "端口 4318 已被其他程序占用，翠作无法启动：`n`n$details`n`n请先关闭占用 4318 端口的程序后再重试。"
    if ($FailOnForeign) {
      Show-LaunchError $msg
    } else {
      Write-Warning $msg
    }
    return $false
  }

  foreach ($p in $owners) {
    Write-LauncherLog ("Stopping Cuizuo backend process PID=" + $p.ProcessId)
    Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
  }

  $freed = $false
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Milliseconds 150
    if (-not @(Get-Port4318Owners).Count) {
      $freed = $true
      break
    }
  }
  if (-not $freed) {
    $msg = '尝试停止旧的翠作后端进程后，端口 4318 仍未释放，请稍后重试。'
    if ($FailOnForeign) {
      Show-LaunchError $msg
    } else {
      Write-Warning $msg
    }
    return $false
  }
  return $true
}

function Rotate-ServerLogs {
  foreach ($pair in @(
    @($outLog, (Join-Path $logDir 'server.prev.log')),
    @($errLog, (Join-Path $logDir 'server.err.prev.log'))
  )) {
    $src = $pair[0]
    $dst = $pair[1]
    try {
      if (Test-Path -LiteralPath $src) {
        $fi = Get-Item -LiteralPath $src -ErrorAction SilentlyContinue
        if ($fi -and $fi.Length -gt 0) {
          Move-Item -LiteralPath $src -Destination $dst -Force -ErrorAction SilentlyContinue
        }
      }
    } catch {
    }
  }
}

function Read-LogTail {
  param([string]$Path, [int]$Lines = 12)
  try {
    if (Test-Path -LiteralPath $Path) {
      $tail = @(Get-Content -LiteralPath $Path -Tail $Lines -Encoding UTF8 -ErrorAction SilentlyContinue)
      return ($tail -join "`n").Trim()
    }
  } catch {
  }
  return ''
}

$mutex = New-Object System.Threading.Mutex($false, 'Local\JadeContentOS_CuizuoLauncher')
$mutexHeld = $false

function Release-LauncherMutex {
  if ($script:mutexHeld) {
    try { $script:mutex.ReleaseMutex() } catch {}
    $script:mutexHeld = $false
  }
}

try {
  try {
    $mutexHeld = $mutex.WaitOne(15000)
  } catch [System.Threading.AbandonedMutexException] {
    $mutexHeld = $true
  }

  if (-not $mutexHeld) {
    Show-LaunchError '另一个翠作启动器正在运行，等待超时。请稍后再试。'
    exit 1
  }

  if ($Action -eq 'status') {
    $healthy = Test-CuizuoHealth
    $owners = @(Get-Port4318Owners)
    $pidList = if ($owners.Count) { ($owners | ForEach-Object { "$($_.Name):$($_.ProcessId)" }) -join ', ' } else { 'none' }
    if ($healthy) {
      Write-Output ("Cuizuo backend: HEALTHY ($baseUrl, owners=$pidList)")
      exit 0
    } else {
      Write-Output ("Cuizuo backend: NOT HEALTHY (owners=$pidList)")
      exit 1
    }
  }

  if ($Action -eq 'stop') {
    $owners = @(Get-Port4318Owners)
    if (-not $owners.Count) {
      Write-LauncherLog 'Stop requested: backend is not running.'
      Write-Output '翠作后端未在运行。'
      exit 0
    }
    if (-not (Stop-CuizuoProcesses -FailOnForeign:$NoGui)) {
      exit 1
    }
    Write-Output '翠作后端已停止。'
    exit 0
  }

  if ($Action -eq 'restart') {
    Write-LauncherLog 'Restart requested.'
    $owners = @(Get-Port4318Owners)
    if ($owners.Count) {
      if (-not (Stop-CuizuoProcesses -FailOnForeign)) {
        exit 1
      }
    }
  }

  # Action -eq 'start' (or fell through from 'restart')
  if (Test-CuizuoHealth) {
    $owners = @(Get-Port4318Owners)
    $pidText = if ($owners.Count) { ($owners | ForEach-Object { $_.ProcessId }) -join ',' } else { 'unknown' }
    Write-LauncherLog ("Health check passed; reusing existing backend (PID=$pidText).")
    Release-LauncherMutex
    if (-not $NoBrowser) {
      Start-Process $baseUrl
    }
    exit 0
  }

  $existingOwners = @(Get-Port4318Owners)
  if ($existingOwners.Count) {
    Write-LauncherLog 'Port 4318 occupied while health check failed; inspecting owner.'
    if (-not (Stop-CuizuoProcesses -FailOnForeign)) {
      exit 1
    }
  }

  $nodeExe = Resolve-NodeExecutable
  if (-not $nodeExe) {
    Show-LaunchError "未找到 Node.js 22 运行时（已检查 D:\Codex\tools\node-runtime\node-v22.14.0-win-x64\node.exe 及系统 PATH）。"
    exit 1
  }
  if (-not (Test-Path -LiteralPath $serverScript -PathType Leaf)) {
    Show-LaunchError "未找到翠作后端入口脚本：$serverScript"
    exit 1
  }

  Rotate-ServerLogs
  Write-LauncherLog ("Starting backend: `"$nodeExe`" `"$serverScript`"")

  $proc = Start-Process -FilePath $nodeExe `
    -ArgumentList @('"' + $serverScript + '"') `
    -WorkingDirectory $repoRoot `
    -WindowStyle Hidden `
    -RedirectStandardOutput $outLog `
    -RedirectStandardError $errLog `
    -PassThru

  $ready = $false
  for ($attempt = 0; $attempt -lt 60; $attempt++) {
    $proc.Refresh()
    if ($proc.HasExited) {
      break
    }
    if (Test-CuizuoHealth) {
      $ready = $true
      break
    }
    Start-Sleep -Milliseconds 250
  }

  if (-not $ready) {
    $exitNote = ''
    try {
      $proc.Refresh()
      if ($proc.HasExited) {
        $exitNote = "后端进程提前退出（退出码：$($proc.ExitCode)）。"
      } else {
        $exitNote = '等待后端就绪超时（15秒）。'
        Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
      }
    } catch {
      $exitNote = '后端启动失败。'
    }

    $tail = Read-LogTail -Path $errLog -Lines 12
    $tailSource = $errLog
    if ([string]::IsNullOrWhiteSpace($tail)) {
      $tail = Read-LogTail -Path $outLog -Lines 12
      $tailSource = $outLog
    }
    $errMsg = "翠作本地后端启动失败：$exitNote`n日志文件：$tailSource"
    if (-not [string]::IsNullOrWhiteSpace($tail)) {
      $errMsg += "`n`n最近日志：`n$tail"
    }
    Show-LaunchError $errMsg
    exit 1
  }

  Write-LauncherLog ("Backend ready: pid=" + $proc.Id + ", url=" + $baseUrl)
  Release-LauncherMutex

  if (-not $NoBrowser) {
    Start-Process $baseUrl
  }
  exit 0
} finally {
  Release-LauncherMutex
  try { $mutex.Dispose() } catch {}
}