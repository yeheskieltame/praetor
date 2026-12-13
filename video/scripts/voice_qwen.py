# Voice design with Qwen3-TTS VoiceDesign (Apache 2.0) through mlx_audio on the Apple GPU: the voice, tone and
# emotion come from a plain-language description. Used to make a pitch-style reference clip for Chatterbox.
# usage: <VoiceStudio venv python> scripts/voice_qwen.py job.json
#   job: {"items": [{"instruct": "confident young woman presenting a startup...", "text": "...", "out": "ref.wav", "seed": 7}]}
import json, sys, time
import mlx.core as mx, numpy as np, soundfile as sf
from mlx_audio.tts.utils import load_model
job = json.load(open(sys.argv[1]))
model = load_model(job.get("model", "mlx-community/Qwen3-TTS-12Hz-1.7B-VoiceDesign-bf16"))
for it in job["items"]:
    t = time.time(); mx.random.seed(it.get("seed", 7))
    parts = [np.array(r.audio) for r in model.generate(text=it["text"], instruct=it["instruct"], lang_code="english", verbose=False)]
    a = np.concatenate(parts); sf.write(it["out"], a, model.sample_rate)
    print(json.dumps({"out": it["out"].split("/")[-1], "seconds": round(len(a) / model.sample_rate, 2), "took": round(time.time() - t, 1)}), flush=True)
