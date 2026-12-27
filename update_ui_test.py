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
 import fitz
 from docx import Document
 errors=[]
 page.on("pageerror",lambda e:errors.append(str(e)[:70]))
 assert page.evaluate("""async()=> (await fetch('/api',{method:'POST',headers:{'x-app':'1'},body:JSON.stringify({action:'cloudList'})})).status""")==403
 pdf=fitz.open();pg=pdf.new_page(width=600,height=660)
 pg.insert_text((60,96),'Original',fontsize=14)
 pg.insert_text((60,160),'Sample',fontsize=32,color=(.8,.05,.09),fontname='tibo')
 pdf.save('Proof.pdf')
 doc=Document();doc.add_paragraph('تجربة المحرر');doc.save('Proof.docx')
 page.locator('main input[type=file]').first.set_input_files(['Proof.pdf','Proof.docx'])
 page.locator('.wordLink').wait_for()
 click('بطاقات')
 assert page.locator('.cards table').count()==1
 click('جدول')
 assert page.locator('.grid table').count()==1
 def edit(name):page.locator('tr').filter(has_text=name).get_by_text('تحرير',exact=True).click()
 def save():
  click('حفظ التعديلات')
  page.locator('main>section table').wait_for(timeout=30000)
 def read(name):
  f=next(n for n in post('list')['nodes'] if n['name']==name)
  return bytes(page.evaluate("async id=>Array.from(new Uint8Array(await (await fetch('/api?id='+id)).arrayBuffer()))",f['id']))
 edit('Proof.pdf')
 sheet=page.locator('.sheetPage')
 sheet.wait_for()
 def capture(file):
  page.mouse.move(1,1)
  page.locator('main > [role=status]').wait_for(state='hidden',timeout=4000)
  page.wait_for_timeout(300)
  sheet.screenshot(path=file+'.png')
  return sheet.get_attribute('src')
 before=capture('before8')
 page.locator('[data-word="0"]').click()
 bar=page.locator('.selectionBar')
 bar.get_by_label('النص المحدد',exact=True).fill('Updated')
 page.locator('[data-word="1"]').click()
 assert bar.get_by_label('حجم الخط').input_value()=='32'
 bar.get_by_label('حجم الخط').select_option('36')
 click('تحديث النص')
 page.wait_for_function("old=>document.querySelector('.sheetPage')?.src!==old",arg=before)
 after=capture('after8')
 assert before!=after
 print('paper changed')
 save()
 f=read('Proof.pdf');out=fitz.open(stream=f,filetype='pdf')
 spans=[s for b in out[0].get_text('dict')['blocks'] for l in b.get('lines',[]) for s in l['spans']]
 print([(s['text'],s['size'],s['color']) for s in spans])
 assert any(s['text']=='Updated' and abs(s['size']-36)<.1 and s['flags']&16 for s in spans)
 assert 'Original' not in out[0].get_text()
 edit('Proof.pdf');sheet.wait_for()
 reopened=capture('reopen8')
 from PIL import ImageChops
 assert reopened==after
 assert not ImageChops.difference(Image.open('after8.png').convert('RGB'),Image.open('reopen8.png').convert('RGB')).getbbox()
 print('saved pixels match')
 click('إغلاق المحرر')
 edit('Proof.docx')
 click('إدراج نص')
 page.get_by_label('النص المدرج').fill('نص جديد')
 def drag(label,dx,dy):
  button=page.get_by_label(label,exact=True)
  button.scroll_into_view_if_needed()
  bb=button.bounding_box()
  x=bb['x']+15;y=bb['y']+12
  page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+dx,y+dy,steps=5);page.mouse.up()
  page.wait_for_timeout(150)
  assert abs(button.bounding_box()['x']-bb['x']-dx)<3 and abs(button.bounding_box()['y']-bb['y']-dy)<3
 drag('تحريك النص',-48,-80)
 page.locator('.insertBlocks summary').click()
 click('إضافة الجدول')
 page.get_by_label('خلية الجدول 1-1').fill('خلية')
 drag('تحريك الجدول',38,65)
 def positions():return page.locator('.movableWord').evaluate_all('els=>els.map(el=>[el.style.left,el.style.top])')
 coords=positions()
 print(coords)
 save()
 doc=Document(io.BytesIO(read('Proof.docx')))
 assert doc.tables[0].cell(0,0).text=='خلية' and 'نص جديد' in [r.text for r in doc.paragraphs]
 edit('Proof.docx')
 page.locator('.movableWord').first.wait_for()
 print(positions())
 assert page.get_by_label('خلية الجدول 1-1').input_value()=='خلية'
 assert all(abs(float(s[:-1])-float(t[:-1]))<0.02 for a,b in zip(coords,positions()) for s,t in zip(a,b))
 assert not errors
 print('PASS')
 b.close()
