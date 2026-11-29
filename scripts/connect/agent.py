#!/usr/bin/env python3
"""Connect sing-box agent: named users, V2Ray counters, fail closed after 5 minutes offline."""
import copy
import hashlib
import json
import os
import re
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

ROOT = Path('/opt/vvvion-connect')
AGENT_REV = 2

def atomic(path, value):
    tmp = path.with_suffix('.tmp')
    with open(tmp, 'w') as out:
        os.chmod(tmp, 0o600)
        json.dump(value, out, ensure_ascii=False)
        out.flush()
        os.fsync(out.fileno())
    os.replace(tmp, path)

def api(settings, op, **extra):
    payload = json.dumps(dict(nodeId=settings['nodeId'], op=op, **extra)).encode()
    req = urllib.request.Request(settings['url'], payload, {'Content-Type':'application/json', 'Authorization':'Bearer '+settings['token']})
    # Never forward the node token to a redirect destination.
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args, **kwargs): return None
    with urllib.request.build_opener(NoRedirect).open(req, timeout=15) as res:
        return json.load(res)

def patch_config(base, users, protocol, route=None):
    config = copy.deepcopy(base)
    inbound = config['inbounds'][0]
    field = 'uuid' if protocol == 'vless' else 'password'
    inbound['users'] = [dict(name=u['email'], **{field:u['secret']}, **({'flow':'xtls-rprx-vision'} if protocol=='vless' else {})) for u in users]
    config['experimental']['v2ray_api']['stats']['users'] = [u['email'] for u in users]
    return apply_route(config, route)

def clean_domain(value):
    text = str(value or '').strip().lower().rstrip('.')
    if text.startswith('*.'): text = text[2:]
    elif text.startswith('.'): text = text[1:]
    if not text or len(text) > 253 or '..' in text: return None
    for part in text.split('.'):
        if not part or len(part) > 63 or part.startswith('-') or part.endswith('-'): return None
        if not all(ch.isalnum() or ch == '-' for ch in part): return None
    return text

def outbound_from_uri(uri):
    raw = str(uri or '').strip()
    if not raw or len(raw) > 2000 or any(ch.isspace() for ch in raw):
        raise ValueError('route outbound')
    parts = urlsplit(raw)
    scheme = parts.scheme.lower()
    if scheme not in ('vless', 'hy2', 'hysteria2'):
        raise ValueError('route outbound')
    host, port = parts.hostname, parts.port
    if not host or not port:
        raise ValueError('route outbound')
    query = parse_qs(parts.query)
    def one(key):
        values = query.get(key) or []
        return values[0] if values else ''
    if scheme == 'vless':
        user = unquote(parts.username or '')
        if not re.fullmatch(r'[0-9a-fA-F-]{36}', user):
            raise ValueError('route outbound')
        tls = {'enabled': True, 'server_name': one('sni') or host}
        security = one('security') or 'tls'
        if security == 'reality':
            public = one('pbk')
            if not public:
                raise ValueError('route outbound')
            tls['reality'] = {'enabled': True, 'public_key': public, 'short_id': one('sid')}
            tls['utls'] = {'enabled': True, 'fingerprint': one('fp') or 'chrome'}
        elif security != 'tls':
            raise ValueError('route outbound')
        elif one('fp'):
            tls['utls'] = {'enabled': True, 'fingerprint': one('fp')}
        outbound = {'type': 'vless', 'tag': 'proxy', 'server': host, 'server_port': port, 'uuid': user, 'tls': tls}
        if one('flow'):
            outbound['flow'] = one('flow')
        return outbound
    password = unquote(parts.username or '')
    if not password or len(password) > 256:
        raise ValueError('route outbound')
    tls = {'enabled': True, 'server_name': one('sni') or host, 'alpn': ['h3']}
    if one('insecure') == '1' or one('pinSHA256') or one('allowInsecure') == '1':
        # sing-box 1.14 cannot enforce the HY2 certificate pin. insecure matches the link.
        tls['insecure'] = True
    outbound = {'type': 'hysteria2', 'tag': 'proxy', 'server': host, 'server_port': port, 'password': password, 'tls': tls}
    obfs = one('obfs')
    if obfs in ('salamander', 'gecko'):
        obfs_password = one('obfs-password')
        if not obfs_password:
            raise ValueError('route outbound')
        outbound['obfs'] = {'type': obfs, 'password': obfs_password}
    elif obfs and obfs != 'none':
        raise ValueError('route outbound')
    return outbound

