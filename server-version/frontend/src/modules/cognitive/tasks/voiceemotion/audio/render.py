"""Create controlled synthetic Mandarin prosody for pilot work; see README for interpretation.
Usage: python render.py NEUTRAL_AUDIO_DIR OUTPUT_DIRECTORY
Dependencies: Praat/Parselmouth 0.4.6, NumPy, SciPy, ffmpeg.
"""
import hashlib,json,subprocess,sys
from pathlib import Path
import numpy as np
import parselmouth as pm
from parselmouth.praat import call
from scipy.signal import resample_poly
src,out=map(Path,sys.argv[1:]);out.mkdir(parents=True,exist_ok=True);audit={}
# Mean pitch multiplier, log-F0 expansion, duration multiplier, slow phrase-level change (in semitones).
styles={'calm':(1,.94,1.03,[0,.5,-.5]),'joy':(1.12,1.18,.96,[1,2.2,.1]),'sad':(.89,.83,1.16,[.3,-1.3,-2.5]),'anger':(1.04,1.10,.93,[2.1,1.0,-2.8])}
for path in sorted(src.glob('s*.mp3')):
 index=int(path.stem[1:]);wave=subprocess.check_output(['ffmpeg','-v','error','-i',str(path),'-ar','22050','-ac','1','-f','s16le','pipe:1']);base=pm.Sound(np.frombuffer(wave,'<i2')/32768.,22050)
 for profile,formants,voice_pitch in [('A',1.03,1.05),('B',.89,.82)]:
  speaker=call(base,'Change gender',75.,550.,formants,0.,1.,1.)
  pitch=speaker.to_pitch(pitch_floor=70,pitch_ceiling=650);values=pitch.selected_array['frequency'];voiced=values>0;med=float(np.median(values[voiced]))
  for emotion,(shift,spread,tempo,contour) in styles.items():
   manip=call(speaker,'To Manipulation',.01,70.,650.);tier=call(manip,'Extract pitch tier');call(tier,'Remove points between',0,speaker.duration+.001)
   for time,hz in zip(pitch.xs()[voiced],values[voiced]):
    trend=np.interp(time/speaker.duration,[0,.55,1],contour)
    adjusted=med*voice_pitch*shift*(hz/med)**spread*2**(trend/12)
    call(tier,'Add point',float(time),float(adjusted))
   call([tier,manip],'Replace pitch tier');sound=call(manip,'Get resynthesis (overlap-add)')
   sound=call(sound,'Lengthen (overlap-add)',70.,650.,tempo)
   samples=sound.values[0];gain=min(.095/np.sqrt(np.mean(samples**2)),.87/max(abs(samples)));pcm=np.rint(samples*gain*32767).astype('<i2')
   name=hashlib.sha256(('expression-v1/'+str(index)+'/'+profile+'/'+emotion).encode()).hexdigest()[:12]
   file=out/(name+'.mp3');subprocess.run(['ffmpeg','-v','error','-y','-f','s16le','-ar','22050','-ac','1','-i','pipe:0','-c:a','libmp3lame','-b:a','64k',str(file)],input=pcm.tobytes(),check=True)
   audit[name]={'sentence':index,'profile':profile,'intended':emotion,'ms':round(len(pcm)/22.05),'sha256':hashlib.sha256(file.read_bytes()).hexdigest()}
(out/'assets.json').write_text(json.dumps(audit,indent=2,ensure_ascii=False)+'\n')
