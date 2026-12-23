import os
from playwright.sync_api import sync_playwright
from pathlib import Path
import secrets,os,io,sys
from PIL import Image
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 page=b.new_page(viewport={'width':1440,'height':920},has_touch=True)
 page.set_default_timeout(9500)
 page.on('pageerror',lambda e:print('Page error',str(e)[:120]))
 page.goto(os.environ.get('APP_URL','http://localhost:3000'))
 def post(action,**kw):
  r=page.evaluate("""async data=>{const r=await fetch('/api',{method:'POST',headers:{'x-app':'1'},body:JSON.stringify(data)});return r.json()}""",dict(action=action,**kw))
  assert 'message' not in r,r.get('message')
  return r
 page.locator('[name=login]').wait_for()
 post('login',login='admin',password=sys.stdin.readline().strip())
 page.reload()
 import json
 def click(label):page.get_by_role('button',name=label,exact=True).click()
 def fill(label,v):page.get_by_label(label,exact=True).fill(v)
 click('Cloudinary')
 assert isinstance(post("cloudList")["items"],list)
 click('ملفاتي')
 def mock(route):
  if route.request.method=='POST' and json.loads(route.request.post_data)['action']=='cloudList':
   rows=[dict(id=str(i),kind='file',login='عرض',name='demo'+str(i)+'.pdf',versions=1,bytes=100,created='2025-06-12T'+stamp) for i,stamp in enumerate(['09:59:59.999','10:00:00.000','11:30:59.999','11:31:00.000'])]
   return route.fulfill(status=200,json=dict(items=rows,queue=dict(pending=0,failed=0),local=True))
  route.continue_()
 page.route('**/api',mock)
 click('Cloudinary')
 page.get_by_text('demo1.pdf',exact=True).wait_for()
 checks=page.locator('.cloudRows input')
 assert checks.count()==4
 fill('من تاريخ','2025-06-12')
 fill('إلى تاريخ','2025-06-12')
 fill('من وقت','10:00')
 fill('إلى وقت','11:30')
 assert checks.count()==2
 click('تحديد الكل')
 assert page.locator('.cloudRows input:checked').count()==2
 page.locator('.cloudPanel .red').first.click()
 assert page.locator('.reviewList bdi').all_text_contents()==['demo1.pdf','demo2.pdf']
 assert page.get_by_role('button',name='حذف نهائي').is_disabled()
 click('إلغاء')
 click('إلغاء تحديد الكل')
 assert page.locator('.cloudRows input:checked').count()==0
 checks.first.check()
 fill('إلى وقت','09:00')
 assert checks.count()==0 and page.locator('.cloudPanel .red').first.is_disabled()
 fill('إلى وقت','10:00')
 assert checks.count()==1 and page.locator('.cloudRows input:checked').count()==0
 page.set_viewport_size({'width':360,'height':800})
 assert page.evaluate('document.documentElement.scrollWidth')==360
 click('مسح الفترة')
 assert checks.count()==4
 print('PASS 1440/360, inclusive date range, select visible, cancel, reset, invalid dates')
 b.close()
