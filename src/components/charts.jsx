import { useState } from 'preact/hooks';
import { money } from '../lib/format.js';

/** Labelled horizontal bars — one hue, value and share written out. */
export function Split({ rows, total, format }) {
  return (
    <ul class="split">
      {rows.map(([label, v]) => {
        const pct = total ? (v / total) * 100 : 0;
        return (
          <li key={label}>
            <span class="split-label">{label}</span>
            <span class="split-track">
              <i style={{ width: `${Math.max(pct, v ? 1 : 0)}%` }} />
            </span>
            <span class="split-val">
              {format(v)} <em>{Math.round(pct)}%</em>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Single-series column chart with a hover/tap readout. */
export function Bars({ data }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(...data.map((d) => d.value), 1);
  const peak = data.reduce((a, b) => (b.value > a.value ? b : a), data[0]);
  const shown = hover ?? peak;
  const every = Math.ceil(data.length / 12);
  return (
    <div class="bars-wrap">
      <p class="bars-readout">
        <b>{shown.label}</b> {money(shown.value)} <span class="muted">· {shown.sub}</span>
        {hover == null && <span class="muted"> · busiest</span>}
      </p>
      <div class="bars" onMouseLeave={() => setHover(null)}>
        {data.map((d, i) => (
          <button
            key={d.key}
            class={`bar ${hover?.key === d.key ? 'on' : ''}`}
            onMouseEnter={() => setHover(d)}
            onFocus={() => setHover(d)}
            onClick={() => setHover(d)}
            aria-label={`${d.label}: ${money(d.value)}, ${d.sub}`}
          >
            <i style={{ height: `${(d.value / max) * 100}%` }} />
            <span>{i % every === 0 ? d.label : ''}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
