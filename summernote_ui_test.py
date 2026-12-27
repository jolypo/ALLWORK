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
  guest=browser.new_page(viewport=dict(width=360,height=810))
  guest.goto(base)
  guest.locator('input[name=login]').wait_for()
  guest.wait_for_timeout(350)
  guest.screenshot(path='/tmp/login115.png')
  page.goto(base)
  button('مستندات Word').click()
  page.locator('.wordLink').first.wait_for()
  page.screenshot(path='/tmp/library115.png')
  button('ملفات PDF').click()
  page.locator('.emptyLibrary').wait_for()
  button('الإدارة').click()
  page.locator('.storageSummary').wait_for()
  assert page.locator('.memberInfo').count()==3
  page.screenshot(path='/tmp/admin115.png')
  print('PASS Word/PDF libraries and user storage')
  for width in [1440,360]:
   page.set_viewport_size(dict(width=width,height=900))
   assert page.evaluate('document.documentElement.scrollWidth')<=width
  page.set_viewport_size(dict(width=1440,height=950))
  button('ملفاتي').click()
  page.locator('.wordLink').first.click()
  area=page.locator('.fullWord .note-editable')
  area.wait_for()
  assert area.get_attribute('dir')=='rtl'
  assert area.locator('p').count()>=3 and area.locator('table').count()==1
  page.screenshot(path='/tmp/rich116.png')
  assert 'عريض' in str(page.locator('.note-btn-bold').first.evaluate('el=>el.outerHTML'))
  def select(el):
   el.click()
   el.evaluate('el=>{const r=document.createRange();r.selectNodeContents(el);window.getSelection().removeAllRanges();window.getSelection().addRange(r)}')
  select(area.locator('p').nth(1))
  page.keyboard.insert_text('تجربة تنسيق عربي')
  select(area.locator('p').nth(1))
  page.locator('.note-btn-bold').first.click()
  area.locator('p').nth(2).click()
  page.keyboard.press('End')
  page.keyboard.press('Enter')
  page.keyboard.insert_text('فقرة جديدة')
  select(area.locator('td').first)
  page.keyboard.insert_text('تمت المراجعة')
  page.set_viewport_size(dict(width=360,height=900))
  page.wait_for_timeout(450)
  page.screenshot(path='/tmp/richmobile116.png')
  assert page.evaluate("document.documentElement.scrollWidth")<=360
  print('mobile OK')
  button('حفظ التعديلات').click()
  page.locator('.wordLink').first.wait_for(timeout=25000)
  doc=Document(io.BytesIO(a.get('/api?id='+fid).body()))
  print([p.text for p in doc.paragraphs],doc.tables[0].cell(0,0).text)
  assert doc.paragraphs[1].text=='تجربة تنسيق عربي'
  assert any(r.bold for r in doc.paragraphs[1].runs)
  assert doc.tables[0].cell(0,0).text=="تمت المراجعة"
  assert 'فقرة جديدة' in [p.text for p in doc.paragraphs]
  assert doc.sections[0].header.paragraphs[0].text=='خطاب رسمي'
  page.locator('.wordLink').first.click()
  area.get_by_text('فقرة جديدة').wait_for()
  print('PASS full Word edit, paragraph, formatting, table and reopen')
  page.set_viewport_size(dict(width=1440,height=950))
  area.locator('p').nth(2).click()
  page.keyboard.press('End')
  page.locator('.qrCommands select').select_option(qr['id'])
  button('إدراج QR').click()
  area.locator('img[data-image="qr"]').wait_for()
  from PIL import Image
  buf=io.BytesIO()
  Image.new('RGB',(128,64),'teal').save(buf,'PNG')
  area.locator('p').nth(1).click()
  page.keyboard.press('End')
  with page.expect_file_chooser() as chooser:button('إدراج صورة').click()
  chooser.value.set_files(dict(name='photo.png',mimeType='image/png',buffer=buf.getvalue()))
  area.locator('img[data-image="photo"]').wait_for()
  button('حفظ التعديلات').click()
  page.locator('.wordLink').first.wait_for(timeout=24000)
  doc=Document(io.BytesIO(a.get('/api?id='+fid).body()))
  assert len(doc.inline_shapes)==2,len(doc.inline_shapes)
  page.locator('.wordLink').first.click()
  area.locator('img').nth(1).wait_for()
  print('PASS inline QR and image saved and reopened')
  browser.close()
 except Exception:
  if 'page' in locals():
   print(page.locator('body').inner_text()[:320])
   page.screenshot(path='/tmp/summererror.png')
  raise
 finally:stop()
