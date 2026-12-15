/* Life Board – Trainingsplan-Karte (oben im Training und im Check-in). Eigenes Modul: liest training/settings und training/gym_* nur,
   schreibt in users/{uid}/plan/ (v_JJJJ-MM-TT = Planversionen, t_JJJJ-MM-TT = Tage, settings = Einstellungen). Rechnen: plan-core.js.
   Einzige Ausnahme: eine eigene Einheit (z. B. Hyrox) ohne Whoop-Aufzeichnung wird zusätzlich als Einheit ins Training-Logbuch
   (training/acts_JJJJ) eingetragen – im Training über window.LBTrainingLog, im Check-in direkt (lesen, anhängen, schreiben).
   <section id="planCard" data-mode="compact"> (Check-in): Woche ansehen, Tage anpassen und abhaken – Bearbeiten der Vorlage nur im Training. */
(function () {
'use strict';
const P = window.PlanCore, $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = { base: '', versions: [], cur: null, draft: null, dirty: false, edit: false, tab: 'week', unit: null, set: P.cleanSettings({}), seeded: false, viewV: null, msg: '', err: false, busy: false, loaded: false,
  days: {}, hist: {}, back: 0, gym: [], adj: null, open: undefined, ux: new Set(), tmsg: {}, whoop: {}, whoopOk: false, whoopWait: null };
const WORKER = 'https://life-board-whoop.momo-haskamp.workers.dev';   // derselbe Worker wie im Training (nur lesen: /data)
const todayKey = () => P.berlinKey(Date.now());
const compact = () => { const h = $('planCard'); return !!(h && h.dataset.mode === 'compact') };
const fmtD = k => k ? k.slice(8, 10) + '.' + k.slice(5, 7) + '.' + k.slice(0, 4) : '';
const kindName = id => (P.KINDS.find(k => k.id === id) || {}).name || '';
const prioName = id => (P.PRIO.find(p => p.id === id) || {}).name || '';
const errText = e => (e && (e.code === 'permission-denied' || /permission|insufficient/i.test(e.message || ''))) ?
  'Firestore lässt den Zugriff auf „plan“ nicht zu. In der Firebase-Konsole → Firestore → Regeln prüfen, ob unter users/{uid} alle Sammlungen erlaubt sind, z. B. match /users/{uid}/{document=**} { allow read, write: if request.auth != null && request.auth.uid == uid; }' :
  ((e && (e.code || e.message)) || 'unbekannter Fehler');
const plan = () => S.edit ? S.draft : S.cur;
const planAt = k => S.seeded ? S.cur : (P.versionAt(S.versions, k) || S.cur);
const viewAt = k => P.todayView(planAt(k), k, S.days[k] || null, S.gym, P.whoopWorkouts(S.whoop, k));
const view = () => viewAt(todayKey());
/* „heute“, „morgen“, sonst Wochentag */
function dayWord(k, cap) { const t = todayKey(), w = k === t ? 'heute' : k === P.addDays(t, 1) ? 'morgen' : 'am ' + P.WD[P.wdOf(k)]; return cap ? w.charAt(0).toUpperCase() + w.slice(1) : w }
const defaultOpen = () => P.berlinHour(Date.now()) >= 18 ? P.addDays(todayKey(), 1) : todayKey();   // abends: morgen

/* ---------- Laden / Speichern ---------- */
async function load() {
  const u = await requireUser(); S.base = 'users/' + u.uid;
  try {
    const q = await fs.collection(S.base + '/plan').get();
    const vs = []; q.docs.forEach(d => { const x = d.data() || {}; if (/^v_\d{4}-\d{2}-\d{2}$/.test(d.id)) vs.push(Object.assign(P.clean(x), { from: d.id.slice(2), at: x.at || 0 })); else if (d.id === 'settings') S.set = P.cleanSettings(x); else if (/^t_\d{4}-\d{2}-\d{2}$/.test(d.id)) { S.hist[d.id.slice(2)] = x; S.days[d.id.slice(2)] = P.cleanDay(x) } });
    S.versions = P.sortVersions(vs);
    S.cur = P.versionAt(S.versions, todayKey()) || S.versions[S.versions.length - 1] || null;
    if (!S.cur) {   // noch kein Plan: Startplan vorschlagen (nicht gespeichert, bis du ihn übernimmst)
      let wo = []; try { const s = await fs.doc(S.base + '/training/settings').get(); wo = (s.exists && (s.data() || {}).workouts) || [] } catch (e) {}
      S.cur = P.seed(wo); S.seeded = true;
    }
  } catch (e) { S.msg = 'Plan konnte nicht geladen werden: ' + errText(e); S.err = true; S.cur = P.seed([]); S.seeded = true }
  await loadGym();
  S.loaded = true; draw(); autoLink();
  if (compact()) { if (S.whoopWait === null) S.whoopWait = true }   // Check-in: Whoop erst nach dem Morgen-Check (kommt über setWhoop)
  else await loadWhoop(u);
  draw(); window.__planReady = true;
}
/* Whoop der letzten 30 Tage aus dem Gerätespeicher (whoop-cache.js), frische Tage vom Worker – nur lesen */
async function loadWhoop(u) {
  if (!window.LBWhoop) return; const to = todayKey(), from = P.addDays(to, -30);
  const get = async (f, t) => { const tok = await u.getIdToken(), r = await fetch(WORKER + '/data?from=' + f + '&to=' + t, { headers: { Authorization: 'Bearer ' + tok } }); if (!r.ok) throw new Error('Whoop ' + r.status); return r.json() };
  try { S.whoop = await LBWhoop.load({ uid: u.uid, from, to, fetch: get }) || {}; S.whoopOk = true } catch (e) { S.whoop = {}; S.whoopOk = false }
}
/* Gym-Einheiten der letzten 90 Tage (training/gym_JJJJ) – nur lesen, nie schreiben */
async function loadGym() {
  const k = todayKey(), from = P.addDays(k, -90), out = [];
  for (const y of [...new Set([from.slice(0, 4), k.slice(0, 4)])]) {
    try { const g = await fs.doc(S.base + '/training/gym_' + y).get(); ((g.exists && (g.data() || {}).list) || []).filter(o => o && o.d >= from && o.d <= k).forEach(o => out.push({ id: o.i, date: o.d, plan: o.p || '', skip: Array.isArray(o.k) ? o.k : [], ex: (o.e || []).map(e => ({ n: e.n, s: e.s || [] })) })) } catch (e) {}
  }
  S.gym = out;
}
/* Neuer Gym-Eintrag passt zu einer geplanten Einheit: Verknüpfung im Tagesdokument festhalten (nur plan/, der Gym-Eintrag bleibt unberührt) */
function autoLink() {
  if (S.seeded || !S.gym.length) return; const k = todayKey(), v = view(), known = new Set((S.days[k] && S.days[k].gym) || []);
  if (v.slots.some(s => s.unit && s.gym && s.gym.some(g => !known.has(g.id)))) saveDay(k, true);
}
let gymT = 0;
function watchGym() {   // nach dem Speichern im Gym-Logbuch (gleiche Seite) und beim Zurückkehren in die App neu lesen
  const again = () => { clearTimeout(gymT); gymT = setTimeout(async () => { if (!S.loaded) return; const n = JSON.stringify(S.gym); await loadGym(); if (JSON.stringify(S.gym) !== n) { if (!S.edit) draw(); autoLink() } }, 1200) };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) again() });
  let tries = 0; const tryObs = () => { const m = $('mcontent'); if (!m) { if (++tries < 15) setTimeout(tryObs, 1000); return } new MutationObserver(again).observe(m, { childList: true }) };
  tryObs();
}
const dayT = {};
function saveDay(k, now) {
  clearTimeout(dayT[k]); S.tmsg[k] = 'speichert …'; tsay(k);
  dayT[k] = setTimeout(async () => {
    const doc = P.dayDoc(viewAt(k), planAt(k).from || null);
    try { await fs.doc(S.base + '/plan/t_' + k).set(JSON.parse(JSON.stringify(doc))); S.days[k] = P.cleanDay(doc); S.hist[k] = doc; S.tmsg[k] = 'für ' + dayWord(k) + ' gespeichert ✓' }
    catch (e) { S.tmsg[k] = 'Nicht gespeichert: ' + errText(e) }
    tsay(k);
  }, now ? 0 : 500);
}
function tsay(k) { const m = document.querySelector('#planCard [data-tmsg="' + k + '"]'); if (m) { m.textContent = S.tmsg[k] || ''; m.className = 'mu pn-tmsg' + (/^Nicht/.test(S.tmsg[k] || '') ? ' err' : '') } }
async function savePlan() {
  if (S.busy) return; const k = todayKey(), src = S.edit ? S.draft : S.cur;
  const empty = src.units.reduce((n, u) => n + u.ex.filter(e => !String(e.n || '').trim()).length, 0);
  const v = Object.assign(P.clean(src), { from: k, at: Date.now() });
  S.busy = true; say('Speichere …');
  try {
    await fs.doc(S.base + '/plan/v_' + k).set(JSON.parse(JSON.stringify(v)));
    S.versions = P.sortVersions(S.versions.filter(x => x.from !== k).concat([v])); S.cur = v; S.draft = null; S.dirty = false; S.edit = false; S.seeded = false; S.unit = null;
    say('✓ Gespeichert – gilt ab heute (' + P.WD[P.wdOf(k)] + ', ' + fmtD(k) + ')' + (empty ? '. ' + empty + ' Übung(en) ohne Namen wurden weggelassen.' : '.'));
  } catch (e) { say('Nicht gespeichert: ' + errText(e), true) }
  S.busy = false; draw();
}
async function saveSettings() {
  try { await fs.doc(S.base + '/plan/settings').set(JSON.parse(JSON.stringify(S.set))); say('✓ Einstellungen gespeichert.') } catch (e) { say('Einstellungen nicht gespeichert: ' + errText(e), true) }
  draw();
}
function say(t, err) { S.msg = t || ''; S.err = !!err; const m = $('pnMsg'); if (m) { m.textContent = S.msg; m.className = 'msg' + (S.err ? ' err' : '') } }

