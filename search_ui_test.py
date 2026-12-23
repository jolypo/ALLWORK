"""Run against the temporary mock service created by integration_test.py."""
import os,sys,json
from playwright.sync_api import sync_playwright
base=os.environ['APP_URL']
secret=sys.stdin.readline().strip()
with sync_playwright() as p:
 c=p.request.new_context(base_url=base,extra_http_headers={'Origin':base,'x-app':'1'})
 def api(action,**data):
  data['action']=action
  if action=='upload':
   r=c.post('/api',multipart={'data':json.dumps(data),'file':dict(name='test.txt',mimeType='text/plain',buffer=b'Sample')})
  else:r=c.post('/api',data=data)
  assert r.ok,(action,r.status)
  return r.json()
 api('login',login='admin',password=secret)
 root=api('folder',name='الرياض')['id']
 sub=api('folder',parent=root,name='العقود')['id']
 sibling=api('folder',name='جدة')['id']
 f=api('upload',parent=sub,name='إيجار ١٢.txt')['id']
 api('upload',parent=root,name='إيجار 33.txt')
 api('upload',parent=sibling,name='إيجار 44.txt')
 api('qr',name='الفرع Alpha.png',id=f)
 api('qr',name='الفرع Beta.png')
 browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for width in (360,1440):
  page=browser.new_page(viewport={'width':width,'height':850},has_touch=width==360,storage_state=c.storage_state())
  page.set_default_timeout(6000)
  page.goto(base)
  q=page.locator('.fileSearch input')
  rows=page.locator('.fileView tbody tr')
  def search(text,count):
   q.fill(text)
   assert rows.count()==count,(text,rows.all_text_contents())
   assert page.evaluate('document.documentElement.scrollWidth')<=width
  search('ايجار',3)
  page.get_by_role('button',name='مسح البحث').click()
  rows.get_by_role('button',name='الرياض',exact=True).click()
  search('إِيجار',2)
  assert '44.txt' not in rows.all_text_contents()[0]
  search('12',1)
  assert 'العقود' in rows.first.inner_text()
  rows.locator('.resultPath').click()
  assert q.input_value()==''
  search('ايجار',1)
  search('44',0)
  assert page.get_by_text('لم نجد ملفات أو مجلدات مطابقة هنا.').is_visible()
  page.locator('main').get_by_role('button',name='رموز QR',exact=True).first.click()
  assert q.input_value()==''
  search('alpha',1)
  search('ايجار',1)
  assert 'Alpha.png' in rows.first.inner_text()
  search('Beta',1)
  search('44.txt',0)
  print('PASS',width,'nested search, exclusions, location, reset, Arabic, QR and source')
  page.close()
 browser.close()
