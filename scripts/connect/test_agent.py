import importlib.util, json, os, socket, subprocess, tempfile, threading, time, unittest, uuid, tarfile
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
HERE=Path(__file__).parent
spec=importlib.util.spec_from_file_location('agent',HERE/'agent.py');agent=importlib.util.module_from_spec(spec);spec.loader.exec_module(agent)
spec=importlib.util.spec_from_file_location('bootstrap',HERE/'bootstrap.py');bootstrap=importlib.util.module_from_spec(spec);spec.loader.exec_module(bootstrap)
class AgentTest(unittest.TestCase):
 def test_users_and_protocols(self):
  users=[{'userId':'one','email':'vvvion:one:account','secret':str(uuid.uuid4())}]
  base={'inbounds':[{'users':[]}],'experimental':{'v2ray_api':{'stats':{}}}}
  vless=agent.patch_config(base,users,'vless');hy=agent.patch_config(base,users,'hy2')
  self.assertEqual(vless['inbounds'][0]['users'][0]['uuid'],users[0]['secret'])
  self.assertEqual(hy['inbounds'][0]['users'][0]['password'],users[0]['secret'])
  self.assertEqual(agent.patch_config(base,[],'vless')['inbounds'][0]['users'],[])
  self.assertEqual(base['inbounds'][0]['users'],[])
 def test_route_blocks_domains_and_keeps_users(self):
  users=[{'userId':'one','email':'vvvion:one:account','secret':str(uuid.uuid4())}]
  base={'inbounds':[{'users':[],'tag':'connect-in'}],'outbounds':[{'type':'direct','tag':'direct'}],'experimental':{'v2ray_api':{'stats':{}}}}
  route={'rev':2,'block':['Ads.Example.com','*.doubleclick.net'],'proxy':['one.example'],'outbound':'hy2://secret-token@203.0.113.10:443?sni=www.microsoft.com&obfs=salamander&obfs-password=obfs-secret','final':'direct'}
  patched=agent.patch_config(base,users,'hy2',route)
  self.assertEqual(patched['inbounds'][0]['users'][0]['password'],users[0]['secret'])
  self.assertEqual(patched['inbounds'][0]['sniff'],True)
  self.assertEqual(base['inbounds'][0]['users'],[])
  self.assertNotIn('route',base)
  self.assertEqual(patched['route']['rules'][0]['outbound'],'block')
  self.assertEqual(patched['route']['rules'][0]['domain_suffix'],['ads.example.com','doubleclick.net'])
  self.assertEqual(patched['route']['rules'][1]['domain_suffix'],['one.example'])
  self.assertEqual(patched['route']['final'],'direct')
  proxy=next(item for item in patched['outbounds'] if item['tag']=='proxy')
  self.assertEqual(proxy['type'],'hysteria2')
  self.assertEqual(proxy['server'],'203.0.113.10')
  self.assertEqual(proxy['password'],'secret-token')
  self.assertEqual(proxy['obfs']['type'],'salamander')
  self.assertNotIn('route',agent.patch_config(base,[],'hy2',{'block':[],'proxy':[],'outbound':'','final':'direct'}))
  with self.assertRaises(ValueError):
   agent.patch_config(base,[],'hy2',{'block':['not a domain'],'proxy':[],'outbound':'','final':'direct'})
  plain=agent.patch_config(base,users,'vless')
  self.assertNotIn('route',plain)
  self.assertEqual(plain['inbounds'][0]['users'][0]['uuid'],users[0]['secret'])
 def test_counters_replays_restarts_and_devices(self):
  users=[{'email':'a','userId':'one'},{'email':'b','userId':'one'}];state={}
  stats=lambda a,b:{'user>>>a>>>traffic>>>uplink':a,'user>>>b>>>traffic>>>downlink':b}
  self.assertEqual(agent.collect(state,stats(100,200),users,'A'),[{'userId':'one','upload':100,'download':200}])
  self.assertEqual(agent.collect(state,stats(100,200),users,'A')[0]['upload'],100)
  self.assertEqual(agent.collect(state,stats(30,40),users,'B'),[{'userId':'one','upload':130,'download':240}])
  self.assertEqual(agent.collect(state,stats(35,50),users,'B'),[{'userId':'one','upload':135,'download':250}])
 def test_grpc_decode_and_malformed(self):
  self.assertEqual(agent.decode_stats(b'\x0a\x07\x0a\x03abc\x10\x05'),{'abc':5})
  with self.assertRaises(ValueError): agent.decode_stats(b'\x0a\xff')
 def test_hy2_generated_certificate_and_subscription(self):
  with tempfile.TemporaryDirectory() as directory:
   root=Path(directory)
   plan={'protocol':'hy2','tls':'pinned','sni':'www.microsoft.com','host':'2001:db8::1','port':443,'name':'Connect'}
   pin=bootstrap.prepare_certificate(plan,root)
   actual=subprocess.check_output(['openssl','x509','-in',plan['certPath'],'-noout','-fingerprint','-sha256'],text=True)
   self.assertEqual(pin,actual.strip().split('=')[1].replace(':','').lower())
   self.assertEqual((root/'node.key').stat().st_mode & 0o777,0o600)
   for obfs in ('none','salamander','gecko'):
    plan['obfs']=obfs
    inbound=bootstrap.config(plan,obfs_password='obfs-secret')['inbounds'][0]
    uri=urlsplit(bootstrap.subscription_uri(plan,obfs_password='obfs-secret',certificate_pin=pin))
    query=parse_qs(uri.query)
    self.assertEqual(uri.scheme,'hy2')
    self.assertEqual(uri.hostname,'2001:db8::1')
    self.assertEqual(inbound['tls']['server_name'],query['sni'][0])
    self.assertEqual(query['pinSHA256'],[pin])
    self.assertEqual(query['insecure'],['1'])
    if obfs == 'none':
     self.assertNotIn('obfs',inbound)
     self.assertNotIn('obfs',query)
    else:
     self.assertEqual(inbound['obfs'],{'type':query['obfs'][0],'password':query['obfs-password'][0]})
   with self.assertRaises(ValueError):
    bootstrap.subscription_uri(plan,obfs_password='obfs-secret')
   with self.assertRaises(ValueError):
    bootstrap.prepare_certificate({**plan,'tls':'certificate','sni':'other.example'},root)
   trusted=parse_qs(urlsplit(bootstrap.subscription_uri({**plan,'tls':'certificate','obfs':'none'})).query)
   self.assertNotIn('insecure',trusted)
 def test_go_archive_root_and_safe_members(self):
  root=tarfile.TarInfo('go')
  root.type=tarfile.DIRTYPE
  binary=tarfile.TarInfo('go/bin/go')
  link=tarfile.TarInfo('go/bin/link')
  link.type=tarfile.SYMTYPE
  class Archive:
   def __init__(self, members): self.members=members
   def getmembers(self): return self.members
  self.assertEqual(list(bootstrap.archive_members(Archive([root,binary]))),[root,binary])
  for bad in [link,tarfile.TarInfo('go/../escape'),tarfile.TarInfo('/go/bin/go')]:
   with self.assertRaises(ValueError):
    list(bootstrap.archive_members(Archive([bad])))
 def test_agent_first_start_can_retry_for_both_protocols(self):
  for protocol in ('hy2','vless'):
   with self.subTest(protocol=protocol), tempfile.TemporaryDirectory() as directory:
    root=Path(directory)
    base={'inbounds':[{'users':[]}],'experimental':{'v2ray_api':{'stats':{}}}}
    (root/'base.json').write_text(json.dumps(base))
    settings={'protocol':protocol}
    with patch.object(agent,'ROOT',root), patch.object(agent.subprocess,'run'), patch.object(agent.time,'sleep'), patch.object(agent,'read_stats',side_effect=[RuntimeError('not ready'),{}]):
     with self.assertRaises(RuntimeError):
      agent.apply(settings,[])
     self.assertFalse((root/'config.json').exists())
     self.assertTrue(agent.apply(settings,[]))
     self.assertEqual(json.loads((root/'config.json').read_text()),agent.patch_config(base,[],protocol))
 @unittest.skipUnless(os.environ.get('SING_BOX_BIN'),'set SING_BOX_BIN for actual protocol roundtrip')
 def test_actual_sing_box_vless_and_hy2(self):
  binary=os.environ['SING_BOX_BIN'];import grpc
  class Handler(BaseHTTPRequestHandler):
   def do_GET(self):
    content=b'VVVion Connect '*5000;self.send_response(200);self.send_header('Content-Length',str(len(content)));self.end_headers();self.wfile.write(content)
   def log_message(self,*args): pass
  http=ThreadingHTTPServer(('127.0.0.1',0),Handler);threading.Thread(target=http.serve_forever,daemon=True).start()
  try:
   with tempfile.TemporaryDirectory() as directory:
    root=Path(directory);cert=root/'cert.pem';key=root/'key.pem'
    subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost','-keyout',str(key),'-out',str(cert)],check=True,capture_output=True)
    for protocol,port,proxy_port in [('vless',18543,18544),('hy2',18545,18546)]:
     with self.subTest(protocol=protocol):
      users=[{'userId':'one','email':'vvvion:one:account','secret':str(uuid.uuid4())}]
      plan={'protocol':protocol,'tls':'certificate','sni':'localhost','port':port,'certPath':str(cert),'keyPath':str(key)}
      server=agent.patch_config(bootstrap.config(plan),users,protocol);server['inbounds'][0]['listen']='127.0.0.1'
      server_path=root/'server.json';server_path.write_text(json.dumps(server))
      outbound={'type':'vless' if protocol=='vless' else 'hysteria2','tag':'proxy','server':'127.0.0.1','server_port':port,'tls':{'enabled':True,'server_name':'localhost','certificate_path':str(cert)}}
      outbound.update({'uuid':users[0]['secret'],'flow':'xtls-rprx-vision'} if protocol=='vless' else {'password':users[0]['secret']})
      client={'inbounds':[{'type':'mixed','listen':'127.0.0.1','listen_port':proxy_port}],'outbounds':[outbound]}
      client_path=root/'client.json';client_path.write_text(json.dumps(client))
      processes=[]
      try:
       for path in [server_path,client_path]:
        subprocess.run([binary,'check','-c',str(path)],check=True,capture_output=True)
        processes.append(subprocess.Popen([binary,'run','-c',str(path)],stdout=subprocess.DEVNULL,stderr=open(root/(path.stem+".log"),"w")))
       for _ in range(40):
        try:
         raw=agent.read_stats();break
        except: time.sleep(.1)
       for _ in range(60):
        try:
         with socket.create_connection(('127.0.0.1',proxy_port),timeout=.1): pass
         break
        except OSError: time.sleep(.1)
       if any(p.poll() is not None for p in processes) and 'create netlink socket: operation not permitted' in (root/'server.log').read_text(): self.skipTest('Sandbox denies netlink sockets; run the protocol roundtrip on a VPS')
       result=subprocess.run(['curl','--noproxy','','--proxy',f'http://127.0.0.1:{proxy_port}','--max-time','20','-fsS',f'http://127.0.0.1:{http.server_port}/'],check=True,capture_output=True)
       self.assertIn(b'VVVion Connect',result.stdout)
       raw=agent.read_stats();self.assertGreater(raw['user>>>vvvion:one:account>>>traffic>>>downlink'],50000);self.assertGreater(raw['user>>>vvvion:one:account>>>traffic>>>uplink'],0)
      except Exception:
       print((root/'server.log').read_text(),(root/'client.log').read_text())
       raise
      finally:
       for process in processes: process.terminate()
       for process in processes: process.wait(timeout=10)
  finally:http.shutdown();http.server_close()
if __name__=='__main__':unittest.main()