/* ---------- Anzeige ---------- */
const r1 = v => String(Math.round(v * 10) / 10).replace('.', ',');
/* Aussehen je Art: Farbe als „R G B“ und Symbol */
const KSTY = { kraft: ['255 154 92', '🏋️'], iso: ['127 227 255', '🧱'], z2: ['79 209 197', '🚴'], lauf: ['94 230 168', '🏃'], sport: ['232 220 80', '⚽'], hiit: ['255 112 196', '⚡'], mobil: ['111 168 255', '🧘'], prae: ['181 140 255', '🛡️'], sonst: ['143 166 189', '✨'] };
const kst = kind => KSTY[kind] || KSTY.sonst;
const ZONE_RGB = { 'grün': '31 191 133', gelb: '255 196 60', rot: '255 90 80' };
/* Ø Whoop-Strain je Einheit aus früheren Zuordnungen (ab 2 Mal) */
function unitStrain(id) { const v = []; Object.keys(S.hist).forEach(k => ((S.hist[k] || {}).done || []).forEach(x => { if (x.u === id && x.whoop && typeof x.whoop.strain === 'number') v.push(x.whoop.strain) })); return v.length >= 2 ? { avg: v.reduce((a, b) => a + b, 0) / v.length, n: v.length } : null }
const strainOn = k => { const c = (S.whoop[k] || {}).cycle; return c && c.score && typeof c.score.strain === 'number' ? c.score.strain : null };
/* Wochenfortschritt Mo–So: geplant (ohne weggelassene) und erledigt, je Tag ein Zustand */
function weekStats() {
  const t = todayKey(), mon = P.addDays(t, -P.wdOf(t)), days = []; let plan = 0, done = 0;
  for (let i = 0; i < 7; i++) {
    const k = P.addDays(mon, i), v = viewAt(k), live = v.slots.filter(x => x.unit && !x.skip), hd = new Set(((S.hist[k] || {}).done || []).map(x => x.u));
    const ow = k <= t ? v.own.length : 0, n = live.length + ow, d = live.filter(x => x.done || hd.has(x.unit.id)).length + ow; plan += n; done += d;   // eigene Einheiten = erledigt
    days.push({ k, n, d, st: !n ? 'rest' : d >= n ? 'done' : d ? 'part' : k < t ? 'miss' : 'plan' });
  }
  return { plan, done, days };
}
function weekBar() {
  if (S.seeded) return '';
  const w = weekStats(), C = 2 * Math.PI * 20, f = w.plan ? Math.min(1, w.done / w.plan) : 0, tip = { done: 'erledigt', part: 'teilweise', miss: 'verpasst', plan: 'geplant', rest: 'Pause' };
  return '<div class="pn-wkprog"><svg viewBox="0 0 50 50" width="54" height="54" aria-hidden="true"><circle cx="25" cy="25" r="20" class="pn-ring0"/><circle cx="25" cy="25" r="20" class="pn-ring1" stroke-dasharray="' + (C * f).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 25 25)"/><text x="25" y="29" text-anchor="middle">' + w.done + '/' + w.plan + '</text></svg>' +
    '<div class="pn-wkt"><b>' + w.done + ' von ' + w.plan + ' ' + (w.plan === 1 ? 'Einheit' : 'Einheiten') + '</b><small>diese Woche (Mo–So)</small><div class="pn-dots">' + w.days.map(d => '<span class="pn-dot ' + d.st + (d.k === todayKey() ? ' now' : '') + '" title="' + P.WD[P.wdOf(d.k)] + ': ' + tip[d.st] + '"><i></i><small>' + P.WD[P.wdOf(d.k)].charAt(0) + '</small></span>').join('') + '</div></div></div>';
}
const wkText = w => [w.sport, w.min ? w.min + ' min' : '', w.strain != null ? 'Strain ' + r1(w.strain) : ''].filter(Boolean).join(' · ');
function sugBox(v) {
  const r = P.suggest({ plan: planAt(v.key), view: v, days: S.whoop, set: S.set, hist: S.hist }), F = r.facts;
  const vals = [F.rec != null ? 'Recovery ' + Math.round(F.rec) + ' %' + (r.zone ? ' (' + r.zone + ')' : '') : '', F.perf != null ? 'Schlaf ' + Math.round(F.perf) + ' %' : '', F.bed != null ? 'eingeschlafen ' + P.clockOf(F.bed) : '', F.strainY != null ? 'Strain gestern ' + r1(F.strainY) : ''].filter(Boolean);
  let h = '<div class="mu pn-facts">' + (vals.length ? esc(vals.join(' · ')) : S.whoopWait ? 'Recovery und Vorschläge dazu erscheinen nach deinem Morgen-Check.' : S.whoopOk ? 'Whoop-Werte von heute fehlen noch – Vorschläge, die Recovery oder Schlaf brauchen, warten darauf.' : 'Keine Whoop-Daten – nur „heute kurz“ und Hinweise aus deinem Plan.') + '</div>';
  r.open.forEach(x => {
    h += '<div class="pn-sug" data-sug="' + x.id + '"><b>' + esc(x.title) + '</b><div class="pn-why">Grund: ' + esc(x.why.join(' · ')) + '</div>' +
      (x.ops.length ? '<div class="pn-d">Vorschlag: ' + esc(x.ops.map(o => o.text).join(' · ')) + '</div>' : '') +
      '<div class="btns"><button type="button" class="primary" data-a="sugok" data-k="' + v.key + '" data-r="' + x.id + '">Übernehmen</button><button type="button" data-a="sugno" data-k="' + v.key + '" data-r="' + x.id + '">Ignorieren</button></div></div>';
  });
  r.decided.forEach(x => { h += '<div class="mu pn-sugd">' + (x.d === 'ok' ? '✓ übernommen: ' : '✕ ignoriert: ') + esc(x.title) + ' <button type="button" class="txt" data-a="sugundo" data-k="' + v.key + '" data-r="' + x.id + '">Entscheidung zurücknehmen</button></div>' });
  return h;
}
/* Kurzfassung eines Tages für die Wochenliste */
function daySum(v) {
  const own = v.own.map(o => '<span class="pn-s-done">✓ ' + kst(o.kind)[1] + ' ' + esc(o.n) + '</span>');
  if (!v.slots.length) return own.length ? own.join(' + ') : 'Pause';
  return v.slots.map(s => {
    const chosen = s.alts.length < 2 || (v.day.pick && v.day.pick[s.key] !== undefined);
    if (!chosen) return s.alts.map(a => { const u = a === '' ? null : P.unitById(planAt(v.key), a); return u ? kst(u.kind)[1] + ' ' + esc(u.name) : 'nichts' }).join(' / ');
    if (!s.unit) return 'Pause';
    return '<span class="' + (s.skip ? 'pn-s-skip' : s.done ? 'pn-s-done' : '') + '">' + (s.skip ? '✕ ' : s.done ? '✓ ' : '') + kst(s.unit.kind)[1] + ' ' + esc(s.unit.name) + '</span>';
  }).concat(own).join(' + ');
}
function unitPanel(v, s, A, past) {
  const u = s.unit, k = v.key, id = esc(u.id), open = A || S.ux.has(k + '|' + u.id), word = dayWord(k);
  const nEx = s.ex.filter(x => !x.skip && x.sets > 0).length;
  let h = '<div class="pn-urow"><button type="button" class="pn-uname" data-a="uex" data-k="' + k + '" data-u="' + id + '" aria-expanded="' + open + '"><b' + (s.skip ? ' class="pn-strike"' : '') + '><span class="pn-ico" aria-hidden="true">' + kst(u.kind)[1] + '</span> ' + esc(u.name) + '</b>' + (s.extra ? '<span class="pn-xtra">zusätzlich</span>' : '') + '<span class="mu pn-meta">' + esc([u.ex.length ? nEx + '/' + u.ex.length + ' Übungen' : '', s.min != null ? s.min + ' min' : u.min ? u.min + ' min' : '', (us => us ? 'Ø Strain ' + r1(us.avg) + ' (' + us.n + '×)' : '')(unitStrain(u.id))].filter(Boolean).join(' · ')) + (u.ex.length ? (open ? ' ▾' : ' ▸') : '') + '</span></button>' +
    (s.skip ? '<button type="button" data-a="uskip" data-k="' + k + '" data-u="' + id + '">Doch machen</button>' : past ? '<button type="button" class="pn-done' + (s.done ? ' on' : '') + (S.pop === k + '|' + u.id && s.done ? ' pn-pop' : '') + '" data-a="udone" data-k="' + k + '" data-u="' + id + '" aria-pressed="' + s.done + '"' + (s.gym.length || s.whoop ? ' disabled title="aus Gym-Log bzw. Whoop"' : '') + '>' + (s.done ? '✓ erledigt' : 'erledigt?') + '</button>' : '') + '</div>';
  if (u.kind === 'z2' && (S.set.z2lo || S.set.z2hi)) h += '<div class="pn-d">Puls ' + (S.set.z2lo || '?') + '–' + (S.set.z2hi || '?') + ' bpm</div>';
  if (s.gym.length) h += '<div class="pn-d">🔗 Gym-Eintrag: ' + esc(s.gym.map(g => (g.plan || 'Gym') + ' · ' + g.ex.reduce((n, e) => n + e.s.length, 0) + ' Sätze').join(', ')) + '</div>';
  if (s.whoop) h += '<div class="pn-row pn-wk"><span class="pn-d">⌚ Whoop: ' + esc(wkText(s.whoop)) + '</span><button type="button" class="txt" data-a="wdel" data-k="' + k + '" data-u="' + id + '">Zuordnung lösen</button></div>';
  if (open && !s.skip && s.ex.length) h += '<ul class="pn-ex pn-tex">' + s.ex.map(x => {
    const ch = x.sets !== x.e.sets, ea = ' data-k="' + k + '" data-u="' + id + '" data-e="' + esc(x.e.id) + '"';
    return '<li class="' + (x.skip ? 'pn-off' : '') + '"><span class="pn-n">' + esc(x.e.n) + '</span><span class="pn-d">' + (x.skip ? word + ' weggelassen' : (ch ? '<s>' + x.e.sets + '</s> ' : '') + x.sets + ' ' + (x.sets === 1 ? 'Satz' : 'Sätze') + (x.e.amt ? ' · ' + esc(x.e.amt) : '') + (x.gym != null ? ' · Gym: ' + x.gym : '') + (x.e.note ? ' · <i>' + esc(x.e.note) + '</i>' : '')) + '</span>' +
      (A ? '<span class="pn-tact">' + (x.skip ? '' : '<button type="button" data-a="tsets"' + ea + ' data-d="-1" aria-label="ein Satz weniger">−</button><button type="button" data-a="tsets"' + ea + ' data-d="1" aria-label="ein Satz mehr">+</button>') + '<button type="button" data-a="exskip"' + ea + '>' + (x.skip ? 'doch machen' : 'weglassen') + '</button></span>' : (x.e.prio !== 'norm' ? '<span class="pn-p ' + x.e.prio + '">' + esc(prioName(x.e.prio)) + '</span>' : '')) + '</li>';
  }).join('') + '</ul>';
  if (open && !s.skip && k === todayKey() && window.TrainingGym && ['kraft', 'iso'].includes(u.kind) && s.ex.some(x => x.e.gym)) h += '<div class="pn-row"><button type="button" data-a="gymgo" data-u="' + id + '">🏋️ ' + esc(u.name) + ' im Gym-Logbuch eintragen</button></div>';
  if (s.done && !s.gym.length) h += '<div class="pn-rate"><div class="mu" style="font-size:12.5px">Wie anstrengend? <small>optional</small></div><div class="seg pn-rpe" role="group" aria-label="Anstrengung 1 bis 10">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => '<button type="button" data-a="urpe" data-k="' + k + '" data-u="' + id + '" data-v="' + n + '" aria-pressed="' + (s.rpe === n) + '">' + n + '</button>').join('') + '</div>' +
    '<input type="text" class="pn-note" maxlength="160" data-un="' + id + '" data-k="' + k + '" value="' + esc(s.note) + '" placeholder="Notiz, z. B. Long Run 12 km, Intervalle 6 × 800 m" aria-label="Notiz zu ' + esc(u.name) + '"></div>';
  if (s.extra) h += '<div class="pn-row"><button type="button" class="txt" data-a="xdel" data-k="' + k + '" data-u="' + id + '">„' + esc(u.name) + '“ wieder entfernen</button></div>';
  else if (A && !s.skip) h += '<div class="pn-row"><button type="button" data-a="uskip" data-k="' + k + '" data-u="' + id + '">' + esc(u.name) + ' ' + word + ' weglassen</button></div>';
  return h;
}
function dayPanel(k) {
  const v = viewAt(k), p = planAt(k), A = S.adj === k && !S.seeded, isToday = k === todayKey(), past = k <= todayKey();
  const any = !S.seeded && v.slots.some(s => s.unit);
  let h = '<div class="pn-dbody">';
  if (any) h += '<div class="pn-row pn-tools">' + (isToday ? '<button type="button" class="chip' + (v.day.short ? ' on' : '') + '" data-a="short" data-k="' + k + '" aria-pressed="' + !!v.day.short + '">⏱ heute kurz</button>' : '') + '<button type="button" data-a="adj" data-k="' + k + '" aria-pressed="' + A + '">' + (A ? '✓ Fertig' : '✎ ' + dayWord(k, true) + ' anpassen') + '</button></div>';
  if (any && isToday) h += sugBox(v);
  if (!v.slots.length && S.seeded) return h + '<div class="mu">Kein Training geplant.</div></div>';
  if (!v.slots.length && !v.own.length) h += '<div class="mu">Kein Training geplant.</div>';
  if (S.seeded) return h + '<div class="mu pn-d">Anpassen und Abhaken geht, sobald der Plan übernommen ist' + (compact() ? ' (im Training).' : '.') + '</div>' + v.slots.map(s => '<div class="pn-slot">' + s.alts.map(a => esc(a === '' ? 'nichts' : (P.unitById(p, a) || {}).name || '?')).join(' <span class="pn-or2">oder</span> ') + '</div>').join('') + '</div>';
  v.slots.forEach(s => {
    h += '<div class="pn-slot"' + (s.unit ? ' style="--k:' + kst(s.unit.kind)[0] + '"' : '') + '>';
    if (s.alts.length > 1) h += '<div class="chips pn-pick" role="group" aria-label="Alternative wählen">' + s.alts.map(a => '<button type="button" class="chip' + (a === s.pick ? ' on' : '') + '" aria-pressed="' + (a === s.pick) + '" data-a="pick" data-k="' + k + '" data-s="' + esc(s.key) + '" data-u="' + esc(a) + '">' + esc(a === '' ? 'nichts' : (P.unitById(p, a) || {}).name || '?') + '</button>').join('') + '</div>';
    h += s.unit ? unitPanel(v, s, A, past) : '<div class="mu pn-none">' + (s.alts.length > 1 ? dayWord(k) + ' nichts' : '') + '</div>';
    h += '</div>';
  });
  // Einheit dazu, die nicht im Plan stand (z. B. spontan Zone 2 gemacht)
  const onDay = new Set(); v.slots.forEach(s => s.alts.forEach(a => onDay.add(a)));
  const addable = p.units.filter(u => !onDay.has(u.id));
  if (addable.length) h += '<div class="pn-row pn-addrow"><select class="pn-add" data-a="xadd" data-k="' + k + '" aria-label="Einheit hinzufügen, die nicht im Plan steht"><option value="__">+ Zusätzliche Einheit …</option>' + addable.map(u => '<option value="' + esc(u.id) + '">' + esc(u.name) + '</option>').join('') + '</select></div>';
  // Eigene Einheiten (frei, z. B. Hyrox) – heute und früher
  if (past) h += ownBlock(v, k);
  // Whoop-Einheiten des Tages einer Plan-Einheit zuordnen
  const cand = v.slots.filter(s => s.unit && !s.skip && !s.whoop);
  if (past && v.wkFree.length) h += '<div class="pn-wkbox"><div class="mu" style="font-size:12.5px">Whoop-Einheiten ' + dayWord(k) + ' – antippen, wozu sie gehören:</div>' + v.wkFree.map(w => '<div class="pn-wkrow"><span>⌚ ' + esc(wkText(w)) + '</span>' + (cand.length ? '<div class="chips">' + cand.map(s => '<button type="button" class="chip" data-a="wset" data-k="' + k + '" data-w="' + esc(w.id) + '" data-u="' + esc(s.unit.id) + '">→ ' + esc(s.unit.name) + '</button>').join('') + '</div>' : '<span class="mu" style="font-size:12.5px">keine offene Einheit</span>') + '</div>').join('') + '</div>';
  if (v.devs.length) {
    h += '<div class="pn-dev"><b>Abweichung ' + dayWord(k) + ':</b> ' + esc(v.devs.map(d => d.text).join(' · ')) + '</div>';
    h += '<div class="pn-row"><span class="mu" style="font-size:13px">Grund (optional):</span>' + P.REASONS.map(r => '<button type="button" class="chip' + (v.reason === r.id ? ' on' : '') + '" aria-pressed="' + (v.reason === r.id) + '" data-a="reason" data-k="' + k + '" data-r="' + r.id + '">' + r.name + '</button>').join('') + '</div>';
  }
  const dd = S.days[k];
  if (A && dd && (Object.keys(dd.units).length || Object.keys(dd.pick).length)) h += '<div class="pn-row"><button type="button" class="txt" data-a="treset" data-k="' + k + '">' + dayWord(k, true) + ' zurück auf den Plan</button></div>';
  return h + '<div class="mu pn-tmsg" data-tmsg="' + k + '" aria-live="polite">' + esc(S.tmsg[k] || '') + '</div></div>';
}
function overview() {
  const t = todayKey(), open = S.open === undefined ? defaultOpen() : S.open;
  let h = '<div class="pn-top"><h2 style="margin:0">📋 Trainingsplan</h2>' + (compact() ? '<a class="pn-link" href="training.html?v=5">✎ Plan bearbeiten</a>' : '<button type="button" data-a="edit">✎ Bearbeiten</button>') + '</div>';
  if (S.seeded) h += compact() ? '<div class="pn-info">Dein Startplan ist noch nicht übernommen. Im Training prüfen und übernehmen.</div>' : '<div class="pn-info">Das ist dein Startplan aus deinen Angaben. Noch nicht gespeichert. Prüf ihn kurz und übernimm ihn, dann gilt er ab heute.<div class="btns"><button type="button" class="primary" data-a="adopt">Startplan übernehmen</button><button type="button" data-a="edit">Erst anpassen</button></div></div>';
  h += weekBar();
  const F = S.whoopWait ? null : P.facts(S.whoop, t), zn = F && F.rec != null ? P.zone(F.rec, S.set.rules.a) : null;
  /* Fenster: ab Montag dieser Woche (S.back = so viele Wochen früher) bis 6 Tage nach heute – vergangene Tage lassen sich genauso abhaken und ergänzen */
  const keys = [], first = P.addDays(P.addDays(t, -P.wdOf(t)), -7 * S.back), last = P.addDays(t, 6); for (let k = first; k <= last; k = P.addDays(k, 1)) keys.push(k);
  const vs = [], mins = []; for (let i = 0; i < keys.length; i++) { const v = viewAt(keys[i]); vs.push(v); mins.push(v.slots.reduce((n, x) => n + (x.unit && !x.skip ? (x.min != null ? x.min : x.unit.min || P.slotMin(x)) : 0), 0) + v.own.reduce((n, o) => n + (o.min || (o.whoop && o.whoop.min) || 0), 0)) }
  const maxMin = Math.max(60, ...mins);
  h += '<div class="pn-row pn-earlier"><button type="button" data-a="earlier">‹ Frühere Woche anzeigen</button>' + (S.back ? '<button type="button" class="txt" data-a="earlier0">Frühere Wochen ausblenden</button>' : '') + '<span class="mu pn-d">ab ' + fmtD(first) + '</span></div>';
  h += '<div class="pn-days">';
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i], v = vs[i], isT = k === t, isOpen = open === k, live = v.slots.filter(x => x.unit && !x.skip);
    const cols = live.map(x => 'rgb(' + kst(x.unit.kind)[0] + ')').concat(v.own.map(o => 'rgb(' + kst(o.kind)[0] + ')')), stripe = cols.length ? (cols.length === 1 ? cols[0] : 'linear-gradient(' + cols.map((c, j) => c + ' ' + (j * 100 / cols.length) + '% ' + ((j + 1) * 100 / cols.length) + '%').join(',') + ')') : 'transparent';
    const hard = live.some(x => x.unit.hard) || v.own.some(o => o.load && o.load.hard), st = k <= t && !S.whoopWait ? strainOn(k) : null;
    const load = mins[i] ? '<span class="pn-load" title="Belastung"><i style="width:' + Math.round(mins[i] / maxMin * 100) + '%" class="' + (hard ? 'hard' : 'easy') + '"></i></span><small class="pn-lt">' + (st != null ? 'Strain ' + r1(st) + ' · ' : '') + '≈ ' + mins[i] + ' min' + (hard ? ' · hart' : '') + '</small>' : (st != null ? '<small class="pn-lt">Strain ' + r1(st) + '</small>' : '');
    h += '<div class="pn-day' + (isOpen ? ' open' : '') + (isT ? ' today' : '') + (k < t ? ' past' : '') + (isT && zn ? ' zoned' : '') + '" data-day="' + k + '" style="--stripe:' + stripe + (isT && zn ? ';--zone:' + ZONE_RGB[zn] : '') + '"><button type="button" class="pn-dh" data-a="dopen" data-k="' + k + '" aria-expanded="' + isOpen + '"><span class="pn-dw"><b>' + (isT ? 'Heute' : k === P.addDays(t, 1) ? 'Morgen' : k === P.addDays(t, -1) ? 'Gestern' : P.WD[P.wdOf(k)]) + '</b><small>' + (Math.abs(i - keys.indexOf(t)) < 2 ? P.WD[P.wdOf(k)] + ' ' : '') + k.slice(8, 10) + '.' + k.slice(5, 7) + '.</small></span><span class="pn-mid"><span class="pn-sum">' + daySum(v) + '</span>' + load + '</span><span class="pn-chev" aria-hidden="true">' + (isOpen ? '▾' : '▸') + '</span></button>' + (isOpen ? dayPanel(k) : '') + '</div>';
  }
  h += '</div>';
  if (!S.seeded && S.cur.from) h += '<div class="mu pn-foot">Plan gilt seit ' + fmtD(S.cur.from) + ' · ' + S.versions.length + ' ' + (S.versions.length === 1 ? 'Version' : 'Versionen') + ' · Einheit antippen zeigt die Übungen</div>';
  return h;
}

