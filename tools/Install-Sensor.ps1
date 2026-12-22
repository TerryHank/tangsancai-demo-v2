$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$root = 'D:\TangSancai-V3-20261217'
Start-Transcript -Path "$root\logs\sensor-install.txt" -Force
try {
    $file = "$root\downloads\Azure-Kinect-Sensor-SDK-1.4.2.exe"
    & curl.exe -fL --retry 2 --connect-timeout 10 --max-time 240 -o $file 'https://download.microsoft.com/download/d/c/1/dc1f8a76-1ef2-4a1a-ac89-a7e22b3da491/Azure%20Kinect%20SDK%201.4.2.exe'
    if ($LASTEXITCODE -ne 0) { throw 'Microsoft SDK download failed.' }
    $signature = Get-AuthenticodeSignature -LiteralPath $file
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'Microsoft') {
        throw "Microsoft installer signature invalid: $($signature.Status)"
    }
    Get-FileHash -LiteralPath $file | ConvertTo-Json | Set-Content "$root\logs\sensor-installer-hash.json"
    $process = Start-Process -FilePath $file -ArgumentList '/quiet /norestart /log "D:\TangSancai-V3-20261217\logs\sensor-msi.log"' -WindowStyle Hidden -Wait -PassThru
    @{ exitCode = $process.ExitCode; time = [DateTime]::UtcNow.ToString('o'); signer = $signature.SignerCertificate.Subject } | ConvertTo-Json | Set-Content "$root\logs\sensor-install-result.json"
    if ($process.ExitCode -notin @(0, 3010)) { throw "SDK installer exit $($process.ExitCode)" }
    pnputil.exe /scan-devices
    Get-ChildItem 'C:\Program Files\Azure Kinect SDK v1.4.2' | Select-Object Name
} catch {
    $_ | Out-String | Set-Content "$root\logs\sensor-install-error.txt"
    throw
} finally {
    Stop-Transcript
}
