"""Verify editable page backgrounds and style transfer without using account data."""
import subprocess,tempfile,sys,json
from pathlib import Path
import fitz
from docx import Document
engine=Path('engine.py').resolve()
with tempfile.TemporaryDirectory() as wd:
 root=Path(wd)
 def run(op,options):
  (root/'params').write_text(json.dumps(dict(op=op,options=options,inputs=[dict(name='test.pdf')],name='test.docx' if op=='word' else 'test.pdf')))
  subprocess.run([sys.executable,engine,'run'],cwd=root,check=True)
 def inspect(file,fmt,*args):
  return json.loads(subprocess.check_output([sys.executable,engine,'inspect',fmt,*args,'rich'],cwd=root,input=(root/file).read_bytes()))
 d=fitz.open()
 for n in range(2):
  p=d.new_page(width=720,height=540)
  p.draw_rect((0,0,720,65),color=None,fill=(.01,.39,.35))
  p.insert_text((50,45),'Heading',fontname='tibo',fontsize=25,color=(1,1,1))
  p.insert_text((50,100),'Sample',fontname='tibo',fontsize=15,color=(1,0,0))
  p.insert_text((50,150),'Original',fontsize=21)
  p.insert_htmlbox(fitz.Rect(50,245,510,300),'<div dir="rtl" style="font-size:20pt">تجربة الخط العربي</div>')
 d.save(root/'0.pdf')
 source=inspect('0.pdf','pdf','0')['words'][1]
 assert source['bold'] and source['fontSize']==15 and source['color']=='#ff0000'
 run('edit',dict(pages=[dict(index=0,rotation=0,edits=[dict(source,start=2,end=2,text='New')])]))
 new=fitz.open(root/'out.pdf')
 spans=[s for b in new[0].get_text('dict')['blocks'] for l in b.get('lines',[]) for s in l['spans']]
 assert any(s['text']=='Sample' for s in spans)
 updated=next(s for s in spans if s['text']=='New')
 assert updated['size']==15 and updated['color']==16711680 and updated['flags']&16
 run('word',{'wordMode':'layout'})
 data=inspect('out.docx','docx')
 assert len(data['backgrounds'])==2 and len(data['frames'])==8
 assert data['styles'][1]['color'].lower()=='#ffffff'
 assert data['lines'].count('تجربة الخط العربي')==2,data['lines']
 assert len(Document(root/'out.docx').paragraphs)==12
 subprocess.run(['soffice','-env:UserInstallation='+ (root/'profile').as_uri(),'--headless','--convert-to','pdf','out.docx'],cwd=root,check=True)
 rendered=fitz.open(root/'out.pdf')
 assert len(rendered)==2,len(rendered)
 for page in rendered:
  assert page.rect.width==720 and page.get_images() and 'Heading' in page.get_text()
  assert page.get_pixmap().pixel(15,15)[0]<40
 print('Style transfer, bilingual layout, editable frames and LibreOffice rendering OK')