/* ---------- Eigene Einheit (frei eingetragen, z. B. Hyrox) ---------- */
const SPORT_OF = { kraft: 'Kraft', iso: 'Isometrie', z2: 'Rad', lauf: 'Lauf', sport: 'Fußball', hiit: 'HIIT', mobil: 'Yoga', prae: 'Sonstiges', sonst: 'Sonstiges' };   // Art -> Sportart im Training-Logbuch
const LOADCLS = ['l0', 'l1', 'l2', 'l3'];
function ownNames() {   // frühere eigene Einheiten als schnelle Vorschläge (neueste zuerst)
  const m = new Map();
  Object.keys(S.days).sort().reverse().forEach(k => (S.days[k].own || []).forEach(o => { const key = o.n.toLowerCase(); if (!m.has(key)) m.set(key, o) }));
  return [...m.values()].slice(0, 6);
}
function ownBlock(v, k) {
  let h = '';
  v.own.forEach(o => {
    const L = o.load;
    h += '<div class="pn-slot pn-own" style="--k:' + kst(o.kind)[0] + '"><div class="pn-urow"><b><span class="pn-ico" aria-hidden="true">' + kst(o.kind)[1] + '</span> ' + esc(o.n) + '</b><span class="pn-xtra">eigene</span>' +
      '<span class="mu pn-meta">' + esc([o.min ? o.min + ' min' : (o.whoop && o.whoop.min ? o.whoop.min + ' min' : ''), o.rpe ? 'Anstrengung ' + o.rpe : '', o.whoop ? '⌚ ' + o.whoop.sport : '', o.log ? 'im Logbuch' : ''].filter(Boolean).join(' · ')) + '</span></div>' +
      (L ? '<div class="pn-loadtxt ' + LOADCLS[L.i] + '"><b>Belastung: ' + L.level + '</b> <span class="mu">' + esc(L.text) + '</span></div>' : '') +
      '<div class="pn-row"><button type="button" class="txt" data-a="odel" data-k="' + k + '" data-o="' + esc(o.id) + '">„' + esc(o.n) + '“ entfernen</button></div></div>';
  });
  if (S.ownForm !== k) return h + '<div class="pn-row"><button type="button" class="chip" data-a="oopen" data-k="' + k + '">+ Eigene Einheit (z. B. Hyrox)</button></div>';
  const D = S.ownDraft, rec = ownNames(), L = P.ownLoad({ min: D.min || (D.wh && ((v.wk.find(w => w.id === D.wh) || {}).min)) || null, rpe: D.rpe, strain: D.wh ? (v.wk.find(w => w.id === D.wh) || {}).strain : null });
  h += '<div class="pn-ownf" data-k="' + k + '"><b>Eigene Einheit ' + dayWord(k) + '</b>' +
    (rec.length ? '<div class="chips">' + rec.map(o => '<button type="button" class="chip" data-a="ofill" data-k="' + k + '" data-n="' + esc(o.n) + '" data-kind="' + o.kind + '" data-min="' + (o.min || '') + '">' + kst(o.kind)[1] + ' ' + esc(o.n) + '</button>').join('') + '</div>' : '') +
    '<div class="pn-row"><input type="text" class="pn-grow" maxlength="40" placeholder="Name, z. B. Hyrox" data-of="n" value="' + esc(D.n) + '" aria-label="Name der Einheit"></div>' +
    '<div class="pn-row"><select data-of="kind" aria-label="Art">' + P.KINDS.map(x => '<option value="' + x.id + '"' + (x.id === D.kind ? ' selected' : '') + '>' + kst(x.id)[1] + ' ' + esc(x.name) + '</option>').join('') + '</select>' +
    '<input type="number" inputmode="numeric" min="1" max="600" placeholder="Minuten" data-of="min" value="' + (D.min || '') + '" aria-label="Dauer in Minuten" style="width:110px"></div>' +
    '<div class="mu pn-d">Anstrengung (1 = ganz locker, 10 = maximal)</div><div class="seg pn-rpe" role="group" aria-label="Anstrengung">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(r => '<button type="button" data-a="orpe" data-k="' + k + '" data-r="' + r + '" aria-pressed="' + (D.rpe === r) + '">' + r + '</button>').join('') + '</div>' +
    (v.wkFree.length || D.wh ? '<div class="mu pn-d">Von Whoop aufgezeichnet? Antippen, dann zählen Strain und Dauer von Whoop (und nichts doppelt im Logbuch):</div><div class="chips">' + v.wk.filter(w => v.wkFree.includes(w) || w.id === D.wh).map(w => '<button type="button" class="chip' + (w.id === D.wh ? ' on' : '') + '" aria-pressed="' + (w.id === D.wh) + '" data-a="owh" data-k="' + k + '" data-w="' + esc(w.id) + '">⌚ ' + esc(wkText(w)) + '</button>').join('') + '</div>' : '') +
    '<div class="pn-loadtxt ' + (L ? LOADCLS[L.i] : '') + '" data-oload="' + k + '">' + (L ? '<b>Belastung: ' + L.level + '</b> <span class="mu">' + esc(L.text) + '</span>' : '<span class="mu">Belastung erscheint, sobald Dauer und Anstrengung da sind.</span>') + '</div>' +
    (!D.wh ? '<div class="mu pn-d">Ohne Whoop-Aufzeichnung kommt die Einheit zusätzlich ins Training-Logbuch (Form, Belastung, Wochenziel).</div>' : '') +
    '<div class="btns"><button type="button" class="primary" data-a="osave" data-k="' + k + '">Speichern</button><button type="button" data-a="ocancel" data-k="' + k + '">Abbrechen</button></div></div>';
  return h;
}
function ownPreview(k) {
  const el = document.querySelector('#planCard [data-oload="' + k + '"]'); if (!el) return;
  const v = viewAt(k), D = S.ownDraft, w = D.wh ? v.wk.find(x => x.id === D.wh) || {} : {}, L = P.ownLoad({ min: D.min || w.min || null, rpe: D.rpe, strain: D.wh ? w.strain : null });
  el.className = 'pn-loadtxt ' + (L ? LOADCLS[L.i] : ''); el.innerHTML = L ? '<b>Belastung: ' + L.level + '</b> <span class="mu">' + esc(L.text) + '</span>' : '<span class="mu">Belastung erscheint, sobald Dauer und Anstrengung da sind.</span>';
}
/* Training-Logbuch: im Training über die Seite selbst (LBTrainingLog), sonst direkt in training/acts_JJJJ */
async function logAdd(o) {
  if (window.LBTrainingLog) return await window.LBTrainingLog.add(o);
  const t = o.date === todayKey() ? Date.now() : Date.parse(o.date + 'T17:00:00Z'), id = 'm' + t.toString(36) + Math.random().toString(36).slice(2, 6), ref = fs.doc(S.base + '/training/acts_' + new Date(t).getUTCFullYear());
  const snap = await ref.get(), list = ((snap.exists && (snap.data() || {}).list) || []).slice();
  list.push({ i: id, t, r: o.sport, n: o.name || '', k: null, s: Math.round(o.min * 60), h: null, m: null, e: null, c: null, g: null, q: null, p: null, x: o.rpe || null, w: null, o: null, f: null, no: null, ok: null });
  await ref.set({ list: JSON.parse(JSON.stringify(list)) }); return id;
}
async function logRemove(id, date) {
  if (!id) return; if (window.LBTrainingLog) return await window.LBTrainingLog.remove(id);
  for (const y of [date.slice(0, 4), String(+date.slice(0, 4) + 1), String(+date.slice(0, 4) - 1)]) {
    const ref = fs.doc(S.base + '/training/acts_' + y), snap = await ref.get(); if (!snap.exists) continue;
    const list = (snap.data() || {}).list || []; if (!list.some(a => a.i === id)) continue;
    await ref.set({ list: list.filter(a => a.i !== id) }); return;
  }
}
async function ownSave(k) {
  const D = S.ownDraft, v = viewAt(k), w = D.wh ? v.wk.find(x => x.id === D.wh) : null, n = String(D.n || '').trim();
  const min = D.min || (w && w.min) || null;
  if (!n) { S.tmsg[k] = 'Bitte einen Namen eintragen (z. B. Hyrox).'; tsay(k); return }
  if (!min) { S.tmsg[k] = 'Bitte die Dauer in Minuten eintragen.'; tsay(k); return }
  if (!w && !D.rpe) { S.tmsg[k] = 'Bitte die Anstrengung (1–10) antippen – daraus schätzt das Board die Belastung.'; tsay(k); return }
  const o = { id: P.uid('o'), n, kind: D.kind || 'sonst', min, rpe: D.rpe || null };
  if (w) { o.wh = w.id; if (w.strain != null) o.strain = w.strain }
  else { S.tmsg[k] = 'trägt ins Logbuch ein …'; tsay(k); try { o.log = await logAdd({ date: k, sport: SPORT_OF[o.kind] || 'Sonstiges', name: n, min, rpe: o.rpe }) } catch (e) { S.tmsg[k] = 'Logbuch: nicht eingetragen (' + errText(e) + ') – im Plan trotzdem gespeichert.' } }
  const d = P.cleanDay(S.days[k] || {}); d.own.push(o); S.days[k] = P.cleanDay(d); S.ownForm = null; S.ownDraft = null;
  saveDay(k, true); draw();
}
async function ownDel(k, id) {
  const d = P.cleanDay(S.days[k] || {}), o = d.own.find(x => x.id === id); if (!o) return;
  if (!confirm('„' + o.n + '“ ' + dayWord(k) + ' entfernen?' + (o.log ? ' Der Eintrag im Training-Logbuch wird auch gelöscht.' : ''))) return;
  if (o.log) { try { await logRemove(o.log, k) } catch (e) { S.tmsg[k] = 'Logbuch-Eintrag nicht gelöscht: ' + errText(e); tsay(k) } }
  d.own = d.own.filter(x => x.id !== id); S.days[k] = P.cleanDay(d); saveDay(k, true); draw();
}

