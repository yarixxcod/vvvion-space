import base64
import io
import json
import tempfile
import unittest
import wave
from pathlib import Path
from server import parse, normalize


def audio(seconds):
    stream=io.BytesIO()
    with wave.open(stream,'wb') as f:
        f.setnchannels(1); f.setsampwidth(2); f.setframerate(24000)
        f.writeframes(b'\0\0' * (seconds*24000))
    return stream.getvalue()

class TestVoiceInput(unittest.TestCase):
    def data(self, seconds=5, **kw):
        return json.dumps(dict(reference=base64.b64encode(audio(seconds)).decode(),text='Привет!',transcript='',consent=True)|kw).encode()
    def test_parse(self):
        self.assertEqual(parse(self.data())[1:],('wav','Привет!',''))
        for invalid in [dict(consent=False),dict(text=''),dict(text='a'*501),dict(reference='invalid')]:
            with self.assertRaises(ValueError): parse(self.data(**invalid))
    def test_normalize(self):
        with tempfile.TemporaryDirectory() as folder:
            result=Path(folder)/'ref.wav'
            normalize(audio(5),'wav',result)
            with wave.open(str(result)) as sample:
                self.assertEqual(sample.getnframes(),120000)
            for seconds in [2,31]:
                with self.assertRaises(ValueError): normalize(audio(seconds),'wav',result)

if __name__=='__main__':unittest.main()
