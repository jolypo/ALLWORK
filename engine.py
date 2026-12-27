import unicodedata, base64, html, sys, pathlib, io, zipfile, json, subprocess, os, re
from pathlib import Path
# Only exit categories cross the worker boundary. No exception text or filenames.
def engine_failure(kind, error, tb):
 if isinstance(error,MemoryError): os._exit(44)
 if isinstance(error,ModuleNotFoundError): os._exit(45)
 if isinstance(error,subprocess.TimeoutExpired): os._exit(46)
 if isinstance(error,OSError) and error.errno==28: os._exit(47)
 if isinstance(error,zipfile.BadZipFile): os._exit(48)
 cmd=getattr(error,'cmd',None)
 tool=cmd[0] if isinstance(cmd,list) and cmd else getattr(error,'filename',None)
 if tool=='soffice': os._exit(49)
 if tool=='tesseract': os._exit(50)
 if isinstance(error,AssertionError): os._exit(51)
 sys.__excepthook__(kind,error,tb)
sys.excepthook=engine_failure
import fitz
from PIL import Image,ImageOps
sys.path.insert(0,str(Path(__file__).parent/'.python-deps'))
from pillow_heif import register_heif_opener
register_heif_opener()
def flatten(image):
 rgba=image.convert('RGBA')
 bg=Image.new('RGB',rgba.size,'white')
 bg.paste(rgba,mask=rgba.getchannel('A'))
 return bg
from docx import Document
from docx.shared import Pt
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
Image.MAX_IMAGE_PIXELS=24000000
def export_word(source):
 # LibreOffice Writer on Debian emits a default initial view in the PDF catalog.
 # Remove only the generated page destination. Never allow actions on user uploads.
 target=Path(source).with_suffix('.pdf')
 subprocess.run(['soffice','-env:UserInstallation='+Path('profile').absolute().as_uri(),'--headless','--nologo','--norestore','--convert-to','pdf:writer_pdf_Export',str(source)],check=True)
 if not target.is_file() or not target.stat().st_size:sys.exit(49)
 try:
  with fitz.open(target) as doc:
   if doc.needs_pass or not len(doc):sys.exit(52)
   catalog=doc.pdf_catalog()
   kind,value=doc.xref_get_key(catalog,'OpenAction')
   if kind=='array' and re.fullmatch(r'\[\s*\d+\s+0\s+R\s*/(?:XYZ|Fit|FitH|FitV|FitR|FitB|FitBH|FitBV)(?:\s+(?:null|[-+0-9.]+))*\s*\]',value):
    doc.xref_set_key(catalog,'OpenAction','null')
    # PyMuPDF can serialize a null key. Remove it from the catalog as well.
    obj=doc.xref_object(catalog)
    if '/OpenAction' in obj:doc.update_object(catalog,re.sub(r'/OpenAction\s+null\b','',obj,count=1))
    doc.save('clean.pdf',garbage=1,deflate=True)
    target=Path('clean.pdf')
   elif kind!='null':sys.exit(51)
 except (RuntimeError,ValueError,fitz.FileDataError):sys.exit(52)
 if target!=Path('out.pdf'):os.replace(target,'out.pdf')

def check(data,ext):
 # Handle large uploads via the private temporary file instead of a bytes copy.
 file=data if isinstance(data,Path) else io.BytesIO(data)
 if ext=='pdf':
  with (file.open('rb') if isinstance(file,Path) else io.BytesIO(data)) as src:assert src.read(4)==b'%PDF'
  with (fitz.open(file) if isinstance(file,Path) else fitz.open(stream=data,filetype='pdf')) as d:
   if d.needs_pass:sys.exit(43)
   assert 0<len(d) and d.xref_length()<200000
   for i in range(1,d.xref_length()):
    assert not re.search(r'/(JavaScript|JS|Launch|RichMedia|EmbeddedFile|OpenAction|AA)\b',d.xref_object(i))
 elif ext=='docx':
  from lxml import etree
  with zipfile.ZipFile(file) as z:
   assert sum(x.file_size for x in z.infolist())<160000000 and len(z.namelist())<3000
   assert len(z.namelist())==len(set(z.namelist()))
   for k in z.namelist():
    assert not re.search(r'vba|embeddings|activex|\.bin$|\.\./|^/|\\',k,re.I)
    if k.endswith(('.rels','.xml')):
     body=z.read(k)
     assert not re.search(rb'DOCTYPE|macroEnabled|DDEAUTO|INCLUDETEXT|INCLUDEPICTURE|altChunk|attachedTemplate|oleObject',body,re.I)
     if k.endswith('.rels'):
      for rel in etree.fromstring(body,etree.XMLParser(resolve_entities=False,no_network=True)):
       if rel.get('TargetMode','').lower()=='external':
        assert rel.get('Type','').endswith('/hyperlink') and re.match(r'^(?:https?://|mailto:)',rel.get('Target',''),re.I)
  Document(file)
 elif ext=='txt':
  if isinstance(file,Path):
   with file.open(encoding='utf-8') as text:
    for part in iter(lambda:text.read(1024*1024),''):assert '\0' not in part
  else:assert '\0' not in data.decode()
 else:
  im=Image.open(file)
  assert im.format=={'png':'PNG','jpg':'JPEG','jpeg':'JPEG','webp':'WEBP','gif':'GIF','avif':'AVIF','heif':'HEIF','heic':'HEIF','bmp':'BMP','tif':'TIFF','tiff':'TIFF'}[ext]
  assert im.width*im.height<=24000000
  im.load()

def pdf_objects(page):
 # Accept only independent, axis-aligned image commands emitted by PyMuPDF.
 if page.rotation or page.cropbox_position!=fitz.Point(0,0):return []
 images={im[7]:im for im in page.get_images() if im[2]*im[3]<=24000000}
 found=[]
 for idx,ref in enumerate(page.get_contents()):
  if not images or len(found)>=12:break
  stream=page.parent.xref_stream(ref)
  match=re.fullmatch(rb'\s*q\s+([.0-9]+) 0 0 ([.0-9]+) ([.0-9]+) ([.0-9]+) cm\s+/(fzImg[0-9]+) Do\s+Q\s*',stream)
  if not match:continue
  im=images.get(match[5].decode())
  if not im:continue
  try:
   width,height,x,bottom=map(float,match.groups()[:4])
   y=page.rect.height-bottom-height
   if min(width,height)<5 or width*height>page.rect.get_area()*.7:continue
   pic=Image.open(io.BytesIO(page.parent.extract_image(im[0])['image']))
   if im[1]:
    mask=Image.open(io.BytesIO(page.parent.extract_image(im[1])['image']))
    pic=pic.convert('RGBA');pic.putalpha(mask.convert('L'))
   pic.thumbnail((360,360));buf=io.BytesIO();pic.save(buf,'PNG')
   found.append(dict(index=idx,x=x,y=y,size=width,height=height,src='data:image/png;base64,'+base64.b64encode(buf.getvalue()).decode()))
  except (TypeError,ValueError,KeyError,OSError,RuntimeError):continue
 return found

def move_pdf_objects(page,changes,hide=False):
 if not changes:return
 doc=page.parent
 refs=page.get_contents()
 for item in changes:
  idx=item['index']
  old=doc.xref_stream(refs[idx])
  ref=doc.get_new_xref()
  doc.update_object(ref,'<<>>')
  if hide:stream=b' '
  else:
   x,y=float(item['x']),float(item['y'])
   assert 0<=x<=page.rect.width and 0<=y<=page.rect.height
   stream=re.sub(rb'( 0 0 [0-9.]+) [0-9.]+ [0-9.]+ cm',lambda m:m[1]+f" {x:.4f} {page.rect.height-y-item['height']:.4f} cm".encode(),old)
  doc.update_stream(ref,stream)
  refs[idx]=ref
 doc.xref_set_key(page.xref,'Contents','['+' '.join(f'{r} 0 R' for r in refs)+']')

