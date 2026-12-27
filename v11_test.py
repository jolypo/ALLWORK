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
  def upload(name,data):
   conn=http.client.HTTPConnection('127.0.0.1',int(port),timeout=120)
   h={'Origin':base,'x-app':'1','Cookie':'; '.join(i['name']+'='+i['value'] for i in a.storage_state()['cookies']),'Content-Type':'application/octet-stream','x-file-meta':urllib.parse.quote(json.dumps(dict(action='upload',name=name)))}
   conn.request('POST','/api',data,h)
   r=conn.getresponse();body=r.read();conn.close()
   assert r.status==200,(r.status,body[:80])
   return json.loads(body)['id']
  for n in ([20,100] if not os.getenv('FAST') else []):
   t=time.monotonic()
   fid=upload(str(n)+'.txt',b'A'*(n*1024*1024))
   print('PASS MiB',n,round(time.monotonic()-t,2),'s',next(l for l in Path('/proc/%d/status'%server.pid).read_text().splitlines() if 'VmHWM' in l))
  d=fitz.open();p=d.new_page();p.insert_text((80,80),'Previous')
  original=d.tobytes();fid=upload('sample.pdf',original)
  q=call(a,'qr',id=fid,name='link.png')
  link='/api?q='+next(x for x in call(a,'list')['nodes'] if x['id']==q['id'])['token']
  w=Document();w.sections[0].header.paragraphs[0].text='Header';w.add_paragraph('First');w.add_page_break();w.add_paragraph('Second');buf=io.BytesIO();w.save(buf)
  wid=upload('sample.docx',buf.getvalue())
  browser=play.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
  page=browser.new_page(viewport=dict(width=390,height=844),storage_state=a.storage_state())
  page.on('dialog',lambda d:d.accept())
  page.set_default_timeout(18000)
  page.add_init_script('''window.busyHistory=[];new MutationObserver(items=>{for(const i of items)if(i.target.classList.contains("waitLayer"))window.busyHistory.push(i.oldValue)}).observe(document,{subtree:true,attributeFilter:["data-active"],attributeOldValue:true})''')
  page.goto(base)
  page.get_by_text('تقليل حجم الملف',exact=True).first.click()
  dlg=page.locator('.pdfDesk')
  dlg.get_by_text('تقليل حجم الملف',exact=True).click()
  dlg.get_by_text('إلغاء العملية',exact=True).click()
  dlg.locator('.busyLocal').wait_for(state='hidden')
  page.wait_for_timeout(1300)
  assert any(j['status']=='ألغيت' for j in call(a,'list')['jobs'])
  assert page.locator('.waitLayer').get_attribute('data-active')=='false'
  assert 'true' in page.evaluate('busyHistory')
  print('PASS cancel, busy layer')
  dlg.get_by_text('تقليل حجم الملف',exact=True).click()
  dlg.get_by_text('استبدال الملف الحالي').click()
  dlg.wait_for(state='hidden')
  assert next(x for x in call(a,'list')['nodes'] if x['id']==fid)['rev']==2
  assert 'Previous' in fitz.open(stream=a.get(link).body(),filetype='pdf')[0].get_text()
  call(a,'restoreVersion',id=fid,rev=2)
  assert a.get(link).body()==original
  print('PASS compression, replace, QR, restore')
  page.locator('.wordLink').first.click()
  page.locator('.wordTools summary').click()
  page.get_by_placeholder('بحث في الفقرات').fill('First')
  page.get_by_placeholder('النص البديل').fill('Edited')
  page.get_by_text('استبدال الكل',exact=True).click()
  page.wait_for_timeout(3200)
  assert call(a,'lastDraft')['data']['id']==wid
  page.get_by_text('معاينة الصفحات وتصدير PDF').click()
  url=dlg.locator('a').filter(has_text='تنزيل PDF').get_attribute('href',timeout=45000)
  dlg.get_by_alt_text('معاينة الصفحة 1',exact=True).wait_for()
  dlg.get_by_text('التالية',exact=True).click()
  dlg.get_by_alt_text('معاينة الصفحة 2',exact=True).wait_for()
  call(u,'proof',403,job=url.split('=')[-1],page=0)
  pdf=fitz.open(stream=a.get(url).body(),filetype='pdf')
  assert len(pdf)==2 and 'Header' in pdf[0].get_text() and 'Edited' in pdf[0].get_text() and 'Second' in pdf[1].get_text()
  print('PASS Word preview draft export and pagination')
  page.goto(base)
  f=Path(path)/'broken.pdf'
  f.write_bytes(b'invalid pdf')
  page.locator('input[type=file]').first.set_input_files(str(f))
  page.get_by_text('ملف تالف',exact=False).first.wait_for()
  assert page.locator('.waitLayer').get_attribute('data-active')=='false'
  print('PASS failed upload cleanup')
  page.reload()
  for n in [200,500,1000,1700,3000]:
   f=Path(path)/('%d.txt'%n)
   with f.open('wb') as h:h.truncate(n*1024*1024)
   page.locator('input[type=file]').first.set_input_files(str(f))
   page.get_by_text('يتطلب Cloudinary',exact=False).first.wait_for()
   print('PASS UI rejects',n)
   page.reload()
  browser.close()
 finally:stop()
