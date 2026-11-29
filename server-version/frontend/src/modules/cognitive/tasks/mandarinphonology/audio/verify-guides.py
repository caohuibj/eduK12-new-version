"""Optional independent transcript check. Pass the extracted vosk-model-small-cn-0.22 directory."""
import json
import sys
import wave
from pathlib import Path

import numpy as np
from scipy.signal import resample_poly
from vosk import KaldiRecognizer, Model, SetLogLevel

root = Path(__file__).resolve().parent
guides = json.loads((root.parent / 'guides.json').read_text())
SetLogLevel(-1)
model = Model(sys.argv[1])
for condition, scripts in guides.items():
    for kind in ('cue', 'feedback'):
        name = f'{kind}-{condition}'
        with wave.open(str(root / (name + '.wav'))) as audio:
            assert audio.getframerate() == 22050
            pcm = np.frombuffer(audio.readframes(audio.getnframes()), dtype='<i2')
        samples = resample_poly(pcm.astype(float), 320, 441)
        framed = np.concatenate([np.zeros(6000), samples, np.zeros(9000)]).astype('<i2')
        recognizer = KaldiRecognizer(model, 16000)
        recognizer.AcceptWaveform(framed.tobytes())
        decoded = ''.join(json.loads(recognizer.FinalResult())['text'].split())
        expected = scripts[kind].translate(str.maketrans('', '', '，。'))
        if decoded != expected:
            raise ValueError(f'{name}: {decoded!r} differs from {expected!r}')
        print(name, decoded)