def reading_lines(page):
 # A replacement may be a separate drawing command anywhere in the content stream.
 # Cluster on the vertical center before ordering words in each writing direction.
 groups=[]
 for word in sorted(page.get_text("words"),key=lambda v:v[1]+v[3]):
  center=(word[1]+word[3])/2
  if not groups or abs(groups[-1][0]-center)>max(2,(word[3]-word[1])*.46):
   groups.append((center,[]))
  groups[-1][1].append(word)
 for _,row in groups:
  letters=unicodedata.normalize("NFKC","".join(w[4] for w in row))
  rtl=sum(unicodedata.bidirectional(c) in ("AL","R") for c in letters)>sum(unicodedata.bidirectional(c)=="L" for c in letters)
  ordered=sorted(row,key=lambda w:w[0]+w[2],reverse=rtl)
  line=""
  for word in ordered:
   text=unicodedata.normalize("NFKC",word[4])
   if line and word[2]-word[0]>0.5:line+=" "
   line+=text
  yield line

font_dir=Path(__file__).resolve().parent/'public'/'fonts'
catalog={v['name']:v for v in json.loads((font_dir/'catalog.json').read_text())}
online=json.loads((font_dir/'online.json').read_text())
online_keys={re.sub('[^a-z0-9]','',name.lower()):name for name in online}
manifest={}
font_keys=sorted(((v['key'],v['name']) for v in catalog.values()),key=lambda pair:-len(pair[0]))
def family(name):
 v=re.sub('[^a-z0-9]','',name.split('+')[-1].lower())
 clean=re.sub(r'(?:(?:semibold|extrabold|bold|medium|italic|regular|light|black|oblique|mt|ps|romanps))+$','',v)
 for key,f in font_keys:
  if clean==key or v==key:return f
 if v in online_keys or clean in online_keys:return online_keys.get(v) or online_keys[clean]
 for key,f in font_keys:
  if v.startswith(key) and len(key)>4:return f
 for patterns,f in [
   (('kufi','kufic','kofic'),'Noto Kufi Arabic'),(('naskh','traditionalarabic','arabictypesetting'),'Noto Naskh Arabic'),
   (('geflow','gess','din','frutiger','dubai','helveticaarabic'),'Tajawal'),(('arab','simplifiedarabic'),'Noto Sans Arabic'),
   (('mono','courier','consolas'),'Courier New'),(('times','roman','georgia','serif','cambria','charis'),'Times New Roman'),
   (('calibri','carlito'),'Calibri'),(('aptos','segoe'),'Open Sans')]:
  if any(k in v for k in patterns):return f
 return 'Arial'

def angle(line):
 import math
 x,y=line.get('dir',(1,0))
 return (round(math.degrees(math.atan2(y,x))/90)*90)%360
