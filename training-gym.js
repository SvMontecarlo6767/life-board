/* Life Board – Training, Gym-Logbuch: Übungen, Sätze, Wiederholungen, Gewicht, Fortschritt, Rekorde.
   Teil 1 (rechnen, ohne Seite) ist in Node testbar: tools/test-gym.mjs. Teil 2 baut die Oberfläche. Regelbasiert, keine KI. */
(function (root) {
'use strict';
/* ================= Teil 1: Rechnen ================= */
const key = n => String(n || '').toLowerCase().replace(/[^a-zäöüß0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const e1rm = (w, r) => w > 0 && r > 0 ? (r === 1 ? w : w * (1 + Math.min(r, 12) / 30)) : 0;
const diOf = k => Math.round(Date.parse(k + 'T12:00:00Z') / 864e5);
const MUSCLES = ['Brust', 'Rücken', 'Schultern', 'Bizeps', 'Trizeps', 'Oberschenkel vorne', 'Oberschenkel hinten', 'Adduktoren', 'Hüftbeuger', 'Gesäß', 'Waden', 'Bauch', 'Andere'];
const OLD = { Beine: 'Oberschenkel vorne' };   // frühere Gruppe „Beine“ (eigene Zuordnungen werden übernommen)
/* Muskeln je Übung: h = Hauptmuskel, h2 = zweiter Hauptmuskel (beide zählen den Satz voll), s = Hilfsmuskel (halber Satz).
   Standard nach dem Namen der Übung (erster Treffer zählt), eigene Zuordnung pro Übung in training/settings.muscles. */
const ROLES = { h: { name: 'Haupt', w: 1 }, h2: { name: '2. Haupt', w: 1 }, s: { name: 'Hilfs', w: 0.5 } };
const PROFILES = [
  [/wade|calf/, { Waden: 'h' }],
  [/pogo|hops|skipping|seilspring|ankle|knöchel/, { Waden: 'h', 'Oberschenkel vorne': 's' }],
  [/hip ?flexor|hüftbeuger|psoas|knee ?drive|kniehub/, { Hüftbeuger: 'h' }],
  [/copenhagen|adduktor|adductor/, { Adduktoren: 'h' }],
  [/abduktor|abductor|hip ?thrust|glute|gesäß|hüftstreck|clam/, { Gesäß: 'h', 'Oberschenkel hinten': 's' }],
  [/jump|sprung|spring|bounds|plyo/, { 'Oberschenkel vorne': 'h', Gesäß: 's', Waden: 's' }],
  [/rum[äa]n|rdl|romanian|stiff|gestreckt|good ?morning/, { 'Oberschenkel hinten': 'h', Gesäß: 'h2', Rücken: 's' }],
  [/kreuzheb|deadlift/, { Rücken: 'h', Gesäß: 'h2', 'Oberschenkel hinten': 's' }],
  [/reverse ?nordic|leg extension|beinstrecker|wandsitz|wall ?sit|sissy|spanish/, { 'Oberschenkel vorne': 'h' }],
  [/nordic|leg curl|beincurl|beinbeuger|glute ?ham|ghr|hamstring/, { 'Oberschenkel hinten': 'h' }],
  [/leg press|beinpresse|kniebeuge|squat|ausfall|lunge|bulgar|hack|step ?up/, { 'Oberschenkel vorne': 'h', Gesäß: 'h2' }],
  [/crunch|plank|seitstütz|unterarmstütz|bauch|sit ?up|beinheben|leg raise|ab ?wheel|russian|hollow|dead ?bug/, { Bauch: 'h' }],
  [/enge?s? bank|close ?grip/, { Trizeps: 'h', Brust: 'h2', Schultern: 's' }],
  [/trizeps|tricep|french|skull|pushdown|kickback/, { Trizeps: 'h' }],
  [/(^| )dips?( |$)/, { Brust: 'h', Trizeps: 'h2', Schultern: 's' }],
  [/bizeps|bicep|curl|hammer/, { Bizeps: 'h' }],
  [/face ?pull|reverse fl|butterfly reverse/, { Schultern: 'h', Rücken: 's' }],
  [/schulterdr|shoulder press|military|overhead|arnold|ohp|(^| )schulter/, { Schultern: 'h', Trizeps: 's' }],
  [/seitheben|lateral|frontheben/, { Schultern: 'h' }],
  [/shrug|nacken/, { Rücken: 'h' }],
  [/klimm|pull ?up|chin|latzug|lat |pulldown/, { Rücken: 'h', Bizeps: 's' }],
  [/rudern|row/, { Rücken: 'h', Bizeps: 's', Schultern: 's' }],
  [/hyperext|rückenstreck|(^| )rücken/, { Rücken: 'h', Gesäß: 's' }],
  [/pullover/, { Rücken: 'h', Brust: 's' }],
  [/fliegende|fly|butterfly|cable cross|peck/, { Brust: 'h' }],
  [/bank|bench|brust|chest|liegestütz|push ?up/, { Brust: 'h', Trizeps: 's', Schultern: 's' }]
];
// eigene Zuordnungen säubern: {übungsschlüssel: {Muskel: 'h'|'h2'|'s'}}
function cleanProfiles(o) {
  const out = {}; if (!o || typeof o !== 'object') return out;
  Object.keys(o).slice(0, 300).forEach(k => { const kk = key(k).slice(0, 60), p = {}; if (!kk || !o[k] || typeof o[k] !== 'object') return; const src = Object.assign({}, o[k]); Object.keys(OLD).forEach(m => { if (ROLES[src[m]] && !ROLES[src[OLD[m]]]) src[OLD[m]] = src[m] }); MUSCLES.forEach(m => { if (m !== 'Andere' && ROLES[src[m]]) p[m] = src[m] }); if (Object.keys(p).length) out[kk] = p });
  return out;
}
// eigene Workouts: [{id, name, ex:[Übungsnamen], alt?:{Übung im Workout: [Varianten]}}]
function cleanWorkouts(list) {
  return (Array.isArray(list) ? list : []).filter(w => w && String(w.name || '').trim()).slice(0, 30).map((w, i) => {
    const o = { id: String(w.id || 'w' + i).slice(0, 20), name: String(w.name).trim().slice(0, 40), ex: [...new Set((Array.isArray(w.ex) ? w.ex : []).map(n => String(n || '').trim().slice(0, 60)).filter(Boolean))].slice(0, 20) };
    const alt = cleanAlt(w.alt, o.ex); if (Object.keys(alt).length) o.alt = alt;
    return o;
  });
}
/* Varianten: eine Übung im Workout lässt sich abwechselnd durch eine andere ersetzen (z. B. Incline Curls oder Hammer Curls).
   Gespeichert wird immer unter dem echten Übungsnamen, der Fortschritt zählt also je Variante getrennt. */
function cleanAlt(alt, ex) {
  const out = {}; if (!alt || typeof alt !== 'object') return out;
  ex.forEach(n => { const v = alt[n]; if (!Array.isArray(v)) return; const seen = new Set([key(n)]), l = [];
    v.forEach(x => { x = String(x || '').trim().slice(0, 60); if (x && !seen.has(key(x)) && l.length < 3) { seen.add(key(x)); l.push(x) } });
    if (l.length) out[n] = l });
  return out;
}
// zu welcher Übung im Workout gehört dieser Name (selbst oder als Variante)?
function slotOf(n, alt) { const k = key(n); for (const s of Object.keys(alt || {})) { const opts = [s].concat(alt[s]); if (opts.some(x => key(x) === k)) return { slot: s, opts } } return null }
// abwechseln: die Variante, die am längsten her ist (nie gemacht = zuerst)
function pickVariant(opts, byKey) { let best = opts[0], bd = null; opts.forEach(n => { const o = byKey && byKey.get(key(n)), d = (o && o.lastDate) || ''; if (bd === null || d < bd) { bd = d; best = n } }); return best }
// Optionen je Übung: {übungsschlüssel: {u:1 (einbeinig/einseitig, Seite pro Satz), f:1 (feste Wiederholungen: kein Plateau, kein Steigerungs-Vorschlag)}}
function cleanExopt(o) {
  const out = {}; if (!o || typeof o !== 'object') return out;
  Object.keys(o).slice(0, 300).forEach(k => { const kk = key(k).slice(0, 60), v = o[k] || {}, p = {}; if (!kk || typeof v !== 'object') return; if (v.u) p.u = 1; if (v.f) p.f = 1; if (Object.keys(p).length) out[kk] = p });
  return out;
}
const optOf = (n, exopt) => (exopt && exopt[key(n)]) || {};
const defaultProfile = n => { const k = key(n) + ' '; for (const m of PROFILES) if (m[0].test(k)) return Object.assign({}, m[1]); return { Andere: 'h' } };
const profile = (n, custom) => { const c = custom && custom[key(n)]; return c && Object.keys(c).length ? Object.assign({}, c) : defaultProfile(n) };
// Hauptmuskel (für Anzeige und alte Aufrufer)
const muscle = (n, custom) => { const p = profile(n, custom); return Object.keys(p).find(m => p[m] === 'h') || Object.keys(p).find(m => p[m] === 'h2') || Object.keys(p)[0] || 'Andere' };
// kurzer Text, z. B. „Brust (Haupt) · Trizeps, Schultern (Hilfs)“
function profileText(p) { return ['h', 'h2', 's'].map(r => { const ms = MUSCLES.filter(m => p[m] === r); return ms.length ? ms.join(', ') + ' (' + ROLES[r].name + ')' : '' }).filter(Boolean).join(' · ') }

const num = v => { const x = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(x) ? x : NaN };
function cleanSession(s) { // nur gültige Sätze behalten
  const ex = (s.ex || []).map(e => ({ n: String(e.n || '').trim().slice(0, 60), s: (e.s || []).map(x => { const y = { w: num(x.w) || 0, r: Math.round(num(x.r)) }; if (x.sd === 'l' || x.sd === 'r') y.sd = x.sd; return y }).filter(x => x.r > 0 && x.r <= 200 && x.w >= 0 && x.w <= 1000) })).filter(e => e.n && e.s.length);
  return Object.assign({}, s, { ex });
}
function sessStats(s) { let vol = 0, sets = 0, reps = 0; s.ex.forEach(e => e.s.forEach(x => { if (x.r > 0) { sets++; reps += x.r; vol += x.w * x.r } })); return { vol: Math.round(vol), sets, reps } }

function analyze(sessions, today, custom, exopt) {
  const S = sessions.slice().sort((a, b) => a.t - b.t), ex = new Map(), td = today ? diOf(today) : (S.length ? diOf(S[S.length - 1].date) : 0);
  const mus = {}; MUSCLES.forEach(m => mus[m] = { w1: 0, w4: 0, s1: 0 });
  S.forEach(s => {
    const d = diOf(s.date);
    s.ex.forEach(e => {
      const k = key(e.n); if (!k) return; const ok = e.s.filter(x => x.r > 0); if (!ok.length) return;
      let o = ex.get(k); if (!o) { const op = optOf(e.n, exopt); ex.set(k, o = { key: k, name: e.n, muscle: muscle(e.n, custom), prof: profile(e.n, custom), uni: !!op.u, fix: !!op.f, side: { l: { n: 0, r: 0, top: 0, e1: 0 }, r: { n: 0, r: 0, top: 0, e1: 0 } }, n: 0, sets: 0, series: [], best: null, bestE: null, last: null, lastDate: null }) }
      o.name = e.n; o.n++; o.sets += ok.length; let top = null, e1 = 0, vol = 0;
      ok.forEach(x => {
        vol += x.w * x.r; const v = e1rm(x.w, x.r); if (v > e1) e1 = v;
        if (!top || x.w > top.w || (x.w === top.w && x.r > top.r)) top = { w: x.w, r: x.r };
        if (!o.best || x.w > o.best.w || (x.w === o.best.w && x.r > o.best.r)) o.best = { w: x.w, r: x.r, date: s.date };
        if (v > 0 && (!o.bestE || v > o.bestE.v)) o.bestE = { v, w: x.w, r: x.r, date: s.date };
      });
      o.series.push({ date: s.date, e1: Math.round(e1 * 10) / 10, top: top.w, topR: top.r, vol: Math.round(vol) });
      o.last = ok.map(x => x.sd ? { w: x.w, r: x.r, sd: x.sd } : { w: x.w, r: x.r }); o.lastDate = s.date;
      if (td - d <= 56 && td - d >= 0) ok.forEach(x => { const q = o.side[x.sd]; if (!q) return; q.n++; q.r += x.r; if (x.w > q.top) q.top = x.w; const v = e1rm(x.w, x.r); if (v > q.e1) q.e1 = v });   // links gegen rechts (8 Wochen)
      const p7 = td - d < 7 && td - d >= 0, p4 = td - d >= 7 && td - d < 35, nset = o.uni ? Math.max(ok.filter(x => x.sd === 'l').length, ok.filter(x => x.sd === 'r').length, ok.filter(x => !x.sd).length ? Math.ceil(ok.length / 2) : 0) : ok.length;   // einbeinig: links + rechts = ein Satz
      if (p7 || p4) Object.keys(o.prof).forEach(mn => { const m = mus[mn], v = nset * ROLES[o.prof[mn]].w; if (!m) return; if (p7) { m.w1 += v; if (o.prof[mn] === 's') m.s1 += v } else m.w4 += v });
    });
  });
  const list = [...ex.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  list.forEach(o => { const bd = o.best && diOf(o.best.date), ed = o.bestE && diOf(o.bestE.date); o.pr7 = o.n >= 2 && ((bd != null && td - bd < 7 && td - bd >= 0) || (ed != null && td - ed < 7 && td - ed >= 0)) });
  const muscles = MUSCLES.map(m => ({ m, w1: mus[m].w1, s1: mus[m].s1, avg4: Math.round(mus[m].w4 / 4 * 10) / 10 })).filter(x => x.w1 || x.avg4);
  const recent = S.filter(s => td - diOf(s.date) < 28 && td - diOf(s.date) >= 0);
  const vol28 = recent.reduce((a, s) => a + sessStats(s).vol, 0);
  return { ex: list, byKey: ex, muscles, sessions: S.slice().reverse(), n28: recent.length, vol28, td };
}
// Rekorde, die eine neue Einheit gegenüber dem bisherigen Stand bricht
function prsOf(prev, sess, today, exopt) {
  const A = analyze(prev, today, null, exopt), out = [];
  sess.ex.forEach(e => {
    const o = A.byKey.get(key(e.n)); const ok = e.s.filter(x => x.r > 0); if (!o || !ok.length) return;
    const top = ok.reduce((b, x) => !b || x.w > b.w || (x.w === b.w && x.r > b.r) ? x : b, null), e1 = Math.max.apply(null, ok.map(x => e1rm(x.w, x.r)));
    if (top.w > o.best.w) out.push({ n: e.n, kind: 'Gewicht', w: top.w, r: top.r });
    else if (top.w === o.best.w && top.r > o.best.r && top.w > 0) out.push({ n: e.n, kind: 'Wiederholungen', w: top.w, r: top.r });
    else if (top.w === 0 && top.r > o.best.r && !o.fix) out.push({ n: e.n, kind: 'Wiederholungen', w: 0, r: top.r });
    else if (o.bestE && e1 > o.bestE.v + 0.05) out.push({ n: e.n, kind: 'geschätztes 1RM', w: top.w, r: top.r });
  });
  return out;
}
// Regel für die nächste Einheit (Doppelprogression), nur ein Vorschlag
function hint(o) {
  if (!o || !o.last || !o.last.length) return '';
  if (o.fix) { const tw = Math.max.apply(null, o.last.map(x => x.w)); return tw > 0 ? 'Feste Wiederholungen – mehr Gewicht nur, wenn sich alles leicht anfühlt' : '' }
  const tw = Math.max.apply(null, o.last.map(x => x.w)), at = o.last.filter(x => x.w === tw);
  if (tw === 0) return at.every(x => x.r >= 12) ? 'Mit Zusatzgewicht oder schwerer Variante probieren' : '+1 Wiederholung pro Satz';
  if (at.length >= 2 && at.every(x => x.r >= 10)) return 'Alles geschafft: ' + fmtW(tw + (tw >= 40 ? 2.5 : 1.25)) + ' kg probieren';
  if (at.every(x => x.r >= 8)) return 'Gewicht halten, +1 Wiederholung pro Satz';
  return 'Gewicht halten und sauber auf 8 Wiederholungen kommen';
}
/* Erkenntnisse aus Logbuch + Whoop-Recovery (rec = {datum: Recovery %}). Bewusst vorsichtig: Aussagen erst ab genug Einheiten
   und deutlichem Unterschied (t-Wert ≥ 2), sonst „sammelt noch“. */
const addD = (k, n) => new Date(Date.parse(k + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const sdv = a => { if (a.length < 2) return 0; const m = avg(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / (a.length - 1)) };
const med = a => { const b = a.slice().sort((x, y) => x - y), n = b.length; return n ? (n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2) : null };
const tval = (a, b) => { if (a.length < 2 || b.length < 2) return 0; const s = Math.sqrt(sdv(a) ** 2 / a.length + sdv(b) ** 2 / b.length); return s ? (avg(a) - avg(b)) / s : (avg(a) === avg(b) ? 0 : 9) };
const zoneOf = r => r >= 67 ? 'g' : r >= 34 ? 'y' : 'r';
const valOf = o => { const e = o.series.some(p => p.e1 > 0); return { e, v: p => e ? p.e1 : p.topR } };
function insights(A, rec, today) {
  rec = rec || {}; const td = diOf(today), out = { trend: [], plateau: [], zone: null, cost: null };
  A.ex.forEach(o => {
    const { e, v } = valOf(o), S = o.series.filter(p => v(p) > 0);
    // Trend: Ausgleichsgerade über die letzten 8 Wochen (mind. 3 Einheiten über mind. 14 Tage)
    const P = o.fix && !e ? [] : S.filter(p => td - diOf(p.date) <= 56 && td - diOf(p.date) >= 0);   // feste Wiederholungen ohne Gewicht: kein Trend
    if (P.length >= 3 && diOf(P[P.length - 1].date) - diOf(P[0].date) >= 14) {
      const xs = P.map(p => diOf(p.date)), ys = P.map(v), mx = avg(xs), my = avg(ys);
      const b = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / (xs.reduce((s, x) => s + (x - mx) ** 2, 0) || 1);
      const a0 = my + b * (xs[0] - mx), a1 = my + b * (xs[xs.length - 1] - mx), weeks = Math.max(1, Math.round((xs[xs.length - 1] - xs[0]) / 7));
      const ch = e ? (a0 > 0 ? (a1 - a0) / a0 * 100 : 0) : a1 - a0;
      out.trend.push({ name: o.name, e, from: a0, to: a1, ch, weeks, n: P.length, dir: e ? (ch >= 2 ? 1 : ch <= -2 ? -1 : 0) : (ch >= 1 ? 1 : ch <= -1 ? -1 : 0) });
    }
    // Plateau: in den letzten 5 Einheiten (über mind. 3 Wochen) kein neuer Bestwert
    if (S.length >= 6 && !o.fix) {   // feste Wiederholungen: kein Plateau-Wächter
      const last = S.slice(-5), prev = S.slice(0, -5), bp = Math.max.apply(null, prev.map(v)), bl = Math.max.apply(null, last.map(v));
      if (diOf(last[4].date) - diOf(last[0].date) >= 21 && bl <= bp * (e ? 1.005 : 1)) {
        const best = prev.reduce((x, p) => v(p) >= v(x) ? p : x), reps = med((o.last || []).map(x => x.r)) || 8;
        out.plateau.push({ name: o.name, since: best.date, best: v(best), e, idea: !e ? 'Schwerere Variante oder Zusatzgewicht mit weniger Wiederholungen' : reps <= 6 ? 'Mal 8–12 Wiederholungen mit etwas weniger Gewicht' : reps >= 10 ? 'Schwerer mit 5–8 Wiederholungen' : 'Eine leichtere Woche (etwa −10 %) und danach neu angreifen' });
      }
    }
  });
  out.trend.sort((x, y) => Math.abs(y.e ? y.ch : y.ch * 5) - Math.abs(x.e ? x.ch : x.ch * 5));
  // Stärke nach Recovery-Zone: Leistung je Übung gegen den Median der 5 Einheiten davor, gemittelt pro Tag
  const byDay = {};
  A.ex.forEach(o => { const { v } = valOf(o), S = o.series.filter(p => v(p) > 0); S.forEach((p, i) => { if (i < 2) return; const ref = med(S.slice(Math.max(0, i - 5), i).map(v)); if (ref > 0) (byDay[p.date] = byDay[p.date] || []).push(v(p) / ref - 1) }) });
  const Z = { g: [], y: [], r: [] }; let nd = 0;
  Object.keys(byDay).forEach(d => { if (rec[d] == null) return; nd++; Z[zoneOf(rec[d])].push(avg(byDay[d]) * 100) });
  const zones = Object.keys(Z).filter(k => Z[k].length >= 3), need = 8;
  out.zone = { n: nd, need, ready: nd >= need && zones.length >= 2, z: Object.fromEntries(Object.keys(Z).map(k => [k, { n: Z[k].length, m: avg(Z[k]) }])) };
  if (out.zone.ready && Z.g.length >= 3) { const rest = Z.y.concat(Z.r); out.zone.t = tval(Z.g, rest); out.zone.diff = avg(Z.g) - avg(rest) }
  // Erholungskosten: Recovery am Folgetag gegen deinen Schnitt der 7 Tage davor, je Workout (Name der Einheit)
  const G = {}, MIN = 5;
  A.sessions.forEach(s => {
    const nm = String(s.plan || '').trim(), nx = rec[addD(s.date, 1)]; if (!nm || nx == null) return;
    const base = []; for (let i = 1; i <= 7; i++) { const r = rec[addD(s.date, -i)]; if (r != null) base.push(r) }
    if (base.length < 4) return; (G[nm] = G[nm] || []).push(nx - avg(base));
  });
  const groups = Object.keys(G).map(k => ({ name: k, n: G[k].length, m: avg(G[k]), se: G[k].length > 1 ? sdv(G[k]) / Math.sqrt(G[k].length) : null, vals: G[k] })).sort((a, b) => a.m - b.m);
  const ok = groups.filter(g => g.n >= MIN); let verdict = null;
  if (ok.length >= 2) { const a = ok[0], b = ok[ok.length - 1], t = tval(b.vals, a.vals); verdict = t >= 2 ? { a: a.name, b: b.name, d: b.m - a.m } : { none: true } }
  else if (ok.length === 1) { const g = ok[0], t = g.se ? Math.abs(g.m) / g.se : 0; verdict = t >= 2 ? { one: g.name, m: g.m } : { none: true } }
  out.cost = { min: MIN, groups: groups.map(g => ({ name: g.name, n: g.n, m: g.m, se: g.se })), verdict };
  return out;
}
const fmtW = w => (Math.round(w * 100) / 100).toString().replace('.', ',');
const setStr = s => s.map(x => (x.sd ? x.sd.toUpperCase() + ' ' : '') + (x.w ? fmtW(x.w) + '×' : '') + x.r).join(', ');

const Core = { cleanAlt, slotOf, pickVariant, cleanExopt, optOf, key, e1rm, muscle, profile, defaultProfile, profileText, cleanProfiles, cleanWorkouts, insights, ROLES, MUSCLES, cleanSession, sessStats, analyze, prsOf, hint, fmtW, setStr, num };
root.TrainingGymCore = Core;
if (typeof module !== 'undefined' && module.exports) module.exports = Core;
if (typeof window === 'undefined') return;

/* ================= Teil 2: Oberfläche ================= */
const V = window.TrainingViz, esc = V.esc, DRAFT_KEY = 'lb_gym_draft';
const $ = id => document.getElementById(id);
const nf = (v, d) => window.TrainingCore.fmt.num(v, d || 0);
const G = { ctx: null, host: null, draft: null, A: null, sel: null, rest: null, msg: '', prs: null, openId: null, mEdit: null, wEdit: false, vEdit: null };

function loadDraft() { try { const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); if (d && Array.isArray(d.ex)) return d } catch (e) {} return null }
function saveDraft() { try { if (G.draft) localStorage.setItem(DRAFT_KEY, JSON.stringify(G.draft)); else localStorage.removeItem(DRAFT_KEY) } catch (e) {} }
function newDraft(plan, names, wid, alt, keep) {
  const d = { plan: plan || '', wid: wid || null, start: Date.now(), date: G.ctx.today, ex: [], min: '', rpe: 7, note: '' };
  (names || []).forEach(n => addSlot(d, n, alt, keep)); return d;
}
// Übung aus einem Workout: hat sie Varianten, kommt die dran, die am längsten her ist (keep = genau diesen Namen nehmen, z. B. „Wie zuletzt“)
function addSlot(d, n, alt, keep) {
  const g = slotOf(n, alt);
  if (!g || d.ex.some(x => x.slot === g.slot)) return addEx(d, n);
  addEx(d, keep ? n : pickVariant(g.opts, G.A.byKey)); const x = d.ex[d.ex.length - 1]; x.slot = g.slot; x.alts = g.opts;
}
const exNames = d => d.ex.map(e => e.slot || e.n);
function exAlt(d) { const alt = {}; d.ex.forEach(e => { if (e.alts && e.alts.length > 1) alt[e.slot || e.n] = e.alts.filter(x => key(x) !== key(e.slot || e.n)) }); return alt }
function switchVariant(e, v) {   // Sätze der bisherigen Variante merken, die neue mit ihren Werten vom letzten Mal vorbelegen
  e.keep = e.keep || {}; e.keep[key(e.n)] = e.s;
  const t = { ex: [] }; addEx(t, v); e.n = t.ex[0].n; e.s = e.keep[key(v)] || t.ex[0].s; delete e.keep[key(v)];
  if (uniOf(e.n)) sides(e);
}
async function persistAlt(d, oldSlot, e, ok) {   // Variante im verknüpften Workout speichern
  const w = d.wid && G.ctx.workouts.find(x => x.id === d.wid);
  if (!w) return setMsg(ok + ' Gilt für diese Einheit – „Als Workout speichern“ merkt sie sich.');
  const i = w.ex.findIndex(n => key(n) === key(oldSlot));
  if (i < 0) return setMsg(ok + ' „Änderungen ins Workout übernehmen“ speichert sie im Workout.');
  const slot = e.slot || e.n, ex = w.ex.slice(), alt = Object.assign({}, w.alt || {}); delete alt[w.ex[i]]; ex[i] = slot;
  if (e.alts && e.alts.length > 1) alt[slot] = e.alts.filter(x => key(x) !== key(slot));
  await saveWorkouts(G.ctx.workouts.map(x => x.id === w.id ? Object.assign({}, x, { ex, alt }) : x), ok + ' Im Workout „' + w.name + '“ gespeichert.');
}
function addEx(d, name) {
  name = String(name || '').trim(); if (!name) return;
  const o = G.A.byKey.get(key(name));
  const x = { n: o ? o.name : name, s: o && o.last ? o.last.map(x => ({ w: x.w ? fmtW(x.w) : '', r: String(x.r), sd: x.sd })) : [{ w: '', r: '' }] };
  if (uniOf(x.n)) sides(x); d.ex.push(x);
}
/* Optionen je Übung (einbeinig, feste Wiederholungen) – gespeichert in training/settings.exopt */
const uniOf = n => !!optOf(n, G.ctx && G.ctx.exopt).u, fixOf = n => !!optOf(n, G.ctx && G.ctx.exopt).f;
function sides(e) { e.s.forEach((x, j) => { if (x.sd !== 'l' && x.sd !== 'r') x.sd = j && e.s[j - 1].sd === 'l' ? 'r' : j ? 'l' : 'l' }) }   // fehlende Seite: abwechselnd L, R, L …
async function setOpt(name, f) {
  const k = key(name), prev = G.ctx.exopt, next = Object.assign({}, prev), o = Object.assign({}, next[k] || {});
  if (o[f]) delete o[f]; else o[f] = 1;
  if (Object.keys(o).length) next[k] = o; else delete next[k];
  G.ctx.exopt = cleanExopt(next);
  if (f === 'u' && G.draft) G.draft.ex.forEach(e => { if (key(e.n) === k && o.u) sides(e) });
  G.A = analyze(G.ctx.sessions, G.ctx.today, G.ctx.muscles, G.ctx.exopt); saveDraft(); draw();
  try { await G.ctx.setExopt(G.ctx.exopt); setMsg(f === 'u' ? (o.u ? name + ': einbeinig – jeder Satz hat jetzt eine Seite (L/R).' : name + ': wieder beidseitig.') : (o.f ? name + ': feste Wiederholungen – kein Plateau-Hinweis mehr.' : name + ': normale Steigerung.')) }
  catch (er) { G.ctx.exopt = prev; G.A = analyze(G.ctx.sessions, G.ctx.today, G.ctx.muscles, prev); draw(); setMsg('Konnte nicht speichern: ' + er.message, true) }
}
function liveStats() { const s = sessStats(cleanSession({ ex: G.draft.ex })); return s }

function render(host, ctx) {
  G.host = host; G.ctx = ctx; ctx.muscles = cleanProfiles(ctx.muscles); ctx.workouts = cleanWorkouts(ctx.workouts); ctx.exopt = cleanExopt(ctx.exopt); G.A = analyze(ctx.sessions, ctx.today, ctx.muscles, ctx.exopt);
  if (!G.draft) G.draft = loadDraft();
  if (!G.sel || !G.A.byKey.has(G.sel)) G.sel = G.A.ex[0] ? G.A.ex[0].key : null;
  draw();
}
function draw() {
  const A = G.A, d = G.draft;
  let h = '<h2>Gym-Logbuch</h2><div class="sub">Übungen, Sätze und Gewichte. Das Board merkt sich, was du zuletzt gemacht hast.</div>';
  if (G.prs && G.prs.length) h += '<div class="gprs" role="status">🏆 <b>Neue Rekorde:</b> ' + G.prs.map(p => esc(p.n) + ' (' + p.kind + ': ' + (p.w ? fmtW(p.w) + ' kg × ' : '') + p.r + ')').join(' · ') + '</div>';
  if (!d) G.vEdit = null;
  h += d ? editor(d) : starter();
  h += '<div class="msg" id="gMsg" aria-live="polite">' + esc(G.msg) + '</div>';
  if (!d && G.saved && A.sessions.some(x => x.id === G.saved)) h += '<div class="btns"><button type="button" data-a="editS" data-id="' + esc(G.saved) + '">✎ Doch noch ändern (z. B. Übung vergessen)</button></div>';
  if (A.ex.length) h += progress() + insightsCard() + muscles() + history();
  G.host.innerHTML = h; bind(); if (A.ex.length) chart();
}
function starter() {
  const last = G.A.sessions[0], W = G.ctx.workouts;
  let h = '<div class="gstart"><div class="mu gsm">' + (W.length ? 'Deine Workouts – antippen zum Starten:' : 'Noch keine eigenen Workouts. Starte leer, trag deine Übungen ein und speichere sie unten als Workout.') + '</div><div class="chips">' +
    W.map(w => '<button type="button" class="chip" data-a="wst" data-id="' + esc(w.id) + '" title="' + esc(w.ex.join(', ')) + '">' + esc(w.name) + '</button>').join('') +
    (last ? '<button type="button" class="chip a" data-a="again">↻ Wie zuletzt' + (last.plan ? ': ' + esc(last.plan) : '') + '</button>' : '') +
    '<button type="button" class="chip" data-a="empty">+ Leer starten</button>' + (W.length ? '<button type="button" class="chip" data-a="wedit" aria-pressed="' + G.wEdit + '">✎ Workouts</button>' : '') + '</div>';
  if (G.wEdit) h += '<div class="gwl">' + W.map(w => '<div class="gwr"><input type="text" maxlength="40" value="' + esc(w.name) + '" data-wn="' + esc(w.id) + '" aria-label="Name des Workouts"><button type="button" data-a="wren" data-id="' + esc(w.id) + '">Umbenennen</button><button type="button" class="txt" data-a="wdel" data-id="' + esc(w.id) + '">Löschen</button><div class="mu gsm">' + esc(w.ex.join(' · ') || 'keine Übungen') + '</div></div>').join('') + '<div class="mu gsm">Übungen eines Workouts änderst du, indem du es startest, anpasst und „Änderungen ins Workout übernehmen“ tippst.</div></div>';
  return h + '</div>';
}
function editor(d) {
  const st = liveStats(), inDraft = new Set(d.ex.map(e => key(e.n))), known = G.A.ex.map(o => o.name), quick = G.A.ex.filter(o => !inDraft.has(o.key)).slice(0, 16);
  let h = '<div class="gedit">' + (d.edit ? '<div class="gediting info" style="margin:0 0 10px">✎ Du bearbeitest die gespeicherte Einheit vom ' + window.TrainingCore.fmt.date(d.date) + '. „Änderungen speichern“ ersetzt sie (nichts doppelt), „Abbrechen“ lässt sie wie sie war.</div>' : '') + '<div class="gtop"><b>' + (d.plan ? esc(d.plan) : 'Gym-Einheit') + '</b><span class="mu" id="gLive">' + st.sets + ' Sätze · ' + nf(st.vol) + ' kg Volumen</span></div>' + (d.link ? '<div class="mu" style="margin:4px 0 8px">⌚ Gehört zur Whoop-Einheit vom ' + window.TrainingCore.fmt.date(d.date) + ' – zählt nur einmal.</div>' : '');
  if (G.ctx.workouts.length && d.ex.length) h += '<div class="gwsw"><span class="mu gsm">Workout:</span><div class="chips" role="group" aria-label="Workout wechseln">' + G.ctx.workouts.map(w => { const on = w.name === d.plan; return '<button type="button" class="chip' + (on ? ' on' : '') + '" aria-pressed="' + on + '" data-a="wswitch" data-id="' + esc(w.id) + '">' + esc(w.name) + '</button>' }).join('') + '</div></div>';
  h += '<div class="grest" id="gRest">' + [60, 90, 120, 180].map(s => '<button type="button" class="chip" data-a="rest" data-s="' + s + '">' + (s >= 120 ? s / 60 + ' min' : s + ' s') + '</button>').join('') + '<span id="gRestT" class="grt" aria-live="off"></span></div>';
  d.ex.forEach((e, i) => {
    const o = G.A.byKey.get(key(e.n));
    if (e.skip) { h += '<div class="gx skip" data-i="' + i + '"><div class="gxh"><b>' + esc(e.n) + '</b><span class="mu">heute ausgelassen</span><button type="button" class="txt" data-a="skip" data-i="' + i + '">Doch machen</button></div></div>'; return }
    const uni = uniOf(e.n), fix = fixOf(e.n), last = d.ex.length - 1;
    h += '<div class="gx" data-i="' + i + '"><div class="gxh"><span class="gord"><button type="button" class="gdrag" data-i="' + i + '" aria-label="' + esc(e.n) + ' verschieben (ziehen)" title="Ziehen zum Verschieben">⠿</button><button type="button" class="gmv" data-a="mv" data-i="' + i + '" data-d="-1" aria-label="' + esc(e.n) + ' nach oben"' + (i ? '' : ' disabled') + '>▲</button><button type="button" class="gmv" data-a="mv" data-i="' + i + '" data-d="1" aria-label="' + esc(e.n) + ' nach unten"' + (i < last ? '' : ' disabled') + '>▼</button></span><b>' + esc(e.n) + '</b><span><button type="button" class="txt" data-a="skip" data-i="' + i + '" title="Heute nicht gemacht – bleibt im Workout">Auslassen</button> <button type="button" class="txt" data-a="rmx" data-i="' + i + '" aria-label="Übung ' + esc(e.n) + ' entfernen">✕</button></span></div>' + musLine(e.n, 'e' + i) +
      '<div class="gopt"><button type="button" class="chip' + (uni ? ' on' : '') + '" data-a="opt" data-f="u" data-n="' + esc(e.n) + '" aria-pressed="' + uni + '" title="Jeder Satz bekommt eine Seite: links oder rechts">' + (uni ? '✓ ' : '') + '🦵 Einbeinig</button><button type="button" class="chip' + (fix ? ' on' : '') + '" data-a="opt" data-f="f" data-n="' + esc(e.n) + '" aria-pressed="' + fix + '" title="Immer gleich viele Wiederholungen: keine Plateau-Meldung, kein Steigerungs-Vorschlag">' + (fix ? '✓ ' : '') + '= Feste Wdh.</button><button type="button" class="chip' + (G.vEdit === i ? ' on' : '') + '" data-a="valt" data-i="' + i + '" aria-pressed="' + (G.vEdit === i) + '" title="Abwechselnd eine andere Übung an dieser Stelle, z. B. Hammer Curls statt Incline Curls">⇄ Variante</button></div>' + varLine(e, i) +
      (o && o.last ? '<div class="mu gsm">Letztes Mal (' + window.TrainingCore.fmt.date(o.lastDate) + '): ' + esc(setStr(o.last)) + (hint(o) ? ' · Idee: ' + esc(hint(o)) : '') + '</div>' : '<div class="mu gsm">Neu – noch keine Vergleichswerte.</div>') +
      '<div class="gsets">' + e.s.map((x, j) => '<div class="gs' + (uni ? ' u' : '') + '">' + (uni ? '<button type="button" class="gsd ' + (x.sd || 'l') + '" data-a="side" data-i="' + i + '" data-j="' + j + '" aria-label="Satz ' + (j + 1) + ': ' + (x.sd === 'r' ? 'rechts' : 'links') + ' – tippen zum Wechseln">' + (j + 1) + ' ' + (x.sd === 'r' ? 'R' : 'L') + '</button>' : '<span>' + (j + 1) + '</span>') + '<input type="text" inputmode="decimal" placeholder="kg" aria-label="Gewicht Satz ' + (j + 1) + '" data-i="' + i + '" data-j="' + j + '" data-f="w" value="' + esc(x.w) + '"><input type="text" inputmode="numeric" placeholder="Wdh" aria-label="Wiederholungen Satz ' + (j + 1) + '" data-i="' + i + '" data-j="' + j + '" data-f="r" value="' + esc(x.r) + '"><button type="button" class="txt" data-a="rms" data-i="' + i + '" data-j="' + j + '" aria-label="Satz ' + (j + 1) + ' entfernen">–</button></div>').join('') + '</div>' +
      '<button type="button" class="chip" data-a="adds" data-i="' + i + '">+ Satz</button></div>';
  });
  if (!d.ex.length && G.ctx.workouts.length) h += '<div class="mu gsm">Workout laden:</div><div class="chips">' + G.ctx.workouts.map(w => '<button type="button" class="chip" data-a="wload" data-id="' + esc(w.id) + '">' + esc(w.name) + '</button>').join('') + '</div>';
  if (quick.length) h += '<div class="mu gsm">Deine Übungen – antippen zum Hinzufügen:</div><div class="chips gq">' + quick.map(o => '<button type="button" class="chip" data-a="qadd" data-n="' + esc(o.name) + '">+ ' + esc(o.name) + '</button>').join('') + '</div>';
  h += '<div class="gadd"><input id="gNew" list="gList" type="text" placeholder="' + (known.length ? 'Übung hinzufügen …' : 'Erste Übung eintragen, z. B. Klimmzüge') + '" aria-label="Übung hinzufügen" maxlength="60"><datalist id="gList">' + known.map(n => '<option value="' + esc(n) + '">').join('') + '</datalist><button type="button" id="gAdd">Hinzufügen</button></div>';
  const wo = d.wid && G.ctx.workouts.find(w => w.id === d.wid);
  h += '<div class="gwsave">' + (wo ? '<button type="button" data-a="wupd">Änderungen ins Workout „' + esc(wo.name) + '“ übernehmen</button>' : '<input id="gWName" type="text" maxlength="40" placeholder="Name, z. B. Push" aria-label="Name für das Workout" value="' + esc(d.plan || '') + '"><button type="button" data-a="wnew">Als Workout speichern</button>') + '</div>';
  h += '<div class="fm"><div class="row"><div><label for="gDate">Datum</label><input id="gDate" type="date" max="' + G.ctx.today + '" value="' + esc(d.date) + '"></div><div><label for="gMin">Dauer (Minuten)</label><input id="gMin" type="number" inputmode="numeric" min="5" max="400" placeholder="' + (d.start ? Math.max(5, Math.round((Date.now() - d.start) / 60000)) : 60) + '" value="' + esc(d.min) + '"></div></div>' +
    '<label>Wie anstrengend? <b id="gRpeT">' + d.rpe + '/10</b></label><div class="seg rpe" id="gRpe" role="group" aria-label="Anstrengung">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => '<button type="button" data-r="' + n + '" aria-pressed="' + (n === d.rpe) + '">' + n + '</button>').join('') + '</div>' +
    '<label for="gNote">Notiz (optional)</label><input id="gNote" type="text" maxlength="120" value="' + esc(d.note) + '" placeholder="z. B. Schulter zwickt"></div>' +
    '<div class="btns"><button type="button" class="primary" id="gSave">' + (d.edit ? 'Änderungen speichern' : 'Einheit speichern') + '</button><button type="button" id="gDrop">' + (d.edit ? 'Abbrechen' : 'Verwerfen') + '</button></div></div>';
  return h;
}
function varLine(e, i) {   // Auswahl der Variante (nur wenn es welche gibt) und Bearbeiten (⇄ Variante)
  let h = '';
  if (e.alts && e.alts.length > 1) h += '<div class="gvar"><span class="mu gsm">Heute:</span><div class="chips" role="group" aria-label="Variante wählen">' + e.alts.map((v, k) => { const o = G.A.byKey.get(key(v)), on = key(v) === key(e.n); return '<button type="button" class="chip' + (on ? ' on' : '') + '" data-a="var" data-i="' + i + '" data-v="' + k + '" aria-pressed="' + on + '" title="' + (o && o.lastDate ? 'Zuletzt am ' + window.TrainingCore.fmt.date(o.lastDate) : 'Noch nie gemacht') + '">' + (on ? '✓ ' : '') + esc(v) + '</button>' }).join('') + '</div></div>';
  if (G.vEdit !== i) return h;
  h += '<div class="gvared"><div class="mu gsm">Varianten wechseln sich an dieser Stelle ab. Beim Start ist die dran, die am längsten her ist. Jede wird für sich gezählt (eigener Fortschritt und Rekorde).</div>';
  if (e.alts && e.alts.length > 1) h += '<div class="chips">' + e.alts.map(v => key(v) === key(e.n) ? '<span class="chip on">' + esc(v) + '</span>' : '<button type="button" class="chip" data-a="vdel" data-i="' + i + '" data-n="' + esc(v) + '" aria-label="Variante ' + esc(v) + ' entfernen">' + esc(v) + ' ✕</button>').join('') + '</div>';
  return h + '<div class="gadd"><input id="gVar" list="gList" type="text" maxlength="60" placeholder="Variante, z. B. Hammer Curls" aria-label="Variante zu ' + esc(e.n) + '"><button type="button" data-a="vadd" data-i="' + i + '">Hinzufügen</button></div></div>';
}
function progress() {
  const A = G.A, o = A.byKey.get(G.sel);
  return '<h3 class="gh">Fortschritt</h3><div class="chips" id="gSel">' + A.ex.slice(0, 14).map(e => '<button type="button" class="chip' + (e.key === G.sel ? ' on' : '') + '" data-a="sel" data-k="' + esc(e.key) + '">' + esc(e.name) + (e.pr7 ? ' 🏆' : '') + '</button>').join('') + '</div>' +
    (o ? '<div class="tiles4 gt"><div class="rec"><span>Bestes Gewicht</span><b>' + (o.best.w ? fmtW(o.best.w) + ' kg' : o.best.r + ' Wdh') + '</b><small>' + (o.best.w ? '× ' + o.best.r + ' · ' : '') + window.TrainingCore.fmt.date(o.best.date) + '</small></div>' +
      '<div class="rec"><span>Geschätztes 1RM</span><b>' + (o.bestE ? nf(o.bestE.v, 1) + ' kg' : '–') + '</b><small>' + (o.bestE ? window.TrainingCore.fmt.date(o.bestE.date) : 'nur mit Gewicht') + '</small></div>' +
      '<div class="rec"><span>Einheiten · Sätze</span><b>' + o.n + ' · ' + o.sets + '</b><small>Hauptmuskel ' + esc(o.muscle) + '</small></div>' +
      '<div class="rec"><span>Letztes Mal</span><b style="font-size:16px">' + esc(setStr(o.last)) + '</b><small>' + (hint(o) ? esc(hint(o)) : window.TrainingCore.fmt.date(o.lastDate)) + '</small></div></div>' + sideLine(o) + musLine(o.name, 'p') + '<div id="gChart"></div>' : '');
}
/* Einbeinig: links gegen rechts (letzte 8 Wochen) */
function sideLine(o) {
  if (!o.uni) return '';
  const L = o.side.l, Rr = o.side.r;
  if (!L.n || !Rr.n) return '<div class="mu gsm">🦵 Links gegen rechts: sammelt noch – trag bei den Sätzen die Seite ein (L/R).</div>';
  const useE = L.e1 > 0 && Rr.e1 > 0, vl = useE ? L.e1 : L.r / L.n, vr = useE ? Rr.e1 : Rr.r / Rr.n, diff = Math.abs(vl - vr) / Math.max(vl, vr) * 100;
  const f = q => useE ? 'geschätztes 1RM ' + nf(q.e1, 1) + ' kg' : 'Ø ' + nf(q.r / q.n, 1) + ' Wdh';
  return '<div class="gside"><b>🦵 Links gegen rechts</b> <span class="mu">(8 Wochen)</span><div class="gir"><span>Links</span><b>' + f(L) + '</b><small>' + L.n + ' Sätze</small></div><div class="gir"><span>Rechts</span><b>' + f(Rr) + '</b><small>' + Rr.n + ' Sätze</small></div><div class="gv">' +
    (diff < 5 ? 'Beide Seiten sind ausgeglichen.' : (vl < vr ? 'Links' : 'Rechts') + ' ist ' + nf(diff, 0) + ' % schwächer' + (diff >= 10 ? ' – fang mit dieser Seite an und gleiche die Wiederholungen an.' : '.')) + '</div></div>';
}
function muscles() {
  const m = G.A.muscles; if (!m.length) return '';
  const mx = Math.max.apply(null, m.map(x => Math.max(x.w1, x.avg4)).concat([1]));
  return '<h3 class="gh">Sätze pro Muskelgruppe</h3><div class="sub" style="margin-bottom:6px">Letzte 7 Tage gegen deinen Schnitt der 4 Wochen davor. Haupt- und zweite Hauptmuskeln zählen einen Satz voll, Hilfsmuskeln einen halben. Zuordnung bei jeder Übung unter 💪 änderbar.</div>' +
    m.map(x => '<div class="hb"><span style="width:104px;line-height:1.2">' + x.m + '</span><div class="bar"><i style="width:' + (x.w1 / mx * 100).toFixed(0) + '%"></i></div><b style="width:auto;min-width:96px" title="' + (x.s1 ? 'davon ' + fmtW(x.s1) + ' als Hilfsmuskel' : '') + '">' + fmtW(x.w1) + ' (Ø ' + nf(x.avg4, 1) + ')</b></div>').join('');
}
/* Muskeln einer Übung: Zeile mit Zuordnung, auf Tippen die Auswahl Haupt / 2. Haupt / Hilfs je Muskelgruppe */
function musLine(name, at) {
  const k = key(name), p = profile(name, G.ctx.muscles), own = !!G.ctx.muscles[k], open = G.mEdit && G.mEdit.k === k && G.mEdit.at === at;
  let h = '<button type="button" class="txt gmus" data-a="mus" data-n="' + esc(name) + '" data-at="' + at + '" aria-expanded="' + open + '">💪 ' + esc(profileText(p)) + (own ? ' · eigene' : '') + ' <span aria-hidden="true">✎</span></button>';
  if (!open) return h;
  h += '<div class="gmp" role="group" aria-label="Muskeln für ' + esc(name) + '"><div class="mu gsm">Haupt und 2. Haupt zählen einen Satz voll, Hilfs einen halben.</div>';
  MUSCLES.filter(m => m !== 'Andere').forEach(m => {
    h += '<div class="gmr"><span>' + m + '</span><div class="seg">' + [['', '–'], ['h', 'Haupt'], ['h2', '2. Haupt'], ['s', 'Hilfs']].map(([r, l]) => '<button type="button" data-a="mrole" data-m="' + m + '" data-r="' + r + '" aria-pressed="' + ((p[m] || '') === r) + '">' + l + '</button>').join('') + '</div></div>';
  });
  return h + '<div class="btns">' + (own ? '<button type="button" data-a="mreset">Standard wiederherstellen</button>' : '') + '<button type="button" class="primary" data-a="mus" data-n="' + esc(name) + '" data-at="' + at + '">Fertig</button></div></div>';
}
async function setRole(m, r) {
  const e = G.mEdit; if (!e) return; const custom = Object.assign({}, G.ctx.muscles), p = profile(e.n, custom);
  if (r) p[m] = r; else delete p[m];
  delete p.Andere;
  if (!Object.keys(p).length) return setMsg('Mindestens eine Muskelgruppe muss bleiben.', true);
  if (JSON.stringify(p) === JSON.stringify(defaultProfile(e.n))) delete custom[e.k]; else custom[e.k] = p;
  await saveMuscles(custom);
}
async function saveMuscles(custom) {
  const prev = G.ctx.muscles; G.ctx.muscles = cleanProfiles(custom); G.A = analyze(G.ctx.sessions, G.ctx.today, G.ctx.muscles, G.ctx.exopt); draw();
  try { await G.ctx.setMuscles(G.ctx.muscles); setMsg('Muskeln gespeichert.') } catch (er) { G.ctx.muscles = prev; G.A = analyze(G.ctx.sessions, G.ctx.today, prev, G.ctx.exopt); draw(); setMsg('Konnte nicht speichern: ' + er.message, true) }
}
async function saveWorkouts(list, ok) {
  const prev = G.ctx.workouts; G.ctx.workouts = cleanWorkouts(list); draw();
  try { await G.ctx.setWorkouts(G.ctx.workouts); setMsg(ok) } catch (er) { G.ctx.workouts = prev; draw(); setMsg('Konnte nicht speichern: ' + er.message, true) }
}
/* ---------- Erkenntnisse ---------- */
function insightsCard() {
  const I = insights(G.A, G.ctx.rec, G.ctx.today), F = window.TrainingCore.fmt, sg = (v, d) => (v > 0 ? '+' : v < 0 ? '−' : '±') + nf(Math.abs(v), d || 0);
  let h = '<h3 class="gh">Erkenntnisse</h3><div class="gins">';
  // 1. Kraft-Trend + Plateau
  h += '<div class="gib"><b>Kraft-Trend (letzte 8 Wochen)</b>';
  if (!I.trend.length) h += '<div class="mu gsm">Sammelt noch: pro Übung mindestens 3 Einheiten über 2 Wochen.</div>';
  else h += I.trend.slice(0, 8).map(t => '<div class="gir"><span>' + esc(t.name) + '</span><b class="' + (t.dir > 0 ? 'up' : t.dir < 0 ? 'dn' : '') + '">' + (t.dir > 0 ? '▲ ' : t.dir < 0 ? '▼ ' : '● ') + (t.e ? sg(t.ch, 1) + ' %' : sg(t.ch, 1) + ' Wdh') + '</b><small>' + (t.e ? 'geschätztes 1RM ' + nf(t.from, 1) + ' → ' + nf(t.to, 1) + ' kg' : nf(t.from, 1) + ' → ' + nf(t.to, 1) + ' Wdh') + ' · ' + t.weeks + ' Wo. · ' + t.n + '×</small></div>').join('');
  h += I.plateau.map(p => '<div class="gpl">⏸ <b>' + esc(p.name) + '</b>: seit 5 Einheiten kein neuer Bestwert (zuletzt am ' + F.date(p.since) + '). <span class="mu">Idee: ' + esc(p.idea) + '.</span></div>').join('');
  h += '</div>';
  // 2. Stärke nach Recovery-Zone
  const Z = I.zone, zn = { g: ['grün', '#34ebaa'], y: ['gelb', '#ffc85a'], r: ['rot', '#ff5460'] };
  h += '<div class="gib"><b>Stärke nach Recovery</b><div class="mu gsm">Deine Leistung je Übung gegen deine letzten Einheiten, nach der Recovery am Morgen.</div>';
  if (!Z.ready) h += '<div class="mu gsm">Sammelt noch: ' + Z.n + ' von ' + Z.need + ' Trainingstagen mit Recovery-Wert, davon je mindestens 3 in zwei Zonen.</div>';
  else {
    h += ['g', 'y', 'r'].map(k => { const z = Z.z[k]; return '<div class="gir"><span><i class="gdot" style="background:' + zn[k][1] + '"></i>' + zn[k][0] + '</span><b>' + (z.n ? sg(z.m, 1) + ' %' : '–') + '</b><small>' + z.n + ' Tag' + (z.n === 1 ? '' : 'e') + (z.n && z.n < 3 ? ' · zu wenig' : '') + '</small></div>' }).join('');
    h += '<div class="gv">' + (Z.t == null ? 'Noch zu wenige grüne Tage für einen Vergleich.' : Math.abs(Z.t) >= 2 ? (Z.diff > 0 ? 'An grünen Tagen bist du deutlich stärker' : 'An grünen Tagen bist du sogar schwächer') + ' (' + sg(Z.diff, 1) + ' Prozentpunkte gegenüber gelb/rot).' : 'Bisher kein verlässlicher Unterschied – die Recovery sagt deine Kraft (noch) nicht voraus.') + '</div>';
  }
  h += '</div>';
  // 3. Erholungskosten je Workout
  const C = I.cost;
  h += '<div class="gib"><b>Was dich Erholung kostet</b><div class="mu gsm">Recovery am Folgetag gegen deinen Schnitt der 7 Tage davor, je Workout. Schlaf, Stress und Alkohol spielen mit hinein – deshalb erst ab ' + C.min + ' Einheiten pro Workout und nur bei deutlichem Unterschied eine Aussage.</div>';
  if (!C.groups.length) h += '<div class="mu gsm">Sammelt noch: Einheiten mit Namen (dein Workout) und Recovery am Folgetag.</div>';
  else h += C.groups.map(g => '<div class="gir"><span>' + esc(g.name) + '</span>' + (g.n >= C.min ? '<b class="' + (g.m <= -5 ? 'dn' : '') + '">' + sg(g.m, 0) + ' Punkte</b><small>' + (g.se >= 0.5 ? '± ' + nf(g.se, 0) + ' · ' : '') + g.n + ' Einheiten</small>' : '<b class="mu">sammelt</b><small>' + g.n + ' von ' + C.min + '</small>') + '</div>').join('');
  const v = C.verdict;
  if (v) h += '<div class="gv">' + (v.none ? 'Bisher kein verlässlicher Unterschied zwischen deinen Workouts.' : v.a ? '„' + esc(v.a) + '“ kostet dich deutlich mehr Erholung als „' + esc(v.b) + '“ (' + nf(v.d, 0) + ' Punkte Unterschied am Folgetag).' : '„' + esc(v.one) + '“ verändert deine Recovery am Folgetag deutlich (' + sg(v.m, 0) + ' Punkte).') + '</div>';
  return h + '</div></div>';
}
function history() {
  const list = G.A.sessions.slice(0, 8), F = window.TrainingCore.fmt;
  return '<h3 class="gh">Letzte Einheiten</h3><div class="ghist">' + list.map(s => { const st = sessStats(s); return '<details data-id="' + esc(s.id) + '"' + (G.openId === s.id ? ' open' : '') + '><summary>' + F.date(s.date) + ' · ' + esc(s.plan || 'Gym') + ' · ' + st.sets + ' Sätze · ' + nf(st.vol) + ' kg</summary><div class="gdet">' + s.ex.map(e => '<div><b>' + esc(e.n) + '</b> <span class="mu">' + esc(setStr(e.s)) + '</span></div>').join('') + (s.skip && s.skip.length ? '<div class="mu">Ausgelassen: ' + esc(s.skip.join(', ')) + '</div>' : '') + (s.note ? '<div class="mu">„' + esc(s.note) + '“</div>' : '') + '<div class="btns"><button type="button" data-a="editS" data-id="' + esc(s.id) + '">✎ Bearbeiten</button><button type="button" class="txt" data-a="delS" data-id="' + esc(s.id) + '">Einheit löschen</button></div></div></details>' }).join('') + '</div>';
}
function chart() {
  const el = $('gChart'), o = G.A.byKey.get(G.sel); if (!el || !o) return;
  const pts = o.series.slice(-40), w = V.W(el), h = 220, pl = 38, pr = 12, pt = 16, pb = 24;
  const useE = pts.some(p => p.e1 > 0), val = p => useE ? p.e1 : p.topR, mx = Math.max.apply(null, pts.map(val).concat([1])) * 1.15;
  const X = i => pl + (w - pl - pr) * (pts.length === 1 ? .5 : i / (pts.length - 1)), Y = v => pt + (h - pt - pb) * (1 - v / mx);
  let s = V.grid(w, h, pl, pr, pt, pb, mx, '', 4); const tt = [];
  s += '<path d="' + pts.map((p, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(val(p)).toFixed(1)).join('') + '" fill="none" stroke="#ff5460" stroke-width="2.5" stroke-linejoin="round"/>';
  pts.forEach((p, i) => { tt.push({ t: window.TrainingCore.fmt.dateLong(p.date), rows: [['#ff5460', useE ? 'Geschätztes 1RM' : 'Wiederholungen', useE ? nf(p.e1, 1) + ' kg' : p.topR + ''], [null, 'Bestes Gewicht', p.top ? fmtW(p.top) + ' kg × ' + p.topR : '–'], [null, 'Volumen', nf(p.vol) + ' kg']] }); s += '<circle data-tt="' + i + '" cx="' + X(i).toFixed(1) + '" cy="' + Y(val(p)).toFixed(1) + '" r="6" fill="#ff5460" stroke="#04080f" stroke-width="2"/>' });
  el.innerHTML = '<svg width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Verlauf ' + esc(o.name) + '">' + s + '</svg>' + V.sr('Verlauf ' + o.name, pts.map(p => [p.date, useE ? nf(p.e1, 1) + ' kg' : p.topR + ' Wdh']));
  V.bindTT(el, tt);
}

/* ---------- Pausen-Timer ---------- */
function startRest(sec) {
  stopRest(); const end = Date.now() + sec * 1000;
  const tick = () => { const t = $('gRestT'); if (!t) { stopRest(); return } const left = Math.max(0, Math.ceil((end - Date.now()) / 1000)); t.textContent = 'Pause ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0'); if (left <= 0) { stopRest(); t.textContent = 'Weiter geht’s!'; beep() } };
  G.rest = setInterval(tick, 250); tick();
}
function stopRest() { if (G.rest) clearInterval(G.rest); G.rest = null }
function beep() { try { const c = new (window.AudioContext || window.webkitAudioContext)(), o = c.createOscillator(), g = c.createGain(); o.frequency.value = 880; g.gain.value = .08; o.connect(g); g.connect(c.destination); o.start(); setTimeout(() => { o.stop(); c.close() }, 350) } catch (e) {} }

/* ---------- Ereignisse ---------- */
function setMsg(t, err) { G.msg = t; const m = $('gMsg'); if (m) { m.textContent = t; m.className = 'msg' + (err ? ' err' : '') } }
function bind() {
  const host = G.host, d = G.draft;
  host.onclick = async e => {
    const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a, i = +b.dataset.i, j = +b.dataset.j;
    if (a === 'empty') { G.prs = null; G.msg = ''; G.draft = newDraft('', []); saveDraft(); draw(); return }
    if (a === 'wst') { const w = G.ctx.workouts.find(x => x.id === b.dataset.id); if (!w) return; G.prs = null; G.msg = ''; G.draft = newDraft(w.name, w.ex, w.id, w.alt); saveDraft(); draw(); return }
    if (a === 'again') { const l = G.A.sessions[0]; const w = G.ctx.workouts.find(x => x.name === l.plan); G.prs = null; G.msg = ''; G.draft = newDraft(l.plan, l.ex.map(x => x.n).concat(l.skip || []), w ? w.id : null, w && w.alt, true); saveDraft(); draw(); return }
    if (a === 'wedit') { G.wEdit = !G.wEdit; draw(); return }
    if (a === 'wren') { const inp = host.querySelector('[data-wn="' + b.dataset.id + '"]'), nm = inp && inp.value.trim(); if (!nm) return setMsg('Bitte einen Namen eingeben.', true); await saveWorkouts(G.ctx.workouts.map(w => w.id === b.dataset.id ? Object.assign({}, w, { name: nm }) : w), 'Umbenannt.'); return }
    if (a === 'wdel') { const w = G.ctx.workouts.find(x => x.id === b.dataset.id); if (!w || !confirm('Workout „' + w.name + '“ löschen? Deine gespeicherten Einheiten bleiben.')) return; await saveWorkouts(G.ctx.workouts.filter(x => x.id !== w.id), 'Workout gelöscht.'); return }
    if (a === 'sel') { G.sel = b.dataset.k; draw(); return }
    if (a === 'rest') { startRest(+b.dataset.s); return }
    if (a === 'editS') {   // gespeicherte Einheit wieder öffnen (vergessene Übung ergänzen, Sätze korrigieren)
      const s = G.A.sessions.find(x => x.id === b.dataset.id); if (!s) return;
      if (G.draft && !G.draft.edit && G.draft.ex.some(e => e.s.some(x => x.r)) && !confirm('Deinen offenen Entwurf verwerfen und die gespeicherte Einheit bearbeiten?')) return;
      G.draft = { plan: s.plan || '', wid: null, start: null, date: s.date, min: String(s.min || ''), rpe: s.rpe || 7, note: s.note || '', link: s.link || null, edit: s.id,
        ex: s.ex.map(e => ({ n: e.n, s: e.s.map(x => ({ w: x.w ? fmtW(x.w) : '', r: String(x.r), sd: x.sd })) })).concat((s.skip || []).map(n => ({ n, s: [{ w: '', r: '' }], skip: true }))) };
      G.saved = null; G.prs = null; G.msg = ''; saveDraft(); draw(); try { G.host.scrollIntoView({ block: 'start', behavior: 'smooth' }) } catch (e) {} return;
    }
    if (a === 'delS') { const s = G.A.sessions.find(x => x.id === b.dataset.id); if (!s || !confirm('Einheit vom ' + window.TrainingCore.fmt.date(s.date) + ' löschen?')) return; try { await G.ctx.remove(s.id); G.msg = 'Gelöscht.' } catch (er) { setMsg('Konnte nicht löschen: ' + er.message, true) } return }
    if (a === 'mus') { const k = key(b.dataset.n); G.mEdit = G.mEdit && G.mEdit.k === k && G.mEdit.at === b.dataset.at ? null : { k, n: b.dataset.n, at: b.dataset.at }; draw(); return }
    if (a === 'mrole') { await setRole(b.dataset.m, b.dataset.r); return }
    if (a === 'opt') { await setOpt(b.dataset.n, b.dataset.f); return }
    if (a === 'mreset') { const c = Object.assign({}, G.ctx.muscles); delete c[G.mEdit.k]; await saveMuscles(c); return }
    if (!d) return;
    if (a === 'qadd') { addEx(d, b.dataset.n) }
    else if (a === 'wload') { const w = G.ctx.workouts.find(x => x.id === b.dataset.id); if (!w) return; w.ex.forEach(n => addSlot(d, n, w.alt)); d.wid = w.id; d.plan = w.name }
    else if (a === 'wswitch') {   // falsches Workout erwischt: gespeicherte Einheit nur umbenennen, neuen Entwurf mit den richtigen Übungen füllen
      const w = G.ctx.workouts.find(x => x.id === b.dataset.id); if (!w || w.name === d.plan) return;
      if (d.edit) { d.plan = w.name; d.wid = null; G.msg = 'Heißt jetzt „' + w.name + '“, deine Sätze bleiben. Zum Übernehmen „Änderungen speichern“.' }
      else { if (!confirm('Auf „' + w.name + '“ wechseln? Die Übungen im Entwurf werden ersetzt.')) return; G.draft = Object.assign(newDraft(w.name, w.ex, w.id, w.alt), { date: d.date, link: d.link || null, rpe: d.rpe, min: d.min, note: d.note, start: d.start }) }
    }
    else if (a === 'skip') { d.ex[i].skip = !d.ex[i].skip }
    else if (a === 'var') { const e = d.ex[i], v = e.alts && e.alts[+b.dataset.v]; if (!v || key(v) === key(e.n)) return; switchVariant(e, v) }
    else if (a === 'valt') { G.vEdit = G.vEdit === i ? null : i }
    else if (a === 'vadd') {
      const e = d.ex[i], inp = $('gVar'), v = inp ? inp.value.trim().slice(0, 60) : ''; if (!v) return setMsg('Bitte den Namen der Variante eingeben.', true);
      const opts = e.alts || [e.n]; if (opts.some(x => key(x) === key(v))) return setMsg(v + ' ist schon dabei.', true); if (opts.length >= 4) return setMsg('Höchstens 4 Varianten pro Übung.', true);
      const old = e.slot || e.n; e.slot = old; e.alts = opts.concat([v]); G.vEdit = null; saveDraft(); draw(); await persistAlt(d, old, e, 'Variante „' + v + '“ hinzugefügt.'); return;
    }
    else if (a === 'vdel') {
      const e = d.ex[i], v = b.dataset.n; if (!e.alts || key(v) === key(e.n)) return; const old = e.slot || e.n;
      e.alts = e.alts.filter(x => key(x) !== key(v)); if (key(e.slot) === key(v)) e.slot = e.alts[0]; if (e.alts.length < 2) { delete e.alts; delete e.slot }
      saveDraft(); draw(); await persistAlt(d, old, e, 'Variante „' + v + '“ entfernt.'); return;
    }
    else if (a === 'mv') { if (!moveEx(d, i, i + (+b.dataset.d))) return }
    else if (a === 'side') { const x = d.ex[i].s[j]; x.sd = x.sd === 'r' ? 'l' : 'r' }
    else if (a === 'wnew') { const nm = ($('gWName').value || '').trim(); if (!nm) return setMsg('Gib dem Workout einen Namen.', true); const names = exNames(d); if (!names.length) return setMsg('Füg zuerst Übungen hinzu.', true); const id = 'w' + Date.now().toString(36); d.wid = id; d.plan = nm; saveDraft(); await saveWorkouts(G.ctx.workouts.filter(w => w.name.toLowerCase() !== nm.toLowerCase()).concat([{ id, name: nm, ex: names, alt: exAlt(d) }]), 'Workout „' + nm + '“ gespeichert – ab jetzt oben antippbar.'); return }
    else if (a === 'wupd') { const names = exNames(d); if (!names.length) return setMsg('Ein Workout braucht mindestens eine Übung.', true); await saveWorkouts(G.ctx.workouts.map(w => w.id === d.wid ? Object.assign({}, w, { ex: names, alt: exAlt(d) }) : w), 'Workout aktualisiert.'); return }
    else if (a === 'rmx') { if (d.ex[i].s.some(x => x.w || x.r) && !confirm(d.ex[i].n + ' entfernen?')) return; d.ex.splice(i, 1); G.vEdit = null }
    else if (a === 'adds') { const p = d.ex[i].s[d.ex[i].s.length - 1], n = { w: p ? p.w : '', r: p ? p.r : '' }; if (uniOf(d.ex[i].n)) n.sd = p && p.sd === 'l' ? 'r' : 'l'; d.ex[i].s.push(n) }
    else if (a === 'rms') { d.ex[i].s.splice(j, 1); if (!d.ex[i].s.length) d.ex[i].s.push({ w: '', r: '' }) }
    saveDraft(); draw();
  };
  if (!d) return;
  host.oninput = e => {
    const t = e.target; if (t.dataset.f) { d.ex[+t.dataset.i].s[+t.dataset.j][t.dataset.f] = t.value; saveDraft(); const l = $('gLive'); if (l) { const s = liveStats(); l.textContent = s.sets + ' Sätze · ' + nf(s.vol) + ' kg Volumen' } }
    else if (t.id === 'gDate') d.date = t.value; else if (t.id === 'gMin') d.min = t.value; else if (t.id === 'gNote') d.note = t.value; saveDraft();
  };
  bindDrag(host, d);
  host.querySelectorAll('#gRpe [data-r]').forEach(b => b.addEventListener('click', () => { d.rpe = +b.dataset.r; host.querySelectorAll('#gRpe [data-r]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); $('gRpeT').textContent = d.rpe + '/10'; saveDraft() }));
  const add = () => { const i = $('gNew'); if (!i.value.trim()) return; addEx(d, i.value); saveDraft(); draw(); const n = $('gNew'); if (n) n.focus() };
  $('gAdd').addEventListener('click', add); $('gNew').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add() } });
  $('gDrop').addEventListener('click', () => { if (!d.edit && d.ex.some(e => e.s.some(x => x.r)) && !confirm('Einheit verwerfen? Eingaben gehen verloren.')) return; stopRest(); G.draft = null; saveDraft(); draw() });
  $('gSave').addEventListener('click', async () => {
    const c = cleanSession({ ex: d.ex.filter(e => !e.skip).map(e => uniOf(e.n) ? e : Object.assign({}, e, { s: e.s.map(x => ({ w: x.w, r: x.r })) })) });
    if (!c.ex.length) return setMsg('Trag mindestens einen Satz mit Wiederholungen ein.', true);
    if (!d.date || d.date > G.ctx.today) return setMsg('Bitte ein Datum bis heute wählen.', true);
    const typed = num(d.min), auto = d.start ? Math.round((Date.now() - d.start) / 60000) : 0;
    const est = c.ex.reduce((a, e) => a + e.s.length, 0) * 3 + 8, min = isFinite(typed) ? typed : (auto >= 5 && auto <= 400 ? auto : est);
    if (!(min >= 5 && min <= 400)) return setMsg('Dauer bitte zwischen 5 und 400 Minuten.', true);
    $('gSave').disabled = true;
    try {
      const done = new Set(c.ex.map(e => key(e.n))), skip = d.wid ? [...new Set(d.ex.filter(e => !done.has(key(e.n))).map(e => e.n))] : d.ex.filter(e => e.skip).map(e => e.n);   // im Workout, aber ohne Sätze: zählt als ausgelassen
      const o = { plan: d.plan || '', date: d.date, min: Math.round(min), rpe: d.rpe, note: String(d.note || '').trim().slice(0, 120), ex: c.ex, skip, link: d.link || null };
      const prs = d.edit && G.ctx.update ? await G.ctx.update(d.edit, o) : await G.ctx.save(o);
      stopRest(); G.draft = null; saveDraft(); G.prs = prs; G.saved = prs && prs.id || null; G.msg = (d.edit ? 'Geändert: ' : 'Gespeichert: ') + c.ex.length + ' Übungen, ' + sessStats(c).sets + ' Sätze.'; draw();
    } catch (er) { $('gSave').disabled = false; setMsg('Konnte nicht speichern: ' + er.message, true) }
  });
}
/* Reihenfolge: ▲/▼ oder am Griff ⠿ ziehen (Finger, Stift, Maus). Mit einem Workout verknüpft: „Änderungen ins Workout übernehmen“ speichert die Reihenfolge. */
function moveEx(d, from, to) {
  G.vEdit = null;
  if (to < 0 || to >= d.ex.length || from === to) return false;
  const [x] = d.ex.splice(from, 1); d.ex.splice(to, 0, x);
  if (d.wid) G.msg = 'Reihenfolge geändert – „Änderungen ins Workout übernehmen“ speichert sie fürs nächste Mal.';
  return true;
}
function bindDrag(host, d) {
  host.querySelectorAll('.gdrag').forEach(hd => hd.addEventListener('pointerdown', ev => {
    if (ev.button > 0) return; ev.preventDefault();
    const from = +hd.dataset.i, card = hd.closest('.gx'), cards = [...host.querySelectorAll('.gx')], y0 = ev.clientY;
    let to = from, raf = 0, lastY = y0;
    try { hd.setPointerCapture(ev.pointerId) } catch (x) {}
    card.classList.add('gdragging');
    const mark = () => { cards.forEach(c => c.classList.remove('gins-b', 'gins-a')); if (to === from) return; const t = cards[to]; if (t) t.classList.add(to > from ? 'gins-a' : 'gins-b') };
    const edge = () => { const m = 70; if (lastY < m) scrollBy(0, -12); else if (lastY > innerHeight - m) scrollBy(0, 12); raf = requestAnimationFrame(edge) };
    raf = requestAnimationFrame(edge);
    const move = e => { if (e.pointerId !== ev.pointerId) return; lastY = e.clientY; card.style.transform = 'translateY(' + (e.clientY - y0) + 'px)';
      to = from; cards.forEach((c, k) => { if (c === card) return; const r = c.getBoundingClientRect(), mid = r.top + r.height / 2; if (k < from && e.clientY < mid) to = Math.min(to, k); if (k > from && e.clientY > mid) to = Math.max(to, k) }); mark() };
    const end = e => { if (e.pointerId !== ev.pointerId) return; cancelAnimationFrame(raf); hd.removeEventListener('pointermove', move); hd.removeEventListener('pointerup', end); hd.removeEventListener('pointercancel', end);
      card.style.transform = ''; card.classList.remove('gdragging'); cards.forEach(c => c.classList.remove('gins-b', 'gins-a'));
      if (e.type === 'pointerup' && moveEx(d, from, to)) { saveDraft(); draw() } };
    hd.addEventListener('pointermove', move); hd.addEventListener('pointerup', end); hd.addEventListener('pointercancel', end);
  }));
}
/* Übungen zu einer Whoop-Einheit eintragen (aus „Noch ergänzen“): dein Workout mit passendem Namen (sonst leer), Datum und Dauer vorbelegt.
   Optional aus dem Trainingsplan: o.ex = [{n, sets, skip}] – fehlt ein Workout mit diesem Namen, wird es aus diesen Übungen angelegt (wie „Als Workout speichern“);
   Sätze = Anzahl Zeilen für heute, skip = heute ausgelassen. Ohne o.ex alles wie bisher. */
function start(o) {
  G.prs = null; G.msg = '';
  const ws = (G.ctx && G.ctx.workouts) || [], w = ws.find(x => x.name.toLowerCase() === String(o.plan || '').toLowerCase());
  const plan = Array.isArray(o.ex) ? o.ex.filter(e => e && String(e.n || '').trim()) : null;
  G.draft = newDraft(w ? w.name : (o.plan || ''), w ? w.ex : plan ? plan.map(e => e.n) : [], w ? w.id : null, w && w.alt);
  if (plan) {
    const by = new Map(plan.map(e => [key(e.n), e]));
    G.draft.ex.forEach(x => { const e = by.get(key(x.n)) || by.get(key(x.slot || '')); if (!e) return; if (e.skip) x.skip = true; const n = Math.round(+e.sets); if (n > 0 && n <= 20) { while (x.s.length < n) x.s.push(Object.assign({}, x.s[x.s.length - 1] || { w: '', r: '' })); x.s.length = n } });
    if (w) plan.forEach(e => { if (!G.draft.ex.some(x => key(x.n) === key(e.n) || key(x.slot || '') === key(e.n))) { addEx(G.draft, e.n); const x = G.draft.ex[G.draft.ex.length - 1]; if (e.skip) x.skip = true } });
  }
  G.draft.date = o.date; G.draft.min = o.min ? String(o.min) : ''; G.draft.start = plan ? Date.now() : null; G.draft.link = o.link || null; if (o.rpe) G.draft.rpe = o.rpe;
  if (!w && plan && plan.length && o.plan && G.ctx && G.ctx.setWorkouts) {
    const id = 'w' + Date.now().toString(36); G.draft.wid = id; saveDraft();
    saveWorkouts(ws.filter(x => x.name.toLowerCase() !== String(o.plan).toLowerCase()).concat([{ id, name: String(o.plan).trim().slice(0, 40), ex: plan.map(e => e.n) }]), 'Workout „' + o.plan + '“ angelegt – ab jetzt oben antippbar und unter ✎ Workouts änderbar wie Push und Pull.');
    return;
  }
  saveDraft(); if (G.host) draw();
}
window.TrainingGym = { render, start, draw: () => { if (G.host && G.A) chart() }, core: Core };
})(typeof window !== 'undefined' ? window : globalThis);
