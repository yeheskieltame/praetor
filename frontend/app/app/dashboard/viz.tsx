// Two figures the dashboard is built from: a tall segmented bar (one whole split into
// a few parts, share printed inside) and a meter (one ratio against its limit).

export type Part = { label: string; value: number; color: string; ink?: "light" | "dark" };

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** One whole split into parts. Shares print inside a block only when they fit. */
export function SplitBar(props: { parts: Part[]; name: string; format: (n: number) => string; minLabel?: number }) {
  const parts = props.parts.filter((p) => p.value > 0);
  const total = parts.reduce((a, p) => a + p.value, 0);
  const summary = parts.map((p) => `${p.label} ${props.format(p.value)} (${pct(p.value / total)})`).join(", ");
  if (!total) return <div className="split empty" role="img" aria-label={`${props.name}: nothing yet`} />;
  return (
    <div className="split" role="img" aria-label={`${props.name}: ${summary}`}>
      {parts.map((p) => {
        const share = p.value / total;
        return (
          <span key={p.label} className={`split-part ${p.ink ?? "light"}`} style={{ flexGrow: p.value, background: p.color }} title={`${p.label}: ${props.format(p.value)} (${pct(share)})`}>
            {share >= (props.minLabel ?? 0.1) && <span className="split-label">{pct(share)}</span>}
          </span>
        );
      })}
    </div>
  );
}

export type Tone = "ok" | "warn" | "risk";

/** One ratio (0..1) against its limit; the fill carries the severity. */
export function Meter(props: { value: number; tone?: Tone; name: string }) {
  const v = Math.max(0, Math.min(1, props.value));
  return (
    <div className={`meter ${props.tone ?? "ok"}`} role="meter" aria-label={props.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)} title={`${props.name}: ${pct(v)}`}>
      <span style={{ width: `${Math.max(v * 100, v > 0 ? 3 : 0)}%` }} />
    </div>
  );
}

/** One whole as a ring: each part an arc with a small gap, the total in the middle. */
export function Donut(props: { parts: Part[]; name: string; format: (n: number) => string; center: string; caption: string }) {
  const parts = props.parts.filter((p) => p.value > 0);
  const total = parts.reduce((a, p) => a + p.value, 0);
  const R = 84, C = 2 * Math.PI * R, GAP = parts.length > 1 ? 3 : 0;
  let at = 0;
  return (
    <div className="donut" role="img" aria-label={`${props.name}: ${parts.map((p) => `${p.label} ${props.format(p.value)} (${pct(p.value / total)})`).join(", ")}`}>
      <svg viewBox="0 0 200 200" aria-hidden>
        <circle cx="100" cy="100" r={R} fill="none" stroke="var(--track)" strokeWidth="22" />
        {total > 0 &&
          parts.map((p) => {
            const len = (p.value / total) * C;
            const seg = (
              <circle key={p.label} cx="100" cy="100" r={R} fill="none" stroke={p.color} strokeWidth="22"
                strokeDasharray={`${Math.max(0.5, len - GAP)} ${C}`} strokeDashoffset={-at} transform="rotate(-90 100 100)" className="donut-seg">
                <title>{`${p.label}: ${props.format(p.value)} (${pct(p.value / total)})`}</title>
              </circle>
            );
            at += len;
            return seg;
          })}
      </svg>
      <div className="donut-center"><strong>{props.center}</strong><span>{props.caption}</span></div>
    </div>
  );
}
