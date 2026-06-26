// history.js — persist analyzed scans in localStorage so they survive reloads.
const KEY = "depthscan_history_v1";
const MAX = 24;

export function loadAll() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; }
  catch { return []; }
}
function saveAll(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); }
  catch (e) { if (list.length > 1) saveAll(list.slice(1)); } // quota -> drop oldest
}
export function upsert(rec) {
  const list = loadAll();
  const i = list.findIndex((r) => r.id === rec.id);
  if (i >= 0) list[i] = rec; else list.push(rec);
  while (list.length > MAX) list.shift();
  saveAll(list);
  return list;
}
export function remove(id) {
  const list = loadAll().filter((r) => r.id !== id);
  saveAll(list);
  return list;
}
