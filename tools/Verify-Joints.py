"""Check the exhibit browser's live overlay and a known skeleton sequence. No photos saved."""
import json
import sys
import traceback
from pathlib import Path

base = Path(r'D:\TangSancai-V3-20261217')
sys.path.insert(0, str(base / 'tools/python-deps'))
from playwright.sync_api import sync_playwright

staged = '--staged' in sys.argv
log = base / 'logs' / ('joints-staged.json' if staged else 'joints-live-check.json')
result = {'errors': [], 'staged': staged, 'passed': False}


def verify(page, frames):
    page.on('pageerror', lambda error: result['errors'].append(str(error)))
    page.on('console', lambda msg: result.setdefault('socketErrors', []).append(msg.text[:200])
            if 'WebSocket' in msg.text and msg.type=='error' and len(result.get('socketErrors',[]))<3 else None)
    page.goto('http://127.0.0.1:8767/' + ('test-joints-v3.html' if staged else ''), wait_until='load')
    page.evaluate('window.onUserDetected=()=>{}')
    page.wait_for_timeout(2500)
    result['init']=page.evaluate("""() => ({worker: colorWorkerReady, image: webcamElement.naturalWidth,
        video:activePlayer.videoWidth, src:activePlayer.currentSrc, err:activePlayer.error?.message,
        connected:mocap.socket?.readyState, body:mocap.bodyId!=null,
        capture:typeof KinectJointStabilizer, sourceReady:!!previewUrl})""")
    log.write_text(json.dumps(result,indent=2), encoding='utf8')
    page.wait_for_function('colorWorkerReady && webcamElement.naturalWidth===1280 && activePlayer.videoWidth===1872',timeout=12000)
    result['replay'] = page.evaluate("""rows => {
        const engine=new MotionCaptureEngine({onFrame:f=>last=f,onStatus(){}});
        let last;
        const raw={}, shown={};
        let previous=null, missing=0, flicker=0, before=0, after=0,people=0;
        for(const f of rows){
            engine.processFrame(f,true);
            if(f.bodyId!=null)people++;
            if(f.bodyId!=null && f.bodyId===previous?.bodyId){
                for(const name of Object.keys(f.joints)){
                    const x=f.colorJoints?.[name], y=last.previewJoints[name];
                    if(Boolean(x)!==Boolean(raw[name]))missing++;
                    if(Boolean(y)!==Boolean(shown[name]))flicker++;
                    if(x && raw[name])before=Math.max(before,Math.hypot(1280*(x.x-raw[name].x),720*(x.y-raw[name].y)));
                    if(y && shown[name])after=Math.max(after,Math.hypot(1280*(y.x-shown[name].x),720*(y.y-shown[name].y)));
                }
            }
            for(const name of Object.keys(f.joints||{})){
                raw[name]=f.colorJoints?.[name];shown[name]=last.previewJoints[name];
            }
            previous=f;
        }
        return {people,missing,flicker,before,after};
    }""", frames)
    check = result['replay']
    assert check['people'] and check['flicker'] < check['missing'] and check['after'] < check['before']
    result['live'] = page.evaluate("""async () => {
        const start=performance.now(), onFrame=mocap.onFrame;
        let loads=0, packets=0, filtered=0, people=0, matched=0, drawn=0;
        mocap.onFrame=(f,b)=>{
            packets++;
            if(f.previewJoints)filtered++;
            if(f.bodyId!=null)people++;
            onFrame(f,b);
            if(f.previewJoints===previewJoints)matched++;
        };
        webcamElement.addEventListener('load',()=>{
            loads++;
            if(previewJoints&&Object.keys(previewJoints).length)drawn++;
        });
        const player=activePlayer, quality=player.getVideoPlaybackQuality();
        await new Promise(ok=>setTimeout(ok,10000));
        const seconds=(performance.now()-start)/1000;
        const end=player.getVideoPlaybackQuality();
        const frame=document.getElementById('webcamPIP').getBoundingClientRect();
        return {packets,filtered,matched,loads,people,drawn,seconds,
                previewFps:loads/seconds,stageFps:(end.totalVideoFrames-quality.totalVideoFrames)/seconds,
                dropped:end.droppedVideoFrames-quality.droppedVideoFrames,
                width:frame.width,height:frame.height,workerReady:colorWorkerReady};
    }""")
    info = result['live']
    assert info['matched']==info['packets']==info['filtered'] and info['loads']>0
    assert info['height']>info['width'] and info['workerReady'] and not result['errors']
    # Use real timestamped coordinates against an empty JPEG, isolating the rendered overlay.
    result['canvas'] = page.evaluate("""async rows => {
        mocap.stop();
        window.isColorLocked=true;
        const canvas=document.createElement('canvas');
        canvas.width=1280;canvas.height=720;
        const image=await new Promise(ok=>canvas.toBlob(ok,'image/jpeg'));
        const replay=new MotionCaptureEngine({onFrame:receiveColorFrame,onStatus(){}});
        replay.pause();
        const paint=async frame=>{
            const loaded=new Promise((ok,fail)=>{
                const timeout=setTimeout(()=>fail(new Error('missing image load')),2000);
                webcamElement.addEventListener('load',()=>{clearTimeout(timeout);ok();},{once:true});
            });
            replay.processFrame(frame,image);
            await loaded;
        };
        let points=0,missing=0,held=0;
        for(const row of rows.filter(f=>f.bodyId!=null)){
            await paint(row);
            const w=jointPreview.width,h=jointPreview.height;
            const width=h*1280/720;
            for(const [key,point] of Object.entries(previewJoints)){
                const x=Math.floor(w/2+(point.x-.5)*width);
                const y=Math.floor(h*point.y);
                if(x<1||x>=w-1||y<1||y>=h-1)continue;
                points++;
                if(!row.colorJoints[key])held++;
                if(!jointPen.getImageData(x,y,1,1).data[3])missing++;
            }
        }
        const last=rows.at(-1);
        await paint({...last,timestampMs:last.timestampMs+33,bodyId:'different',joints:{},colorJoints:{}});
        const cleared=jointPen.getImageData(0,0,jointPreview.width,jointPreview.height).data.every(n=>n===0);
        return {points,missing,held,cleared};
    }""", frames)
    painted = result['canvas']
    assert painted['points']>0 and painted['held']>0 and painted['missing']==0 and painted['cleared']


try:
    with sync_playwright() as runtime:
        browser=runtime.chromium.launch(
            executable_path=r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
            headless=True,args=['--mute-audio','--autoplay-policy=no-user-gesture-required'])
        page=browser.new_page(viewport={'width':1920,'height':1920})
        frames=[json.loads(line) for line in (base/'logs/joints-live.ndjson').read_text('utf8').splitlines()]
        verify(page, frames)
        browser.close()
        result['passed']=True
except Exception:
    result['errors'].append(traceback.format_exc())
    raise
finally:
    log.write_text(json.dumps(result,indent=2), encoding='utf8')
