"""Exercise Writer's initial view and reject other actions, without a live provider."""
from pathlib import Path
from tempfile import TemporaryDirectory
import fitz,subprocess,sys,json,os
engine=Path('engine.py').resolve()
with TemporaryDirectory() as folder:
 root=Path(folder)
 (root/'params').write_text(json.dumps(dict(op='pdf',inputs=[dict(name='a.docx')],name='out.pdf',options={})))
 (root/'soffice').write_text('#!/bin/sh\ncp sample.pdf 0.pdf\n')
 (root/'soffice').chmod(0o700)
 env=dict(os.environ,PATH=folder+os.pathsep+os.environ['PATH'])
 for action,expected in [('[PAGE 0 R /XYZ null null 0]',0),('<< /S /JavaScript /JS (test) >>',51)]:
  d=fitz.open()
  pg=d.new_page()
  pg.insert_text((70,70),'Test document')
  d.xref_set_key(d.pdf_catalog(),'OpenAction',action.replace('PAGE',str(pg.xref)))
  (root/'sample.pdf').write_bytes(d.tobytes())
  assert subprocess.run([sys.executable,engine,'check','pdf'],cwd=root,input=d.tobytes()).returncode==51
  r=subprocess.run([sys.executable,engine,'run'],cwd=root,env=env)
  assert r.returncode==expected, r.returncode
  if expected==0:
   with fitz.open(root/'out.pdf') as pdf:
    assert 'Test document' in pdf[0].get_text()
    assert 'OpenAction' not in pdf.xref_get_keys(pdf.pdf_catalog())
   (root/'out.pdf').unlink()
  else:assert not (root/'out.pdf').exists()
print('PASS generated initial view removed, uploaded and active actions rejected')
