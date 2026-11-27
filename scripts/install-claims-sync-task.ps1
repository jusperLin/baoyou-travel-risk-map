param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^(?:[01]\d|2[0-3]):[0-5]\d$')]
  [string]$At,
  [Parameter(Mandatory = $true)]
  [string]$ServiceAccount,
  [Parameter(Mandatory = $true)]
  [string]$EnvironmentFilePath,
  [Parameter(Mandatory = $true)]
  [string]$NodeExecutablePath,
  [switch]$Replace
)

$ErrorActionPreference = 'Stop'
$taskName = 'BaoYouTravelClaimsDailySync'
$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($existing -and -not $Replace) {
  throw "计划任务 $taskName 已存在；需要替换时请显式传入 -Replace。"
}

$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if ($ServiceAccount -notmatch '^[^\\]+\\[^\\]+\$$') { throw 'ServiceAccount 必须是专用域 gMSA，例如 DOMAIN\svcClaimsSync$。' }
if (-not [System.IO.Path]::IsPathRooted($EnvironmentFilePath) -or -not (Test-Path -LiteralPath $EnvironmentFilePath -PathType Leaf)) {
  throw 'EnvironmentFilePath 必须指向存在的绝对路径秘密文件。'
}
if (-not [System.IO.Path]::IsPathRooted($NodeExecutablePath) -or -not (Test-Path -LiteralPath $NodeExecutablePath -PathType Leaf)) {
  throw 'NodeExecutablePath 必须指向存在的绝对路径 Node.js 可执行文件。'
}
$powershellPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$runnerPath = Join-Path $PSScriptRoot 'run-claims-sync.ps1'
$runnerArguments = '-NoProfile -ExecutionPolicy Bypass -File "{0}" -EnvironmentFilePath "{1}" -NodeExecutablePath "{2}"' -f $runnerPath, $EnvironmentFilePath, $NodeExecutablePath
$scheduledTime = [datetime]::Today.Add([TimeSpan]::Parse($At, [Globalization.CultureInfo]::InvariantCulture))
if ($scheduledTime -le (Get-Date)) { $scheduledTime = $scheduledTime.AddDays(1) }
$action = New-ScheduledTaskAction -Execute $powershellPath -Argument $runnerArguments -WorkingDirectory $projectRoot
$trigger = New-ScheduledTaskTrigger -Daily -At $scheduledTime
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -RunOnlyIfNetworkAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 4)
$principal = New-ScheduledTaskPrincipal -UserId $ServiceAccount -LogonType ServiceAccount -RunLevel Limited

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal `
  -Description '无人值守获取、校验并发布旅行理赔完整快照；凭据由受控主机秘密配置提供。' `
  -Force:$Replace | Out-Null
Get-ScheduledTask -TaskName $taskName | Select-Object TaskName, State
