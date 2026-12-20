"""Read a catalog from stdin and compare every expected file with fetched Git refs."""
import collections
import io
import json
from pathlib import Path
import subprocess
import sys

decode = '--decode' in sys.argv
if decode:
    import soundfile
    import numpy as np

expected = collections.defaultdict(set)
for record in map(json.loads, sys.stdin):
    expected[record['lang'],record['shard']].add(record['key'])

def check_audio(data):
    wave,rate = soundfile.read(io.BytesIO(data),dtype='float32')
    return (rate == 24000 and wave.ndim == 1 and wave.size > 1000 and
            np.isfinite(wave).all() and np.max(np.abs(wave)) > 0.0003)

total = missing = size = 0
if decode:
    process = subprocess.Popen(['git','cat-file','--batch'],stdin=subprocess.PIPE,stdout=subprocess.PIPE)
for (lang,shard),keys in sorted(expected.items()):
    ref = f'origin/say-v1-{lang}-{shard}'
    result = subprocess.run(['git','ls-tree','-rl',ref,'library'],capture_output=True,text=True)
    found = set()
    for line in result.stdout.splitlines():
        _,_,oid,length,path = line.split()
        key = Path(path).stem
        if key not in keys or path != f'library/{key[:2]}/{key}.mp3' or int(length)<200:
            continue
        if decode:
            process.stdin.write((oid+'\n').encode())
            process.stdin.flush()
            header=process.stdout.readline()
            assert int(header.split()[-1])==int(length)
            data=process.stdout.read(int(length))
            assert process.stdout.read(1)==b'\n'
            try:
                if not check_audio(data):
                    raise ValueError('empty or silent recording')
            except Exception as exc:
                print(ref,key,exc,flush=True)
                continue
        size += int(length)
        found.add(key)
    print(ref,len(found),'/',len(keys),'missing',sorted(keys-found)[:3],flush=True)
    total += len(keys)
    missing += len(keys-found)
if decode:
    process.stdin.close()
    assert process.wait()==0
print(f'{total-missing}/{total} files, {size} bytes')
sys.exit(bool(missing))
