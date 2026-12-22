"""Run on the exhibition terminal; use installed Edge and isolated test dependencies."""
import json
import sys
import urllib.request
from pathlib import Path

BASE = Path(r'D:\TangSancai-V3-20261217')
RELEASE = BASE / 'releases/20261217-kinect'
sys.path.insert(0, str(BASE / 'tools/python-deps'))
from playwright.sync_api import sync_playwright


def main():
    report = {'pageErrors': [], 'video': [], 'audio': []}
    html = (RELEASE / 'web/index.html').read_text('utf8')
    assert all(term not in html for term in [
        'id="cameraTest"', 'id="onScreenLogger"', 'WebcamCaptureEngine', 'alert('
    ])
    report['health'] = json.load(urllib.request.urlopen('http://127.0.0.1:8767/health', timeout=10))
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(
            executable_path=r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
            headless=True, args=['--autoplay-policy=no-user-gesture-required'])
        page = browser.new_page(viewport={'width': 1080, 'height': 1080})
        page.on('pageerror', lambda error: report['pageErrors'].append(str(error)))
        page.goto('http://127.0.0.1:8767/', wait_until='load', timeout=60000)
        page.wait_for_timeout(5000)
        report['initial'] = page.evaluate('''() => ({state:currentState,
            videos:[...document.querySelectorAll('video')].map(v=>({src:v.currentSrc,
                width:v.videoWidth,height:v.videoHeight,time:v.currentTime,
                paused:v.paused,error:v.error?.message,ready:v.readyState})),
            h265:document.createElement('video').canPlayType('video/mp4; codecs="hvc1.1.6.L120.90"')})''')
        (BASE / 'logs/browser-initial.json').write_text(json.dumps(report, indent=2), encoding='utf8')
        page.wait_for_function('colorWorkerReady === true', timeout=90000)
        page.wait_for_function('activePlayer.videoWidth === 1872 && !activePlayer.paused', timeout=30000)
        report['startup'] = page.evaluate('''() => ({title:document.title, state:currentState,
            engine:mocap.constructor.name, workerReady:colorWorkerReady,
            audioState:score.context.state, source:activePlayer.getAttribute('src'),
            width:activePlayer.videoWidth,height:activePlayer.videoHeight,
            previewHidden:getComputedStyle(document.getElementById('webcamPIP')).display==='none',
            debugPanel:!!document.querySelector('#cameraTest,#onScreenLogger')})''')
        assert report['startup']['engine'] == 'MotionCaptureEngine'
        assert report['startup']['previewHidden'] and not report['startup']['debugPanel']
        assert report['startup']['audioState'] == 'running'
        # Decode every shipped soundtrack using the same WebAudio path as the exhibition.
        audio = sorted((RELEASE / 'web/assets/audio/1872').glob('*.mp3'))
        assert len(audio) == 11
        for path in audio:
            relative = path.relative_to(RELEASE / 'web').as_posix()
            value = page.evaluate('''async path => {
                const buffer=await score.load(path);
                return {path, duration:buffer?.duration, channels:buffer?.numberOfChannels};
            }''', relative)
            report['audio'].append(value)
            assert value.get('duration', 0) > 0, value
        # Decode actual video frames from every clip; this is a software playback check,
        # independent of physical Kinect availability and source repeated-frame content.
        videos = sorted((RELEASE / 'web/video/1872').glob('*.mp4'))
        assert len(videos) == 38
        for path in videos:
            relative = path.relative_to(RELEASE / 'web').as_posix()
            value = page.evaluate('''async path => {
                const v=document.createElement('video');
                v.muted=true;v.playsInline=true;v.preload='auto';
                v.style.cssText='position:absolute;width:320px;height:320px;left:0;top:0';
                document.body.appendChild(v);
                try {
                    v.src=path;
                    await Promise.race([
                        new Promise((ok,no)=>{v.onloadeddata=ok;v.onerror=()=>no(new Error(path+': '+v.error?.message));}),
                        new Promise((_,no)=>setTimeout(()=>no(new Error(path+': decode timeout')),15000))]);
                    await v.play();
                    await new Promise(ok=>setTimeout(ok,path.includes('outro')?1500:350));
                    const q=v.getVideoPlaybackQuality();
                    return {path,width:v.videoWidth,height:v.videoHeight,duration:v.duration,
                        time:v.currentTime,totalFrames:q.totalVideoFrames,droppedFrames:q.droppedVideoFrames};
                } finally {v.pause();v.removeAttribute('src');v.load();v.remove();}
            }''', relative)
            report['video'].append(value)
            assert value['width'] == value['height'] == 1872 and value['time'] > 0, value
        page.screenshot(path=str(BASE / 'logs/standby-headless.png'))
        assert not report['pageErrors'], report['pageErrors']
        browser.close()
    report['passed'] = True
    return report


if __name__ == '__main__':
    try:
        result = main()
    except Exception as error:
        result = {'passed': False, 'error': repr(error)}
        raise
    finally:
        if 'result' in globals():
            (BASE / 'logs/browser-verification.json').write_text(
                json.dumps(result, indent=2, ensure_ascii=False), encoding='utf8')
    print(json.dumps(result, ensure_ascii=False))
