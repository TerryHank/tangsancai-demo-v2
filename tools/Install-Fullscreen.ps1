$ErrorActionPreference='Stop'
$base='D:\TangSancai-V3-20261217'
$runner=Join-Path $base 'tools\Run-Exhibit.ps1'
$update=Join-Path $PSScriptRoot 'Run-Exhibit.ps1'
$task='TangSancai-V3-Exhibit'
$check=Get-ScheduledTask -TaskName $task
if (!$check.Actions.Arguments.Contains($runner)) {throw 'Unexpected launcher for this exhibit'}
if (!(Test-Path -LiteralPath $runner)) { throw 'V3 exhibit not installed here' }
$source=[IO.File]::ReadAllText($update)
$syntaxErrors=$null
[System.Management.Automation.Language.Parser]::ParseInput($source,[ref]$null,[ref]$syntaxErrors) | Out-Null
if ($syntaxErrors) {throw ($syntaxErrors|Out-String)}
$backup=Join-Path $base ('backups\before-fullscreen-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $backup | Out-Null
Copy-Item -LiteralPath $runner -Destination $backup
Export-ScheduledTask -TaskName $task | Set-Content -Encoding Unicode -LiteralPath (Join-Path $backup 'Exhibit.xml')
$log=Join-Path $base 'logs\fullscreen-start.json'
if (Test-Path -LiteralPath $log) { Move-Item -LiteralPath $log -Destination $backup }
try {
    [IO.File]::WriteAllText($runner,$source,[Text.UTF8Encoding]::new($true))
    if ([IO.File]::ReadAllText($runner) -cne $source) {throw 'Copy verification failed'}
    Start-ScheduledTask -TaskName $task
    Write-Output "Launcher updated. Backup: $backup"
    Write-Output "Window status log: $log"
} catch {
    Copy-Item -LiteralPath (Join-Path $backup 'Run-Exhibit.ps1') -Destination $runner -Force
    throw
}
