"""Compare Edge-decoded media with original frames; does not control the exhibit UI."""
import base64
import json
import sys
from pathlib import Path

BASE = Path(r'D:\TangSancai-V3-20261217')
sys.path.insert(0, str(BASE / 'tools/python-deps'))
from playwright.sync_api import sync_playwright

with sync_playwright() as runtime:
    browser = runtime.chromium.launch(
        executable_path=r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
        headless=True, args=['--autoplay-policy=no-user-gesture-required'])
    page = browser.new_page(viewport={'width': 1920, 'height': 1920})
    page.goto('http://127.0.0.1:8767/', wait_until='load')
    page.evaluate('mocap.stop()')
    page.set_content('''<style>html,body{margin:0;width:100%;height:100%;background:black}
        video{width:100%;height:100%;object-fit:contain}</style>
        <video muted preload="auto" src="http://127.0.0.1:8767/video/1872/white_dance.mp4"></video>''')
    page.wait_for_function('document.querySelector("video").readyState>=2')
    page.evaluate('''async()=>{
        const v=document.querySelector('video');v.currentTime=1.5;
        await new Promise(ok=>v.addEventListener('seeked',ok,{once:true}));
    }''')
    data = page.evaluate('''()=>{
        const v=document.querySelector('video'),c=document.createElement('canvas');
        c.width=v.videoWidth;c.height=v.videoHeight;c.getContext('2d').drawImage(v,0,0);
        return {time:v.currentTime,width:c.width,height:c.height,png:c.toDataURL('image/png')};
    }''')
    (BASE / 'logs/edge-decoded-white.png').write_bytes(base64.b64decode(data.pop('png').split(',')[1]))
    page.screenshot(path=str(BASE / 'logs/edge-video-compositor.png'))
    (BASE / 'logs/edge-video-compare.json').write_text(json.dumps(data,indent=2),encoding='utf8')
    browser.close()
