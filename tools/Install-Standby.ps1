$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$base = 'D:\TangSancai-V3-20261217'
$root = Join-Path $base 'releases\20261217-kinect'
$inbox = Join-Path $base 'downloads\standby-patch'
$manifest = Join-Path $inbox 'files.json'
if ((Get-FileHash -LiteralPath $manifest).Hash -ne '1013ce7a1dd7022bc5ba0e51e8a04c7d905fa1b6551285a977013e82fbc11dc0') { throw 'Unexpected manifest' }
$entries = Get-Content -Raw -LiteralPath $manifest | ConvertFrom-Json
$backup = Join-Path $base ('backups\before-standby-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $backup | Out-Null
foreach ($row in $entries) {
    $live = Join-Path $root $row.path
    if ((Get-FileHash -LiteralPath $live).Hash -ne $row.oldHash) { throw "Unexpected live version of $live" }
    if ((Get-FileHash -LiteralPath (Join-Path $inbox $row.file)).Hash -ne $row.newHash) { throw "Upload mismatch $live" }
    Copy-Item -LiteralPath $live -Destination $backup
    if ((Get-FileHash -LiteralPath (Join-Path $backup $row.file)).Hash -ne $row.oldHash) { throw 'Backup mismatch' }
}
function Stop-ExhibitBridge {
    Stop-ScheduledTask -TaskName 'TangSancai-V3-Bridge'
    Get-CimInstance Win32_Process -Filter "Name='TangSancai.Kinect.exe'" | Where-Object {
        $_.ExecutablePath -eq (Join-Path $root 'bridge\TangSancai.Kinect.exe')
    } | ForEach-Object {
        Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
        Wait-Process -Id $_.ProcessId -Timeout 6 -ErrorAction SilentlyContinue
    }
}
function Start-ExhibitBridge {
    Start-ScheduledTask -TaskName 'TangSancai-V3-Bridge'
    for($i=0; $i -lt 20; $i++){
        try {
            $h=Invoke-RestMethod 'http://127.0.0.1:8767/health' -TimeoutSec 1
            if($h.sensor.state -eq 'frame' -and $h.sensor.device -eq 'azure'){return}
        } catch { }
        Start-Sleep -Milliseconds 500
    }
    throw 'No Azure frames after startup'
}
Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object {
    $_.CommandLine -like '*--kiosk http://127.0.0.1:8767/*' -and $_.CommandLine.Contains((Join-Path $base 'browser-profile'))
} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
try {
    Stop-ExhibitBridge
    foreach($row in $entries){
        $live=Join-Path $root $row.path
        Copy-Item -LiteralPath (Join-Path $inbox $row.file) -Destination $live -Force
        if((Get-FileHash -LiteralPath $live).Hash -ne $row.newHash){throw "Invalid copy $live"}
    }
    Start-ExhibitBridge
} catch {
    Stop-ExhibitBridge
    foreach($row in $entries){
        Copy-Item -LiteralPath (Join-Path $backup $row.file) -Destination (Join-Path $root $row.path) -Force
    }
    Start-ExhibitBridge
    throw
} finally {
    Start-ScheduledTask -TaskName 'TangSancai-V3-Exhibit'
}
$record=[ordered]@{applied=(Get-Date).ToString('o');backup=$backup;files=@($entries)}
$record|ConvertTo-Json -Depth 4|Set-Content -LiteralPath (Join-Path $base 'logs\standby-installed.json') -Encoding UTF8
@{changed=$entries.Count;backup=$backup}|ConvertTo-Json
