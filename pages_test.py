import fitz, json, tempfile,sys,subprocess
from pathlib import Path
from docx import Document
engine=Path('engine.py').resolve()
with tempfile.TemporaryDirectory() as tmp:
 root=Path(tmp)
 def engine_call(*args,data=None):
  return subprocess.check_output([sys.executable,engine,*args],input=data,cwd=tmp)
 doc=fitz.open()
 for i in range(6):
  page=doc.new_page(width=640 if i==3 else 500,height=520 if i==3 else 760)
  page.insert_text((55,200),'Sentence number '+str(i),fontsize=22,rotate=90 if i==4 else 0)
  if i in [1,2,5]:page.set_rotation({1:90,2:270,5:180}[i])
 data=doc.tobytes()
 (root/'0.pdf').write_bytes(data)
 pages=json.loads(engine_call('inspect','pdf','rich',data=data))
 assert [p['rotation'] for p in pages]==[0,270,90,0,90,180],pages
 assert len(json.loads(engine_call('inspect','pdf','thumbs','[0,1,2,3,4,5]',data=data)))==6
 for p in pages:
  p['edits']=[dict(start=0,end=0,text='Cairo',color='#207050',fontSize=16,font='Cairo',bold=True)]
  p['label']=dict(tx=50,ty=250,text='ملف تجريبي',font='Tajawal',fontSize=18)
 opts=dict(pages=pages)
 (root/'params').write_text(json.dumps(dict(name='a.pdf',op='edit',inputs=[{'name':'a.pdf'}],options=opts)))
 engine_call('run')
 out=fitz.open(root/'out.pdf')
 for page in out:
  spans=[s for b in page.get_text('dict')['blocks'] for line in b.get('lines',[]) for s in line['spans']]
  print(page.number,page.rotation,[s['font'] for s in spans])
  assert any('Cairo' in s['font'] for s in spans) and any('Tajawal' in s['font'] for s in spans)
  assert page.rotation==0 and 'Sentence' not in page.get_text()
  assert all(line['dir'][0]>.95 for b in page.get_text('dict')['blocks'] for line in b['lines'])
 print('Six pages, text orientation and embedded fonts OK')
