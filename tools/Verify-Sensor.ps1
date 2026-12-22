$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$base = 'D:\TangSancai-V3-20261217'
$socket = New-Object System.Net.WebSockets.ClientWebSocket
$socket.Options.SetRequestHeader('Origin', 'http://127.0.0.1:8767')
$cancel = New-Object System.Threading.CancellationTokenSource
$cancel.CancelAfter(20000)
$rows = New-Object 'System.Collections.Generic.List[object]'
$clock = [Diagnostics.Stopwatch]::StartNew()
try {
    $socket.ConnectAsync([Uri]'ws://127.0.0.1:8767/kinect', $cancel.Token).GetAwaiter().GetResult() | Out-Null
    $buffer = New-Object byte[] 1048576
    while ($clock.ElapsedMilliseconds -lt 10000) {
        $packet = New-Object IO.MemoryStream
        try {
            do {
                $message = $socket.ReceiveAsync([ArraySegment[byte]]::new($buffer), $cancel.Token).GetAwaiter().GetResult()
                if ($message.MessageType -eq [Net.WebSockets.WebSocketMessageType]::Close) { throw 'Sensor socket closed' }
                $packet.Write($buffer, 0, $message.Count)
            } while (!$message.EndOfMessage)
            $bytes = $packet.ToArray()
            if ($bytes.Length -lt 4) { throw 'Incomplete sensor packet' }
            $length = [BitConverter]::ToInt32($bytes, 0)
            if ($length -le 0 -or $length -gt ($bytes.Length - 4)) { throw 'Invalid sensor header' }
            $header = [Text.Encoding]::UTF8.GetString($bytes, 4, $length) | ConvertFrom-Json
            $tracked = 0
            if ($header.joints) {
                $tracked = @($header.joints.PSObject.Properties | Where-Object { $_.Value.tracked }).Count
            }
            $rows.Add([pscustomobject]@{
                frameId=$header.frameId; timestampMs=$header.timestampMs; state=$header.state;
                body=($null -ne $header.bodyId); trackedJoints=$tracked;
                jpegBytes=($bytes.Length - 4 - $length)
            })
        } finally { $packet.Dispose() }
    }
} finally {
    $socket.Dispose()
    $cancel.Dispose()
    $clock.Stop()
}
$frames = @($rows | Where-Object { $_.state -eq 'frame' })
if ($frames.Count -lt 2) { throw 'No continuous real sensor frames' }
$first = $frames[0]
$last = $frames[-1]
$span = $last.timestampMs - $first.timestampMs
if ($span -le 0) { throw 'Sensor timestamps did not advance' }
$report = [ordered]@{
    time=(Get-Date).ToUniversalTime().ToString('o'); device='azure';
    seconds=[Math]::Round($clock.Elapsed.TotalSeconds, 2); packets=$rows.Count;
    framePackets=$frames.Count; sensorFps=[Math]::Round(($last.frameId-$first.frameId)*1000/$span, 2);
    bodyPackets=@($frames | Where-Object body).Count;
    maxTrackedJoints=($frames | Measure-Object trackedJoints -Maximum).Maximum;
    jpegPackets=@($frames | Where-Object { $_.jpegBytes -gt 0 }).Count;
    jpegBytes=($frames | Measure-Object jpegBytes -Sum).Sum;
    health=(Invoke-RestMethod 'http://127.0.0.1:8767/health' -TimeoutSec 5)
}
$report | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $base 'logs\sensor-stream-verification.json') -Encoding UTF8
$report | ConvertTo-Json -Depth 8
