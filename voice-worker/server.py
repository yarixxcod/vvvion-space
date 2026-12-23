"""Private Qwen3-TTS inference worker. No user audio/text persistence or outbound provider calls."""
import base64
import hmac
import io
import json
import os
import subprocess
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

MAX_AUDIO = 4 * 1024 * 1024
MAX_BODY = ((MAX_AUDIO + 2) // 3) * 4 + 16384
MODEL = 'Qwen/Qwen3-TTS-12Hz-0.6B-Base'
LOCK = threading.Lock()


def parse(raw):
    data = json.loads(raw)
    text, transcript = data.get('text'), data.get('transcript')
    if data.get('consent') is not True or not isinstance(text, str) or not 0 < len(text.strip()) <= 500 or not isinstance(transcript, str) or len(transcript) > 1000:
        raise ValueError('invalid input')
    audio = base64.b64decode(data['reference'], validate=True)
    if not 0 < len(audio) <= MAX_AUDIO:
        raise ValueError('invalid size')
    if audio[:4] == b'RIFF' and audio[8:12] == b'WAVE':
        fmt = 'wav'
    elif audio[:4] == b'OggS':
        fmt = 'ogg'
    elif audio[:3] == b'ID3' or (len(audio) >= 2 and audio[0] == 255 and audio[1] & 224 == 224):
        fmt = 'mp3'
    else:
        raise ValueError('invalid audio')
    return audio, fmt, text.strip(), transcript.strip()


def normalize(audio, fmt, path):
    # Explicit demuxer, never arbitrary URLs/playlists, stop after 31 seconds.
    args = ['ffmpeg', '-nostdin', '-hide_banner', '-loglevel', 'error', '-protocol_whitelist', 'pipe,file', '-f', fmt, '-i', 'pipe:0', '-t', '31', '-vn', '-sn', '-dn', '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le', '-y', str(path)]
    subprocess.run(args, input=audio, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True, timeout=15)
    import wave
    with wave.open(str(path), 'rb') as f:
        duration = f.getnframes() / f.getframerate()
    if not 3 <= duration <= 30:
        raise ValueError('invalid duration')


def synthesize(model, audio, fmt, text, transcript):
    import soundfile as sf
    with tempfile.TemporaryDirectory(prefix='vvvoice-') as directory:
        path = Path(directory) / 'reference.wav'
        normalize(audio, fmt, path)
        # No generative model is downloaded at request time: model is loaded at startup.
        kwargs = dict(text=text, language='Auto', ref_audio=str(path), x_vector_only_mode=not bool(transcript), max_new_tokens=1536)
        if transcript:
            kwargs['ref_text'] = transcript
        wavs, rate = model.generate_voice_clone(**kwargs)
        pcm = io.BytesIO()
        sf.write(pcm, wavs[0], rate, format='WAV', subtype='PCM_16')
        out = subprocess.run(['ffmpeg', '-nostdin', '-hide_banner', '-loglevel', 'error', '-f', 'wav', '-i', 'pipe:0', '-vn', '-ac', '1', '-c:a', 'libopus', '-b:a', '64k', '-metadata', 'comment=AI-generated voice', '-f', 'ogg', 'pipe:1'], input=pcm.getvalue(), capture_output=True, check=True, timeout=20).stdout
        if not out.startswith(b'OggS') or b'OpusHead' not in out or len(out)>8*1024*1024:
            raise RuntimeError('bad output')
        return out


class InferenceServer(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 8


class Handler(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        self.connection.settimeout(20)

    def log_message(self, *_args):
        pass  # no reference, text, token, or request path logging

    def reply(self, status, body=b'', kind='application/json'):
        self.send_response(status)
        self.send_header('Content-Type', kind)
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        if body:
            try: self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError, TimeoutError): pass

    def do_POST(self):
        if self.path != '/synthesize':
            return self.reply(404)
        if not hmac.compare_digest(self.headers.get('Authorization', '').encode(), ('Bearer '+self.server.token).encode()):
            return self.reply(401)
        if self.headers.get('Content-Type') != 'application/json' or self.headers.get('Transfer-Encoding'):
            return self.reply(400)
        try:
            n = int(self.headers.get('Content-Length', '0'))
            if not 0 < n <= MAX_BODY:
                return self.reply(413)
        except ValueError:
            return self.reply(400)
        if not LOCK.acquire(blocking=False):
            return self.reply(429)
        try:
            try:
                raw = self.rfile.read(n)
                if len(raw) != n: raise ValueError('incomplete')
                data = parse(raw)
            except (ValueError, KeyError, TypeError, AttributeError, TimeoutError):
                return self.reply(400)
            try:
                result = synthesize(self.server.model, *data)
            except (ValueError, subprocess.CalledProcessError, subprocess.TimeoutExpired):
                return self.reply(400)
            except Exception:
                return self.reply(503)
            self.reply(200, result, 'audio/ogg')
        finally:
            LOCK.release()


def main():
    token = os.environ.get('VVVION_VOICE_WORKER_TOKEN', '')
    if len(token) < 32: raise SystemExit('Set a private token of at least 32 characters')
    import torch
    from qwen_tts import Qwen3TTSModel
    if not torch.cuda.is_available(): raise SystemExit('A CUDA GPU is required; do not run on Oracle AMD Micro')
    model = Qwen3TTSModel.from_pretrained(os.environ.get('VVVION_QWEN_MODEL', MODEL), device_map='cuda:0', dtype=torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16, attn_implementation='sdpa')
    srv = InferenceServer(('127.0.0.1', int(os.environ.get('VOICE_PORT', '8791'))), Handler)
    srv.token, srv.model = token, model
    print('VVVION_VOICE_WORKER_READY', flush=True)
    srv.serve_forever()


if __name__ == '__main__': main()
