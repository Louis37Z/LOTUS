"""Render a single shard. Existing immutable clips survive interrupted builds."""
import json
import sys
from pathlib import Path
import lameenc
import numpy as np
from supertonic import TTS

shard, start = map(int, sys.argv[1:3])
items = [r for r in map(json.loads, sys.stdin) if r['shard'] == shard]
tts = None
voices = {}
failed = []
for r in items[start:start+300]:
    key = r['key']
    path = Path('library',key[:2],key+'.mp3')
    if path.exists() and path.stat().st_size > 200:
        continue
    if tts is None:
        tts = TTS(model_dir=sys.argv[3] if len(sys.argv)>3 else None,
                  auto_download=len(sys.argv)==3,intra_op_num_threads=2)
        voices = {v:tts.get_voice_style(v) for v in ('F1','F2','M1','M2')}
    text = r['text'].replace('„','"').replace('‚',"'")
    for term,kana in [('鮪','まぐろ'),('特別会計','とくべつかいけい'),('一喝','いっかつ'),('螺鈿','らでん'),('訓詁学','くんこがく'),('佚書','いつしょ'),('頽廃','たいはい'),
                      ('巨擘','きょはく'),('慫慂','しょうよう'),('濫觴','らんしょう'),
                      ('剴切','がいせつ'),('嫋やか','たおやか'),('睥睨','へいげい'),
                      ('繙く','ひもとく'),('余韻嫋々','よいんじょうじょう'),('春風駘蕩','しゅんぷうたいとう')]:
        text = text.replace(term,kana)
    try:
        for attempt in range(3):
            np.random.seed((int(key[:8],16)+attempt) % 2**32)
            wav,_ = tts.synthesize(text,voice_style=voices[r['voice']],lang=r['lang'],
                                   speed=1.0,total_steps=5,max_chunk_length=95 if r['lang']=='ja' else 210)
            if wav.size and np.isfinite(wav).all() and np.max(np.abs(wav)) >= .001:
                break
        else:
            raise ValueError('Invalid waveform')
        enc = lameenc.Encoder()
        enc.set_channels(1)
        enc.set_in_sample_rate(tts.sample_rate)
        enc.set_out_sample_rate(24000)
        enc.set_bit_rate(40)
        enc.set_quality(3)
        data = enc.encode((np.clip(wav,-1,1)*32767).astype('<i2').tobytes())+enc.flush()
        if len(data)<200:
            raise ValueError('Empty clip')
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_bytes(data)
    except Exception as exc:
        print(f"::error::{key} {type(exc).__name__} {str(exc)[:150]}",flush=True)
        failed.append(key)
if failed:
    Path('/tmp/failed-clips').write_text(str(failed))
