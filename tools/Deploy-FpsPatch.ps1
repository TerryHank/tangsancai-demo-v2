param([Parameter(Mandatory=$true)][ValidatePattern('^[A-Fa-f0-9]{64}$')][string]$ExpectedHash)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$base = 'D:\TangSancai-V3-20261217'
$release = Join-Path $base 'releases\20261217-kinect'
$incoming = Join-Path $base 'downloads\TangSancai.Kinect.preview30.dll'
if ((Get-FileHash -LiteralPath $incoming -Algorithm SHA256).Hash -ne $ExpectedHash) { throw 'Assembly transfer hash mismatch' }
$backup = Join-Path $base 'backups\before-preview30'
New-Item -ItemType Directory -Force -Path $backup | Out-Null
$destination = Join-Path $release 'bridge\TangSancai.Kinect.dll'
$before = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash
$backupFile = Join-Path $backup 'TangSancai.Kinect.dll'
if (!(Test-Path -LiteralPath $backupFile)) { Copy-Item -LiteralPath $destination -Destination $backupFile }
Stop-ScheduledTask -TaskName 'TangSancai-V3-Bridge'
Get-CimInstance Win32_Process -Filter "Name='TangSancai.Kinect.exe'" | Where-Object {
    $_.ExecutablePath -eq (Join-Path $release 'bridge\TangSancai.Kinect.exe')
} | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }
Copy-Item -LiteralPath $incoming -Destination $destination -Force
foreach ($name in @('CaptureLoop.cs','KinectCapture.cs')) {
    Copy-Item -LiteralPath (Join-Path $base "downloads\$name") -Destination (Join-Path $release "src\kinect_bridge\$name") -Force
}
Start-ScheduledTask -TaskName 'TangSancai-V3-Bridge'
[pscustomobject]@{time=(Get-Date).ToUniversalTime().ToString('o');before=$before;after=$ExpectedHash;backup=$backupFile} |
    ConvertTo-Json | Set-Content -LiteralPath (Join-Path $base 'logs\fps-patch.json') -Encoding UTF8
Get-Content -LiteralPath (Join-Path $base 'logs\fps-patch.json')
