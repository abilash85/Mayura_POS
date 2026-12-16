import { useEffect, useMemo, useState } from 'preact/hooks';
import { rpc, errorText } from '../lib/api.js';
import { app, toast } from '../lib/app.js';
import { useStore } from '../lib/store.js';
import { money, num, date, addDays, shortDay, dayKey } from '../lib/format.js';
import { presetRange, monthName, nextMonth, PRESETS } from '../lib/range.js';
import { stock, loadStock, recipeFor, recipeCost } from '../lib/stock.js';
import { Split } from '../components/charts.jsx';
import { Segmented, Empty, Field } from '../components/ui.jsx';

const pct = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);
const signed = (v) => <span class={v < 0 ? 'txt-out' : 'txt-good'}>{money(v)}</span>;

export function Profit() {
  const [preset, setPreset] = useState('month');
  const [range, setRange] = useState(presetRange('month'));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const menu = useStore(app, (s) => s.items);
  const { items: stockItems, recipes } = useStore(stock);

  useEffect(() => {
    loadStock().catch(() => {});
  }, []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    rpc('profit_report', { p_from: range[0], p_to: range[1] })
      .then((r) => alive && setData(r))
      .catch((e) => toast(errorText(e), 'error'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [range[0], range[1]]);

  const pick = (p) => {
    setPreset(p);
    if (p !== 'custom') setRange(presetRange(p));
  };

  const t = data?.totals || {};
  const sales = num(t.total);
  const tax = num(t.tax);
  const revenue = sales - tax;
  const expenses = (data?.expenses || []).reduce((s, e) => s + num(e.a), 0);
  const profit = revenue - expenses;
  const foodCost = num(data?.stock_cost);

  // Profit for each day, or each month for long ranges.
  const periods = useMemo(() => {
    if (!data) return [];
    const firstDay = [...(data.daily || []), ...(data.exp_daily || [])].reduce((m, d) => (!m || d.d < m ? d.d : m), '');
    const from = preset === 'all' && firstDay ? firstDay : range[0];
    const span = Math.round((new Date(range[1]) - new Date(from)) / 86400000) + 1;
    const monthly = span > 62;
    const key = (d) => (monthly ? d.slice(0, 7) : d);
    const map = new Map();
    const get = (k) => map.get(k) || map.set(k, { s: 0, e: 0 }).get(k);
    for (const d of data.daily || []) get(key(d.d)).s += num(d.t);
    for (const d of data.exp_daily || []) get(key(d.d)).e += num(d.a);
    const out = [];
    if (monthly) {
      for (let k = from.slice(0, 7); k <= range[1].slice(0, 7) && out.length < 240; k = nextMonth(k)) out.push({ k, label: monthName(k, true), ...(map.get(k) || { s: 0, e: 0 }) });
    } else {
      // Only days with sales or expenses; quiet days would just be rows of ₹0.
      for (let k = from; k <= range[1] && out.length < 62; k = addDays(k, 1)) if (map.has(k)) out.push({ k, label: shortDay(k), ...map.get(k) });
    }
    return { monthly, rows: out.reverse() };
  }, [data, preset]);

  // Price, ingredient cost and margin of every item that has a recipe.
  const margins = useMemo(() => {
    const sold = new Map((data?.items || []).map((i) => [i.n, num(i.q)]));
    const out = [];
    for (const it of menu) {
      const rows = recipeFor(recipes, it.id);
      if (!rows.length) continue;
      const sizes = it.variants?.length ? it.variants.map((v) => ({ v: v.n, p: num(v.p), n: `${it.name} (${v.n})` })) : [{ v: '', p: num(it.price), n: it.name }];
      for (const s of sizes) {
        const cost = recipeCost(rows, s.v, stockItems);
        const qty = sold.get(s.n) || 0;
        out.push({ key: `${it.id}|${s.v}`, name: s.n, price: s.p, cost, unit: s.p - cost, m: pct(s.p - cost, s.p), qty, est: qty * (s.p - cost) });
      }
    }
    return out.sort((a, b) => b.est - a.est || a.m - b.m);
  }, [menu, recipes, stockItems, data]);

  const spanLabel = range[0] === range[1] ? date(range[0], true) : `${date(range[0])} – ${date(range[1])}`;

  return (
    <div class="screen">
      <header class="screen-head">
        <div>
          <h1>Profit</h1>
          <p class="muted">
            {preset === 'all' ? 'All time' : spanLabel}
            {loading ? ' · loading…' : ''}
          </p>
        </div>
      </header>

      <div class="toolbar">
        <Segmented class="seg-scroll" value={preset} onChange={pick} options={PRESETS} />
        {preset === 'custom' && (
          <div class="range">
            <input type="date" value={range[0]} max={range[1]} onChange={(e) => e.currentTarget.value && setRange([e.currentTarget.value, range[1]])} />
            <span>to</span>
            <input type="date" value={range[1]} min={range[0]} max={dayKey()} onChange={(e) => e.currentTarget.value && setRange([range[0], e.currentTarget.value])} />
          </div>
        )}
      </div>

      <div class="kpis">
        <div class="kpi">
          <span>Sales</span>
          <strong>{money(sales)}</strong>
        </div>
        <div class="kpi">
          <span>Expenses</span>
          <strong>{money(expenses)}</strong>
        </div>
        <div class={`kpi kpi-hero ${profit < 0 ? 'kpi-loss' : ''}`}>
          <span>{profit < 0 ? 'Loss' : 'Net profit'}</span>
          <strong>{money(profit)}</strong>
        </div>
        <div class="kpi">
          <span>Profit margin</span>
          <strong>{revenue ? `${pct(profit, revenue)}%` : '—'}</strong>
        </div>
      </div>

      {data && !sales && !expenses ? (
        <Empty title="No sales or expenses in this period" />
      ) : (
        <div class="report-grid">
          <section class="card">
            <h2>Profit &amp; loss</h2>
            <table class="table pl">
              <tbody>
                <tr>
                  <td>Sales ({num(t.bills)} {num(t.bills) === 1 ? 'bill' : 'bills'})</td>
                  <td class="num">{money(sales)}</td>
                </tr>
                {tax > 0 && (
                  <tr>
                    <td class="muted">Less tax collected</td>
                    <td class="num">−{money(tax)}</td>
                  </tr>
                )}
                {(data?.expenses || []).map((e) => (
                  <tr key={e.n}>
                    <td class="muted">Less {e.n.toLowerCase()}</td>
                    <td class="num">−{money(e.a)}</td>
                  </tr>
                ))}
                <tr class="pl-total">
                  <td>{profit < 0 ? 'Loss' : 'Net profit'}</td>
                  <td class="num">{signed(profit)}</td>
                </tr>
              </tbody>
            </table>
            <p class="field-hint">Sales minus everything recorded under Expenses (stock purchases included) for these dates.</p>
          </section>

          <section class="card">
            <h2>Where the money went</h2>
            {expenses ? (
              <Split rows={(data?.expenses || []).map((e) => [e.n, num(e.a)])} total={expenses} format={money} />
            ) : (
              <p class="muted">No expenses recorded for these dates.</p>
            )}
            {foodCost > 0 && (
              <>
                <h3>Food cost</h3>
                <p>
                  Ingredients used by bills: <b>{money(foodCost)}</b>, which is <b>{pct(foodCost, revenue)}%</b> of sales.
                </p>
                <p class="field-hint">Worked out from menu recipes and average stock cost. Items without a recipe are not counted.</p>
              </>
            )}
          </section>

          {periods.rows?.length > 1 && (
            <section class="card card-full">
              <h2>{periods.monthly ? 'By month' : 'By day'}</h2>
              <div class="table-scroll">
                <table class="table">
                  <thead>
                    <tr>
                      <th>{periods.monthly ? 'Month' : 'Day'}</th>
                      <th class="num">Sales</th>
                      <th class="num">Expenses</th>
                      <th class="num">Profit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {periods.rows.map((r) => (
                      <tr key={r.k} class={r.s || r.e ? '' : 'muted'}>
                        <td>{r.label}</td>
                        <td class="num">{money(r.s)}</td>
                        <td class="num">{money(r.e)}</td>
                        <td class="num">{r.s || r.e ? signed(r.s - r.e) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section class="card card-full">
            <h2>Menu item margins</h2>
            {!margins.length ? (
              <p class="muted">
                Add ingredients to menu items (Menu → edit an item → Ingredients) to see what each one costs to make and what you keep from every sale.
              </p>
            ) : (
              <div class="table-scroll">
                <table class="table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th class="num">Price</th>
                      <th class="num">Cost to make</th>
                      <th class="num">You keep</th>
                      <th class="num">Margin</th>
                      <th class="num">Sold</th>
                      <th class="num">Earned</th>
                    </tr>
                  </thead>
                  <tbody>
                    {margins.map((m) => (
                      <tr key={m.key}>
                        <td>{m.name}</td>
                        <td class="num">{money(m.price)}</td>
                        <td class="num">{money(m.cost)}</td>
                        <td class="num">{signed(m.unit)}</td>
                        <td class={`num ${m.m < 50 ? 'txt-low' : ''}`}>{m.m}%</td>
                        <td class="num">{m.qty || '—'}</td>
                        <td class="num">{m.qty ? money(Math.round(m.est)) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <PriceCalculator />
        </div>
      )}
    </div>
  );
}

/** Two quick sums: the price for a target margin, and the margin at a given price. */
function PriceCalculator() {
  const [cost, setCost] = useState('');
  const [target, setTarget] = useState('60');
  const [price, setPrice] = useState('');
  const c = num(cost);
  const m = Math.min(num(target), 95);
  const suggested = c && m < 100 ? Math.ceil(c / (1 - m / 100)) : 0;
  const p = num(price);
  const clean = (v) => v.replace(/[^\d.]/g, '');
  return (
    <section class="card card-full">
      <h2>Price calculator</h2>
      <div class="calc">
        <Field label="Cost to make one (₹)">
          <input inputMode="decimal" value={cost} placeholder="e.g. 45" onInput={(e) => setCost(clean(e.currentTarget.value))} />
        </Field>
        <Field label="Margin you want (%)">
          <input inputMode="decimal" value={target} onInput={(e) => setTarget(clean(e.currentTarget.value))} />
        </Field>
        <div class="calc-out">
          <span class="field-label">Charge at least</span>
          <strong>{suggested ? money(suggested) : '—'}</strong>
          {suggested > 0 && <span class="muted">you keep {money(suggested - c)} each</span>}
        </div>
        <Field label="…or try a price (₹)">
          <input inputMode="decimal" value={price} placeholder="e.g. 120" onInput={(e) => setPrice(clean(e.currentTarget.value))} />
        </Field>
        <div class="calc-out">
          <span class="field-label">Margin at that price</span>
          <strong class={p && c && p - c < 0 ? 'txt-out' : ''}>{p && c ? `${pct(p - c, p)}%` : '—'}</strong>
          {p > 0 && c > 0 && <span class="muted">{money(p - c)} each</span>}
        </div>
      </div>
      <p class="field-hint">Restaurants usually aim for food cost around 30–35% of the price, a 65–70% margin, to leave room for rent, salaries and gas.</p>
    </section>
  );
}
