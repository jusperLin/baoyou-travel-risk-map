param(
  [Parameter(Mandatory = $true)]
  [string]$EnvironmentFilePath,
  [Parameter(Mandatory = $true)]
  [string]$NodeExecutablePath
)

$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if (-not [System.IO.Path]::IsPathRooted($EnvironmentFilePath) -or -not (Test-Path -LiteralPath $EnvironmentFilePath -PathType Leaf)) {
  throw 'EnvironmentFilePath 必须指向存在的绝对路径秘密文件。'
}
if (-not [System.IO.Path]::IsPathRooted($NodeExecutablePath) -or -not (Test-Path -LiteralPath $NodeExecutablePath -PathType Leaf)) {
  throw 'NodeExecutablePath 必须指向存在的绝对路径 Node.js 可执行文件。'
}

Set-Location -LiteralPath $projectRoot
$env:CLAIMS_ENV_FILE = $EnvironmentFilePath
& $NodeExecutablePath --import tsx scripts/sync-claims-api.ts
exit $LASTEXITCODE
