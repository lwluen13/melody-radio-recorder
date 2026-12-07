"""Compare speech-to-text settings on short clips of a recorded day.
Usage: python tools/asr_test.py AUDIO.mp3 "00:58:10-00:58:50" "00:44:30-00:45:05" ...
Clip times are offsets from the start of the MP3 (= offsets from 10:00)."""
import json, subprocess, sys, time
import numpy as np
from faster_whisper import WhisperModel

PROMPT = json.load(open("config.json")).get("initial_prompt")

def secs(t):
    h, m, s = t.split(":"); return int(h) * 3600 + int(m) * 60 + float(s)

def clip(path, a, b):
    r = subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-ss", str(a), "-t", str(b - a),
                        "-i", path, "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], stdout=subprocess.PIPE)
    return np.frombuffer(r.stdout, dtype=np.float32)

CONFIGS = [
    ("A now: small, VAD on", "small", dict(vad_filter=True)),
    ("B small, VAD off", "small", dict(vad_filter=False)),
    ("C small, gentle VAD", "small", dict(vad_filter=True, vad_parameters=dict(threshold=0.25, min_silence_duration_ms=1500, speech_pad_ms=600))),
    ("D medium, gentle VAD", "medium", dict(vad_filter=True, vad_parameters=dict(threshold=0.25, min_silence_duration_ms=1500, speech_pad_ms=600))),
    ("E large-v3-turbo, gentle VAD", "large-v3-turbo", dict(vad_filter=True, vad_parameters=dict(threshold=0.25, min_silence_duration_ms=1500, speech_pad_ms=600))),
    ("F large-v3-turbo, VAD off", "large-v3-turbo", dict(vad_filter=False)),
]

def main():
    path, spans = sys.argv[1], sys.argv[2:]
    clips = []
    for sp in spans:
        a, b = (secs(x) for x in sp.split("-"))
        clips.append((sp, a, clip(path, a, b)))
    models = {}
    for name, size, kw in CONFIGS:
        if size not in models:
            t = time.time(); models[size] = WhisperModel(size, device="cpu", compute_type="int8")
            print(f"(loaded {size} in {time.time()-t:.0f}s)", flush=True)
        m = models[size]
        print(f"\n######## {name}", flush=True)
        total_audio = total_time = 0
        for sp, a, audio in clips:
            t = time.time()
            segs, _ = m.transcribe(audio, beam_size=5, condition_on_previous_text=False,
                                   initial_prompt=PROMPT, multilingual=True, **kw)
            out = " ".join(s.text.strip() for s in segs)
            dt = time.time() - t
            total_audio += len(audio) / 16000; total_time += dt
            print(f"--- {sp} ({dt:.0f}s)\n{out}", flush=True)
        print(f"SPEED: {total_time/total_audio*60:.1f} s of CPU per minute of audio "
              f"(about {total_time/total_audio*60:.0f} min for the full hour)", flush=True)

main()
