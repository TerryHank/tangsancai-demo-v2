$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$base = 'D:\TangSancai-V3-20261217'
$release = Join-Path $base 'releases\20261217-kinect'
$incoming = Join-Path $base 'downloads\interaction-patch'
$map = @{
    'TangSancai.Kinect.dll'='bridge\TangSancai.Kinect.dll'
    'index.html'='web\index.html'
    'motion_capture.js'='web\motion_capture.js'
    'KinectCapture.cs'='src\kinect_bridge\KinectCapture.cs'
    'CaptureLoop.cs'='src\kinect_bridge\CaptureLoop.cs'
}
$manifest = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $incoming 'manifest.json') | ConvertFrom-Json
if ($manifest.Count -ne $map.Count) { throw 'Incomplete interaction patch' }
foreach ($entry in $manifest) {
    if (!$map.ContainsKey($entry.name)) { throw 'Unexpected patch file' }
    if ((Get-FileHash -LiteralPath (Join-Path $incoming $entry.name) -Algorithm SHA256).Hash -ne $entry.sha256) { throw "Patch hash mismatch: $($entry.name)" }
}
$backup = Join-Path $base 'backups\before-interaction-update'
New-Item -ItemType Directory -Force -Path $backup | Out-Null
Stop-ScheduledTask -TaskName 'TangSancai-V3-Bridge'
Get-CimInstance Win32_Process -Filter "Name='TangSancai.Kinect.exe'" | Where-Object {
    $_.ExecutablePath -eq (Join-Path $release 'bridge\TangSancai.Kinect.exe')
} | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }
foreach ($entry in $manifest) {
    $destination = Join-Path $release $map[$entry.name]
    $backupFile = Join-Path $backup $entry.name
    if (!(Test-Path -LiteralPath $backupFile)) { Copy-Item -LiteralPath $destination -Destination $backupFile }
    Copy-Item -LiteralPath (Join-Path $incoming $entry.name) -Destination $destination -Force
}
Start-ScheduledTask -TaskName 'TangSancai-V3-Bridge'
Stop-ScheduledTask -TaskName 'TangSancai-V3-Exhibit'
Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object {
    $_.CommandLine -match 'TangSancai-V3-20261217\\browser-profile' -and $_.CommandLine -notmatch '--type='
} | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }
& (Join-Path $base 'tools\Launch-Exhibit.ps1')
[pscustomobject]@{time=(Get-Date).ToUniversalTime().ToString('o');files=$manifest;backup=$backup} | ConvertTo-Json -Depth 4 |
    Set-Content -LiteralPath (Join-Path $base 'logs\interaction-patch.json') -Encoding UTF8
