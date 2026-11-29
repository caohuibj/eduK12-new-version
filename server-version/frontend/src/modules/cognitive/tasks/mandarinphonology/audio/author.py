"""Rebuild fixed PCM assets offline. Args: pinned ONNX, pinned config; see README.md."""
import hashlib
import json
import re
import sys
import wave
from pathlib import Path

import numpy as np
import onnxruntime as ort
from scipy.signal import find_peaks
import parselmouth
from parselmouth.praat import call

HERE = Path(__file__).resolve().parent
RATE, GAP = 22050, round(22050 * .4)
BANK = json.loads((HERE.parent / 'bank.json').read_text())
ROWS = BANK['practice'] + BANK['formal']
model, config = map(Path, sys.argv[1:3])
def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()
assert sha(model) == '83a5268616ad0aa2d3e2b67158824b5e23b24e0973473ce28859c059457b824e'
assert sha(config) == '48477042ba5f07dc1f10ac535a25f21bb6a0f9c40581d2f6d0ce5f51a1d347a6'
symbol = json.loads(config.read_text())['phoneme_id_map']
options = ort.SessionOptions()
options.intra_op_num_threads = 1
session = ort.InferenceSession(str(model), options, providers=['CPUExecutionProvider'])

def phones(token):
    onset, rime, tone = re.fullmatch(r'(zh|ch|sh|[bpmfdtnlgkhjqxrzcswy])?([a-z]+)([1-5])', token).groups()
    return [onset or 'Ø', rime, tone, '_']

def synthesize(sequence):
    parts = ['^']
    for token in sequence.split():
        parts.extend([token, '_'] if token in '，。' else phones(token))
    parts.extend(['。','_','$'])
    ids = [symbol[p][0] for p in parts]
    raw = session.run(None, {'input': np.array([ids], 'int64'), 'input_lengths': np.array([len(ids)], 'int64'),
        'scales': np.array([0., 1.12, 0.], 'float32')})[0].ravel()
    active = np.flatnonzero(np.abs(raw) > .006 * np.max(abs(raw)))
    if not len(active): raise ValueError(sequence)
    return raw[max(0, active[0]-220):active[-1]+221].astype('float64')

def normalize(clip):
    gain = min(.085 / np.sqrt(np.mean(clip**2)), .86 / np.max(abs(clip)))
    return np.round(np.clip(clip * gain, -1, 1) * 32767).astype('<i2')

def voice(token):
    tone = token[-1]
    clip = synthesize(token)
    # Isolated neural synthesis alone did not reproduce rising tones reliably. Retain its
    # segmental spectrum and impose one citation-tone contour on each voiced region with PSOLA.
    sound = parselmouth.Sound(clip, RATE)
    pitch_track = sound.to_pitch(time_step=.008, pitch_floor=75, pitch_ceiling=380)
    voiced = pitch_track.xs()[pitch_track.selected_array['frequency'] > 0]
    if len(voiced) < 4: raise ValueError(token + ': no sustained voice')
    start, end = voiced[0], voiced[-1]
    contours = {'1': [200, 200, 200], '2': [145, 170, 235], '3': [193, 115, 199], '4': [244, 188, 128]}
    manipulation = call(sound, 'To Manipulation', .008, 75, 380)
    tier = call(manipulation, 'Extract pitch tier')
    call(tier, 'Remove points between', 0, sound.duration)
    for t,hz in zip([0, start, (start+end)/2, end, sound.duration], [contours[tone][0], *contours[tone], contours[tone][-1]]):
        call(tier, 'Add point', float(t), float(hz))
    call([tier, manipulation], 'Replace pitch tier')
    return normalize(call(manipulation, 'Get resynthesis (overlap-add)').values[0])

def pitch(clip):
    """Autocorrelation estimates on periodic 45ms frames. Output is acoustic QC, not a tone classifier."""
    values = clip.astype(float) / 32768
    f0 = []
    for pos in range(0, len(values)-992, 221):
        x = values[pos:pos+992].copy()
        x -= x.mean()
        if np.sqrt(np.mean(x*x)) < .018: continue
        # Energy-normalized correlation suppresses octave errors from low-frequency energy.
        rates = np.array([np.dot(x[:-lag], x[lag:]) / (np.linalg.norm(x[:-lag]) * np.linalg.norm(x[lag:]) + 1e-12) for lag in range(50, 329)])
        peaks, _ = find_peaks(rates)
        strong = [p for p in peaks if rates[p] >= max(.62, rates.max()-.04)]
        if strong: f0.append(RATE/(50 + strong[0]))
    if len(f0) < 4: raise ValueError('Too few periodic frames')
    return [round(float(np.median(c)), 1) for c in np.array_split(f0, 3)]

def save(key, chunks):
    p = HERE / (key + '.wav')
    with wave.open(str(p), 'wb') as out:
        out.setparams((1, 2, RATE, 0, 'NONE', 'not compressed'))
        out.writeframes(np.concatenate(chunks).astype('<i2').tobytes())
    return {'sha256': sha(p), 'frames': sum(len(c) for c in chunks)}
tokens = {s: voice(s) for s in sorted({s for row in ROWS for s in row['tokens']} | {'ma1'})}
# Directions and worked explanations use connected speech, synthesized separately from scored syllables.
guides = json.loads((HERE.parent/'guides.json').read_text())
directions = {}
guide_audit = {}
for kind, guide in guides.items():
    for name in ['cue','feedback']:
        key = name + '-' + kind
        guide_pcm = normalize(synthesize(guide[name + 'Pinyin']))
        guide_audit[key] = save(key, [guide_pcm])
        guide_audit[key]['text'] = guide[name]
        guide_audit[key]['pcmSha256'] = hashlib.sha256(guide_pcm.tobytes()).hexdigest()
        if name == 'cue': directions[kind] = guide_pcm
clips = {}
cue_gap = round(RATE * .70)
for row in ROWS:
    a,b,c = (tokens[s] for s in row['tokens'])
    triplet = np.concatenate([np.zeros(1102), a, np.zeros(GAP), b, np.zeros(GAP), c, np.zeros(1544)]).astype('<i2')
    cue = directions[row['condition']]
    entry = save(row['id'], [cue, np.zeros(cue_gap), triplet])
    entry.update(cueId='cue-' + row['condition'], cueFrames=len(cue), tripletStartFrame=len(cue)+cue_gap,
        tripletPcmSha256=hashlib.sha256(triplet.tobytes()).hexdigest())
    clips[row['id']] = entry
clips['sound-check'] = save('sound-check', [np.zeros(1102), tokens['ma1'], np.zeros(1544)])
audit = {'sampleRate': RATE, 'gapSamples': GAP, 'cueGapSamples': cue_gap, 'clips': clips, 'guides': guide_audit, 'syllables': {}}
for token, pcm in tokens.items():
    level = pcm.astype(float) / 32768
    f = pitch(pcm)
    matches = {'1': max(f)-min(f) < 9, '2': f[2] > f[0] + 29,
               '3': min(f[0], f[2]) > f[1] + 9, '4': f[0] > f[2] + 38}
    if not matches[token[-1]]: raise ValueError(f'{token}: acoustic target not met: {f}')
    audit['syllables'][token] = {'frames': len(pcm), 'f0ThirdsHz': f,
        'rmsDbfs': round(20*np.log10(np.sqrt(np.mean(level**2))), 2),
        'peakDbfs': round(20*np.log10(np.max(abs(level))), 2),
        'pcmSha256': hashlib.sha256(pcm.tobytes()).hexdigest()}
(HERE/'audit.json').write_text(json.dumps(audit, ensure_ascii=False, indent=2)+'\n')
