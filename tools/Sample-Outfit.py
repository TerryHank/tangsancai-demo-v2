"""Collect only unordered clothing RGB histograms, never camera photos or positions."""
import json
import sys
import time
import traceback
from pathlib import Path

BASE = Path(r'D:\TangSancai-V3-20261217')
sys.path.insert(0, str(BASE / 'tools/python-deps'))
from playwright.sync_api import sync_playwright

log = BASE / 'logs/outfit-distribution.json'
script = (BASE / 'tools/original-worker.js').read_text('utf8')
script = script.replace('let pixels = 0;', 'let pixels = 0; const rgbCounts = {};')
script = script.replace('pixels++;', '''pixels++;
                const key = (rgb[i]>>3)*1024 + (rgb[i+1]>>3)*32 + (rgb[i+2]>>3);
                rgbCounts[key]=(rgbCounts[key]||0)+1;''')
script = script.replace('resolve({ histogram:', 'resolve({ rgbCounts, histogram:')
try:
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(
            executable_path=r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
            headless=True, args=['--mute-audio'])
        page = browser.new_page()
        page.route('**/clothing_color_worker.js*', lambda route: route.fulfill(content_type='application/javascript', body=script))
        page.goto('http://127.0.0.1:8767/', wait_until='load')
        page.wait_for_function('colorWorkerReady && mocap.socket?.readyState===1')
        page.evaluate("""() => {
            mocap.pause();
            mocap.onFrame=()=>{};
            players.forEach(v=>v.pause());
            const w = colorWorker;
            const ws = mocap.socket;
            const r=window.observations={frames:0,body:0,ready:colorWorkerReady,samples:[],errors:[]};
            ws.addEventListener('close',e=>r.errors.push(e.code));
            let busy=false,previous=0,person=null,seen=0;
            w.onerror=e=>r.errors.push(e.message);
            w.onmessage=({data})=>{
                if(data.ready) { r.ready=true;return; }
                busy=false;
                if(data.error) r.errors.push(data.error);
                if(data.result) r.samples.push({subject:data.round,id:data.frameId,...data.result});
            };
            ws.addEventListener('message',({data})=>{
                const n=new DataView(data).getUint32(0,true);
                const h=JSON.parse(new TextDecoder().decode(new Uint8Array(data,4,n)));
                if(h.state!=='frame')return;
                r.frames++;
                if(h.bodyId==null)return;
                r.body++;
                if(h.bodyId!==person){person=h.bodyId;seen++;}
                if(busy||!r.ready||data.byteLength<=4+n||h.timestampMs<previous+250)return;
                if(!['leftShoulder','rightShoulder'].every(k=>h.colorJoints?.[k]))return;
                const j=h.colorJoints;
                const a=j.leftShoulder,b=j.rightShoulder;
                const height=1.5*Math.hypot((a.x-b.x)*1280/720, a.y-b.y);
                const full=!!(j.leftHip && j.rightHip);
                if(!full){
                    j.leftHip={x:a.x, y:a.y+height};
                    j.rightHip={x:b.x, y:b.y+height};
                }
                previous=h.timestampMs;
                busy=true;
                w.postMessage({frameId:h.frameId,round:seen+(full?'-full':'-upper'),joints:j,
                    image:new Blob([new Uint8Array(data,4+n)],{type:'image/jpeg'})});
            });
        }""")
        for step in range(90):
            page.wait_for_timeout(2000)
            info = page.evaluate('observations')
            info['time'] = time.time()
            temp = log.with_suffix('.tmp')
            temp.write_text(json.dumps(info, allow_nan=False), encoding='utf8')
            temp.replace(log)
            if len(info['samples']) >= 120:
                break
        browser.close()
except Exception:
    log.with_suffix('.err').write_text(traceback.format_exc(), encoding='utf8')
    raise
