import os
from playwright.sync_api import sync_playwright
from pathlib import Path
import secrets,os,io,sys
from PIL import Image
import tempfile
temp=tempfile.TemporaryDirectory()
os.chdir(temp.name)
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
 pdf=fitz.open();p1=pdf.new_page()
 p1.draw_rect((0,0,595,60),color=None,fill=(.05,.38,.34))
 p1.insert_text((50,40),'Blueprint',fontname='tibo',color=(1,1,1),fontsize=25)
 p1.insert_text((50,145),'Sample',fontname='tibo',color=(.75,.15,.14),fontsize=16)
 p1.insert_text((50,195),'Existing content',fontsize=20)
 p1.insert_htmlbox(fitz.Rect(50,245,510,300),'<div dir="rtl" style="font-size:20pt">تجربة الخط العربي</div>')
 pdf.save('words4.pdf')
 click('رمز QR جديد')
 page.locator('dialog input[type=file]').set_input_files('words4.pdf')
 qr();click('ملفاتي');page.locator('tbody button').filter(has_text='ملفات QR').first.click();click('تحرير')
 page.locator('.sheetPage').wait_for()
 page.locator('[data-word="2"]').click()
 page.locator('[aria-label="النص المحدد"]').fill('New')
 click('نسخ التنسيق من…')
 page.locator('[data-word="1"]').click()
 assert page.locator('.selectionBar [aria-label="النص المحدد"]').input_value()=='New'
 assert page.locator('.selectionBar [aria-label="حجم الخط"]').input_value()=='16'
 print('selected font',page.locator('.selectionBar select[aria-label="نوع الخط"]').input_value())
 click('تحديث النص')
 page.locator('[data-word="2"]').click()
 assert page.locator('.selectionBar [aria-label="النص المحدد"]').input_value()=='New'
 click('تحديث النص')
 cdp=page.context.new_cdp_session(page)
 def slide(el,delta,hold=0):
  bb=el.bounding_box()
  a=bb['x']+bb['width']/2;y=bb['y']+bb['height']/2
  for kind,dy in [('touchStart',0),('touchMove',delta*.5),('touchMove',delta),('touchEnd',0)]:
   if kind=='touchEnd':page.wait_for_timeout(hold)
   cdp.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':[] if kind=='touchEnd' else [{'x':a,'y':y+dy}]})
  page.wait_for_timeout(200)
 def move_test():
  page.set_viewport_size({'width':360,'height':800})
  page.locator('.properties select[aria-label="اختيار الرمز"]').select_option(index=1)
  page.evaluate('scrollTo(0,0)')
  page.wait_for_timeout(400)
  q=page.locator('.qrObject').last
  fy=page.get_by_label('رأسي',exact=True)
  y=lambda:float(fy.input_value())
  before=y()
  slide(q,105)
  print('drag down',before,y())
  assert y()>before+120
  lower=y()
  slide(q,-85)
  assert y()<lower-100
  qbox=q.bounding_box();r=page.locator('.stage').bounding_box()
  slide(q,r['y']+r['height']-8-qbox['y']-qbox['height']/2,800)
  print('drag to edge',y())
  assert y()>695
  slide(page.locator('.dragPad'),-90)
  print('pad',y())
  assert y()<650
  fy.fill('400')
  assert y()==400
  page.set_viewport_size({'width':1440,'height':920})
  page.evaluate('scrollTo(0,0)')
  print('manual and numeric passed')
 move_test()
 click('حفظ التعديلات')
 page.locator('main>section table').wait_for(timeout=16000)
 click('تحرير')
 page.locator('.sheetPage').wait_for()
 click('تحويل إلى Word')
 page.get_by_role('button',name='تخطيط الصفحة',exact=True).click(timeout=30000)
 page.locator('.framed .wordLine').first.wait_for(timeout=23000)
 shot('layout4')
 assert page.locator('.framed img').evaluate('el=>el.naturalWidth')>100
 page.locator('.framed .wordLine').nth(0).click()
 click('نسخ التنسيق')
 page.locator('.framed .wordLine').nth(1).click()
 click('لصق التنسيق')
 assert page.locator('.properties [aria-label="حجم الخط"]').input_value()=='25'
 click('إدراج QR')
 move_test()
 click('حفظ التعديلات')
 page.locator('main>section table').wait_for(timeout=16000)
 page.locator('.wordLink').first.click()
 page.get_by_role('button',name='تخطيط الصفحة',exact=True).click(timeout=30000)
 page.locator('.framed .wordLine').first.wait_for()
 print('PASS')
 b.close()
