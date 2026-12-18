import { useEffect, useMemo, useState } from 'preact/hooks';
import { app, isAdmin, loadMenu, toast } from '../lib/app.js';
import { useStore } from '../lib/store.js';
import { rest, rpc, errorText } from '../lib/api.js';
import { save } from '../lib/local.js';
import { money, num } from '../lib/format.js';
import { deliveryFee } from '../lib/cart.js';
import { stock, loadStock, recipeFor, recipeCost } from '../lib/stock.js';
import { Icon, Diet } from '../components/Icon.jsx';
import { Modal, Field, Toggle, Segmented, Empty } from '../components/ui.jsx';

async function setAvailable(item, available) {
  const prev = app.get().items;
  const items = prev.map((i) => (i.id === item.id ? { ...i, available } : i));
  app.set({ items });
  try {
    await rest(`items?id=eq.${item.id}`, { method: 'PATCH', body: { available }, prefer: 'return=minimal' });
    save('dnd.menu', { categories: app.get().categories, items });
  } catch (e) {
    app.set({ items: prev });
    toast(errorText(e), 'error');
  }
}

export function Menu() {
  const { categories, items } = useStore(app, (s) => ({ categories: s.categories, items: s.items }));
  const admin = isAdmin();
  const [cat, setCat] = useState(null);
  const [q, setQ] = useState('');
  const [editItem, setEditItem] = useState(null);
  const [editCat, setEditCat] = useState(null);
  useEffect(() => {
    if (admin) loadStock().catch(() => {});
  }, [admin]);

  const activeCat = categories.some((c) => c.id === cat) ? cat : categories[0]?.id;
  const current = categories.find((c) => c.id === activeCat);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? items.filter((i) => i.name.toLowerCase().includes(s)) : items.filter((i) => i.category_id === activeCat);
  }, [items, activeCat, q]);
  const soldOut = items.filter((i) => !i.available).length;

  return (
    <div class="screen">
      <header class="screen-head">
        <div>
          <h1>Menu</h1>
          <p class="muted">
            {items.length} items · {categories.length} categories{soldOut ? ` · ${soldOut} sold out` : ''}
          </p>
        </div>
        <div class="head-actions">
          <button class="icon-btn" title="Reload menu" onClick={() => loadMenu().then(() => toast('Menu updated')).catch((e) => toast(errorText(e), 'error'))}>
            <Icon name="refresh" />
          </button>
          {admin && (
            <button class="btn btn-primary btn-sm" disabled={!categories.length} onClick={() => setEditItem({ category_id: activeCat, diet: 'n', available: true, price: '', variants: [], delivery_fee: typicalFee(items, activeCat) })}>
              <Icon name="plus" size={16} /> Add item
            </button>
          )}
        </div>
      </header>
      {!admin && <p class="note">Cashiers can mark items sold out or back in stock. Prices are edited by an admin.</p>}

      <div class="menu-layout">
        <aside class="menu-cats">
          <div class="search">
            <Icon name="search" size={18} />
            <input type="search" placeholder="Find an item" value={q} onInput={(e) => setQ(e.currentTarget.value)} />
          </div>
          <ul>
            {categories.map((c) => (
              <li key={c.id}>
                <button class={!q && c.id === activeCat ? 'on' : ''} onClick={() => { setCat(c.id); setQ(''); }}>
                  <span>{c.name}</span>
                  {!c.active && <em>hidden</em>}
                  <small>{items.filter((i) => i.category_id === c.id).length}</small>
                </button>
              </li>
            ))}
          </ul>
          {admin && (
            <button class="btn btn-quiet btn-sm btn-block" onClick={() => setEditCat({ name: '', addons: [], active: true, sort: categories.length + 1 })}>
              <Icon name="plus" size={16} /> New category
            </button>
          )}
        </aside>

        <section class="menu-items">
          {current && !q && (
            <div class="menu-cat-head">
              <div>
                <h2>{current.name}</h2>
                {current.addons?.length > 0 && (
                  <p class="muted">Add-ons: {current.addons.map((a) => `${a.n} ${money(a.p)}`).join(', ')}</p>
                )}
              </div>
              {admin && (
                <button class="btn btn-sm" onClick={() => setEditCat(current)}>
                  <Icon name="edit" size={16} /> Edit category
                </button>
              )}
            </div>
          )}
          {!list.length && <Empty title={q ? 'No items match' : 'No items in this category'} />}
          <ul class="menu-list">
            {list.map((it) => (
              <li key={it.id} class={it.available ? '' : 'off'}>
                <Diet d={it.diet} />
                <div class="menu-item-main">
                  <strong>{it.name}</strong>
                  <span class="muted">
                    {it.variants?.length ? it.variants.map((v) => `${v.n} ${money(v.p)}`).join(' · ') : money(it.price)}
                    {` · parcel/delivery ${deliveryFee(it) ? `+${money(deliveryFee(it))}` : 'free'}`}
                  </span>
                </div>
                <label class="stock">
                  <span>{it.available ? 'In stock' : 'Sold out'}</span>
                  <Toggle checked={it.available} label={`${it.name} available`} onChange={(v) => setAvailable(it, v)} />
                </label>
                {admin && (
                  <button class="icon-btn" aria-label={`Edit ${it.name}`} onClick={() => setEditItem(it)}>
                    <Icon name="edit" size={18} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>

      {editItem && <ItemForm item={editItem} categories={categories} onClose={() => setEditItem(null)} />}
      {editCat && <CategoryForm cat={editCat} onClose={() => setEditCat(null)} />}
    </div>
  );
}

/** The delivery charge most items in a category use (₹10 if none yet), to prefill new items. */
function typicalFee(items, catId) {
  const counts = new Map();
  for (const it of items) if (it.category_id === catId) counts.set(deliveryFee(it), (counts.get(deliveryFee(it)) || 0) + 1);
  let best = 10;
  let n = 0;
  for (const [fee, c] of counts) if (c > n) [best, n] = [fee, c];
  return best;
}

function ItemForm({ item, categories, onClose }) {
  const items = useStore(app, (s) => s.items);
  const [feeTouched, setFeeTouched] = useState(false);
  const [f, setF] = useState({
    ...item,
    delivery_fee: deliveryFee(item),
    price: item.price ?? '',
    variants: (item.variants || []).map((v) => ({ ...v })),
    sort: item.sort ?? 0,
  });
  const [busy, setBusy] = useState(false);
  const set = (patch) => setF({ ...f, ...patch });
  const hasVariants = f.variants.length > 0;
  const { items: stockItems, recipes } = useStore(stock);
  // Compare with what the form opened with, so ingredients that arrive from the
  // server after it opened are never wiped by a save that did not touch them.
  const [recipe0] = useState(() => recipeFor(recipes, item.id).map((r) => ({ v: r.variant, s: r.stock_id, q: String(r.qty) })));
  const [recipe, setRecipe] = useState(recipe0);
  const recipeChanged = JSON.stringify(recipe) !== JSON.stringify(recipe0);

  const submit = async (e) => {
    e.preventDefault();
    const variants = f.variants
      .map((v) => ({ n: v.n.trim(), p: num(v.p) }))
      .filter((v) => v.n);
    if (!f.name.trim()) return toast('Give the item a name', 'error');
    setBusy(true);
    try {
      const saved = await rpc('save_item', {
        p: {
          id: f.id ?? null,
          category_id: Number(f.category_id),
          name: f.name.trim(),
          price: variants.length ? variants[0].p : num(f.price),
          variants,
          diet: f.diet,
          delivery_fee: num(f.delivery_fee),
          available: f.available !== false,
          sort: num(f.sort),
        },
      });
      if (recipeChanged) {
        const sizes = new Set(['', ...variants.map((v) => v.n)]);
        await rpc('save_recipe', {
          p_item: saved.id,
          p_lines: recipe.filter((r) => r.s && num(r.q) > 0 && sizes.has(r.v)).map((r) => ({ v: r.v, s: Number(r.s), q: num(r.q) })),
        });
        await loadStock();
      }
      await loadMenu();
      toast(f.id ? 'Item updated' : 'Item added');
      onClose();
    } catch (err) {
      toast(errorText(err), 'error');
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!confirm(`Delete "${f.name}" from the menu? Past bills keep their copy.`)) return;
    setBusy(true);
    try {
      await rest(`items?id=eq.${f.id}`, { method: 'DELETE', prefer: 'return=minimal' });
      await loadMenu();
      toast('Item deleted');
      onClose();
    } catch (err) {
      toast(errorText(err), 'error');
      setBusy(false);
    }
  };

  return (
    <Modal title={f.id ? 'Edit item' : 'New item'} onClose={onClose}>
      <form class="form" onSubmit={submit}>
        <Field label="Name">
          <input data-autofocus required value={f.name || ''} onInput={(e) => set({ name: e.currentTarget.value })} />
        </Field>
        <div class="form-row">
          <Field label="Category">
            <select
              value={f.category_id}
              onChange={(e) => {
                const id = Number(e.currentTarget.value);
                // A new item follows its category's usual delivery charge until you type one.
                set({ category_id: id, ...(!f.id && !feeTouched ? { delivery_fee: typicalFee(items, id) } : {}) });
              }}
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Type">
            <Segmented value={f.diet} onChange={(diet) => set({ diet })} options={[['v', 'Veg'], ['e', 'Egg'], ['n', 'Non-veg']]} />
          </Field>
        </div>

        {!hasVariants && (
          <Field label="Price (₹)">
            <input inputMode="decimal" required value={f.price} onInput={(e) => set({ price: e.currentTarget.value.replace(/[^\d.]/g, '') })} />
          </Field>
        )}

        <div class="variants">
          <div class="variants-head">
            <span class="field-label">Sizes / styles {hasVariants ? '' : '(optional)'}</span>
            <button type="button" class="link" onClick={() => set({ variants: [...f.variants, { n: '', p: '' }] })}>
              + Add
            </button>
          </div>
          {hasVariants && <p class="field-hint">Each one becomes its own button on the billing tile, e.g. Steamed / Fried or Quarter / Half / Full.</p>}
          {f.variants.map((v, i) => (
            <div class="variant-row" key={i}>
              <input
                placeholder="Name, e.g. Half"
                value={v.n}
                onInput={(e) => set({ variants: f.variants.map((x, j) => (j === i ? { ...x, n: e.currentTarget.value } : x)) })}
              />
              <input
                placeholder="₹"
                inputMode="decimal"
                value={v.p}
                onInput={(e) => set({ variants: f.variants.map((x, j) => (j === i ? { ...x, p: e.currentTarget.value.replace(/[^\d.]/g, '') } : x)) })}
              />
              <button type="button" class="icon-btn" aria-label="Remove" onClick={() => set({ variants: f.variants.filter((_, j) => j !== i) })}>
                <Icon name="x" size={16} />
              </button>
            </div>
          ))}
        </div>

        <Ingredients f={f} recipe={recipe} setRecipe={setRecipe} stockItems={stockItems} />

        <div class="form-row">
          <Field label="Parcel / delivery charge (₹ per item)" hint="Added for each one sold on Parcel and Delivery orders. For example ₹10; 0 for none.">
            <input
              inputMode="decimal"
              value={f.delivery_fee}
              onInput={(e) => {
                setFeeTouched(true);
                set({ delivery_fee: e.currentTarget.value.replace(/[^\d.]/g, '') });
              }}
            />
          </Field>
          <Field label="Position" hint="Lower numbers show first.">
            <input inputMode="numeric" value={f.sort} onInput={(e) => set({ sort: e.currentTarget.value.replace(/[^\d]/g, '') })} />
          </Field>
        </div>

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
            {busy ? 'Saving…' : 'Save item'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** What one sale of this item takes out of stock, with its cost and margin. */
function Ingredients({ f, recipe, setRecipe, stockItems }) {
  const sizes = f.variants.map((v) => v.n.trim()).filter(Boolean);
  const byId = new Map(stockItems.map((s) => [s.id, s]));
  const upd = (i, patch) => setRecipe(recipe.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const rows = recipe.map((r) => ({ variant: r.v, stock_id: Number(r.s), qty: num(r.q) })).filter((r) => r.stock_id && r.qty > 0);
  const prices = sizes.length ? f.variants.filter((v) => v.n.trim()).map((v) => ({ n: v.n.trim(), p: num(v.p) })) : [{ n: '', p: num(f.price) }];
  return (
    <div class="variants">
      <div class="variants-head">
        <span class="field-label">Ingredients (for stock)</span>
        {stockItems.length > 0 && (
          <button type="button" class="link" onClick={() => setRecipe([...recipe, { v: '', s: '', q: '' }])}>
            + Add
          </button>
        )}
      </div>
      {!stockItems.length ? (
        <p class="field-hint">Add stock items under Stock first. Then list here what one of this item uses, and every bill takes it out of stock.</p>
      ) : (
        <p class="field-hint">How much one of this item uses. Every bill takes this out of stock.{sizes.length ? ' "All sizes" counts for every size; a size\'s own lines are added on top.' : ''}</p>
      )}
      {recipe.map((r, i) => {
        const s = byId.get(Number(r.s));
        return (
          <div class={`variant-row recipe-row ${sizes.length ? 'with-size' : ''}`} key={i}>
            {sizes.length > 0 && (
              <select value={r.v} onChange={(e) => upd(i, { v: e.currentTarget.value })} aria-label="Size">
                <option value="">All sizes</option>
                {sizes.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            )}
            <select value={r.s} onChange={(e) => upd(i, { s: e.currentTarget.value })} aria-label="Stock item">
              <option value="">Pick stock item</option>
              {stockItems.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
            <span class="qty-unit">
              <input placeholder="Qty" inputMode="decimal" value={r.q} onInput={(e) => upd(i, { q: e.currentTarget.value.replace(/[^\d.]/g, '') })} />
              <em>{s?.unit || ''}</em>
            </span>
            <button type="button" class="icon-btn" aria-label="Remove" onClick={() => setRecipe(recipe.filter((_, j) => j !== i))}>
              <Icon name="x" size={16} />
            </button>
          </div>
        );
      })}
      {rows.length > 0 && (
        <ul class="recipe-cost">
          {prices.map((pr) => {
            const cost = recipeCost(rows, pr.n, stockItems) || 0;
            const keep = pr.p - cost;
            const m = pr.p ? Math.round((keep / pr.p) * 100) : 0;
            return (
              <li key={pr.n}>
                {pr.n && <b>{pr.n}: </b>}
                costs {money(cost)} to make · you keep <b class={keep < 0 ? 'txt-out' : ''}>{money(keep)}</b>
                {pr.p > 0 && <span class={m < 50 ? 'txt-low' : 'muted'}> ({m}%)</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function CategoryForm({ cat, onClose }) {
  const [f, setF] = useState({ ...cat, addons: (cat.addons || []).map((a) => ({ ...a })) });
  const [busy, setBusy] = useState(false);
  const set = (patch) => setF({ ...f, ...patch });

  const submit = async (e) => {
    e.preventDefault();
    if (!f.name.trim()) return;
    setBusy(true);
    const body = {
      name: f.name.trim(),
      sort: num(f.sort),
      active: f.active !== false,
      addons: f.addons.map((a) => ({ n: a.n.trim(), p: num(a.p) })).filter((a) => a.n),
    };
    try {
      if (f.id) await rest(`categories?id=eq.${f.id}`, { method: 'PATCH', body, prefer: 'return=minimal' });
      else await rest('categories', { method: 'POST', body, prefer: 'return=minimal' });
      await loadMenu();
      toast('Category saved');
      onClose();
    } catch (err) {
      toast(errorText(err), 'error');
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!confirm(`Delete "${f.name}" AND every item in it? This cannot be undone.`)) return;
    setBusy(true);
    try {
      await rest(`categories?id=eq.${f.id}`, { method: 'DELETE', prefer: 'return=minimal' });
      await loadMenu();
      onClose();
    } catch (err) {
      toast(errorText(err), 'error');
      setBusy(false);
    }
  };

  return (
    <Modal title={f.id ? 'Edit category' : 'New category'} onClose={onClose}>
      <form class="form" onSubmit={submit}>
        <Field label="Name">
          <input data-autofocus required value={f.name} onInput={(e) => set({ name: e.currentTarget.value })} />
        </Field>
        <div class="form-row">
          <Field label="Position">
            <input inputMode="numeric" value={f.sort} onInput={(e) => set({ sort: e.currentTarget.value.replace(/[^\d]/g, '') })} />
          </Field>
          <Field label="Show on billing screen">
            <Toggle checked={f.active !== false} onChange={(active) => set({ active })} label="Show on billing screen" />
          </Field>
        </div>
        <div class="variants">
          <div class="variants-head">
            <span class="field-label">Add-ons for every item here</span>
            <button type="button" class="link" onClick={() => set({ addons: [...f.addons, { n: '', p: '' }] })}>
              + Add
            </button>
          </div>
          <p class="field-hint">Shown as tap-to-add chips on each order line, e.g. Cheese slice ₹20.</p>
          {f.addons.map((a, i) => (
            <div class="variant-row" key={i}>
              <input placeholder="Add-on name" value={a.n} onInput={(e) => set({ addons: f.addons.map((x, j) => (j === i ? { ...x, n: e.currentTarget.value } : x)) })} />
              <input placeholder="₹" inputMode="decimal" value={a.p} onInput={(e) => set({ addons: f.addons.map((x, j) => (j === i ? { ...x, p: e.currentTarget.value.replace(/[^\d.]/g, '') } : x)) })} />
              <button type="button" class="icon-btn" aria-label="Remove" onClick={() => set({ addons: f.addons.filter((_, j) => j !== i) })}>
                <Icon name="x" size={16} />
              </button>
            </div>
          ))}
        </div>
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
            {busy ? 'Saving…' : 'Save category'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
