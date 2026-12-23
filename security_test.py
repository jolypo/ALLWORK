import os
from playwright.sync_api import sync_playwright
import json,sys,uuid,time
def uid():return str(uuid.uuid4())
with sync_playwright() as p:
 def client():return p.request.new_context(base_url=os.environ.get('APP_URL','http://localhost:3000'),extra_http_headers={'Origin':os.environ.get('APP_URL','http://localhost:3000'),'x-app':'1'})
 def post(c,a,**kw):
  r=c.post('/api',data=dict(action=a,**kw))
  assert r.ok,(r.status,a)
  return r.json()
 a=client()
 post(a,'login',login='admin',password=sys.stdin.readline().strip())
 u=uid();pwd=uid()
 post(a,'create',login=u,password=pwd)
 c=client()
 post(c,'login',login=u,password=pwd)
 pwd=uid();post(c,'password',password=pwd)
 post(c,'login',login=u,password=pwd)
 def amount():return int(post(c,'list')['total'])
 def upload(client,data,replace=False):
  return client.post('/api',multipart=dict(data=json.dumps(dict(action='upload',name=u+'.txt',replace=replace)),file=dict(name='a.txt',mimeType='text/plain',buffer=data))).json()['id']
 foreign=upload(a,b'private')
 assert c.get('/api?id='+foreign).status==403
 assert amount()==0
 f=upload(c,b'one')
 assert amount()==3 and upload(c,b'two!',True)==f and amount()==7
 post(c,'delete',id=f);assert amount()==0
 j=uid()
 qr=post(a,'qr',name=u+'.png',id=foreign)
 assert c.get('/api?id='+qr['id']+'&view=1').status==403
 assert c.get('/api?job='+j+'&owner='+post(a,'list')['me']['id']).status==403
 for user in post(a,'list')['users']:
  if user['admin'] or user['login']==u:continue
  jobs=post(a,'list',owner=user['id'])['jobs']
  if jobs:
   assert c.get('/api?job='+jobs[0]['id']).status==403
   print('foreign job denied')
   break
 assert a.post('/api',data={'action':'delete','id':foreign}).status==403
 post(a,'delete',id=qr['id'])
 post(a,'delete',id=foreign)
 assert c.get('/api?q='+qr['token']).status==410
 post(a,'revoke',id=post(c,'list')['me']['id'])
 assert c.post('/api',data={'action':'list'}).status==401
 print('ownership, storage accounting, deletion and revocation OK')
