import os
from playwright.sync_api import sync_playwright
import sys
password=sys.stdin.readline().strip()
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for width in [360,1440]:
  page=b.new_page(viewport={'width':width,'height':810})
  page.goto(os.environ.get('APP_URL','http://localhost:3000'))
  page.locator('[name=login]').fill(' Admin ' if width==360 else 'admin')
  page.locator('[name=password]').fill(password)
  page.locator('form button').click()
  page.locator('header').wait_for()
  for tab in ['ملفاتي','أدوات الملفات','الإدارة']:
   if width==360: page.locator('header .mobile').click()
   page.locator('aside').get_by_text('المظهر').click()
   page.locator('aside').get_by_text(tab,exact=True).click()
   page.wait_for_timeout(250)
   print(width,tab,page.evaluate('document.documentElement.scrollWidth'))
   assert page.evaluate('document.documentElement.scrollWidth')<=width
 b.close()
