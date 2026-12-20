// One short-lived pool per activity. A foreground request bypasses the warm-up queue.
const unitAudio = (() => {
  let owner, controller = new AbortController();
  const files = new Map(), queue = [], planned = new Set();
  let workers = 0, completed = 0;
  const errors = new Set();
  function refresh() {
    if (typeof document==='undefined') return;
    const node=document.querySelector('[data-unit-audio]');
    if (!node || !planned.size) return;
    node.textContent = completed===planned.size
      ? (errors.size?'部分录音未就绪，点击播放时重试':'本单元录音已就绪 · 退出后自动释放')
      : '正在缓存本单元录音 '+(completed-errors.size)+'/'+planned.size;
  }
  function end() {
    controller.abort();
    controller = new AbortController();
    files.clear();
    planned.clear();
    errors.clear();
    queue.length = workers = completed = 0;
    owner = null;
  }
  function begin(key) {
    if (owner===key) return false;
    end();
    owner=key;
    return true;
  }
  function get(url,size) {
    if (files.has(url)) return files.get(url);
    const signal=controller.signal;
    const request=new AbortController();
    const cancel=()=>request.abort();
    signal.addEventListener('abort',cancel,{once:true});
    const timeout=setTimeout(cancel,12000);
    const job=fetch(url,{signal:request.signal,cache:'no-store',referrerPolicy:'no-referrer'})
      .then(async response=>{
        if (!response.ok) throw Object.assign(new Error('Recording unavailable'),{status:response.status});
        const blob=await response.blob();
        if (signal.aborted || blob.size<100 || (size && blob.size!==size) || /^text\//.test(blob.type))
          throw new Error('Incomplete recording');
        if (errors.delete(url)) refresh();
        return blob;
      }).catch(error=>{
        if (!signal.aborted) files.delete(url);
        throw error;
      }).finally(()=>{
        signal.removeEventListener('abort',cancel);
        clearTimeout(timeout);
      });
    files.set(url,job);
    return job;
  }
  function pump() {
    const signal=controller.signal;
    while (queue.length && workers<4) {
      const {url,task}=queue.shift();
      workers++;
      task().catch(()=>{ if (!signal.aborted) errors.add(url); }).finally(()=>{
        if (!signal.aborted) { workers--; completed++; refresh(); pump(); }
      });
    }
  }
  function schedule(url,task) {
    if (!url || planned.has(url)) return;
    planned.add(url);
    queue.push({url,task});
    pump();
  }
  function location(text,lang,gender,slot) {
    const bundled=bundledLine(text,lang,gender,slot);
    if (bundled) return bundled;
    const {key,shard}=clipId(lang,text,gender,slot);
    return 'https://raw.githubusercontent.com/Louis37Z/LOTUS/say-v1-'+lang+'-'+shard+'/library/'+key.slice(0,2)+'/'+key+'.mp3';
  }
  function add(raw,lang,profile={}) {
    const text=cleanTextForTTS(raw,lang);
    if (!text) return;
    const url=location(text,lang,profile.gender,profile.slotIdx);
    schedule(url,()=>get(url));
  }
  function dialogue(lines,lang,cast) {
    for (const line of lines) add(line[lang]||line.text,lang,cast[line.speaker]||line);
    terms(lines.map(line=>line[lang]||line.text),lang);
  }
  // Queue dictionary pronunciations behind complete sentences and speaker turns.
  function terms(texts,lang) {
    if (!texts.length || typeof ensureVBankIndexes!=='function') return;
    const signal=controller.signal;
    setTimeout(()=>{
      if (signal.aborted) return;
      ensureVBankIndexes();
      for (const text of texts) {
        if (!text) continue;
        for (const part of segmentGloss(text,lang,_vbankWordIndex[lang],glossPrefixes[lang]))
          if (part.clickable) add(part.text,lang);
      }
    });
  }
  function vocab(v,lang) {
    add(v.term||v.w||v.audioText,lang);
    add(v.exampleSentence||v.e,lang);
  }
  function unit(lang,u) {
    if (!begin('unit/'+lang+'/'+u.unit_id)) return;
    if (+u.unit_id===1) {
      const lines=firstConversation(lang);
      dialogue(lines,lang,assignDialogueCast(lines));
      for (const [,a,,b] of soundPairs[lang]||[]) {add(a,lang);add(b,lang);}
    }
    const cards=(u.vocabulary||[]).map(v=>normalizeVocabItem(v,lang,u));
    for (const v of cards) vocab(v,lang);
    const sentences=cards.map(v=>v.exampleSentence);
    for (const lesson of u.micro_lessons||[])
      for (const q of lesson.exercises||[]) {
        const text=q.audio_text||q.audioText;
        add(text,lang);
        sentences.push(text);
      }
    terms(sentences,lang);
  }
  function session(s) {
    const lang=s.lang||state.selectedLang;
    const u=s.kind==='queue' && s.unitId && getDetailedUnit(lang,s.unitId);
    if (u) unit(lang,u);
    else if (!begin(s)) return;
    if (s.kind==='immersion') dialogue(s.unit.immersion_content.script_segments,lang,s.cast);
    if (s.kind==='reading') {
      const texts=(s.item.paragraphs||[s.item]).map(p=>p.text);
      for (const text of texts) add(text,lang);
      terms(texts,lang);
    }
    for (const v of s.preVocab||[]) vocab(v,lang);
    for (const q of s.queue||[]) add(q.audio_text||q.audioText,lang);
    if (s.kind==='vbank') terms(s.items.map(item=>item.e),lang);
    if (s.kind==='queue' && !u) terms(s.queue.map(item=>item.audio_text||item.audioText),lang);
    for (const item of s.items||[]) {
      if (s.kind==='qbank') add(questionSpeech(item),lang);
      else vocab(item,lang);
    }
  }
  function deck(cards,lang) {
    if (begin(cards)) for (const v of cards) vocab(v,v.language||lang);
  }
  return {get,refresh,terms,drop:url=>files.delete(url),schedule,location,add,begin,end,session,unit,dialogue,deck,
    get count(){return files.size;}, get signal(){return controller.signal;}};
})();

if (typeof window!=='undefined') {
  for (const key of ['lotus-radio-v1','lotus-speech-v1','lotus-supertonic-3-v1']) {
    try { window.caches?.delete(key).catch(()=>{}); } catch {}
  }
  window.addEventListener('pageshow',event=>{
    if (!event.persisted) return;
    const s=state.session;
    if (s && !s.finished && s.phase!=='done') {
      unitAudio.session(s);
      if (s.kind==='broadcast') s.recordingReady=radioLibrary.prepare(s);
    } else if (state.activeTab==='flashcards' && state.fcSection!=='hub' && state.fcIndex<state.fcDeck.length) {
      unitAudio.deck(state.fcDeck,state.selectedLang);
    }
  });
  window.addEventListener('pagehide',()=>{stopAllTTS();unitAudio.end();});
}
