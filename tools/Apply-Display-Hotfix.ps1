$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$base = 'D:\TangSancai-V3-20261217'
$path = Join-Path $base 'releases\20261217-kinect\web\index.html'
$backup = Join-Path $base 'logs\index.before-display-fix.html'
$html = [IO.File]::ReadAllText($path, [Text.Encoding]::UTF8)
if ($html.Contains('/* Exhibit display hotfix */')) { throw 'Display patch already applied' }
if (!(Test-Path -LiteralPath $backup)) { Copy-Item -LiteralPath $path -Destination $backup }
$style = @'
        /* Exhibit display hotfix */
        #toastContainer { position: fixed; right: 0; bottom: 0; }
        #webcamPIP {
            display: flex !important; position: fixed; top: 16px; right: 16px;
            width: clamp(200px, 22vw, 420px); height: auto; aspect-ratio: 16 / 9;
        }
        #webcam { object-fit: contain; }
'@
if (!$html.Contains('    </style>')) { throw 'Unexpected production HTML' }
$html = $html.Replace('    </style>', $style + "`r`n    </style>")
[IO.File]::WriteAllText($path, $html, [Text.UTF8Encoding]::new($false))
[pscustomobject]@{time=(Get-Date).ToUniversalTime().ToString('o');file=$path;backup=$backup;sha256=(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $base 'logs\display-patch.json') -Encoding UTF8
Stop-ScheduledTask -TaskName 'TangSancai-V3-Exhibit'
Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object {
    $_.CommandLine -match 'TangSancai-V3-20261217\\browser-profile' -and $_.CommandLine -notmatch '--type='
} | ForEach-Object { Stop-Process -Id $_.ProcessId -ErrorAction SilentlyContinue }
& (Join-Path $base 'tools\Launch-Exhibit.ps1')
