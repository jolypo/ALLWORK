import os
from playwright.sync_api import sync_playwright
import io,sys,time,uuid,json,fitz,zipfile,subprocess
from docx import Document
from PIL import Image
pw=sys.stdin.readline().strip()
base=os.environ.get('APP_URL','http://localhost:3000')
uid=lambda:str(uuid.uuid4())
def client():
 return play.request.new_context(base_url=base,extra_http_headers={'Origin':base,'x-app':'1'})
def post(c,a,file=None,**kw):
 data=json.dumps(dict(action=a,**kw))
 r=c.post('/api',multipart={'data':data,'file':dict(name=kw['name'],mimeType='application/octet-stream',buffer=file)} if file else None,data=None if file else data)
 assert r.ok,(a,r.status,r.text()[:200])
 return r.json()
def pdf(text):
 d=fitz.open();p=d.new_page();p.insert_text((80,90),text,fontsize=22);return d.tobytes()
def scan(data):
 return subprocess.check_output(['node','-e',"""const p=require('pngjs').PNG.sync.read(require('fs').readFileSync(0));console.log(require('jsqr')(p.data,p.width,p.height).data)"""],input=data).decode().strip()
with sync_playwright() as play:
 a=client();c=client()
 post(a,'login',login='admin',password=pw)
 user=uid();secret=uid()
 post(a,'create',login=user,password=secret)
 post(c,'login',login=user,password=secret)
 assert post(c,'list')['me']['temporary']
 password=uid()
 post(c,'password',password=password);post(c,'login',login=user,password=password)
 owner=post(c,'list')['me']['id']
 root=post(a,'folder',owner=owner,name='أرشيف')['id']
 sub=post(a,'folder',owner=owner,name='عقود',parent=root)['id']
 f=post(a,'upload',pdf('First'),owner=owner,parent=sub,name='أ.pdf')['id']
 assert c.get('/api?id='+post(a,'folder',name=uid())['id']).status==403
 z=zipfile.ZipFile(io.BytesIO(a.get('/api?id='+root+'&owner='+owner).body()))
 assert 'أرشيف/عقود/أ.pdf' in z.namelist()
 print('auth & zip OK')
 q=post(c,'qr',id=f,name='رمز.png')
 png=c.get('/api?id='+q['id']).body()
 link=scan(png)
 guest=client()
 assert guest.get(link).status==403
 post(c,'share',id=q['id']);assert guest.get(link).body().startswith(b'%PDF')
 post(c,'share',id=q['id']);assert guest.get(link).status==403
 print('QR OK')
 def upload(name,file):return post(c,'upload',file,name=name)['id']
 g=upload('second.pdf',pdf('Second'))
 pic=upload('code.png',png)
 doc=Document();doc.add_paragraph('مرحبا');doc.add_table(2,2);doc.add_picture(io.BytesIO(png),width=1000000);doc.add_page_break();buf=io.BytesIO();doc.save(buf)
 word=upload('demo.docx',buf.getvalue())
 def job(op,ids,**options):
  j=uid();post(c,'process',id=j,ids=ids,op=op,options=options,qr=q['id'] if op.endswith('edit') else None)
  for i in range(190):
   x=next(x for x in post(c,'list')['jobs'] if x['id']==j)
   if x['result'] or x['error']:break
   time.sleep(1)
  print(op,x['status'],x['error'])
  assert x['result']
  return c.get('/api?job='+j).body(),j
 result,j=job('edit',[f],pages=[dict(index=0,rotation=90)],size=155)
 assert scan(fitz.open(stream=result,filetype='pdf')[0].get_pixmap(matrix=fitz.Matrix(2,2)).tobytes())==link
 post(c,'save',version=True,job=j,name='أ.pdf')
 assert c.get(link).body()==result
 result,j=job('merge',[g,f])
 assert 'Second' in fitz.open(stream=result,filetype='pdf')[0].get_text()
 for mode in ['normal','medium','high','custom']:
  result,j=job('compress',[f],mode=mode)
  assert len(fitz.open(stream=result,filetype='pdf'))==1
  assert scan(fitz.open(stream=result,filetype='pdf')[0].get_pixmap(matrix=fitz.Matrix(2,2)).tobytes())==link
 result,j=job('word',[g])
 assert 'Second' in Document(io.BytesIO(result)).paragraphs[0].text
 result,j=job('pdf',[pic])
 assert len(fitz.open(stream=result,filetype='pdf'))==1
 result,j=job('docedit',[word],lines=['جديد'],x=250,y=350,size=150)
 assert Document(io.BytesIO(result)).tables
 edited=upload('edited.docx',result)
 result,j=job('pdf',[edited])
 assert scan(fitz.open(stream=result,filetype='pdf')[0].get_pixmap(matrix=fitz.Matrix(2,2)).tobytes())==link
 print('external rendering OK')
