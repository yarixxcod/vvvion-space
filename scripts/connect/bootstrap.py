#!/usr/bin/env python3
"""Detached installer. Source and Go toolchain are pinned."""
import ipaddress, json, os, platform, secrets, subprocess, tarfile, urllib.request, hashlib, shutil
from urllib.parse import quote, urlencode
from pathlib import Path
from agent import ROOT, api, atomic

GO_VERSION='1.26.11'
GO_SHA={'amd64':'9849f4e04ee35303714e34fbc3ac8ab44ea3e448a95aa182f91e3b9b79c710ec','arm64':'6c2f29b458b5add0835f18b776f69c8881a6d88428f1484a6da55755e620757e'}
SING_VERSION='v1.14.6'

def config(plan, private_key='', obfs_password=''):
    tls={'enabled':True,'server_name':plan['sni']}
    if plan['tls']=='reality':
        tls['reality']={'enabled':True,'handshake':{'server':plan['handshake'],'server_port':plan['handshakePort']},'private_key':private_key,'short_id':[plan['shortId']]}
    else: tls.update(certificate_path=plan['certPath'],key_path=plan['keyPath'])
    if plan['protocol']=='hy2': tls['alpn']=['h3']
    inbound={'type':'vless' if plan['protocol']=='vless' else 'hysteria2','tag':'connect-in','listen':'::','listen_port':plan['port'],'users':[],'tls':tls}
    obfs = plan.get('obfs', 'none')
    if plan['protocol'] == 'hy2' and obfs in ('salamander', 'gecko'):
        if not obfs_password:
            raise ValueError('Missing HY2 obfuscation password')
        inbound['obfs'] = {'type': obfs, 'password': obfs_password}
    return {'log':{'level':'warn','timestamp':True},'inbounds':[inbound],'outbounds':[{'type':'direct','tag':'direct'}],'experimental':{'v2ray_api':{'listen':'127.0.0.1:10085','stats':{'enabled':True,'users':[]}}}}

def prepare_certificate(plan, root=ROOT):
    """Generate a node-specific certificate and return the official HY2 DER pin."""
    if plan['tls'] == 'reality':
        return ''
    try:
        ipaddress.ip_address(plan['sni'])
        san_type, name_flag = 'IP', '-checkip'
    except ValueError:
        san_type, name_flag = 'DNS', '-checkhost'
    if plan['tls'] == 'pinned':
        plan['certPath'] = str(root / 'node.crt')
        plan['keyPath'] = str(root / 'node.key')
        subprocess.run([
            'openssl', 'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
            '-nodes', '-sha256', '-days', '825', '-subj', '/CN=VVVion Connect',
            '-addext', f"subjectAltName={san_type}:{plan['sni']}",
            '-addext', 'extendedKeyUsage=serverAuth', '-addext', 'basicConstraints=critical,CA:FALSE',
            '-keyout', plan['keyPath'], '-out', plan['certPath'],
        ], check=True, capture_output=True, timeout=15)
        Path(plan['keyPath']).chmod(0o600)
    cert = ['openssl', 'x509', '-in', plan['certPath']]
    checked = subprocess.run([*cert, name_flag, plan['sni'], '-noout'],
                             capture_output=True, text=True, timeout=10)
    if checked.returncode or 'does match certificate' not in checked.stdout:
        raise ValueError('TLS certificate name mismatch')
    subprocess.run([*cert, '-checkend', '0', '-noout'], check=True, capture_output=True, timeout=10)
    cert_key = subprocess.check_output([*cert, '-pubkey', '-noout'], timeout=10)
    file_key = subprocess.check_output(['openssl', 'pkey', '-in', plan['keyPath'],
                                       '-passin', 'pass:', '-pubout'], timeout=10, stderr=subprocess.PIPE)
    if cert_key != file_key:
        raise ValueError('TLS certificate and key do not match')
    if plan['tls'] == 'pinned':
        der = subprocess.check_output([*cert, '-outform', 'DER'], timeout=10)
        return hashlib.sha256(der).hexdigest()
    return ''

def subscription_uri(plan, public_key='', obfs_password='', certificate_pin=''):
    host = plan['host']
    if ':' in host:
        host = '[' + host + ']'
    query = {'sni': plan['sni']}
    if plan['protocol'] == 'vless':
        query.update(type='tcp', security=plan['tls']=='reality' and 'reality' or 'tls',
                     flow='xtls-rprx-vision', fp='chrome')
        if public_key:
            query.update(pbk=public_key, sid=plan['shortId'])
    else:
        query['alpn'] = 'h3'
        obfs = plan.get('obfs', 'none')
        if obfs in ('gecko', 'salamander'):
            if not obfs_password:
                raise ValueError('Missing HY2 obfuscation password')
            query.update({'obfs': obfs, 'obfs-password': obfs_password})
        if plan['tls'] == 'pinned':
            if not certificate_pin:
                raise ValueError('Missing HY2 certificate pin')
            # The official client skips CA validation but still enforces this exact certificate pin.
            query.update(insecure='1', pinSHA256=certificate_pin)
    scheme = plan['protocol']
    return f"{scheme}://{{secret}}@{host}:{plan['port']}?{urlencode(query)}#{quote(plan['name'], safe='')}"

class CertificateError(Exception):
    pass

def archive_members(tar):
    for member in tar.getmembers():
        parts = Path(member.name).parts
        if not parts or parts[0] != 'go' or '..' in parts or not (member.isdir() or member.isfile()):
            raise ValueError('Invalid Go archive member')
        yield member

