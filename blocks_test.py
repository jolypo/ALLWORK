"""Run the word block exporter, re-open, move and render externally."""
from docx import Document
from pathlib import Path
import subprocess,sys,tempfile,json,fitz
engine=Path("engine.py").resolve()
with tempfile.TemporaryDirectory() as wd:
 root=Path(wd)
 doc=Document();doc.add_paragraph('Original');doc.save(root/'0.docx')
 blocks=[dict(kind=k,x=125,y=y,width=230,height=65,page=0,par=0,cells=c) for k,y,c in [('text',250,[['Inserted']]),('table',430,[['CellA','CellB'],['خلية','Test']])]]
 for i in range(2):
  (root/'params').write_text(json.dumps(dict(op='docedit',name='out.docx',inputs=[dict(name='0.docx')],options=dict(lines=['Original'],floaters=blocks))))
  subprocess.run([sys.executable,engine,'run'],cwd=wd,check=True)
  data=(root/'out.docx').read_bytes()
  check=json.loads(subprocess.check_output([sys.executable,engine,'inspect','docx','rich'],input=data))
  print(check['floaters'])
  assert len(check['floaters'])==2 and check['floaters'][0]['x']==125+i*34 and check['floaters'][1]['cells'][1][0]=='خلية' and check['lines']==['Original']
  (root/'0.docx').write_bytes(data)
  for v in blocks:v['x']+=34
 subprocess.run(['soffice','-env:UserInstallation='+root.as_uri()+'/lo','--headless','--convert-to','pdf','out.docx'],cwd=wd,check=True,timeout=35)
 pdf=fitz.open(root/'out.pdf')
 print([page.get_text() for page in pdf])
 for word in ('Inserted','CellA','Original'):
  print(word,pdf[0].search_for(word))
  assert pdf[0].search_for(word)
