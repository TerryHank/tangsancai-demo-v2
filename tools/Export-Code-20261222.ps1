$ErrorActionPreference = 'Stop'
$out = 'D:\TangSancai-CodeExport-20261222'
if (Test-Path -LiteralPath $out) { throw 'Export directory exists; inspect before reuse' }
New-Item -ItemType Directory -Path $out | Out-Null
$allowed = @('.cs','.csproj','.sln','.js','.mjs','.cjs','.html','.css','.ps1','.cmd','.bat','.py','.md','.txt','.json','.yml','.yaml','.toml','.props','.targets')
function ExportTree($source,$destination,$prefix) {
    foreach ($item in Get-ChildItem -LiteralPath $source -Force) {
        $relative = if ($prefix) { "$prefix/$($item.Name)" } else { $item.Name }
        if ($item.PSIsContainer) {
            if ($item.Name -match '^(bin|obj|node_modules|vendor|mediapipe|\.git|\.venv|venv|__pycache__|logs|downloads|browser-profile|perf-browser|bridge|render|rollback.*)$') { continue }
            ExportTree $item.FullName $destination $relative
        } elseif ($item.Extension -in $allowed -and $item.Length -le 2097152 -and $item.Name -notmatch '\.env|secrets?|credential|token|\.deps\.json$|\.runtimeconfig\.json$|before-|original-worker') {
            $target=Join-Path $destination $relative
            New-Item -ItemType Directory -Force -Path (Split-Path -Parent $target)|Out-Null
            Copy-Item -LiteralPath $item.FullName -Destination $target
        }
    }
}
$old='D:\TangSancai-Kinect-Offline'
$new='D:\TangSancai-V3-20261217\releases\20261217-kinect'
foreach ($version in @('legacy-v2','current-v3')) { New-Item -ItemType Directory -Path (Join-Path $out $version)|Out-Null }
ExportTree (Join-Path $old 'web') (Join-Path $out 'legacy-v2\web') ''
foreach($name in @('README.md','REVISION.txt','Start-TangSancai.ps1','Start-TangSancai.cmd','Start-Simulation.cmd')) {
    $path=Join-Path $old $name; if(Test-Path -LiteralPath $path){Copy-Item -LiteralPath $path -Destination (Join-Path $out 'legacy-v2')}
}
ExportTree (Join-Path $new 'web') (Join-Path $out 'current-v3\web') ''
ExportTree (Join-Path $new 'src') (Join-Path $out 'current-v3\src') ''
ExportTree 'D:\TangSancai-V3-20261217\tools' (Join-Path $out 'current-v3\tools') ''
foreach($version in @('legacy-v2','current-v3')){
    $folder=Join-Path $out $version
    $rows=@(Get-ChildItem -LiteralPath $folder -Recurse -File|ForEach-Object{[pscustomobject]@{path=$_.FullName.Substring($folder.Length+1).Replace('\','/');size=$_.Length;sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash}})
    $rows|ConvertTo-Json|Set-Content -LiteralPath (Join-Path $folder 'REMOTE_CODE_MANIFEST.json') -Encoding UTF8
}
Compress-Archive -LiteralPath (Join-Path $out 'legacy-v2'),(Join-Path $out 'current-v3') -DestinationPath (Join-Path $out 'code-only.zip')
Get-Item -LiteralPath (Join-Path $out 'code-only.zip')|Select-Object FullName,Length|ConvertTo-Json
