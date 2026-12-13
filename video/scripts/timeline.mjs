// Builds src/timeline.json: each scene's narration length and every caption word's start and end,
// aligning the on-screen wording (Praetor, S&P 500, UTxO) to whisper's word timings of the voiceover.
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const here = new URL("..", import.meta.url).pathname;
const CAPTIONS = {
  "s1-hook": "Coffee is priced in New York. The farmer who grows it can't lock in that price. And on Cardano, you can't even trade it.",
  "s2-intro": "This is Praetor. Go long or short on coffee, cocoa, gold, oil and the S&P 500. Pay in a stablecoin. Settle on Cardano.",
  "s3-trade": "Pick a market, set your margin and leverage, and see your liquidation price, your max payout and every fee before you sign.",
  "s4-pool": "One shared pool takes the other side of every trade. Liquidity providers earn the fees, the borrow fee, and whatever traders lose.",
  "s5-agent": "When a trade runs out of margin, anyone can liquidate it and earn the fee. Even your AI agent. Add one URL, sign in with your wallet, and it keeps watch for you.",
  "s6-cardano": "Why Cardano? Because the chain keeps the promises. Every trade is its own UTxO, with its payout locked inside, and a signed price expires after two minutes.",
  "s7-security": "We attacked it first, with Pashov's and Cloudflare's open-source security tools, and fixed what they found.",
  "s8-cta": "So, Praetor. Trade the world, from Cardano. Live on preprod today.",
};
const norm = (w) => w.toLowerCase().replace(/[^a-z0-9]/g, "");
const scenes = Object.entries(CAPTIONS).map(([id, text]) => {
  const dur = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", `${here}public/vo/${id}.mp3`]));
  // whisper tokens -> words with times (a token starting with a space starts a new word)
  const toks = JSON.parse(readFileSync(`${here}data/w-${id}.json`, "utf8")).transcription;
  const heard = [];
  for (const t of toks) {
    const raw = t.text; if (!norm(raw)) continue;
    const from = t.offsets.from / 1000, to = t.offsets.to / 1000;
    if (raw.startsWith(" ") || !heard.length) heard.push({ w: norm(raw), from, to });
    else { const last = heard[heard.length - 1]; last.w += norm(raw); last.to = to; }
  }
  const shown = text.split(/\s+/).map((w) => ({ text: w, n: norm(w) }));
  // align by LCS on normalised words; unmatched words get times interpolated between neighbours
  const A = shown.map((s) => s.n), Bw = heard.map((h) => h.w);
  const L = Array.from({ length: A.length + 1 }, () => new Array(Bw.length + 1).fill(0));
  for (let i = A.length - 1; i >= 0; i--) for (let j = Bw.length - 1; j >= 0; j--) L[i][j] = A[i] === Bw[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const match = new Array(A.length).fill(-1);
  for (let i = 0, j = 0; i < A.length && j < Bw.length; ) { if (A[i] === Bw[j]) { match[i] = j; i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
  const words = shown.map((s, i) => ({ text: s.text, from: match[i] >= 0 ? heard[match[i]].from : null, to: match[i] >= 0 ? heard[match[i]].to : null }));
  const first = heard[0]?.from ?? 0, last = heard.at(-1)?.to ?? dur;
  for (let i = 0; i < words.length; i++) {
    if (words[i].from !== null) continue;
    let a = i - 1; while (a >= 0 && words[a].from === null) a--;
    let b = i + 1; while (b < words.length && words[b].from === null) b++;
    const t0 = a >= 0 ? words[a].to : first, t1 = b < words.length ? words[b].from : last, k = b - a;
    for (let m = a + 1; m < b; m++) { words[m].from = t0 + ((t1 - t0) * (m - a - 1)) / (k - 1); words[m].to = t0 + ((t1 - t0) * (m - a)) / (k - 1); }
    i = b - 1;
  }
  const matched = match.filter((m) => m >= 0).length;
  console.log(`${id}: ${dur.toFixed(2)}s, ${matched}/${words.length} words timed by whisper`);
  return { id, dur, words };
});
writeFileSync(`${here}src/timeline.json`, JSON.stringify(scenes, null, 1));
