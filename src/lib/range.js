import { dayKey, addDays } from './format.js';

// Earliest date "All time" asks for. Daily totals are kept forever, so this
// simply means "from the very first sale".
export const BEGINNING = '2020-01-01';
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const monthName = (ym, withYear) => {
  const [y, m] = ym.split('-').map(Number);
  return withYear ? `${MONTHS[m - 1]} ${y}` : MONTHS[m - 1];
};

export const nextMonth = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};

export const prevMonth = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};

/** First and last day (YYYY-MM-DD) of a YYYY-MM month. */
export function monthRange(ym) {
  const [y, m] = ym.split('-').map(Number);
  return [`${ym}-01`, dayKey(new Date(y, m, 0))];
}

export function presetRange(p) {
  const today = dayKey();
  const d = new Date();
  switch (p) {
    case 'yesterday':
      return [addDays(today, -1), addDays(today, -1)];
    case '7d':
      return [addDays(today, -6), today];
    case 'month':
      return [dayKey(new Date(d.getFullYear(), d.getMonth(), 1)), today];
    case 'lastmonth':
      return [dayKey(new Date(d.getFullYear(), d.getMonth() - 1, 1)), dayKey(new Date(d.getFullYear(), d.getMonth(), 0))];
    case 'year':
      return [dayKey(new Date(d.getFullYear(), 0, 1)), today];
    case 'lastyear':
      return [dayKey(new Date(d.getFullYear() - 1, 0, 1)), dayKey(new Date(d.getFullYear() - 1, 11, 31))];
    case 'all':
      return [BEGINNING, today];
    default:
      return [today, today];
  }
}

export const PRESETS = [
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['7d', '7 days'],
  ['month', 'This month'],
  ['lastmonth', 'Last month'],
  ['year', 'This year'],
  ['lastyear', 'Last year'],
  ['all', 'All time'],
  ['custom', 'Custom'],
];
