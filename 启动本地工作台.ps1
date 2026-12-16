$ErrorActionPreference = 'Stop'
$launcher = Join-Path $PSScriptRoot 'windows\launch-cuizuo.ps1'
& $launcher @args
exit $LASTEXITCODE