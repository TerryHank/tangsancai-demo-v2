"""Check the real ending assets, music and return to standby on the terminal."""
import json
import sys
import traceback
from pathlib import Path

base = Path(r'D:\TangSancai-V3-20261217')
sys.path.insert(0, str(base / 'tools/python-deps'))
from playwright.sync_api import sync_playwright

report = {'runs': [], 'errors': []}
log = base / 'logs/latest-outro-browser.json'


def save():
    temp = log.with_suffix('.tmp')
    temp.write_text(json.dumps(report, indent=2),encoding='utf8')
    temp.replace(log)


def check(page, color):
    result = page.evaluate("""async color=>{
        const wait=(event,el)=>new Promise((ok,fail)=>{
            const timer=setTimeout(()=>fail(new Error(event+' timeout')),18000);
            el.addEventListener(event,()=>{clearTimeout(timer);ok(performance.now());},{once:true});
        });
        window.matchedFigurineId=color;
        window.isColorLocked=true;
        const previous=activePlayer;
        currentState=AppState.WAITING_FOR_SPIN_RESUME;
        window.onUserStill(true);
        const v=activePlayer;
        const ended=wait('ended',v);
        const replay=wait('playing',previous);
        await wait('playing',v);
        await new Promise(ok=>setTimeout(ok,600));
        const src=v.getAttribute('src'),duration=v.duration;
        const music=score.player===v && score.nodes.length>0 && score.context.state==='running';
        const cue=stageCues(src)[0].file;
        const width=v.videoWidth,height=v.videoHeight;
        const at=await ended;
        const endTime=v.currentTime;
        const q=v.getVideoPlaybackQuality();
        const returned=await replay;
        return {color,src,width,height,duration,endTime,total:q.totalVideoFrames,dropped:q.droppedVideoFrames,
            music,cue,delayMs:returned-at,state:currentState,next:activePlayer.getAttribute('src'),
            overlay:!!document.querySelector('#outroBlessingOverlay,#outroBlessingText,#blessingSparksCanvas'),
            reset:!window.isColorLocked && !colorSamples.length && !window.specialStepIndices.length};
    }""",color)
    report['runs'].append(result)
    save()
    assert result['src']==f'video/1872/{color}_outro.mp4' and result['width']==result['height']==1872
    assert abs(result['duration']-314/30)<.001 and abs(result['endTime']-result['duration'])<.001
    assert result['music'] and result['cue']=='assets/audio/1872/outro.mp3'
    assert not result['overlay'] and result['state']=='STANDBY_LOOP' and result['reset']
    assert result['next']=='video/1872/intro.mp4' and 0<=result['delayMs']<1000


try:
    with sync_playwright() as runtime:
        browser=runtime.chromium.launch(
            executable_path=r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
            headless=True,args=['--mute-audio','--autoplay-policy=no-user-gesture-required'])
        page=browser.new_page(viewport={'width':1920,'height':1920})
        page.add_init_script('window.WebSocket=class {addEventListener(){} close(){}};')
        page.on('pageerror',lambda e:report['errors'].append(str(e)))
        page.goto('http://127.0.0.1:8767/',wait_until='load')
        page.wait_for_function('colorWorkerReady && activePlayer.videoWidth===1872')
        for name in ('black','white','gray','blue','red'):
            check(page,name)
        browser.close()
        report['passed']=not report['errors']
        save()
except Exception:
    report['errors'].append(traceback.format_exc())
    save()
    raise
