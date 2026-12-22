"""Observe live Kinect segmentation in a separate Edge test process, without desktop automation."""
import json
import base64
import sys
import time
from pathlib import Path

BASE = Path(r'D:\TangSancai-V3-20261217')
sys.path.insert(0, str(BASE / 'tools/python-deps'))
from playwright.sync_api import sync_playwright


def main():
    report = {'errors': [], 'console': []}
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(
            executable_path=r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
            headless=True, args=['--autoplay-policy=no-user-gesture-required'])
        page = browser.new_page(viewport={'width': 1920, 'height': 1920})
        page.on('pageerror', lambda error: report['errors'].append(str(error)))
        page.on('console', lambda message: report['console'].append(message.text)
                if message.type == 'error' or '[Clothing color]' in message.text else None)
        page.goto('http://127.0.0.1:8767/', wait_until='load', timeout=60000)
        page.wait_for_function('colorWorkerReady', timeout=90000)
        page.evaluate('''() => {
            window.onUserDetected=()=>{};
            resetKiosk();
            [videoPlayerA,videoPlayerB].forEach(v=>v.pause());
            window.__audit={sent:0, results:[], bodies:0, frames:0,inputs:{}};
            const send=colorWorker.postMessage.bind(colorWorker);
            colorWorker.postMessage=data=>{
                window.__audit.sent++;
                window.__audit.lastSent=performance.now();
                window.__audit.inputs[data.frameId]={bodyId:colorBody};
                window.__lastAuditInput=data;
                return send(data);
            };
            colorWorker.addEventListener('message',({data})=>{
                if(!data.ready) window.__audit.results.push({frameId:data.frameId,
                    bodyId:window.__audit.inputs[data.frameId]?.bodyId,
                    error:data.error,result:data.result,matched:window.matchedFigurineId,
                    elapsedMs:Number.isFinite(window.__audit.lastSent)?performance.now()-window.__audit.lastSent:null});
            });
            mocap.socket.addEventListener('message',({data})=>{
                const n=new DataView(data).getUint32(0,true);
                const h=JSON.parse(new TextDecoder().decode(new Uint8Array(data,4,n)));
                window.__audit.frames++;
                if(h.bodyId!=null) window.__audit.bodies++;
            });
        }''')
        for _ in range(45):
            page.wait_for_timeout(1000)
            report['live'] = page.evaluate('window.__audit')
            report['geometry'] = page.evaluate('''() => {
                const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}};
                return {viewport:{width:innerWidth,height:innerHeight,dpr:devicePixelRatio},
                    screen:{width:screen.width,height:screen.height},body:rect(document.body),
                    stage:rect(document.getElementById('unifiedStage')),
                    video:rect(activePlayer),source:activePlayer.currentSrc,
                    native:{width:activePlayer.videoWidth,height:activePlayer.videoHeight},
                    objectFit:getComputedStyle(activePlayer).objectFit,
                    preview:rect(document.getElementById('webcamPIP')),
                    cameraImage:{width:webcamElement.naturalWidth,height:webcamElement.naturalHeight},
                    bodyChildren:[...document.body.children].filter(e=>e.tagName!=='SCRIPT').map(e=>({
                        tag:e.tagName,id:e.id,classes:e.className,rect:rect(e),
                        position:getComputedStyle(e).position,display:getComputedStyle(e).display,
                        flexShrink:getComputedStyle(e).flexShrink})),
                    matched:window.matchedFigurineId,workerReady:colorWorkerReady};
            }''')
            report['time'] = time.time()
            (BASE / 'logs/color-layout-audit.json').write_text(
                json.dumps(report, ensure_ascii=True, indent=2), encoding='utf8')
            if report['live']['sent']:
                crop = page.evaluate('''async()=>{
                    const {image,joints}=window.__lastAuditInput,b=await createImageBitmap(image);
                    const points=Object.values(joints),xs=points.map(p=>p.x*b.width),ys=points.map(p=>p.y*b.height);
                    const left=Math.min(...xs),top=Math.min(...ys),w=Math.max(...xs)-left,h=Math.max(...ys)-top;
                    const c=document.createElement('canvas');c.width=Math.ceil(w);c.height=Math.ceil(h);
                    c.getContext('2d').drawImage(b,left,top,w,h,0,0,c.width,c.height);b.close();
                    return c.toDataURL('image/png').split(',')[1];
                }''')
                (BASE / 'logs/clothing-audit-crop.png').write_bytes(base64.b64decode(crop))
        page.screenshot(path=str(BASE / 'logs/layout-1920.png'))
        browser.close()
    print(json.dumps({'sent': report['live']['sent'], 'bodyFrames': report['live']['bodies'],
                      'results': len(report['live']['results']), 'geometry': report['geometry']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
