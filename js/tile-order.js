// Order of the tool tiles on the home screen. The saved order is a list of
// tile keys kept in ui.tileOrder on this device. Tools added in a later
// version aren't in anyone's saved list, so they are slotted in next to the
// tile they follow by default instead of being lost or dumped at the end.

// Returns the default keys in the user's saved order.
// Saved keys for tools that no longer exist are dropped.
export function orderTiles(defaults, saved) {
  if (!Array.isArray(saved) || !saved.length) return [...defaults];
  const known = new Set(defaults);
  const out = [];
  for (const k of saved) if (known.has(k) && !out.includes(k)) out.push(k);
  defaults.forEach((k, i) => {
    if (out.includes(k)) return;
    // New tool: put it right after the tile that comes before it by default
    const prev = defaults.slice(0, i).reverse().find((p) => out.includes(p));
    out.splice(prev ? out.indexOf(prev) + 1 : 0, 0, k);
  });
  return out;
}

// Moves one key by delta places (-1 up, +1 down), clamped to the ends.
export function moveTile(order, key, delta) {
  const out = [...order];
  const from = out.indexOf(key);
  if (from < 0) return out;
  const to = Math.max(0, Math.min(out.length - 1, from + delta));
  out.splice(from, 1);
  out.splice(to, 0, key);
  return out;
}

// True when the order matches the default, so nothing needs saving.
export const isDefaultOrder = (order, defaults) => order.length === defaults.length && order.every((k, i) => k === defaults[i]);
