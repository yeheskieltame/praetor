# Praetor demo video

A 58-second demo of Praetor, made with [Remotion](https://www.remotion.dev): real screen recordings of the live app,
a camera that zooms to what matters, captions word by word, and narration.

```bash
npm install
npm run studio        # preview and edit
npm run render        # out/praetor-demo.mp4
```

## How it's made

1. **Narration.** `script.json` holds the eight lines. The narrator is a designed voice (OmniVoice voice design:
   "male, young adult, british accent, moderate pitch"), saved once as `voice/narrator.wav`; every line is spoken
   from that clip with `scripts/voice.py` (speed 1.0), so the voice is the same in every scene. "Praetor" is
   written "Preetor" there so it is said right; captions show the real spelling.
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
