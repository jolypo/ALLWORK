"""Refresh the locally served Google Fonts catalogue, with SIL OFL notices."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json,re,subprocess
from urllib.parse import quote_plus
from io import BytesIO
from fontTools.ttLib import TTFont

root=Path(__file__).resolve().parent/'public'/'fonts'
root.mkdir(exist_ok=True)
families=['Cairo','Tajawal','Amiri','Almarai','Changa','El Messiri','IBM Plex Sans Arabic','Readex Pro','Vazirmatn','Noto Naskh Arabic','Noto Kufi Arabic','Noto Sans Arabic','Scheherazade New','Markazi Text','Mada','Alexandria','Kufam','Reem Kufi','Lemonada','Harmattan','Lateef','Aref Ruqaa','Mirza','Lalezar','Rakkas','Roboto','Open Sans','Lato','Montserrat','Merriweather','Poppins','Inter','Source Serif 4','Source Sans 3','Fira Sans','Carlito','Arimo','Tinos','Cousine']
def get(url):
 return subprocess.check_output(['curl','--fail','--location','--silent','--max-time','20','--retry','1',url])
def fetch(name):
 key=name.lower().replace(' ','')
 try:
  license=get(f'https://raw.githubusercontent.com/google/fonts/main/ofl/{key}/OFL.txt')
  assert b'OPEN FONT LICENSE' in license.upper()
  weights='400' if name in ['Lalezar','Rakkas'] else '400;700'
  css=get('https://fonts.googleapis.com/css2?family='+quote_plus(name)+':wght@'+weights+'&display=swap').decode()
  urls=re.findall(r'url\((https://fonts.gstatic.com/[^)]+\.ttf)\)',css)
  if len(urls)!=len(weights.split(';')):raise ValueError('unexpected font format')
  fonts=[get(url) for url in urls]
  for data in fonts:
   f=TTFont(BytesIO(data))
   if name in families[:25]:assert 0x0628 in f.getBestCmap()
  (root/(key+'.txt')).write_bytes(license)
  for i,data in enumerate(fonts):(root/(key+('-700' if i else '-400')+'.ttf')).write_bytes(data)
  return dict(name=name,key=key,bold=len(fonts)==2)
 except Exception as e:print('Skipped',name,type(e).__name__)
with ThreadPoolExecutor(5) as pool:
 entries=[item for item in pool.map(fetch,families) if item]
assert len(entries)>=12
(root/'catalog.json').write_text(json.dumps(entries,indent=2))
css=''
for item in entries:
 for weight in [400,700]:
  filename=item['key']+'-'+str(weight if item['bold'] else 400)+'.ttf'
  css+="@font-face{font-family:'%s';font-weight:%s;font-display:swap;src:url('/fonts/%s') format('truetype')}\n"%(item['name'],weight,filename)
(root/'catalog.css').write_text(css)
print('Ready',len(entries))
