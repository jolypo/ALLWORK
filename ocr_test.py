import os,subprocess,tempfile,json,fitz
from pathlib import Path
from docx import Document
engine=Path('engine.py').resolve()
with tempfile.TemporaryDirectory() as tmp:
 os.chdir(tmp)
 d=fitz.open()
 page=d.new_page()
 page.insert_htmlbox(fitz.Rect(40,40,510,250),'<div dir="rtl" style="font-size:30px">مرحبا بالعالم</div><p style="font-size:32px">Document number 123</p>')
 img=page.get_pixmap(matrix=fitz.Matrix(3,3))
 scanned=fitz.open()
 s=scanned.new_page()
 s.insert_image(s.rect,pixmap=img)
 scanned.save('0.pdf')
 Path('params').write_text(json.dumps(dict(op='word',name='a.docx',inputs=[dict(name='scan.pdf')],options={})))
 subprocess.run(['python3',engine,'run'],check=True)
 text=' '.join(p.text for p in Document('out.docx').paragraphs)
 print(text)
 assert 'Document' in text and 'العالم' in text
