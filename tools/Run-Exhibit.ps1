param([switch]$InspectOnly)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$base = 'D:\TangSancai-V3-20261217'
$edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$profileDir = Join-Path $base 'browser-profile'
$taskSession = (Get-Process -Id $PID).SessionId

if (-not ('TangExhibitWindow' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
public static class TangExhibitWindow {
    [StructLayout(LayoutKind.Sequential)]
    public struct Rect {
        public int Left, Top, Right, Bottom;
        public override string ToString() { return String.Format("{0},{1},{2},{3}", Left,Top,Right,Bottom); }
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Point { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)]
    struct MonitorInfo { public int Size; public Rect Monitor, Work; public int Flags; }
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string title);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);
    [DllImport("user32.dll", SetLastError=true)] static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
    [DllImport("user32.dll", SetLastError=true)] static extern bool GetWindowRect(IntPtr window, out Rect rect);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint flags);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point pt);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll", SetLastError=true)] static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int w, int h, uint flags);
    public static IntPtr Tray() { return FindWindow("Shell_TrayWnd",null); }
    public static string Desktop() {
        var tray=Tray();
        return tray==IntPtr.Zero ? "" : tray.ToString()+" "+Bounds(tray,true);
    }
    public static Rect Bounds(IntPtr window, bool screen) {
        var prior = SetThreadDpiAwarenessContext(new IntPtr(-4));
        try {
            if (screen) {
                var info = new MonitorInfo();
                info.Size=Marshal.SizeOf(info);
                if(!GetMonitorInfo(MonitorFromWindow(window,2),ref info))throw new Win32Exception();
                return info.Monitor;
            }
            Rect box;
            if(!GetWindowRect(window,out box))throw new Win32Exception();
            return box;
        } finally { SetThreadDpiAwarenessContext(prior); }
    }
    public static bool Foreground(IntPtr window) { return GetForegroundWindow()==window; }
    public static string Bottom(IntPtr window) {
        var prior = SetThreadDpiAwarenessContext(new IntPtr(-4));
        try {
            var area=Bounds(window,true);
            var probe=new Point{X=(area.Left+area.Right)/2,Y=area.Bottom-12};
            var top=GetAncestor(WindowFromPoint(probe),2);
            return top==window ? "exhibit" : top==Tray() ? "taskbar" : "other";
        } finally { SetThreadDpiAwarenessContext(prior); }
    }
    [ComImport,Guid("602D4995-B13A-429B-A66E-1935E44F4317"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ITaskbarList2 {
        void HrInit();
        void AddTab(IntPtr hwnd);
        void DeleteTab(IntPtr hwnd);
        void ActivateTab(IntPtr hwnd);
        void SetActiveAlt(IntPtr hwnd);
        void MarkFullscreenWindow(IntPtr hwnd, [MarshalAs(UnmanagedType.Bool)]bool fullscreen);
    }
    public static void EnsureFullscreen(IntPtr window, uint processId, bool pin) {
        uint owner;
        GetWindowThreadProcessId(window,out owner);
        if (owner!=processId || window==IntPtr.Zero)throw new InvalidOperationException("Exhibit window changed");
        var prior = SetThreadDpiAwarenessContext(new IntPtr(-4));
        try {
            var r=Bounds(window,true);
            // Only position our dedicated kiosk. Never hide or change the Windows taskbar.
            if (!SetWindowPos(window,pin?new IntPtr(-1):IntPtr.Zero,r.Left,r.Top,
                r.Right-r.Left,r.Bottom-r.Top,0x0040))throw new Win32Exception();
            var shell=(ITaskbarList2)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("56FDF344-FD6D-11D0-958A-006097C9A090")));
            try {shell.HrInit();shell.MarkFullscreenWindow(window,true);}
            finally {Marshal.ReleaseComObject(shell);}
        } finally { SetThreadDpiAwarenessContext(prior); }
    }
}
'@
}

function Get-ExhibitWindow {
    $match = Get-CimInstance Win32_Process -Filter "Name='msedge.exe' AND SessionId=$taskSession" |
        Where-Object { $_.CommandLine -like '*--kiosk http://127.0.0.1:8767/*' -and
            $_.CommandLine.Contains($profileDir) -and $_.CommandLine -notmatch '--type=' }
    foreach ($item in $match) {
        $process = Get-Process -Id $item.ProcessId -ErrorAction SilentlyContinue
        if ($process -and $process.MainWindowHandle -ne [IntPtr]::Zero) { return $process }
    }
}

function Get-ExhibitState($process) {
    if (!$process) { return [ordered]@{ found=$false; session=$taskSession } }
    $handle=$process.MainWindowHandle
    $bounds=[TangExhibitWindow]::Bounds($handle,$false).ToString()
    $display=[TangExhibitWindow]::Bounds($handle,$true).ToString()
    return [ordered]@{found=$true; session=$taskSession; process=$process.Id; screen=$display; window=$bounds
        fills=($display -eq $bounds); foreground=[TangExhibitWindow]::Foreground($handle)
        bottom=[TangExhibitWindow]::Bottom($handle); time=(Get-Date).ToString('o')}
}

if ($InspectOnly) {
    Get-ExhibitState (Get-ExhibitWindow) | ConvertTo-Json
    return
}

$ready=$false
$stable=0
$last=''
for ($i=0; $i -lt 90; $i++) {
    $current=[TangExhibitWindow]::Desktop()
    if ($current -and $current -eq $last) { $stable++ } else { $stable=0 }
    $last=$current
    if (!$ready) {
        try { $ready=(Invoke-RestMethod 'http://127.0.0.1:8767/health' -TimeoutSec 2).version -eq 'V3' }
        catch { $ready=$false }
    }
    if ($ready -and $stable -ge 6) { break }
    Start-Sleep -Milliseconds 500
}
if (!$ready) { throw 'V3 bridge did not start' }
$process=Get-ExhibitWindow
if (!$process) {
    $arguments='--kiosk http://127.0.0.1:8767/ --edge-kiosk-type=fullscreen --no-first-run --autoplay-policy=no-user-gesture-required --user-data-dir="' + $profileDir + '"'
    Start-Process -FilePath $edge -ArgumentList $arguments -WindowStyle Normal
    for($i=0; $i -lt 30; $i++) {
        Start-Sleep -Milliseconds 500
        $process=Get-ExhibitWindow
        if ($process) {break}
    }
}
if (!$process) {throw 'Exhibit Edge window not found'}
$before=Get-ExhibitState $process
$repairs=0
$nextLog=[DateTime]::MinValue
while (!$process.HasExited) {
    $process.Refresh()
    $handle=$process.MainWindowHandle
    if ($handle -eq [IntPtr]::Zero -or [TangExhibitWindow]::IsIconic($handle)) {
        Start-Sleep -Seconds 1
        continue
    }
    $state=Get-ExhibitState $process
    $repair=($repairs -eq 0 -or !$state.fills -or $state.bottom -eq 'taskbar')
    if ($repair) {
        [TangExhibitWindow]::EnsureFullscreen($handle,$process.Id,$true)
        $repairs++
        Start-Sleep -Milliseconds 250
    }
    if ($repair -or [DateTime]::UtcNow -ge $nextLog) {
        $after=Get-ExhibitState $process
        [ordered]@{before=$before;after=$after;repairs=$repairs;watcher=$PID} | ConvertTo-Json -Depth 4 |
            Set-Content -Encoding UTF8 -LiteralPath (Join-Path $base 'logs\fullscreen-start.json')
        $nextLog=[DateTime]::UtcNow.AddSeconds(30)
    }
    Start-Sleep -Seconds 1
}
