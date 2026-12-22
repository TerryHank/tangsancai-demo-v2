"""Check deployed display geometry and live preview without changing the exhibit window."""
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
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto('http://127.0.0.1:8767/', wait_until='load')
    page.evaluate('window.onUserDetected=()=>{}; resetKiosk()')
    page.wait_for_function('colorWorkerReady && webcamElement.naturalWidth === 1280')
    result = page.evaluate('''()=>{
        const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}};
        return {stage:rect(document.getElementById('unifiedStage')),video:rect(activePlayer),
            preview:rect(document.getElementById('webcamPIP')),cameraWidth:webcamElement.naturalWidth,
            cameraHeight:webcamElement.naturalHeight,workerReady:colorWorkerReady,
            specials:drawSpecialSteps(),engine:mocap.constructor.name,
            debug:!!document.querySelector('#cameraTest,#onScreenLogger')};
    }''')
    assert result['stage']['width'] == result['stage']['height'] == 1920
    assert result['video']['width'] == result['video']['height'] == 1920
    assert 128 <= result['preview']['width'] <= 240
    assert abs(result['preview']['width'] / result['preview']['height'] - 16/9) < .02
    assert result['preview']['y'] == 16 and not result['debug']
    assert 2 <= len(result['specials']) <= 4
    assert result['engine'] == 'MotionCaptureEngine' and not errors
    result['errors'] = errors
    (BASE / 'logs/display-final-verification.json').write_text(json.dumps(result,indent=2),encoding='utf8')
    browser.close()
    print(json.dumps(result))
