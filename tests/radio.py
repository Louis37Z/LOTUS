"""Check ready recordings, source consistency, retry and replay with the network disabled."""
from browser import Handler, ThreadingHTTPServer, Thread, sync_playwright, which


def check(page):
    page.wait_for_selector('#continue-path')
    page.evaluate("startBroadcastSessionById('fr','fr_bcast_A1_1')")
    page.wait_for_function('state.session.recordings?.[1]?.blob')
    page.click('#bc-download')
    page.wait_for_function('state.session.saved')
    page.click('#bc-radio')
    page.click('#bc-play-all')
    page.wait_for_function("lastSource.startsWith('广播录音')")
    assert page.evaluate('!state.session.noRadio')
    page.click('#imm-play-pause')
    assert page.evaluate('ttsPaused')
    page.click('#imm-play-pause')
    page.evaluate('activeAudio.currentTime = activeAudio.duration - .12')
    page.wait_for_function('state.session.activeSegIdx===1 && activeAudio?.currentTime>0')
    page.click('#tts-float-stop')
    page.click('#bc-play-slow')
    page.wait_for_function('activeAudio?.currentTime>0')
    assert page.evaluate('activeAudio.playbackRate<1')
    page.click('#bc-close')
    page.reload()
    page.wait_for_selector('#continue-path')
    page.context.set_offline(True)
    page.evaluate("startBroadcastSessionById('fr','fr_bcast_A1_1')")
    page.wait_for_function('state.session.recordings?.[1]?.blob')
    page.click('[data-bc-seg="3"]')
    page.wait_for_function('activeAudio?.currentTime>0')
    assert page.evaluate("lastSource.startsWith('广播录音')")
    page.click('#bc-close')
    page.context.set_offline(False)
    # A missing segment must stay on the same turn and retry the same recording.
    pattern = '**/it_bcast_A1_1/0.mp3*'
    page.route(pattern,lambda route:route.abort())
    page.evaluate("startBroadcastSessionById('it','it_bcast_A1_1')")
    page.click('#bc-play-all')
    page.wait_for_function('ttsPaused')
    assert page.evaluate('state.session.activeSegIdx') == 0
    page.unroute(pattern)
    page.click('#tts-float-toggle')
    page.wait_for_function('activeAudio?.currentTime>0')
    assert page.evaluate("lastSource.startsWith('广播录音') && state.session.activeSegIdx===0")
    page.click('#bc-close')


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(executable_path=which('chromium'))
        page=browser.new_page(viewport={'width':390,'height':844})
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('request',lambda r:errors.append(r.url[:60]) if '/tts?' in r.url or 'translate_tts' in r.url else None)
        page.goto(f'http://127.0.0.1:{server.server_port}/')
        check(page)
        assert not errors,errors
        browser.close()
        server.shutdown()
        print('Recorded broadcast checks passed')
