import { useEffect, useMemo, useState } from 'preact/hooks';
import { isAdmin, toast } from '../lib/app.js';
import { rest, rpc, errorText } from '../lib/api.js';
import { money, num, dayKey, date } from '../lib/format.js';
import { monthName, monthRange, prevMonth, nextMonth } from '../lib/range.js';
import { Split } from '../components/charts.jsx';
import { Icon } from '../components/Icon.jsx';
import { Modal, Field, Segmented, Empty } from '../components/ui.jsx';

export const EXPENSE_CATEGORIES = [
  'Purchases',
  'Vegetables & groceries',
  'Meat & fish',
  'Gas',
  'Salaries',
  'Rent',
  'Electricity',
  'Water',
  'Packaging',
  'Repairs',
  'Transport',
  'Marketing',
  'Other',
];
const PAY = { C: 'Cash', U: 'UPI', K: 'Card', B: 'Bank' };
const thisMonth = () => dayKey().slice(0, 7);

export function Expenses() {
  const admin = isAdmin();
  const [month, setMonth] = useState(thisMonth());
  const [list, setList] = useState(null);
  const [edit, setEdit] = useState(null);

  const load = () => {
    const [from, to] = monthRange(month);
    return rest(`expenses?select=*&day=gte.${from}&day=lte.${to}&order=day.desc,id.desc&limit=3000`)
      .then((rows) => setList(rows.map((r) => ({ ...r, amount: num(r.amount) }))))
      .catch((e) => {
        setList((l) => l || []);
        toast(errorText(e), 'error');
      });
  };
  useEffect(() => {
    setList(null);
    load();
  }, [month]);

  const total = (list || []).reduce((s, e) => s + e.amount, 0);
  const today = (list || []).filter((e) => e.day === dayKey()).reduce((s, e) => s + e.amount, 0);
  const cats = useMemo(() => {
    const m = new Map();
    for (const e of list || []) m.set(e.category, (m.get(e.category) || 0) + e.amount);
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [list]);
  const days = useMemo(() => {
    const m = new Map();
    for (const e of list || []) {
      if (!m.has(e.day)) m.set(e.day, []);
      m.get(e.day).push(e);
    }
    return [...m];
  }, [list]);

  return (
    <div class="screen">
      <header class="screen-head">
        <div>
          <h1>Expenses</h1>
          <p class="muted">{admin ? 'Everything the shop spends. Stock purchases land here on their own.' : 'Expenses you added. The owner sees all of them.'}</p>
        </div>
        <div class="head-actions">
          <button class="btn btn-primary btn-sm" onClick={() => setEdit({ day: dayKey(), category: '', amount: '', pay_mode: 'C', note: '' })}>
            <Icon name="plus" size={16} /> Add expense
          </button>
        </div>
      </header>

      <div class="toolbar">
        <div class="daypick">
          <button class="icon-btn" onClick={() => setMonth(prevMonth(month))} aria-label="Previous month">
            <Icon name="left" />
          </button>
          <strong class="month-label">{monthName(month, true)}</strong>
          <button class="icon-btn" disabled={month >= thisMonth()} onClick={() => setMonth(nextMonth(month))} aria-label="Next month">
            <Icon name="right" />
          </button>
        </div>
      </div>

      <div class="kpis">
        <div class="kpi kpi-hero">
          <span>Spent in {monthName(month)}</span>
          <strong>{money(total)}</strong>
        </div>
        {month === thisMonth() && (
          <div class="kpi">
            <span>Today</span>
            <strong>{money(today)}</strong>
          </div>
        )}
        <div class="kpi">
          <span>Entries</span>
          <strong>{list ? list.length : '…'}</strong>
        </div>
      </div>

      {list && !list.length ? (
        <Empty title={`No expenses in ${monthName(month, true)}`}>Tap Add expense for rent, gas, salaries, vegetables and so on.</Empty>
      ) : (
        <div class="report-grid">
          <section class="card card-wide">
            <h2>Entries</h2>
            {!list ? (
              <p class="muted">Loading…</p>
            ) : (
              days.map(([day, rows]) => (
                <div class="exp-day" key={day}>
                  <h3>
                    <span>{date(day, true)}</span>
                    <span>{money(rows.reduce((s, e) => s + e.amount, 0))}</span>
                  </h3>
                  <ul class="exp-list">
                    {rows.map((e) => (
                      <li key={e.id}>
                        <button disabled={!admin} onClick={() => setEdit(e)}>
                          <span class="exp-main">
                            <strong>{e.category}</strong>
                            <span class="muted">
                              {PAY[e.pay_mode] || e.pay_mode}
                              {e.note ? ` · ${e.note}` : ''}
                              {e.move_id ? ' · from Stock' : ''}
                            </span>
                          </span>
                          <b>{money(e.amount)}</b>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            )}
          </section>
          {cats.length > 0 && (
            <section class="card">
              <h2>By category</h2>
              <Split rows={cats} total={total} format={money} />
            </section>
          )}
        </div>
      )}

      {edit && (
        <ExpenseForm
          expense={edit}
          known={cats.map((c) => c[0])}
          onClose={() => setEdit(null)}
          onSaved={(day) => {
            setEdit(null);
            if (day.slice(0, 7) !== month) setMonth(day.slice(0, 7));
            else load();
          }}
        />
      )}
    </div>
  );
}

function ExpenseForm({ expense, known, onClose, onSaved }) {
  const admin = isAdmin();
  const [f, setF] = useState({ ...expense, amount: expense.amount === '' ? '' : String(expense.amount) });
  const [busy, setBusy] = useState(false);
  const set = (patch) => setF({ ...f, ...patch });
  const fromStock = Boolean(f.move_id);
  const options = [...new Set([...EXPENSE_CATEGORIES.filter((c) => c !== 'Purchases'), ...known.filter((c) => c !== 'Purchases')])];

  const submit = async (e) => {
    e.preventDefault();
    if (!f.category.trim()) return toast('Pick a category', 'error');
    if (num(f.amount) <= 0) return toast('Enter the amount', 'error');
    setBusy(true);
    try {
      await rpc('save_expense', {
        p: { id: f.id ?? null, day: f.day, category: f.category.trim(), amount: num(f.amount), pay_mode: f.pay_mode, note: f.note || '' },
      });
      toast(f.id ? 'Expense updated' : 'Expense added');
      onSaved(f.day);
    } catch (err) {
      toast(errorText(err), 'error');
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!confirm(`Delete this ${money(f.amount)} expense?`)) return;
    setBusy(true);
    try {
      await rpc('delete_expense', { p_id: f.id });
      toast('Expense deleted');
      onSaved(f.day);
    } catch (err) {
      toast(errorText(err), 'error');
      setBusy(false);
    }
  };

  if (fromStock) {
    return (
      <Modal title="Stock purchase" onClose={onClose}>
        <p>
          <b>{money(f.amount)}</b> on {date(f.day)}
          <br />
          <span class="muted">{f.note}</span>
        </p>
        <p class="note">This came from a purchase under Stock. To change it, undo the purchase there and record it again, so the stock count stays right.</p>
      </Modal>
    );
  }

  return (
    <Modal title={f.id ? 'Edit expense' : 'New expense'} onClose={onClose}>
      <form class="form" onSubmit={submit}>
        <Field label="Amount (₹)">
          <input data-autofocus inputMode="decimal" class="input-big" value={f.amount} onInput={(e) => set({ amount: e.currentTarget.value.replace(/[^\d.]/g, '') })} />
        </Field>
        <Field label="Category">
          <div class="chips">
            {options.map((c) => (
              <button type="button" key={c} class={`chip ${f.category === c ? 'on' : ''}`} onClick={() => set({ category: c })}>
                {c}
              </button>
            ))}
            <input class="chip-input" placeholder="new…" value={options.includes(f.category) ? '' : f.category} onInput={(e) => set({ category: e.currentTarget.value })} />
          </div>
        </Field>
        <div class="form-row">
          <Field label="Date">
            <input type="date" value={f.day} max={dayKey()} onChange={(e) => e.currentTarget.value && set({ day: e.currentTarget.value })} />
          </Field>
          <Field label="Paid by">
            <Segmented size="xs" value={f.pay_mode} onChange={(pay_mode) => set({ pay_mode })} options={Object.entries(PAY)} />
          </Field>
        </div>
        <Field label="Note (optional)">
          <input value={f.note || ''} placeholder="Who was paid, bill number…" onInput={(e) => set({ note: e.currentTarget.value })} />
        </Field>
        {!admin && <p class="field-hint">Only an admin can change or delete an expense after it is saved.</p>}
        <div class="form-actions">
          {f.id && admin && (
            <button type="button" class="btn btn-danger" disabled={busy} onClick={remove}>
              <Icon name="trash" size={16} /> Delete
            </button>
          )}
          <span class="spacer" />
          <button type="button" class="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button class="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save expense'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
