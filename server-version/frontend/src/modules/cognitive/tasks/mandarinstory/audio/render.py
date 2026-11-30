"""Render the approved original scripts with a pinned local Piper voice, offline.
Usage: python render.py scripts.json voice.onnx voice.json OUTPUT_DIRECTORY
Requires pypinyin 0.55.0, onnxruntime 1.21.0, numpy and ffmpeg (libmp3lame).
"""
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
from pypinyin import Style, lazy_pinyin, load_phrases_dict

scripts, model, config, target = map(Path, sys.argv[1:])
for source, checksum in [
    (model, '83a5268616ad0aa2d3e2b67158824b5e23b24e0973473ce28859c059457b824e'),
    (config, '48477042ba5f07dc1f10ac535a25f21bb6a0f9c40581d2f6d0ce5f51a1d347a6')
]:
    if hashlib.sha256(source.read_bytes()).hexdigest() != checksum:
        raise ValueError('Unexpected voice asset: ' + source.name)
target.mkdir(parents=True, exist_ok=True)
symbols = json.loads(config.read_text())['phoneme_id_map']
settings = ort.SessionOptions()
settings.intra_op_num_threads = 1
session = ort.InferenceSession(str(model), settings, providers=['CPUExecutionProvider'])
load_phrases_dict({'还书': [['huán'], ['shū']], '夹子': [['jiā'], ['zi']], '夹在': [['jiā'], ['zài']], '托盘': [['tuō'], ['pán']]})

def clause(text):
    tokens = lazy_pinyin(text, style=Style.TONE3, neutral_tone_with_five=True, tone_sandhi=True)
    phones = ['^']
    for token in tokens:
        match = re.fullmatch(r'(zh|ch|sh|[bpmfdtnlgkhjqxrzcswy])?([a-zv]+)([1-5])', token)
        if not match: raise ValueError(token)
        onset, final, tone = match.groups()
        phones.extend([onset or 'Ø', final, tone, '_'])
    phones.extend(['。', '_', '$'])
    ids = np.array([[symbols[phone][0] for phone in phones]], dtype=np.int64)
    sound = session.run(None, {'input':ids, 'input_lengths':np.array([ids.size],dtype=np.int64),
                                'scales':np.array([0., 1.08, 0.],dtype=np.float32)})[0].ravel()
    active = np.flatnonzero(np.abs(sound) > .005 * np.max(np.abs(sound)))
    if not active.size: raise ValueError(text)
    return sound[max(0, active[0]-220):active[-1]+221]

audit = {}
for key, text in json.loads(scripts.read_text()).items():
    chunks = []
    for fragment in re.split(r'([，、。？！；：])', text):
        if not fragment: continue
        if re.fullmatch(r'[，、。？！；：]', fragment):
            chunks.append(np.zeros(5000 if fragment in '，、：' else 10000))
        else: chunks.append(clause(fragment))
    wave = np.concatenate([np.zeros(2646), *chunks])
    gain = min(.10 / np.sqrt(np.mean(wave**2)), .86 / np.max(np.abs(wave)))
    pcm = np.rint(wave * gain * 32767).astype('<i2')
    asset = target / (key + '.mp3')
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-f','s16le','-ar','22050','-ac','1','-i','pipe:0','-c:a','libmp3lame','-b:a','64k',str(asset)], input=pcm.tobytes(),check=True)
    audit[key] = {'sha256':hashlib.sha256(asset.read_bytes()).hexdigest(), 'sourceSamples':int(pcm.size)}
(target/'audit.json').write_text(json.dumps(audit, indent=2)+'\n')
