$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$base = 'D:\TangSancai-V3-20261217'
$release = Join-Path $base 'releases\20261217-kinect'
$archive = Join-Path $base 'downloads\TangSancai-V3-Kinect-release.zip'
$expected = 'e4e0441dd78fc293de4cd3d48c0788f45744fcf90fd92df013e1b8deaaeb5588'
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $expected) { throw 'Archive hash mismatch' }
if (Test-Path -LiteralPath $release) { throw 'Release already exists; inspect before changing it' }
Expand-Archive -LiteralPath $archive -DestinationPath $release
$manifest = Get-Content -Raw -LiteralPath (Join-Path $release 'manifest.json') | ConvertFrom-Json
foreach ($entry in $manifest) {
    $path = Join-Path $release $entry.path
    if ((Get-Item -LiteralPath $path).Length -ne $entry.size -or
        (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $entry.sha256) { throw "File mismatch: $($entry.path)" }
}
# Reuse dependencies already installed on this terminal. Never overwrite the new application assemblies.
$old = 'D:\TangSancai-Kinect-Offline'
Get-ChildItem -LiteralPath (Join-Path $old 'bridge') -File | ForEach-Object {
    $destination = Join-Path $release "bridge\$($_.Name)"
    if (!(Test-Path -LiteralPath $destination)) { Copy-Item -LiteralPath $_.FullName -Destination $destination }
}
$vendor = Get-Content -Raw -LiteralPath (Join-Path $release 'remote-assets.json') | ConvertFrom-Json
foreach ($entry in $vendor) {
    $source = Join-Path $old "web\$($entry.path)"
    if ((Get-Item -LiteralPath $source).Length -ne $entry.size -or
        (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash -ne $entry.sha256) { throw "Remote dependency mismatch: $($entry.path)" }
    $destination = Join-Path $release "web\$($entry.path)"
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $destination) | Out-Null
    Copy-Item -LiteralPath $source -Destination $destination
}
$runner = @'
$ErrorActionPreference = 'Stop'
$base = 'D:\TangSancai-V3-20261217'
$release = Join-Path $base 'releases\20261217-kinect'
Set-Location -LiteralPath (Join-Path $release 'bridge')
$env:K4A_LOG_LEVEL = 'w'
& (Join-Path $release 'bridge\TangSancai.Kinect.exe') --root (Join-Path $release 'web') --device azure --port 8767 *>> (Join-Path $base 'logs\bridge.log')
exit $LASTEXITCODE
'@
$runnerPath = Join-Path $base 'tools\Run-Bridge.ps1'
Set-Content -LiteralPath $runnerPath -Value $runner -Encoding UTF8
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$runnerPath`"" -WorkingDirectory (Join-Path $release 'bridge')
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName 'TangSancai-V3-Bridge' -Action $action -Principal $principal -Settings $settings -Trigger (New-ScheduledTaskTrigger -AtStartup) -Force | Out-Null
Start-ScheduledTask -TaskName 'TangSancai-V3-Bridge'
[pscustomobject]@{release=$release;verifiedFiles=$manifest.Count;reusedVisionFiles=$vendor.Count;archiveSha256=$expected;time=(Get-Date).ToUniversalTime().ToString('o')} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $base 'logs\deployment.json') -Encoding UTF8
Get-Content -LiteralPath (Join-Path $base 'logs\deployment.json')
