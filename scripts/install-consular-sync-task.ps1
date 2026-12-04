param(
  [Parameter(Mandatory = $true)] [ValidatePattern('^(?:[01]\d|2[0-3]):[0-5]\d$')] [string]$At,
  [Parameter(Mandatory = $true)] [string]$ServiceAccount,
  [Parameter(Mandatory = $true)] [string]$EnvironmentFilePath,
  [Parameter(Mandatory = $true)] [string]$NodeExecutablePath,
  [switch]$Replace
)
$ErrorActionPreference = 'Stop'
$taskName = 'BaoYouTravelConsularSync'
if ((Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) -and -not $Replace) { throw "计划任务 $taskName 已存在；替换需显式传入 -Replace。" }
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
if ($ServiceAccount -notmatch '^[^\\]+\\[^\\]+\$$') { throw 'ServiceAccount 必须是专用域 gMSA，例如 DOMAIN\svcConsularSync$。' }
if (-not [System.IO.Path]::IsPathRooted($EnvironmentFilePath) -or -not (Test-Path -LiteralPath $EnvironmentFilePath -PathType Leaf)) { throw 'EnvironmentFilePath 必须指向存在的绝对路径秘密文件。' }
if (-not [System.IO.Path]::IsPathRooted($NodeExecutablePath) -or -not (Test-Path -LiteralPath $NodeExecutablePath -PathType Leaf)) { throw 'NodeExecutablePath 必须指向存在的绝对路径 Node.js 可执行文件。' }
$powershellPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$runnerPath = Join-Path $PSScriptRoot 'run-consular-sync.ps1'
$arguments = '-NoProfile -ExecutionPolicy Bypass -File "{0}" -EnvironmentFilePath "{1}" -NodeExecutablePath "{2}"' -f $runnerPath, $EnvironmentFilePath, $NodeExecutablePath
$time = [datetime]::Today.Add([TimeSpan]::Parse($At, [Globalization.CultureInfo]::InvariantCulture))
if ($time -le (Get-Date)) { $time = $time.AddDays(1) }
$action = New-ScheduledTaskAction -Execute $powershellPath -Argument $arguments -WorkingDirectory $projectRoot
$trigger = New-ScheduledTaskTrigger -Daily -At $time -RepetitionInterval (New-TimeSpan -Hours 4) -RepetitionDuration (New-TimeSpan -Days 1)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -RunOnlyIfNetworkAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 3)
$principal = New-ScheduledTaskPrincipal -UserId $ServiceAccount -LogonType ServiceAccount -RunLevel Limited
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description '同步官方领事安全提醒；仅在全部来源完整成功后更新公开快照。' -Force:$Replace | Out-Null
Get-ScheduledTask -TaskName $taskName | Select-Object TaskName, State
