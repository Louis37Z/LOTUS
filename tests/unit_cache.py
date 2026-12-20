"""Exercise a complete lesson offline after preloading, including cache cleanup."""
from browser import Handler, ThreadingHTTPServer, Thread, sync_playwright, which


def check(page):
    page.wait_for_selector('#continue-path')
    requests = []
    def serve(route):
        requests.append(route.request.url)
        route.fulfill(path='audio/fr1.mp3',content_type='audio/mpeg',headers={'Access-Control-Allow-Origin':'*'})
    page.route('**/say-v1-*/**',serve)
    page.evaluate("""async () => {
        for (const k of ['lotus-speech-v1','lotus-radio-v1','lotus-supertonic-3-v1','unrelated']) await caches.open(k);
    }""")
    page.reload()
    page.wait_for_selector('#continue-path')
    assert page.evaluate('caches.keys()') == ['unrelated']
    page.click('#continue-path')
    page.wait_for_function("document.querySelector('[data-unit-audio]')?.textContent.includes('已就绪')")
    before = len(requests)
    assert before and len(set(requests)) == before
    page.evaluate('window.openUnitSignal = unitAudio.signal')
    page.click('[data-launch-ml="1"]')
    assert page.evaluate('!openUnitSignal.aborted')
    page.click('#vocab-skip-btn')
    page.click('#ex-close-btn')
    assert page.evaluate('openUnitSignal.aborted && unitAudio.count===0')
    page.evaluate("""startQueueSession({lang:'fr',title:'Test',exercises:[{
        exercise_id:'offline', type:'vocab_match', prompt:'你好', options:['bonjour','merci'],
        correct_answer:'bonjour',audio_text:'bonjour'
    }]})""")
    page.evaluate("unitAudio.get(unitAudio.location('bonjour','fr')).then(b=>b.size)")
    assert len(requests) > before
    page.unroute('**/say-v1-*/**')
    page.context.set_offline(True)
    for button in ['#ex-speak-norm','#ex-speak-slow']:
        page.click(button)
        page.wait_for_function('activeAudio?.currentTime>0')
        assert page.evaluate("lastSource==='云端录音 · F1'")
    page.locator('[data-ex-opt]').filter(has_text='bonjour').click()
    page.click('#ex-primary-btn')
    page.click('#ex-primary-btn')
    page.wait_for_selector('#ex-done-close')
    assert page.evaluate('state.session.finished && !activeAudio && unitAudio.count===0')


if __name__ == '__main__':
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
        print('Unit cache checks passed')