def apply_route(config, route):
    if not isinstance(route, dict):
        return config
    block, proxy = [], []
    for key, bucket in (('block', block), ('proxy', proxy)):
        values = route.get(key) or []
        if not isinstance(values, list) or len(values) > 80:
            raise ValueError('route domains')
        for item in values:
            domain = clean_domain(item)
            if not domain:
                raise ValueError('route domain')
            if domain not in block and domain not in bucket:
                bucket.append(domain)
    proxy = [domain for domain in proxy if domain not in block]
    final = route.get('final') if route.get('final') in ('direct', 'proxy') else 'direct'
    outbound = route.get('outbound') or ''
    if outbound and not isinstance(outbound, str):
        raise ValueError('route outbound')
    if not block and not proxy and not outbound and final != 'proxy':
        return config
    if (final == 'proxy' or proxy) and not outbound:
        raise ValueError('route outbound missing')
    outbounds = [item for item in config.get('outbounds') or [] if isinstance(item, dict) and item.get('tag') not in ('block', 'proxy')]
    if not any(isinstance(item, dict) and item.get('tag') == 'direct' for item in outbounds):
        outbounds.append({'type': 'direct', 'tag': 'direct'})
    rules = []
    if block:
        outbounds.append({'type': 'block', 'tag': 'block'})
        rules.append({'domain_suffix': block, 'outbound': 'block'})
    if outbound:
        parsed = outbound_from_uri(outbound)
        parsed['tag'] = 'proxy'
        outbounds.append(parsed)
        if proxy and final != 'proxy':
            rules.append({'domain_suffix': proxy, 'outbound': 'proxy'})
    if rules:
        for inbound in config.get('inbounds') or []:
            if isinstance(inbound, dict):
                inbound['sniff'] = True
                inbound['sniff_override_destination'] = True
    config['outbounds'] = outbounds
    config['route'] = {'rules': rules, 'final': 'proxy' if final == 'proxy' else 'direct'}
    return config

def varint(data, pos):
    value, shift = 0, 0
    while pos < len(data) and shift < 70:
        b = data[pos]; pos += 1
        value |= (b & 127) << shift
        if b < 128: return value, pos
        shift += 7
    raise ValueError('invalid varint')

def fields(data):
    pos = 0
    while pos < len(data):
        key, pos = varint(data, pos); wire = key & 7
        if wire == 0: value, pos = varint(data, pos)
        elif wire == 2:
            size, pos = varint(data, pos)
            if pos + size > len(data): raise ValueError('invalid length')
            value = data[pos:pos+size]; pos += size
        else: raise ValueError('unsupported wire type')
        yield key >> 3, value

def decode_stats(data):
    result = {}
    for field, value in fields(data):
        if field != 1 or not isinstance(value, bytes): continue
        row = dict(fields(value))
        name, count = row.get(1,b'').decode(), row.get(2,0)
        if isinstance(count, int) and 0 <= count < 2**63: result[name] = count
    return result

def read_stats():
    import grpc
    with grpc.insecure_channel('127.0.0.1:10085') as channel:
        call=channel.unary_unary('/v2ray.core.app.stats.command.StatsService/QueryStats')
        # pattern=user>>> ; reset=false. Never reset counters on read.
        return decode_stats(call(b'\x0a\x07user>>>', timeout=5))

def collect(state, raw, users, generation):
    previous = state.get('raw',{}) if state.get('generation') == generation else {}
    totals = state.setdefault('totals',{})
    for user in users:
        total = totals.setdefault(user['userId'], {'upload':0,'download':0})
        for suffix, key in [('uplink','upload'), ('downlink','download')]:
            name = 'user>>>'+user['email']+'>>>traffic>>>'+suffix
            value = raw.get(name,0)
            old = previous.get(name,0)
            total[key] += value-old if value>=old else value
    state['raw'] = raw
    state['generation'] = generation
    return [dict(userId=uid,**value) for uid,value in totals.items()]

