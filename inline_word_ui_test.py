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
 pdf=fitz.open()
 for i in range(2):
  pg=pdf.new_page(width=720,height=540)
  pg.draw_rect((0,0,720,48),color=None,fill=(.1,.3,.5))
  pg.insert_text((45,35),'Heading',fontsize=20,color=(1,1,1))
  pg.insert_text((45,90),'Sample',fontname='tibo',fontsize=16,color=(1,0,0))
  pg.insert_text((45,130),'Destination',fontsize=23)
  pg.insert_htmlbox(fitz.Rect(50,180,620,235),'<div dir="rtl" style="font-size:19pt">اختبار التحرير</div>')
 pdf.save('design7.pdf')
 page.locator('main input[type=file]').first.set_input_files('design7.pdf')
 click('تحرير')
 def word(i):return page.locator('[data-word="'+str(i)+'"]')
 word(2).click()
 bar=page.locator('.selectionBar')
 def field(name):return bar.get_by_label(name,exact=True)
 field('النص المحدد').fill('New')
 word(1).click(timeout=3500)
 assert field('النص المحدد').input_value()=='New'
 assert field('حجم الخط').input_value()=='16'
 assert field('لون النص المحدد').input_value()=='#ff0000'
 assert field('نوع الخط').input_value()=='Times New Roman'
 assert field("عريض").get_attribute("aria-pressed")=="true"
 click('تحديث النص')
 print('automatic sample passed')
 word(0).click()
 field('نوع الخط').select_option('Zain')
 page.get_by_text('تم تحميل الخط من Google Fonts',exact=True).wait_for(timeout=25000)
 field('حجم الخط').select_option('18')
 assert field('حجم الخط').input_value()=='18'
 field('حجم الخط').select_option('custom')
 field('حجم مخصص').fill('17')
 assert field('حجم الخط').input_value()=='17'
 click('حفظ التعديلات')
 page.locator('main>section table').wait_for(timeout=25000)
 file=next(n for n in post('list')['nodes'] if n['name']=='design7.pdf')
 def read(id):return bytes(page.evaluate("async id=>Array.from(new Uint8Array(await (await fetch('/api?id='+id)).arrayBuffer()))",id))
 doc=fitz.open(stream=read(file['id']),filetype='pdf')
 spans=[s for b in doc[0].get_text('dict')['blocks'] for l in b.get('lines',[]) for s in l['spans']]
 print([(s['font'],s['size']) for s in spans])
 assert any(s['text']=='New' and s['color']==16711680 and s['flags']&16 for s in spans)
 assert any('Zain' in s['font'] for s in spans)
 print('font embedded')
 click('تحرير')
 word(0).wait_for()
 click('تحويل إلى Word')
 page.locator('.convertBox[open]').wait_for()
 assert page.locator('.sheetPage').count() and not page.locator('section.tools').count()
 page.get_by_role('button',name='تخطيط الصفحة',exact=True).click(timeout=30000)
 page.locator('.wordLine').first.wait_for(timeout=28000)
 assert page.locator('.framed>img').evaluate('el=>el.complete&&el.naturalWidth>0')
 print('word rendered',page.locator('.wordLine').count())
 assert 'اختبار' in page.locator('.word').inner_text()
 page.set_viewport_size({'width':360,'height':800})
 page.get_by_role('button',name='الصفحة 2',exact=True).tap()
 line=page.locator('.wordLine').nth(2)
 line.tap()
 line.fill('تجربة الكتابة')
 page.wait_for_timeout(500)
 assert line.text_content()=='تجربة الكتابة'
 page.screenshot(path='check7.png')
 click('عرض الفقرات')
 assert 'تجربة الكتابة' in page.locator('.simpleWord textarea').evaluate_all('els=>els.map(e=>e.value)')
 click('عرض التصميم')
 assert line.text_content()=='تجربة الكتابة'
 click('حفظ التعديلات')
 page.locator('main>section table').wait_for(timeout=22000)
 file=next(n for n in post('list')['nodes'] if n['name']=='design7.docx')
 assert 'تجربة الكتابة' in [p.text for p in Document(io.BytesIO(read(file['id']))).paragraphs]
 print('PASS',errors)
 assert not errors
 b.close()
