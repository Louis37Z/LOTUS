"""Measure gaps with real MP3 playback and a repeatable slow local recording server."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from time import sleep
from shutil import which
from playwright.sync_api import sync_playwright

requests = []


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path.startswith('/clips/'):
            requests.append(self.path)
            sleep(1.8)
            self.path = '/audio/fr3.mp3'
        super().do_GET()


def play(page):
    page.wait_for_selector('#continue-path')
    return page.evaluate("""() => new Promise(resolve => {
        const fetchClip = window.fetch.bind(window);
        window.fetch = (url,options) => fetchClip(String(url).includes('/say-v1-') ? '/clips/'+url.split('/').pop() : url,options);
        const gaps = [];
        let end = 0;
        const original = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function() {
            this.addEventListener('playing', () => {
                if (end) gaps.push(Math.round(performance.now()-end));
            }, {once:true});
            this.addEventListener('ended', () => end = performance.now(), {once:true});
            return original.call(this);
        };
        const cast = {A:{gender:'female',slotIdx:0},B:{gender:'male',slotIdx:0}};
        const lines = Array.from({length:6}, (_,i)=>({speaker:i%2?'A':'B',fr:'phrase '+i}));
        playDialogueSequence(lines,'fr',cast,false,i=>{
            if (i===-1) resolve(gaps);
        });
        setTimeout(()=>resolve(gaps),25000);
    })""")


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        browser = pw.chromium.launch(executable_path=which('chromium'))
        page = browser.new_page()
        page.goto(f'http://127.0.0.1:{server.server_port}/')
        gaps = play(page)
        print('Gaps (ms)',gaps,'requests',len(requests),flush=True)
        # Six lines plus their shared clickable word "phrase".
        assert len(gaps)==5 and max(gaps)<800
        assert len(requests)==len(set(requests))==7
        assert len(play(page))==5 and len(requests)==7
        page.reload()
        assert len(play(page))==5 and len(requests)==14
        browser.close()
        server.shutdown()
