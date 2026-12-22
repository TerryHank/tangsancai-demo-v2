"""Verify each real V3 dance -> flower -> next cue transition in an isolated muted Edge."""
import json
import sys
import traceback
from pathlib import Path

base = Path(r'D:\TangSancai-V3-20261217')
sys.path.insert(0, str(base / 'tools/python-deps'))
from playwright.sync_api import sync_playwright

black_check = '--black' in sys.argv
log = base / 'logs' / ('flower-black-check.json' if black_check else 'flower-browser.json')
report = {'runs': [], 'errors': []}


def save():
    temp = log.with_suffix('.tmp')
    temp.write_text(json.dumps(report, indent=2), encoding='utf8')
    temp.replace(log)


def run(page, color):
    page.goto('http://127.0.0.1:8767/', wait_until='load')
    page.wait_for_function('colorWorkerReady && activePlayer.videoWidth === 1872')
    info = page.evaluate("""async color => {
        const until=async predicate=>{
            const limit=performance.now()+18000;
            while(!predicate()){
                if(performance.now()>limit)throw new Error('Timeout '+currentState+' '+activePlayer.currentSrc);
                await new Promise(resolve=>setTimeout(resolve,20));
            }
        };
        window.matchedFigurineId=color;
        window.isColorLocked=true;
        window.specialStepIndices=drawSpecialSteps();
        currentState=AppState.STANDBY_WAIT;
        await triggerMainDance();
        const dance=activePlayer.getAttribute('src');
        if(currentState!==AppState.WAITING_FOR_SPIN) throw new Error('No spin cue');
        window.onUserSpin();
        const clip=activePlayer;
        await until(()=>clip.currentTime>.35 && !clip.paused);
        const src=clip.getAttribute('src');
        const cue=stageCues(src)[0].file;
        const playing=score.player===clip && score.nodes.length>0 && score.context.state==='running';
        const expectedNext=editionVideo(spinClip(color,1,window.specialStepIndices));
        await until(()=>currentState===AppState.WAITING_FOR_SPIN_RESUME);
        const stats=clip.getVideoPlaybackQuality();
        const result={color,dance,src,cue,playing,width:clip.videoWidth,height:clip.videoHeight,
            endTime:clip.currentTime,duration:clip.duration,ended:clip.ended,
            total:stats.totalVideoFrames,dropped:stats.droppedVideoFrames,expectedNext};
        window.onUserSpin();
        await until(()=>!activePlayer.paused && activePlayer.currentTime>.2);
        result.next=activePlayer.getAttribute('src');
        return result;
    }""",color)
    report['runs'].append(info)
    save()
    assert info['dance']==f'video/1872/{color}_dance.mp4'
    assert info['src']==f'video/1872/{color}_to_big.mp4'
    assert info['playing'] and info['cue']=='assets/audio/1872/color_to_big.mp3'
    assert info['width']==info['height']==1872 and info['ended']
    # The 120-frame video ends at 4.0, but the delivered AAC track extends the MP4.
    assert abs(info['duration']-4.017029)<.001 and abs(info['endTime']-info['duration'])<.001
    assert info['next']==info['expectedNext'] and 'big_flower_to_round' in info['next']


try:
    with sync_playwright() as runtime:
        browser=runtime.chromium.launch(
            executable_path=r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
            headless=True, args=['--mute-audio','--autoplay-policy=no-user-gesture-required'])
        page=browser.new_page(viewport={'width':1920,'height':1920})
        page.add_init_script('window.WebSocket=class {addEventListener(){} close(){}};')
        page.on('pageerror',lambda e:report['errors'].append(str(e)))
        save()
        for name in (['black'] if black_check else ['red','blue','black','white','gray']):
            run(page,name)
        browser.close()
        report['passed']=not report['errors']
        save()
except Exception:
    report['errors'].append(traceback.format_exc())
    save()
    raise
