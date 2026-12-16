// Stock items and recipes, cached on the device so the Stock screen opens
// instantly (and read-only) without internet. Every change goes through the
// server, which keeps the quantities right when several devices bill at once.
import { createStore } from './store.js';
import { load, save } from './local.js';
import { rest, rpc } from './api.js';
import { num, round2 } from './format.js';

export const UNITS = ['kg', 'g', 'L', 'ml', 'pcs', 'pack', 'box', 'dozen', 'bottle', 'tray'];
export const MOVE_KINDS = { P: 'Purchase', U: 'Used', W: 'Wasted', A: 'Count' };

const cached = load('dnd.stock', { items: [], recipes: [] });
export const stock = createStore({ items: cached.items, recipes: cached.recipes, loaded: false });

const normalise = (s) => ({ ...s, qty: num(s.qty), min_qty: num(s.min_qty), cost: num(s.cost) });

export async function loadStock() {
  const [items, recipes] = await Promise.all([
    rest('stock_items?select=*&order=name.asc'),
    rest('recipes?select=*'),
  ]);
  const next = { items: items.map(normalise), recipes: recipes.map((r) => ({ ...r, qty: num(r.qty) })) };
  save('dnd.stock', next);
  stock.set({ ...next, loaded: true });
  return next;
}

/** Puts one changed stock item (as the server returned it) into the cache. */
export function putStockItem(row) {
  const s = stock.get();
  const item = normalise(row);
  const items = s.items.some((i) => i.id === item.id) ? s.items.map((i) => (i.id === item.id ? item : i)) : [...s.items, item];
  items.sort((a, b) => a.name.localeCompare(b.name));
  save('dnd.stock', { items, recipes: s.recipes });
  stock.set({ items });
}

/** 'out' (nothing left), 'low' (at or under its alert level) or ''. */
export function stockState(s) {
  if (!s.active) return '';
  if (s.qty <= 0) return 'out';
  if (s.min_qty > 0 && s.qty <= s.min_qty) return 'low';
  return '';
}

export const lowCount = (items) => items.filter((s) => stockState(s)).length;

/** 1.5 kg, 12 pcs, 0.25 L */
export function qtyText(q, unit = '') {
  const n = Math.round(num(q) * 1000) / 1000;
  const s = n.toLocaleString('en-IN', { maximumFractionDigits: 3 });
  return unit ? `${s} ${unit}` : s;
}

/** Recipe rows for one menu item. */
export const recipeFor = (recipes, itemId) => recipes.filter((r) => r.item_id === itemId);

/**
 * Ingredient cost of one sale of an item (and size). Rows for every size ('')
 * count for all sizes; a size's own rows are added on top. Null when the item
 * has no recipe at all.
 */
export function recipeCost(rows, variant, items) {
  const use = rows.filter((r) => r.variant === '' || r.variant === (variant || ''));
  if (!rows.length) return null;
  const byId = new Map(items.map((s) => [s.id, s]));
  return round2(use.reduce((sum, r) => sum + r.qty * num(byId.get(r.stock_id)?.cost), 0));
}

export const stockMove = (p) => rpc('stock_move', { p });
