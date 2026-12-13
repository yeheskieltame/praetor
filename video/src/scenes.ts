// What the camera shows while each line of narration plays. Times are seconds within the scene.
// A shot plays a screen recording (or a still) from `from` seconds of the clip at `rate`, and the camera
// moves through `cam` keyframes: [progress 0..1, zoom, focus x 0..1, focus y 0..1].
export type Cam = [number, number, number, number];
export type Shot = { start: number; end: number; clip?: string; img?: string; from?: number; rate?: number; cam: Cam[] };
export type Scene = { id: string; shots: Shot[]; captions?: boolean };

export const SCENES: Scene[] = [
  {
    id: "s1-hook",
    shots: [
      { start: 0, end: 2.4, img: "img/paint-farmer.webp", cam: [[0, 1.08, 0.5, 0.45], [1, 1.24, 0.56, 0.42]] },
      { start: 2.4, end: 6.1, clip: "problem", from: 2.2, rate: 1, cam: [[0, 1.02, 0.48, 0.45], [1, 1.22, 0.5, 0.56]] },
      { start: 6.1, end: 9.42, clip: "problem", from: 7.0, rate: 0.35, cam: [[0, 1.3, 0.32, 0.34], [0.55, 1.9, 0.29, 0.3], [1, 2.0, 0.29, 0.28]] },
    ],
  },
  {
    id: "s2-intro",
    shots: [
      { start: 0, end: 2.2, clip: "hero", from: 4.2, rate: 1.4, cam: [[0, 1.0, 0.5, 0.5], [1, 1.1, 0.5, 0.42]] },
      { start: 2.2, end: 6.0, clip: "markets", from: 2.0, rate: 1.05, cam: [[0, 1.12, 0.5, 0.58], [1, 1.22, 0.5, 0.62]] },
      { start: 6.0, end: 10.14, clip: "markets", from: 6.8, rate: 0.62, cam: [[0, 1.15, 0.5, 0.5], [1, 1.38, 0.52, 0.48]] },
    ],
  },
  {
    id: "s3-trade",
    shots: [
      { start: 0, end: 4.22, clip: "trade", from: 0.8, rate: 1.97, cam: [[0, 1.15, 0.3, 0.48], [1, 1.3, 0.27, 0.5]] },
      // jumps past 7.2 to 7.6 s of the clip, where the chart still shows the previous market while coffee loads
      { start: 4.22, end: 6.07, clip: "trade", from: 7.65, rate: 1.25, cam: [[0, 1.35, 0.33, 0.3], [0.35, 1.4, 0.4, 0.32], [1, 1.8, 0.8, 0.52]] },
      { start: 6.07, end: 9.9, clip: "trade", from: 9.4, rate: 0.95, cam: [[0, 1.9, 0.82, 0.62], [0.45, 2.0, 0.82, 0.7], [1, 2.1, 0.82, 0.78]] },
    ],
  },
  {
    id: "s4-pool",
    shots: [
      { start: 0, end: 5.5, clip: "pool", from: 0.8, rate: 1.1, cam: [[0, 1.2, 0.45, 0.46], [1, 1.5, 0.42, 0.45]] },
      { start: 5.5, end: 10.54, clip: "pool", from: 7.0, rate: 1, cam: [[0, 1.6, 0.36, 0.47], [1, 1.75, 0.5, 0.46]] },
    ],
  },
  {
    id: "s5-agent",
    shots: [
      { start: 0, end: 4.9, clip: "liq", from: 0.4, rate: 0.85, cam: [[0, 1.4, 0.6, 0.55], [0.4, 2.2, 0.84, 0.54], [1, 2.3, 0.84, 0.55]] },
      { start: 4.9, end: 7.85, clip: "liq", from: 5.6, rate: 0.75, cam: [[0, 1.55, 0.62, 0.22], [1, 1.95, 0.8, 0.16]] },
      { start: 7.85, end: 12.42, img: "img/signin.webp", cam: [[0, 1.02, 0.5, 0.5], [1, 1.14, 0.5, 0.45]] },
    ],
  },
  {
    id: "s6-cardano",
    shots: [
      { start: 0, end: 3.6, clip: "why", from: 1.5, rate: 1, cam: [[0, 1.0, 0.5, 0.5], [1, 1.2, 0.38, 0.4]] },
      { start: 3.6, end: 8.6, clip: "why", from: 2.2, rate: 1, cam: [[0, 1.6, 0.36, 0.6], [1, 2.1, 0.35, 0.6]] },
      { start: 8.6, end: 12.5, clip: "why", from: 9.2, rate: 1, cam: [[0, 1.5, 0.45, 0.6], [1, 2.05, 0.33, 0.72]] },
    ],
  },
  {
    id: "s7-security",
    shots: [
      { start: 0, end: 2.2, clip: "security", from: 1.6, rate: 1, cam: [[0, 1.05, 0.45, 0.5], [1, 1.3, 0.5, 0.5]] },
      { start: 2.2, end: 5.0, clip: "security", from: 3.4, rate: 1, cam: [[0, 2.0, 0.58, 0.85], [1, 2.2, 0.6, 0.86]] },
      { start: 5.0, end: 8.82, clip: "security", from: 5.0, rate: 0.8, cam: [[0, 1.7, 0.66, 0.44], [1, 1.9, 0.66, 0.44]] },
    ],
  },
  { id: "s8-cta", captions: false, shots: [{ start: 0, end: 5.62, clip: "cta", from: 1.6, rate: 0.55, cam: [[0, 1.0, 0.5, 0.5], [1, 1.08, 0.5, 0.5]] }] },
];

export const FPS = 30;
export const PAD = 0.5; // seconds of air after each line
export const TRANSITION = 10; // frames two scenes overlap
