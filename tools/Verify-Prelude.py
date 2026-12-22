"""Replay the deployed five-color flow in a muted, isolated Edge process."""
import json
import sys
import traceback
from pathlib import Path

base = Path(r'D:\TangSancai-V3-20261217')
sys.path.insert(0, str(base / 'tools/python-deps'))
from playwright.sync_api import sync_playwright

report = {'errors': [], 'runs': []}
red_check = '--red' in sys.argv
log = base / 'logs' / ('prelude-red-check.json' if red_check else 'prelude-browser.json')


def save():
    tmp = log.with_suffix('.tmp')
    tmp.write_text(json.dumps(report,indent=2),encoding='utf8')
    tmp.replace(log)


def run(page, color):
    page.goto('http://127.0.0.1:8767/', wait_until='load')
    page.wait_for_function('colorWorkerReady && activePlayer.videoWidth===1872')
    row = page.evaluate("""async color => {
        const waitFor=async f=>{
            const limit=performance.now()+30000;
            while(!f()){
                if(performance.now()>limit)throw new Error('Timeout: '+currentState+' '+activePlayer.currentSrc);
                await new Promise(ok=>setTimeout(ok,20));
            }
        };
        const audio=[];
        const startNode=AudioBufferSourceNode.prototype.start;
        AudioBufferSourceNode.prototype.start=function(...args){
            if(activePlayer.currentSrc.includes('/reveal_')){
                audio.push({start:args[0]-score.context.currentTime+activePlayer.currentTime,
                            duration:this.buffer.duration,offset:args[1]});
            }
            return startNode.apply(this,args);
        };
        window.matchedFigurineId=color;
        mocap.isAbsent=false;
        const start=startCinematicFlow();
        await waitFor(()=>activePlayer.currentSrc.endsWith('/reveal_'+color+'.mp4') && !activePlayer.paused);
        const v=activePlayer;
        await waitFor(()=>v.currentTime>=4.05);
        const cut={src:v.getAttribute('src'),width:v.videoWidth,height:v.videoHeight,
            music:stageCues(v.getAttribute('src')),audio,stillPlaying:!v.paused && v.readyState>=2};
        await start;
        const stats=v.getVideoPlaybackQuality();
        const outcome={color,cut,videoEnded:v.ended,duration:v.duration,endTime:v.currentTime,
            total:stats.totalVideoFrames,dropped:stats.droppedVideoFrames,wait:currentState};
        const arm={leftShoulder:{tracked:true,y:0},leftHip:{tracked:true,y:.5},leftWrist:{tracked:true,y:-.2}};
        const frame=t=>mocap.processFrame({bodyId:'qa',joints:arm,timestampMs:t,rotationSupported:false},null);
        mocap.bodyId='qa';mocap.isAbsent=false;
        for(let t=0;t<400;t+=33)frame(t);
        frame(399);outcome.at399=currentState;frame(400);outcome.at400=currentState;
        await waitFor(()=>currentState==='WAITING_FOR_SPIN');
        arm.leftWrist.y=.10;
        for(let t=0;t<350;t+=33)frame(4000+t);
        frame(4349);outcome.at349=currentState;frame(4350);outcome.at350=currentState;
        await waitFor(()=>activePlayer.currentSrc.endsWith('/'+color+'_to_big.mp4') && !activePlayer.paused);
        outcome.transition=activePlayer.getAttribute('src');
        return outcome;
    }""", color)
    report['runs'].append(row)
    save()
    assert row['videoEnded'] and abs(row['duration']-320/30)<.001
    assert row['cut']['width'] == row['cut']['height'] == 1872 and row['cut']['stillPlaying']
    assert row['cut']['music'][1]['file'].endswith('prelude.mp3')
    assert any(abs(n['start']-4)<.075 and n['duration']>6 for n in row['cut']['audio'])
    assert row['wait']==row['at399']=='STANDBY_WAIT' and row['at400']=='DANCE_LOOP'
    assert row['at349']=='WAITING_FOR_SPIN' and row['at350']=='SPIN_LOOPING'


try:
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(
            executable_path=r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
            headless=True,args=['--mute-audio','--autoplay-policy=no-user-gesture-required'])
        page=browser.new_page(viewport={'width':1920,'height':1920})
        page.add_init_script('window.WebSocket=class {addEventListener(){} close(){}};')
        page.on('pageerror',lambda e:report['errors'].append(str(e)))
        save()
        for name in (['red'] if red_check else ['blue','black','red','white','gray']):
            run(page,name)
        browser.close()
        report['passed']=not report['errors']
        save()
except Exception:
    report['errors'].append(traceback.format_exc())
    save()
    raise
