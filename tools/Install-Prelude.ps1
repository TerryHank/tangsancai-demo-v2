$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$base = 'D:\TangSancai-V3-20261217'
$web = Join-Path $base 'releases\20261217-kinect\web'
$inbox = Join-Path $base 'downloads\prelude-patch'
$manifest = Join-Path $inbox 'clips.json'
if ((Get-FileHash -LiteralPath $manifest).Hash -ne '1d54ac083590ea9cb158b40ddc793f4e76a8a0156fef278e44912aaf7b490960') { throw 'Unexpected media inventory' }
$entries = Get-Content -LiteralPath $manifest -Raw -Encoding UTF8 | ConvertFrom-Json
$entries += [pscustomobject]@{
    file='motion_capture.js'
    oldHash='3A9311273643A09B06DE6890DD0E3B4CC90250E924AF827CC50C54251C5897A6'
    newHash='69212df5a1fe67fa010c4250fc68a049f667f89be517f02b60585c234673c48a'
}
$backup = Join-Path $base ('backups\before-prelude-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $backup | Out-Null
foreach ($entry in $entries) {
    $root = if ($entry.file -eq 'motion_capture.js') { $web } else { Join-Path $web 'video\1872' }
    $entry | Add-Member -NotePropertyName live -NotePropertyValue (Join-Path $root $entry.file)
    $source = Join-Path $inbox $entry.file
    if ((Get-FileHash -LiteralPath $source).Hash -ne $entry.newHash) { throw "Payload mismatch $source" }
    if ((Get-FileHash -LiteralPath $entry.live).Hash -ne $entry.oldHash) { throw "Live file changed $($entry.live)" }
    Copy-Item -LiteralPath $entry.live -Destination $backup
    if ((Get-FileHash -LiteralPath (Join-Path $backup $entry.file)).Hash -ne $entry.oldHash) { throw 'Backup verification failed' }
}
function Find-ExhibitBrowser {
    Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object {
        $_.CommandLine -like '*--kiosk http://127.0.0.1:8767/*' -and
        $_.CommandLine.Contains((Join-Path $base 'browser-profile')) -and $_.CommandLine -notmatch '--type='
    }
}
foreach ($proc in Find-ExhibitBrowser) {
    Stop-Process -Id $proc.ProcessId -Force
    Wait-Process -Id $proc.ProcessId -Timeout 8 -ErrorAction SilentlyContinue
}
try {
    foreach ($entry in $entries) {
        Copy-Item -LiteralPath (Join-Path $inbox $entry.file) -Destination $entry.live -Force
        if ((Get-FileHash -LiteralPath $entry.live).Hash -ne $entry.newHash) { throw "Live mismatch $($entry.file)" }
    }
} catch {
    foreach ($entry in $entries) {
        Copy-Item -LiteralPath (Join-Path $backup $entry.file) -Destination $entry.live -Force
    }
    throw
} finally {
    Start-ScheduledTask -TaskName 'TangSancai-V3-Exhibit'
}
$report = [ordered]@{applied=(Get-Date).ToString('o');backup=$backup;files=$entries}
$report | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $base 'logs\prelude-installed.json') -Encoding UTF8
[pscustomobject]@{backup=$backup;changed=$entries.Count} | ConvertTo-Json
