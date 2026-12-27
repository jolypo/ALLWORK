"""Isolated production server with private local Cloudinary double."""
import os, sys, secrets, subprocess, tempfile, time, socket, concurrent.futures
from playwright.sync_api import sync_playwright
token=lambda:secrets.token_urlsafe(24)
with socket.socket() as s:
 s.bind(('127.0.0.1',0))
 port=str(s.getsockname()[1])
base='http://127.0.0.1:'+port
passwords={u:token() for u in ['admin','user1','user2']}
env=dict(os.environ,PORT=port,APP_URL=base,SESSION_SECRET=token(),DATA_ENCRYPTION_KEY=token(),NODE_ENV='production')
for u,v in passwords.items():
 env['INITIAL_'+u.upper()+'_USERNAME']=u
 env['INITIAL_'+u.upper()+'_PASSWORD']=v
def call(client,action,status=200,**data):
 r=client.post('/api',data=dict(data,action=action))
 assert r.status==status,(action,r.status,r.text()[:120])
 return r.json()
def start():
 global server
 server=subprocess.Popen(['node','server.mjs','--mock'],env=env)
 for _ in range(100):
  if server.poll()!=None:raise RuntimeError('Startup failed')
  try:
   if client().get('/healthz').ok:return
  except Exception:pass
  time.sleep(.25)
 raise RuntimeError('Startup timeout')
def stop():
 server.terminate()
 server.wait(timeout=32)
with tempfile.TemporaryDirectory() as path,sync_playwright() as play:
 env['MOCK_DIR']=path
 def client():return play.request.new_context(base_url=base,extra_http_headers={'Origin':base,'x-app':'1'})
 try:
  start()
  cs=[client() for _ in passwords]
  a,u,v=cs
  call(a,'login',403,login='admin',password=token())
  for c,k in zip(cs,passwords):
   call(c,'login',login=k,password=passwords[k])
   assert call(c,'list')['me']['temporary']
   passwords[k]=token()
   call(c,'password',password=passwords[k])
   call(c,'login',login=k,password=passwords[k])
  aid=call(a,'list')['me']['id']
  uid=call(u,'list')['me']['id']
  call(a,'role',403,id=aid);call(a,'toggle',403,id=aid)
  call(u,'backups',403);call(u,'create',403,login='x',password=token())
  call(a,'renameUser',id=uid,login='renamed')
  call(a,'role',id=uid);call(a,'role',id=uid)
  call(a,'toggle',id=uid);call(u,'login',403,login='renamed',password=passwords['user1'])
  call(a,'toggle',id=uid)
  call(u,'login',login='renamed',password=passwords['user1'])
  call(u,'folder',name='دائم')
  call(a,'folder',name='رجوع')
  b=call(a,'backups')
  call(a,'restore',id=b['items'][0],revision=b['revision'],password=passwords['admin'],confirm='استعادة')
  call(a,'list',401)
  stop()
  for k in list(env):
   if k.startswith('INITIAL_'):del env[k]
  start()
  call(a,'login',login='admin',password=passwords['admin'])
  assert not any(x['name']=='رجوع' for x in call(a,'list')['nodes'])
  call(u,'login',login='renamed',password=passwords['user1'])
  assert any(x['name']=='دائم' for x in call(u,'list')['nodes'])
  print('PASS bootstrap, login, password, admin, backup, restore, restart',flush=True)
  call(a,'cloudPurge',403,items=[dict(id='QR_DOCUMENTS/system_data/revisions/000000000001.json',stamp='')],confirm='حذف')
  call(u,'cloudList',403)
  assert call(a,'cloudList')['items']==[]
  for script in ['acceptance.py','security_test.py','ui_test.py','format_admin_ui_test.py','range_ui_test.py','search_ui_test.py']:
   subprocess.run([sys.executable,'-u',script],input=passwords['admin']+'\n',text=True,env=env,check=True)
  rows=call(a,'cloudList')['items']
  assert rows and all(not x['id'].startswith('QR_DOCUMENTS') for x in rows)
  selected=[dict(id=x['id'],stamp=x['stamp']) for x in rows]
  assert call(a,'cloudPurge',items=selected,confirm='حذف')['count']==len(selected)
  assert not call(a,'cloudList')['items']
  for _ in range(25):
   if not call(a,'cloudList')['queue']['pending']:break
   time.sleep(.5)
  assert not call(a,'cloudList')['queue']['pending']
  print('PASS admin purge, cleanup and protected system files')
 finally:
  stop()