/* ---------- Bearbeiten ---------- */
const sel = (attrs, opts, ph) => '<select ' + attrs + '><option value="__">' + esc(ph) + '</option>' + opts + '</select>';
const unitOpts = (p, withNone) => p.units.map(u => '<option value="' + esc(u.id) + '">' + esc(u.name) + '</option>').join('') + (withNone ? '<option value="">nichts (Pause)</option>' : '');
function weekEditor(p) {
  return '<div class="sub">Pro Tag ein oder mehrere Blöcke. Ein Block mit mehreren Einträgen heißt „A oder B“. „nichts“ macht einen Block optional.</div>' + P.WD_LONG.map((w, d) => {
    const day = p.week[d];
    return '<div class="pn-eday"><b>' + w + '</b>' + day.slots.map((s, si) =>
      '<div class="pn-eslot"><div class="chips">' + s.alts.map((a, ai) => (ai ? '<span class="mu pn-or2">oder</span>' : '') + '<span class="chip a">' + esc(a === '' ? 'nichts' : (P.unitById(p, a) || {}).name || '?') + '<button type="button" class="pn-x" data-a="altdel" data-d="' + d + '" data-s="' + si + '" data-i="' + ai + '" aria-label="entfernen">✕</button></span>').join('') + '</div>' +
      '<div class="pn-row">' + (s.alts.length < P.LIM.alts ? sel('data-a="altadd" data-d="' + d + '" data-s="' + si + '" aria-label="Alternative hinzufügen"', unitOpts(p, true), '+ oder …') : '') + (si ? '<button type="button" data-a="slotup" data-d="' + d + '" data-s="' + si + '" aria-label="Block nach oben">↑</button>' : '') + '<button type="button" data-a="slotdel" data-d="' + d + '" data-s="' + si + '">Block löschen</button></div></div>').join('') +
      (day.slots.length < P.LIM.slots ? '<div class="pn-row">' + sel('data-a="slotadd" data-d="' + d + '" aria-label="Einheit hinzufügen"', unitOpts(p, false), day.slots.length ? '+ dazu (und …)' : '+ Einheit') + '</div>' : '') + '</div>';
  }).join('');
}
function unitList(p) {
  return '<div class="sub">Tippe eine Einheit an, um Übungen, Sätze und Prioritäten zu ändern. Name und Art sind frei – leg an, was du machst.</div><div class="pn-row" style="margin-bottom:10px"><span class="mu" style="font-size:13px">Schnell anlegen:</span>' + P.TEMPLATES.map((t, i) => '<button type="button" class="chip" data-a="utpl" data-i="' + i + '">+ ' + esc(t.name) + '</button>').join('') + '</div><div class="pn-ulist">' + p.units.map(u => {
    const est = P.estMin(u);
    return '<button type="button" data-a="uopen" data-u="' + esc(u.id) + '"><b>' + esc(u.name) + '</b><small>' + esc([kindName(u.kind), u.ex.length + ' Übungen', u.ex.length && est ? '≈ ' + est + ' min' : (u.min ? u.min + ' min' : '')].filter(Boolean).join(' · ')) + '</small></button>';
  }).join('') + '</div><div class="btns"><button type="button" data-a="unew">+ Neue Einheit</button></div>';
}
function unitEditor(p, u) {
  const est = P.estMin(u), over = est > S.set.budget;
  let h = '<button type="button" class="txt" data-a="uback">← alle Einheiten</button>';
  h += '<div class="pn-row2"><div><label for="pnUName">Name</label><input id="pnUName" type="text" maxlength="40" data-uf="name" value="' + esc(u.name) + '"></div>' +
    '<div><label for="pnUKind">Art</label><select id="pnUKind" data-uf="kind">' + P.KINDS.map(k => '<option value="' + k.id + '"' + (k.id === u.kind ? ' selected' : '') + '>' + esc(k.name) + '</option>').join('') + '</select></div>' +
    '<div><label for="pnUMin">Minuten (geplant)</label><input id="pnUMin" type="number" inputmode="numeric" min="0" max="600" data-uf="min" value="' + (u.min == null ? '' : u.min) + '"></div></div>';
  h += '<div class="pn-row" style="margin-top:10px"><button type="button" class="chip' + (u.hard ? ' on' : '') + '" data-a="utog" data-k="hard" aria-pressed="' + u.hard + '">harte Einheit</button><button type="button" class="chip' + (u.legs ? ' on' : '') + '" data-a="utog" data-k="legs" aria-pressed="' + u.legs + '">belastet die Beine</button></div>';
  h += '<div class="mu pn-est" id="pnEst">' + (u.ex.length ? '≈ ' + est + ' min laut Übungen' + (over ? ' · über deinem Zeitbudget von ' + S.set.budget + ' min' : '') : '') + '</div>';
  h += u.ex.map((e, i) => '<div class="pn-ed" data-i="' + i + '">' +
    '<div class="pn-row"><input type="text" maxlength="60" data-ef="n" data-i="' + i + '" value="' + esc(e.n) + '" placeholder="Name der Übung" aria-label="Name der Übung" class="pn-grow">' +
    '<button type="button" data-a="exmv" data-i="' + i + '" data-d="-1" aria-label="nach oben"' + (i ? '' : ' disabled') + '>↑</button><button type="button" data-a="exmv" data-i="' + i + '" data-d="1" aria-label="nach unten"' + (i < u.ex.length - 1 ? '' : ' disabled') + '>↓</button><button type="button" data-a="exdel" data-i="' + i + '" aria-label="Übung löschen">✕</button></div>' +
    '<div class="pn-row2"><div><label>Sätze</label><div class="pn-step"><button type="button" data-a="sets" data-i="' + i + '" data-d="-1" aria-label="weniger Sätze">−</button><b>' + e.sets + '</b><button type="button" data-a="sets" data-i="' + i + '" data-d="1" aria-label="mehr Sätze">+</button></div></div>' +
    '<div><label>Wdh. oder Dauer</label><input type="text" maxlength="40" data-ef="amt" data-i="' + i + '" value="' + esc(e.amt) + '" placeholder="z. B. 8 Wdh. / 30 s"></div>' +
    '<div><label>Pause (s)</label><input type="number" inputmode="numeric" min="0" max="900" data-ef="rest" data-i="' + i + '" value="' + (e.rest == null ? '' : e.rest) + '"></div></div>' +
    '<label>Notiz</label><input type="text" maxlength="160" data-ef="note" data-i="' + i + '" value="' + esc(e.note) + '">' +
    '<div class="pn-row"><button type="button" class="chip' + (e.gym !== false ? ' on' : '') + '" data-a="exgym" data-i="' + i + '" aria-pressed="' + (e.gym !== false) + '">im Gym-Logbuch</button></div>' +
    '<label>Priorität</label><div class="seg pn-prio" role="group" aria-label="Priorität">' + P.PRIO.map(pr => '<button type="button" data-a="prio" data-i="' + i + '" data-p="' + pr.id + '" aria-pressed="' + (e.prio === pr.id) + '" title="' + esc(pr.hint) + '">' + esc(pr.name) + '</button>').join('') + '</div></div>').join('');
  h += '<div class="btns"><button type="button" data-a="exadd">+ Übung</button><button type="button" class="txt" data-a="udel" style="margin-left:auto">Einheit löschen</button></div>';
  return h;
}
function settingsEditor() {
  const s = S.set;
  return '<div class="pn-row2"><div><label for="pnBudget">Zeitbudget pro Einheit (min)</label><input id="pnBudget" type="number" inputmode="numeric" min="15" max="240" data-sf="budget" value="' + s.budget + '"></div>' +
    '<div><label for="pnZ2lo">Zone-2-Puls von</label><input id="pnZ2lo" type="number" inputmode="numeric" min="60" max="220" data-sf="z2lo" value="' + (s.z2lo || '') + '" placeholder="bpm"></div>' +
    '<div><label for="pnZ2hi">bis</label><input id="pnZ2hi" type="number" inputmode="numeric" min="60" max="220" data-sf="z2hi" value="' + (s.z2hi || '') + '" placeholder="bpm"></div></div>' +
    rulesEditor() +
    '<div class="btns"><button type="button" data-a="setsave">Einstellungen speichern</button></div><div class="sub" style="margin-top:8px">Einstellungen gelten sofort und sind keine Planversion.</div>';
}
function rulesEditor() {
  const R = S.set.rules, inp = (id, k, lab, step) => '<div><label>' + esc(lab) + '</label><input type="text" inputmode="decimal" maxlength="5" data-rf="' + id + '.' + k + '" value="' + String(R[id][k]).replace('.', ',') + '"></div>';
  const tog = (id, k, lab) => '<button type="button" class="chip' + (R[id][k] ? ' on' : '') + '" data-a="rtog" data-r="' + id + '" data-k="' + k + '" aria-pressed="' + R[id][k] + '">' + esc(lab) + '</button>';
  const row = (id, extra) => { const r = P.RULES.find(x => x.id === id); return '<div class="pn-rule"><div class="pn-row">' + tog(id, 'on', R[id].on ? 'an' : 'aus') + '<b>' + id + ') ' + esc(r.name) + '</b></div>' + (extra ? '<div class="pn-row2">' + extra + '</div>' : '') + '</div>' };
  return '<h3 class="pn-h3">Vorschläge</h3><div class="sub">Nur Empfehlungen – du entscheidest mit Übernehmen oder Ignorieren. Kern-Übungen werden nie zum Streichen vorgeschlagen, ganze Einheiten nie gestrichen.</div>' +
    row('a', inp('a', 'red', 'Rot bis Recovery %') + inp('a', 'yellowMax', 'Gelb bis Recovery %') + '<div><label>Auch bei Gelb</label>' + tog('a', 'yellow', R.a.yellow ? 'ja' : 'nein') + '</div>') +
    row('b', inp('b', 'perf', 'Schlafleistung unter %') + inp('b', 'late', 'Einschlafen später als sonst um min')) +
    row('c', inp('c', 'strain', 'Strain gestern ab', 0.5)) +
    row('d', inp('d', 'n', 'Anzahl Tage') + inp('d', 'hard', 'Harter Tag ab Strain', 0.5)) +
    row('e', inp('e', 'target', 'Zielzeit heute (min)')) +
    row('f', inp('f', 'keep', 'Kürzen auf % der Dauer'));
}
function versionsList() {
  if (!S.versions.length) return '<div class="mu">Noch keine gespeicherte Version.</div>';
  return '<div class="sub">Jede gespeicherte Änderung wird zu einer Version, die ab ihrem Datum gilt. Mehrere Änderungen am selben Tag ergeben eine Version.</div>' + S.versions.map((v, i) => {
    const prev = S.versions[i + 1] || null, open = S.viewV === v.from;
    return '<div class="pn-ver"><div class="pn-row"><b>ab ' + fmtD(v.from) + '</b>' + (v === S.cur ? ' <span class="chip a">gilt heute</span>' : '') + '<button type="button" class="txt" data-a="vview" data-v="' + v.from + '" style="margin-left:auto">' + (open ? 'zuklappen' : 'ansehen') + '</button></div>' +
      '<div class="mu pn-d">' + esc(P.diff(prev, v).join(' · ')) + '</div>' +
      (open ? '<ul class="pn-ex">' + P.WD.map((w, d) => '<li><span class="pn-n">' + w + '</span><span class="pn-d">' + esc(P.dayText(v, d)) + '</span></li>').join('') + '</ul><div class="btns"><button type="button" data-a="vload" data-v="' + v.from + '">Als Grundlage für den Entwurf nehmen</button></div>' : '') + '</div>';
  }).join('');
}
function editor() {
  const p = S.draft, u = S.unit && P.unitById(p, S.unit);
  let h = '<div class="pn-top"><h2 style="margin:0">📋 Plan bearbeiten</h2></div>';
  h += '<div class="seg pn-tabs" role="group" aria-label="Bereich">' + [['week', 'Woche'], ['units', 'Einheiten'], ['set', 'Einstellungen'], ['ver', 'Versionen']].map(t => '<button type="button" data-a="tab" data-t="' + t[0] + '" aria-pressed="' + (S.tab === t[0]) + '">' + t[1] + '</button>').join('') + '</div>';
  h += '<div class="fm pn-body">' + (S.tab === 'week' ? weekEditor(p) : S.tab === 'units' ? (u ? unitEditor(p, u) : unitList(p)) : S.tab === 'set' ? settingsEditor() : versionsList()) + '</div>';
  h += '<div class="pn-bar"><span class="mu" id="pnDirty">' + (S.dirty ? 'Ungespeicherte Änderungen' : 'Keine Änderungen') + '</span><button type="button" data-a="cancel">' + (S.dirty ? 'Verwerfen' : 'Fertig') + '</button><button type="button" class="primary" data-a="save"' + (S.dirty || S.seeded ? '' : ' disabled') + '>Speichern – gilt ab heute</button></div>';
  return h;
}
function draw() {
  const host = $('planCard'); if (!host) return;
  if (!S.loaded) { host.innerHTML = '<h2>📋 Trainingsplan</h2><div class="mu">Lade Plan …</div>'; return }
  const y = window.scrollY;
  host.innerHTML = (S.edit && !compact() ? editor() : overview()) + '<div class="msg' + (S.err ? ' err' : '') + '" id="pnMsg" aria-live="polite">' + esc(S.msg) + '</div>';
  if (Math.abs(window.scrollY - y) > 2) window.scrollTo(0, y);
}
function markDirty() { S.dirty = true; const d = $('pnDirty'); if (d) d.textContent = 'Ungespeicherte Änderungen'; const b = document.querySelector('#planCard [data-a=save]'); if (b) b.disabled = false; const c = document.querySelector('#planCard [data-a=cancel]'); if (c) c.textContent = 'Verwerfen' }
function updEst() { const u = S.unit && P.unitById(S.draft, S.unit), el = $('pnEst'); if (!u || !el) return; const v = P.cleanUnit(u), est = P.estMin(v); el.textContent = v.ex.length ? '≈ ' + est + ' min laut Übungen' + (est > S.set.budget ? ' · über deinem Zeitbudget von ' + S.set.budget + ' min' : '') : '' }

