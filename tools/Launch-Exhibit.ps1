$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$base = 'D:\TangSancai-V3-20261217'
$edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
if (!(Test-Path -LiteralPath $edge)) { throw 'Installed Edge not found' }
$health = Invoke-RestMethod 'http://127.0.0.1:8767/health' -TimeoutSec 10
if ($health.version -ne 'V3') { throw 'V3 server unavailable' }
$runner = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $PSScriptRoot 'Run-Exhibit.ps1')
$runnerPath = Join-Path $base 'tools\Run-Exhibit.ps1'
Set-Content -LiteralPath $runnerPath -Value $runner -Encoding UTF8
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$runnerPath`""
$principal = New-ScheduledTaskPrincipal -UserId 'Administrator' -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName 'TangSancai-V3-Exhibit' -Action $action -Principal $principal -Settings $settings -Trigger (New-ScheduledTaskTrigger -AtLogOn -User 'Administrator') -Force | Out-Null
Start-ScheduledTask -TaskName 'TangSancai-V3-Exhibit'
$shell = New-Object -ComObject WScript.Shell
$desktop = 'C:\Users\Administrator\Desktop'
$shortcut = $shell.CreateShortcut((Join-Path $desktop 'TangSancai V3.lnk'))
$shortcut.TargetPath = 'C:\Windows\System32\schtasks.exe'
$shortcut.Arguments = '/run /tn TangSancai-V3-Exhibit'
$shortcut.WindowStyle = 7
$shortcut.Save()
Get-ScheduledTaskInfo -TaskName 'TangSancai-V3-Exhibit' | Select-Object LastRunTime,LastTaskResult | ConvertTo-Json
