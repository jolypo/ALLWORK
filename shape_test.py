from pathlib import Path
import json,sys,subprocess,tempfile,fitz
from docx import Document
engine=Path('engine.py').resolve()
with tempfile.TemporaryDirectory() as folder:
 root=Path(folder)
 doc=Document()
 doc.add_paragraph('Intro')
 doc.save(root/'0.docx')
 kinds=['text','rect','ellipse','roundRect','diamond','rightArrow','triangle']
 shapes=[dict(kind=k,text='Box Test' if i==0 else 'مثال',width=150,height=65,fill='#CCFBF1',stroke='#0F766E',thickness=2,color='#13233A',fontSize=14,font='Arial',bold=i==0,italic=False,align='center',position='center') for i,k in enumerate(kinds)]
 params=dict(name='out.pdf',op='wordpdf',inputs=[dict(name='input.docx')],options=dict(full=[dict(source=0,keep=True)]+[dict(shape=s) for s in shapes]))
 (root/'params').write_text(json.dumps(params))
 subprocess.run([sys.executable,engine,'run'],cwd=root,check=True)
 saved=(root/'out.docx').read_bytes()
 data=json.loads(subprocess.check_output([sys.executable,engine,'inspect','docx','rich'],input=saved,cwd=root))
 items=[x['shape'] for x in data['content'][1:]]
 print(items[0])
 assert [v['kind'] for v in items]==kinds
 pdf=fitz.open(root/'out.pdf')
 print([(p.get_text()[:100],len(p.get_drawings())) for p in pdf])
 assert 'Box Test' in pdf[0].get_text()
 assert sum(len(p.get_drawings()) for p in pdf)>=7
 print('PASS shapes and text in LibreOffice PDF')
