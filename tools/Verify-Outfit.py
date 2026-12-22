"""Run on the terminal, mute the test browser, and use only the project's red shirt fixture."""
import json
import sys
import traceback
from pathlib import Path

BASE = Path(r'D:\TangSancai-V3-20261217')
sys.path.insert(0, str(BASE / 'tools/python-deps'))
from playwright.sync_api import sync_playwright

patch = BASE / 'downloads/outfit-v1'
staged = '--staged' in sys.argv
log = BASE / 'logs' / ('outfit-staged.json' if staged else 'outfit-live.json')
if '--round' in sys.argv:
    log = BASE / 'logs/outfit-round.json'
report = {'staged': staged, 'errors': [], 'clothes': [], 'outros': []}


def save():
    temp = log.with_suffix('.tmp')
    temp.write_text(json.dumps(report, ensure_ascii=True, indent=2), encoding='utf8')
    temp.replace(log)


def test_page(page):
    page.on('pageerror', lambda error: report['errors'].append(str(error)))
    # Do not request the camera or let a visitor affect this isolated replay.
    page.add_init_script("window.WebSocket=class {addEventListener(){} close(){}};")
    page.route('**/old-worker.js', lambda route: route.fulfill(
        path=BASE / 'tools/original-worker.js', content_type='application/javascript'))
    if staged:
        page.route('**/index.html', lambda route: route.fulfill(
            path=patch / 'index.html', content_type='text/html; charset=utf-8'))
        page.route('**/clothing_color_worker.js*', lambda route: route.fulfill(
            path=patch / 'clothing_color_worker.js', content_type='application/javascript; charset=utf-8'))
    page.goto('http://127.0.0.1:8767/index.html', wait_until='load')
    page.wait_for_function('colorWorkerReady && activePlayer.videoWidth===1872', timeout=45000)
    page.evaluate("""async () => {
        const fixture = new Image();
        fixture.src='assets/simulation/red-shirt.jpg';
        await fixture.decode();
        const oldWorker = new Worker('old-worker.js');
        await new Promise((ok,fail)=>{
            oldWorker.onmessage=({data})=>data.ready?ok():fail(new Error(data.error));
            oldWorker.onerror=e=>fail(new Error(e.message));
        });
        const projection = {rightShoulder:{x:.64,y:.26},leftShoulder:{x:.92,y:.25},
            rightHip:{x:.55,y:.61},leftHip:{x:.95,y:.63}};
        const waitResult = worker => new Promise((ok,fail)=>{
            const timeout=setTimeout(()=>fail(new Error('Segmentation timeout')),10000);
            worker.addEventListener('message',({data})=>{
                clearTimeout(timeout);
                data.error ? fail(new Error(data.error)) : ok(data.result);
            },{once:true});
        });
        let id=0;
        window.runFabric = async ({rgb,missingHip,bodyId})=>{
            const c=document.createElement('canvas');
            c.width=fixture.width;c.height=fixture.height;
            const ctx=c.getContext('2d',{willReadFrequently:true});
            ctx.drawImage(fixture,0,0);
            // Synthetic input only. Preserve fabric shading. No test image is written.
            if(rgb){
                const data=ctx.getImageData(0,0,c.width,c.height);
                for(let i=4*150*c.width;i<data.data.length;i+=4){
                    const [r,g,b]=data.data.subarray(i,i+3);
                    if(r>1.65*g && r>1.45*b){
                        for(let k=0;k<3;k++) data.data[i+k]=rgb[k]*r/161;
                    }
                }
                ctx.putImageData(data,0,0);
            }
            const image=await new Promise(ok=>c.toBlob(ok,'image/jpeg',.92));
            const frameId=++id;
            let previous=null;
            if(!missingHip && !bodyId){
                const oldResult=waitResult(oldWorker);
                oldWorker.postMessage({frameId,round:id,joints:projection,image});
                previous=await oldResult;
            }
            const colorJoints={...projection};
            if(missingHip) {delete colorJoints.leftHip;delete colorJoints.rightHip;}
            nextColorSampleAt=0;
            const response=waitResult(colorWorker);
            receiveColorFrame({bodyId:bodyId||'sample-'+id,frameId,colorJoints},image);
            const result=await response;
            const winner=h=>Object.entries(h).sort((a,b)=>b[1]-a[1])[0][0];
            if(!missingHip && bodyId) window.lastReplay={image,colorJoints};
            return {prior:previous?winner(previous.histogram):null,
                matched:window.matchedFigurineId,pixels:result.pixels,accepted:colorSamples.length,histogram:result.histogram};
        };
    }""")
    cases = [('black', [60,68,84]), ('black',[76,84,108]), ('black',[84,84,92]),
             ('black',[38,40,43]), ('black',[85,90,103]), ('black',[83,80,75]),
             ('gray',[128,128,128]), ('gray',[112,118,130]), ('gray',[153,145,140]),
             ('blue',[22,47,101]), ('blue',[32,91,190]), ('blue',[72,147,215]),
             ('red',None), ('red',[134,44,47]), ('white',[215,218,223])]
    if '--round' in sys.argv:
        report['round'] = page.evaluate("""async () => {
            const seen=[];
            document.addEventListener('playing',event=>{
                if(event.target.tagName==='VIDEO') seen.push(event.target.getAttribute('src'));
            },true);
            const samePerson = rgb=>runFabric({rgb,bodyId:'round-black'});
            for (const rgb of [[60,68,84],[84,84,92],[76,84,108],[22,47,101],[83,80,75]]){
                await samePerson(rgb);
            }
            const {image,colorJoints}=window.lastReplay;
            const before=window.matchedFigurineId;
            mocap.bodyId='round-black';
            mocap.processFrame({bodyId:'round-black',timestampMs:100,frameId:100,joints:{},colorJoints},image);
            const waitFor=async pred=>{
                const until=performance.now()+45000;
                while(!pred()){
                    if(performance.now()>until) throw new Error('Replay timeout: '+currentState+' '+seen.join(','));
                    await new Promise(ok=>setTimeout(ok,40));
                }
            };
            await waitFor(()=>currentState===AppState.INTRO_REVEAL);
            acceptColorSample({data:{round:colorRound,result:{pixels:10000,histogram:{'蓝':10000,'黑':0,'灰':0,'红':0,'白':0}}}});
            const locked=window.matchedFigurineId;
            await waitFor(()=>currentState===AppState.STANDBY_WAIT);
            await waitFor(()=>currentState===AppState.OUTRO_VIDEO);
            await waitFor(()=>currentState===AppState.STANDBY_LOOP && seen.at(-1)?.endsWith('/intro.mp4'));
            return {before,locked,seen,reset:colorSamples.length===0 && !window.isColorLocked && colorBody===null};
        }""")
        row = report['round']
        assert row['before'] == row['locked'] == 'black' and row['reset']
        assert row['seen'][-4:] == [f'video/1872/{name}.mp4' for name in
                                     ['curtain', 'reveal_black', 'black_outro', 'intro']]
        report['failures'] = []
        return
    for expected, rgb in cases:
        for partial in (False, True):
            inputs = {'rgb':rgb,'missingHip':partial}
            output = page.evaluate('params=>runFabric(params)',inputs)
            report['clothes'].append(dict(**inputs, **output, expected=expected))
            save()
    report['failures'] = [r for r in report['clothes'] if r['accepted'] != 1 or r['matched'] != r['expected']]
    save()
    if not staged:
        return
    for color in ['black','gray','red','blue','white']:
        result = page.evaluate("""async color=>{
            const wait=(event,el)=>new Promise((ok,fail)=>{
                const timer=setTimeout(()=>fail(new Error(event+' timeout')),20000);
                el.addEventListener(event,()=>{clearTimeout(timer);ok(performance.now());},{once:true});
            });
            window.matchedFigurineId=color;window.isColorLocked=true;
            const previous=activePlayer;
            const endRound=playOutroVideo();
            const v=activePlayer;
            const ended=wait('ended',v);
            const replay=wait('playing',previous);
            await wait('playing',v);
            await new Promise(ok=>setTimeout(ok,500));
            const src=v.getAttribute('src'),duration=v.duration;
            const scorePlaying=score.player===v && score.nodes.length>0;
            const cue=stageCues(src)[0].file;
            const at=await ended;
            await endRound;
            const returned=await replay;
            return {src,duration,scorePlaying,cue,delayMs:returned-at,
                state:currentState,next:activePlayer.getAttribute('src'),
                overlay:!!document.querySelector('#outroBlessingOverlay,#outroBlessingText,#blessingSparksCanvas'),
                reset:!window.isColorLocked && !colorSamples.length && !window.specialStepIndices.length};
        }""",color)
        report['outros'].append(result)
        save()
        assert result['src'] == f'video/1872/{color}_outro.mp4' and result['duration'] > 10
        assert result['scorePlaying'] and result['cue'].endswith('/outro.mp3')
        assert not result['overlay'] and result['state'] == 'STANDBY_LOOP' and result['reset']
        assert result['next'].endswith('/intro.mp4') and result['delayMs'] < 1000


try:
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(
            executable_path=r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
            headless=True, args=['--mute-audio','--autoplay-policy=no-user-gesture-required'])
        test_page(browser.new_page(viewport={'width': 1920, 'height':1920}))
        browser.close()
        report['passed'] = not report['failures'] and not report['errors']
        save()
except Exception:
    report['errors'].append(traceback.format_exc())
    save()
    raise
