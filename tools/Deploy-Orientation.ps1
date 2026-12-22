$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$base = 'D:\TangSancai-V3-20261217'
$release = Join-Path $base 'releases\20261217-kinect'
$incoming = Join-Path $base 'downloads\orientation-cycle-v1'
$manifest = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $incoming 'manifest.json') | ConvertFrom-Json
$allowed = @('web/index.html','web/motion_capture.js','web/kinect_turn.js','bridge/TangSancai.Kinect.dll',
    'src/kinect_bridge/CaptureLoop.cs','src/kinect_bridge/KinectCapture.cs','src/kinect_bridge/Program.cs','src/kinect_bridge/MockCapture.cs')
if ($manifest.Count -ne $allowed.Count) { throw 'Incomplete orientation update' }
foreach ($item in $manifest) {
    if ($item.path -notin $allowed) { throw 'Unexpected update path' }
    $source = Join-Path $incoming $item.path
    if ((Get-Item -LiteralPath $source).Length -ne $item.size -or (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash -ne $item.sha256) { throw "Transfer mismatch: $($item.path)" }
    $destination = Join-Path $release $item.path
    if ($item.beforeSha256) {
        if ((Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash -ne $item.beforeSha256) { throw "Concurrent change; rebase required: $($item.path)" }
    } elseif (Test-Path -LiteralPath $destination) { throw "Unreviewed existing file: $($item.path)" }
}
$backup = Join-Path $base 'backups\before-orientation-cycle-v1'
if (Test-Path -LiteralPath $backup) { throw 'Backup already exists; inspect before repeating installation' }
New-Item -ItemType Directory -Path $backup | Out-Null
foreach ($item in $manifest) {
    if (!$item.beforeSha256) { continue }
    $copy = Join-Path $backup $item.path
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $copy) | Out-Null
    Copy-Item -LiteralPath (Join-Path $release $item.path) -Destination $copy
}
Copy-Item -LiteralPath (Join-Path $incoming 'manifest.json') -Destination (Join-Path $backup 'update-manifest.json')
Stop-ScheduledTask -TaskName 'TangSancai-V3-Bridge'
Get-CimInstance Win32_Process -Filter "Name='TangSancai.Kinect.exe'" | Where-Object {
    $_.ExecutablePath -eq (Join-Path $release 'bridge\TangSancai.Kinect.exe')
} | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }
try {
    foreach ($item in $manifest) { Copy-Item -LiteralPath (Join-Path $incoming $item.path) -Destination (Join-Path $release $item.path) -Force }
    Start-ScheduledTask -TaskName 'TangSancai-V3-Bridge'
    $healthy = $false
    for ($i=0; $i -lt 30; $i++) {
        try { $health = Invoke-RestMethod 'http://127.0.0.1:8767/health' -TimeoutSec 2; if ($health.rotationAlgorithm -eq 'kinect-orientation-cycle-v1') { $healthy=$true; break } } catch { }
        Start-Sleep -Seconds 1
    }
    if (!$healthy) { throw 'Updated bridge did not become healthy' }
} catch {
    $failure = $_
    Stop-ScheduledTask -TaskName 'TangSancai-V3-Bridge'
    Get-CimInstance Win32_Process -Filter "Name='TangSancai.Kinect.exe'" | Where-Object {
        $_.ExecutablePath -eq (Join-Path $release 'bridge\TangSancai.Kinect.exe')
    } | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }
    foreach ($item in $manifest) {
        if ($item.beforeSha256) { Copy-Item -LiteralPath (Join-Path $backup $item.path) -Destination (Join-Path $release $item.path) -Force }
        else { Remove-Item -LiteralPath (Join-Path $release $item.path) -Force -ErrorAction SilentlyContinue }
    }
    Start-ScheduledTask -TaskName 'TangSancai-V3-Bridge'
    throw $failure
}
Stop-ScheduledTask -TaskName 'TangSancai-V3-Exhibit'
Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object {
    $_.CommandLine -match 'TangSancai-V3-20261217\\browser-profile' -and $_.CommandLine -notmatch '--type='
} | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }
& (Join-Path $base 'tools\Launch-Exhibit.ps1')
[pscustomobject]@{time=(Get-Date).ToUniversalTime().ToString('o');algorithm=$health.rotationAlgorithm;
    state='activated';files=$manifest.Count;backup=$backup} | ConvertTo-Json |
    Set-Content -LiteralPath (Join-Path $base 'logs\orientation-deployment.json') -Encoding UTF8
Get-Content -LiteralPath (Join-Path $base 'logs\orientation-deployment.json')
