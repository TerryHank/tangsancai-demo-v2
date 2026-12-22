"""Run on the terminal: actual stream checks plus an isolated browser replay."""
import json
import sys
from pathlib import Path
from urllib.request import urlopen

BASE = Path(r'D:\TangSancai-V3-20261217')
sys.path.insert(0, str(BASE / 'tools/python-deps'))
from playwright.sync_api import sync_playwright

VERSION = 'kinect-orientation-cycle-v1'
report = {'pageErrors': []}
try:
    report['health'] = json.load(urlopen('http://127.0.0.1:8767/health', timeout=10))
    assert report['health']['rotationAlgorithm'] == VERSION
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(
            executable_path=r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
            headless=True, args=['--autoplay-policy=no-user-gesture-required'])
        page = browser.new_page(viewport={'width':1920,'height':1920})
        page.on('pageerror', lambda error: report['pageErrors'].append(str(error)))
        page.goto('http://127.0.0.1:8767/', wait_until='load', timeout=60000)
        page.wait_for_function("mocap?.rotationAlgorithm === 'kinect-orientation-cycle-v1'")
        page.evaluate('window.onUserDetected=()=>{}; window.onUserStill=()=>{}; resetKiosk()')
        report['client'] = page.evaluate('''()=>({algorithm:mocap.rotationAlgorithm,
            captureDevice:mocap.captureDevice,tracker:typeof KinectTurnTracker,
            debugPanel:!!document.querySelector('#cameraTest,#onScreenLogger')})''')
        report['liveStream'] = page.evaluate('''async()=>{
            const socket=mocap.socket, rows=[];
            const observe=({data})=>{
                const n=new DataView(data).getUint32(0,true);
                const h=JSON.parse(new TextDecoder().decode(new Uint8Array(data,4,n)));
                if(h.state==='frame')rows.push({id:h.frameId,time:h.timestampMs,jpeg:data.byteLength>n+4,
                    orientationField:Object.hasOwn(h,'bodyOrientation'),body:h.bodyId!=null,
                    tracked:h.bodyOrientation?.pelvis?.tracked===true,
                    norm:h.bodyOrientation?Math.hypot(h.bodyOrientation.pelvis.x,h.bodyOrientation.pelvis.y,h.bodyOrientation.pelvis.z,h.bodyOrientation.pelvis.w):null});
            };
            socket.addEventListener('message',observe);
            await new Promise(ok=>setTimeout(ok,10000));socket.removeEventListener('message',observe);
            const first=rows[0],last=rows.at(-1), norms=rows.filter(r=>r.norm!==null).map(r=>r.norm);
            return {frames:rows.length,sensorFps:first&&last?(last.id-first.id)*1000/(last.time-first.time):0,
                jpegFrames:rows.filter(r=>r.jpeg).length,orientationFieldFrames:rows.filter(r=>r.orientationField).length,
                bodyFrames:rows.filter(r=>r.body).length,reliablePelvisFrames:rows.filter(r=>r.tracked).length,
                normMin:norms.length?Math.min(...norms):null,normMax:norms.length?Math.max(...norms):null};
        }''')
        assert report['liveStream']['frames'] > 10
        assert report['liveStream']['orientationFieldFrames'] == report['liveStream']['frames']
        page.evaluate('mocap.stop()')
        page.wait_for_timeout(200)
        report['simulatedIntegration'] = page.evaluate('''()=>{
            currentState=AppState.WAITING_FOR_SPIN;spinVideoIndex=0;window.matchedFigurineId='white';
            for(const key of ['presenceTimer','idleOutroTimer','spinResumeTimer','outroDelayTimer'])clearTimeout(window[key]);
            mocap.resetActivity();mocap.isPaused=false;mocap.isPoseTriggerMode=true;mocap.activePoseKey='spread_arms';
            const events=[],original=window.onUserSpin;
            window.onUserSpin=e=>{events.push(e||{});original(e);};
            window.onUserSpin();
            const untaggedIgnored=currentState===AppState.WAITING_FOR_SPIN;
            let time=0;
            function feed(angle,lift=false){
                const q={x:0,y:-Math.sin(angle/2),z:0,w:Math.cos(angle/2),tracked:true},joints={};
                for(const part of ['Shoulder','Hip'])for(const [side,sign] of [['left',1],['right',-1]]){
                    const w=part==='Shoulder'?.36:.24;
                    joints[side+part]={x:sign*Math.cos(angle)*w/2,y:part==='Shoulder'?-.25:.25,z:2+sign*Math.sin(angle)*w/2,tracked:true};
                }
                if(lift)joints.leftWrist={x:.2,y:-.6,z:2,tracked:true};
                mocap.processFrame({state:'frame',device:'azure',bodyId:'isolated-replay',timestampMs:time+=33,joints,bodyOrientation:{pelvis:q,chest:q}},null);
            }
            for(let i=0;i<40;i++)feed(0,true);
            const armIgnored=currentState===AppState.WAITING_FOR_SPIN;
            for(let i=0;i<90;i++)feed(i/89*Math.PI);
            for(let i=0;i<90;i++)feed((1-i/89)*Math.PI);
            for(let i=0;i<30;i++)feed(0);
            const halfTurnIgnored=currentState===AppState.WAITING_FOR_SPIN;
            for(let i=0;i<150;i++)feed(i/149*2*Math.PI);
            for(let i=0;i<30;i++)feed(2*Math.PI);
            return {untaggedIgnored,armIgnored,halfTurnIgnored,state:currentState,
                confirmedEvents:events.filter(e=>e.source==='kinect-orientation-cycle-v1').length};
        }''')
        replay = report['simulatedIntegration']
        assert replay['untaggedIgnored'] and replay['armIgnored'] and replay['halfTurnIgnored']
        assert replay['confirmedEvents'] == 1 and replay['state'] == 'SPIN_LOOPING'
        page.wait_for_function("activePlayer.currentSrc.endsWith('white_to_big.mp4') && activePlayer.currentTime>0", timeout=30000)
        report['simulatedTransitionSource'] = page.evaluate('activePlayer.currentSrc')
        assert not report['pageErrors'], report['pageErrors']
        browser.close()
    report['passed'] = True
except Exception as error:
    report['passed'] = False
    report['error'] = repr(error)
    raise
finally:
    (BASE / 'logs/orientation-verification.json').write_text(json.dumps(report,ensure_ascii=True,indent=2),encoding='utf8')
print(json.dumps(report,ensure_ascii=True))