def suggested_rotation(page):
 votes=[0,0,0,0]
 for block in page.get_text('dict',flags=fitz.TEXTFLAGS_DICT & ~fitz.TEXT_PRESERVE_IMAGES)['blocks']:
  for line in block.get('lines',[]):
   votes[((angle(line)+page.rotation)%360)//90]+=sum(len(s['text'].strip()) for s in line['spans'])
 best=max(votes)
 return (-90*votes.index(best))%360 if best>=4 and best>=sum(votes)*.65 else 0
def page_info(page):
 correction=suggested_rotation(page)
 return dict(scanned=not bool(page.get_text().strip()),signed=bool(page.parent.get_sigflags()>0 or any(v.field_type==fitz.PDF_WIDGET_TYPE_SIGNATURE for v in page.widgets())),index=page.number,width=page.rect.width,height=page.rect.height,rotation=correction,correction=correction)

def span_style(span):
 return dict(opacity=round(span.get('alpha',255)/255,3),baseline=span.get('origin',[0,0])[1],direction='rtl' if re.search('[ء-ي]',span['text']) else 'ltr',**detected(span['font']),fontSize=round(span['size'],2),color='#%06x'%(span['color']&0xffffff),bold=bool(span['flags']&16 or re.search(r'bold|black|heavy',span['font'],re.I)),italic=bool(span['flags']&2 or re.search(r'italic|oblique',span['font'],re.I)))

def text_words(page):
 blocks=page.get_text('dict',flags=fitz.TEXTFLAGS_DICT & ~fitz.TEXT_PRESERVE_IMAGES)['blocks']
 turns={(b['number'],i):(angle(line)+page.rotation)%360 for b in blocks for i,line in enumerate(b.get('lines',[]))}
 spans={(b['number'],i):line['spans'] for b in blocks for i,line in enumerate(b.get('lines',[]))}
 embedded={re.sub('^[A-Z]{6}\\+','',v[3]) for v in page.get_fonts() if v[1] not in ('n/a','')}
 result=[]
 for word in page.get_text('words'):
  box=fitz.Rect(word[:4])
  options=spans.get(tuple(word[5:7]),[])
  style=span_style(max(options,key=lambda s:(box&fitz.Rect(s['bbox'])).get_area())) if options else {}
  result.append(dict(text=unicodedata.normalize('NFKC',word[4]),embedded=style.get('sourceFont') in embedded,rect=list(box*page.rotation_matrix),line=list(word[5:7]),turn=turns.get(tuple(word[5:7]),0),**style))
 return result

def detected(name):
 name=re.sub(r'^[A-Z]{6}\+','',name or '')
 match=family(name)
 return dict(font=match,sourceFont=name[:100])

def word_style(par,run):
 arabic=bool(re.search('[\u0600-\u06ff]',run.text))
 props=[run._r.rPr]
 for style in (run.style,par.style):
  for _ in range(12):
   if style is None:break
   props.append(style.element.find(qn('w:rPr')))
   style=style.base_style
 props.extend(par.part.document.styles.element.xpath('./w:docDefaults/w:rPrDefault/w:rPr'))
 def val(tags,attrs=('val',),default=None):
  for prop in props:
   if prop is None:continue
   for tag in tags:
    node=prop.find(qn('w:'+tag))
    if node is None:continue
    for attr in attrs:
     result=node.get(qn('w:'+attr))
     if result:return result
    if tag in ['b','bCs','i','iCs']:return '1'
  return default
 name=val(['rFonts'],['cs','ascii','hAnsi'] if arabic else ['ascii','hAnsi','cs'])
 size=val(['szCs','sz'] if arabic else ['sz'],default='22')
 color=val(['color'],default='000000')
 def flag(tag):return val([tag+'Cs',tag] if arabic else [tag],default='0') not in ('0','off','false')
 def number(k,default):
  try:return int(val([k],default=default))
  except:return int(default)
 return dict(underline=val(['u'],default='none') not in ('none','false','0'),strike=flag('strike'),spacing=number('spacing','0')/20,baselineShift=number('position','0')/2,scale=number('w','100'),**detected(name or 'Calibri'),fontSize=float(size)/2 if size.isdigit() else 11,color='#'+(color.lower() if re.fullmatch('[a-fA-F0-9]{6}',color) else '000000'),bold=flag('b'),italic=flag('i'))

def word_runs(par):
 return [dict(text=r.text,**word_style(par,r)) for r in par.runs if r.text]

def run_style(par):
 return next((word_style(par,r) for r in par.runs if r.text),{})

def format_parts(par,parts,text):
 from copy import deepcopy
 from docx.text.run import Run
 assert len(parts)<=10000 and ''.join(part['text'] for part in parts)==text
 # Split only text runs. Keep drawing anchors, bookmarks and page breaks in place.
 if par.text!=text or ''.join(r.text for r in par.runs)!=text:raise ValueError('unsupported run structure')
 segments=iter(parts)
 part=next(segments,None)
 left=part['text'] if part else ''
 for run in par.runs:
  original=run.text
  if not original:continue
  chunks=[]
  while original:
   assert left
   n=min(len(left),len(original))
   chunks.append((original[:n],part))
   original=original[n:];left=left[n:]
   if not left:
    part=next(segments,None)
    left=part['text'] if part else ''
  if len(chunks)==1:
   if chunks[0][1].get('edited'):apply_style(run,chunks[0][1])
   continue
  base=deepcopy(run._r.rPr)
  cursor=run._r
  # Retain non-text children in their original run.
  for element in run._r.xpath('./w:t|./w:tab|./w:cr|./w:br[not(@w:type) or @w:type="textWrapping"]'):
   run._r.remove(element)
  for value,fmt in chunks:
   elem=OxmlElement('w:r')
   if base is not None:elem.append(deepcopy(base))
   cursor.addnext(elem);cursor=elem
   target=Run(elem,par);target.text=value
   if fmt.get('edited'):apply_style(target,fmt)
def apply_style(run,style):
 from docx.shared import RGBColor
 font=style.get('font','Calibri')
 if font not in catalog and font not in ('Arial','Calibri','Times New Roman','Courier New','Noto Sans Arabic','Noto Naskh Arabic','Noto Kufi Arabic'):font=family(font)
 size=max(4,min(144,float(style.get('fontSize') or 11)))
 run.font.name=font;run.font.size=Pt(size)
 if 'underline' in style:run.underline=bool(style['underline'])
 if 'strike' in style:run.font.strike=bool(style['strike'])
 run.bold=bool(style.get('bold'));run.italic=bool(style.get('italic'))
 color=style.get('color','#13233a')
 if re.fullmatch('#[a-fA-F0-9]{6}',color):run.font.color.rgb=RGBColor.from_string(color[1:])
 props=run._r.get_or_add_rPr()
 for attr in ('asciiTheme','hAnsiTheme','cstheme','csTheme'):props.rFonts.attrib.pop(qn('w:'+attr),None)
 props.rFonts.set(qn('w:cs'),font)
 col=props.find(qn('w:color'))
 if col is not None:col.attrib.pop(qn('w:themeColor'),None)
 for key,tag,mult in [('spacing','spacing',20),('baselineShift','position',2),('scale','w',1)]:
  if key in style:
   node=props.find(qn('w:'+tag))
   if node is None:node=OxmlElement('w:'+tag);props.append(node)
   node.set(qn('w:val'),str(round(max(-100,min(600,float(style[key])))*mult)))
 for tag,val in [('szCs',round(size*2)),('bCs',int(run.bold)),('iCs',int(run.italic))]:
  elem=props.find(qn('w:'+tag))
  if elem is None:elem=OxmlElement('w:'+tag);props.append(elem)
  elem.set(qn('w:val'),str(val))

def pdf_type(style,rtl):
 font=style.get('font','Arial')
 bold=bool(style.get('bold'));italic=bool(style.get('italic'))
 kind='monospace' if font=='Courier New' else 'serif' if font=='Times New Roman' else 'sans-serif'
 extra=''
 entry=catalog.get(font)
 remote=manifest.get(font+'-'+str(int(bold)))
 if remote and font in online and (not rtl or online[font][2]):
  assert re.fullmatch('online[0-9]+[.]ttf',remote)
  entry=dict(key='remote',bold=True)
 elif rtl and remote:remote=None
 if rtl and (not entry or entry['key'] in ['lato','roboto','montserrat','inter','poppins','carlito','cousine','arimo','sourcesans3','sourceserif4','merriweather','opensans','firasans']):
  entry=catalog['Noto Naskh Arabic' if font=='Times New Roman' else 'Noto Sans Arabic']
 if entry:
  filename=remote or entry['key']+('-700' if bold and entry['bold'] else '-400')+'.ttf'
  extra="@font-face{font-family:DocFont;src:url('"+filename+"');font-weight:"+('bold' if bold else 'normal')+";font-style:"+('italic' if italic else 'normal')+";}"
  kind='DocFont'
 return extra,'font-family:'+kind+';font-weight:'+('bold' if bold else 'normal')+';font-style:'+('italic' if italic else 'normal')+';'

def extract_blocks(doc):
 from docx.text.paragraph import Paragraph
 blocks=[]
 for item in list(doc.iter_inner_content()):
  text=isinstance(item,Paragraph)
  el=item._element
  marker=el.xpath('./w:bookmarkStart/@w:name' if text else './w:tblPr/w:tblCaption/@w:val')
  pos=el.xpath('./w:pPr/w:framePr' if text else './w:tblPr/w:tblpPr')
  if not marker or not pos:continue
  match=re.fullmatch(r'WDocs_(\d+)_(\d+)_(\d+)_(\d+)_(\d+)',marker[0])
  if not match:continue
  par,page,width,height,index=map(int,match.groups())
  coords=[int(pos[0].get(qn('w:'+k),'0'))/20 for k in (('x','y') if text else ('tblpX','tblpY'))]
  cells=[[item.text]] if text else [[c.text for c in r.cells] for r in item.rows]
  if not cells or not cells[0]:continue
  blocks.append(dict(kind='text' if text else 'table',par=par,page=page,width=width,height=height,x=coords[0],y=coords[1],cells=cells,index=index))
  el.getparent().remove(el)
 return sorted(blocks,key=lambda x:x['index'])

def insert_blocks(doc,blocks):
 assert len(blocks)<=50
 anchors=doc.paragraphs
 def element(tag,**attrs):
  node=OxmlElement('w:'+tag)
  for k,v in attrs.items():node.set(qn('w:'+k),str(v))
  return node
 for i,v in reversed(list(enumerate(blocks))):
  cells=v['cells'];rows=len(cells);cols=len(cells[0])
  assert 1<=rows<=12 and 1<=cols<=8 and all(len(r)==cols for r in cells)
  x,y=[int(float(v[k])*20) for k in ('x','y')]
  w,h,par,page=[int(v[k]) for k in ('width','height','par','page')]
  assert 0<=par<len(anchors) and 0<=page<=150 and 0<w<=3000 and 0<h<=3000 and 0<=x<=60000 and 0<=y<=60000
  name=f'WDocs_{par}_{page}_{w}_{h}_{i}'
  if v['kind']=='text':
   p=doc.add_paragraph()
   paragraph(p,cells[0][0])
   props=p._p.get_or_add_pPr()
   props.insert(0,element('framePr',w=w*20,h=h*20,x=x,y=y,hAnchor='page',vAnchor='page',wrap='none',hRule='atLeast'))
   p.paragraph_format.space_after=p.paragraph_format.space_before=Pt(0)
   p._p.insert(1,element('bookmarkStart',name=name,id=900000+i))
   p._p.append(element('bookmarkEnd',id=900000+i))
   el=p._p
  else:
   t=doc.add_table(rows,cols)
   props=t._tbl.tblPr
   props.insert(0,element('tblpPr',horzAnchor='page',vertAnchor='page',tblpX=x,tblpY=y))
   props.append(element('tblCaption',val=name))
   props.insert(1,element('bidiVisual'))
   size=props.find(qn('w:tblW'))
   size.set(qn('w:type'),'dxa');size.set(qn('w:w'),str(w*20))
   borders=element('tblBorders')
   for edge in ('top','bottom','left','right','insideH','insideV'):
    borders.append(element(edge,val='single',sz=6,color='46657C'))
   props.insert(props.index(size)+1,borders)
   t.autofit=False
   for col in t.columns:col.width=Pt(w/cols)
   for r,row in enumerate(t.rows):
    row.height=Pt(h/rows)
    for c,cell in enumerate(row.cells):
     cell.width=Pt(w/cols)
     paragraph(cell.paragraphs[0],cells[r][c])
   el=t._tbl
  anchors[par]._p.addnext(el)

def para_layout(p):
 chain=[p.paragraph_format]
 style=p.style
 for _ in range(12):
  if style is None:break
  chain.append(style.paragraph_format)
  style=style.base_style
 def inherit(key):
  return next((getattr(f,key) for f in chain if getattr(f,key) is not None),None)
 def pts(key):
  v=inherit(key)
  return round(v.pt,2) if hasattr(v,"pt") else 0
 line=inherit("line_spacing")
 return dict(before=pts("space_before"),after=pts("space_after"),left=pts("left_indent"),right=pts("right_indent"),first=pts("first_line_indent"),linePt=pts("line_spacing"),line=line if isinstance(line,float) else 1.25,align={0:"left",1:"center",2:"right",3:"justify"}.get(inherit("alignment")),rtl=bool(p._p.xpath('./w:pPr/w:bidi[not(@w:val="0") and not(@w:val="false")]')),pageBreak=bool(inherit("page_break_before")))

WPS='http://schemas.microsoft.com/office/word/2010/wordprocessingShape'
def read_shape(par):
 items=par._p.xpath('./w:r/w:drawing/wp:inline[wp:docPr[@name="WDocsShape"]]')
 if not items:return None
 node=items[0]
 try:
  def find(tag):return node.find('.//'+tag)
  def color(tag,fallback):
   val=find(qn('a:'+tag)).find(qn('a:srgbClr')).get('val')
   return '#'+val if re.fullmatch('[0-9a-fA-F]{6}',val) else fallback
  ex=find(qn('wp:extent'))
  geom=find(qn('a:prstGeom')).get('prst')
  kind='text' if node.find(qn('wp:docPr')).get('descr')=='text' else geom
  run=find(qn('w:rPr'))
  text=''.join(x.text or '' if x.tag==qn('w:t') else '\n' for x in node.iter() if x.tag in (qn('w:t'),qn('w:br')))
  return dict(kind=kind,text=text,width=int(ex.get('cx'))/12700,height=int(ex.get('cy'))/12700,
   fill=color('solidFill','white'),stroke='#'+find(qn('a:ln')).find('.//'+qn('a:srgbClr')).get('val'),
   thickness=int(find(qn('a:ln')).get('w'))/12700,
   color='#'+run.find(qn('w:color')).get(qn('w:val')),fontSize=int(run.find(qn('w:sz')).get(qn('w:val')))/2,
   font=run.find(qn('w:rFonts')).get(qn('w:ascii')),bold=bool(run.xpath('./w:b[not(@w:val="0")]')),
   italic=bool(run.xpath('./w:i[not(@w:val="0")]')),align=find(qn('w:jc')).get(qn('w:val')),
   position={0:'left',1:'center',2:'right'}.get(par.alignment,'center'))
 except (AttributeError,ValueError,TypeError):return None

def write_shape(par,s,num):
 from lxml import etree
 from docx.text.paragraph import Paragraph
 def child(parent,tag,**attrs):
  return etree.SubElement(parent,('{'+WPS+'}'+tag[4:]) if tag.startswith('wps:') else qn(tag),{k:str(v) for k,v in attrs.items()})
 def measure(key,low,high):
  return str(round(max(low,min(high,float(s[key])))*12700))
 def col(key):
  assert re.fullmatch('#[0-9a-fA-F]{6}',s[key])
  return s[key][1:].upper()
 kind=s['kind']
 assert kind in ('text','rect','roundRect','ellipse','diamond','triangle','rightArrow')
 assert len(s['text'])<=2000 and s['align'] in ('center','left','right')
 w,h=measure('width',42,500),measure('height',24,600)
 par.clear()
 par.alignment=['left','center','right'].index(s['position'])
 drawing=child(par.add_run()._r,'w:drawing')
 inline=child(drawing,'wp:inline',distT=0,distB=0,distL=0,distR=0)
 child(inline,'wp:extent',cx=w,cy=h)
 child(inline,'wp:docPr',id=num,name='WDocsShape',descr=kind)
 data=child(child(inline,'a:graphic'),'a:graphicData',uri=WPS)
 shape=child(data,'wps:wsp')
 child(shape,'wps:cNvSpPr',txBox=int(kind=='text'))
 prop=child(shape,'wps:spPr')
 xf=child(prop,'a:xfrm')
 child(xf,'a:off',x=0,y=0);child(xf,'a:ext',cx=w,cy=h)
 child(child(prop,'a:prstGeom',prst='rect' if kind=='text' else kind),'a:avLst')
 child(child(prop,'a:solidFill'),'a:srgbClr',val=col('fill'))
 ln=child(prop,'a:ln',w=measure('thickness',0,12))
 child(child(ln,'a:solidFill'),'a:srgbClr',val=col('stroke'))
 if not s['thickness']:ln.set('w','0')
 tx=child(child(shape,'wps:txbx'),'w:txbxContent')
 inner=Paragraph(OxmlElement('w:p'),par._parent)
 tx.append(inner._p)
 inner.alignment=['left','center','right'].index(s['align'])
 inner.paragraph_format.space_after=inner.paragraph_format.space_before=Pt(0)
 if re.search('[\u0600-\u06ff]',s['text']):child(inner._p.get_or_add_pPr(),'w:bidi')
 apply_style(inner.add_run(s['text']),s)
 child(shape,'wps:bodyPr',anchor='ctr',lIns=50800,rIns=50800,tIns=25400,bIns=25400,wrap='square')

def full_word(doc,blocks):
 from copy import deepcopy
 from docx.enum.style import WD_STYLE_TYPE
 assert isinstance(blocks,list) and len(blocks)<=12000
 pars,tables=doc.paragraphs,doc.tables
 body=doc._element.body
 used=set()
 # Keep the original XML for unedited blocks, including fields, anchors and section settings.
 def original(kind,item,items):
  i=item.get('source')
  if i is None or (kind,i) in used:return None
  assert type(i)==int and 0<=i<len(items)
  used.add((kind,i))
  return items[i]
 def write(par,b):
  runs=b['runs']
  assert isinstance(runs,list) and len(runs)<=10000
  if not b.get('keepText'):
   drawings=[deepcopy(n.getparent()) for n in par._p.xpath('.//wp:inline')]
   protected=par._p.xpath('.//wp:anchor|.//w:br[@w:type="page" or @w:type="column"]')
   if protected:
    for el in par._p.xpath('.//w:t|.//w:tab|.//w:br[not(@w:type) or @w:type="textWrapping"]|.//wp:inline/..'):
     el.getparent().remove(el)
   else:par.clear()
   for part in runs:
    if 'image' in part:
     width=Pt(max(12,min(550,float(part['width']))))
     if part['image']=='original':
      idx=part['index']
      assert type(idx)==int and 0<=idx<len(drawings)
      par.add_run()._r.append(deepcopy(drawings[idx]))
     else:
      if part['image']=='qr':
       assert p.get('qr')
       path='qr.png'
      else:
       assert part['image']=='photo' and type(part['index'])==int
       path=photo_file(part['index'])
      par.add_run().add_picture(path,width=width)
    elif part.get('text'):
     run=par.add_run(part['text'])
     apply_style(run,part)
  pr=par._p.get_or_add_pPr()
  for old in pr.xpath('./w:bidi'):pr.remove(old)
  if b.get('rtl'):pr.append(OxmlElement('w:bidi'))
  align=b.get('align')
  if align in ('left','center','right','justify'):par.alignment=['left','center','right','justify'].index(align)
  if b.get('list') in ('ul','ol','off'):
   name={'ul':'List Bullet','ol':'List Number','off':'Normal'}[b['list']]
   if name not in doc.styles:doc.styles.add_style(name,WD_STYLE_TYPE.PARAGRAPH)
   par.style=name
  if b.get('pageBreak'):par.paragraph_format.page_break_before=True
 nodes=[]
 shape_id=max([0]+[int(i) for i in doc._element.xpath('.//wp:docPr/@id') if i.isdigit()])+1
 for b in blocks:
  if 'rows' in b:
   table=original('table',b,tables)
   rows=b['rows']
   if not (table is not None and b.get('keep')):
    assert rows and 0<len(rows[0])<=100 and len(rows)*len(rows[0])<=10000 and all(len(r)==len(rows[0]) for r in rows)
    if table is None or len(table.rows)!=len(rows) or len(table.columns)!=len(rows[0]):
     table=doc.add_table(rows=len(rows),cols=len(rows[0]))
     if 'Table Grid' in doc.styles:table.style='Table Grid'
    for tr,values in zip(table.rows,rows):
     for cell,item in zip(tr.cells,values):
      if item.get('keep') and cell.text==item.get('text'):continue
      assert not cell._tc.xpath('.//w:drawing|.//w:tbl')
      cell.text=''
      write(cell.paragraphs[0],item)
   nodes.append(table._tbl)
  else:
   par=original('p',b,pars)
   if par is None:par=doc.add_paragraph()
   if b.get('shape'):
    write_shape(par,b['shape'],shape_id);shape_id+=1
   elif not b.get('keep'):write(par,b)
   nodes.append(par._p)
 # Replace only paragraph/table slots. Preserve non-editable body elements.
 slots=[x for x in body if x.tag in (qn('w:p'),qn('w:tbl'))]
 for el in slots:body.remove(el)
 for el in nodes:body.insert_element_before(el,'w:sectPr')
 if not doc.paragraphs:doc.add_paragraph()

def rich_word(doc):
 floaters=extract_blocks(doc)
 from docx.text.paragraph import Paragraph
 paragraphs=doc.paragraphs
 section=doc.sections[0]
 content=[]
 i=j=0
 for part in doc.iter_inner_content():
  if isinstance(part,Paragraph):
   content.append(dict(index=i,shape=read_shape(part),split=bool(part._p.xpath('.//w:br[@w:type="page"]'))))
   i+=1
  else:
   content.append(dict(table=j))
   j+=1
 backgrounds=[]
 frames={}
 inline={}
 inlineMeta={}
 count=0
 pictures=[]
 for i,par in enumerate(paragraphs):
  for origidx,pos in enumerate(par._p.xpath('.//wp:inline')[:max(0,20-count)]):
   try:
    key=pos.xpath('.//*[local-name()="blip"]')[0].get(qn('r:embed'))
    image=Image.open(io.BytesIO(doc.part.related_parts[key].blob))
    image.thumbnail((600,600))
    buf=io.BytesIO();image.convert('RGB').save(buf,'JPEG',quality=78)
    anchor_run=pos.getparent().getparent()
    offset=0
    for r in par.runs:
     if r._r is anchor_run:break
     offset+=len(r.text.encode("utf-16-le"))//2
    extent=pos.find(qn("wp:extent"))
    inlineMeta.setdefault(i,[]).append(dict(offset=offset,width=float(extent.get("cx"))/12700 if extent is not None else 175,index=origidx))
    inline.setdefault(i,[]).append('data:image/jpeg;base64,'+base64.b64encode(buf.getvalue()).decode())
    count+=1
   except (ValueError,KeyError,IndexError,AttributeError,TypeError,OSError):continue
  frame=par._p.find('w:pPr/w:framePr',par._p.nsmap)
  if frame is not None and backgrounds:
   frames[i]=dict(page=len(backgrounds)-1,**{key:int(frame.get(qn('w:'+key),'0'))/20 for key in ['x','y','w','h']})
  for k,anchor in enumerate(par._p.xpath('.//wp:anchor')):
   bg=anchor.find(qn('wp:docPr'))
   is_bg=bg is not None and bg.get('name')=='DocsPageBackground'
   if not is_bg and len(pictures)>=24:continue
   try:
    key=anchor.xpath('.//*[local-name()="blip"]')[0].get(qn('r:embed'))
    image=Image.open(io.BytesIO(doc.part.related_parts[key].blob))
    if is_bg:
     limit=max(200,min(1250,int(2600/max(1,len(doc.inline_shapes)+len(doc._element.xpath('.//wp:anchor')))**.5)))
     image.thumbnail((limit,limit))
     buf=io.BytesIO();image.convert('RGB').save(buf,'JPEG',quality=86)
     backgrounds.append(dict(par=i,src='data:image/jpeg;base64,'+base64.b64encode(buf.getvalue()).decode()))
     continue
    image.thumbnail((360,360))
    buf=io.BytesIO();image.convert('RGBA').save(buf,'PNG')
    def coord(axis):return int(anchor.find(qn('wp:position'+axis)).find(qn('wp:posOffset')).text)/12700
    ex=anchor.find(qn('wp:extent'))
    pictures.append(dict(par=i,index=k,x=coord('H'),y=coord('V'),size=int(ex.get('cx'))/12700,height=int(ex.get('cy'))/12700,src='data:image/png;base64,'+base64.b64encode(buf.getvalue()).decode()))
   except (ValueError,KeyError,IndexError,AttributeError,TypeError,OSError):continue
 runs=[word_runs(par) for par in paragraphs]
 def section_text(part):
  return '\n'.join(p.text for p in part.paragraphs if p.text.strip())[:2000]
 paper=dict(margins=[getattr(section,k).pt if getattr(section,k) else 0 for k in ('top_margin','right_margin','bottom_margin','left_margin')],header=section_text(section.header),footer=section_text(section.footer),paragraphs=[para_layout(p) for p in paragraphs])
 return dict(inlineMeta=inlineMeta,listKinds=[{"List Bullet":"ul","List Number":"ol"}.get(par.style.name if par.style else "") for par in paragraphs],paperLayout=paper,alignments={str(i):{0:'left',1:'center',2:'right',3:'justify'}.get(p.alignment,'') for i,p in enumerate(paragraphs)},floaters=floaters,inline=inline,runs=runs,styles=[{k:v for k,v in row[0].items() if k!="text"} if row else {} for row in runs],backgrounds=backgrounds,frames=frames,lines=[p.text for p in paragraphs],content=content,existing=pictures,tables=[[[c.text for c in row.cells] for row in table.rows] for table in doc.tables],width=section.page_width.pt if section.page_width else 595,height=section.page_height.pt if section.page_height else 842)

def apply_edits(page,changes):
 if not changes:return
 assert len(changes)<=500
 words=page.get_text('words')
 turns={(b['number'],i):(-angle(line))%360 for b in page.get_text('dict',flags=fitz.TEXTFLAGS_DICT & ~fitz.TEXT_PRESERVE_IMAGES)['blocks'] for i,line in enumerate(b.get('lines',[]))}
 replacements=[]
 for edit in changes:
  if 'area' in edit:
   r=fitz.Rect(edit['area'])*page.derotation_matrix
   if not r.is_empty:page.add_redact_annot(r,fill=(1,1,1))
   continue
  start,end=int(edit['start']),int(edit['end'])
  assert 0<=start<=end<len(words)
  box=fitz.Rect()
  for word in words[start:end+1]:
   r=fitz.Rect(word[:4]);box|=r
   dx,dy=r.width*.04,r.height*.22
   page.add_redact_annot(fitz.Rect(r.x0+dx,r.y0+dy,r.x1-dx,r.y1-dy),fill=False)
  if edit.get('text'):
   assert words[start][5:7]==words[end][5:7]
   color=edit.get('color','#13233a')
   assert re.fullmatch('#[0-9a-fA-F]{6}',color)
   size=min(144,max(4,float(edit.get('fontSize',box.height*.74))))
   replacements.append((box,html.escape(edit['text']),color,size,edit,turns.get(tuple(words[start][5:7]),0)))
 page.apply_redactions(images=2 if any('area' in c for c in changes) else 0,graphics=0)
 for box,t,color,size,style,turn in replacements:
  rtl=bool(re.search('[\u0600-\u06ff]',t))
  direction='rtl' if rtl else 'ltr'
  extra,typ=pdf_type(style,rtl)
  # Grow into available space instead of forcing the replacement into the original glyph bounds.
  bounds=page.rect*page.derotation_matrix
  delta=fitz.Point(float(style.get('dx',0)),float(style.get('dy',0)))
  if delta.x or delta.y:
   m=page.derotation_matrix
   shift=delta*m-fitz.Point(0,0)*m
   sx=max(bounds.x0-box.x0,min(bounds.x1-box.x1,shift.x))
   sy=max(bounds.y0-box.y0,min(bounds.y1-box.y1,shift.y))
   box=box+(sx,sy,sx,sy)
  if turn==0:
   # Stop at the next text box rather than drawing across adjacent words.
   adjacent=[fitz.Rect(r[:4]) for i,r in enumerate(words) if not int(style['start'])<=i<=int(style['end']) and r[1]<box.y1-1 and r[3]>box.y0+1]
   if rtl:box.x0=max([bounds.x0]+[r.x1 for r in adjacent if r.x1<=box.x0])
   else:box.x1=min([bounds.x1]+[r.x0 for r in adjacent if r.x0>=box.x1])
   box.y1=min(bounds.y1,box.y0+max(box.height,size*1.8))
  elif turn==180:
   if rtl:box.x1=bounds.x1
   else:box.x0=bounds.x0
   box.y0=max(bounds.y0,box.y1-max(box.height,size*1.8))
  elif turn==90:
   if rtl:box.y1=bounds.y1
   else:box.y0=bounds.y0
   box.x1=min(bounds.x1,box.x0+max(box.width,size*1.8))
  else:
   if rtl:box.y0=bounds.y0
   else:box.y1=bounds.y1
   box.x0=max(bounds.x0,box.x1-max(box.width,size*1.8))
  align="right" if rtl else "left"
  fit=page.insert_htmlbox(box,f'<div dir="{direction}" style="{typ}text-align:{align};margin:0;color:{color};font-size:{size}pt;line-height:1.05">{t}</div>',rotate=turn,opacity=max(0,min(1,float(style.get('opacity',1)))),scale_low=.80,css=extra+'*{padding:0;margin:0}',archive=fitz.Archive('.' if 'url(\'online' in extra else str(font_dir)) if extra else None)[0]
  if fit<0:sys.exit(42)

if sys.argv[1]=='inspect': 
 data=sys.stdin.buffer.read()
 if sys.argv[2]=='pdf':
  d=fitz.open(stream=data,filetype='pdf')
  if len(sys.argv)>3 and sys.argv[3]=='proof':
   page=d[int(sys.argv[4])]
   scale=min(1350/page.rect.width,2250/page.rect.height)
   png=page.get_pixmap(matrix=fitz.Matrix(scale,scale)).tobytes()
   result=dict(count=len(d),src='data:image/png;base64,'+base64.b64encode(png).decode())
   if int(sys.argv[4])==0:
    result['sizes']=[]
    for n in range(min(150,len(d))):
     rect=d[n].rect
     result['sizes'].append([rect.width,rect.height])
   print(json.dumps(result))
  elif len(sys.argv)>3 and sys.argv[3]=='thumbs':
   previews={}
   for n in json.loads(sys.argv[4])[:8]:
    page=d[int(n)]
    scale=430/max(page.rect.width,page.rect.height)
    buf=page.get_pixmap(matrix=fitz.Matrix(scale,scale)).tobytes('jpeg',jpg_quality=77)
    previews[n]='data:image/jpeg;base64,'+base64.b64encode(buf).decode()
   print(json.dumps(previews))
  elif len(sys.argv)>3 and sys.argv[3]!='rich':
   page=d[int(sys.argv[3])]
   objects=pdf_objects(page) if sys.argv[-1]=='rich' else []
   move_pdf_objects(page,objects,True)
   source_words=text_words(page) if sys.argv[-1]=='rich' else []
   if Path('preview.json').exists():
    manifest=json.loads(Path('fonts.json').read_text())
    apply_edits(page,json.loads(Path('preview.json').read_text()))
   scale=min(1200/page.rect.width,2400/page.rect.height)
   png=page.get_pixmap(matrix=fitz.Matrix(scale,scale)).tobytes()
   if sys.argv[-1]=='rich':print(json.dumps(dict(src='data:image/png;base64,'+base64.b64encode(png).decode(),words=source_words,objects=objects)))
   else:sys.stdout.buffer.write(png)
  else:
   info=[page_info(page) for page in d]
   if info:info[0]['hasImages']=any(pg.get_images() for pg in d)
   print(json.dumps(info))
 elif sys.argv[-1]=='rich':print(json.dumps(rich_word(Document(io.BytesIO(data)))))
 else:print(json.dumps([p.text for p in Document(io.BytesIO(data)).paragraphs]))
 sys.exit()
if sys.argv[1]=='checkfile':
 check(Path('source'),sys.argv[2])
 if sys.argv[2]=='pdf':
  with fitz.open('source',filetype='pdf') as pdf:print(len(pdf))
 sys.exit()
if sys.argv[1]=='check':
 check(sys.stdin.buffer.read(),sys.argv[2]);sys.exit()
p=json.load(open('params'))
op=p['op'];opt=p['options']
files=[str(i)+'.'+x['name'].split('.')[-1].lower() for i,x in enumerate(p['inputs'])]
f=files[0]
x,y,size=[float(opt.get(k,v)) for k,v in [('x',30),('y',30),('size',100)]]
def photo_file(i):
 assert 0<=i<8
 im=ImageOps.exif_transpose(Image.open('photo'+str(i)))
 im.thumbnail((2400,2400))
 path='placed'+str(i)+'.png'
 im.convert('RGBA' if 'A' in im.getbands() else 'RGB').save(path)
 return path
def anchor(par,file='qr.png',x=x,y=y,size=size,height=size):
 shape=par.add_run().add_picture(file,width=Pt(size),height=Pt(height))
 a=shape._inline
 a.tag=qn('wp:anchor')
 for k,v in dict(distT=0,distB=0,distL=0,distR=0,simplePos=0,relativeHeight=100,behindDoc=0,locked=0,layoutInCell=1,allowOverlap=1).items():a.set(k,str(v))
 def elem(tag,**attrs):
  e=OxmlElement('wp:'+tag);e.attrib.update(attrs);return e
 a.insert(0,elem('simplePos',x='0',y='0'))
 for i,(k,v) in enumerate([('H',x),('V',y)]):
  pos=elem('position'+k,relativeFrom='page');off=elem('posOffset');off.text=str(int(Pt(v)));pos.append(off);a.insert(i+1,pos)
 a.insert(a.index(a.docPr),elem('wrapNone'))
 return a
def paragraph(par,text):
 par.text=text
 if re.search('[\u0600-\u06ff]',text):par._p.get_or_add_pPr().append(OxmlElement('w:bidi'))
def line_content(page,line):
 spans=line['spans']
 raw=''.join(s['text'] for s in spans)
 text=unicodedata.normalize('NFKC',raw).strip()
 arabic=any('arab' in s['font'].lower() or 'naskh' in s['font'].lower() or 'kufi' in s['font'].lower() for s in spans)
 suspicious=any(re.search(r'[a-zA-Z\u00c0-\u024f]',s['text']) for s in spans if any(name in s['font'].lower() for name in ('arab','naskh','kufi')))
 if suspicious or '\ufffd' in text or re.search(r'[\ue000-\uf8ff]',text):
  box=(fitz.Rect(line['bbox'])*page.rotation_matrix)+(-4,-3,4,3)
  pix=page.get_pixmap(dpi=min(380,max(72,int(4600*72/max(1,box.width)))),clip=box)
  if pix.width and pix.height:
   result=subprocess.check_output(['tesseract','stdin','stdout','-l','ara' if arabic else 'ara+eng','--psm','7'],input=pix.tobytes(),timeout=12).decode().strip()
   if result and (not arabic or re.search(r'[\u0600-\u06ff]',result)):return result
 return text

def layout_word(doc,src):
 from docx.enum.text import WD_ALIGN_PARAGRAPH
 section=doc.sections[0]
 W,H=src[0].rect.width,src[0].rect.height
 section.page_width=Pt(W);section.page_height=Pt(H)
 section.left_margin=section.right_margin=section.top_margin=section.bottom_margin=Pt(0)
 for idx,page in enumerate(src):
  blocks=page.get_text('dict',flags=fitz.TEXTFLAGS_DICT & ~fitz.TEXT_PRESERVE_IMAGES)['blocks']
  lines=[l for b in blocks for l in b.get('lines',[]) if l['spans']]
  for line in lines:line['editable']=line_content(page,line)
  page.add_redact_annot(page.rect,fill=False)
  page.apply_redactions(images=0,graphics=0)
  scale=min(2.5,2000/max(W,H))
  bg=page.get_pixmap(matrix=fitz.Matrix(scale,scale))
  par=doc.add_paragraph()
  par.paragraph_format.page_break_before=idx>0
  par.paragraph_format.line_spacing=Pt(1)
  par.paragraph_format.space_after=Pt(0)
  a=anchor(par,io.BytesIO(bg.tobytes('png')),0,0,W,H)
  a.set('behindDoc','1');a.set('relativeHeight','0')
  a.find(qn('wp:docPr')).set('name','DocsPageBackground')
  for line in lines:
   box=fitz.Rect(line['bbox'])
   text=line['editable']
   if not text or box.is_empty:continue
   style=span_style(max(line['spans'],key=lambda s:len(s['text'])))
   rtl=bool(re.search('[\u0600-\u06ff]',text))
   par=doc.add_paragraph()
   apply_style(par.add_run(text),style)
   par.paragraph_format.space_before=par.paragraph_format.space_after=Pt(0)
   par.paragraph_format.line_spacing=Pt(max(1,box.height*.95))
   if rtl:
    par.alignment=WD_ALIGN_PARAGRAPH.RIGHT
    par._p.get_or_add_pPr().append(OxmlElement('w:bidi'))
   frame=OxmlElement('w:framePr')
   width=min(W,box.width*1.07+3)
   left=max(0,box.x1-width if rtl else box.x0)
   for k,v in dict(w=round(20*min(W-left,width)),h=round(20*(box.height+2)),x=round(20*left),y=max(0,round(20*box.y0)),hAnchor='page',vAnchor='page',wrap='none',hRule='exact').items():
    frame.set(qn('w:'+k),str(v))
   par._p.get_or_add_pPr().insert(0,frame)
  # Writer attaches floating frames to the following flowing paragraph.
  end=doc.add_paragraph()
  end.paragraph_format.line_spacing=Pt(1)
  end.paragraph_format.space_after=Pt(0)

if op=='image':
 fmt=opt['format']
 im=ImageOps.exif_transpose(Image.open(f))
 (flatten(im) if fmt=='jpg' else im.convert('RGBA')).save('out.'+fmt,format={'jpg':'JPEG','png':'PNG','webp':'WEBP'}[fmt],quality=92)
elif op in ('docedit','wordpdf'):
 doc=Document(f)
 if "floaters" in opt:extract_blocks(doc)
 if 'full' in opt:full_word(doc,opt['full'])
 for i,t in enumerate(opt.get('lines',[])):
  par=doc.paragraphs[i] if i<len(doc.paragraphs) else doc.add_paragraph()
  previous=run_style(par)
  changed=t!=par.text
  if changed:
   if par._p.xpath('.//w:drawing|.//w:br[@w:type="page" or @w:type="column"]'):
    for br in par._p.xpath('.//w:br[not(@w:type) or @w:type="textWrapping"]|.//w:tab'):
     br.getparent().remove(br)
    for text in par._p.xpath('.//w:t'):text.text=''
    par.add_run(t)
   else:paragraph(par,t)
  fmt=opt.get('formats',{}).get(str(i))
  parts=opt.get('parts',{}).get(str(i))
  if parts is not None:
   if changed:parts=[dict(x,edited=True) for x in parts]
   format_parts(par,parts,t)
  elif fmt or (changed and previous):
   for run in par.runs:
    if run.text:apply_style(run,fmt or previous)
  if not fmt and i==int(opt.get('paragraph',0)):
   for run in par.runs:
    if opt.get('bold'):run.bold=True
    if opt.get('fontSize'):run.font.size=Pt(max(8,min(72,float(opt['fontSize']))))
    if opt.get('italic'):run.italic=True
   if opt.get('rtl'):par._p.get_or_add_pPr().append(OxmlElement('w:bidi'))
  spacing=opt.get('lineSpacing',{}).get(str(i))
  if spacing is not None:par.paragraph_format.line_spacing=max(1.,min(3.,float(spacing)))
  align=opt.get('alignments',{}).get(str(i))
  if align in ('left','center','right','justify'):par.alignment=['left','center','right','justify'].index(align)
  if str(i) in opt.get('directions',{}):
   pr=par._p.get_or_add_pPr()
   for el in pr.xpath('./w:bidi'):pr.remove(el)
   if opt['directions'][str(i)]:pr.append(OxmlElement('w:bidi'))
  if str(i) in opt.get('lists',{}):
   kind=opt['lists'][str(i)]
   assert kind in ('Normal','List Bullet','List Number')
   if kind not in doc.styles:
    from docx.enum.style import WD_STYLE_TYPE
    doc.styles.add_style(kind,WD_STYLE_TYPE.PARAGRAPH)
   par.style=kind
  if i in opt.get('breaks',[]):par.paragraph_format.page_break_before=True
 for ti,table in enumerate(opt.get('tables',[])):
  for ri,row in enumerate(table):
   for ci,value in enumerate(row):
    cell=doc.tables[ti].cell(ri,ci)
    if cell.text!=value:
     assert not cell._tc.xpath('.//w:drawing|.//w:tbl')
     cell.text=value
 for item in opt.get('existing',[]):
  a=doc.paragraphs[item['par']]._p.xpath('.//wp:anchor')[item['index']]
  for axis,k in [('H','x'),('V','y')]:
   pos=a.find(qn('wp:position'+axis))
   pos.set('relativeFrom','page')
   pos.find(qn('wp:posOffset')).text=str(int(Pt(item[k])))
 if not doc.paragraphs:doc.add_paragraph()
 if p.get('qr') and 'full' not in opt:anchor(doc.paragraphs[int(opt.get('qrParagraph',opt.get('paragraph',0)))])
 for i,item in enumerate([] if 'full' in opt else opt.get('photos',[])):
  anchor(doc.paragraphs[item['paragraph']],photo_file(i),item['x'],item['y'],item['size'],item['height'])
 insert_blocks(doc,opt.get('floaters',[]))
 doc.save('out.docx')
 if op=='wordpdf':
  export_word('out.docx')
elif op=='word':
 doc=Document()
 pdf=fitz.open(f)
 for pg in pdf:
  pg.set_rotation((pg.rotation+suggested_rotation(pg))%360)
 layout=opt.get('wordMode')=='layout' and all(not pg.rotation and pg.rect==pdf[0].rect and pg.get_text().strip() for pg in pdf) and max(pdf[0].rect.width,pdf[0].rect.height)<1580 and any(pg.get_images() or pg.get_drawings() for pg in pdf)
 if layout:layout_word(doc,pdf)
 for i,page in enumerate([] if layout else pdf):
  if i:doc.add_page_break()
  blocks=page.get_text('blocks',sort=True)
  if not page.get_text().strip() or opt.get('wordMode')=='ocr':
   pix=page.get_pixmap(dpi=min(280,max(72,round(3400*72/max(page.rect.width,page.rect.height)))))
   text=subprocess.check_output(['tesseract','stdin','stdout','-l','ara+eng'],input=pix.tobytes(),timeout=50).decode()
   for line in text.splitlines():paragraph(doc.add_paragraph(),line)
  else:
   tabs=page.find_tables().tables
   images=[]
   for item in page.get_image_info(xrefs=True):
    box=fitz.Rect(item['bbox'])
    if item['xref'] and 500<box.get_area()<page.rect.get_area()*.9 and item['width']*item['height']<=24000000:
     images.append((box.y0,('image',item['xref'],box.width)))
   if not tabs and not images:
    for line in reading_lines(page):
     if line.strip():paragraph(doc.add_paragraph(),line.strip())
    continue
   items=images+[(b[1],b[4]) for b in blocks if b[6]==0 and not any(fitz.Rect(b[:4]).intersects(t.bbox) for t in tabs)]+[(t.bbox[1],t.extract()) for t in tabs]
   for _,value in sorted(items,key=lambda v:v[0]):
    if isinstance(value,tuple):
     try:
      pic=Image.open(io.BytesIO(pdf.extract_image(value[1])['image']))
      buf=io.BytesIO();pic.save(buf,'PNG')
      doc.add_picture(buf,width=Pt(min(430,value[2])))
     except (ValueError,OSError):pass
    elif isinstance(value,str):paragraph(doc.add_paragraph(),value.strip())
    elif value:
     table=doc.add_table(len(value),len(value[0]))
     for ri,row in enumerate(value):
      for ci,cell in enumerate(row):paragraph(table.cell(ri,ci).paragraphs[0],cell or '')
 if not any(par.text.strip() for par in doc.paragraphs) and not doc.tables:raise ValueError('empty OCR')
 doc.save('out.docx')
elif op=='pdf' and f.endswith('.docx'):
 assert len(files)==1
 export_word(f)
else:
 out=fitz.open()
 if op=='pdf':
  for file in files:
   im=flatten(ImageOps.exif_transpose(Image.open(file)))
   buf=io.BytesIO();im.save(buf,'JPEG',quality=95)
   w,h=im.size
   layout=opt.get('paper','auto')
   pw,ph=(842,595) if layout=='landscape' or (layout=='auto' and w>h) else (595,842)
   if layout=='fit':pw,ph=842*w/max(w,h),842*h/max(w,h)
   margin=min(max(0,float(opt.get('margin',0))),min(pw,ph)/4,72)
   page=out.new_page(width=pw,height=ph)
   page.insert_image(fitz.Rect(margin,margin,pw-margin,ph-margin),stream=buf.getvalue())
 elif op=='merge':
  for file in files:out.insert_pdf(fitz.open(file))
 elif op=='compress':
  import time
  dpi,q={'normal':(200,90),'medium':(150,75),'high':(96,55),'custom':(int(opt.get('dpi',150)),int(opt.get('quality',75)))}[opt['mode']]
  assert 72<=dpi<=300 and 35<=q<=95
  target=round(float(opt.get('targetMB') or 0)*1000000) if opt['mode']=='custom' else 0
  assert 0<=target<=100000000
  if target:
   # Every attempt starts from the original. Keep the exact measured bytes on disk.
   started=time.monotonic()
   trial=Path('trial.pdf')
   best=Path('out.pdf')
   tried=set()
   winner=None
   def attempt(res,quality):
    global winner
    if (res,quality) in tried:return None
    tried.add((res,quality))
    with fitz.open(f) as source:
     assert 0<len(source)<=150
     if res:
      source.rewrite_images(dpi_threshold=res+1,dpi_target=res,quality=quality)
     source.save(str(trial),garbage=4 if opt.get('optimize',True) else 1,deflate=True)
    size=trial.stat().st_size
    if winner is None or size<=target or (winner['bytes']>target and size<winner['bytes']):
     trial.replace(best)
     winner=dict(bytes=size,dpi=res,quality=quality)
    else:trial.unlink()
    return size
   with fitz.open(f) as source:
    has_images=any(page.get_images() for page in source)
   attempt(0,0)
   if has_images and winner['bytes']>target:
    if attempt(dpi,q)>target and (dpi,q)!=(72,35):
     if attempt(72,35)<=target:
      low,high=0.,1.
      for _ in range(3):
       if time.monotonic()-started>105:break
       mid=(low+high)/2
       n=attempt(round(72+(dpi-72)*mid),round(35+(q-35)*mid))
       if n is None:break
       if n<=target:low=mid
       else:high=mid
   Path('compression.json').write_text(json.dumps(dict(**winner,attempts=len(tried),target=target)))
   out=fitz.open(best)
  else:
   out=fitz.open(f)
   out.rewrite_images(dpi_threshold=dpi+1,dpi_target=dpi,quality=q)
 elif op=='edit':
  if Path('fonts.json').is_file():manifest=json.loads(Path('fonts.json').read_text())
  src=fitz.open(f)
  order=opt['pages'];assert 0<len(order)<=150
  for i,item in enumerate(order):
   n=item['index'];assert 0<=n<len(src)
   out.insert_pdf(src,from_page=n,to_page=n)
   page=out[-1]
   if item.get('moved'):
    offsets={v['index']:v for v in item['moved']}
    moved=[dict(v,x=offsets[v['index']]['x'],y=offsets[v['index']]['y']) for v in pdf_objects(page) if v['index'] in offsets]
    move_pdf_objects(page,moved)
   apply_edits(page,item.get('edits',[]))
   page.set_rotation(page.rotation+item['rotation']);page.remove_rotation()
   for shape in item.get('shapes',[]):
    rect=fitz.Rect(shape['x'],shape['y'],shape['x']+shape['w'],shape['y']+shape['h'])
    assert page.rect.contains(rect) and not rect.is_empty
    col=tuple(b/255 for b in bytes.fromhex(shape['color'][1:]))
    if shape['kind']=='oval':page.draw_oval(rect,color=col,width=2)
    else:page.draw_rect(rect,color=col,width=2)
   for k,photo in enumerate(opt.get('photos',[])):
    if photo['page']==n:
     px,py=photo['x'],photo['y']
     page.insert_image(fitz.Rect(px,py,px+photo['size'],py+photo['height']),filename=photo_file(k))
   if n==opt.get('qrPage',order[int(opt.get('page',0))]['index']):
    if p.get('qr'):
     rect=fitz.Rect(x,y,x+size,y+size);assert page.rect.contains(rect)
     page.insert_image(rect,filename='qr.png')
   label=item.get('label') or (opt if i==int(opt.get('page',0)) else {})
   if label.get('text'):
    tx=float(label.get('tx',x));ty=float(label.get('ty',y+size if p.get('qr') else y))
    color=label.get('color','#13233a');assert re.fullmatch('#[0-9a-fA-F]{6}',color)
    fs=max(4,min(144,float(label.get('fontSize',16))))
    content=html.escape(label['text']).replace('\n','<br>')
    rtl=bool(re.search('[\u0600-\u06ff]',label['text']))
    extra,typ=pdf_type(label,rtl)
    direction='rtl' if rtl else 'ltr'
    assert page.insert_htmlbox(fitz.Rect(tx,ty,page.rect.width,page.rect.height),f'<div dir="{direction}" style="{typ}color:{color};font-size:{fs}pt;text-align:right">{content}</div>',css=extra,archive=fitz.Archive('.' if 'url(\'online' in extra else str(font_dir)) if extra else None)[0]>=0
 assert 0<len(out)<=150
 if op!='compress' or not target:out.save('out.pdf',garbage=4 if opt.get('optimize',True) else 1,deflate=True)
 out.close()
 if op=='compress':
  with fitz.open(f) as original, fitz.open('out.pdf') as compressed:
   assert len(original)==len(compressed)
   for before,after in zip(original,compressed):
    assert before.get_text()==after.get_text()
    after.get_pixmap(matrix=fitz.Matrix(.15,.15))
result=Path('out.'+p['name'].split('.')[-1])
check(result,result.suffix[1:])
