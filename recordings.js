// Each published program has one manifest and one complete MP3 per speaker turn.
const radioLibrary = (() => {
  const starters = new Set(['fr_bcast_A1_1','de_bcast_A1_1','it_bcast_A1_1','ja_yuri_bcast_N5','es_qb_A1_b1']);

  function locationFor(s) {
    const id = s.item.id;
    if (!/^[a-zA-Z0-9_]+$/.test(id)) return null;
    const path = s.lang+'/'+id+'/';
    if (starters.has(id)) return './audio/radio/'+path;
    const shard = [...id].reduce((n,c)=>n+c.charCodeAt(0),0)%2;
    return 'https://raw.githubusercontent.com/Louis37Z/LOTUS/radio-v1-'+s.lang+'-'+shard+'/library/'+path;
  }

  function status(s,label) {
    s.recordingStatus = label;
    if (s!==state.session) return;
    const node = document.getElementById('bc-source');
    if (node) node.textContent = label;
  }

  function urlFor(s,i) {
    return s.recordingBase+i+'.mp3?bytes='+s.recordings[i].size;
  }

  async function clip(s,i,alternate=false) {
    const blob=await unitAudio.get(urlFor(s,i),s.recordings[i].size,alternate);
    if (state.session===s) {
      s.recordings[i].ready=true;
      const count=s.recordings.filter(e=>e.ready).length;
      status(s,count===s.recordings.length?'整篇录音已就绪':'已缓存 '+count+'/'+s.recordings.length);
    }
    return blob;
  }

  // A matching local index saves the extra round trip before the first MP3.
  async function catalogEntry(s) {
    const info = window.LOTUS_RADIO_CATALOG?.[s.item.id];
    if (!info || !window.crypto?.subtle) return null;
    const input = JSON.stringify(s.segs.map(line=>[line.speaker,line.text]));
    const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(input));
    const hash = Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
    if (hash!==info[0]) return null;
    return new Blob([JSON.stringify(info[1].map(([size,voice],i)=>({
      size,voice,speaker:s.segs[i].speaker,text:s.segs[i].text
    })))]);
  }

  async function prepare(s) {
    s.recordingBase = locationFor(s);
    try {
      if (!s.recordingBase) throw new Error('Unknown program');
      const url = s.recordingBase+'index.json';
      const manifest = await catalogEntry(s) || (state.session===s && await unitAudio.get(url));
      const entries = JSON.parse(await manifest.text());
      if (!Array.isArray(entries) || entries.length!==s.segs.length ||
        !entries.every((e,i)=>e.text===s.segs[i].text && e.speaker===s.segs[i].speaker &&
        Number.isSafeInteger(e.size) && e.size>100)) throw new Error('Different edition');
      if (s!==state.session) return false;
      s.recordings=entries;
      entries.forEach((_,i)=>unitAudio.schedule(urlFor(s,i),()=>clip(s,i)));
      unitAudio.terms(s.segs.map(line=>line.text),s.lang);
      return true;
    } catch {
      status(s,'录音加载失败 · 请点继续重试');
      return false;
    }
  }

  async function play(s,i,rate,token,done,repair=false) {
    const ready=await s.recordingReady;
    if (token!==speakSessionToken || s!==state.session) return;
    const retry=()=>{
      if (token!==speakSessionToken || s!==state.session) return;
      if (ready) unitAudio.drop(urlFor(s,i));
      status(s,'录音中断 · 请点继续');
      ttsPaused=true;
      ttsResumeFn=()=>{
        if (!ready) s.recordingReady=prepare(s);
        play(s,i,rate,token,done);
      };
      voiceStatus('下载中断 · 继续重试');
      syncTTSPauseUI();
    };
    if (!ready) return retry();
    try {
      const blob=await clip(s,i,repair);
      if (token!==speakSessionToken || s!==state.session) return;
      const url=URL.createObjectURL(blob);
      const failed=()=>{
        if (repair) return retry();
        unitAudio.drop(urlFor(s,i));
        play(s,i,rate,token,done,true);
      };
      playMedia(url,rate,'广播录音 · '+s.recordings[i].voice,token,done,failed,true,()=>URL.revokeObjectURL(url));
    } catch { retry(); }
  }
  return {prepare,play,status};
})();
