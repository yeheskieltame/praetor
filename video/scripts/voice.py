# Narration with the OmniVoice model that the VoiceStudio app installs, on the Apple GPU.
# usage: <VoiceStudio python> scripts/voice.py job.json
#   job items either design a voice from a description ({"instruct": "male, young adult, british accent", ...})
#   or speak in a voice from a reference clip ({"ref_audio": "voice/narrator.wav", "ref_text": "...", ...}).
# The narrator here was designed once ("male, young adult, british accent, moderate pitch", seed 21) and every
# line is spoken from that clip, so the voice stays the same across scenes. Design alone drifts between lines.
import json, os, sys, time
os.environ["HF_HUB_OFFLINE"] = "1"
sys.path.insert(0, os.path.expanduser("~/Library/Application Support/VoiceStudio/runtime/project"))
import soundfile as sf, torch
from omnivoice.models.omnivoice import OmniVoice
job = json.load(open(sys.argv[1]))
device = "mps" if torch.backends.mps.is_available() else "cpu"
model = OmniVoice.from_pretrained(os.path.expanduser("~/.local/share/bcc-voice/models/OmniVoice"), device_map=device, dtype=torch.float16 if device == "mps" else torch.float32)
for it in job["items"]:
    t = time.time(); torch.manual_seed(it.get("seed", 7))
    kw = {"instruct": it["instruct"]} if "instruct" in it else {"ref_audio": it["ref_audio"], "ref_text": it["ref_text"]}
    wav = model.generate(text=it["text"], language="en", speed=it.get("speed", 1.0), **kw)
    a = wav[0].float().cpu().numpy().squeeze(); sf.write(it["out"], a, model.sampling_rate)
    print(json.dumps({"out": os.path.basename(it["out"]), "seconds": round(len(a)/model.sampling_rate, 2), "took": round(time.time()-t, 1)}), flush=True)
