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
  pdf=fitz.open()
  from compression_target_test import sample
  data=sample()
  r=a.post('/api',multipart={'data':json.dumps(dict(action='upload',name='target.pdf')),'file':dict(name='target.pdf',mimeType='application/pdf',buffer=data)})
  assert r.ok
  source=r.json()['id']
  call(a,'process',403,id=str(__import__('uuid').uuid4()),op='compress',ids=[source],options=dict(mode='custom',targetMB=-1))
  browser=play.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
  page=browser.new_page(viewport=dict(width=360,height=840),storage_state=a.storage_state(),has_touch=True)
  page.set_default_timeout(30000)
  page.on('pageerror',lambda e:print('JS',str(e)[:130]))
  page.goto(base)
  page.get_by_text('target.pdf',exact=True).first.click()
  dialog=page.locator('.pdfDesk')
  dialog.locator('select').first.select_option('custom')
  slider=page.locator('.targetSlider')
  before=slider.input_value()
  box=slider.bounding_box()
  cdp=page.context.new_cdp_session(page)
  y=box['y']+box['height']/2
  for k in range(11):
   cdp.send('Input.dispatchTouchEvent',{'type':'touchStart' if k==0 else 'touchMove','touchPoints':[{'x':box['x']+box['width']*(.5-k*.038),'y':y}]})
   page.wait_for_timeout(30)
  cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
  target=int(slider.input_value())
  assert target<int(before)
  print('slider',before,target,page.locator('.compressionSize output').inner_text())
  assert dialog.evaluate('d=>d.scrollWidth<=d.clientWidth+1')
  page.screenshot(path='/tmp/compress360.png')
  dialog.get_by_role('button',name='تقليل حجم الملف').click()
  dialog.get_by_text('الحجم الفعلي',exact=False).first.wait_for()
  job=call(a,'list')['jobs'][0]
  print('desk',job['compression'])
  assert job['compression']['target']==target and job['bytes']<=target
  assert len(a.get('/api?job='+job['id']).body())==job['bytes']
  page.screenshot(path='/tmp/pressed360.png')
  dialog.get_by_role('button',name='إغلاق',exact=True).click()
  page.set_viewport_size(dict(width=1440,height=950))
  page.get_by_role('button',name='أدوات الملفات',exact=True).first.click()
  page.locator('.toolgrid').get_by_text('ضغط PDF',exact=True).click()
  page.locator('.source input[type=file]').set_input_files(dict(name='new.pdf',mimeType='application/pdf',buffer=data))
  page.locator('select').filter(has=page.locator('option[value="custom"]')).first.select_option('custom')
  slider.focus()
  slider.press('ArrowLeft')
  amount=page.get_by_label('الحجم المطلوب',exact=True)
  amount.fill('0.001')
  amount.press('Tab')
  assert slider.input_value()=='1000'
  page.screenshot(path='/tmp/compress1440.png')
  page.locator('.tools>button.primary').click()
  page.get_by_text('تعذّر بلوغ الهدف',exact=False).first.wait_for()
  job=call(a,'list')['jobs'][0]
  print('tools',job['compression'])
  assert job['saved'] and job['compression']['target']==1000 and job['bytes']>1000
  assert len(a.get('/api?id='+job['saved']).body())==job['bytes']
  print('PASS touch, size estimate, realistic and unreachable targets, saved bytes')
  browser.close()
 except Exception:
  if 'page' in locals():
   print(page.locator('body').inner_text()[:400])
   page.screenshot(path='/tmp/err119.png')
  raise
 finally:stop()