/* ---------- Bedienung ---------- */
const DAY_ACTS = ['xdel', 'pick', 'udone', 'uskip', 'exskip', 'tsets', 'reason', 'treset', 'urpe', 'wset', 'wdel', 'short', 'sugok', 'sugno', 'sugundo'];
function dayAct(a, b) {
  const k = b.dataset.k || todayKey(), uid = b.dataset.u, d = +b.dataset.d;
  if (S.seeded) return;
  let t = S.days[k] = P.cleanDay(S.days[k] || {});
  const ue = () => (t.units[uid] = t.units[uid] || {}), ee = () => { const x = ue(); x.ex = x.ex || {}; return (x.ex[b.dataset.e] = x.ex[b.dataset.e] || {}) };
  if (a === 'pick') t.pick[b.dataset.s] = uid;
  else if (a === 'udone') { ue().done = !ue().done; if (ue().done) S.ux.add(k + '|' + uid) }
  else if (a === 'uskip') { ue().skip = !ue().skip; if (ue().skip) { ue().done = false; delete ue().whoop } }
  else if (a === 'exskip') { const x = ee(); x.skip = !x.skip }
  else if (a === 'tsets') { const ex = (P.unitById(planAt(k), uid) || { ex: [] }).ex.find(e => e.id === b.dataset.e); if (!ex) return; const x = ee(), cur = x.sets == null ? ex.sets : x.sets; x.sets = Math.max(0, Math.min(20, cur + d)); if (x.sets === ex.sets) delete x.sets }
  else if (a === 'reason') t.reason = t.reason === b.dataset.r ? '' : b.dataset.r;
  else if (a === 'urpe') { const n = +b.dataset.v; ue().rpe = ue().rpe === n ? null : n }
  else if (a === 'wset') { Object.keys(t.units).forEach(x => { if (t.units[x].whoop === b.dataset.w) delete t.units[x].whoop }); ue().whoop = b.dataset.w; ue().done = true }
  else if (a === 'wdel') { delete ue().whoop }
  else if (a === 'xdel') { if (!confirm('„' + ((P.unitById(planAt(k), uid) || {}).name || 'Einheit') + '“ wieder aus diesem Tag entfernen?')) return; t.extra = t.extra.filter(x => x !== uid); delete t.units[uid] }
  else if (a === 'treset') { if (!confirm('Alle Anpassungen für ' + dayWord(k) + ' verwerfen? Erledigt-Haken, Anstrengung, Notizen und Whoop-Zuordnung bleiben.')) return; Object.keys(t.units).forEach(x => { const o = t.units[x], n = {}; ['done', 'rpe', 'note', 'whoop'].forEach(f => { if (o[f]) n[f] = o[f] }); t.units[x] = n }); t.pick = {}; t.reason = ''; t.short = false }
  else if (a === 'short') t.short = !t.short;
  else if (a === 'sugundo') { if (!confirm('Entscheidung zurücknehmen? Schon übernommene Änderungen bleiben – die kannst du unter „Anpassen“ ändern.')) return; delete t.sug[b.dataset.r] }
  else if (a === 'sugok' || a === 'sugno') {
    const x = P.suggest({ plan: planAt(k), view: viewAt(k), days: S.whoop, set: S.set, hist: S.hist }).open.find(y => y.id === b.dataset.r); if (!x) return;
    if (a === 'sugok') t = P.applyOps(t, x.ops);
    t.sug[x.id] = { d: a === 'sugok' ? 'ok' : 'no', at: Date.now(), title: x.title, why: x.why, ops: x.ops.map(o => o.text) };
  }
  if ((a === 'udone' && t.units[uid] && t.units[uid].done) || a === 'wset') S.pop = k + '|' + uid;
  S.days[k] = P.cleanDay(t); saveDay(k); draw(); S.pop = null;
}
function act(a, b) {
  if (a === 'oopen') { S.ownForm = b.dataset.k; S.ownDraft = { n: '', kind: 'hiit', min: null, rpe: null, wh: '' }; draw(); const f = document.querySelector('#planCard [data-of=n]'); if (f) f.focus(); return }
  if (a === 'ocancel') { S.ownForm = null; S.ownDraft = null; draw(); return }
  if (a === 'ofill') { Object.assign(S.ownDraft, { n: b.dataset.n, kind: b.dataset.kind || S.ownDraft.kind, min: S.ownDraft.min || (+b.dataset.min || null) }); draw(); return }
  if (a === 'orpe') { S.ownDraft.rpe = +b.dataset.r; draw(); return }
  if (a === 'owh') { S.ownDraft.wh = S.ownDraft.wh === b.dataset.w ? '' : b.dataset.w; draw(); return }
  if (a === 'osave') { if (S.seeded) return; b.disabled = true; ownSave(b.dataset.k).finally(() => { b.disabled = false }); return }
  if (a === 'odel') { ownDel(b.dataset.k, b.dataset.o); return }
  if (DAY_ACTS.includes(a)) return dayAct(a, b);
  const p = S.draft, d = +b.dataset.d, si = +b.dataset.s, i = +b.dataset.i, u = S.unit && p && P.unitById(p, S.unit);
  switch (a) {
    case 'earlier': S.back = Math.min(8, S.back + 1); break;
    case 'earlier0': S.back = 0; break;
    case 'dopen': { const cur = S.open === undefined ? defaultOpen() : S.open; S.open = cur === b.dataset.k ? null : b.dataset.k; if (S.adj && S.adj !== S.open) S.adj = null; break }
    case 'uex': { const key = b.dataset.k + '|' + b.dataset.u; if (S.ux.has(key)) S.ux.delete(key); else S.ux.add(key); break }
    case 'adj': S.adj = S.adj === b.dataset.k ? null : b.dataset.k; break;
    case 'gymgo': {   // Gym-Logbuch mit den heutigen Übungen öffnen (Sätze = heute geplant, weggelassen = ausgelassen)
      const sl = view().slots.find(x => x.unit && x.unit.id === b.dataset.u); if (!sl || !window.TrainingGym) return;
      window.TrainingGym.start({ plan: sl.unit.name, date: todayKey(), ex: sl.ex.filter(x => x.e.gym).map(x => ({ n: x.e.n, sets: x.sets, skip: x.skip || !x.sets })) });
      const g = $('m-gym') || $('gymBox'); if (g) g.scrollIntoView({ block: 'start' }); return }
    case 'rtog': { const R = S.set.rules[b.dataset.r]; R[b.dataset.k] = !R[b.dataset.k]; break }
    case 'edit': if (compact()) return; S.edit = true; S.draft = P.copy(S.cur); S.dirty = false; S.tab = 'week'; S.unit = null; say(''); break;
    case 'adopt': savePlan(); return;
    case 'save': savePlan(); return;
    case 'cancel': if (S.dirty && !confirm('Änderungen verwerfen?')) return; S.edit = false; S.draft = null; S.dirty = false; S.unit = null; say(''); break;
    case 'tab': S.tab = b.dataset.t; S.unit = null; break;
    case 'altdel': p.week[d].slots[si].alts.splice(i, 1); if (!p.week[d].slots[si].alts.length) p.week[d].slots.splice(si, 1); S.dirty = true; break;
    case 'slotdel': p.week[d].slots.splice(si, 1); S.dirty = true; break;
    case 'slotup': { const s = p.week[d].slots; [s[si - 1], s[si]] = [s[si], s[si - 1]]; S.dirty = true; break }
    case 'uopen': S.unit = b.dataset.u; break;
    case 'uback': S.unit = null; break;
    case 'unew': { const id = P.uid('u'); p.units.push({ id, name: 'Neue Einheit', kind: 'kraft', hard: false, legs: false, min: null, ex: [] }); S.unit = id; S.dirty = true; break }
    case 'utpl': { const tp = P.TEMPLATES[i]; if (!tp) return; const id = P.uid('u'); p.units.push({ id, name: tp.name, kind: tp.kind, hard: !!tp.hard, legs: !!tp.legs, min: tp.min || null, ex: [] }); S.unit = id; S.dirty = true; break }
    case 'udel': if (!u || !confirm('Einheit „' + u.name + '“ löschen? Sie verschwindet auch aus der Woche (ab der nächsten Version).')) return; p.units = p.units.filter(x => x.id !== u.id); p.week.forEach(w => { w.slots.forEach(s => { s.alts = s.alts.filter(x => x !== u.id) }); w.slots = w.slots.filter(s => s.alts.length && !(s.alts.length === 1 && s.alts[0] === '')) }); S.unit = null; S.dirty = true; break;
    case 'utog': u[b.dataset.k] = !u[b.dataset.k]; S.dirty = true; break;
    case 'exadd': u.ex.push({ id: P.uid('e'), n: '', sets: 2, amt: '', rest: 60, note: '', prio: 'norm', gym: true }); S.dirty = true; draw(); { const f = document.querySelector('#planCard [data-ef=n][data-i="' + (u.ex.length - 1) + '"]'); if (f) { f.focus(); f.scrollIntoView({ block: 'center' }) } } return;
    case 'exdel': if (!confirm('Übung „' + (u.ex[i].n || 'ohne Namen') + '“ löschen?')) return; u.ex.splice(i, 1); S.dirty = true; break;
    case 'exmv': { const j = i + d; if (j < 0 || j >= u.ex.length) return; [u.ex[i], u.ex[j]] = [u.ex[j], u.ex[i]]; S.dirty = true; break }
    case 'sets': u.ex[i].sets = Math.max(0, Math.min(20, (u.ex[i].sets || 0) + d)); S.dirty = true; break;
    case 'prio': u.ex[i].prio = b.dataset.p; S.dirty = true; break;
    case 'exgym': u.ex[i].gym = u.ex[i].gym === false; S.dirty = true; break;
    case 'setsave': S.set = P.cleanSettings(S.set); saveSettings(); return;
    case 'vview': S.viewV = S.viewV === b.dataset.v ? null : b.dataset.v; break;
    case 'vload': { const v = S.versions.find(x => x.from === b.dataset.v); if (!v || (S.dirty && !confirm('Dein ungespeicherter Entwurf wird ersetzt. Weiter?'))) return; S.draft = P.copy({ units: v.units, week: v.week }); S.dirty = true; S.tab = 'week'; say('Version vom ' + fmtD(v.from) + ' ist jetzt dein Entwurf. Speichern macht sie ab heute gültig.'); break }
    default: return;
  }
  draw();
}
function bind() {
  const host = $('planCard'); if (!host) return;
  host.addEventListener('click', e => { const b = e.target.closest('button[data-a]'); if (!b || b.disabled || !host.contains(b)) return; act(b.dataset.a, b) });
  host.addEventListener('change', e => {
    const t = e.target, a = t.dataset.a; if (t.tagName !== 'SELECT' || !a || t.value === '__') return;
    if (a === 'xadd') {   // zusätzlich gemacht/geplant – heute und früher gleich als erledigt
      if (S.seeded) return; const k = t.dataset.k, d = P.cleanDay(S.days[k] || {}), id = t.value;
      if (!d.extra.includes(id)) d.extra.push(id); if (k <= todayKey()) (d.units[id] = d.units[id] || {}).done = true;
      S.days[k] = P.cleanDay(d); S.ux.add(k + '|' + id); saveDay(k); draw(); return;
    }
    const p = S.draft, d = +t.dataset.d, si = +t.dataset.s;
    if (a === 'altadd') { const s = p.week[d].slots[si]; if (!s.alts.includes(t.value)) s.alts.push(t.value); S.dirty = true; draw() }
    else if (a === 'slotadd') { p.week[d].slots.push({ alts: [t.value] }); S.dirty = true; draw() }
  });
  host.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.of && S.ownDraft) { const f = t.dataset.of; S.ownDraft[f] = f === 'min' ? (t.value === '' ? null : Math.max(1, Math.min(600, Math.round(+t.value) || 0)) || null) : t.value; ownPreview(S.ownForm); return }   // eigene Einheit: ohne Neuzeichnen (Fokus bleibt)
    if (t.dataset.un) {   // Notiz zu einer erledigten Einheit
      const k = t.dataset.k, d = P.cleanDay(S.days[k] || {}); (d.units[t.dataset.un] = d.units[t.dataset.un] || {}).note = t.value; S.days[k] = d; saveDay(k); return;
    }
    const p = S.draft; if (!p && !t.dataset.sf && !t.dataset.rf) return;
    const u = S.unit && p && P.unitById(p, S.unit);
    if (t.dataset.uf && u) { const f = t.dataset.uf; u[f] = f === 'min' ? (t.value === '' ? null : Math.max(0, Math.min(600, Math.round(+t.value) || 0))) : t.value; markDirty(); updEst() }
    else if (t.dataset.ef && u) { const ex = u.ex[+t.dataset.i], f = t.dataset.ef; if (!ex) return; ex[f] = f === 'rest' ? (t.value === '' ? null : Math.max(0, Math.min(900, Math.round(+t.value) || 0))) : t.value; markDirty(); updEst() }
    else if (t.dataset.sf) { S.set[t.dataset.sf] = t.value === '' ? null : +t.value }
    else if (t.dataset.rf) { const [id, k] = t.dataset.rf.split('.'); S.set.rules[id][k] = t.value }
  });
  host.addEventListener('change', e => { const t = e.target; if (t.dataset.rf) S.set.rules = P.cleanRules(S.set.rules); if (t.dataset.sf) S.set = P.cleanSettings(Object.assign({}, S.set, { [t.dataset.sf]: t.value === '' ? null : +t.value })) });
  window.addEventListener('beforeunload', e => { if (S.edit && S.dirty) { e.preventDefault(); e.returnValue = '' } });
}
/* Von außen (Abend-Check-in): einen Tag öffnen und hinscrollen */
function openDay(k) { S.open = k || P.addDays(todayKey(), 1); draw(); const el = document.querySelector('#planCard [data-day="' + S.open + '"]') || $('planCard'); if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' }) }
/* Check-in reicht seine Whoop-Daten weiter, sobald es sie nach dem Morgen-Check geladen hat (keine eigene Abfrage) */
function setWhoop(days) { S.whoop = days || {}; S.whoopOk = !!(days && Object.keys(days).length); S.whoopWait = false; if (S.loaded) draw() }
window.LBPlan = { state: S, openDay, setWhoop };
const go = () => { bind(); draw(); load(); watchGym() };
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();
