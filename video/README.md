# Praetor demo video

A 58-second demo of Praetor, made with [Remotion](https://www.remotion.dev): real screen recordings of the live app,
a camera that zooms to what matters, captions word by word, and narration.

```bash
npm install
npm run studio        # preview and edit
npm run render        # out/praetor-demo.mp4
```

## How it's made

1. **Narration.** `script.json` holds the eight lines. Each line is spoken by Qwen3-TTS VoiceDesign
   (`mlx-community/Qwen3-TTS-12Hz-1.7B-VoiceDesign-bf16`, run locally) with `scripts/voice_qwen.py`, seed 5 and
   the same instruct for every line: "An energetic female voice-over for a modern fintech commercial. Friendly,
   punchy and inspiring, medium pitch, fast but very clear." The clips are trimmed and loudness-normalised into
   `public/vo/`. "Praetor" is written "Preetor" there so it is said right; captions show the real spelling.
2. **Word timings.** `whisper-cli` transcribed each line back into `data/w-*.json`, which checks the words were
   all said, and `npm run timeline` aligns the captions to those times in `src/timeline.json`.
3. **Screen recordings.** `capture/rec.mjs` drives Chrome against https://praetor-fi.vercel.app with a visible
   cursor, records the screen at up to 60 fps and writes `public/clips/<scene>.mp4`. The steps for each recording
   are in `capture/scenes.mjs`. The landing scenes are 1920x1080; the app scenes are recorded at 2x
   (`W=1440 H=810 DPR=2`) so the zooms stay sharp.

   ```bash
   for s in hero problem markets why security cta; do node capture/rec.mjs $s public/clips/$s.mp4; done
   for s in trade pool liq; do W=1440 H=810 DPR=2 node capture/rec.mjs $s public/clips/$s.mp4; done
   ```
4. **Edit.** `src/scenes.ts` says which recording plays under each line and where the camera goes;
   `src/Demo.tsx` draws it.