def apply(settings, users, route=None):
    base=json.loads((ROOT/'base.json').read_text())
    next_config=patch_config(base,users,settings['protocol'], route)
    path=ROOT/'config.json'
    text=json.dumps(next_config,sort_keys=True)
    if path.exists() and json.dumps(json.loads(path.read_text()),sort_keys=True)==text:
        try:
            read_stats()
            return False
        except Exception:
            pass  # Retry a configuration left on disk by an interrupted start.
    candidate=ROOT/'candidate.json'
    atomic(candidate,next_config)
    try:
        subprocess.run([str(ROOT/'sing-box'),'check','-c',str(candidate)],check=True,capture_output=True,timeout=15)
    except Exception:
        candidate.unlink(missing_ok=True)
        raise
    old = path.read_bytes() if path.exists() else None
    os.replace(candidate,path)
    try:
        subprocess.run(['systemctl','restart','vvvion-connect.service'],check=True,capture_output=True,timeout=25)
        time.sleep(1)
        subprocess.run(['systemctl','is-active','--quiet','vvvion-connect.service'],check=True,timeout=5)
        read_stats()  # Fail installation if the binary lacks functional user statistics.
    except Exception:
        if old is not None:
            atomic(path, json.loads(old))
            subprocess.run(['systemctl','restart','vvvion-connect.service'],capture_output=True,timeout=25)
        else:
            path.unlink(missing_ok=True)
            subprocess.run(['systemctl','stop','vvvion-connect.service'],capture_output=True,timeout=25)
        raise
    return True

def run():
    settings=json.loads((ROOT/'settings.json').read_text())
    state_path=ROOT/'counters.json'
    state=json.loads(state_path.read_text()) if state_path.exists() else {'totals':{}}
    users=json.loads((ROOT/'users.json').read_text()) if (ROOT/'users.json').exists() else []
    last_ok=0
    last_route=None
    while True:
        route=None
        try:
            if (ROOT/'config.json').exists():
                generation=subprocess.check_output(['systemctl','show','-p','InvocationID','--value','vvvion-connect.service'],timeout=5).decode().strip()
                try:
                    raw = read_stats()
                except Exception:
                    raw = None  # Let apply repair a service whose stats endpoint is down.
                if raw is not None:
                    totals=collect(state,raw,users,generation)
                    atomic(state_path,state)
                    api(settings,'report',users=totals,reach='up')
            payload=api(settings,'pull')
            next_users=payload['users']
            route=payload.get('route') if isinstance(payload.get('route'), dict) else None
            last_route=route
            # Establish zero baselines before a newly enrolled account can send traffic.
            for user in next_users: state.setdefault('totals',{}).setdefault(user['userId'],{'upload':0,'download':0})
            atomic(state_path,state)
            api(settings,'report',users=[dict(userId=uid,**value) for uid,value in state['totals'].items()],reach='up')
            apply(settings,next_users,route)
            users=next_users
            atomic(ROOT/'users.json',users)
            applied=dict(ok=True,clients=len(users),agentRev=AGENT_REV)
            if isinstance(route, dict) and isinstance(route.get('rev'), int):
                applied['routeRev']=route['rev']
            api(settings,'applied',**applied)
            api(settings,'provisioned',uri=settings['uri'])
            last_ok=time.monotonic()
        except Exception as error:
            reason = type(error).__name__
            if isinstance(error, urllib.error.HTTPError):
                reason = f'HTTP {error.code}'
            elif isinstance(error, subprocess.CalledProcessError):
                reason = f'{Path(error.cmd[0]).name}, код {error.returncode}'
            print('Агент Connect: синхронизация прервана (' + reason + ')', flush=True)
            # Never report invented zeros and never log credentials/provider bodies.
            safe = 'Агент не смог синхронизировать клиентов или счётчики'
            if isinstance(error, ValueError) or (isinstance(error, subprocess.CalledProcessError) and error.cmd and Path(error.cmd[0]).name == 'sing-box'):
                safe = 'Конфиг не принят, предыдущий оставлен'
            try: api(settings,'report',reach='down',error=safe)
            except Exception: pass
            if isinstance(route, dict):
                try: api(settings,'applied',ok=False,clients=len(users),agentRev=AGENT_REV,routeRev=int(route.get('rev') or 0),error=safe)
                except Exception: pass
            if time.monotonic()-last_ok > 300:
                try:
                    apply(settings,[],last_route)
                    users=[]
                    atomic(ROOT/'users.json',users)
                except Exception: pass
        time.sleep(20)

if __name__=='__main__': run()
