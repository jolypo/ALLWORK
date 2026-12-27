"""Isolated production server with private local Cloudinary double."""
import os, sys, secrets, subprocess, tempfile, time, socket, concurrent.futures
from playwright.sync_api import sync_playwright
token=lambda:secrets.token_urlsafe(24)
with socket.socket() as s:
 s.bind(('127.0.0.1',0))
 port=str(s.getsockname()[1])
base='http://127.0.0.1:'+port
passwords={u:token() for u in ['admin','user1','user2']}
env=dict(os.environ,PORT=port,APP_URL=base,SESSION_SECRET=token(),DATA_ENCRYPTION_KEY=token(),NODE_ENV='production')
for u,v in passwords.items():
 env['INITIAL_'+u.upper()+'_USERNAME']=u
 env['INITIAL_'+u.upper()+'_PASSWORD']=v
def call(client,action,status=200,**data):
 r=client.post('/api',data=dict(data,action=action))
 assert r.status==status,(action,r.status,r.text()[:120])
 return r.json()
def start():
 global server
 server=subprocess.Popen(['node','server.mjs','--mock'],env=env)
 for _ in range(100):
  if server.poll()!=None:raise RuntimeError('Startup failed')
  try:
   if client().get('/healthz').ok:return
  except Exception:pass
  time.sleep(.25)
 raise RuntimeError('Startup timeout')
def stop():
 server.terminate()
 server.wait(timeout=32)
with tempfile.TemporaryDirectory() as path,sync_playwright() as play:
 env['MOCK_DIR']=path
 def client():return play.request.new_context(base_url=base,extra_http_headers={'Origin':base,'x-app':'1'})
 try:
  start()
  cs=[client() for _ in passwords]
  a,u,v=cs
  call(a,'login',403,login='admin',password=token())
  for c,k in zip(cs,passwords):
   call(c,'login',login=k,password=passwords[k])
   assert call(c,'list')['me']['temporary']
   passwords[k]=token()
   call(c,'password',password=passwords[k])
   call(c,'login',login=k,password=passwords[k])
  import fitz,io,json,http.client,urllib.parse
  from pathlib import Path
  from docx import Document
  w=Document()
  w.sections[0].header.paragraphs[0].text='خطاب رسمي'
  w.add_heading('محضر الاجتماع',0).alignment=1
  w.add_paragraph('اجتمع الفريق لمناقشة النسخة الجديدة من منصة إدارة المستندات.')
  w.add_paragraph('Original Document')
  w.add_table(rows=1,cols=2).cell(0,0).text="ملاحظة"
  buf=io.BytesIO();w.save(buf)
  browser=play.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
  page=browser.new_page(viewport=dict(width=1440,height=970),storage_state=a.storage_state())
  page.on('pageerror',lambda e:print('JS exception',str(e)[:90]))
  page.set_default_timeout(35000)
  page.set_default_timeout(14000)
  def button(label):return page.get_by_role('button',name=label,exact=True).first
  r=a.post('/api',multipart={'data':json.dumps(dict(action='upload',name='demo.docx')),'file':dict(name='demo.docx',mimeType='application/octet-stream',buffer=buf.getvalue())})
  assert r.ok
  fid=r.json()['id']
  qr=call(a,'qr',id=fid,name='اختبار.png')
  pdf=fitz.open()
  pdf.new_page(width=600,height=800).insert_text((140,120),'Move',fontsize=18)
  r=a.post('/api',multipart={'data':json.dumps(dict(action='upload',name='move.pdf')),'file':dict(name='move.pdf',mimeType='application/pdf',buffer=pdf.tobytes())})
  pid=r.json()['id']
  page.goto(base)
  page.locator('.wordLink').first.click()
  area=page.locator('.fullWord .note-editable')
  area.wait_for()
  area.locator('p').nth(1).click()
  button('مربع نص').click()
  page.get_by_label('نص الشكل',exact=True).fill('نموذج للاعتماد')
  button('عريض').click()
  button('تم').click()
  page.set_viewport_size(dict(width=360,height=910))
  area.locator('p').nth(2).click()
  button('إدراج شكل').click()
  page.locator('.shapeTools select').first.select_option('ellipse')
  page.get_by_label('نص الشكل',exact=True).fill('معتمد')
  assert page.evaluate("document.documentElement.scrollWidth")<=360
  button('تم').click()
  page.screenshot(path='/tmp/shapemobile117.png')
  page.set_viewport_size(dict(width=1440,height=1080))
  page.locator('.wordFigure').last.click()
  page.wait_for_timeout(500)
  page.screenshot(path='/tmp/shape117.png')
  button('تم').click()
  button('حفظ التعديلات').click()
  page.locator('.wordLink').first.wait_for(timeout=24000)
  doc=Document(io.BytesIO(a.get('/api?id='+fid).body()))
  assert len(doc._element.xpath('.//w:txbxContent'))==2
  page.locator('.wordLink').first.click()
  area.get_by_text('معتمد',exact=True).wait_for()
  assert area.locator('.wordFigure').count()==2
  print('PASS Word box + ellipse formatting, DOCX save, mobile, reopen')
  page.reload()
  page.locator('tr').filter(has_text='move.pdf').get_by_role('button',name='تحرير',exact=True).click()
  page.locator('[data-word="0"]').click()
  page.get_by_label('النص المحدد',exact=True).fill('Moved')
  box=page.locator('.movePdfText').bounding_box()
  paper=page.locator('.pdfLayer').bounding_box()
  x=box['x']+box['width']/2
  y=box['y']+box['height']/2
  page.mouse.move(x,y);page.mouse.down()
  page.mouse.move(x+paper['width']/6,y,steps=8)
  page.mouse.up()
  page.get_by_label('تحريك النص يسارًا',exact=True).click()
  print('slider',page.locator('.movePdfControls input').input_value())
  page.screenshot(path='/tmp/move117.png')
  button('تحديث النص').click()
  page.wait_for_timeout(1800)
  button('حفظ التعديلات').click()
  page.locator('.wordLink').first.wait_for(timeout=24000)
  saved=fitz.open(stream=a.get('/api?id='+pid).body(),filetype='pdf')
  words=saved[0].get_text('words')
  print(words)
  assert len(words)==1 and words[0][4]=='Moved' and abs(words[0][0]-237)<2
  print('PASS PDF horizontal drag + left button and saved coordinates')
  browser.close()
 except Exception:
  if 'page' in locals():
   print(page.locator('body').inner_text()[:350])
   page.screenshot(path='/tmp/err117.png')
  raise
 finally:stop()
