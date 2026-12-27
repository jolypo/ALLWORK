import fitz,tempfile,json,subprocess,sys
from pathlib import Path
engine=Path('engine.py').resolve()
with tempfile.TemporaryDirectory() as folder:
 root=Path(folder)
 doc=fitz.open()
 pages=[]
 for original in (0,90,180,270):
  page=doc.new_page(width=600,height=800)
  page.insert_text((300,400),'Old',fontsize=16)
  page.set_rotation(original)
  for rotation in (0,90,180,270):
   for distance in (0,60,-60):
    dx,dy=[(distance,0),(0,-distance),(-distance,0),(0,distance)][rotation//90]
    pages.append(dict(index=page.number,rotation=rotation,edits=[dict(start=0,end=0,text='New',fontSize=16,dx=dx,dy=dy)]))
 doc.save(root/'0.pdf')
 (root/'params').write_text(json.dumps(dict(op='edit',name='out.pdf',inputs=[dict(name='in.pdf')],options=dict(pages=pages))))
 subprocess.run([sys.executable,engine,'run'],cwd=root,check=True)
 pdf=fitz.open(root/'out.pdf')
 for i,page in enumerate(pdf):
  words=page.get_text('words')
  assert len(words)==1 and words[0][4]=='New'
  x,y=words[0][:2]
  if not i%3:base=x,y
  else:
   assert abs(x-base[0]-(60 if i%3==1 else -60))<1 and abs(y-base[1])<1,(i,x,y,base)
 print('PASS PDF left and right for 16 combinations of source and editor rotation')
