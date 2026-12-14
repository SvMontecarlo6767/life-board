/* Life Board – „↶ Rückgängig“. Eigenes Modul, direkt nach fb.js laden.
   Merkt sich vor jedem Speichern, das du selbst ausgelöst hast, den alten Stand des Dokuments (nur auf diesem Gerät,
   höchstens 15 Schritte, 24 Stunden). Der Knopf stellt den letzten Schritt wieder her und lädt die Seite neu.
   Automatisches Speichern (ohne Antippen), Theme-Wechsel und die Trainings-Zusammenfassung zählen nicht. */
(function () {
'use strict';
if (typeof fs === 'undefined' || !fs.doc) return;
const MAX = 15, KEEP = 24 * 3600e3, SHOW = 30 * 60e3, FRESH = 6000;
const rawDoc = fs.doc.bind(fs);
let gid = 0, gAt = 0, gType = '', chain = {}, hidden = 0, busy = false;
['click', 'change', 'input', 'keydown', 'pointerup'].forEach(t => document.addEventListener(t, e => {
  if (e.target && e.target.closest && e.target.closest('#lbUndo')) return;
  if (t === 'click' || t === 'change' || (t === 'keydown' && e.key === 'Enter')) { gid = Date.now() + Math.random(); gType = t } else if (t === 'input') { gType = t; if (Date.now() - gAt > FRESH) gid = Date.now() + Math.random() }
  gAt = Date.now();
}, true));
const key = () => { const u = typeof auth !== 'undefined' && auth.currentUser; return 'lb_undo_' + (u ? u.uid : '') };
const read = () => { try { return (JSON.parse(localStorage.getItem(key()) || '[]')).filter(g => Date.now() - g.at < KEEP) } catch (e) { return [] } };
function write(list) {
  list = list.slice(-MAX);
  while (list.length) { try { localStorage.setItem(key(), JSON.stringify(list)); return } catch (e) { list.shift() } }
  try { localStorage.removeItem(key()) } catch (e) {}
}
const stable = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, i) => (o[i] = x[i], o), {}) : x);
const snap = async ref => { const s = await Promise.race([ref.get(), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 3000))]); return s.exists ? s.data() : null };
const skip = (p, d) => /\/training\/summary$/.test(p) || (/\/settings\/main$/.test(p) && d && Object.keys(d).every(k => k === 'ui'));
function record(path, before, after, g) {
  const list = read(); let last = list[list.length - 1];
  const same = last && (last.id === g.id || (g.type === 'input' && last.type === 'input' && Date.now() - last.at < 10000 && last.docs.length === 1 && last.docs[0].path === path));
  if (!same) { last = { id: g.id, type: g.type, at: Date.now(), docs: [] }; list.push(last) }
  const d = last.docs.find(x => x.path === path);
  if (d) d.after = after; else last.docs.push({ path, before, after });
  last.at = Date.now(); hidden = 0; write(list); paint();
}
fs.doc = function (path) {
  const ref = rawDoc(path), oset = ref.set.bind(ref), odel = ref.delete ? ref.delete.bind(ref) : null;
  const wrap = (data, run) => {
    if (!gid || Date.now() - gAt > FRESH || document.visibilityState === 'hidden' || skip(path, data)) return run();
    const g = { id: gid, type: gType };
    const job = (chain[path] || Promise.resolve()).catch(() => {}).then(async () => {
      let before, ok = true; try { before = await snap(ref) } catch (e) { ok = false }
      const res = await run();
      if (ok) { try { const after = await snap(ref); if (stable(before) !== stable(after)) record(path, before, after, g) } catch (e) {} }
      return res;
    });
    chain[path] = job; return job;
  };
  ref.set = (data, opt) => wrap(data, () => opt ? oset(data, opt) : oset(data));
  if (odel) ref.delete = () => wrap(null, () => odel());
  return ref;
};

/* ---------- Knopf ---------- */
function what(g) {
  const p = g.docs.map(d => d.path).join(' ');
  const W = [[/training\/gym_/, 'Gym-Einheit'], [/training\/acts_/, 'Training-Eintrag'], [/plan\/t_/, 'Trainingsplan (Tag)'], [/plan\/v_|plan\/settings/, 'Trainingsplan'], [/training\/settings/, 'Training-Einstellungen'], [/\/journal\//, 'Check-in'], [/\/goals\//, 'Ziel'], [/calendar/i, 'Kalender']];
  return (W.find(w => w[0].test(p)) || [0, 'Letzte Änderung'])[1];
}
async function undo() {
  if (busy) return; const list = read(), g = list[list.length - 1]; if (!g) return paint();
  busy = true;
  try {
    let changed = false;
    for (const d of g.docs) { try { if (stable(await snap(rawDoc(d.path))) !== stable(d.after)) changed = true } catch (e) { changed = true } }
    const min = Math.round((Date.now() - g.at) / 60000);
    if (!confirm(what(g) + ' (' + (min < 1 ? 'gerade eben' : 'vor ' + min + ' min') + ') rückgängig machen?' + (changed ? '\n\nAchtung: Seitdem wurde hier noch etwas geändert. Das ginge mit verloren.' : ''))) return;
    for (const d of g.docs.slice().reverse()) { const r = rawDoc(d.path); if (d.before === null) await r.delete(); else await r.set(d.before) }
    write(list.slice(0, -1)); location.reload();
  } catch (e) { alert('Rückgängig hat nicht geklappt: ' + (e.code || e.message)) }
  finally { busy = false }
}
function paint() {
  if (!document.body) return;
  const list = read(), g = list[list.length - 1], on = g && g.at > hidden && Date.now() - g.at < SHOW;
  let el = document.getElementById('lbUndo');
  if (!on) { if (el) el.remove(); return }
  if (!el) {
    el = document.createElement('div'); el.id = 'lbUndo';
    el.style.cssText = 'position:fixed;left:12px;bottom:calc(84px + env(safe-area-inset-bottom));z-index:900;display:flex;align-items:center;border-radius:999px;background:rgba(14,22,34,.94);border:1px solid rgba(150,200,255,.35);box-shadow:0 6px 24px rgba(0,0,0,.45)';
    const css = 'background:none;border:0;color:#fff;font:600 14px/1 system-ui,sans-serif;min-height:44px;cursor:pointer;margin:0;box-shadow:none;';
    el.innerHTML = '<button type="button" id="lbUndoGo" style="' + css + 'padding:0 8px 0 16px">↶ Rückgängig</button><button type="button" id="lbUndoX" aria-label="Knopf ausblenden" style="' + css + 'min-width:40px;opacity:.6">✕</button>';
    document.body.appendChild(el);
    el.querySelector('#lbUndoGo').addEventListener('click', undo);
    el.querySelector('#lbUndoX').addEventListener('click', () => { hidden = Date.now(); paint() });
  }
}
if (typeof auth !== 'undefined' && auth.onAuthStateChanged) auth.onAuthStateChanged(() => setTimeout(paint, 0));
setInterval(paint, 60000);
window.LBUndo = { undo, list: read };
})();
