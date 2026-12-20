"""Play through missing, corrupt and cached clips without switching voices."""
from browser import Handler,ThreadingHTTPServer,Thread,sync_playwright,which

def check(page):
    page.wait_for_selector('#continue-path')
    requests=[]
    backups=[]
    def serve(route):
        url=route.request.url
        headers={'Access-Control-Allow-Origin':'*'}
        if 'cdn.jsdelivr.net' in url:
            backups.append(url)
        else:
            requests.append(url)
            if len(requests)>3:
                if len(requests)==4:
                    return route.fulfill(body=b'bad audio'*100,content_type='audio/mpeg',headers=headers)
                return route.fulfill(status=404,headers=headers)
        route.fulfill(path='audio/fr1.mp3',content_type='audio/mpeg',headers=headers)
    page.route('**/library/**/*.mp3',serve)
    page.evaluate("""() => {
      window.turns=[];
      window.mouseSeen=false;
      new MutationObserver(()=>{
        const badge=document.getElementById('unit-mouse');
        if (badge && getComputedStyle(badge).pointerEvents==='none') mouseSeen=true;
      }).observe(document.body,{childList:true});
      openStructuredStartSheet('fr',4);
    }""")
    page.wait_for_function("mouseSeen && !document.getElementById('unit-mouse')")
    page.click('#imm-play-all')
    n=page.evaluate('state.session.unit.immersion_content.script_segments.length')
    for cycle in range(3):
        if cycle:
            page.context.set_offline(True)
            page.click('#imm-play-slow')
        for i in range(n):
            page.wait_for_function('i=>state.session.activeSegIdx===i && activeAudio?.currentTime>0',arg=i,timeout=9000)
            assert page.evaluate("lastSource.startsWith('云端录音') && !ttsPaused")
            page.evaluate('activeAudio.currentTime=activeAudio.duration-.12')
        page.wait_for_function('!ttsPlaying')
    assert len(backups)>=n-3
    page.click('#imm-close')
    assert page.evaluate('unitAudio.count===0')
    print(n*3,'turns passed')

if __name__=='__main__':
    with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server,sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(executable_path=which('chromium'))
        page=browser.new_page()
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(f'http://127.0.0.1:{server.server_port}/')
        check(page)
        assert not errors,errors
        browser.close()
        server.shutdown()
