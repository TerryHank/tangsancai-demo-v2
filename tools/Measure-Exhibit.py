"""Read frame counters in the running exhibit; no extra rendering window."""
import json
import sys
from pathlib import Path

BASE = Path(r'D:\TangSancai-V3-20261217')
sys.path.insert(0, str(BASE / 'tools/python-deps'))
from playwright.sync_api import sync_playwright

label = sys.argv[1] if len(sys.argv) > 1 else 'before'
assert label in ('before', 'after')
with sync_playwright() as runtime:
    browser = runtime.chromium.connect_over_cdp('http://127.0.0.1:9227')
    page = next(p for context in browser.contexts for p in context.pages
                if p.url.startswith('http://127.0.0.1:8767/'))
    result = page.evaluate('''async () => {
        const players=[document.getElementById('videoPlayerA'),document.getElementById('videoPlayerB')];
        const q=()=>players.map(p=>({src:p.currentSrc,time:p.currentTime,...(()=>{
            const q=p.getVideoPlaybackQuality();return {total:q.totalVideoFrames,dropped:q.droppedVideoFrames};})()}));
        const start=q(), clock=performance.now();
        let first=null,last=null,packets=0,jpegs=0,loaded=0,results=0,validColors=0,errors=[];
        const frame=({data})=>{
            const n=new DataView(data).getUint32(0,true);
            const h=JSON.parse(new TextDecoder().decode(new Uint8Array(data,4,n)));
            if(h.state==='frame') {first??=h;last=h;packets++;if(data.byteLength>4+n)jpegs++;}
        };
        const image=()=>loaded++;
        const color=({data})=>{if(!data.ready){results++;if(data.result?.pixels>=64)validColors++;if(data.error)errors.push(data.error);}};
        const socket=mocap.socket;
        socket.addEventListener('message',frame);
        webcamElement.addEventListener('load',image);
        colorWorker.addEventListener('message',color);
        try {
            await new Promise(ok=>setTimeout(ok,10000));
            const seconds=(performance.now()-clock)/1000, end=q();
            return {seconds,state:currentState,sensorFps:first&&last?(last.frameId-first.frameId)*1000/(last.timestampMs-first.timestampMs):0,
                packets,jpegs,previewReceivedFps:jpegs/seconds,previewDecodedFps:loaded/seconds,
                colorResults:results,validColorResults:validColors,colorErrors:errors,
                video:start.map((s,i)=>({start:s,end:end[i],sameSource:s.src===end[i].src,
                    presentedFps:s.src===end[i].src?(end[i].total-s.total-end[i].dropped+s.dropped)/seconds:null,
                    dropped:s.src===end[i].src?end[i].dropped-s.dropped:null})),
                viewport:{width:innerWidth,height:innerHeight},workerReady:colorWorkerReady};
        } finally {
            socket.removeEventListener('message',frame);
            webcamElement.removeEventListener('load',image);
            colorWorker.removeEventListener('message',color);
        }
    }''')
    (BASE / ('logs/performance-' + label + '.json')).write_text(
        json.dumps(result, indent=2, ensure_ascii=False), encoding='utf8')
    print(json.dumps(result, ensure_ascii=False))
