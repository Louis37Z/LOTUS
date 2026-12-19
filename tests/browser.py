"""Run from the repository root after installing Playwright and Chromium."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from shutil import which
from threading import Thread

from playwright.sync_api import sync_playwright


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def check(page):
    page.wait_for_selector('#continue-path')
    assert not any(page.evaluate("""performance.getEntriesByType('resource')
        .map(entry => /(_qbank|de_800|it_880|ja_800|es_800)\\.js/.test(entry.name))"""))
    page.click('#tab-settings')
    page.click('#set-voice-gender')
    assert page.input_value('#vg-mode') == 'edge'
    page.select_option('#vg-mode','native')
    assert page.input_value('#vg-mode') == 'native'
    page.select_option('#vg-mode','edge')
    page.click('#sheet-close-btn')
    page.click('#tab-path')
    page.click('#continue-path')
    # Simulate mobile autoplay denial once on the second real MP3.
    page.evaluate("""() => {
        window.turns = [];
        const original = HTMLMediaElement.prototype.play;
        window.originalPlay = original;
        let blocked = false;
        HTMLMediaElement.prototype.play = function() {
            if (this.src.endsWith('fr1.mp3') && !blocked) {
                blocked = true;
                return Promise.reject(new DOMException('Gesture required','NotAllowedError'));
            }
            if (this.src.includes('/audio/fr')) {
                this.addEventListener('ended', () => turns.push(this.src.slice(-7)), {once:true});
            }
            return original.call(this);
        };
    }""")
    page.click('#meet')
    page.wait_for_function('ttsPaused')
    assert page.evaluate('turns') == ['fr0.mp3']
    page.click('#tts-float-toggle')
    page.wait_for_function('!ttsPlaying')
    assert page.evaluate('turns') == ['fr0.mp3','fr1.mp3','fr2.mp3','fr3.mp3']
    page.evaluate('() => { HTMLMediaElement.prototype.play = originalPlay; }')
    page.click('#sheet-close-btn')
    # Failed second cloud clip must retry only that turn via the backup.
    page.route('**/tts?**', lambda r: r.fulfill(status=503) if 'second' in r.request.url
               else r.fulfill(path='audio/fr0.mp3', content_type='audio/mpeg',headers={'Access-Control-Allow-Origin':'*'}))
    page.route('**/kappa/v2/speech?**',lambda r: r.fulfill(path='audio/fr1.mp3',content_type='audio/mpeg'))
    page.evaluate("""() => {
        window.steps = [];
        playDialogueSequence([{speaker:'A',fr:'first'},{speaker:'B',fr:'second'}],
            'fr',{A:{gender:'male'},B:{gender:'female'}},false,i=>steps.push(i));
    }""")
    page.wait_for_function('!ttsPlaying')
    assert page.evaluate('steps') == [0,1,-1]
    assert page.evaluate("lastSource.startsWith('在线') || lastSource.startsWith('系统')")
    before = page.evaluate('edgeAudioBlobCache.size')
    page.evaluate("openStructuredStartSheet('fr',4)")
    page.wait_for_function('n => edgeAudioBlobCache.size >= n + 3', arg=before)
    assert not page.evaluate('ttsPlaying')
    phrase = page.locator("[data-imm-card] [data-gloss-tok=\"s'il vous plaît\"]")
    assert phrase.count() == 2
    phrase.first.click()
    assert "请" in page.inner_text('#token-gloss-pop')
    assert page.evaluate('state.session.activeSegIdx') == -1
    page.click('#tg-close')
    page.click('#imm-close')
    page.click('#role-practice')
    page.click('[data-role="0"]')
    page.locator('#sheet-body [data-gloss-tok]:visible').first.click()
    page.click('#tg-close')
    page.click('#role-finish')
    page.click('#study-cards')
    page.click('#fc-enter-recent')
    page.click('#fc-btn-good')
    page.click('#tab-path')
    page.click('#continue-path')
    assert page.locator('[data-sound]').count() == 4
    page.click('[data-launch-ml="1"]')
    page.click('#vocab-skip-btn')
    page.locator('[data-ex-opt]').first.click()
    page.click('#ex-primary-btn')
    snapshot = '[state.session.index,state.session.checked,state.session.selectedOption,state.session.queue,state.session.firstTryCorrect]'
    before = page.evaluate(snapshot)
    page.click('#ex-close-btn')
    page.reload()
    page.click('#continue-path')
    assert before[1] and page.evaluate(snapshot) == before
    page.click('#ex-close-btn')
    page.route('**/de_800.js', lambda route: route.abort())
    page.click('[data-lang="de"]')
    page.wait_for_selector('text=重试')
    page.unroute('**/de_800.js')
    page.click('text=重试')
    page.wait_for_selector('#continue-path')
    for lang in ['fr','ja','it','de','es']:
        page.click(f'[data-lang="{lang}"]')
        samples = {
            "fr": ("S’il vous plaît", "请"), "de": ("Guten Tag", "好"),
            "it": ("Per favore", "请"), "ja": ("よろしくお願いします", "关照"),
            "es": ("Por favor", "请"),
        }
        term, meaning = samples[lang]
        result = page.evaluate("""([term, lang]) => {
            const box = document.createElement('div');
            box.innerHTML = renderClickableSentence(term + '!', lang);
            const hits = [...box.querySelectorAll('[data-gloss-tok]')];
            return hits.map(el => lookupTokenGloss(el.dataset.glossTok, lang).m);
        }""", [term,lang])
        assert len(result) == 1 and meaning in result[0], (lang, result)
        page.click('#tab-qbank')
        page.click('[data-qb-filter="fill"]')
        page.click('#qb-start-new')
        page.fill('#qb-fill-input',page.evaluate('state.session.items[0].answer'))
        page.click('#qb-check')
        assert page.evaluate('state.session.isCorrect')
        page.click('#qb-close')
        page.click('#tab-vbank')
        page.click('#vb-start-new')
        page.click('#vb-close')
        page.click('#tab-path')
        page.locator('[data-toggle-stage]').first.click()
        assert page.locator('[data-fr-start]').count()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=which('chromium'))
        page = browser.new_page(viewport={'width':390,'height':844})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(f'http://127.0.0.1:{server.server_port}/')
        check(page)
        assert not errors, errors
        browser.close()
        server.shutdown()
        print('Browser checks passed')
