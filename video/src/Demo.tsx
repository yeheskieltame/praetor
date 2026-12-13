import { loadFont } from "@remotion/google-fonts/Inter";
import { springTiming, TransitionSeries, type TransitionPresentation } from "@remotion/transitions";
import { slide } from "@remotion/transitions/slide";
import { wipe } from "@remotion/transitions/wipe";
import { AbsoluteFill, Audio, Easing, Img, interpolate, OffthreadVideo, Sequence, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

import { FPS, PAD, SCENES, type Cam, type Shot } from "./scenes";
import timeline from "./timeline.json";

const { fontFamily } = loadFont("normal", { weights: ["500", "600", "700"], subsets: ["latin"] });

// the landing page's palette
const BG = "#F1ECEA", INK = "#1F2430", BLUE = "#2F7CF0", MUTED = "#938B90";
const W = 1920, H = 1080, M = 40; // frame, and the margin around the screen
const SW = W - M * 2, SH = H - M * 2;

type Word = { text: string; from: number; to: number };
const LINES = Object.fromEntries((timeline as { id: string; dur: number; words: Word[] }[]).map((s) => [s.id, s]));
export const sceneFrames = (id: string) => Math.ceil((LINES[id].dur + PAD) * FPS);
export const totalFrames = () => SCENES.reduce((n, s) => n + sceneFrames(s.id), 0) - 10 * (SCENES.length - 1);

const ease = Easing.bezier(0.45, 0, 0.2, 1);
function camAt(cam: Cam[], p: number) {
  const ps = cam.map((c) => c[0]);
  const pick = (k: 1 | 2 | 3) => (cam.length === 1 ? cam[0][k] : interpolate(p, ps, cam.map((c) => c[k]), { easing: ease, extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  return { z: pick(1), fx: pick(2), fy: pick(3) };
}

// one camera move over one recording or still; a short punch-in on every cut keeps the tempo up
function ShotView({ shot, frames }: { shot: Shot; frames: number }) {
  const f = useCurrentFrame();
  const { z, fx, fy } = camAt(shot.cam, f / frames);
  const punch = interpolate(f, [0, 7], [1.045, 1], { extrapolateRight: "clamp", easing: Easing.out(Easing.cubic) });
  const s = z * punch;
  // keep the focus point centred, without ever showing past the recording's edge
  const tx = Math.min(0, Math.max(SW - s * SW, SW / 2 - s * fx * SW));
  const ty = Math.min(0, Math.max(SH - s * SH, SH / 2 - s * fy * SH));
  const style: React.CSSProperties = { position: "absolute", left: 0, top: 0, width: SW, height: SH, objectFit: "cover", transformOrigin: "0 0", transform: `translate(${tx}px, ${ty}px) scale(${s})` };
  return shot.img ? (
    <Img src={staticFile(shot.img)} style={style} />
  ) : (
    <OffthreadVideo muted src={staticFile(`clips/${shot.clip}.mp4`)} trimBefore={Math.round((shot.from ?? 0) * FPS)} playbackRate={shot.rate ?? 1} style={style} />
  );
}

// the spoken words, a few at a time, each one popping in as it is said
function Captions({ id }: { id: string }) {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = f / fps - 0.1; // narration starts 3 frames in
  const words = LINES[id].words;
  // chunks of up to 5 words, broken after punctuation
  const chunks: Word[][] = [];
  let cur: Word[] = [];
  for (const w of words) {
    cur.push(w);
    if (cur.length >= 5 || /[.,?!]$/.test(w.text)) { chunks.push(cur); cur = []; }
  }
  if (cur.length) chunks.push(cur);
  const chunk = [...chunks].reverse().find((c) => c[0].from - 0.08 <= t) ?? chunks[0];
  if (t < chunk[0].from - 0.08) return null;
  return (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 74, display: "flex", justifyContent: "center", pointerEvents: "none" }}>
      <div style={{ display: "flex", gap: 14, padding: "16px 30px 18px", borderRadius: 22, background: "rgba(31,36,48,0.86)", boxShadow: "0 18px 50px rgba(31,36,48,0.35)", backdropFilter: "blur(10px)" }}>
        {chunk.map((w, i) => {
          const k = spring({ frame: Math.round((t - w.from + 0.08) * fps), fps, config: { damping: 14, stiffness: 220 } });
          const said = t >= w.from;
          return (
            <span key={i} style={{ fontSize: 52, fontWeight: 700, letterSpacing: "-0.02em", color: said && t < w.to + 0.25 ? "#9CC3FF" : "#fff", opacity: k, transform: `translateY(${(1 - k) * 18}px) scale(${0.9 + 0.1 * k})`, display: "inline-block" }}>
              {w.text}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function EndCard() {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const a = (d: number) => spring({ frame: f - d, fps, config: { damping: 15, stiffness: 160 } });
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", background: "rgba(18,20,27,0.55)", backdropFilter: "blur(8px)" }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 26 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 26, transform: `scale(${0.6 + 0.4 * a(2)})`, opacity: a(2) }}>
          <Img src={staticFile("img/praetor-mark.png")} style={{ width: 120, height: 120, filter: "brightness(0) invert(1)" }} />
          <span style={{ fontSize: 132, fontWeight: 700, letterSpacing: "-0.045em", color: "#fff" }}>Praetor</span>
        </div>
        <div style={{ fontSize: 58, fontWeight: 500, letterSpacing: "-0.03em", color: "#C9CCD6", opacity: a(18), transform: `translateY(${(1 - a(18)) * 30}px)` }}>Trade the world, from Cardano.</div>
        <div style={{ display: "flex", gap: 16, marginTop: 18, opacity: a(34), transform: `translateY(${(1 - a(34)) * 30}px)` }}>
          <span style={{ fontSize: 34, fontWeight: 600, color: INK, background: "#fff", padding: "14px 30px", borderRadius: 16 }}>praetor-fi.vercel.app</span>
          <span style={{ fontSize: 34, fontWeight: 600, color: "#fff", padding: "14px 30px", borderRadius: 16, boxShadow: "inset 0 0 0 2px rgba(255,255,255,0.35)" }}>Live on preprod</span>
        </div>
      </div>
    </AbsoluteFill>
  );
}

function SceneView({ id }: { id: string }) {
  const scene = SCENES.find((s) => s.id === id)!;
  const len = sceneFrames(id);
  // shot times are authored for the scene's planned length; stretch them to the narration we have
  const k = len / FPS / scene.shots[scene.shots.length - 1].end;
  return (
    <AbsoluteFill style={{ background: BG, fontFamily }}>
      <div style={{ position: "absolute", left: M, top: M, width: SW, height: SH, borderRadius: 30, overflow: "hidden", background: "#fff", boxShadow: "0 30px 80px rgba(31,36,48,0.18)" }}>
        {scene.shots.map((shot, i) => {
          const from = Math.round(shot.start * k * FPS);
          const to = i === scene.shots.length - 1 ? len : Math.round(shot.end * k * FPS);
          return (
            <Sequence key={i} from={from} durationInFrames={Math.max(1, to - from)} layout="none">
              <ShotView shot={shot} frames={to - from} />
            </Sequence>
          );
        })}
        {id === "s8-cta" && <EndCard />}
      </div>
      {scene.captions !== false && <Captions id={id} />}
      <Sequence from={3} layout="none">
        <Audio src={staticFile(`vo/${id}.mp3`)} />
      </Sequence>
    </AbsoluteFill>
  );
}

// fast, varied transitions between scenes
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const PRESENTATIONS: TransitionPresentation<any>[] = [slide({ direction: "from-right" }), wipe({ direction: "from-bottom-right" }), slide({ direction: "from-bottom" }), wipe({ direction: "from-left" }), slide({ direction: "from-right" }), wipe({ direction: "from-top-left" }), slide({ direction: "from-bottom" })];

export function Demo() {
  return (
    <AbsoluteFill style={{ background: BG, fontFamily, color: INK }}>
      <TransitionSeries>
        {SCENES.flatMap((s, i) => [
          <TransitionSeries.Sequence key={s.id} durationInFrames={sceneFrames(s.id)}>
            <SceneView id={s.id} />
          </TransitionSeries.Sequence>,
          ...(i < SCENES.length - 1
            ? [<TransitionSeries.Transition key={`t${i}`} presentation={PRESENTATIONS[i % PRESENTATIONS.length]} timing={springTiming({ config: { damping: 200 }, durationInFrames: 10, durationRestThreshold: 0.001 })} />]
            : []),
        ])}
      </TransitionSeries>
    </AbsoluteFill>
  );
}

export { BLUE, MUTED, W, H };
