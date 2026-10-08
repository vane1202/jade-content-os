$ErrorActionPreference = 'Stop'
$taskNode = 'D:\Codex\tools\node-runtime\node-v22.14.0-win-x64\node.exe'
if (!(Test-Path -LiteralPath $taskNode)) { $taskNode = (Get-Command node -ErrorAction Stop).Source }
$taskScript = Join-Path $PSScriptRoot 'scripts\local-server.mjs'
try { Invoke-WebRequest -Uri 'http://127.0.0.1:4318/api/local-status' -UseBasicParsing -TimeoutSec 2 | Out-Null }
catch { Start-Process -FilePath $taskNode -ArgumentList ('"' + $taskScript + '"') -WorkingDirectory $PSScriptRoot -WindowStyle Hidden; Start-Sleep -Seconds 2 }
Start-Process 'http://127.0.0.1:4318'
