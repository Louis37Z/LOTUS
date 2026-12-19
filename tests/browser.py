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
    page.click('#role-practice')
    page.click('[data-role="0"]')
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