def install():
    settings=json.loads((ROOT/'settings.json').read_text());plan=settings['plan']
    def phase(note):
        atomic(ROOT/'install-status.json',{'phase':note})
        print(note, flush=True)
        try: api(settings,'installation',phase=note)
        except Exception as error: print('Панель временно недоступна: '+type(error).__name__, flush=True)
    try:
        phase('Устанавливаем зависимости')
        env=dict(os.environ,DEBIAN_FRONTEND='noninteractive')
        phase('APT: обновляем списки пакетов')
        subprocess.run(['apt-get','update'],check=True,timeout=300,env=env)
        phase('APT: устанавливаем OpenSSL и Python gRPC')
        subprocess.run(['apt-get','install','-y','--no-install-recommends','python3-grpcio','ca-certificates','openssl'],check=True,timeout=600,env=env)
        phase('Проверяем сертификат TLS')
        try:
            certificate_pin = prepare_certificate(plan)
        except (ValueError, OSError, subprocess.SubprocessError) as error:
            print('Проверка TLS: '+(str(error) if isinstance(error, ValueError) else type(error).__name__), flush=True)
            raise CertificateError from None
        phase('Собираем sing-box со счётчиками пользователей')
        arch={'x86_64':'amd64','aarch64':'arm64'}.get(platform.machine())
        if not arch: raise ValueError('Поддерживаются только x86_64 и aarch64')
        archive=ROOT/'go.tar.gz'
        with urllib.request.urlopen('https://go.dev/dl/go'+GO_VERSION+'.linux-'+arch+'.tar.gz',timeout=120) as src, open(archive,'wb') as out: shutil.copyfileobj(src,out)
        if hashlib.sha256(archive.read_bytes()).hexdigest()!=GO_SHA[arch]: raise ValueError('Go checksum mismatch')
        phase('Распаковываем проверенный архив Go')
        with tarfile.open(archive) as tar:
            tar.extractall(ROOT, members=list(archive_members(tar)))
        phase('Go: собираем sing-box '+SING_VERSION)
        archive.unlink()
        env=dict(os.environ,GOBIN=str(ROOT),GOMAXPROCS='2',GOMEMLIMIT='512MiB',GOTOOLCHAIN='local',CGO_ENABLED='0',GOSUMDB='sum.golang.org',GOPATH=str(ROOT/'build'),GOCACHE=str(ROOT/'build-cache'))
        subprocess.run([str(ROOT/'go/bin/go'),'install','-p','1','-tags','with_quic,with_utls,with_v2ray_api','github.com/sagernet/sing-box/cmd/sing-box@'+SING_VERSION],check=True,timeout=1800,env=env)
        for build_dir in ['go','build','build-cache']: shutil.rmtree(ROOT/build_dir)
        private,public='',''
        if plan['tls']=='reality':
            keys=subprocess.check_output([str(ROOT/'sing-box'),'generate','reality-keypair'],text=True,timeout=10)
            rows=dict(line.split(': ',1) for line in keys.strip().splitlines())
            private,public=rows['PrivateKey'],rows['PublicKey']
        phase('Проверяем конфигурацию и запускаем службы')
        obfs_password = secrets.token_urlsafe(32) if plan.get('obfs') in ('salamander', 'gecko') else ''
        atomic(ROOT/'base.json', config(plan, private, obfs_password))
        settings['uri'] = subscription_uri(plan, public, obfs_password, certificate_pin)
        atomic(ROOT/'settings.json',settings)
        # Check features, TLS certificate, keys and syntax before opening the listener.
        subprocess.run([str(ROOT/'sing-box'),'check','-c',str(ROOT/'base.json')],check=True,timeout=15)
        unit='''[Unit]
Description=VVVion Connect sing-box
After=network-online.target
Wants=network-online.target
[Service]
ExecStart=/opt/vvvion-connect/sing-box run -c /opt/vvvion-connect/config.json
Restart=on-failure
RestartSec=3
UMask=0077
LimitNOFILE=1048576
[Install]
WantedBy=multi-user.target
'''
        agent='''[Unit]
Description=VVVion Connect subscription agent
After=network-online.target
Wants=network-online.target
[Service]
ExecStart=/usr/bin/python3 /opt/vvvion-connect/agent.py
Restart=always
RestartSec=5
UMask=0077
[Install]
WantedBy=multi-user.target
'''
        Path('/etc/systemd/system/vvvion-connect.service').write_text(unit)
        Path('/etc/systemd/system/vvvion-connect-agent.service').write_text(agent)
        subprocess.run(['systemctl','daemon-reload'],check=True,timeout=20)
        subprocess.run(['systemctl','enable','vvvion-connect.service','vvvion-connect-agent.service'],check=True,timeout=20)
        # Only open the requested data port if UFW is already active. Never reset a firewall.
        ufw=shutil.which('ufw')
        if ufw and 'Status: active' in subprocess.check_output([ufw,'status'],text=True,timeout=10):
            subprocess.run([ufw,'allow',str(plan['port'])+('/udp' if plan['protocol']=='hy2' else '/tcp')],check=True,timeout=20)
        subprocess.run(['systemctl','start','vvvion-connect-agent.service'],check=True,timeout=20)
        phase('Ожидаем первый отчёт агента')
    except Exception as error:
        note = 'Ошибка TLS: проверьте SNI, срок сертификата и пути на VPS' if isinstance(error, CertificateError) else 'Ошибка установки: проверьте журнал службы на VPS'
        if isinstance(error, (subprocess.CalledProcessError, subprocess.TimeoutExpired)):
            program = Path(error.cmd[0]).name
            detail = f'код {error.returncode}' if isinstance(error, subprocess.CalledProcessError) else 'превышено время ожидания'
            print(f'Ошибка команды {program}: {detail}', flush=True)
        elif not isinstance(error, CertificateError):
            print(f'{type(error).__name__}: {error}', flush=True)
        phase(note)
        raise RuntimeError('Connect installation failed; inspect local systemd journal') from None

if __name__=='__main__': install()
