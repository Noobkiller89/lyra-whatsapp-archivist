# -*- coding: utf-8 -*-
"""python transcribir.py <audio> -> imprime una línea JSON {"texto","dur","seg"}. faster-whisper small int8 (modelo en caché).
El audio se decodifica con ffmpeg (PyAV de este equipo falla al abrir archivos)."""
import os, sys, json, time, subprocess
os.environ.setdefault("HF_HUB_OFFLINE", "1")
try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass
import numpy as np
from faster_whisper import WhisperModel

t0 = time.time()
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", sys.argv[1], "-f", "s16le", "-ac", "1", "-ar", "16000", "-"],
                     capture_output=True, check=True).stdout
audio = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
m = WhisperModel("small", device="cpu", compute_type="int8", cpu_threads=4)
segs, info = m.transcribe(audio, language="es", vad_filter=True, beam_size=5)
texto = " ".join(s.text.strip() for s in segs).strip()
print(json.dumps({"texto": texto, "dur": round(len(audio) / 16000, 1), "seg": round(time.time() - t0, 1)}, ensure_ascii=False))
