$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$base = 'D:\TangSancai-V3-20261217'
$web = Join-Path $base 'releases\20261217-kinect\web'
$staged = Join-Path $base 'downloads\outfit-v1'
$backup = Join-Path $base ('backups\before-outfit-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
$before = @{
    'index.html' = 'D8F540E03EF5A01B360A68623969C0EAABED8B60E39718E43272F168E18427E6'
    'clothing_color_worker.js' = 'EFD4845B1C22A4ECDAE5E11BF428701282E747AA2DB4FAFD1E474FBCD880DD07'
}
$after = @{
    'index.html' = 'BD888938C01498F5AD194254E19F5AB11F9D97B34D4BF6577EB0392CBFBFD181'
    'clothing_color_worker.js' = 'C795FB362A37F2140B36AE1670F54B5DEE740EAAD3DA2CB0D8672921D88938BC'
}
foreach ($name in $after.Keys) {
    if ((Get-FileHash -LiteralPath (Join-Path $web $name)).Hash -ne $before[$name]) { throw "Unexpected live file: $name" }
    if ((Get-FileHash -LiteralPath (Join-Path $staged $name)).Hash -ne $after[$name]) { throw "Staging mismatch: $name" }
}
function Start-UpdatedExhibit {
    $processes = Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object {
        $_.CommandLine -like '*--kiosk http://127.0.0.1:8767/*' -and
        $_.CommandLine.Contains((Join-Path $base 'browser-profile')) -and $_.CommandLine -notmatch '--type='
    }
    foreach ($proc in $processes) {
        Stop-Process -Id $proc.ProcessId -Force
        Wait-Process -Id $proc.ProcessId -Timeout 8 -ErrorAction SilentlyContinue
    }
    Start-ScheduledTask -TaskName 'TangSancai-V3-Exhibit'
}
New-Item -ItemType Directory -Path $backup | Out-Null
foreach ($name in $after.Keys) {
    Copy-Item -LiteralPath (Join-Path $web $name) -Destination $backup
}
try {
    foreach ($name in @('clothing_color_worker.js','index.html')) {
        $live = Join-Path $web $name
        Copy-Item -LiteralPath (Join-Path $staged $name) -Destination $live -Force
        if ((Get-FileHash -LiteralPath $live).Hash -ne $after[$name]) { throw "Verification failed: $name" }
    }
    Start-UpdatedExhibit
} catch {
    foreach ($name in $before.Keys) {
        Copy-Item -LiteralPath (Join-Path $backup $name) -Destination $web -Force
    }
    Start-UpdatedExhibit
    throw
}
$record = [ordered]@{time=(Get-Date).ToUniversalTime().ToString('o');backup=$backup;before=$before;after=$after}
$record | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $base 'logs\outfit-patch.json') -Encoding UTF8
$record | ConvertTo-Json
