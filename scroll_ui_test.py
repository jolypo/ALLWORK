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
  for i in range(9):
   pg=pdf.new_page(width=595,height=842)
   pg.draw_rect(fitz.Rect(30,30,565,145),fill=(.05,.38,.36),color=None)
   pg.insert_text((65,105),f'PAGE   {i+1}   /   9',fontsize=28,color=(1,1,1))
   pg.insert_htmlbox(fitz.Rect(45,180,550,400),'<div dir="rtl" style="font-size:23pt;color:#13233a">معاينة المستند</div><p dir="rtl" style="font-size:17pt">يمكنك التمرير للأسفل لمتابعة القراءة، أو اختيار رقم الصفحة من الشريط العلوي.</p>')
   pg.insert_text((60,780),str(i+1),fontsize=20)
   if i in (2,6):pg.set_rotation(90)
  data=pdf.tobytes(garbage=4,deflate=True)
  r=a.post('/api',multipart={'data':json.dumps(dict(action='upload',name='scroll.pdf')),'file':dict(name='scroll.pdf',mimeType='application/pdf',buffer=data)})
  assert r.ok
  call(u,'proof',403,id=r.json()['id'],page=1)
  browser=play.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
  for width in (360,1440):
   page=browser.new_page(viewport=dict(width=width,height=820 if width==360 else 990),storage_state=a.storage_state(),has_touch=True)
   page.set_default_timeout(20000)
   page.on('pageerror',lambda e:print('JS',str(e)[:100]))
   page.goto(base)
   page.get_by_text('scroll.pdf',exact=True).first.click()
   dialog=page.locator('.pdfDesk')
   nav=dialog.locator('.proofNav')
   selector=nav.locator('select')
   figures=dialog.locator('figure')
   figures.nth(1).locator('img').wait_for()
   assert figures.count()==9 and selector.input_value()=='0'
   if width==360:
    cdp=page.context.new_cdp_session(page)
    for j in range(2):
     for k in range(13):
      cdp.send('Input.dispatchTouchEvent',{'type':'touchStart' if k==0 else 'touchMove','touchPoints':[{'x':170,'y':710-k*26}]})
      page.wait_for_timeout(28)
     page.wait_for_timeout(150)
     cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
   else:
    page.mouse.move(715,670);page.mouse.wheel(0,1450)
   page.wait_for_timeout(550)
   print('scrolled',width,selector.input_value(),nav.bounding_box())
   assert int(selector.input_value())>=1
   assert page.evaluate('document.documentElement.scrollWidth')<=width
   selector.select_option('6')
   figures.nth(6).locator('img').wait_for()
   figures.nth(7).locator('img').wait_for()
   assert selector.input_value()=='6'
   nav.get_by_text('التالية',exact=True).click()
   assert selector.input_value()=='7'
   nav.get_by_text('السابقة',exact=True).click()
   assert selector.input_value()=='6'
   selector.select_option('1')
   figures.nth(1).locator('img').wait_for()
   figures.nth(2).locator('img').wait_for()
   dialog.evaluate('(d,v)=>d.scrollTop+=v',210 if width==360 else 705)
   page.wait_for_timeout(400)
   page.screenshot(path='/tmp/scroll'+str(width)+'.png')
   selector.select_option('8')
   figures.nth(8).locator('img').wait_for()
   assert nav.get_by_text('التالية',exact=True).is_disabled()
   assert dialog.locator('figure img').count()<=6
   nav.get_by_role('button',name='إغلاق المعاينة').click()
   dialog.wait_for(state='detached')
   print('PASS',width,'scroll, prev, next, jump and image limit')
   page.close()
  browser.close()
 except Exception:
  if 'page' in locals() and not page.is_closed():page.screenshot(path='/tmp/scrollerr.png')
  raise
 finally:stop()
