$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$base = 'D:\TangSancai-V3-20261217'
$web = Join-Path $base 'releases\20261217-kinect\web'
$staged = Join-Path $base 'downloads\joints-patch'
$backup = Join-Path $base ('backups\before-joints-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
$list=Join-Path $staged 'hashes.json'
if((Get-FileHash -LiteralPath $list).Hash -ne '0920f6683400d83f8e460d12b6f485bf9135a15e174f0aae92509184d2bfe825'){throw 'Unexpected check file'}
$before=@{}
$after=@{}
foreach($item in (Get-Content -Raw -LiteralPath $list|ConvertFrom-Json)){
    $before[$item.name]=$item.before
    $after[$item.name]=$item.after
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
    foreach ($name in @('motion_capture.js','index.html')) {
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
$record | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $base 'logs\joints-install.json') -Encoding UTF8
$record | ConvertTo-Json
