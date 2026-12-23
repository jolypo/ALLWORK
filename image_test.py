from pathlib import Path
import fitz, tempfile,json,subprocess,sys
from PIL import Image
sys.path.insert(0,str(Path('.python-deps').resolve()))
from pillow_heif import register_heif_opener
register_heif_opener()
engine=Path('engine.py').resolve()
with tempfile.TemporaryDirectory() as directory:
 root=Path(directory)
 formats=['jpeg','png','webp','gif','bmp','tiff','avif','heic','heif','jpg','tif']
 files=[]
 for i,ext in enumerate(formats):
  f=root/f'{i}.{ext}'
  Image.new('RGB',(240,120) if i%2 else (120,240),('red' if i%2 else 'blue')).save(f)
  subprocess.run(['prlimit','--as=3221225472','--','python3',engine,'check',ext],input=f.read_bytes(),check=True,cwd=root)
  files.append({'name':f.name})
  print('OK',ext)
 def run(op,ext,options):
  (root/'params').write_text(json.dumps(dict(inputs=files,op=op,name='result.'+ext,options=options)))
  subprocess.run(['prlimit','--as=3221225472','--','python3',engine,'run'],cwd=root,check=True)
  return root/('out.'+ext)
 d=fitz.open(run('pdf','pdf',dict(paper='auto',margin=18)))
 assert len(d)==len(files)
 for i,page in enumerate(d):
  assert (page.rect.width>page.rect.height)==bool(i%2)
  rgb=page.get_pixmap().pixel(298,298)
  assert rgb[0 if i%2 else 2]>220
 files=files[:1]
 for ext in ['jpg','png','webp']:
  im=Image.open(run('image',ext,dict(format=ext)))
  assert im.size==(120,240)
 print('PDF order, dimensions and output images OK')
