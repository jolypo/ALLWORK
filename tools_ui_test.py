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
  page.goto(base)
  def button(text):return page.get_by_role('button',name=text,exact=True).first
  button('أدوات الملفات').click()
  page.locator('.source input[type=file]').set_input_files(dict(name='meeting.docx',mimeType='application/octet-stream',buffer=buf.getvalue()))
  button('تحويل إلى PDF').wait_for()
  page.screenshot(path='/tmp/tools_select.png')
  assert not any(n['kind']=='file' for n in call(a,'list')['nodes'])
  button('تحويل إلى PDF').click()
  page.locator('.waitLayer[data-active=true]').wait_for()
  page.wait_for_timeout(300)
  loader=page.locator('.waitLayer > div')
  box=loader.bounding_box()
  assert abs(box['y']+box['height']/2-485)<8 and abs(box['x']+box['width']/2-720)<8
  assert loader.inner_text().strip()
  page.screenshot(path='/tmp/tool_loading.png')
  page.get_by_text('meeting.pdf',exact=True).first.wait_for()
  info=call(a,'list')
  results=[n for n in info['nodes'] if n['kind']=='file']
  assert [n['name'] for n in results]==['meeting.pdf']
  pdf=a.get('/api?id='+results[0]['id']).body()
  assert 'Original Document' in fitz.open(stream=pdf,filetype='pdf')[0].get_text()
  print('PASS Word to PDF, loader, output only, files view')
  button('أدوات الملفات').click()
  button('PDF إلى Word').click()
  page.locator('.source input[type=file]').set_input_files(dict(name='converted.pdf',mimeType='application/pdf',buffer=pdf))
  button('تحويل إلى Word').click()
  page.get_by_text('converted.docx',exact=True).first.wait_for()
  assert len([n for n in call(a,'list')['nodes'] if n['kind']=='file'])==2
  print('PASS PDF to Word, files view')
  r=a.post('/api',multipart={'data':json.dumps(dict(action='upload',name='demo.docx')),'file':dict(name='demo.docx',mimeType='application/octet-stream',buffer=buf.getvalue())})
  assert r.ok
  page.reload()
  page.get_by_text('demo.docx',exact=True).first.click()
  page.locator('.fullWord .note-editable').wait_for()
  for width in [1440,360]:
   page.set_viewport_size(dict(width=width,height=950))
   page.wait_for_timeout(450)
   stage=page.locator('.note-editing-area').bounding_box()
   props=page.locator('.qrCommands').bounding_box()
   paper=page.locator('.note-editable').bounding_box()
   print(width,paper,props['y'],stage)
   assert abs(paper['x']+paper['width']/2-width/2)<18 and props['y']>=stage['y']+stage['height']-2
   assert page.evaluate('document.documentElement.scrollWidth')<=width
   page.screenshot(path='/tmp/tools_word'+str(width)+'.png')
  print('PASS centered editor desktop and mobile')
  page.set_viewport_size(dict(width=1440,height=950))
  page.reload()
  page.locator('tr').filter(has_text='meeting.pdf').get_by_role('button',name='تحرير',exact=True).click()
  page.locator('.sheetPage').first.wait_for()
  stage=page.locator('.stage').bounding_box()
  paper=page.locator('.sheet').bounding_box()
  assert abs(paper['x']+paper['width']/2-720)<18
  assert page.locator('.properties').bounding_box()['y']>=stage['y']+stage['height']-2
  page.screenshot(path='/tmp/tools_pdf.png')
  print('PASS centered PDF with controls below')
  page.goto(base)
  button('أدوات الملفات').click()
  page.locator('.source input[type=file]').set_input_files(dict(name='broken.docx',mimeType='application/octet-stream',buffer=b'invalid'))
  button('تحويل إلى PDF').click()
  page.locator('.tools [role=alert]').wait_for()
  assert not any(n['name']=='broken.pdf' or n['name']=='broken.docx' for n in call(a,'list')['nodes'])
  print('PASS bad input stays in tools with no saved file')
  browser.close()
 except Exception:
  if 'page' in locals():print(page.locator('body').inner_text()[:420])
  raise
 finally:stop()
