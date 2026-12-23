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
 import fitz,unicodedata
 def forbidden(action,id):
  return page.evaluate("""async data=>(await fetch('/api',{method:'POST',headers:{'x-app':'1'},body:JSON.stringify(data)})).status""",dict(action=action,id=id,name='another'))==403
 for folder in ['العقود','مرفقات']:
  click('مجلد جديد')
  page.get_by_placeholder('اسم المجلد').fill(folder)
  click('إنشاء وفتح')
  page.locator('.crumbs [aria-current=page]').filter(has_text=folder).wait_for()
 assert page.locator('.crumbs span').count()==2
 click('رجوع')
 print('Folders OK')
 pdf=fitz.open()
 for i in range(6):
  pg=pdf.new_page()
  pg.insert_text((50,90),'Page '+str(i+1),fontsize=28)
  pg.insert_text((50,150),'Document editing sample',fontsize=19)
  if i==2:pg.set_rotation(90)
 pdf.save('pages.pdf')
 click('رمز QR جديد')
 page.locator('dialog input[type=file]').set_input_files('pages.pdf')
 qr()
 nodes=post('list')['nodes']
 root=next(n for n in nodes if n['system_folder'])
 file=next(n for n in nodes if n['kind']=='file')
 assert file['parent']==root['id']
 for action in ['delete','move','rename']:assert forbidden(action,root['id'])
 assert forbidden('delete',file['id'])
 click('ملفاتي');page.locator('tbody button').filter(has_text=root['name']).first.click()
 assert page.locator('tbody').get_by_text('pages.pdf',exact=True).count()==1
 print('QR vault OK')
 click('تحرير')
 page.locator('.sheetPage').wait_for()
 page.locator('.miniPage img').first.wait_for()
 print('rail pages',page.locator('.miniPage').count())
 click('الصفحة 3')
 page.locator('.sheetPage').wait_for()
 page.locator('[data-word="0"]').first.click()
 page.locator('[aria-label="النص المحدد"]').fill('Updated')
 page.locator('.selectionBar select[aria-label="نوع الخط"]').select_option('Cairo')
 click('تحديث النص')
 shot('desktop5')
 print('font loaded',page.evaluate('''async()=>{await document.fonts.ready;return (await document.fonts.load("18px Cairo")).length}'''))
 page.set_viewport_size({'width':360,'height':820})
 page.get_by_role('button',name='الصفحة 6',exact=True).tap()
 page.locator('.sheetPage').wait_for()
 shot('mobile5')
 assert page.evaluate('document.documentElement.scrollWidth')==360
 assert page.locator('.miniPage[aria-current]').inner_text().strip()=='6'
 page.locator('.nextPaper').nth(3).tap()
 page.locator('.sheetPage').wait_for()
 assert page.locator('.miniPage[aria-current]').inner_text().strip()=='4'
 click('إضافة نص')
 page.locator('.properties textarea').fill('four')
 click('الصفحة 5')
 page.locator('.properties textarea').fill('five')
 click('الصفحة 4')
 assert page.locator('.properties textarea').input_value()=='four'
 click('حفظ التعديلات')
 page.locator('main>section table').wait_for(timeout=30000)
 result=bytes(page.evaluate("async id=>Array.from(new Uint8Array(await (await fetch('/api?id='+id)).arrayBuffer()))",file['id']))
 out=fitz.open(stream=result,filetype='pdf')
 assert 'Updated' in out[2].get_text() and 'four' in out[3].get_text() and 'five' in unicodedata.normalize('NFKC',out[4].get_text())
 print('PASS')
 b.close()
