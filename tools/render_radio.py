"""Pre-render LOTUS broadcasts on a build machine, never on the learner's device."""
import argparse
import json
import re
import subprocess
from pathlib import Path

import numpy as np
from supertonic import TTS

parser = argparse.ArgumentParser()
parser.add_argument('--model-dir')
parser.add_argument('--out',type=Path,default=Path('audio/radio'))
parser.add_argument('--lang',nargs='+',default=['fr','de','it','es','ja'])
parser.add_argument('--limit',type=int,default=100)
parser.add_argument('--shard',type=int,choices=[0,1])
parser.add_argument('--start',type=int,default=0)
args = parser.parse_args()
data = json.loads(Path('data/qb_media.js').read_text().split('=',1)[1].strip().rstrip(';'))
tts = None
voices = {}


def render(lang, item):
    if not re.fullmatch(r'[a-zA-Z0-9_]+',item['id']):
        raise ValueError('Invalid broadcast id')
    folder = args.out / lang / item['id']
    folder.mkdir(parents=True,exist_ok=True)
    manifest = folder/'index.json'
    if manifest.exists():
        old = json.loads(manifest.read_text())
        if len(old)==len(item['segments']) and all(
            record['text']==seg['text'] and record['speaker']==(seg.get('speaker') or item.get('host') or '')
            and (folder/f'{i}.mp3').is_file() and (folder/f'{i}.mp3').stat().st_size==record['size']
            for i,(record,seg) in enumerate(zip(old,item['segments']))):
            return
    global tts, voices
    if tts is None:
        tts = TTS(model_dir=args.model_dir,auto_download=not args.model_dir,intra_op_num_threads=2)
        voices = {v:tts.get_voice_style(v) for v in ('M1','M2','F1','F2')}
    speakers = {}
    segments = []
    for i,seg in enumerate(item['segments']):
        speaker = seg.get('speaker') or item.get('host') or ''
        sex = 'M' if (seg.get('gender') or item.get('host_gender'))=='male' else 'F'
        if speaker not in speakers:
            speakers[speaker] = sex+str(1+sum(v.startswith(sex) for v in speakers.values())%2)
        voice = speakers[speaker]
        text = seg['text']
        np.random.seed(i+123)
        spoken = text.replace('„','"').replace('舟楫（しゅうしゅう）','しゅうしゅう')
        wav,_ = tts.synthesize(spoken,voice_style=voices[voice],total_steps=5,speed=1.0,lang=lang,
                               max_chunk_length=95 if lang=='ja' else 210)
        if not np.isfinite(wav).all() or np.max(np.abs(wav)) < .001:
            raise ValueError('Invalid waveform')
        audio = subprocess.run(['ffmpeg','-loglevel','error','-f','f32le','-ar',str(tts.sample_rate),
            '-ac','1','-i','-','-ar','24000','-b:a','48k','-f','mp3','-'],input=wav.astype('<f4').tobytes(),
            stdout=subprocess.PIPE,check=True).stdout
        (folder/f'{i}.mp3').write_bytes(audio)
        segments.append(dict(text=text,speaker=speaker,voice=voice,size=len(audio)))
        print(item['id'],i,len(audio),flush=True)
    (folder/'index.json').write_text(json.dumps(segments,ensure_ascii=False))


for n in range(args.start,args.start+args.limit):
    for lang in args.lang:
        programs = data[lang]['broadcasts']
        if args.shard is not None:
            programs = [p for p in programs if sum(map(ord,p['id']))%2==args.shard]
        if n<len(programs):
            try:
                render(lang,programs[n])
            except Exception as exc:
                print(f"::error::{programs[n]['id']} {type(exc).__name__} {str(exc).splitlines()[0][:240]}")
                raise
