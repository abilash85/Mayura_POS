import { useEffect, useMemo, useState } from 'preact/hooks';
import { app, isAdmin, toast } from '../lib/app.js';
import { useStore } from '../lib/store.js';
import { rest, rpc, errorText } from '../lib/api.js';
import { money, num, dateTime, date, dayKey, addDays } from '../lib/format.js';
import { stock, loadStock, putStockItem, stockState, lowCount, qtyText, stockMove, UNITS, MOVE_KINDS } from '../lib/stock.js';
import { Icon } from '../components/Icon.jsx';
import { Modal, Field, Toggle, Segmented, Empty } from '../components/ui.jsx';

const clean = (v) => v.replace(/[^\d.]/g, '');
const STATE_LABEL = { out: 'Out', low: 'Low' };

export function Stock() {
  const { items, loaded } = useStore(stock);
  const admin = isAdmin();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [open, setOpen] = useState(null); // { item, kind }
  const [edit, setEdit] = useState(null);

  useEffect(() => {
    // Offline, the saved copy is shown and the header says so; no error needed.
    loadStock().catch((e) => !e.offline && toast(errorText(e), 'error'));
  }, []);

  const low = lowCount(items);
  const value = items.reduce((s, i) => s + Math.max(i.qty, 0) * i.cost, 0);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    let l = items.filter((i) => (filter === 'low' ? stockState(i) : filter === 'off' ? !i.active : i.active));
    if (s) l = l.filter((i) => i.name.toLowerCase().includes(s));
    // Out first, then low, then the rest by name.
    const rank = { out: 0, low: 1, '': 2 };
    return [...l].sort((a, b) => rank[stockState(a)] - rank[stockState(b)] || a.name.localeCompare(b.name));
  }, [items, q, filter]);
  const hidden = items.filter((i) => !i.active).length;

  return (
    <div class="screen">
      <header class="screen-head">
        <div>
          <h1>Stock</h1>
          <p class="muted">
            {items.filter((i) => i.active).length} items{low ? ` · ${low} running low` : ''}
            {!loaded && items.length ? ' · showing saved copy' : ''}
          </p>
        </div>
        <div class="head-actions">
          <button class="icon-btn" title="Reload" onClick={() => loadStock().then(() => toast('Stock updated')).catch((e) => toast(errorText(e), 'error'))}>
            <Icon name="refresh" />
          </button>
          {admin && (
            <button class="btn btn-primary btn-sm" onClick={() => setEdit({ name: '', unit: 'kg', qty: '', min_qty: '', cost: '', active: true })}>
              <Icon name="plus" size={16} /> Add stock item
            </button>
          )}
        </div>
      </header>

      <div class={`kpis ${admin ? '' : 'kpis-sm'}`}>
        <div class="kpi">
          <span>Stock items</span>
          <strong>{items.filter((i) => i.active).length}</strong>
        </div>
        <div class={`kpi ${low ? 'kpi-warn' : ''}`}>
          <span>Low or out</span>
          <strong>{low}</strong>
        </div>
        {admin && (
          <div class="kpi kpi-hero">
            <span>Stock value</span>
            <strong>{money(Math.round(value))}</strong>
          </div>
        )}
      </div>

      <div class="toolbar">
        <div class="search">
          <Icon name="search" size={18} />
          <input type="search" placeholder="Find a stock item" value={q} onInput={(e) => setQ(e.currentTarget.value)} />
        </div>
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[['all', 'All'], ['low', `Low${low ? ` (${low})` : ''}`], ...(hidden ? [['off', `Hidden (${hidden})`]] : [])]}
        />
      </div>

      {!items.length ? (
        <Empty title={loaded ? 'No stock items yet' : 'Loading…'}>
          {loaded && (admin
            ? 'Add what you buy (chicken, buns, oil, packaging) with its unit. Then, under Menu, tell each item what it uses, and every bill takes it out of stock.'
            : 'An admin adds stock items here.')}
        </Empty>
      ) : !list.length ? (
        <Empty title="Nothing here" />
      ) : (
        <ul class="stock-list">
          {list.map((s) => {
            const st = stockState(s);
            return (
              <li key={s.id} class={st ? `is-${st}` : ''}>
                <button class="stock-main" onClick={() => setOpen({ item: s, kind: 'P' })}>
                  <strong>{s.name}</strong>
                  <span class="muted">
                    {s.min_qty > 0 ? `Alert at ${qtyText(s.min_qty, s.unit)}` : 'No alert level'}
                    {admin && s.cost > 0 ? ` · ${money(s.cost)}/${s.unit}` : ''}
                  </span>
                </button>
                <span class="stock-qty">
                  {st && <em class={`stock-badge stock-badge-${st}`}>{STATE_LABEL[st]}</em>}
                  <b>{qtyText(s.qty)}</b> {s.unit}
                </span>
                <span class="stock-btns">
                  <button class="btn btn-sm" onClick={() => setOpen({ item: s, kind: 'P' })} title="Record a purchase">
                    <Icon name="plus" size={16} /> Purchase
                  </button>
                  <button class="btn btn-sm btn-quiet" onClick={() => setOpen({ item: s, kind: 'U' })} title="Record use or wastage">
                    <Icon name="minus" size={16} /> Use
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {open && <StockSheet itemId={open.item.id} kind={open.kind} onClose={() => setOpen(null)} onEdit={(it) => { setOpen(null); setEdit(it); }} />}
      {edit && <StockItemForm item={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

/** One stock item: record a purchase / use / wastage / count, and see its history. */
function StockSheet({ itemId, kind: firstKind, onClose, onEdit }) {
  const { items: stockItems, recipes } = useStore(stock);
  const menuItems = useStore(app, (s) => s.items);
  const s = stockItems.find((i) => i.id === itemId);
  const admin = isAdmin();
  const [kind, setKind] = useState(firstKind);
  const [f, setF] = useState({ qty: '', amount: '', note: '', pay_mode: 'C', expense: true });
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(null);
  const set = (patch) => setF({ ...f, ...patch });

  const loadHistory = () =>
    Promise.all([
      rest(`stock_moves?select=*&stock_id=eq.${itemId}&order=created_at.desc&limit=40`),
      rest(`stock_sales?select=*&stock_id=eq.${itemId}&day=gte.${addDays(dayKey(), -13)}&order=day.desc`),
    ])
      .then(([moves, sales]) => setHistory({ moves, sales }))
      .catch(() => setHistory({ moves: [], sales: [], failed: true }));
  useEffect(() => {
    loadHistory();
  }, [itemId]);

  if (!s) return null;
  const usedBy = [...new Set(recipes.filter((r) => r.stock_id === s.id).map((r) => r.item_id))]
    .map((id) => menuItems.find((m) => m.id === id)?.name)
    .filter(Boolean);

  const qty = num(f.qty);
  const after = kind === 'P' ? s.qty + qty : kind === 'A' ? qty : s.qty - qty;
  const submit = async (e) => {
    e.preventDefault();
    if (f.qty === '' || (kind !== 'A' && qty <= 0)) return toast('Enter a quantity', 'error');
    setBusy(true);
    try {
      const row = await stockMove({
        kind,
        stock_id: s.id,
        qty,
        amount: kind === 'P' ? num(f.amount) : 0,
        note: f.note,
        pay_mode: f.pay_mode,
        day: dayKey(), // the device's date, like other expenses
        expense: f.expense,
      });
      putStockItem(row);
      toast(
        kind === 'P'
          ? `Added ${qtyText(qty, s.unit)}${num(f.amount) && f.expense ? ' · saved under Expenses' : ''}`
          : kind === 'A'
            ? `Stock set to ${qtyText(qty, s.unit)}`
            : `Took out ${qtyText(qty, s.unit)}`,
      );
      setF({ ...f, qty: '', amount: '', note: '' });
      loadHistory();
    } catch (err) {
      toast(errorText(err), 'error');
    }
    setBusy(false);
  };

  const undo = async (m) => {
    if (!confirm(`Undo this ${MOVE_KINDS[m.kind].toLowerCase()}? Stock goes back by ${qtyText(-num(m.qty), s.unit)}${m.kind === 'P' && num(m.amount) ? ' and its expense is removed' : ''}.`)) return;
    try {
      await rpc('delete_stock_move', { p_id: m.id });
      await loadStock();
      loadHistory();
      toast('Undone');
    } catch (err) {
      toast(errorText(err), 'error');
    }
  };

  const rows = history
    ? [
        ...history.moves.map((m) => ({ key: `m${m.id}`, at: m.created_at, m })),
        ...history.sales.filter((x) => num(x.qty)).map((x) => ({ key: `s${x.day}`, at: `${x.day}T23:59:59`, sale: x })),
      ].sort((a, b) => (a.at < b.at ? 1 : -1))
    : [];

  return (
    <Modal title={s.name} onClose={onClose} wide>
      <div class="stock-sheet">
        <div class="stock-now">
          <div>
            <span class="field-label">In stock</span>
            <strong class={stockState(s) ? `txt-${stockState(s)}` : ''}>{qtyText(s.qty, s.unit)}</strong>
          </div>
          {admin && (
            <div>
              <span class="field-label">Average cost</span>
              <strong>{money(s.cost)}/{s.unit}</strong>
            </div>
          )}
          {admin && (
            <button class="btn btn-sm" onClick={() => onEdit(s)}>
              <Icon name="edit" size={16} /> Edit
            </button>
          )}
        </div>
        {usedBy.length > 0 && <p class="muted small">Used by {usedBy.join(', ')}. Bills take it out automatically.</p>}

        <form class="form" onSubmit={submit}>
          <Segmented value={kind} onChange={(k) => { setKind(k); set({ qty: '' }); }} options={[['P', 'Purchase'], ['U', 'Used'], ['W', 'Wasted'], ['A', 'Count']]} />
          <p class="field-hint">
            {kind === 'P' && 'Stock you bought. The amount you paid is saved under Expenses too.'}
            {kind === 'U' && 'Taken out for use, beyond what bills already take out.'}
            {kind === 'W' && 'Spoiled, burnt or thrown away.'}
            {kind === 'A' && 'Counted the shelf? Enter what is actually there and stock is set to that.'}
          </p>
          <div class="form-row">
            <Field label={kind === 'A' ? `Counted (${s.unit})` : `Quantity (${s.unit})`}>
              <input data-autofocus inputMode="decimal" value={f.qty} onInput={(e) => set({ qty: clean(e.currentTarget.value) })} />
            </Field>
            {kind === 'P' && (
              <Field label="Total paid (₹)" hint={qty && num(f.amount) ? `${money(num(f.amount) / qty)} per ${s.unit}` : ''}>
                <input inputMode="decimal" value={f.amount} onInput={(e) => set({ amount: clean(e.currentTarget.value) })} />
              </Field>
            )}
          </div>
          {kind === 'P' && num(f.amount) > 0 && (
            <div class="form-row">
              <Field label="Paid by">
                <Segmented size="xs" value={f.pay_mode} onChange={(pay_mode) => set({ pay_mode })} options={[['C', 'Cash'], ['U', 'UPI'], ['K', 'Card'], ['B', 'Bank']]} />
              </Field>
              <Field label="Add to Expenses">
                <Toggle checked={f.expense} onChange={(expense) => set({ expense })} label="Add to Expenses" />
              </Field>
            </div>
          )}
          <Field label="Note (optional)">
            <input value={f.note} placeholder={kind === 'P' ? 'Supplier, bill number…' : kind === 'W' ? 'What happened' : ''} onInput={(e) => set({ note: e.currentTarget.value })} />
          </Field>
          <div class="form-actions">
            {f.qty !== '' && (
              <span class="muted">
                After this: <b class={after < 0 ? 'txt-out' : ''}>{qtyText(after, s.unit)}</b>
              </span>
            )}
            <span class="spacer" />
            <button class="btn btn-primary" disabled={busy}>
              {busy ? 'Saving…' : `Save ${MOVE_KINDS[kind].toLowerCase()}`}
            </button>
          </div>
        </form>

        <h3 class="sheet-h">History</h3>
        {!history ? (
          <p class="muted">Loading…</p>
        ) : history.failed ? (
          <p class="muted">History needs an internet connection.</p>
        ) : !rows.length ? (
          <p class="muted">Nothing recorded yet.</p>
        ) : (
          <ul class="moves">
            {rows.map((r) =>
              r.sale ? (
                <li key={r.key}>
                  <span class="move-kind kind-S">Sold</span>
                  <span class="move-main">
                    <b>{qtyText(-num(r.sale.qty), s.unit)}</b>
                    <span class="muted"> on bills · {date(r.sale.day)}</span>
                  </span>
                </li>
              ) : (
                <li key={r.key}>
                  <span class={`move-kind kind-${r.m.kind}`}>{MOVE_KINDS[r.m.kind]}</span>
                  <span class="move-main">
                    <b>{num(r.m.qty) > 0 ? '+' : ''}{qtyText(r.m.qty, s.unit)}</b>
                    {num(r.m.amount) > 0 && admin && <span> · {money(r.m.amount)}</span>}
                    <span class="muted"> · {dateTime(r.m.created_at)}{r.m.note ? ` · ${r.m.note}` : ''}</span>
                  </span>
                  {admin && (
                    <button class="icon-btn" title="Undo" aria-label="Undo" onClick={() => undo(r.m)}>
                      <Icon name="undo" size={16} />
                    </button>
                  )}
                </li>
              ),
            )}
          </ul>
        )}
      </div>
    </Modal>
  );
}

function StockItemForm({ item, onClose }) {
  const [f, setF] = useState({ ...item, qty: item.id ? item.qty : item.qty ?? '' });
  const [busy, setBusy] = useState(false);
  const set = (patch) => setF({ ...f, ...patch });
  const custom = f.unit && !UNITS.includes(f.unit);

  const submit = async (e) => {
    e.preventDefault();
    if (!f.name.trim()) return toast('Give it a name', 'error');
    setBusy(true);
    try {
      const row = await rpc('save_stock_item', {
        p: {
          id: f.id ?? null,
          name: f.name.trim(),
          unit: (f.unit || 'pcs').trim(),
          min_qty: num(f.min_qty),
          cost: num(f.cost),
          active: f.active !== false,
          ...(f.id ? {} : { qty: num(f.qty) }),
        },
      });
      putStockItem(row);
      toast(f.id ? 'Saved' : 'Stock item added');
      onClose();
    } catch (err) {
      toast(errorText(err), 'error');
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!confirm(`Delete "${f.name}"? Its history and any recipe lines that use it go too. Purchases already in Expenses stay.`)) return;
    setBusy(true);
    try {
      await rpc('delete_stock_item', { p_id: f.id });
      await loadStock();
      toast('Deleted');
      onClose();
    } catch (err) {
      toast(errorText(err), 'error');
      setBusy(false);
    }
  };

  return (
    <Modal title={f.id ? 'Edit stock item' : 'New stock item'} onClose={onClose}>
      <form class="form" onSubmit={submit}>
        <Field label="Name">
          <input data-autofocus required value={f.name} placeholder="e.g. Chicken, Burger bun, Oil" onInput={(e) => set({ name: e.currentTarget.value })} />
        </Field>
        <Field label="Unit" hint="Count it the way you buy it. Recipes use the same unit, e.g. 0.15 kg of chicken per burger.">
          <div class="chips">
            {UNITS.map((u) => (
              <button type="button" key={u} class={`chip ${f.unit === u ? 'on' : ''}`} onClick={() => set({ unit: u })}>
                {u}
              </button>
            ))}
            <input class="chip-input" placeholder="other" value={custom ? f.unit : ''} onInput={(e) => set({ unit: e.currentTarget.value })} />
          </div>
        </Field>
        <div class="form-row">
          {!f.id && (
            <Field label={`In stock now (${f.unit || 'pcs'})`}>
              <input inputMode="decimal" value={f.qty} onInput={(e) => set({ qty: clean(e.currentTarget.value) })} />
            </Field>
          )}
          <Field label={`Warn when at or below (${f.unit || 'pcs'})`}>
            <input inputMode="decimal" value={f.min_qty} onInput={(e) => set({ min_qty: clean(e.currentTarget.value) })} />
          </Field>
        </div>
        <Field label={`Cost per ${f.unit || 'unit'} (₹)`} hint="Updates itself from each purchase (average of what you paid). Used for food cost and profit.">
          <input inputMode="decimal" value={f.cost} onInput={(e) => set({ cost: clean(e.currentTarget.value) })} />
        </Field>
        {f.id && (
          <Field label="Show in the stock list">
            <Toggle checked={f.active !== false} onChange={(active) => set({ active })} label="Show in the stock list" />
          </Field>
        )}
        <div class="form-actions">
          {f.id && (
            <button type="button" class="btn btn-danger" disabled={busy} onClick={remove}>
              <Icon name="trash" size={16} /> Delete
            </button>
          )}
          <span class="spacer" />
          <button type="button" class="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button class="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
