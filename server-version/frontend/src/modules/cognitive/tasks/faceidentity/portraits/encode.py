from pathlib import Path
import sys,json,hashlib
from PIL import Image
source,target=map(Path,sys.argv[1:])
files=sorted(source.glob('f??-*.png'));assert len(files)==132
audit={}
for file in files:
 destination=target/(file.stem+'.webp')
 with Image.open(file) as img: img.convert('L').resize((200,228),Image.Resampling.LANCZOS).save(destination,'WEBP',quality=90,method=6)
 audit[file.stem]=hashlib.sha256(destination.read_bytes()).hexdigest()
(target/'assets.json').write_text(json.dumps(audit,indent=2)+'\n')
