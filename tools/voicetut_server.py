"""
voicetut_server.py - سيرفر صغير على اللابتوب بيخلّي موقع ناطق يتكلم بصوت VoiceTut (المصري) بدل صوت المتصفح.

التشغيل (بنفس الـ venv اللي فيه VoiceTut و torch CUDA، من فولدر الريبو):
    python web/tools/voicetut_server.py            # http://127.0.0.1:5005/tts
    set NATIQ_SPEAKER=Ahmed & set NATIQ_TTS_STEPS=16 & python web/tools/voicetut_server.py
وبعدين في صفحة التطبيق: إعدادات الصوت -> مصدر الصوت -> VoiceTut على اللابتوب.

وكمان بيعرض الموقع نفسه: افتح http://127.0.0.1:5005/app.html (أسهل، ومفيش مشاكل CORS).

POST /tts  {"text": "...", "speaker": "Ahmed"}  ->  audio/wav   (speaker اختياري، الافتراضي Ahmed)
GET  /speakers  ->  أسماء الأصوات
بيسمع على 127.0.0.1 بس (مش متاح لأي حد على الشبكة).
"""
import hashlib, json, mimetypes, os, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.getenv('NATIQ_TTS_PORT', '5005'))
SPEAKER = os.getenv('NATIQ_SPEAKER', 'Ahmed')
STEPS = int(os.getenv('NATIQ_TTS_STEPS', '12'))
WEB_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))   # فولدر الموقع (web/)
TMP = os.path.join(tempfile.gettempdir(), 'natiq_web_tts')
os.makedirs(TMP, exist_ok=True)

import torch  # noqa: E402
from voicetut_tts import VoiceTutTTS  # noqa: E402

print('GPU:', torch.cuda.is_available(), torch.cuda.get_device_name(0) if torch.cuda.is_available() else '- CPU only (slow)')
print('loading VoiceTut ...')
tts = VoiceTutTTS.from_pretrained('mohammedaly22/VoiceTut-TTS')
tts.synthesize('أهلاً', speaker=SPEAKER, output=os.path.join(TMP, 'warmup.wav'), num_step=STEPS)
lock = threading.Lock()          # GPU واحد = طلب واحد في نفس الوقت


def synth(text, speaker=SPEAKER):
    path = os.path.join(TMP, hashlib.md5(f'{speaker}|{STEPS}|{text}'.encode()).hexdigest() + '.wav')
    if not os.path.exists(path):
        with lock:
            if not os.path.exists(path):
                t = time.perf_counter()
                tts.synthesize(text, speaker=speaker, output=path, num_step=STEPS)
                print(f'TTS {time.perf_counter() - t:.2f}s [{speaker}]: {text}')
    with open(path, 'rb') as f:
        return f.read()


def speaker_name(sp):
    """list_speakers() ممكن يرجّع نصوص أو كائنات Speaker: نطلع الاسم كنص."""
    if isinstance(sp, str):
        return sp
    if isinstance(sp, dict):
        sp = type('S', (), sp)
    for attr in ('name', 'speaker', 'speaker_name', 'id', 'speaker_id'):
        v = getattr(sp, attr, None)
        if isinstance(v, str) and v:
            return v
    import re
    m = re.search(r"name=['\"]([^'\"]+)", str(sp))
    return m.group(1) if m else str(sp)


class H(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Access-Control-Allow-Private-Network', 'true')   # Chrome: صفحة file:// أو localhost تانية

    def do_OPTIONS(self):
        self.send_response(204); self._cors(); self.end_headers()

    def _static(self):                   # بيعرض ملفات الموقع (index.html, app.html, js/...)
        rel = self.path.split('?')[0].lstrip('/') or 'index.html'
        f = os.path.realpath(os.path.join(WEB_DIR, rel))
        if not f.startswith(os.path.realpath(WEB_DIR) + os.sep) or not os.path.isfile(f):
            self.send_response(404); self._cors(); self.end_headers(); return
        with open(f, 'rb') as fh:
            data = fh.read()
        ct = mimetypes.guess_type(f)[0] or 'application/octet-stream'
        if ct.startswith('text/') or ct.endswith('javascript'):
            ct += '; charset=utf-8'
        self.send_response(200); self.send_header('Content-Type', ct); self.send_header('Content-Length', str(len(data)))
        self.end_headers(); self.wfile.write(data)

    def do_GET(self):                    # GET /speakers -> أسماء الأصوات المتاحة، غير كده ملفات الموقع
        if self.path.split('?')[0].rstrip('/') != '/speakers':
            return self._static()
        try:
            names = [speaker_name(sp) for sp in tts.list_speakers()]
            names = [n for n in dict.fromkeys(names) if n]          # بدون تكرار
            body = json.dumps({'default': SPEAKER, 'speakers': names or [SPEAKER]}, ensure_ascii=False).encode()
            self.send_response(200)
        except Exception as e:
            print('SPEAKERS ERROR:', repr(e))
            body = json.dumps({'default': SPEAKER, 'speakers': [SPEAKER], 'error': str(e)}, ensure_ascii=False).encode()
            self.send_response(200)
        self._cors(); self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.end_headers(); self.wfile.write(body)

    def do_POST(self):
        if self.path.rstrip('/') != '/tts':
            self.send_response(404); self._cors(); self.end_headers(); return
        try:
            n = int(self.headers.get('Content-Length', 0))
            body = json.loads(self.rfile.read(n) or b'{}')
            text = str(body.get('text', '')).strip()[:300]
            speaker = str(body.get('speaker') or SPEAKER).strip()
            if not text:
                raise ValueError('empty text')
            wav = synth(text, speaker)
            self.send_response(200); self._cors()
            self.send_header('Content-Type', 'audio/wav'); self.send_header('Content-Length', str(len(wav)))
            self.end_headers(); self.wfile.write(wav)
        except Exception as e:
            print('TTS ERROR:', repr(e))
            body = json.dumps({'error': str(e)}, ensure_ascii=False).encode()
            self.send_response(500); self._cors(); self.send_header('Content-Type', 'application/json')
            self.end_headers(); self.wfile.write(body)

    def log_message(self, *a):
        pass


if __name__ == '__main__':
    print(f'VoiceTut ready  (speaker {SPEAKER}, steps {STEPS})')
    print(f'>>> افتح الموقع من هنا:  http://127.0.0.1:{PORT}/app.html')
    print('>>> سيب الشباك ده مفتوح طول ما انت بتستخدم الصوت')
    if os.getenv('NATIQ_OPEN', '1') == '1':
        import webbrowser; webbrowser.open(f'http://127.0.0.1:{PORT}/app.html')
    ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()
