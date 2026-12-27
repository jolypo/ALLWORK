import fitz,sys,json,tempfile,subprocess,io
from pathlib import Path
from PIL import Image
def sample():
 doc=fitz.open()
 page=doc.new_page(width=595,height=842)
 page.insert_text((30,44),'PDF compression test',fontsize=14)
 buf=io.BytesIO()
 Image.effect_noise((1850,2400),46).convert('RGB').save(buf,'JPEG',quality=94)
 page.insert_image(fitz.Rect(30,65,560,812),stream=buf.getvalue())
 return doc.tobytes()
def check(source,target):
 with tempfile.TemporaryDirectory() as folder:
  d=Path(folder)
  (d/'0.pdf').write_bytes(source)
  options=dict(mode='custom',dpi=200,quality=90,targetMB=target/1e6)
  (d/'params').write_text(json.dumps(dict(inputs=[dict(name='test.pdf')],name='out.pdf',op='compress',options=options)))
  subprocess.run([sys.executable,Path('engine.py').resolve(),'run'],cwd=d,check=True)
  result=json.loads((d/'compression.json').read_text())
  assert (d/'out.pdf').stat().st_size==result['bytes']
  with fitz.open(d/'out.pdf') as doc:assert 'PDF compression test' in doc[0].get_text()
  print(len(source),result)
  return result
if __name__=='__main__':
 data=sample()
 a=check(data,200000)
 b=check(data,1000)
 assert 1<a['attempts']<=6 and a['bytes']<=200000
 assert 1000<b['bytes']<a['bytes']
 txt=fitz.open()
 txt.new_page().insert_text((30,50),'PDF compression test')
 assert check(txt.tobytes(),100)['attempts']==1
