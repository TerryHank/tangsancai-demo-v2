$ErrorActionPreference = 'Stop'
$base = 'D:\TangSancai-V3-20261217'
$release = Join-Path $base 'releases\20261217-kinect'
Set-Location -LiteralPath (Join-Path $release 'bridge')
$env:K4A_LOG_LEVEL = 'w'
& (Join-Path $release 'bridge\TangSancai.Kinect.exe') --root (Join-Path $release 'web') --device azure --port 8767 *>> (Join-Path $base 'logs\bridge.log')
exit $LASTEXITCODE
