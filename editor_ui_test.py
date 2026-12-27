import os
from playwright.sync_api import sync_playwright
from pathlib import Path
import secrets,os,io,sys
from PIL import Image
import tempfile
temp=tempfile.TemporaryDirectory()
os.chdir(temp.name)
Image.new('RGB',(60,90),'red').save('sample.webp')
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
 user='اختبار-'+secrets.token_hex(2);pwd=secrets.token_hex(9)
 post('create',login=user,password=pwd)
 post('login',login=user,password=pwd)
 pwd=secrets.token_hex(12);post('password',password=pwd)
 post('login',login=user,password=pwd)
 page.reload()
 def btn(label):return page.get_by_role('button',name=label,exact=True).first
 def click(label):btn(label).click()
 def shot(name):
  page.wait_for_timeout(500);page.screenshot(path=name+'.png')
  print(name,page.evaluate('document.documentElement.scrollWidth'))
 def qr():
  click('إنشاء الرمز')
  page.locator('.complete img').wait_for()
  click('عرض رموز QR')
 import fitz
 pdf=fitz.open();p1=pdf.new_page();p1.insert_text((54,165),'Keep Red Green Blue',fontsize=24);pdf.save('words.pdf')
 click('رمز QR جديد')
 page.locator('dialog input[type=file]').set_input_files('words.pdf')
 qr();click('ملفاتي');page.locator('tbody button').filter(has_text='ملفات QR').first.click();click('تحرير')
 page.locator('.sheetPage').wait_for()
 def drag(el,x,y):
  bb=el.bounding_box()
  a=bb['x']+bb['width']/2;b=bb['y']+bb['height']/2
  page.mouse.move(a,b);page.mouse.down();page.mouse.move(a+x,b+y,steps=8);page.mouse.up()
 page.locator('[data-word="1"]').click()
 page.locator('[aria-label="النص المحدد"]').fill('Rose')
 click('تحديث النص')
 page.locator('[data-word="2"]').tap()
 click('حذف النص')
 page.locator('.properties select[aria-label="اختيار الرمز"]').select_option(index=1)
 page.wait_for_timeout(200)
 el=page.locator('.qrObject').first
 before=el.bounding_box()['y']
 drag(el,110,145)
 print('PDF drag',el.bounding_box()['y']-before)
 assert el.bounding_box()['y']-before>130
 click('حفظ التعديلات')
 page.locator('main>section table').wait_for(timeout=15000)
 click('تحرير')
 page.locator('.sheetPage').wait_for()
 print(page.locator('[data-word]').evaluate_all('els=>els.map(e=>e.title)'))
 assert 'Rose' in page.locator('[data-word]').evaluate_all('els=>els.map(e=>e.title)')
 old=page.locator('.oldObjects .qrObject').first
 old.wait_for()
 prev=old.bounding_box()['y']
 drag(old,10,48)
 assert old.bounding_box()['y']-prev>42
 click('حفظ التعديلات')
 page.locator('main>section table').wait_for(timeout=15000)
 click('تحرير')
 old.wait_for()
 assert old.bounding_box()['y']-prev>42
 print('Reopen PDF object OK')
 click('تحويل إلى Word')
 page.get_by_role('button',name='تخطيط الصفحة',exact=True).click(timeout=30000)
 page.locator('.word .wordLine').first.wait_for(timeout=23000)
 print('WORD',page.locator('.word .wordLine').first.text_content())
 assert 'Rose' in ' '.join(page.locator('.word .wordLine').evaluate_all('els=>els.map(e=>e.textContent)'))
 page.locator('.word .wordLine').first.fill('تعديل ملف وورد')
 click('صورة')
 page.locator('.properties input[type=file]').set_input_files('sample.webp')
 page.locator('.qrObject').wait_for()
 drag(page.locator('.qrObject'),30,35)
 click('إدراج QR')
 page.locator('.properties select[aria-label="اختيار الرمز"]').select_option(index=1)
 page.set_viewport_size({'width':360,'height':800})
 page.wait_for_timeout(400)
 qrEl=page.locator('.qrObject').last
 bb=qrEl.bounding_box()
 a=bb['x']+bb['width']/2;b=bb['y']+bb['height']/2
 cdp=page.context.new_cdp_session(page)
 for kind,dy in [('touchStart',0),('touchMove',22),('touchMove',90),('touchEnd',0)]:
  cdp.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':[] if kind=='touchEnd' else [{'x':a,'y':b+dy}]})
 page.wait_for_timeout(300)
 print('Word touch drag',qrEl.bounding_box()['y']-bb['y'])
 assert qrEl.bounding_box()['y']-bb['y']>70
 shot('word3')
 click('حفظ التعديلات')
 page.locator('main>section table').wait_for(timeout=18000)
 page.locator('.wordLink').first.click()
 page.get_by_role('button',name='تخطيط الصفحة',exact=True).click(timeout=30000)
 page.locator('.word .wordLine').first.wait_for()
 print('saved',repr(page.locator('.word .wordLine').first.text_content()))
 assert page.locator('.word .wordLine').first.text_content()=='تعديل ملف وورد'
 print('anchors',page.locator('.qrObject').count())
 assert page.locator('.qrObject').count()==2
 print('PASS')
 page.context.browser.close()
