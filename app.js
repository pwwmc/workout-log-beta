/* Workout Log Beta: tester version of Workout Log. Offline, on-device; data lives in this browser's localStorage.
   Storage key and cache names differ from the original app, which shares the same github.io origin. */
(function () {
  'use strict';
  /* The plan is stored with the user's data (DB.plan); P is built from it by engine.js. New users start with SAMPLE_PLAN. */
  var P;
  var KEY = 'workoutlog.beta.v1';
  var VERSION = '0.3.2-beta';
  /* Terms version: bump when the first-launch agreement text changes, so every user agrees again. */
  var TERMS_VER = '2026-12-10';

  /* ---------- storage ---------- */
  function fresh() {
    var d0 = new Date(); d0.setDate(d0.getDate() + (7 - d0.getDay()) % 7);
    return { v: 1, obStats: { starts: 0, finishes: 0, furthest: null }, welcome: null, agree: null, profile: null, ob: null, plan: JSON.parse(JSON.stringify(SAMPLE_PLAN)), settings: { start: iso(d0), howOpen: false, baseHR: null, keepAwake: true, sound: true, lastExport: null },
      pos: { wk: 1, done: [] }, lighten: null, breakAck: null, sessions: [], sets: [], checks: [], body: [], cardio: [], nutrition: [], swaps: {}, active: null };
  }
  /* Fill in any fields a newer version added, so older saved data and older backups load cleanly. */
  function normalize(s) {
    var f = fresh(); for (var k in f) if (!(k in s)) s[k] = f[k];
    if (!s.settings || typeof s.settings !== 'object') s.settings = f.settings;
    for (var k2 in f.settings) if (!(k2 in s.settings)) s.settings[k2] = f.settings[k2];
    if (!s.swaps || typeof s.swaps !== 'object') s.swaps = {};
    if (!s.plan || !Array.isArray(s.plan.SESSIONS) || !s.plan.SESSIONS.length) s.plan = f.plan; /* e.g. a backup from the original app */
    return s;
  }
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.v === 1) return normalize(s);
    } catch (e) { /* fall through */ }
    return fresh();
  }
  var DB = load();
  P = buildProgram(DB.plan);
  /* Keep logged sets pointing at the right exercise when a session's exercise list changes (e.g. v1.2.1 swap).
     Only the internal index (exi) is re-aimed, by the exercise's original name; logged values never change. */
  function remapExercises() {
    var changed = false;
    DB.sets.forEach(function (st) {
      var sess = null; for (var i = 0; i < P.SESSIONS.length; i++) if (P.SESSIONS[i].key === st.key) sess = P.SESSIONS[i];
      if (!sess || (sess.ex[st.exi] && sess.ex[st.exi].n === st.orig)) return;
      for (var j = 0; j < sess.ex.length; j++) if (sess.ex[j].n === st.orig) { st.exi = j; changed = true; return; }
      if (st.exi < 900) { st.exi = 900 + st.exi; changed = true; } /* exercise no longer in the plan: keep it, grouped on its own */
    });
    if (DB.active) {
      var as = null; for (var k = 0; k < P.SESSIONS.length; k++) if (P.SESSIONS[k].key === DB.active.key) as = P.SESSIONS[k];
      if (as && DB.active.exIdx >= as.ex.length) { DB.active.exIdx = 0; changed = true; }
    }
    if (changed) try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch (e) { /* ignore */ }
  }
  /* v1.2.8: swaps belong to one session (key 'UB|Landmine rotation (rainbow)'), not to every session that has the
     exercise. Before, a swap made on Lower A also replaced the same exercise on Upper B. An old swap is kept only for
     the sessions where the most recent logged set of that exercise was the swapped-in one; otherwise it is dropped. */
  function migrateSwaps() {
    var old = DB.swaps || {}, out = {}, changed = false;
    Object.keys(old).forEach(function (nm) {
      if (nm.indexOf('|') > 0) { out[nm] = old[nm]; return; }
      changed = true;
      P.SESSIONS.forEach(function (s) {
        if (!s.ex.some(function (e) { return e.n === nm; })) return;
        for (var i = DB.sets.length - 1; i >= 0; i--) {
          var st = DB.sets[i];
          if (st.key === s.key && st.orig === nm) { if (st.ex === old[nm]) out[s.key + '|' + nm] = old[nm]; return; }
        }
      });
    });
    if (changed) { DB.swaps = out; try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch (e) { /* ignore */ } }
  }
  remapExercises(); migrateSwaps();
  /* v1.2.5: sessions finished before the program start date (practice runs) no longer count toward week 1,
     and an empty session left open on an earlier day is closed. Logged sets and sessions are kept as they are. */
  (function tidyPosition() {
    var changed = false, t = today();
    if (DB.pos && DB.pos.wk === 1 && DB.pos.done.length && DB.settings.start) {
      var keep = DB.pos.done.filter(function (k) { return DB.sessions.some(function (x) { return x.key === k && x.wk === 1 && x.date >= DB.settings.start; }); });
      if (keep.length !== DB.pos.done.length) { DB.pos.done = keep; changed = true; }
    }
    if (DB.active && DB.active.date < t && !DB.sets.some(function (x) { return x.sid === DB.active.sid; })) { DB.active = null; changed = true; }
    if (changed) try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch (e) { /* ignore */ }
  })();
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(DB)); }
    catch (e) { toast('Could not save. Phone storage may be full. Export now.'); }
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().then(function (ok) { UI.persisted = ok; });

  /* ---------- UI state (not saved) ---------- */
  var UI = { tab: 'today', screen: null, pick: null, sheet: null, swapOpen: false, extra: false, guideOpen: '', toast: '', detail: null,
    check: null, body: null, cardio: null, persisted: false, installEvt: null, updateReady: null };

  /* ---------- helpers ---------- */
  /* v1.2.15: last line of an exercise description links to a short demo clip. Opens in a new tab. */
  function demoLink(name, inline) {
    var d = P.demo(name);
    var a = '<a class="demo" href="' + esc(d.url) + '" target="_blank" rel="noopener noreferrer">Watch demo \u2197</a>';
    return inline ? a : '<div class="demorow">' + a + '<span class="small"> ' + esc(d.src) + '</span></div>';
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function today() { return iso(new Date()); }
  function parseD(s) { var a = s.split('-'); return new Date(+a[0], +a[1] - 1, +a[2]); }
  function addDays(s, n) { var d = parseD(s); d.setDate(d.getDate() + n); return iso(d); }
  function daysBetween(a, b) { return Math.round((parseD(b) - parseD(a)) / 86400000); }
  var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtDay(s) { var d = parseD(s); return DOW[d.getDay()] + ', ' + MON[d.getMonth()] + ' ' + d.getDate(); }
  function fmtShort(s) { var d = parseD(s); return MON[d.getMonth()] + ' ' + d.getDate(); }
  function num(n) { return String(Math.round(n * 100) / 100); }
  function fix1(n) { return (Math.round(n * 10) / 10).toFixed(1); }
  function fix2(n) { return (Math.round(n * 100) / 100).toFixed(2); }
  /* v1.2.10: blank stays blank. Show a hint, never save it. */
  function blank(v) { return v == null || v === ''; }
  function f1(v) { return blank(v) ? '' : fix1(v); }
  function f2(v) { return blank(v) ? '' : fix2(v); }
  /* v1.2.10: workouts open longer than this ask for the actual time at finish.
     v1.2.13: 30 min past the top of that session's estimate for the week (never under 90). */
  function longMin(a) { var e = a && P.estimate(a.key, a.wk); return Math.max(90, e ? e[1] + 30 : 90); }
  function estMid(a) { var e = a && P.estimate(a.key, a.wk); return e ? Math.round((e[0] + e[1]) / 2 / 5) * 5 : 75; }
  function setTime(s) { return s.t || parseInt(String(s.id).slice(0, 8), 36) || null; }
  function fmtMin(m) { return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m + ' min'; }
  function sessMin(x) { return x.min != null ? x.min : (x.endedAt && x.startedAt ? Math.max(1, Math.round((x.endedAt - x.startedAt) / 60000)) : null); }
  function isFullCheck(c) { return !!c && (c.full || c.sleep != null || c.hr != null || c.ready != null || c.sore != null || c.pain != null); }
  function mmss(s) { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + pad(s % 60); }
  function roundStep(x, st) { return Math.max(0, Math.round(x / st) * st); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function calWeek(dateStr) { return Math.floor(daysBetween(DB.settings.start, dateStr) / 7) + 1; }
  function getSession(key) { for (var i = 0; i < P.SESSIONS.length; i++) if (P.SESSIONS[i].key === key) return P.SESSIONS[i]; return null; }
  /* Swaps are saved per session: a swap on Lower A does not change Upper B. */
  function swapOf(ex, key) { return DB.swaps[key + '|' + ex.n] || null; }
  function exName(ex, key) { return swapOf(ex, key) || ex.n; }
  function unitOf(ex) { return ex.unit === 'kg' ? 'kg' : 'lb'; }
  function rxFor(ex, wk, key) {
    var r = P.rx(ex, wk, key), o = {}; for (var k in r) o[k] = r[k];
    if (DB.lighten && DB.lighten.wk === wk && !o.deload) { o.sets = Math.max(1, o.sets - 1); o.light = true; }
    return o;
  }
  function rangeTxt(r) { return r.lo === r.hi ? String(r.lo) : r.lo + '–' + r.hi; }
  function vol(s) { return s.bw ? s.r : s.w * s.r; }
  function gapPct(a, b) { var va = vol(a), vb = vol(b), mx = Math.max(va, vb); return mx ? Math.round(Math.abs(va - vb) / mx * 100) : 0; }
  function e1rm(w, r) { return w * (1 + r / 30); }
  function doneCount(ex, sets) { var w = sets.filter(function (s) { return !s.extra; }); return ex.uni ? w.filter(function (s) { return s.side === 'R'; }).length : w.length; }
  function phaseOf(wk) { return P.PHASES[Math.min(12, Math.max(1, wk))]; }
  function plannedDate(wk, key) { return addDays(DB.settings.start, (wk - 1) * 7 + getSession(key).day); }
  /* Today shows: a session picked today, else today's calendar session if it isn't done this week, else the next one not done. */
  /* v1.2.14: "Shift this week by a day". After a missed day the rest of the calendar week (to Saturday) runs one day
     late: today takes yesterday's session, and each later day takes the day before's plan. Saturday's rest day is the
     one given up. The next Sunday is back to the normal calendar. DB.shift = { from, until, days }. */
  function shiftOn() { var sh = DB.shift, t = today(); return !!(sh && t >= sh.from && t <= sh.until); }
  function planDow() { var d = new Date().getDay(); return shiftOn() ? (d - DB.shift.days + 7) % 7 : d; }
  function keyForDow(dow) { for (var i = 0; i < P.SESSIONS.length; i++) if (P.SESSIONS[i].day === dow) return P.SESSIONS[i].key; return null; }
  function shiftedDate(d) { return shiftOn() && d >= addDays(DB.shift.from, -DB.shift.days) && d < DB.shift.until ? addDays(d, DB.shift.days) : d; }
  /* Yesterday's calendar session, if it was missed this week and nothing was logged yesterday. Not on Sundays. */
  function missedYesterday() {
    var t = today(), y = addDays(t, -1), dow = new Date().getDay();
    if (dow === 0 || shiftOn() || DB.active || DB.shiftAsk === t || !DB.settings.start || y < DB.settings.start) return null;
    var yk = keyForDow(dow - 1);
    if (!yk || DB.pos.done.indexOf(yk) >= 0) return null;
    if (DB.sessions.some(function (x) { return x.date === y || x.date === t; })) return null;
    return yk;
  }
  function startShift() {
    var t = today(), dow = new Date().getDay(), yk = keyForDow((dow + 6) % 7);
    DB.shift = { from: t, until: addDays(t, 6 - dow), days: 1 };
    if (!DB.active && yk && DB.pos.done.indexOf(yk) < 0) { DB.pickToday = { date: t, key: yk }; UI.pick = yk; }
    save();
  }
  function calendarKey() { var dow = planDow(); for (var i = 0; i < P.SESSIONS.length; i++) if (P.SESSIONS[i].day === dow) return P.SESSIONS[i].key; return null; }
  function nextKey() {
    var pk = DB.pickToday; if (pk && pk.date === today() && DB.pos.done.indexOf(pk.key) < 0) return pk.key;
    var ck = calendarKey(); if (ck && DB.pos.done.indexOf(ck) < 0) return ck;
    for (var i = 0; i < P.ORDER.length; i++) if (DB.pos.done.indexOf(P.ORDER[i]) < 0) return P.ORDER[i]; return P.ORDER[0];
  }
  function currentKey() { if (DB.active) return DB.active.key; return UI.pick || nextKey(); }
  function lastSession() { return DB.sessions.length ? DB.sessions[DB.sessions.length - 1] : null; }

  /* ---------- progression ---------- */
  function adviseFrom(ex, last, r) {
    var u = unitOf(ex);
    if (!last || !last.length) return { w: ex.unit === 'bw' ? 0 : ex.startW, r: r.hi, why: 'No history yet. Pick a comfortable starting weight.', kind: 'first' };
    var work = last.filter(function (s) { return !s.extra; }); if (!work.length) work = last;
    var ws = work.map(function (s) { return s.w; });
    var base = ex.invert ? Math.min.apply(null, ws) : Math.max.apply(null, ws);
    var lastRx = work[0].rxSets || r.sets, lastHi = work[0].rxHi || r.hi;
    var cnt = ex.uni ? work.filter(function (s) { return s.side === 'R'; }).length : work.length;
    var hit = cnt >= lastRx && work.every(function (s) { return s.r >= lastHi; });
    var painHigh = work.some(function (s) { return s.pain != null && s.pain >= 4; });
    if (DB.lighten && DB.lighten.wk === UI._adviseWk && !r.deload) {
      var lw = ex.unit === 'bw' ? 0 : roundStep(ex.invert ? base / DB.lighten.f : base * DB.lighten.f, ex.step);
      return { w: lw, r: r.hi, why: 'About ' + Math.round((1 - DB.lighten.f) * 100) + '% lighter after a break.', kind: 'light' };
    }
    if (r.deload) return { w: base, r: r.hi, why: 'Deload week: same load as last time, easy effort.', kind: 'deload' };
    if (painHigh && ex.care) return { w: base, r: r.hi, why: 'Hold: shoulder pain was 4 or more last time.', kind: 'hold' };
    if (hit && r.prog && ex.inc > 0 && ex.unit !== 'bw') {
      var nw = ex.invert ? Math.max(0, base - ex.inc) : base + ex.inc;
      return { w: nw, r: r.lo, why: (ex.invert ? 'Less assistance' : 'Up ' + num(ex.inc) + ' ' + u) + ': you hit ' + lastHi + ' on every set last time.', kind: 'up' };
    }
    var lastW = work[work.length - 1], tgt = lastW.rxRir;
    if (!hit && r.prog && ex.unit !== 'bw' && ex.step > 0 && ex.role !== 'power' && lastW.rir != null && tgt != null && lastW.rir >= tgt + 2 && lastW.r >= (lastW.rxLo || r.lo) && !(painHigh && ex.care)) {
      var uw = ex.invert ? Math.max(0, base - ex.step) : base + ex.step;
      return { w: uw, r: r.lo, why: (ex.invert ? 'Less assistance' : 'Up ' + num(ex.step) + ' ' + u) + ': your last set had ' + (lastW.rir >= 5 ? '5+' : lastW.rir) + ' reps left, target ' + tgt + '.', kind: 'up' };
    }
    var missed = work.some(function (s) { return s.r < (s.rxLo || r.lo); });
    if (missed && ex.unit !== 'bw' && ex.role !== 'power' && ex.role !== 'core' && !r.deload) {
      var dw = ex.invert ? roundStep(base * 1.05 + ex.step / 2, ex.step) : roundStep(base * 0.95, ex.step);
      if (dw === base) dw = ex.invert ? base + ex.step : Math.max(0, base - ex.step);
      return { w: dw, r: r.lo, why: (ex.invert ? 'More assistance' : 'About 5% lighter') + ': a set fell short of ' + (work[0].rxLo || r.lo) + ' reps last time.', kind: 'down' };
    }
    return { w: base, r: r.hi, why: hit ? 'Same as last time.' : 'Same as last time. Aim for ' + r.hi + ' on every set at the target RIR.', kind: 'same' };
  }
  function lastSetsFor(name, excludeSid) {
    var hist = DB.sets.filter(function (s) { return s.ex === name && s.sid !== excludeSid; });
    if (!hist.length) return null;
    var sid = hist[hist.length - 1].sid;
    return hist.filter(function (s) { return s.sid === sid; });
  }
  function advise(ex, wk, key, excludeSid) { UI._adviseWk = wk; return adviseFrom(ex, lastSetsFor(exName(ex, key), excludeSid), rxFor(ex, wk, key)); }

  /* ---------- active session ---------- */
  function ensureActive(key) {
    if (DB.active && DB.active.key === key) return DB.active;
    DB.active = { sid: uid(), wk: DB.pos.wk, key: key, date: today(), startedAt: Date.now(), exIdx: 0, side: 'L', w: 0, r: 0, rir: null, pain: null, timerEnd: 0, timerTotal: 0, restDone: false, warm: !!UI.warmPre };
    UI.warmPre = false;
    return DB.active;
  }
  /* v1.2.13: session clock (elapsed since the session started). v1.2.16: plus a stopwatch Paul controls (Start / Pause / Reset); it never runs on its own.
     a.swAcc = ms banked while paused, a.swOn = start time of the current run (0 = paused). */
  function hms(sec) { sec = Math.max(0, Math.floor(sec)); var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60); return (h ? h + ':' + pad(m) : m) + ':' + pad(sec % 60); }
  function swMs(a) { return (a.swAcc || 0) + (a.swOn ? Date.now() - a.swOn : 0); }
  /* v1.3.1: the session clock is manual too (Paul): a.clkAcc / a.clkOn work like the stopwatch. Opening an exercise or logging a set
     creates the session record but never starts the clock. Finish saves the clock time; if it was never started, Finish asks for the time. */
  function clkMs(a) { return a ? (a.clkAcc || 0) + (a.clkOn ? Date.now() - a.clkOn : 0) : 0; }
  function clkUsed(a) { return !!(a && (a.clkOn || a.clkAcc)); }
  function clockTxt(a) { return { el: hms(clkMs(a) / 1000), sw: hms(swMs(a || {}) / 1000) }; }
  /* v1.3.2: two matching panels, same layout: title + state, time, then Start/Pause/Resume and Reset filling the panel width. */
  function clockPanel(title, t, id, on, used, tog, rst) {
    return '<div class="cpanel"><div class="chead"><span class="cl">' + title + '</span><span class="cstate' + (on ? ' on' : '') + '">' + (on ? 'Running' : used ? 'Paused' : 'Stopped') + '</span></div>' +
      '<span class="ct" id="' + id + '">' + t + '</span>' +
      '<div class="cbtns"><button class="swb' + (on ? '' : ' go') + '" data-a="' + tog + '">' + (on ? 'Pause' : used ? 'Resume' : 'Start') + '</button>' +
      '<button class="swb rst" data-a="' + rst + '" aria-label="Reset ' + title.toLowerCase() + '" title="Reset"' + (used ? '' : ' disabled') + '>\u21BA</button></div></div>';
  }
  function clockHtml(a, key, wk) {
    a = a || null; var k = a ? a.key : key, w = a ? a.wk : wk;
    var c = clockTxt(a), est = P.estTxt(k, w);
    return '<div class="clock" role="timer"><div class="cpanels">' +
      clockPanel('SESSION', c.el, 'clk-el', !!(a && a.clkOn), clkUsed(a), 'clk-toggle', 'clk-reset') +
      clockPanel('TIMER', c.sw, 'clk-sw', !!(a && a.swOn), !!(a && (a.swOn || a.swAcc)), 'sw-toggle', 'sw-reset') + '</div>' +
      (est ? '<div class="cl est">Session estimate ' + esc(est) + '</div>' : '') + '</div>';
  }
  function sessSets(sid) { return DB.sets.filter(function (s) { return s.sid === sid; }); }
  function exSets(a, i) { return DB.sets.filter(function (s) { return s.sid === a.sid && s.exi === i; }); }
  function openEx(i) {
    var key = currentKey(); var a = ensureActive(key); var ex = getSession(key).ex[i];
    a.exIdx = i; a.rir = null; a.pain = null; UI.extra = false; UI.swapOpen = false;
    var mine = exSets(a, i), last = mine[mine.length - 1];
    if (last) { a.w = last.w; a.r = last.r; a.side = ex.uni && last.side === 'L' ? 'R' : 'L'; }
    else { var adv = advise(ex, a.wk, a.key, a.sid); a.w = adv.w; a.r = adv.r; a.side = 'L'; }
    if (a.timerEnd && Date.now() > a.timerEnd + 60000) { a.timerEnd = 0; a.restDone = false; }
    save(); UI.screen = 'ex'; wake(true); render();
  }
  function logSet() {
    var a = DB.active, sess = getSession(a.key), ex = sess.ex[a.exIdx], r = rxFor(ex, a.wk, a.key);
    var mine = exSets(a, a.exIdx);
    var setNo = mine.filter(function (s) { return !ex.uni || s.side === a.side; }).length + 1;
    DB.sets.push({ id: uid(), sid: a.sid, date: a.date, wk: a.wk, key: a.key, exi: a.exIdx, ex: exName(ex, a.key), orig: ex.n, side: ex.uni ? a.side : 'Both', setNo: setNo,
      w: ex.unit === 'bw' ? 0 : a.w, r: a.r, rir: a.rir, rpe: a.rir == null ? null : 10 - a.rir, pain: a.pain, bw: ex.unit === 'bw', unit: ex.unit, dist: !!ex.dist, extra: UI.extra || false, rxSets: r.sets, rxHi: r.hi, rxLo: r.lo, rxRir: r.rir ? r.rir[1] : null, t: Date.now(), note: (a.note || '').trim() || undefined });
    if (ex.uni) a.side = a.side === 'L' ? 'R' : 'L';
    a.rir = null; a.pain = null; a.note = '';
    a.timerTotal = ex.rest; a.timerEnd = Date.now() + ex.rest * 1000; a.restDone = false;
    primeAudio(); save(); render();
  }
  function undoSet() {
    var a = DB.active, mine = exSets(a, a.exIdx); if (!mine.length) return;
    var gone = mine[mine.length - 1];
    DB.sets = DB.sets.filter(function (s) { return s.id !== gone.id; });
    if (gone.side === 'L' || gone.side === 'R') a.side = gone.side;
    a.w = gone.w; a.r = gone.r; a.timerEnd = 0; a.restDone = false; save(); render();
  }
  function finishSession() {
    var a = DB.active;
    if (!a) { var key = currentKey(); a = ensureActive(key); }
    var sets = sessSets(a.sid);
    var el = clkUsed(a) ? Math.max(1, Math.round(clkMs(a) / 60000)) : null, min = el, adj = false;
    if (el == null || el > longMin(a)) {
      if (blank(UI.finMin) || !(UI.finMin > 0)) { toast('Enter how long you actually trained'); return; }
      min = Math.round(UI.finMin); adj = el != null && min !== el;
    }
    if (!sets.length && !confirm('No sets logged. Mark this session as done anyway?')) return;
    /* v1.2.10: endedAt = start + actual minutes, so a forgotten Finish doesn't record hours of gym time. */
    DB.sessions.push({ id: a.sid, wk: a.wk, key: a.key, date: a.date, startedAt: a.startedAt, endedAt: a.startedAt + min * 60000, min: min, minAdjusted: adj || undefined, clock: el != null || undefined, light: !!(DB.lighten && DB.lighten.wk === a.wk) });
    UI.finMin = null;
    if (a.wk === DB.pos.wk && DB.pos.done.indexOf(a.key) < 0) DB.pos.done.push(a.key);
    if (DB.pos.done.length >= 4) {
      if (DB.lighten && DB.lighten.wk === DB.pos.wk) DB.lighten = null;
      DB.pos.wk += 1; DB.pos.done = [];
    }
    DB.active = null; UI.pick = null; UI.screen = null; UI.tab = 'today'; wake(false);
    save(); toast('Session saved'); render();
  }

  /* ---------- timer, sound, wake lock ---------- */
  var audioCtx = null;
  function primeAudio() { if (!DB.settings.sound) return; try { if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)(); if (audioCtx.state === 'suspended') audioCtx.resume(); } catch (e) { audioCtx = null; } }
  function beep() {
    if (!DB.settings.sound || !audioCtx) return;
    try {
      [0, 0.25].forEach(function (t) {
        var o = audioCtx.createOscillator(), g = audioCtx.createGain(); o.frequency.value = 880; o.connect(g); g.connect(audioCtx.destination);
        var s = audioCtx.currentTime + t; g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(0.4, s + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.18);
        o.start(s); o.stop(s + 0.2);
      });
    } catch (e) { /* ignore */ }
  }
  setInterval(function () {
    var a = DB.active, e = document.getElementById('clk-el'); if (!a || !e || !(a.clkOn || a.swOn)) return;
    var c = clockTxt(a), g = document.getElementById('clk-sw'); e.textContent = c.el; if (g) g.textContent = c.sw;
  }, 1000);
  setInterval(function () {
    var a = DB.active; if (!a || !a.timerEnd || a.restDone) return;
    var left = (a.timerEnd - Date.now()) / 1000;
    var t = document.getElementById('tleft'), b = document.getElementById('tbar');
    if (left <= 0) {
      a.restDone = true; save();
      if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
      beep(); if (UI.screen === 'ex') render(); return;
    }
    if (t) t.textContent = mmss(left);
    if (b) b.style.width = Math.round(left / a.timerTotal * 100) + '%';
  }, 250);
  var wakeLock = null;
  function wake(on) {
    if (!('wakeLock' in navigator)) return;
    if (on && DB.settings.keepAwake) { if (!wakeLock) navigator.wakeLock.request('screen').then(function (l) { wakeLock = l; l.addEventListener('release', function () { wakeLock = null; }); }).catch(function () {}); }
    else if (wakeLock) { wakeLock.release().catch(function () {}); wakeLock = null; }
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && UI.screen === 'ex') wake(true); });

  function toast(msg) { UI.toast = msg; render(); clearTimeout(toast.t); toast.t = setTimeout(function () { UI.toast = ''; render(); }, 2400); }

  /* ---------- icons ---------- */
  var IC = {
    chev: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#4A4F57" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
    down: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#4A4F57" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
    back: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
    check: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>',
    gear: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    today: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/></svg>',
    pulse: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12h4l3-7 4 14 3-7h4"/></svg>',
    tape: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h18v8H3zM7 8v3M11 8v4M15 8v3M19 8v4"/></svg>',
    chart: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19V5M4 19h16M8 15l4-4 3 3 5-6"/></svg>',
    book: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5zM20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5z"/></svg>'
  };

  /* ---------- small builders ---------- */
  function chipRow(list, cols, cur, act, toneFn, sm) {
    return '<div class="chips" style="grid-template-columns:repeat(' + cols + ',minmax(0,1fr))">' + list.map(function (n) {
      var on = cur === n.v, tone = toneFn ? toneFn(n.v) : 'var(--blue)';
      return '<button class="chip' + (sm ? ' sm' : '') + (on ? ' on' : '') + '" style="' + (on ? 'background:' + tone + ';border-color:' + tone : '') + '" data-a="' + act + '" data-v="' + n.v + '" aria-pressed="' + on + '">' + esc(n.l) + '</button>';
    }).join('') + '</div>';
  }
  function nums(a, b) { var o = []; for (var i = a; i <= b; i++) o.push({ v: i, l: String(i) }); return o; }
  function painTone(n) { return n >= 6 ? '#991B1B' : (n >= 4 ? '#C2410C' : '#1D4ED8'); }
  function stepper(label, value, field, act, sm, inputmode, ph) {
    return '<div class="stack"><div class="label">' + esc(label) + '</div><div class="stepper' + (sm ? ' sm' : '') + '">' +
      '<button data-a="' + act + '" data-d="-1" aria-label="Decrease ' + esc(label) + '">−</button>' +
      '<input type="text" inputmode="' + (inputmode || 'decimal') + '" data-f="' + field + '" value="' + esc(value) + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : '') + ' aria-label="' + esc(label) + '">' +
      '<button data-a="' + act + '" data-d="1" aria-label="Increase ' + esc(label) + '">+</button></div></div>';
  }
  function lineChart(pts, opts) {
    opts = opts || {};
    if (pts.length < 2) return '<div class="small">' + (pts.length ? 'One entry so far: ' + esc(opts.fmt ? opts.fmt(pts[0].y) : pts[0].y) + '. A trend shows after the next one.' : 'No entries yet.') + '</div>';
    var W = 320, H = 120, L = 6, R = 6, T = 12, B = 22;
    var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    if (x1 === x0) x1 = x0 + 1; if (y1 === y0) { y1 += 1; y0 -= 1; }
    var px = function (x) { return L + (x - x0) / (x1 - x0) * (W - L - R); }, py = function (y) { return T + (1 - (y - y0) / (y1 - y0)) * (H - T - B); };
    var line = pts.map(function (p) { return px(p.x).toFixed(1) + ',' + py(p.y).toFixed(1); }).join(' ');
    var f = opts.fmt || function (v) { return num(v); };
    var first = pts[0], last = pts[pts.length - 1];
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(opts.label || 'Trend') + ' from ' + esc(f(first.y)) + ' to ' + esc(f(last.y)) + '">' +
      '<line x1="' + L + '" y1="' + (H - B) + '" x2="' + (W - R) + '" y2="' + (H - B) + '" stroke="#DEDAD1"/>' +
      '<polyline points="' + line + '" fill="none" stroke="#1D4ED8" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<circle cx="' + px(last.x).toFixed(1) + '" cy="' + py(last.y).toFixed(1) + '" r="5" fill="#1D4ED8"/>' +
      '<text x="' + L + '" y="' + (H - 6) + '" font-size="12" fill="#4A4F57">' + esc(fmtShort(iso(new Date(first.x)))) + '</text>' +
      '<text x="' + (W - R) + '" y="' + (H - 6) + '" font-size="12" fill="#4A4F57" text-anchor="end">' + esc(fmtShort(iso(new Date(last.x)))) + '</text>' +
      '</svg><div class="small">' + esc(f(first.y)) + ' → <b>' + esc(f(last.y)) + '</b></div>';
  }

  /* ---------- screens ---------- */
  function navBar() {
    var t = [['today', 'Today', IC.today], ['check', 'Check-in', IC.pulse], ['body', 'Body', IC.tape], ['progress', 'Progress', IC.chart], ['guide', 'Guide', IC.book]];
    return '<nav class="nav">' + t.map(function (x) { return '<button class="' + (UI.tab === x[0] ? 'on' : '') + '" data-a="tab" data-v="' + x[0] + '">' + x[2] + x[1] + '</button>'; }).join('') + '</nav>';
  }

  function breakBanner() {
    var ls = lastSession(); if (!ls || DB.active) return '';
    var days = daysBetween(iso(new Date(ls.endedAt)), today());
    if (days < 14 || DB.breakAck === ls.id || DB.lighten) return '';
    var W = DB.pos.done.length ? DB.pos.wk : Math.max(1, DB.pos.wk - 1);
    var h = '<div class="card pad stack"><div style="font-size:18px;font-weight:700">Welcome back. It’s been ' + days + ' days.</div>';
    if (days >= 28) {
      h += '<div class="small">After 4 weeks or more, redo the two re-entry weeks, starting about 15% lighter.</div>' +
        '<button class="btn primary" data-a="break-restart">Restart with re-entry weeks</button>' +
        '<button class="btn" data-a="break-repeat" data-v="' + W + '">Repeat week ' + W + ', 10% lighter</button>';
    } else {
      h += '<div class="small">Recommended: repeat week ' + W + ' about 10% lighter with one set fewer, then carry on.</div>' +
        '<button class="btn primary" data-a="break-repeat" data-v="' + W + '">Repeat week ' + W + ', 10% lighter</button>';
    }
    return h + '<button class="btn link" data-a="break-carry">Carry on as planned</button></div>';
  }

  function exportDue() {
    var dates = DB.sets.map(function (s) { return s.date; }).concat(DB.checks.map(function (c) { return c.date; }), DB.body.map(function (b) { return b.date; }));
    if (!dates.length) return false;
    var first = dates.sort()[0], sat = new Date().getDay() === 6;
    var last = DB.settings.lastExport;
    if (!last) return sat || daysBetween(first, today()) >= 7;
    var d = daysBetween(last.slice(0, 10), today());
    return d >= 7 || (sat && d >= 1);
  }

  /* ---------- daily basics: protein and weight trend ---------- */
  function checkOn(d) { return DB.checks.filter(function (c) { return c.date === d; })[0] || null; }
  function proteinOn(d) {
    var c = checkOn(d); if (c && c.protein > 0) return c.protein;
    var n = DB.nutrition.filter(function (o) { return o.date === d && fullDay(o); })[0];
    return n ? n.protein : null;
  }
  function proteinWeek(end) {
    var vals = []; for (var i = 6; i >= 0; i--) { var v = proteinOn(addDays(end, -i)); if (v != null) vals.push(v); }
    return { n: vals.length, avg: vals.length ? vals.reduce(function (s, x) { return s + x; }, 0) / vals.length : null, hit: vals.filter(function (v) { return v >= N.protein[0]; }).length };
  }
  function bwAvg(end) {
    var from = addDays(end, -6), w = DB.checks.filter(function (c) { return c.bw && c.date >= from && c.date <= end; });
    return w.length ? { avg: w.reduce(function (s, c) { return s + c.bw; }, 0) / w.length, n: w.length } : null;
  }
  function weightTrend() {
    var t = today(), cur = bwAvg(t), prev = bwAvg(addDays(t, -7));
    return { cur: cur, prev: prev, change: cur && prev && cur.n >= 3 && prev.n >= 3 ? cur.avg - prev.avg : null };
  }
  function trendStatus(ch) {
    if (ch == null) return '';
    var loss = -ch;
    if (loss < N.lossPerWeek[0] - 0.1) return loss < 0 ? 'up, not down' : 'slower than target';
    if (loss > 1.5) return 'faster than target';
    return 'on target';
  }
  function dailyCard() {
    var t = today(), c = checkOn(t), pToday = c && c.protein ? c.protein : 0, pw = proteinWeek(t), wt = weightTrend();
    var pct = Math.min(100, Math.round(pToday / N.protein[0] * 100));
    var h = '<div class="card pad stack daily"><div class="row" style="justify-content:space-between"><div class="label">Daily basics</div><button class="btn link" style="min-height:36px;padding:0" data-a="tab" data-v="progress">Trends</button></div>';
    h += '<div class="grid2"><div class="stat dark"><span class="label">Weight, 7-day avg</span><span class="v">' + (wt.cur ? fix1(wt.cur.avg) : '–') + '<span style="font-size:16px"> lb</span></span><span class="small">' +
      (wt.change != null ? (wt.change > 0 ? '+' : '') + fix1(wt.change) + ' lb vs last week · ' + trendStatus(wt.change) : 'Goal: down 0.5–1.0 lb a week') + '</span></div>' +
      '<div class="stat dark"><span class="label">Protein today</span><span class="v">' + Math.round(pToday) + '<span style="font-size:16px"> g</span></span><span class="small">Target ' + N.protein[0] + '–' + N.protein[1] + ' · 7-day avg ' + (pw.avg == null ? '–' : Math.round(pw.avg) + ' g') + '</span></div></div>';
    h += '<div class="progress" aria-label="Protein ' + pct + '% of target"><div style="width:' + pct + '%"></div></div>';
    h += '<div class="label">Add protein</div><div class="chips" style="grid-template-columns:repeat(5,minmax(0,1fr))">' +
      N.proteinAdd.map(function (g) { return '<button class="chip sm" data-a="p-add" data-v="' + g + '">+' + g + '</button>'; }).join('') +
      '<button class="chip sm" data-a="p-add" data-v="-10" aria-label="Remove 10 grams">−10</button></div>';
    if (!c || !c.bw) h += '<button class="btn ghost" data-a="tab" data-v="check">Log this morning\u2019s weight</button>';
    return h + '</div>';
  }

  function renderToday() {
    var h = '';
    if (DB.pos.wk > 12) {
      return '<div class="scroll"><div class="row"><div class="grow"><div class="kicker">' + fmtDay(today()) + '</div><h1 class="h1">Program complete</h1></div>' +
        '<button class="iconbtn" data-a="settings" aria-label="Settings">' + IC.gear + '</button></div>' +
        '<div class="sub">All 12 weeks are logged. Export your data and compare the retests in the workbook.</div>' +
        '<button class="btn primary" data-a="export">Export my data</button>' +
        '<button class="btn" data-a="restart-block">Start a new 12 weeks</button></div>';
    }
    var key = currentKey(), sess = getSession(key), a = DB.active && DB.active.key === key ? DB.active : null;
    var wk = a ? a.wk : DB.pos.wk;
    var planned = plannedDate(wk, key);
    h += '<div class="row"><div class="grow stack" style="gap:4px"><div class="kicker">' + fmtDay(today()) + ' · Week ' + wk + ' · ' + esc(phaseOf(wk)) + '</div>' +
      '<h1 class="h1">' + esc(sess.name) + '</h1><div class="sub">' + esc(sess.focus) + ' · about ' + P.estTxt(key, wk) + (shiftedDate(planned) !== today() ? ' · planned ' + fmtShort(shiftedDate(planned)) : '') + '</div></div>' +
      '<button class="iconbtn" data-a="settings" aria-label="Settings">' + IC.gear + '</button></div>';
    if (!a) h += '<button class="btn link" style="align-self:flex-start;min-height:44px;padding-left:0" data-a="choose">Do a different session today</button>';
    if (UI.updateReady) h += '<button class="btn ghost" data-a="update">An update is ready. Tap to restart the app.</button>';
    if (today() < DB.settings.start && !DB.sets.length) h += '<div class="note info">The program starts ' + fmtDay(DB.settings.start) + '. You can start early if you like.</div>';
    if (DB.lighten && DB.lighten.wk === wk) h += '<div class="note info">This week runs about ' + Math.round((1 - DB.lighten.f) * 100) + '% lighter with one set fewer, after your break.</div>';
    h += breakBanner();
    if (a && a.date < today()) h += '<div class="note warn stack" style="gap:8px"><span>' + esc(sess.name) + ' from ' + fmtDay(a.date) + ' was never finished, so it is still showing. Finish it to count it, or discard it to see today\u2019s session.</span><div class="grid2"><button class="btn ghost" style="min-height:44px" data-a="finish-open">Finish it</button><button class="btn ghost" style="min-height:44px" data-a="choose">Discard…</button></div></div>';
    if (a && a.date >= today() && a.clkOn && clkMs(a) > longMin(a) * 60000) h += '<div class="note warn stack" style="gap:8px"><span>' + esc(sess.name) + ' clock has been running ' + fmtMin(Math.round(clkMs(a) / 60000)) + '. If you\u2019re done, finish it now. You\u2019ll be asked for the actual time.</span><button class="btn ghost" style="min-height:44px" data-a="finish-open">Finish it</button></div>';
    var mk = missedYesterday();
    if (mk) h += '<div class="note warn stack" style="gap:8px"><span>You missed ' + esc(getSession(mk).name) + ' yesterday. Do it today and push the rest of this week back one day? You give up Saturday\u2019s rest day, and next Sunday is back to normal.</span><div class="grid2"><button class="btn ghost" style="min-height:44px" data-a="shift-start">Shift this week</button><button class="btn ghost" style="min-height:44px" data-a="shift-no">No thanks</button></div></div>';
    if (shiftOn()) h += '<div class="note info row" style="gap:10px"><span class="grow">This week is running one day late. Back to the normal calendar ' + fmtDay(addDays(DB.shift.until, 1)) + '.</span><button class="btn ghost" style="min-height:44px" data-a="shift-undo">Undo</button></div>';
    var ckT = calendarKey();
    if (!a && ckT && ckT !== key && DB.pos.done.indexOf(ckT) >= 0 && DB.sessions.some(function (x) { return x.key === ckT && x.date === today(); })) h += '<div class="note info">' + esc(getSession(ckT).name) + ' is done for today. This is your next session.</div>';
    if (exportDue()) h += '<div class="note warn row" style="gap:10px"><span class="grow">Weekly backup is due.</span><button class="btn ghost" style="min-height:44px" data-a="export">Export</button></div>';
    h += dailyCard();
    var dow = new Date().getDay(), pdow = planDow(), slot = pdow === 5 ? 'Boxing conditioning: ' + (P.FRIDAY[Math.min(12, DB.pos.wk)] || P.CALENDAR_DAY[5]) : P.CALENDAR_DAY[pdow];
    var lb = lastOf(DB.body);
    if (dow === 6 && (!lb || daysBetween(lb.date, today()) >= P.MEASURE_DAYS - 2)) h += '<div class="note info row" style="gap:10px"><span class="grow">Monthly measurements are due (waist, shoulders, hips, arms, thighs, calves).</span><button class="btn ghost" style="min-height:44px" data-a="tab" data-v="body">Measure</button></div>';
    if (dow === 6) {
      var li = DB.settings.lastNutritionImport, recent = li && daysBetween(li.slice(0, 10), today()) < 1;
      if (recent && DB.nutrition.length) h += '<div class="card pad stack"><div class="label">Nutrition this week</div><div style="font-size:17px;line-height:1.4">' + esc(nutritionLine(nutritionWeek(lastOf(DB.nutrition).date))) + '</div><button class="btn link" data-a="tab" data-v="progress">See details</button></div>';
      else h += '<div class="note info row" style="gap:10px"><span class="grow">Import this week\u2019s Cronometer file.</span><button class="btn ghost" style="min-height:44px" data-a="settings">Import</button></div>';
    }
    if (pdow === 2 || pdow === 5 || pdow === 6) h += '<div class="card pad stack"><div class="label">Today on the calendar' + (shiftOn() ? ' (shifted a day)' : '') + '</div><div style="font-size:17px;line-height:1.4">' + esc(slot) + '</div><button class="btn ghost" data-a="cardio">Log cardio or footwork</button></div>';

    var doneEx = 0;
    var cards = sess.ex.map(function (ex, i) {
      var r = rxFor(ex, wk, key), sets = a ? exSets(a, i) : [], d = doneCount(ex, sets), complete = d >= r.sets; if (complete) doneEx++;
      var adv = advise(ex, wk, key, a ? a.sid : null);
      var load = ex.unit === 'bw' ? (ex.dist ? '' : 'bodyweight') : num(adv.w) + ' ' + unitOf(ex);
      if (ex.invert && ex.unit !== 'bw') load = num(adv.w) + ' lb assist';
      var target = r.sets + ' × ' + rangeTxt(r) + (ex.dist ? ' m' : '') + (ex.uni ? ' each' : '') + (load ? ' · ' + load : '') + ' · ' + r.eff;
      var pills = ''; for (var k = 0; k < r.sets; k++) pills += '<span class="pill' + (k < d ? ' on' : '') + '"></span>';
      var swapped = swapOf(ex, key);
      return '<button class="excard' + (complete ? ' done' : '') + '" data-a="open-ex" data-v="' + i + '">' +
        '<span class="num">' + (complete ? '✓' : (i + 1)) + '</span><span class="grow stack" style="gap:6px">' +
        '<span class="exname">' + esc(exName(ex, key)) + '</span>' + (swapped ? '<span class="small" style="font-weight:600">Swapped in for ' + esc(ex.n) + '. To switch back: tap, then Swap exercise.</span>' : '') + '<span class="sub">' + esc(target) + '</span>' +
        '<span class="meta"><span class="pills">' + pills + '</span><span class="small" style="font-weight:600">' + (complete ? 'Done' : (d ? d + ' of ' + r.sets + ' sets' : r.sets + (r.sets === 1 ? ' set' : ' sets'))) + '</span>' +
        (ex.uni ? '<span class="tag uni">LEFT / RIGHT</span>' : '') + (ex.role === 'power' ? '<span class="tag power">POWER</span>' : '') + (ex.day === 'H' ? '<span class="tag heavy">HEAVY</span>' : ex.day === 'M' ? '<span class="tag moderate">MODERATE</span>' : '') + (ex.care ? '<span class="tag care">SHOULDER CARE</span>' : '') + (ex.pt ? '<span class="tag pt">CHECK WITH PT</span>' : '') + (swapped ? '<span class="tag swap">SWAP</span>' : '') +
        '</span></span>' + IC.chev + '</button>';
    }).join('');
    h += '<div class="row"><div class="progress"><div style="width:' + Math.round(doneEx / sess.ex.length * 100) + '%"></div></div><div style="font-size:16px;font-weight:600;white-space:nowrap">' + doneEx + ' of ' + sess.ex.length + ' done</div></div>';
    if (a && a.date >= today()) h += clockHtml(a);
    else if (!a) h += clockHtml(null, key, wk) + '<div class="small" style="margin-top:-6px">The session clock only runs when you tap Start. Pause it for breaks; Finish saves its time.</div>';
    var warm = a ? a.warm : UI.warmPre;
    var wu = P.WARMUP[key];
    h += '<div class="warmwrap' + (warm ? ' on' : '') + '"><button class="warm' + (warm ? ' on' : '') + '" data-a="warm" aria-pressed="' + !!warm + '"><span class="box">' + (warm ? IC.check : '') + '</span><span class="stack" style="gap:2px"><span style="font-size:18px;font-weight:600">Warm-up, ' + esc(wu ? wu.mins : '8–10 min') + '</span><span class="small">' + (wu ? 'Bike or elliptical 5 min, then ' + (wu.steps.length - 1) + ' mobility moves. Ramp-up sets are on each exercise.' : 'Bike 5 min, then mobility.') + '</span></span></button>' +
      (wu ? '<button class="btn link" data-a="warm-open" aria-expanded="' + !!UI.warmOpen + '">' + (UI.warmOpen ? 'Hide steps' : 'Show steps') + '</button>' +
        (UI.warmOpen ? '<ol class="warmlist">' + wu.steps.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ol><div class="small">' + esc(P.WARMUP.after) + '</div>' : '') : '') + '</div>';
    h += cards;
    h += '<button class="btn" data-a="finish-open">Finish session</button>';
    h += '<div class="grid2"><button class="btn link" data-a="choose">Choose another session</button><button class="btn link" data-a="cardio">Log cardio</button></div>';
    return '<div class="scroll">' + h + '</div>';
  }

  /* Ramp-up (warm-up) sets for an exercise, shown before its first working set. */
  function warmSetsHtml(ex, adv, r, wk, u, key) {
    var swapped = !!swapOf(ex, key);
    if (ex.warmTxt && !swapped) return '<div class="warmsets"><div class="label">Warm-up for this exercise</div><div>' + esc(ex.warmTxt) + '</div></div>';
    if (!ex.ramp) return '';
    var list = P.ramp(ex, adv.w, wk, wk === 12 && ex.test && r.sets === 1);
    if (!list.length) return '<div class="warmsets"><div class="label">Warm-up sets</div><div>One easy set of 8–10 at about half your working weight.</div></div>';
    var unit = ex.invert ? 'lb assist' : u;
    return '<div class="warmsets"><div class="label">Warm-up sets (not logged) \u00b7 rest 45\u201360 s, 90 s before set 1</div><div>' +
      list.map(function (x) { return (x.label && !swapped ? esc(x.label) : x.w === 0 ? 'Lightest setting' : num(x.w) + ' ' + unit) + ' \u00d7 ' + x.reps + (ex.uni ? ' each side' : ''); }).join(' \u00b7 ') + '</div></div>';
  }

  function renderEx() {
    var a = DB.active, sess = getSession(a.key), ex = sess.ex[a.exIdx], r = rxFor(ex, a.wk, a.key);
    var sets = exSets(a, a.exIdx), d = doneCount(ex, sets), complete = d >= r.sets, showInputs = !complete || UI.extra;
    var adv = advise(ex, a.wk, a.key, a.sid), u = unitOf(ex), name = exName(ex, a.key), swappedEx = swapOf(ex, a.key);
    var h = '<div class="topbar"><button class="back" data-a="back">' + IC.back + 'Today</button><div class="grow"></div>' +
      '<button class="btn link" data-a="prev-ex" ' + (a.exIdx === 0 ? 'disabled' : '') + ' aria-label="Previous exercise">‹ Prev</button>' +
      '<div class="small" style="font-weight:600">' + (a.exIdx + 1) + ' of ' + sess.ex.length + '</div>' +
      '<button class="btn link" data-a="next-ex" ' + (a.exIdx === sess.ex.length - 1 ? 'disabled' : '') + ' aria-label="Next exercise">Next ›</button></div>';
    h += clockHtml(a);
    if (a.timerEnd && (a.restDone || Date.now() < a.timerEnd)) {
      var left = Math.max(0, (a.timerEnd - Date.now()) / 1000);
      h += '<div class="timer"><div class="row"><div class="grow stack" style="gap:0"><span class="tl">' + (a.restDone ? 'REST DONE · NEXT SET' : 'RESTING') + '</span><span class="t" id="tleft">' + (a.restDone ? 'Go' : mmss(left)) + '</span></div>' +
        '<button class="b1" data-a="rest-add">+30 s</button><button class="b2" data-a="rest-skip">' + (a.restDone ? 'Close' : 'Skip') + '</button></div>' +
        '<div class="tbar"><div id="tbar" style="width:' + (a.restDone ? 0 : Math.round(left / a.timerTotal * 100)) + '%"></div></div></div>';
    }
    h += '<div class="scroll" style="gap:16px">';
    h += '<div class="stack"><h1 class="h1 sm">' + esc(name) + '</h1>' +
      '<div style="font-size:18px;font-weight:600">' + r.sets + ' × ' + rangeTxt(r) + (ex.dist ? ' m' : '') + (ex.uni ? ' each side' : '') + ' · ' + esc(r.eff) + '</div>' +
      '<div class="sub">Rest ' + esc(ex.restTxt) + '</div>' +
      (ex.care || ex.pt ? '<div class="row" style="flex-wrap:wrap;gap:6px">' + (ex.care ? '<span class="tag care">SHOULDER CARE · pain rule applies</span>' : '') + (ex.pt ? '<span class="tag pt">CHECK WITH PT before doing this</span>' : '') + '</div>' : '') +
      (swappedEx ? '<div class="small">Swapped in for ' + esc(ex.n) + ' in ' + esc(sess.name) + ' only. Logged under its own name.</div>' : '') +
      (r.note ? '<div class="note info">' + esc(r.note) + '</div>' : '') +
      /* how-to and warm-up fold away; the choice is remembered across exercises and sessions */
      '<div class="card"><button class="acc' + (DB.settings.howOpen ? ' open' : '') + '" data-a="how-toggle" aria-expanded="' + !!DB.settings.howOpen + '"><span class="t" style="font-size:18px">Exercise instructions and warm-up</span>' + IC.down + '</button>' +
      (DB.settings.howOpen ? '<div class="stack" style="gap:10px;padding:0 12px 12px">' +
        '<div class="cue">' + esc(swappedEx ? 'Same purpose as ' + ex.n + '. Use the usual technique for this exercise.' : ex.cue) + '</div>' +
        demoLink(name) + warmSetsHtml(ex, adv, r, a.wk, u, a.key) + '</div>' : '') + '</div>' +
      (adv.kind !== 'first' || !sets.length ? '<div class="small"><b>Suggestion:</b> ' + esc(ex.unit === 'bw' ? 'Reps as prescribed.' : num(adv.w) + ' ' + (ex.invert ? 'lb assistance' : u) + '. ' + adv.why) + '</div>' : '') +
      '<div class="row" style="flex-wrap:wrap;gap:8px"><button class="btn ghost" data-a="swap-toggle">' + (UI.swapOpen ? 'Close swap list' : 'Swap exercise') + '</button><button class="btn ghost" data-a="hist" data-v="' + esc(name) + '">History</button></div>';
    if (UI.swapOpen) {
      var cur = exName(ex, a.key);
      h += '<div class="stack" style="gap:8px"><div class="label">Same purpose, from your exercise library. The swap applies to ' + esc(sess.name) + ' only and stays until you switch back.</div>' +
        [ex.n].concat(ex.alts).map(function (nm, k) { return '<button class="option' + (cur === nm ? ' on' : '') + '" data-a="swap-pick" data-v="' + esc(nm) + '">' + (k === 0 ? 'Original: ' : '') + esc(nm) + (cur === nm ? '  ✓' : '') + '</button>'; }).join('') + '</div>';
    }
    h += '</div>';

    if (sets.length) {
      h += '<div class="card list">';
      if (ex.uni) {
        var Ls = sets.filter(function (s) { return s.side === 'L'; }), Rs = sets.filter(function (s) { return s.side === 'R'; });
        for (var i = 0; i < Ls.length; i++) {
          var L = Ls[i], R = Rs[i], g = R ? gapPct(L, R) : null;
          h += '<div class="li row"><span class="setn">' + (i + 1) + '</span><span class="grow stack" style="gap:2px"><span class="setd">L ' + setTxt(ex, L) + (R ? ' &nbsp; R ' + setTxt(ex, R) : ' &nbsp; R …') + '</span>' +
            (L.extra ? '<span class="small">Extra set</span>' : '') + noteTxt(L, 'L') + (R ? noteTxt(R, 'R') : '') + (g != null && g > 10 ? '<span class="small">' + (vol(L) > vol(R) ? 'Right' : 'Left') + ' side behind by more than 10%</span>' : '') + '</span>' +
            (g != null ? '<span class="gap' + (g > 10 ? ' flag' : '') + '">Gap ' + g + '%</span>' : '') + '</div>';
        }
      } else {
        sets.forEach(function (s, i) {
          var m = []; if (s.extra) m.push('Extra set'); if (s.rir != null) m.push('RIR ' + (s.rir >= 5 ? '5+' : s.rir)); else if (s.rpe) m.push('RPE ' + s.rpe); if (s.pain != null) m.push('Shoulder ' + s.pain);
          h += '<div class="li row"><span class="setn">' + (i + 1) + '</span><span class="grow stack" style="gap:2px"><span class="setd">' + setTxt(ex, s, true) + '</span>' + (m.length ? '<span class="small">' + m.join(' · ') + '</span>' : '') + noteTxt(s) + '</span></div>';
        });
      }
      h += '<div class="row" style="justify-content:space-between"><button class="btn link" data-a="set-note" data-v="' + sets[sets.length - 1].id + '">' + (sets[sets.length - 1].note ? 'Edit note on last set' : 'Add note to last set') + '</button><button class="btn link" data-a="undo">Undo last set</button></div></div>';
    }

    if (showInputs) {
      h += '<div class="stack" style="gap:16px">';
      if (ex.uni) h += '<div class="stack"><div class="label">Side (left first)</div><div class="seg"><button class="' + (a.side === 'L' ? 'on' : '') + '" data-a="side" data-v="L">Left</button><button class="' + (a.side === 'R' ? 'on' : '') + '" data-a="side" data-v="R">Right</button></div></div>';
      if (ex.unit !== 'bw') h += stepper(ex.wLabel || (u === 'kg' ? 'Weight (kg)' : 'Weight (lb)'), num(a.w), 'w', 'w-step');
      h += stepper(ex.dist ? 'Distance (m)' : (ex.repsLabel || 'Reps'), String(a.r), 'r', 'r-step', false, 'numeric');
      var tRir = ex.uni ? P.rirFor(r, Math.min(r.sets, sets.filter(function (s) { return !s.extra && s.side === a.side; }).length + 1)) : P.rirFor(r, Math.min(r.sets, d + 1));
      h += '<div class="stack"><div class="label">Reps left in reserve (optional) · 0 = couldn\u2019t do another' + (tRir != null && !UI.extra ? ' · target ' + tRir : '') + '</div>' +
        chipRow([0, 1, 2, 3, 4, 5].map(function (n) { return { v: n, l: n === 5 ? '5+' : String(n) }; }), 6, a.rir, 'rir', function (n) { return tRir != null && n < tRir ? '#C2410C' : '#1D4ED8'; }) + '</div>';
      h += '<div class="stack"><label class="label" for="setnote">Note for this set (optional)</label><input id="setnote" class="field" type="text" data-f="set-note" maxlength="200" placeholder="e.g. mild elbow pain, thigh discomfort" value="' + esc(a.note || '') + '"></div>';
      h += '<div class="stack"><div class="label">Left shoulder pain (optional) · 0–10</div>' + chipRow(nums(0, 10), 6, a.pain, 'pain', painTone, true);
      if (a.pain != null) h += a.pain >= 6 ? '<div class="note stop">Stop this movement today and tell your PT.</div>' : a.pain >= 4 ? '<div class="note warn">Hold the load. Cut sets by a third or use the alternative.</div>' : '<div class="note info">0–3: carry on.</div>';
      h += '</div></div>';
    }
    h += '</div>';

    var label, act, sec = '';
    if (showInputs) {
      label = UI.extra ? 'Log extra set' : (ex.uni ? 'Log ' + (a.side === 'L' ? 'left' : 'right') + ' · set ' + (d + 1) + ' of ' + r.sets : 'Log set ' + (d + 1) + ' of ' + r.sets);
      act = 'log';
      if (UI.extra) sec = '<button class="btn link" data-a="extra-off">Done with extra sets</button>';
    } else {
      if (a.exIdx < sess.ex.length - 1) { label = 'Next: ' + exName(sess.ex[a.exIdx + 1], a.key); act = 'next-ex'; }
      else { label = 'Finish session'; act = 'finish-open'; }
      sec = '<button class="btn link" data-a="extra-on">Log an extra set</button>';
    }
    h += '<div class="footer">' + sec + '<button class="btn primary" data-a="' + act + '">' + esc(label) + '</button></div>';
    return h;
  }
  /* v1.2.13: optional free-text note per set. */
  function noteTxt(s, side) { return s && s.note ? '<span class="small setnote">' + (side ? side + ': ' : '') + esc(s.note) + '</span>' : ''; }
  function setTxt(ex, s, long) {
    if (s.bw) return s.r + (long ? ' reps' : '');
    if (s.dist) return s.r + ' m × ' + num(s.w);
    var u = s.unit === 'kg' ? ' kg' : (long ? ' lb' : '');
    return long ? s.r + ' reps × ' + num(s.w) + u + (ex && ex.invert ? ' assist' : '') : s.r + ' × ' + num(s.w);
  }

  function renderFinish() {
    var a = DB.active, key = a ? a.key : currentKey(), sess = getSession(key), wk = a ? a.wk : DB.pos.wk;
    var sets = a ? sessSets(a.sid) : [], volume = 0, maxPain = null, doneEx = 0;
    sets.forEach(function (s) { if (!s.bw && s.unit !== 'kg') volume += s.w * s.r; if (s.pain != null) maxPain = Math.max(maxPain == null ? 0 : maxPain, s.pain); });
    var rows = sess.ex.map(function (ex, i) {
      var mine = a ? exSets(a, i) : [], r = rxFor(ex, wk, key), d = doneCount(ex, mine); if (d >= r.sets) doneEx++;
      if (!mine.length) return '<div class="li"><div class="row"><span class="grow" style="font-size:17px;font-weight:700">' + esc(exName(ex, key)) + '</span><span class="small" style="font-weight:700">Not logged</span></div></div>';
      var nextWk = Math.min(12, wk + 1); UI._adviseWk = nextWk;
      var nx = adviseFrom(ex, mine, rxFor(ex, nextWk, key));
      var best = mine.reduce(function (p, c) { return vol(c) > vol(p) ? c : p; });
      var nextTxt = ex.unit === 'bw' ? 'Keep' : (nx.kind === 'up' ? num(nx.w) + ' ' + (ex.invert ? 'lb assist' : unitOf(ex)) + ' ↑' : 'Stay ' + num(nx.w) + ' ' + (ex.invert ? 'lb assist' : unitOf(ex)));
      var gapTxt = '';
      if (ex.uni) {
        var Ls = mine.filter(function (s) { return s.side === 'L'; }), Rs = mine.filter(function (s) { return s.side === 'R'; }), worst = 0;
        for (var k = 0; k < Math.min(Ls.length, Rs.length); k++) worst = Math.max(worst, gapPct(Ls[k], Rs[k]));
        if (Rs.length) gapTxt = '<span class="gap' + (worst > 10 ? ' flag' : '') + '" style="align-self:flex-start">Left/right gap ' + worst + '%' + (worst > 10 ? ' · add a set for the weaker side' : '') + '</span>';
      }
      return '<div class="li stack" style="gap:3px"><div class="row" style="justify-content:space-between"><span style="font-size:17px;font-weight:700">' + esc(exName(ex, key)) + '</span>' +
        '<span class="' + (nx.kind === 'up' ? 'tag uni' : 'small') + '" style="font-weight:700;white-space:nowrap">' + esc(nextTxt) + '</span></div>' +
        '<span class="small">' + d + ' of ' + r.sets + ' sets · best ' + setTxt(ex, best, true) + '</span>' + gapTxt + '</div>';
    }).join('');
    var noClk = a && !clkUsed(a), mins = a && !noClk ? Math.max(1, Math.round(clkMs(a) / 60000)) : 0, long = a && (noClk || mins > longMin(a)), longCard = '';
    if (long) {
      var ts = sets.map(setTime).filter(function (t) { return t; }), firstT = ts.length ? Math.min.apply(null, ts) : 0, lastT = ts.length ? Math.max.apply(null, ts) : 0;
      var sug = firstT ? Math.round((lastT - firstT) / 60000) + 15 : null; /* first to last set, plus about 10 min warm-up and 5 min after */
      if (sug != null && !noClk && sug >= mins) sug = null;
      UI._finSug = sug || estMid(a);
      longCard = '<div class="note warn stack" style="gap:10px"><span>' + (noClk ? 'The session clock wasn\u2019t started, so enter how long you trained.' : 'The session clock shows ' + fmtMin(mins) + '. If you forgot to pause it, enter how long you actually trained.') + ' Only that time is saved.</span>' +
        stepper('Actual workout time (minutes)', blank(UI.finMin) ? '' : String(UI.finMin), 'fin-min', 'fin-step', true, 'numeric', sug ? String(sug) : String(estMid(a))) +
        '<div class="grid2">' + (sug ? '<button class="btn ghost" style="min-height:44px" data-a="fin-set" data-v="' + sug + '">From your sets: ' + sug + ' min</button>' : '') +
        (noClk ? '' : '<button class="btn ghost" style="min-height:44px" data-a="fin-set" data-v="' + mins + '">It really was ' + fmtMin(mins) + '</button>') + '</div></div>';
      if (!blank(UI.finMin)) mins = Math.round(UI.finMin);
    }
    var h = '<div class="topbar"><button class="back" data-a="back">' + IC.back + 'Back</button></div><div class="scroll">' +
      '<div class="stack" style="gap:4px"><div class="kicker">' + fmtDay(today()) + ' · ' + esc(sess.name) + ' · Week ' + wk + '</div><h1 class="h1">Finish session</h1></div>' +
      longCard + '<div class="grid2">' + [['Time', mins ? (long && blank(UI.finMin) ? '?' : fmtMin(mins)) : '–'], ['Exercises', doneEx + ' of ' + sess.ex.length], ['Volume (lb)', Math.round(volume).toLocaleString('en-US')], ['Max shoulder pain', maxPain == null ? '–' : maxPain + ' / 10']]
        .map(function (s) { return '<div class="stat"><span class="label">' + s[0] + '</span><span class="v">' + s[1] + '</span></div>'; }).join('') + '</div>' +
      '<h2 class="h2">Next time</h2><div class="card list">' + rows + '</div>' +
      '<div class="small">Top of the rep range on every set at target effort adds weight next time.</div>' +
      '<button class="btn primary" data-a="finish">Save and finish</button></div>';
    return h;
  }

  function lastOf(arr) { return arr.length ? arr[arr.length - 1] : null; }
  function lastBw() { for (var i = DB.checks.length - 1; i >= 0; i--) if (DB.checks[i].bw) return DB.checks[i].bw; return null; }
  function baseHR() {
    if (DB.settings.baseHR) return +DB.settings.baseHR;
    var w1 = DB.checks.filter(function (c) { return c.hr && calWeek(c.date) === 1; });
    if (!w1.length) return null;
    return Math.round(w1.reduce(function (s, c) { return s + c.hr; }, 0) / w1.length);
  }
  /* v1.3.0: native date picker (phone calendar) for entering or correcting a past day. Future dates are blocked. */
  function datePick(id, field, val, backAct) {
    return '<div class="stack" style="gap:6px"><label class="label" for="' + id + '">Date · tap to pick another day</label><div class="row" style="gap:10px">' +
      '<input id="' + id + '" class="field grow" type="date" data-f="' + field + '" value="' + esc(val) + '" max="' + today() + '">' +
      (backAct ? '<button class="btn ghost" style="flex:0 0 auto" data-a="' + backAct + '">Today</button>' : '') + '</div></div>';
  }
  function renderCheck() {
    if (!UI.check) {
      var t = UI.checkDate || today(), ex = checkOn(t), before = DB.checks.filter(function (c) { return c.date < t; });
      var lastV = function (k) { for (var i = before.length - 1; i >= 0; i--) if (!blank(before[i][k])) return before[i][k]; return null; };
      /* Sleep, HR and weight start blank. The last value (or a typical one) is only a hint: it is never saved unless entered. */
      UI.check = ex ? JSON.parse(JSON.stringify(ex)) : { date: t, sleep: null, hr: null, bw: null, ready: null, sore: null, pain: null, pt: false, protein: 0, note: '' };
      ['sleep', 'hr', 'bw'].forEach(function (k) { if (UI.check[k] === '') UI.check[k] = null; });
      UI.check._hint = { sleep: lastV('sleep') != null ? lastV('sleep') : 7.5, hr: lastV('hr') || 60, bw: lastV('bw') || 172 };
      if (UI.check.protein == null) UI.check.protein = 0;
      UI.check.isEdit = isFullCheck(ex);
    }
    var c = UI.check, b = baseHR(), hn = c._hint || {};
    var past = c.date !== today();
    var h = '<div class="scroll" style="gap:18px"><div class="stack" style="gap:4px"><div class="kicker">' + fmtDay(c.date) + (c.isEdit ? ' · already saved, editing' : (past ? ' · adding a past day' : '')) + '</div><h1 class="h1">Daily check</h1>' +
      '<div class="small">Blank fields are saved as blank. Tap − or + once to start from the grey hint, or type a value.</div></div>' +
      datePick('cdate', 'c-date', c.date, past ? 'c-today' : null);
    h += stepper('Sleep (hours)', f1(c.sleep), 'c-sleep', 'c-step-sleep', true, null, fix1(hn.sleep));
    h += stepper('Resting heart rate (bpm)' + (b ? ' · baseline ' + b : ''), blank(c.hr) ? '' : String(c.hr), 'c-hr', 'c-step-hr', true, 'numeric', String(hn.hr));
    if (b && !blank(c.hr) && c.hr >= b + 5) h += '<div class="note warn">5 or more above baseline. If this lasts a week with low readiness, deload early.</div>';
    h += stepper('Body weight (lb) · after the bathroom, before eating', f1(c.bw), 'c-bw', 'c-step-bw', true, null, fix1(hn.bw));
    h += stepper('Protein ' + (past ? 'that day' : 'so far today') + ' (g) · target ' + N.protein[0] + '–' + N.protein[1], String(Math.round(c.protein || 0)), 'c-protein', 'c-step-protein', true, 'numeric');
    h += '<div class="stack"><label class="label" for="csteps">Steps ' + (past ? 'the day before' : 'yesterday') + ' (optional) · target ' + N.steps[0].toLocaleString('en-US') + '–' + N.steps[1].toLocaleString('en-US') + '</label><input id="csteps" class="field" type="text" inputmode="numeric" data-f="c-steps" value="' + (c.steps ? c.steps : '') + '" placeholder="From your phone\u2019s step count"></div>';
    h += '<div class="stack"><div class="label">Readiness · 1 = drained, 5 = ready to go</div>' + chipRow(nums(1, 5), 5, c.ready, 'c-ready') + '</div>';
    h += '<div class="stack"><div class="label">Soreness · 1 = none, 5 = very sore</div>' + chipRow(nums(1, 5), 5, c.sore, 'c-sore') + '</div>';
    h += '<div class="stack"><div class="label">Left shoulder on waking · 0–10</div>' + chipRow(nums(0, 10), 6, c.pain, 'c-pain', painTone, true) + '</div>';
    h += '<div class="stack"><div class="label">PT exercises done ' + (past ? 'that day' : 'today') + '</div><div class="grid2"><button class="chip' + (c.pt ? ' on' : '') + '" style="' + (c.pt ? 'background:#1D4ED8;border-color:#1D4ED8' : '') + '" data-a="c-pt" data-v="1">Yes</button><button class="chip' + (!c.pt ? ' on' : '') + '" style="' + (!c.pt ? 'background:#1D4ED8;border-color:#1D4ED8' : '') + '" data-a="c-pt" data-v="0">Not yet</button></div></div>';
    h += '<div class="stack"><label class="label" for="cnote">Notes (optional)</label><textarea id="cnote" data-f="c-note" placeholder="Slept badly, knee stiff, etc.">' + esc(c.note) + '</textarea></div>';
    h += '<button class="btn primary" data-a="c-save">' + (c.isEdit ? 'Update check-in' : 'Save check-in') + '</button>';
    var recent = DB.checks.slice(-7).reverse();
    if (recent.length) h += '<h2 class="h2">Recent</h2><div class="small">Tap a day to correct it. Clear a field to make it blank.</div><div class="card list">' + recent.map(function (x) { return '<button class="li small" style="display:block;width:100%;text-align:left;background:none;border-left:0;border-right:0;border-top:0;font:inherit;color:inherit" data-a="c-edit" data-v="' + x.date + '"><b>' + fmtShort(x.date) + '</b>' + (x.sleep != null ? ' · sleep ' + fix1(x.sleep) + ' h' : '') + (x.hr ? ' · HR ' + x.hr : '') + (x.bw ? ' · ' + fix1(x.bw) + ' lb' : '') + (x.protein ? ' · protein ' + Math.round(x.protein) + ' g' : '') + (x.steps ? ' · ' + Math.round(x.steps).toLocaleString('en-US') + ' steps' : '') + (x.ready ? ' · ready ' + x.ready : '') + (x.pain != null ? ' · shoulder ' + x.pain : '') + '</button>'; }).join('') + '</div>';
    return h + '</div>';
  }

  var BODY_SINGLE = [['waist', 'Waist (at navel)'], ['shoulders', 'Shoulders (widest point)'], ['hips', 'Hips / glutes (widest point)']];
  var BODY_PAIR = [['arm', 'Arm (flexed)'], ['thigh', 'Thigh (mid-thigh)'], ['calf', 'Calf (widest point)']];
  var BODY_KEYS = ['waist', 'shoulders', 'hips', 'armL', 'armR', 'thighL', 'thighR', 'calfL', 'calfR'];
  /* Left/right gap for body measurements (inches). Named apart from gapPct, which compares logged sets. */
  function sizeGap(L, R) { return L && R ? Math.abs(L - R) / Math.max(L, R) * 100 : null; }
  function avg2(L, R) { return L && R ? (L + R) / 2 : (L || R || null); }
  function bodyRatios(b) {
    var arm = avg2(b.armL, b.armR), calf = avg2(b.calfL, b.calfR);
    return { sw: b.shoulders && b.waist ? b.shoulders / b.waist : null, wh: b.waist && b.hips ? b.waist / b.hips : null, ca: arm && calf ? calf / arm : null,
      gaps: [['Arm', sizeGap(b.armL, b.armR)], ['Thigh', sizeGap(b.thighL, b.thighR)], ['Calf', sizeGap(b.calfL, b.calfR)]] };
  }
  /* v1.3.0: measurements can be added or corrected for any past date. A saved date opens with its values;
     hints come from the measurement before that date. */
  function bodyFor(d) {
    var ex = DB.body.filter(function (x) { return x.date === d; })[0], prev = null;
    DB.body.forEach(function (x) { if (x.date < d) prev = x; });
    if (!prev && !ex) prev = lastOf(DB.body);
    var o = { date: d, note: ex ? ex.note || '' : '', isEdit: !!ex, _hint: { waist: 32, shoulders: 48, hips: 39, armL: 14.5, armR: 14.75, thighL: 22, thighR: 22, calfL: 15, calfR: 15 } };
    BODY_KEYS.forEach(function (k) { o[k] = ex && !blank(ex[k]) ? ex[k] : null; if (prev && !blank(prev[k])) o._hint[k] = prev[k]; });
    return o;
  }
  function renderBody() {
    if (!UI.body) UI.body = bodyFor(UI.bodyDate || today());
    var b = UI.body, last = lastOf(DB.body), past = b.date !== today();
    var prev = null; DB.body.forEach(function (x) { if (x.date < b.date) prev = x; });
    var h = '<div class="scroll"><div class="stack" style="gap:4px"><div class="kicker">' + (b.isEdit ? fmtDay(b.date) + ' · already saved, editing' : (past ? fmtDay(b.date) + ' · adding a past day' : 'Once a month · inches · morning, before eating')) + '</div><h1 class="h1">Body measurements</h1>' +
      (last ? '<div class="small">Last measured ' + fmtDay(last.date) + (daysBetween(last.date, today()) < P.MEASURE_DAYS - 2 ? '. Next due around ' + fmtShort(addDays(last.date, P.MEASURE_DAYS)) + '.' : '. Due now.') + ' Grey hints are the previous measurement\u2019s values.</div>' : '') + '<div class="small">' + (b.isEdit ? 'Clear a field to make it blank.' : 'Fields start blank and only what you enter is saved. Tap − or + once to start from the hint.') + '</div>' + '<button class="btn link" style="align-self:flex-start;padding:0;min-height:36px" data-a="how-measure">How to measure</button></div>' +
      datePick('bdate', 'b-date', b.date, past ? 'b-today' : null);
    var rt = bodyRatios(b), r2 = function (v) { return v == null ? '–' : v.toFixed(2); };
    h += '<div class="grid2"><div class="stat dark"><span class="label">Shoulder : waist</span><span class="v">' + r2(rt.sw) + '</span><span class="small">Goal: up 0.03–0.06 by wk 12</span></div>' +
      '<div class="stat dark"><span class="label">Waist : hip</span><span class="v">' + r2(rt.wh) + '</span><span class="small">Goal: under 0.90, lower is better</span></div>' +
      '<div class="stat dark"><span class="label">Calf : arm</span><span class="v">' + r2(rt.ca) + '</span><span class="small">Classic ideal: about 1.00</span></div>' +
      '<div class="stat dark"><span class="label">Largest L/R gap</span><span class="v">' + (function () { var m = null, n = ''; rt.gaps.forEach(function (g) { if (g[1] != null && (m == null || g[1] > m)) { m = g[1]; n = g[0]; } }); return m == null ? '–' : m.toFixed(1) + '%</span><span class="small">' + n + ' · goal under 10%'; })() + '</span></div></div>' +
      (prev && prev.waist && !blank(b.waist) ? '<div class="small">Waist ' + (b.waist - prev.waist >= 0 ? '+' : '') + fix2(b.waist - prev.waist) + ' in vs last time.</div>' : '');
    BODY_SINGLE.forEach(function (f) { h += stepper(f[1], f2(b[f[0]]), 'b-' + f[0], 'b-step-' + f[0], true, null, fix2(b._hint[f[0]])); });
    BODY_PAIR.forEach(function (f) {
      var L = b[f[0] + 'L'], R = b[f[0] + 'R'], g = sizeGap(L, R);
      h += '<div class="stack"><div class="row" style="justify-content:space-between"><span class="label">' + f[1] + '</span><span class="gap">Gap ' + (g == null ? '–' : g.toFixed(1) + '%') + '</span></div><div class="grid2">' +
        ['L', 'R'].map(function (sd) {
          var k = f[0] + sd;
          return '<div class="pairbox"><button data-a="b-step-' + k + '" data-d="-1" aria-label="Decrease ' + f[1] + ' ' + (sd === 'L' ? 'left' : 'right') + '">−</button><span class="pv"><span>' + (sd === 'L' ? 'LEFT' : 'RIGHT') + '</span>' +
            '<input type="text" inputmode="decimal" data-f="b-' + k + '" value="' + f2(b[k]) + '" placeholder="' + fix2(b._hint[k]) + '" aria-label="' + f[1] + ' ' + (sd === 'L' ? 'left' : 'right') + '"></span><button data-a="b-step-' + k + '" data-d="1" aria-label="Increase ' + f[1] + ' ' + (sd === 'L' ? 'left' : 'right') + '">+</button></div>';
        }).join('') + '</div></div>';
    });
    h += '<div class="stack"><label class="label" for="bnote">Notes (optional)</label><textarea id="bnote" data-f="b-note">' + esc(b.note) + '</textarea></div>';
    h += '<button class="btn primary" data-a="b-save">' + (b.isEdit ? 'Update measurements' : 'Save measurements') + '</button>';
    var recentB = DB.body.slice(-6).reverse();
    if (recentB.length) h += '<h2 class="h2">Recent</h2><div class="small">Tap a date to correct it.</div><div class="card list">' + recentB.map(function (x) {
      var bits = []; if (x.waist) bits.push('waist ' + fix2(x.waist)); if (x.shoulders) bits.push('shoulders ' + fix2(x.shoulders)); if (x.hips) bits.push('hips ' + fix2(x.hips));
      var n = BODY_KEYS.filter(function (k) { return !blank(x[k]); }).length;
      return '<button class="li small" style="display:block;width:100%;text-align:left;background:none;border-left:0;border-right:0;border-top:0;font:inherit;color:inherit" data-a="b-edit" data-v="' + x.date + '"><b>' + fmtShort(x.date) + '</b> · ' + n + ' of ' + BODY_KEYS.length + ' measurements' + (bits.length ? ' · ' + bits.join(' · ') : '') + '</button>';
    }).join('') + '</div>';
    return h + '</div>';
  }

  var CARDIO_TYPES = ['Walk (zone 2)', 'Incline treadmill', 'Elliptical (zone 2)', 'Stair machine (zone 2)', 'Footwork + intervals', 'Footwork + walk', 'Intervals (bike)', 'Intervals (elliptical)', 'Intervals (rower)', 'Other'];
  function renderCardio() {
    if (!UI.cardio) UI.cardio = { date: UI.cardioDate || today(), type: planDow() === 5 ? (DB.pos.wk >= 3 && P.INTERVALS[DB.pos.wk] ? 'Footwork + intervals' : 'Footwork + walk') : 'Walk (zone 2)', min: null, dist: null, _hint: { min: planDow() === 2 ? 45 : 40, dist: 2.0 }, hr: '', intervals: '', rpe: null, note: '' };
    var c = UI.cardio, isInt = /Intervals|intervals/.test(c.type);
    if (isInt && !c.intervals) c.intervals = P.INTERVALS[DB.pos.wk] || '6 × 30 s';
    var h = '<div class="topbar"><button class="back" data-a="back">' + IC.back + 'Back</button></div><div class="scroll" style="gap:18px">' +
      '<div class="stack" style="gap:4px"><div class="kicker">' + fmtDay(c.date) + (c.date !== today() ? ' · adding a past day' : '') + '</div><h1 class="h1">Log cardio</h1></div>' + datePick('kdate', 'k-date', c.date, c.date !== today() ? 'k-today' : null) +
      '<div class="stack" style="gap:8px"><div class="label">Type</div>' + CARDIO_TYPES.map(function (t) { return '<button class="option' + (c.type === t ? ' on' : '') + '" data-a="k-type" data-v="' + esc(t) + '">' + esc(t) + '</button>'; }).join('') + '</div>';
    h += stepper('Minutes', blank(c.min) ? '' : String(c.min), 'k-min', 'k-step-min', true, 'numeric', String(c._hint.min));
    h += stepper('Distance (miles, optional)', f1(c.dist), 'k-dist', 'k-step-dist', true, null, fix1(c._hint.dist));
    h += '<div class="stack"><label class="label" for="khr">Average heart rate (optional)</label><input id="khr" class="field" type="text" inputmode="numeric" data-f="k-hr" value="' + esc(c.hr) + '"></div>';
    if (isInt) h += '<div class="stack"><label class="label" for="kint">Intervals</label><input id="kint" class="field" type="text" data-f="k-intervals" value="' + esc(c.intervals) + '"><div class="small">Hard 30 s, easy 90 s. Zone 2 is about 100–120 bpm, or a pace where you can still talk.</div></div>';
    h += '<div class="stack"><div class="label">Effort (optional) · 1–10</div>' + chipRow(nums(1, 10), 5, c.rpe, 'k-rpe', null, true) + '</div>';
    h += '<div class="stack"><label class="label" for="knote">Notes (optional)</label><textarea id="knote" data-f="k-note">' + esc(c.note) + '</textarea></div>';
    h += '<button class="btn primary" data-a="k-save">Save cardio</button>';
    var recent = DB.cardio.slice(-5).reverse();
    if (recent.length) h += '<h2 class="h2">Recent</h2><div class="card list">' + recent.map(function (x) { return '<div class="li small"><b>' + fmtShort(x.date) + '</b> · ' + esc(x.type) + ' · ' + x.min + ' min' + (x.dist ? ' · ' + fix1(x.dist) + ' mi' : '') + '</div>'; }).join('') + '</div>';
    return h + '</div>';
  }

  function renderProgress() {
    var h = '<div class="scroll"><div class="stack" style="gap:4px"><div class="kicker">Week ' + Math.min(12, DB.pos.wk) + ' of 12</div><h1 class="h1">Progress</h1></div>';
    h += '<div class="seg" role="tablist">' + [['trends', 'Trends'], ['cal', 'Calendar']].map(function (x) { var on = (UI.progView || 'trends') === x[0]; return '<button role="tab" aria-selected="' + on + '" class="' + (on ? 'on' : '') + '" data-a="prog-view" data-v="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>';
    if (UI.progView === 'cal') return h + renderCalendar() + '</div>';
    if (!DB.sets.length && !DB.checks.length && !DB.body.length && !DB.nutrition.length) return h + '<div class="sub">Nothing logged yet. Your trends show here after your first sessions and check-ins.</div></div>';
    var cks = DB.checks.filter(function (c) { return c.bw; }).slice().sort(function (x, y) { return x.date < y.date ? -1 : 1; });
    var bwPts = cks.map(function (c) {
      var from = addDays(c.date, -6), win = cks.filter(function (x) { return x.date >= from && x.date <= c.date; });
      return { x: parseD(c.date).getTime(), y: win.reduce(function (s, x) { return s + x.bw; }, 0) / win.length };
    });
    var wt = weightTrend(), pw = proteinWeek(today());
    h += '<h2 class="h2">Daily basics</h2><div class="grid2">' +
      '<div class="stat"><span class="label">Weight change, 7-day avg</span><span class="v">' + (wt.change == null ? '–' : (wt.change > 0 ? '+' : '') + fix1(wt.change)) + '<span style="font-size:16px"> lb/wk</span></span><span class="small">Target −' + N.lossPerWeek[0] + ' to −' + N.lossPerWeek[1].toFixed(1) + (wt.change != null ? ' · ' + trendStatus(wt.change) : ' · needs 3+ weigh-ins in each of 2 weeks') + '</span></div>' +
      '<div class="stat"><span class="label">Protein, last 7 days</span><span class="v">' + (pw.avg == null ? '–' : Math.round(pw.avg)) + '<span style="font-size:16px"> g/day</span></span><span class="small">Target hit ' + pw.hit + ' of ' + pw.n + ' logged days</span></div></div>';
    var stp = DB.checks.filter(function (c) { return c.steps > 0 && daysBetween(c.date, today()) < 7; });
    h += '<div class="card pad small">Steps, last 7 days: <b>' + (stp.length ? Math.round(stp.reduce(function (a, c) { return a + c.steps; }, 0) / stp.length).toLocaleString('en-US') + '</b> a day (' + stp.length + ' logged)' : '–</b>') + ' · target ' + N.steps[0].toLocaleString('en-US') + '–' + N.steps[1].toLocaleString('en-US') + '. Steps burn more than the ab work does; abs show when body fat comes down.</div>';
    h += '<div class="card pad stack chart"><div class="label">Body weight, 7-day average (lb)</div>' + lineChart(bwPts, { label: 'Body weight', fmt: fix1 }) + '</div>';
    var pDates = {}; DB.checks.forEach(function (c) { if (c.protein > 0) pDates[c.date] = 1; }); DB.nutrition.forEach(function (o) { if (fullDay(o)) pDates[o.date] = 1; });
    var pPts = Object.keys(pDates).sort().map(function (d) { return { x: parseD(d).getTime(), y: proteinOn(d) }; });
    h += '<div class="card pad stack chart"><div class="label">Protein per day (g) · target ' + N.protein[0] + '+</div>' + lineChart(pPts, { label: 'Protein', fmt: function (v) { return Math.round(v) + ' g'; } }) + '</div>';
    var waist = DB.body.filter(function (b) { return b.waist; }).map(function (b) { return { x: parseD(b.date).getTime(), y: b.waist }; });
    var sw = DB.body.filter(function (b) { return b.waist && b.shoulders; }).map(function (b) { return { x: parseD(b.date).getTime(), y: b.shoulders / b.waist }; });
    h += '<h2 class="h2">Shape (monthly)</h2>';
    h += '<div class="card pad stack chart"><div class="label">Waist (in)</div>' + lineChart(waist, { label: 'Waist', fmt: fix2 }) + '</div>';
    h += '<div class="card pad stack chart"><div class="label">Shoulder-to-waist ratio · goal up 0.03–0.06</div>' + lineChart(sw, { label: 'Shoulder to waist', fmt: fix2 }) + '</div>';
    var lbm = lastOf(DB.body);
    if (lbm) {
      var lr = bodyRatios(lbm), rows = [];
      [['arm', 'Arm'], ['thigh', 'Thigh'], ['calf', 'Calf']].forEach(function (f, i) { var g = lr.gaps[i][1]; if (g != null) rows.push(f[1] + ' L/R gap: <b>' + g.toFixed(1) + '%</b> (L ' + fix2(lbm[f[0] + 'L']) + ', R ' + fix2(lbm[f[0] + 'R']) + ' in)'); });
      if (lr.wh != null) rows.push('Waist : hip: <b>' + lr.wh.toFixed(2) + '</b> (goal under 0.90)');
      if (lr.ca != null) rows.push('Calf : arm: <b>' + lr.ca.toFixed(2) + '</b> (classic ideal about 1.00)');
      if (rows.length) h += '<div class="card pad small stack" style="gap:4px"><div class="label">Symmetry, ' + fmtShort(lbm.date) + '</div>' + rows.map(function (x) { return '<div>' + x + '</div>'; }).join('') + '<div>Gap goal under 10% on each.</div></div>';
    }
    if (DB.nutrition.length) {
      var wkN = nutritionWeek(lastOf(DB.nutrition).date), fullAll = DB.nutrition.filter(fullDay), stale = '';
      if (!wkN.logged && fullAll.length) { stale = 'No fully logged days in the latest week (' + fmtShort(wkN.from) + '\u2013' + fmtShort(wkN.to) + '). Showing the most recent week that has some. '; wkN = nutritionWeek(lastOf(fullAll).date); }
      var tile = function (label, v, unit, lo, hi) {
        var st = nutritionStatus(v, lo, hi);
        return '<div class="stat"><span class="label">' + label + '</span><span class="v">' + (v == null ? '–' : Math.round(v).toLocaleString('en-US')) + '<span style="font-size:16px"> ' + unit + '</span></span>' +
          '<span class="small">Target ' + lo.toLocaleString('en-US') + (hi ? '–' + hi.toLocaleString('en-US') : '+') + (st ? ' · ' + st : '') + '</span></div>';
      };
      h += '<h2 class="h2">Nutrition, ' + fmtShort(wkN.from) + '–' + fmtShort(wkN.to) + '</h2>';
      h += '<div class="small">' + stale + 'Averages of ' + wkN.logged + ' fully logged day' + (wkN.logged === 1 ? '' : 's') + ' out of 7. Days under ' + N.minKcal.toLocaleString('en-US') + ' kcal are left out.</div>';
      h += '<div class="grid2">' + tile('Calories', wkN.kcal, 'kcal', N.kcal[0], N.kcal[1]) + tile('Protein', wkN.protein, 'g', N.protein[0], N.protein[1]) +
        tile('Carbs', wkN.carbs, 'g', N.carbs[0], N.carbs[1]) + tile('Fat', wkN.fat, 'g', N.fat[0], N.fat[1]) + '</div>';
      h += '<div class="card pad small">Protein target hit on ' + wkN.proteinDays + ' of ' + wkN.logged + ' logged days · fiber ' + (wkN.fiber == null ? '–' : Math.round(wkN.fiber) + ' g') + ' (target ' + N.fiber + '+) · about ' + fix1(wkN.drinks) + ' drinks (limit ' + N.drinksWeek + ' a week)</div>';
      var fullDays = DB.nutrition.filter(fullDay);
      var roll = function (m) {
        return fullDays.map(function (o) {
          var from = addDays(o.date, -6), win = fullDays.filter(function (x) { return x.date >= from && x.date <= o.date; });
          return { x: parseD(o.date).getTime(), y: win.reduce(function (s, x) { return s + x[m]; }, 0) / win.length };
        });
      };
      h += '<div class="card pad stack chart"><div class="label">Calories, 7-day average of logged days</div>' + lineChart(roll('kcal'), { label: 'Calories', fmt: function (v) { return Math.round(v).toLocaleString('en-US') + ' kcal'; } }) + '</div>';
      h += '<div class="card pad stack chart"><div class="label">Protein, 7-day average of logged days</div>' + lineChart(roll('protein'), { label: 'Protein', fmt: function (v) { return Math.round(v) + ' g'; } }) + '</div>';
    }
    var lifts = ['Hack squat', 'Neutral-grip DB bench press', 'Barbell deadlift', 'Chest-supported row'];
    lifts.forEach(function (nm) {
      var bySid = {}, order = [];
      DB.sets.forEach(function (s) { if (s.ex !== nm || s.bw || s.r > 12 || !s.r) return; var v = e1rm(s.w, s.r); if (!(s.sid in bySid)) { bySid[s.sid] = { x: parseD(s.date).getTime(), y: v }; order.push(s.sid); } else bySid[s.sid].y = Math.max(bySid[s.sid].y, v); });
      if (!order.length) return;
      h += '<div class="card pad stack chart"><div class="label">' + esc(nm) + ' · estimated 1-rep max (lb)</div>' + lineChart(order.map(function (k) { return bySid[k]; }), { label: nm, fmt: function (v) { return String(Math.round(v)); } }) + '</div>';
    });
    var uniNames = {};
    P.SESSIONS.forEach(function (s) { s.ex.forEach(function (e) { if (e.uni) uniNames[exName(e, s.key)] = 1; }); });
    var gapRows = Object.keys(uniNames).map(function (nm) {
      var last = lastSetsFor(nm, DB.active ? DB.active.sid : null); if (!last) return '';
      var Ls = last.filter(function (s) { return s.side === 'L'; }), Rs = last.filter(function (s) { return s.side === 'R'; }), worst = 0;
      if (!Rs.length) return '';
      for (var k = 0; k < Math.min(Ls.length, Rs.length); k++) worst = Math.max(worst, gapPct(Ls[k], Rs[k]));
      return '<div class="li row"><span class="grow">' + esc(nm) + '<div class="small">' + fmtShort(last[0].date) + '</div></span><span class="gap' + (worst > 10 ? ' flag' : '') + '">' + worst + '%</span></div>';
    }).join('');
    if (gapRows) h += '<h2 class="h2">Left/right gaps, last session</h2><div class="card list">' + gapRows + '</div>';
    var exSeen = {};
    DB.sets.forEach(function (x) { var e = exSeen[x.ex] = exSeen[x.ex] || { n: 0, sids: {}, last: '' }; e.n++; e.sids[x.sid] = 1; if (x.date > e.last) e.last = x.date; });
    var exNames = Object.keys(exSeen).sort(function (p, q) { return p.toLowerCase() < q.toLowerCase() ? -1 : 1; });
    if (exNames.length) h += '<h2 class="h2">Exercise history</h2><div class="card list">' + exNames.map(function (nm) {
      var e = exSeen[nm], ns = Object.keys(e.sids).length;
      return '<button class="li row" style="width:100%;border:none;border-bottom:1px solid #ECE9E2;background:transparent;text-align:left;color:inherit" data-a="hist" data-v="' + esc(nm) + '"><span class="grow"><span style="font-weight:700">' + esc(nm) + '</span><div class="small">' + ns + ' session' + (ns === 1 ? '' : 's') + ' · last ' + fmtShort(e.last) + '</div></span>' + IC.chev + '</button>';
    }).join('') + '</div>';
    if (DB.sessions.length) {
      h += '<h2 class="h2">Sessions</h2><div class="card list">' + DB.sessions.slice().reverse().map(function (s) {
        var n = DB.sets.filter(function (x) { return x.sid === s.id; }).length;
        return '<button class="li row" style="width:100%;border:none;border-bottom:1px solid #ECE9E2;background:transparent;text-align:left;color:inherit" data-a="detail" data-v="' + s.id + '"><span class="grow"><span style="font-weight:700">' + esc(getSession(s.key).name) + '</span> · week ' + s.wk + '<div class="small">' + fmtDay(s.date) + ' · ' + n + ' sets' + (s.light ? ' · lighter week' : '') + '</div></span>' + IC.chev + '</button>';
      }).join('') + '</div>';
    }
    return h + '</div>';
  }

  /* ---------- v1.3.0: calendar view (Progress > Calendar) ---------- */
  function plannedKeyOn(d) {
    var st = DB.settings.start; if (!st || d < st || calWeek(d) > 12) return null;
    return keyForDow(parseD(d).getDay());
  }
  function dayInfo(d) {
    var ss = DB.sessions.filter(function (x) { return x.date === d; });
    var live = DB.active && DB.active.date === d && DB.sets.some(function (x) { return x.sid === DB.active.sid; }) ? DB.active : null;
    var cd = []; DB.cardio.forEach(function (x, i) { if (x.date === d) cd.push({ x: x, i: i }); });
    return { ss: ss, live: live, cd: cd, ck: checkOn(d), bd: DB.body.filter(function (x) { return x.date === d; })[0] || null, plan: plannedKeyOn(d) };
  }
  function renderCalendar() {
    var t = today(), sel = UI.calDay || t, mo = UI.calMonth || sel.slice(0, 7);
    var y = +mo.slice(0, 4), m = +mo.slice(5, 7) - 1, first = new Date(y, m, 1), nDays = new Date(y, m + 1, 0).getDate();
    var MONL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    var h = '<div class="card pad stack cal"><div class="row calhead"><button class="calnav" data-a="cal-mo" data-v="-1" aria-label="Previous month">\u2039</button>' +
      '<span class="grow calmo">' + MONL[m] + ' ' + y + '</span><button class="calnav" data-a="cal-mo" data-v="1" aria-label="Next month">\u203A</button></div>';
    h += '<div class="calgrid">' + ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(function (x) { return '<span class="caldow">' + x + '</span>'; }).join('');
    for (var i = 0; i < first.getDay(); i++) h += '<span></span>';
    var nStr = 0, nCar = 0, nChk = 0;
    for (var dn = 1; dn <= nDays; dn++) {
      var d = y + '-' + pad(m + 1) + '-' + pad(dn), inf = dayInfo(d), str = inf.ss.length || inf.live, car = inf.cd.length;
      if (str) nStr++; if (car) nCar++; if (inf.ck) nChk++;
      var cls = 'cday' + (str ? ' str' : (car ? ' car' : '')) + (!str && inf.plan && d >= t ? ' plan' : '') + (d === t ? ' today' : '') + (d === sel ? ' sel' : '');
      var code = str ? (inf.ss.length ? inf.ss[0].key : inf.live.key) : (inf.plan || '');
      var lbl = fmtDay(d) + (str ? ', strength workout' : '') + (car ? ', cardio' : '') + (!str && !car ? ', no workout logged' : '') + (!str && inf.plan ? ', planned ' + getSession(inf.plan).name : '');
      h += '<button class="' + cls + '" data-a="cal-day" data-v="' + d + '" aria-label="' + esc(lbl) + '"' + (d === sel ? ' aria-current="date"' : '') + '><span class="dn">' + dn + '</span><span class="dc">' + esc(code) + '</span>' + (str && car ? '<span class="cdot" aria-hidden="true"></span>' : '') + '</button>';
    }
    h += '</div><div class="legend small"><span><i class="lg str"></i>Strength</span><span><i class="lg car"></i>Cardio only</span><span><i class="lg str"><b class="cdot"></b></i>Both</span><span><i class="lg none"></i>No workout</span><span><i class="lg plan"></i>Planned</span></div>' +
      '<div class="small">Letters are the session: LA Lower A, UA Upper A, LB Lower B, UB Upper B.</div>';
    h += '<div class="row" style="gap:10px"><label class="label" for="calgo" style="flex:0 0 auto">Go to date</label><input id="calgo" class="field grow" type="date" data-f="cal-go" value="' + esc(sel) + '"></div>';
    h += '<div class="small">' + MONL[m] + ': <b>' + nStr + '</b> strength day' + (nStr === 1 ? '' : 's') + ' · <b>' + nCar + '</b> cardio day' + (nCar === 1 ? '' : 's') + ' · <b>' + nChk + '</b> check-in' + (nChk === 1 ? '' : 's') + '</div></div>';
    return h + dayPanel(sel);
  }
  function dayPanel(d) {
    var inf = dayInfo(d), t = today(), fut = d > t, wk = DB.settings.start && d >= DB.settings.start ? calWeek(d) : null;
    var rowBtn = 'class="li row" style="width:100%;border:none;border-bottom:1px solid #ECE9E2;background:transparent;text-align:left;color:inherit"';
    var h = '<div class="stack" style="gap:4px"><h2 class="h2" style="margin:0">' + fmtDay(d) + (d === t ? ' · today' : '') + '</h2>' + (wk && wk <= 12 ? '<div class="small">Program week ' + wk + '</div>' : '') + '</div>';
    var rows = '';
    inf.ss.forEach(function (s) {
      var n = DB.sets.filter(function (x) { return x.sid === s.id; }).length, mn = sessMin(s);
      rows += '<button ' + rowBtn + ' data-a="detail" data-v="' + s.id + '"><span class="grow"><span style="font-weight:700">' + esc(getSession(s.key).name) + '</span> · week ' + s.wk + '<div class="small">' + n + ' sets' + (mn ? ' · ' + fmtMin(mn) : '') + (s.light ? ' · lighter week' : '') + ' · tap for the full workout</div></span>' + IC.chev + '</button>';
    });
    if (inf.live) rows += '<div class="li"><b>' + esc(getSession(inf.live.key).name) + '</b> · in progress</div>';
    inf.cd.forEach(function (o) {
      var x = o.x;
      rows += '<div class="li row"><span class="grow"><b>' + esc(x.type) + '</b><div class="small">' + x.min + ' min' + (x.dist ? ' · ' + fix1(x.dist) + ' mi' : '') + (x.hr ? ' · HR ' + x.hr : '') + (x.intervals ? ' · ' + esc(x.intervals) : '') + (x.rpe ? ' · effort ' + x.rpe : '') + (x.note ? ' · ' + esc(x.note) : '') + '</div></span><button class="btn link" data-a="cal-del-cardio" data-v="' + o.i + '" aria-label="Delete this cardio entry">Delete</button></div>';
    });
    if (!inf.ss.length && !inf.live && inf.plan) {
      var pdone = !fut && !inf.cd.length;
      rows += '<div class="li"><span class="small">' + (fut || d === t ? 'Planned: ' : 'Plan was ') + '<b>' + esc(getSession(inf.plan).name) + '</b> · ' + esc(getSession(inf.plan).focus) + (pdone && d !== t ? ' · not logged' : '') + '</span></div>';
    }
    if (!rows) rows = '<div class="li small">' + (fut ? 'Nothing planned. Walk, recovery or rest day.' : 'No workout logged.') + '</div>';
    h += '<div class="card list">' + rows + '</div>';
    if (fut) return h;
    var c = inf.ck, bits = [];
    if (c) { if (c.bw) bits.push(fix1(c.bw) + ' lb'); if (c.protein) bits.push('protein ' + Math.round(c.protein) + ' g'); if (c.steps) bits.push(Math.round(c.steps).toLocaleString('en-US') + ' steps'); if (c.sleep != null) bits.push('sleep ' + fix1(c.sleep) + ' h'); if (c.hr) bits.push('HR ' + c.hr); if (c.pain != null) bits.push('shoulder ' + c.pain); }
    h += '<div class="card list"><div class="li"><b>Check-in</b><div class="small">' + (bits.length ? bits.join(' · ') : 'Nothing logged for this day.') + '</div></div>';
    if (inf.bd) { var n2 = BODY_KEYS.filter(function (k) { return !blank(inf.bd[k]); }).length; h += '<div class="li"><b>Measurements</b><div class="small">' + n2 + ' of ' + BODY_KEYS.length + ' taken' + (inf.bd.waist ? ' · waist ' + fix2(inf.bd.waist) + ' in' : '') + '</div></div>'; }
    h += '</div><div class="grid2"><button class="btn ghost" data-a="cal-check" data-v="' + d + '">' + (c ? 'Edit check-in' : 'Add check-in') + '</button>' +
      '<button class="btn ghost" data-a="cal-cardio" data-v="' + d + '">Add cardio</button></div>' +
      '<button class="btn ghost" data-a="cal-body" data-v="' + d + '">' + (inf.bd ? 'Edit measurements for this day' : 'Add measurements for this day') + '</button>';
    return h;
  }

  /* v1.2.13: every logged set of one exercise, newest session first. Swapped-in lifts are listed under their own names. */
  function renderExHist() {
    var nm = UI.exHist, sets = DB.sets.filter(function (x) { return x.ex === nm; });
    var h = '<div class="topbar"><button class="back" data-a="hist-back">' + IC.back + (UI.exHistFrom === 'ex' ? 'Exercise' : 'Progress') + '</button></div><div class="scroll">' +
      '<div class="stack" style="gap:4px"><div class="kicker">Exercise history</div><h1 class="h1 sm">' + esc(nm) + '</h1></div>';
    if (!sets.length) return h + '<div class="sub">No sets logged for this exercise yet.</div></div>';
    var groups = {}, order = [];
    sets.forEach(function (x) { if (!groups[x.sid]) { groups[x.sid] = []; order.push(x.sid); } groups[x.sid].push(x); });
    order.sort(function (p, q) { var a1 = groups[p][0], b1 = groups[q][0]; return a1.date === b1.date ? (setTime(b1) || 0) - (setTime(a1) || 0) : (a1.date < b1.date ? 1 : -1); });
    var inv = /Assisted/.test(sets[0].orig) && sets[0].ex === sets[0].orig, best = null;
    sets.forEach(function (x) { if (x.bw || x.dist || !x.r || x.r > 12 || inv) return; var v = e1rm(x.w, x.r); if (!best || v > best.v) best = { v: v, s: x }; });
    h += '<div class="small">' + order.length + ' session' + (order.length === 1 ? '' : 's') + ' · ' + sets.length + ' sets' + (best ? ' · best ' + best.s.r + ' × ' + num(best.s.w) + ' (est. 1-rep max ' + Math.round(best.v) + ')' : '') + '</div>';
    order.forEach(function (sid) {
      var g = groups[sid], f = g[0], live = DB.active && DB.active.sid === sid;
      h += '<div class="card list"><div class="li" style="font-weight:700">' + fmtDay(f.date) + ' · week ' + f.wk + ' · ' + esc(getSession(f.key).name) + (live ? ' · in progress' : '') + (f.ex !== f.orig ? '<div class="small">Swapped in for ' + esc(f.orig) + '</div>' : '') + '</div>' + g.map(function (x) {
        var m = []; if (x.rir != null) m.push('RIR ' + (x.rir >= 5 ? '5+' : x.rir)); else if (x.rpe) m.push('RPE ' + x.rpe); if (x.pain != null) m.push('shoulder ' + x.pain); if (x.extra) m.push('extra');
        return '<div class="li row"><span class="setn">' + x.setNo + '</span><span class="grow stack" style="gap:2px"><span class="setd" style="font-size:17px">' + (x.side !== 'Both' ? x.side + ' ' : '') + setTxt({ invert: inv }, x, true) + (m.length ? ' · ' + m.join(' · ') : '') + '</span>' + noteTxt(x) + '</span>' +
          '<button class="btn link" data-a="set-note" data-v="' + x.id + '" aria-label="Note on this set">' + (x.note ? 'Edit note' : 'Note') + '</button></div>';
      }).join('') + '</div>';
    });
    return h + '</div>';
  }

  function renderDetail() {
    var s = DB.sessions.filter(function (x) { return x.id === UI.detail; })[0];
    if (!s) { UI.screen = null; return renderMain(); }
    var sess = getSession(s.key), sets = DB.sets.filter(function (x) { return x.sid === s.id; });
    var h = '<div class="topbar"><button class="back" data-a="back">' + IC.back + 'Progress</button></div><div class="scroll">' +
      '<div class="stack" style="gap:4px"><div class="kicker">' + fmtDay(s.date) + ' · week ' + s.wk + '</div><h1 class="h1">' + esc(sess.name) + '</h1></div>';
    var dm = sessMin(s);
    if (dm != null) h += '<div class="stack"><label class="label" for="dsmin">Workout time (minutes)' + (s.minAdjusted ? ' · corrected' : '') + '</label><input id="dsmin" class="field" type="text" inputmode="numeric" data-f="ds-min" value="' + dm + '">' +
      (dm > longMin(s) && !s.minAdjusted ? '<div class="note warn">Over ' + longMin(s) + ' minutes, well past the ' + P.estTxt(s.key, s.wk) + ' estimate. If Finish was tapped late, type the actual time.</div>' : '') + '</div>';
    var groups = {};
    sets.forEach(function (x) { (groups[x.exi] = groups[x.exi] || []).push(x); });
    Object.keys(groups).forEach(function (k) {
      var g = groups[k], ex = sess.ex[k];
      h += '<div class="card list"><div class="li" style="font-weight:700">' + esc(g[0].ex) + '</div>' + g.map(function (x) {
        return '<div class="li row"><span class="grow setd" style="font-size:17px">' + (x.side !== 'Both' ? x.side + ' ' : '') + setTxt(ex, x, true) + (x.rir != null ? ' · RIR ' + (x.rir >= 5 ? '5+' : x.rir) : (x.rpe ? ' · RPE ' + x.rpe : '')) + (x.pain != null ? ' · shoulder ' + x.pain : '') + (x.extra ? ' · extra' : '') + noteTxt(x) + '</span>' +
          '<button class="btn link" data-a="set-note" data-v="' + x.id + '" aria-label="Note on this set">' + (x.note ? 'Edit note' : 'Note') + '</button>' +
          '<button class="btn link" data-a="del-set" data-v="' + x.id + '" aria-label="Delete this set">Delete</button></div>';
      }).join('') + '</div>';
    });
    if (!sets.length) h += '<div class="sub">No sets in this session.</div>';
    h += '<button class="btn danger" data-a="del-session" data-v="' + s.id + '">Delete this session</button>';
    return h + '</div>';
  }

  function renderGuide() {
    var h = '<div class="scroll" style="gap:12px"><div class="stack" style="gap:4px"><div class="kicker">Week ' + Math.min(12, DB.pos.wk) + ' of 12 · ' + esc(P.PHASE_LONG[Math.min(12, DB.pos.wk)]) + '</div><h1 class="h1">Guide</h1><div class="sub">Quick reference. Tap a topic below, or a contents link to jump to it.</div></div>';
    h += '<nav class="card pad stack" id="g-toc" style="gap:2px;scroll-margin-top:12px" aria-label="Guide contents"><div class="label">Contents</div><ol class="toc">' + P.GUIDE.map(function (g) {
      return '<li><button class="btn link" style="padding:0;min-height:40px;text-align:left" data-a="guide-go" data-v="' + g.id + '">' + esc(g.title) + '</button></li>';
    }).join('') + '</ol></nav>';
    h += P.GUIDE.map(function (g) {
      var open = UI.guideOpen === g.id;
      return '<div class="card" id="g-' + g.id + '" style="overflow:hidden;scroll-margin-top:12px"><button class="acc' + (open ? ' open' : '') + '" data-a="guide" data-v="' + g.id + '" aria-expanded="' + open + '"><span class="t">' + esc(g.title) + '</span>' + IC.down + '</button>' +
        (open ? '<ul class="accbody">' + g.lines.map(function (l) { return '<li>' + esc(l) + (g.id === 'moves' && /^[^:(]+ \([^)]*\):/.test(l) ? ' ' + demoLink(l.split(' (')[0], true) : '') + '</li>'; }).join('') + '</ul><button class="btn link" style="padding:0 16px 12px;min-height:40px" data-a="guide-top">Back to contents</button>' : '') + '</div>';
    }).join('');
    h += '<a class="btn" style="display:flex;align-items:center;justify-content:center;text-decoration:none" href="' + P.GUIDE_URL + '" target="_blank" rel="noopener">Open the full program guide</a>';
    return h + '</div>';
  }

  function renderSettings() {
    var s = DB.settings;
    var h = '<div class="topbar"><button class="back" data-a="back">' + IC.back + 'Today</button></div><div class="scroll" style="gap:18px"><h1 class="h1">Settings</h1>';
    h += '<div class="card pad stack" style="gap:10px"><div style="font-size:19px;font-weight:700">Backup and export</div>' +
      '<div class="small">Last export: ' + (s.lastExport ? fmtDay(s.lastExport.slice(0, 10)) : 'never') + '. Export every Saturday and save the files to OneDrive.</div>' +
      '<button class="btn primary" data-a="export">Export my data</button>' +
      '<div class="small">You get a backup file (for restoring this app), four CSV files laid out like the workbook’s Log, Daily Check, Body and Cardio sheets, and a Nutrition file once you import Cronometer data.</div>' +
      '<label class="btn" style="display:flex;align-items:center;justify-content:center">Restore from a backup file<input type="file" accept=".json,application/json" data-f="restore" style="display:none"></label></div>';
    var lastN = lastOf(DB.nutrition);
    h += '<div class="card pad stack" style="gap:10px"><div style="font-size:19px;font-weight:700">Nutrition (Cronometer)</div>' +
      '<div class="small">Each Saturday, export Daily Nutrition from Cronometer, then import the file here. Re-importing the same days replaces them.</div>' +
      '<label class="btn" style="display:flex;align-items:center;justify-content:center">Import Cronometer file<input type="file" accept=".csv,text/csv,text/comma-separated-values,text/plain" data-f="nutri" style="display:none"></label>' +
      (UI.nutriMsg ? '<div class="note info">' + esc(UI.nutriMsg) + '</div>' : '') +
      '<div class="small">' + (lastN ? DB.nutrition.length + ' days stored, latest ' + fmtDay(lastN.date) + '.' : 'No nutrition data yet.') + '</div></div>';
    h += '<div class="card pad stack" style="gap:10px"><div style="font-size:19px;font-weight:700">Program</div>' +
      '<div class="small">Plan: ' + esc(P.META.name || 'Custom plan') + '</div>' +
      '<label class="label" for="sstart">Start date (a Sunday)</label><input id="sstart" class="field" type="date" data-f="s-start" value="' + esc(s.start) + '">' +
      '<div class="small">Now on week ' + Math.min(12, DB.pos.wk) + '. Sessions done this week: ' + (DB.pos.done.map(function (k) { return getSession(k).name; }).join(', ') || 'none') + '.</div>' +
      '<label class="label" for="shr">Baseline resting heart rate (blank = week-1 average)</label><input id="shr" class="field" type="text" inputmode="numeric" data-f="s-hr" value="' + esc(s.baseHR || '') + '"></div>';
    if (DB.profile) {
      var pf = DB.profile;
      h += '<div class="card pad stack" style="gap:10px"><div style="font-size:19px;font-weight:700">Your setup answers</div>' +
        '<div class="small">' + esc(obLabel(OB_OPT.goal, pf.goal)) + ' · ' + esc(obLabel(OB_OPT.equip, pf.equip)) + ' · ' + pf.days + ' days a week · about ' + pf.len + ' min. Answered ' + fmtDay(pf.at.slice(0, 10)) + '.</div>' +
        '<button class="btn" data-a="ob-retake">Change my answers</button>' +
        '<div class="small">Answer again if your health, equipment or schedule changes.</div></div>';
    }
    h += '<div class="card pad stack" style="gap:10px"><div style="font-size:19px;font-weight:700">During workouts</div>' +
      toggle('Keep the screen on while logging', s.keepAwake, 'keepAwake') + toggle('Beep when rest ends (the phone also vibrates)', s.sound, 'sound') + '</div>';
    h += '<div class="card pad stack" style="gap:10px"><div style="font-size:19px;font-weight:700">App</div>' +
      (UI.installEvt ? '<button class="btn" data-a="install">Install on home screen</button>' : '<div class="small">To install: Chrome menu (⋮), then Add to Home screen or Install app.</div>') +
      '<div class="small">Storage: ' + (UI.persisted ? 'protected from automatic clearing' : 'standard browser storage, so keep exporting') + '. ' + DB.sets.length + ' sets, ' + DB.sessions.length + ' sessions saved on this phone.</div>' +
      '<div class="small">Version ' + VERSION + (DB.agree ? ' · Terms ' + DB.agree.ver + ' agreed ' + fmtDay(DB.agree.at.slice(0, 10)) : '') + '</div>' +
      '<button class="btn danger" data-a="reset">Erase all data on this phone</button></div>';
    return h + '</div>';
  }
  function toggle(label, on, key) {
    return '<button class="option' + (on ? ' on' : '') + '" data-a="toggle" data-v="' + key + '" aria-pressed="' + !!on + '">' + (on ? '✓ ' : '') + esc(label) + '</button>';
  }

  function renderSheet() {
    if (UI.sheet !== 'choose') return '';
    var cur = currentKey();
    var h = '<div class="sheet" data-a="sheet-close"><div data-stop="1"><div style="font-size:20px;font-weight:700">Week ' + DB.pos.wk + ' sessions</div>' +
      '<div class="small">Pick any session for today. Do all four before the week moves on.</div>';
    if (DB.active) h += '<div class="note warn">' + esc(getSession(DB.active.key).name) + ' is in progress. Finish it first, or discard it below.</div>';
    h += P.ORDER.map(function (k) {
      var done = DB.pos.done.indexOf(k) >= 0, s = getSession(k);
      return '<button class="option' + (k === cur ? ' on' : '') + '" data-a="choose-pick" data-v="' + k + '"' + (DB.active && DB.active.key !== k ? ' disabled' : '') + '>' + esc(s.name) + ' · ' + esc(s.focus) + (done ? ' · done' : '') + '</button>';
    }).join('');
    if (DB.active) h += '<button class="btn danger" data-a="discard">Discard the session in progress</button>';
    if (shiftOn()) h += '<div class="small" style="margin-top:6px">This week is running one day late, back to normal ' + fmtDay(addDays(DB.shift.until, 1)) + '.</div><button class="btn" data-a="shift-undo">Undo the shift</button>';
    else if (new Date().getDay() !== 0) h += '<div class="small" style="margin-top:6px">Missed a day? Do yesterday\u2019s session today and run the rest of this week one day late. You give up Saturday\u2019s rest day; next Sunday is back to normal.</div><button class="btn" data-a="shift-start">Shift this week by a day</button>';
    return h + '<button class="btn" data-a="sheet-close">Close</button></div></div>';
  }


  /* ---------- first-launch welcome (shown once, before the agreement; existing users who already agreed skip it) ---------- */
  function renderWelcome() {
    var pt = function (t, d) { return '<div class="stack" style="gap:2px"><div style="font-size:18px;font-weight:700">' + t + '</div><div class="read">' + d + '</div></div>'; };
    return '<div class="scroll" style="gap:16px"><div class="stack" style="gap:6px"><div class="kicker">Pilot version</div><h1 class="h1">CoreFit</h1>' +
      '<div style="font-size:19px;font-weight:600;line-height:1.35">Strength training for lifters over 40 who are coming back and working around old injuries.</div></div>' +
      '<div class="card pad stack" style="gap:14px">' +
      pt('Symmetry', 'Track left and right strength and body measurements, so you see and close the gaps.') +
      pt('Built around your joints', 'Tell it about a sore shoulder, knee or lower back. Your plan avoids exercises that load them heavily, offers easier swaps, and a pain rule tells you when to stop or swap.') +
      pt('No account. Your data stays on your phone.', 'Nothing is sent anywhere unless you choose to export it.') + '</div>' +
      '<div class="card pad stack" style="gap:8px"><div style="font-size:18px;font-weight:700">You’re a pilot tester</div>' +
      '<div class="read">Thank you for helping. For the next 4 to 6 weeks, please:</div>' +
      '<div class="read">• Train with the app and log each session.<br>• Fill in a short weekly feedback form (about 2 minutes).<br>• Tell us about anything confusing, and any pain or discomfort.</div></div>' +
      '<button class="btn primary" data-a="welcome-ok">Get started</button>' +
      '<div class="read" style="text-align:center">Next: a short agreement, then about 3 minutes of setup questions.</div></div>';
  }

  /* ---------- first-launch agreement (clickwrap): stored with date and terms version, included in the backup ---------- */
  function renderAgree() {
    var ok = !!UI.agreeTick;
    var h = '<div class="scroll" style="gap:16px"><div class="stack" style="gap:4px"><div class="kicker">Workout Log Beta</div><h1 class="h1">Before you start</h1></div>';
    h += '<div class="card pad stack" style="gap:10px">' +
      '<div class="read"><b>This is a test version.</b> It is shared with a small group of testers to find problems before a wider release. Features may change, and you should export your data regularly.</div>' +
      '<div class="read"><b>Not medical advice.</b> This app gives general fitness guidance only. It does not diagnose, treat or replace advice from a doctor, physical therapist or other qualified professional.</div>' +
      '<div class="read"><b>Check with a doctor first.</b> Talk to your doctor before starting any exercise program, especially if you have a heart condition, high blood pressure, chest pain, dizziness, a bone or joint problem, are pregnant, or take medication. Stop exercising and get medical help if you feel chest pain, faintness or severe pain.</div>' +
      '<div class="read"><b>Your risk.</b> Exercise carries a risk of injury. You choose the weights and effort you use and take part at your own risk.</div>' +
      '<div class="read"><b>Your data.</b> Everything you enter stays on this phone. Nothing is sent anywhere unless you choose to export or share it.</div>' +
      '<div class="read">You must be 18 or older to use this app.</div></div>';
    h += '<button class="btn" style="text-align:left;justify-content:flex-start;gap:12px;display:flex;align-items:center" data-a="agree-tick" aria-pressed="' + ok + '">' +
      '<span aria-hidden="true" style="flex:none;width:26px;height:26px;border-radius:6px;border:2px solid var(--blue);display:inline-flex;align-items:center;justify-content:center;background:' + (ok ? 'var(--blue)' : 'transparent') + ';color:#fff;font-weight:700">' + (ok ? '✓' : '') + '</span>' +
      '<span>I am 18 or older, I have read the above, and I agree to use this app at my own risk and to check with my doctor before starting.</span></button>';
    h += '<button class="btn primary" data-a="agree-ok"' + (ok ? '' : ' disabled') + '>Continue</button>';
    h += '<div class="small" style="text-align:center">Terms version ' + TERMS_VER + '</div>';
    return h + '</div>';
  }

  /* ---------- onboarding Q&A (Phase 3): health screen and plan questions, saved on the phone as DB.profile ----------
     Health answers (PAR-Q+, pregnancy) stay on this phone and must never go into the tester summary export.
     DB.ob holds the answers in progress, so closing the app mid-way resumes where the user left off. */
  var OB_VER = 1;
  var PARQ = [
    { q: 'Has your doctor ever said that you have a heart condition OR high blood pressure?' },
    { q: 'Do you feel pain in your chest at rest, during your daily activities of living, OR when you do physical activity?' },
    { q: 'Do you lose balance because of dizziness OR have you lost consciousness in the last 12 months?', n: 'Please answer NO if your dizziness was associated with over-breathing (including during vigorous exercise).' },
    { q: 'Have you ever been diagnosed with another chronic medical condition (other than heart disease or high blood pressure)?' },
    { q: 'Are you currently taking prescribed medications for a chronic medical condition?' },
    { q: 'Do you currently have (or have had within the past 12 months) a bone, joint, or soft tissue (muscle, ligament, or tendon) problem that could be made worse by becoming more physically active?', n: 'Please answer NO if you had a problem in the past, but it does not limit your current ability to be physically active.' },
    { q: 'Has your doctor ever said that you should only do medically supervised physical activity?' }
  ];
  var OB_OPT = {
    age: [['u18', 'Under 18'], ['18-29', '18 to 29'], ['30-39', '30 to 39'], ['40-49', '40 to 49'], ['50-59', '50 to 59'], ['60+', '60 or older']],
    goal: [['strength', 'Get stronger', 'Heavier lifts, fewer reps, longer rests.'], ['muscle', 'Build muscle', 'Moderate weights, more sets and reps.'], ['fatloss', 'Lose fat and keep muscle', 'Strength work plus more cardio.'], ['health', 'Stay fit and healthy', 'A balanced mix of strength and cardio.']],
    exp: [['new', 'New to lifting', 'Little or no regular weight training.'], ['returning', 'Coming back after a break', 'Lifted before, but not for 6 months or more.'], ['current', 'Training now', 'Lifting regularly for the last 6 months or more.']],
    equip: [['gym', 'Full gym', 'Machines, cables, barbells and dumbbells.'], ['db', 'Dumbbells at home', 'Dumbbells, a bench and a resistance band.'], ['bw', 'Bodyweight at home', 'A resistance band, a sturdy chair or step, and a towel.']],
    days: [[3, '3 days'], [4, '4 days']],
    len: [[45, 'About 45 minutes'], [60, 'About 60 minutes'], [75, 'About 75 minutes']],
    inj: [['shoulder', 'Shoulder'], ['knee', 'Knee'], ['back', 'Lower back'], ['other', 'Other area (for example hip, elbow or neck)']]
  };
  var OB_STEPS = ['intro', 'age', 'preg', 'parq', 'clear', 'goal', 'exp', 'recent', 'equip', 'days', 'len', 'inj', 'injclear', 'bw', 'start', 'review'];
  var OB_SEV = [['mild', 'Mild', 'Bothers me sometimes; I train around it.'], ['moderate', 'Moderate', 'Limits some exercises most weeks.'], ['recent', 'Recent injury', 'Injured in the last 6 months, or still in treatment.']];
  function obLabel(list, v) { for (var i = 0; i < list.length; i++) if (list[i][0] === v) return list[i][1]; return ''; }
  function obRecentInj(o) { return !!(o.inj && o.sev && o.inj.some(function (j) { return o.sev[j] === 'recent'; })); }
  function obNeedsClear(o) { return !!(o.parq && o.parq.some(function (x) { return x === true; })); }
  function obSundays() { var d0 = new Date(); d0.setDate(d0.getDate() + (7 - d0.getDay()) % 7); var t = iso(d0); return [t, addDays(t, 7), addDays(t, 14)]; }
  function obStart() {
    var o = DB.profile ? JSON.parse(JSON.stringify(DB.profile)) : { parq: [null, null, null, null, null, null, null], inj: [], sev: {}, unit: 'lb' };
    if (!o.sev) o.sev = {};
    o.step = DB.profile ? 1 : 0; o.retake = !!DB.profile; o.injDone = !!DB.profile; o.ret = false;
    if (o.parq) o.parq = o.parq.map(function () { return null; }); /* the health screen is answered fresh every time */
    o.clear = null; o.clearInj = null; return o;
  }
  function obVisible(o, st) { if (st === 'clear') return obNeedsClear(o); if (st === 'injclear') return obRecentInj(o); if (st === 'recent') return o.exp !== 'new'; return true; }
  function obMove(d) {
    var o = DB.ob, i = o.step || 0;
    do { i += d; } while (i > 0 && i < OB_STEPS.length - 1 && !obVisible(o, OB_STEPS[i]));
    o.step = Math.max(0, Math.min(OB_STEPS.length - 1, i));
    /* setup funnel, counts only (no answers): how many setups started and finished, and the furthest step reached */
    var S = DB.obStats; if (d > 0 && !o.retake) { if (o.step === 1 && !o.counted) { S.starts++; o.counted = true; } if (OB_STEPS.indexOf(S.furthest) < o.step) S.furthest = OB_STEPS[o.step]; }
    save();
  }
  function obOk(o, st) {
    switch (st) {
      case 'age': return !!o.age;
      case 'preg': return o.preg === false;
      case 'parq': return o.parq.every(function (x) { return x === true || x === false; });
      case 'clear': return o.clear === true;
      case 'goal': return !!o.goal;
      case 'exp': return !!o.exp;
      case 'equip': return !!o.equip;
      case 'days': return !!o.days;
      case 'len': return !!o.len;
      case 'recent': return o.recent === true || o.recent === false;
      case 'inj': return !!o.injDone && o.inj.every(function (j) { return !!o.sev[j]; });
      case 'injclear': return o.clearInj === true;
      case 'bw': return o.bw > 0;
      case 'start': return !!o.start;
      default: return true;
    }
  }
  function obOption(act, v, on, title, sub) {
    return '<button class="option' + (on ? ' on' : '') + '" data-a="' + act + '" data-v="' + esc(v) + '" aria-pressed="' + on + '">' +
      '<div>' + (on ? '✓ ' : '') + esc(title) + '</div>' + (sub ? '<div class="small" style="font-size:16px;font-weight:500;margin-top:2px">' + esc(sub) + '</div>' : '') + '</button>';
  }
  function obYesNo(i, v) {
    return '<div class="seg" role="group"><button class="' + (v === true ? 'on' : '') + '" data-a="ob-parq" data-v="' + i + ':y" aria-pressed="' + (v === true) + '">Yes</button>' +
      '<button class="' + (v === false ? 'on' : '') + '" data-a="ob-parq" data-v="' + i + ':n" aria-pressed="' + (v === false) + '">No</button></div>';
  }
  function obStop(title, body) {
    return '<div class="card pad stack" style="gap:10px"><div style="font-size:19px;font-weight:700">' + esc(title) + '</div><div class="read">' + body + '</div></div>' +
      '<button class="btn" data-a="ob-back">Go back and change my answer</button>';
  }
  function renderOnboard() {
    if (!DB.ob) { DB.ob = obStart(); save(); }
    var o = DB.ob, st = OB_STEPS[o.step] || 'intro', h = '', title = '', next = 'Next';
    var shown = OB_STEPS.filter(function (s) { return s !== 'intro' && s !== 'review' && obVisible(o, s); }), pos = shown.indexOf(st) + 1;
    var top = '<div class="topbar">' + (o.step > 0 || o.retake ? '<button class="back" data-a="ob-back">' + IC.back + 'Back</button>' : '') + '<div class="grow"></div>' +
      (pos > 0 ? '<div class="small" style="white-space:nowrap">Step ' + pos + ' of ' + shown.length + '</div>' : '') + '</div>';
    if (st === 'intro') {
      title = 'Set up your plan';
      h = '<div class="read">About 18 quick questions, around 3 minutes. They cover your health, your goals, your equipment and your time, so your plan fits you.</div>' +
        '<div class="note info">Your answers stay on this phone. Health answers are never included in anything you share or export for the test.</div>';
      next = 'Start';
    } else if (st === 'age') {
      title = 'How old are you?';
      h = OB_OPT.age.map(function (a) { return obOption('ob-set', 'age:' + a[0], o.age === a[0], a[1]); }).join('');
      if (o.age === 'u18') { h += obStop('This app is for adults', 'This test version is only for people aged 18 and over. Please don’t use it to plan your training.'); next = null; }
    } else if (st === 'preg') {
      title = 'Are you pregnant?';
      h = '<div class="read">Pregnancy changes which exercises are safe, and this test version can’t plan for it.</div>' +
        obOption('ob-set', 'preg:n', o.preg === false, 'No') + obOption('ob-set', 'preg:y', o.preg === true, 'Yes, or I might be');
      if (o.preg === true) { h += obStop('Please talk to your doctor or midwife', 'This test version can’t make a plan during pregnancy. Your doctor or midwife can tell you what exercise is right for you.'); next = null; }
    } else if (st === 'parq') {
      title = 'Health check';
      h = '<div class="read">These are the 7 general health questions from the PAR-Q+. Please read each one and answer YES or NO honestly.</div>' +
        PARQ.map(function (p, i) {
          return '<div class="card pad stack" style="gap:8px"><div style="font-size:18px;font-weight:600;line-height:1.4">' + (i + 1) + '. ' + esc(p.q) + '</div>' +
            (p.n ? '<div class="read">' + esc(p.n) + '</div>' : '') + obYesNo(i, o.parq[i]) + '</div>';
        }).join('') +
        '<div class="small">PAR-Q+ questions copyright © 2022 PAR-Q+ Collaboration. The full form is at eparmedx.com.</div>';
    } else if (st === 'clear') {
      title = 'Check with your doctor first';
      h = '<div class="note warn">You answered YES to at least one health question.</div>' +
        '<div class="read">Before you start, talk to your doctor or a qualified exercise professional and show them your answers. You can also complete the full PAR-Q+ (pages 2 to 4) at <a href="https://eparmedx.com" target="_blank" rel="noopener">eparmedx.com</a>.</div>' +
        '<div class="read">Continue only once you have been cleared to exercise.</div>' +
        obOption('ob-set', 'clear:y', o.clear === true, 'I have been cleared to exercise', 'By my doctor or a qualified exercise professional.') +
        obOption('ob-set', 'clear:n', o.clear === false, 'Not yet');
      if (o.clear === false) { h += '<div class="card pad stack" style="gap:10px"><div style="font-size:19px;font-weight:700">Come back once you’re cleared</div><div class="read">Your answers so far are saved on this phone. Open the app again after you’ve talked to your doctor.</div></div>'; next = null; }
    } else if (st === 'goal') {
      title = 'What is your main goal?';
      h = OB_OPT.goal.map(function (a) { return obOption('ob-set', 'goal:' + a[0], o.goal === a[0], a[1], a[2]); }).join('');
    } else if (st === 'exp') {
      title = 'How much lifting experience do you have?';
      h = OB_OPT.exp.map(function (a) { return obOption('ob-set', 'exp:' + a[0], o.exp === a[0], a[1], a[2]); }).join('');
    } else if (st === 'recent') {
      title = 'Have you trained regularly in the last 3 months?';
      h = '<div class="read">Regularly means strength training at least twice a week in most weeks. This sets your starting weights, so be honest: it’s easy to overestimate what you can lift after time off.</div>' +
        obOption('ob-set', 'recent:y', o.recent === true, 'Yes') + obOption('ob-set', 'recent:n', o.recent === false, 'No');
    } else if (st === 'equip') {
      title = 'Where will you train most of the time?';
      h = OB_OPT.equip.map(function (a) { return obOption('ob-set', 'equip:' + a[0], o.equip === a[0], a[1], a[2]); }).join('') +
        '<div class="read">If you train in more than one place, pick the one with less equipment. You can change this later in Settings.</div>';
    } else if (st === 'days') {
      title = 'How many days a week can you train?';
      h = OB_OPT.days.map(function (a) { return obOption('ob-set', 'days:' + a[0], o.days === a[0], a[1]); }).join('') +
        '<div class="read">Pick what you can keep up most weeks, not your best week.</div>';
    } else if (st === 'len') {
      title = 'How long can each workout be?';
      h = OB_OPT.len.map(function (a) { return obOption('ob-set', 'len:' + a[0], o.len === a[0], a[1]); }).join('') +
        '<div class="read">Includes warm-up. Cardio days are separate.</div>';
    } else if (st === 'inj') {
      title = 'Do any of these joints limit you now?';
      h = '<div class="read">Pick all that apply. Your plan will avoid exercises that load them heavily and offer easier swaps. If something hurts during a set, the app’s pain rule tells you when to stop or swap.</div>' +
        OB_OPT.inj.map(function (a) {
          var on = o.inj.indexOf(a[0]) >= 0, out = obOption('ob-inj', a[0], on, a[1]);
          if (on) out += '<div class="card pad stack" style="gap:6px;margin-top:-4px"><div class="label">How bad is it?</div>' +
            OB_SEV.map(function (v) { return obOption('ob-sev', a[0] + ':' + v[0], o.sev[a[0]] === v[0], v[1], v[2]); }).join('') + '</div>';
          return out;
        }).join('') +
        obOption('ob-inj', 'none', o.injDone && !o.inj.length, 'None of these') +
        (o.inj.indexOf('other') >= 0 ? '<div class="card pad stack" style="gap:8px"><div style="font-size:18px;font-weight:700">How “Other area” works</div>' +
          '<div class="read">The app can’t tell which exercises affect that area, so it won’t swap anything for you automatically. Instead:</div>' +
          '<div class="read">• Your plan starts with lighter weights and builds up more slowly.<br>' +
          '• Every exercise has a Swap button with easier alternatives. If one bothers that area, swap it.<br>' +
          '• Rate any pain during a set from 0 to 10. At 4 or more, the app stops adding weight to that exercise. Stop the exercise if pain gets worse.<br>' +
          '• Check with your doctor or physical therapist before you start.</div></div>' :
          '<div class="read">Another injury or condition? Choose Other area, and check with your doctor or physical therapist before you start.</div>');
    } else if (st === 'injclear') {
      title = 'Check with your doctor first';
      h = '<div class="note warn">You told us about a recent injury.</div>' +
        '<div class="read">Before you start, talk to your doctor or physical therapist about which exercises are safe for you right now.</div>' +
        '<div class="read">Continue only once you have been cleared to exercise.</div>' +
        obOption('ob-set', 'clearInj:y', o.clearInj === true, 'I have been cleared to exercise', 'By my doctor or physical therapist.') +
        obOption('ob-set', 'clearInj:n', o.clearInj === false, 'Not yet');
      if (o.clearInj === false) { h += '<div class="card pad stack" style="gap:10px"><div style="font-size:19px;font-weight:700">Come back once you’re cleared</div><div class="read">Your answers so far are saved on this phone. Open the app again after you’ve talked to your doctor or physical therapist.</div></div>'; next = null; }
    } else if (st === 'bw') {
      title = 'What do you weigh?';
      h = '<div class="read">Used only to set your daily protein target. A rough number is fine.</div>' +
        '<div class="seg"><button class="' + (o.unit === 'lb' ? 'on' : '') + '" data-a="ob-set" data-v="unit:lb">lb</button><button class="' + (o.unit === 'kg' ? 'on' : '') + '" data-a="ob-set" data-v="unit:kg">kg</button></div>' +
        '<label class="label" for="obbw">Body weight (' + o.unit + ')</label><input id="obbw" class="field" type="text" inputmode="decimal" data-f="ob-bw" value="' + esc(o.bw || '') + '" placeholder="' + (o.unit === 'kg' ? 'e.g. 80' : 'e.g. 180') + '">' +
        (o.bwErr ? '<div class="note warn">' + esc(o.bwErr) + '</div>' : '');
    } else if (st === 'start') {
      title = 'When do you want to start?';
      h = '<div class="read">Each training week starts on a Sunday.</div>' +
        obSundays().map(function (d, i) { return obOption('ob-set', 'start:' + d, o.start === d, fmtDay(d), i === 0 ? 'This coming Sunday' : (i === 1 ? 'The Sunday after' : 'In two weeks')); }).join('');
    } else {
      title = 'Check your answers';
      var row = function (k, v, s) { return '<div class="row" style="justify-content:space-between;gap:12px"><div class="read">' + k + '</div><button class="btn link" data-a="ob-go" data-v="' + s + '">' + esc(v) + '</button></div>'; };
      h = '<div class="card pad stack" style="gap:2px">' +
        row('Age', obLabel(OB_OPT.age, o.age), 'age') +
        row('Health check', obNeedsClear(o) ? 'Cleared by a professional' : 'All NO', 'parq') +
        row('Goal', obLabel(OB_OPT.goal, o.goal), 'goal') +
        row('Experience', obLabel(OB_OPT.exp, o.exp), 'exp') +
        (o.exp !== 'new' ? row('Trained in last 3 months', o.recent ? 'Yes' : 'No', 'recent') : '') +
        row('Where', obLabel(OB_OPT.equip, o.equip), 'equip') +
        row('Days a week', String(o.days), 'days') +
        row('Workout length', o.len + ' min', 'len') +
        row('Joints to protect', o.inj.length ? o.inj.map(function (x) { return (x === 'other' ? 'Other area' : obLabel(OB_OPT.inj, x)) + ' (' + obLabel(OB_SEV, o.sev[x]).toLowerCase() + ')'; }).join(', ') : 'None', 'inj') +
        row('Body weight', o.bw + ' ' + o.unit, 'bw') +
        row('Start', fmtDay(o.start), 'start') + '</div>' +
        '<div class="read">Tap an answer to change it.</div>' +
        '<div class="note info">The plan builder is still being made. Until it’s ready, you’ll follow the 4-day sample plan, and your answers will be used to build your own plan when it arrives.</div>';
      next = o.retake ? 'Save my answers' : 'Finish';
    }
    var body = '<div class="scroll" style="gap:12px"><div class="stack" style="gap:4px"><div class="kicker">' + (o.retake ? 'Update your answers' : 'Setup') + '</div><h1 class="h1">' + esc(title) + '</h1></div>' + h;
    if (next) body += '<button class="btn primary" data-a="ob-next"' + (obOk(o, st) ? '' : ' disabled') + '>' + esc(next) + '</button>';
    return top + body + '</div>';
  }
  function obFinish() {
    var o = DB.ob, keep = ['age', 'preg', 'parq', 'clear', 'goal', 'exp', 'recent', 'equip', 'days', 'len', 'inj', 'sev', 'clearInj', 'bw', 'unit', 'start'], p = { ver: OB_VER, at: new Date().toISOString() };
    keep.forEach(function (k) { p[k] = o[k]; });
    if (!obNeedsClear(o)) p.clear = null;
    if (!obRecentInj(o)) p.clearInj = null;
    if (o.exp === 'new') p.recent = false;
    var startChanged = DB.settings.start !== o.start;
    if (!o.retake) DB.obStats.finishes++;
    DB.profile = p; DB.ob = null;
    if (startChanged && !DB.sessions.length) DB.settings.start = o.start;
    else if (startChanged) toast('Start date not changed, because workouts are already logged. Change it in Settings if you need to.');
    UI.screen = null; save();
  }

  function renderMain() {
    var body;
    if (!DB.welcome && !DB.agree) return renderWelcome();
    if (!DB.agree || DB.agree.ver !== TERMS_VER) return renderAgree();
    if (!DB.profile || UI.screen === 'onboard') return renderOnboard();
    if (UI.screen === 'ex' && DB.active) return renderEx();
    if (UI.screen === 'finish') return renderFinish();
    if (UI.screen === 'settings') return renderSettings();
    if (UI.screen === 'cardio') return renderCardio();
    if (UI.screen === 'detail') return renderDetail();
    if (UI.screen === 'exhist') return renderExHist();
    UI.screen = null;
    if (UI.tab === 'check') body = renderCheck();
    else if (UI.tab === 'body') body = renderBody();
    else if (UI.tab === 'progress') body = renderProgress();
    else if (UI.tab === 'guide') body = renderGuide();
    else body = renderToday();
    return body + navBar();
  }

  var root = document.getElementById('app');
  function render() {
    var sc = root.querySelector('.scroll'), y = sc ? sc.scrollTop : 0, key = UI.screen + '|' + UI.tab;
    root.innerHTML = renderMain() + renderSheet() + (UI.toast ? '<div class="toast" role="status">' + esc(UI.toast) + '</div>' : '');
    var sc2 = root.querySelector('.scroll');
    if (sc2 && render.key === key) sc2.scrollTop = y;
    render.key = key;
    if (UI.guideScroll) { var gEl = document.getElementById('g-' + UI.guideScroll); UI.guideScroll = null; if (gEl) gEl.scrollIntoView({ block: 'start' }); }
  }

  /* ---------- nutrition (Cronometer daily-summary CSV) ---------- */
  var N = P.NUTRITION;
  var NUT_FIELDS = ['kcal', 'protein', 'carbs', 'fat', 'fiber', 'alcohol'];
  function parseCSV(text) {
    var rows = [], row = [], f = '', q = false;
    text = text.replace(/^﻿/, '');
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
      else if (ch === '"') q = true;
      else if (ch === ',') { row.push(f); f = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += ch;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows.filter(function (r) { return r.length > 1 || r[0] !== ''; });
  }
  function importNutrition(text) {
    var rows = parseCSV(text); if (rows.length < 2) throw new Error('empty');
    var h = rows[0].map(function (x) { return x.trim(); });
    var col = function (name) { return h.indexOf(name); };
    var iD = col('Date'), iG = col('Group'), iK = col('Energy (kcal)');
    if (iD < 0 || iK < 0) throw new Error('format');
    var idx = { kcal: iK, protein: col('Protein (g)'), carbs: col('Carbs (g)'), fat: col('Fat (g)'), fiber: col('Fiber (g)'), alcohol: col('Alcohol (g)') };
    var g = function (r, i) { var v = i < 0 ? NaN : parseFloat(r[i]); return isNaN(v) ? 0 : v; };
    var parts = [], hasTotal = {};
    rows.slice(1).forEach(function (r) {
      var d = (r[iD] || '').trim(); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
      var grp = iG >= 0 ? (r[iG] || '').trim() : 'Total';
      if (grp === 'Total') hasTotal[d] = true;
      var o = { date: d, grp: grp }; NUT_FIELDS.forEach(function (m) { o[m] = g(r, idx[m]); }); parts.push(o);
    });
    var out = {};
    parts.forEach(function (x) {
      if (hasTotal[x.date] && x.grp !== 'Total') return;
      var o = out[x.date] || (out[x.date] = { date: x.date, kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, alcohol: 0 });
      NUT_FIELDS.forEach(function (m) { o[m] += x[m]; });
    });
    var list = Object.keys(out).sort().map(function (d) { var o = out[d]; NUT_FIELDS.forEach(function (m) { o[m] = Math.round(o[m] * 10) / 10; }); return o; });
    if (!list.length) throw new Error('nodays');
    var dates = {}; list.forEach(function (o) { dates[o.date] = 1; });
    DB.nutrition = DB.nutrition.filter(function (o) { return !dates[o.date]; }).concat(list).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    DB.settings.lastNutritionImport = new Date().toISOString();
    save();
    var full = list.filter(fullDay).length;
    return list.length + ' days imported (' + fmtShort(list[0].date) + ' to ' + fmtShort(list[list.length - 1].date) + '), ' + full + ' fully logged.';
  }
  function fullDay(o) { return o.kcal >= N.minKcal; }
  function nutritionWeek(endDate) {
    var from = addDays(endDate, -6), days = DB.nutrition.filter(function (o) { return o.date >= from && o.date <= endDate; });
    var full = days.filter(fullDay), n = full.length;
    var avg = function (m) { return n ? full.reduce(function (s, o) { return s + o[m]; }, 0) / n : null; };
    return { from: from, to: endDate, logged: n, kcal: avg('kcal'), protein: avg('protein'), carbs: avg('carbs'), fat: avg('fat'), fiber: avg('fiber'),
      proteinDays: full.filter(function (o) { return o.protein >= N.protein[0]; }).length,
      drinks: days.reduce(function (s, o) { return s + o.alcohol; }, 0) / N.gramsPerDrink };
  }
  function nutritionLine(w) {
    if (!w.logged) return 'No fully logged days from ' + fmtShort(w.from) + ' to ' + fmtShort(w.to) + '.';
    return 'Avg ' + Math.round(w.kcal).toLocaleString('en-US') + ' kcal · protein ' + Math.round(w.protein) + ' g (target ' + N.protein[0] + ') · ' + w.logged + ' of 7 days logged';
  }
  function nutritionStatus(v, lo, hi) { return v == null ? '' : v < lo ? 'below' : (hi && v > hi) ? 'above' : 'on target'; }

  /* ---------- export / import ---------- */
  function csv(rows) { return rows.map(function (r) { return r.map(function (v) { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(','); }).join('\r\n') + '\r\n'; }
  function buildFiles() {
    var d = today(), files = [];
    var log = [['Date', 'Week', 'Phase', 'Session', 'Exercise', 'Side', 'Set #', 'Weight (lb)', 'Reps', 'RPE', 'Shoulder pain (0-10)', 'Notes']];
    DB.sets.forEach(function (s) {
      var n = []; if (s.ex !== s.orig) n.push('Swap for ' + s.orig); if (s.extra) n.push('Extra set'); if (s.unit === 'kg') n.push('Weight in kg'); if (s.dist) n.push('Reps = metres');
      if (/Assisted/.test(s.orig) && s.ex === s.orig) n.push('Weight = assistance'); if (s.note) n.push(s.note);
      log.push([s.date, s.wk, P.PHASES[s.wk] || '', getSession(s.key).name, s.ex, s.side, s.setNo, s.bw ? '' : s.w, s.r, s.rpe == null ? '' : s.rpe, s.pain == null ? '' : s.pain, n.join('; ')]);
    });
    var chk = [['Date', 'Week', 'Sleep (h)', 'Readiness (1-5)', 'Soreness (1-5)', 'Resting HR (bpm)', 'Shoulder AM (0-10)', 'Body weight (lb)', 'Protein (g)', 'Steps (yesterday)', 'Notes']];
    DB.checks.forEach(function (c) { var full = isFullCheck(c); chk.push([c.date, calWeek(c.date), c.sleep == null ? '' : c.sleep, c.ready == null ? '' : c.ready, c.sore == null ? '' : c.sore, c.hr || '', c.pain == null ? '' : c.pain, c.bw || '', c.protein || '', c.steps || '', (full ? (c.pt ? 'PT done' : 'PT not done') : 'Protein only') + (c.note ? '; ' + c.note : '')]); });
    var body = [['Date', 'Week', 'Waist', 'Shoulders', 'Hips', 'Arm L', 'Arm R', 'Thigh L', 'Thigh R', 'Calf L', 'Calf R', 'Notes']];
    DB.body.forEach(function (b) { body.push([b.date, calWeek(b.date), b.waist, b.shoulders, b.hips, b.armL, b.armR, b.thighL, b.thighR, b.calfL, b.calfR, (b.chest ? 'Chest ' + b.chest + ' in. ' : '') + (b.note || '')]); }); /* chest: older records only, kept in Notes */
    var car = [['Date', 'Week', 'Type', 'Minutes', 'Distance (mi)', 'Avg HR', 'Intervals (e.g. 6x30s)', 'RPE (1-10)', 'Notes']];
    DB.cardio.forEach(function (c) { car.push([c.date, calWeek(c.date), c.type, c.min, c.dist || '', c.hr || '', c.intervals || '', c.rpe == null ? '' : c.rpe, c.note || '']); });
    var nut = [['Date', 'Week', 'Energy (kcal)', 'Protein (g)', 'Carbs (g)', 'Fat (g)', 'Fiber (g)', 'Alcohol (g)', 'Fully logged']];
    DB.nutrition.forEach(function (o) { nut.push([o.date, calWeek(o.date), o.kcal, o.protein, o.carbs, o.fat, o.fiber, o.alcohol, fullDay(o) ? 'Yes' : 'No']); });
    var mk = function (name, text, type) { return new File([text], name, { type: type }); };
    files.push(mk('workout-backup-' + d + '.json', JSON.stringify(DB), 'application/json'));
    files.push(mk('Log-' + d + '.csv', csv(log), 'text/csv'));
    files.push(mk('DailyCheck-' + d + '.csv', csv(chk), 'text/csv'));
    files.push(mk('Body-' + d + '.csv', csv(body), 'text/csv'));
    files.push(mk('Cardio-' + d + '.csv', csv(car), 'text/csv'));
    if (DB.nutrition.length) files.push(mk('Nutrition-' + d + '.csv', csv(nut), 'text/csv'));
    return files;
  }
  function doExport() {
    var files = buildFiles();
    var done = function () { DB.settings.lastExport = new Date().toISOString(); save(); toast('Exported ' + files.length + ' files'); };
    if (navigator.canShare && navigator.canShare({ files: files })) {
      navigator.share({ files: files, title: 'Workout data ' + today() }).then(done).catch(function (e) { if (e && e.name !== 'AbortError') downloadAll(files, done); });
    } else downloadAll(files, done);
  }
  function downloadAll(files, done) {
    files.forEach(function (f, i) {
      setTimeout(function () { var u = URL.createObjectURL(f), aEl = document.createElement('a'); aEl.href = u; aEl.download = f.name; document.body.appendChild(aEl); aEl.click(); aEl.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 4000); }, i * 400);
    });
    done();
  }
  function doRestore(file) {
    var rd = new FileReader();
    rd.onload = function () {
      try {
        var d = JSON.parse(rd.result);
        if (!d || d.v !== 1 || !Array.isArray(d.sets) || !Array.isArray(d.sessions)) throw new Error('bad');
        if (!confirm('Replace everything on this phone with this backup (' + d.sets.length + ' sets, ' + d.sessions.length + ' sessions)?')) return;
        DB = normalize(d); P = buildProgram(DB.plan); N = P.NUTRITION; remapExercises(); migrateSwaps();
        save(); UI.screen = null; UI.tab = 'today'; UI.check = UI.body = UI.cardio = null; toast('Backup restored');
      } catch (e) { toast('That file is not a backup from this app.'); }
    };
    rd.readAsText(file);
  }

  /* ---------- actions ---------- */
  function stepVal(obj, k, d, st, min, max, dec) {
    if (blank(obj[k]) && obj._hint && !blank(obj._hint[k])) { obj[k] = obj._hint[k]; return; } /* first tap on a blank field fills the hint */
    var v = Math.round(((+obj[k] || 0) + d * st) * 100) / 100; if (min != null) v = Math.max(min, v); if (max != null) v = Math.min(max, v); obj[k] = v; }
  var ACT = {
    'welcome-ok': function () { DB.welcome = new Date().toISOString(); save(); },
    'how-toggle': function () { DB.settings.howOpen = !DB.settings.howOpen; save(); },
    'agree-tick': function () { UI.agreeTick = !UI.agreeTick; },
    'ob-next': function () {
      var o = DB.ob, st = OB_STEPS[o.step]; if (!obOk(o, st)) return true;
      if (st === 'review') return obFinish();
      if (o.ret && !(st === 'parq' && obNeedsClear(o))) { o.ret = false; o.step = OB_STEPS.indexOf('review'); save(); return; }
      obMove(1);
    },
    'ob-back': function () {
      var o = DB.ob, st = OB_STEPS[o.step];
      if (st === 'age' && o.age === 'u18') { o.age = null; save(); return; }
      if (st === 'preg' && o.preg === true) { o.preg = null; save(); return; }
      o.ret = false;
      if (o.step <= (o.retake ? 1 : 0)) { if (o.retake) { DB.ob = null; UI.screen = 'settings'; save(); } return; }
      obMove(-1);
    },
    'ob-go': function (v) { DB.ob.step = OB_STEPS.indexOf(v); DB.ob.ret = true; save(); },
    'ob-set': function (v) {
      var o = DB.ob, i = v.indexOf(':'), k = v.slice(0, i), x = v.slice(i + 1);
      if (k === 'preg' || k === 'clear' || k === 'clearInj' || k === 'recent') x = x === 'y';
      else if (k === 'days' || k === 'len') x = +x;
      if (k === 'unit' && x !== o.unit && o.bw > 0) o.bw = Math.round((x === 'kg' ? o.bw / 2.2046 : o.bw * 2.2046) * 10) / 10;
      o[k] = x; save();
    },
    'ob-sev': function (v) { var a = v.split(':'), o = DB.ob; o.sev[a[0]] = a[1]; if (!obRecentInj(o)) o.clearInj = null; save(); },
    'ob-parq': function (v) { var a = v.split(':'), o = DB.ob; o.parq[+a[0]] = a[1] === 'y'; if (!obNeedsClear(o)) o.clear = null; save(); },
    'ob-inj': function (v) {
      var o = DB.ob;
      if (v === 'none') { o.inj = []; o.injDone = true; }
      else { var j = o.inj.indexOf(v); if (j >= 0) { o.inj.splice(j, 1); delete o.sev[v]; } else o.inj.push(v); o.injDone = true; }
      if (v === 'none') o.sev = {};
      if (!obRecentInj(o)) o.clearInj = null;
      save();
    },
    'ob-retake': function () { DB.ob = obStart(); UI.screen = 'onboard'; save(); },
    'agree-ok': function () { if (!UI.agreeTick) return true; DB.agree = { ver: TERMS_VER, at: new Date().toISOString() }; UI.agreeTick = false; save(); },
    tab: function (v) { UI.tab = v; UI.screen = null; if (v === 'check') { UI.check = null; UI.checkDate = null; } if (v === 'body') { UI.body = null; UI.bodyDate = null; } },
    'prog-view': function (v) { UI.progView = v; if (v === 'cal' && !UI.calDay) { UI.calDay = today(); UI.calMonth = today().slice(0, 7); } },
    'cal-mo': function (v) {
      var mo = UI.calMonth || today().slice(0, 7), d = new Date(+mo.slice(0, 4), +mo.slice(5, 7) - 1 + (+v), 1);
      UI.calMonth = d.getFullYear() + '-' + pad(d.getMonth() + 1);
      UI.calDay = UI.calMonth === today().slice(0, 7) ? today() : UI.calMonth + '-01';
    },
    'cal-day': function (v) { UI.calDay = v; UI.calMonth = v.slice(0, 7); },
    'cal-check': function (v) { UI.tab = 'check'; UI.screen = null; UI.checkDate = v === today() ? null : v; UI.check = null; window.scrollTo(0, 0); },
    'cal-body': function (v) { UI.tab = 'body'; UI.screen = null; UI.bodyDate = v; UI.body = null; window.scrollTo(0, 0); },
    'cal-cardio': function (v) { UI.screen = 'cardio'; UI.cardio = null; UI.cardioDate = v; UI.cardioFrom = 'progress'; },
    'cal-del-cardio': function (v) {
      var x = DB.cardio[+v]; if (!x || !confirm('Delete this cardio entry (' + x.type + ', ' + x.min + ' min, ' + fmtShort(x.date) + ')?')) return true;
      DB.cardio.splice(+v, 1); save(); render(); return true;
    },
    'b-edit': function (v) { UI.bodyDate = v; UI.body = null; window.scrollTo(0, 0); },
    'b-today': function () { UI.bodyDate = null; UI.body = null; },
    'k-today': function () { UI.cardio.date = today(); },
    settings: function () { UI.screen = 'settings'; },
    back: function () { if (UI.screen === 'detail') { UI.screen = null; UI.tab = 'progress'; } else { UI.screen = null; } UI.swapOpen = false; UI.extra = false; wake(false); },
    'open-ex': function (v) { openEx(+v); return true; },
    'prev-ex': function () { openEx(DB.active.exIdx - 1); return true; },
    'next-ex': function () { var a = DB.active; if (a.exIdx < getSession(a.key).ex.length - 1) openEx(a.exIdx + 1); return true; },
    log: function () { logSet(); return true; },
    undo: function () { undoSet(); return true; },
    'extra-on': function () { UI.extra = true; },
    'extra-off': function () { UI.extra = false; },
    'w-step': function (v, el) { var a = DB.active, ex = getSession(a.key).ex[a.exIdx]; stepVal(a, 'w', +el.dataset.d, ex.step, 0); save(); },
    'r-step': function (v, el) { stepVal(DB.active, 'r', +el.dataset.d, 1, 0); save(); },
    rir: function (v) { var a = DB.active; a.rir = a.rir === +v ? null : +v; save(); },
    pain: function (v) { var a = DB.active; a.pain = a.pain === +v ? null : +v; save(); },
    side: function (v) { DB.active.side = v; save(); },
    'rest-add': function () { var a = DB.active, base = a.restDone ? Date.now() : a.timerEnd; a.timerEnd = base + 30000; a.timerTotal = Math.max(a.timerTotal, (a.timerEnd - Date.now()) / 1000); a.restDone = false; save(); },
    'rest-skip': function () { var a = DB.active; a.timerEnd = 0; a.restDone = false; save(); },
    'swap-toggle': function () { UI.swapOpen = !UI.swapOpen; },
    'swap-pick': function (v) {
      var a = DB.active, ex = getSession(a.key).ex[a.exIdx];
      if (exSets(a, a.exIdx).length && exName(ex, a.key) !== v && !confirm('Sets already logged for this exercise stay under ' + exName(ex, a.key) + '. Swap anyway?')) return;
      if (v === ex.n) delete DB.swaps[a.key + '|' + ex.n]; else DB.swaps[a.key + '|' + ex.n] = v;
      UI.swapOpen = false; var adv = advise(ex, a.wk, a.key, a.sid); if (!exSets(a, a.exIdx).length) { a.w = adv.w; a.r = adv.r; }
      save(); UI.toast = v === ex.n ? 'Back to ' + v : 'Swapped to ' + v; setTimeout(function () { UI.toast = ''; render(); }, 2200);
    },
    'warm-open': function () { UI.warmOpen = !UI.warmOpen; },
    warm: function () {
      var key = currentKey();
      if (DB.active && DB.active.key === key) { DB.active.warm = !DB.active.warm; save(); return; }
      UI.warmPre = !UI.warmPre;
    },
    'set-note': function (v) {
      var x = DB.sets.filter(function (s) { return s.id === v; })[0]; if (!x) return true;
      var t = prompt('Note for this set (blank removes it)', x.note || ''); if (t === null) return true;
      t = t.trim().slice(0, 200); if (t) x.note = t; else delete x.note; save(); render(); return true;
    },
    hist: function (v) { UI.exHistFrom = UI.screen === 'ex' ? 'ex' : 'progress'; UI.exHist = v; UI.screen = 'exhist'; window.scrollTo(0, 0); },
    'hist-back': function () { if (UI.exHistFrom === 'ex' && DB.active) UI.screen = 'ex'; else { UI.screen = null; UI.tab = 'progress'; } },
    'sw-toggle': function () { var a = DB.active; if (a && a.key !== currentKey() && UI.screen !== 'ex') return; if (!a) a = ensureActive(currentKey()); if (a.swOn) { a.swAcc = (a.swAcc || 0) + Date.now() - a.swOn; a.swOn = 0; } else a.swOn = Date.now(); save(); },
    'sw-reset': function () { var a = DB.active; if (!a) return; a.swAcc = 0; a.swOn = 0; save(); },
    'clk-toggle': function () {
      var a = DB.active; if (a && a.key !== currentKey()) return;
      if (!a) a = ensureActive(currentKey());
      if (a.clkOn) { a.clkAcc = (a.clkAcc || 0) + Date.now() - a.clkOn; a.clkOn = 0; } else a.clkOn = Date.now();
      save();
    },
    'clk-reset': function () { var a = DB.active; if (!a || !confirm('Reset the session clock to 0:00?')) return; a.clkAcc = 0; a.clkOn = 0; save(); },
    'finish-open': function () { UI.screen = 'finish'; UI.finMin = null; wake(false); },
    finish: function () { finishSession(); return true; },
    'fin-set': function (v) { UI.finMin = +v; },
    'fin-step': function (v, el) { if (blank(UI.finMin)) UI.finMin = UI._finSug || 75; else UI.finMin = Math.max(5, Math.min(240, UI.finMin + 5 * +el.dataset.d)); },
    choose: function () { UI.sheet = 'choose'; },
    'choose-pick': function (v) { if (!DB.active) { UI.pick = v; DB.pickToday = { date: today(), key: v }; save(); } UI.sheet = null; },
    discard: function () { if (!confirm('Discard the session in progress and its logged sets?')) return; var sid = DB.active.sid; DB.sets = DB.sets.filter(function (s) { return s.sid !== sid; }); DB.active = null; UI.sheet = null; save(); },
    'sheet-close': function () { UI.sheet = null; },
    'shift-start': function () { startShift(); UI.sheet = null; toast('Rest of this week moved back one day'); },
    'shift-no': function () { DB.shiftAsk = today(); save(); },
    'shift-undo': function () { if (DB.pickToday && DB.pickToday.date === today() && !DB.active) { DB.pickToday = null; UI.pick = null; } DB.shift = null; UI.sheet = null; save(); },
    'break-repeat': function (v) { DB.pos.wk = +v; DB.pos.done = []; DB.lighten = { wk: +v, f: 0.9 }; DB.breakAck = lastSession().id; save(); },
    'break-restart': function () { DB.pos.wk = 1; DB.pos.done = []; DB.lighten = { wk: 1, f: 0.85 }; DB.breakAck = lastSession().id; save(); },
    'break-carry': function () { DB.breakAck = lastSession().id; save(); },
    'restart-block': function () { if (!confirm('Start a new 12 weeks from week 1? Your history stays.')) return; DB.pos = { wk: 1, done: [] }; save(); },
    cardio: function () { UI.screen = 'cardio'; UI.cardio = null; UI.cardioDate = null; UI.cardioFrom = null; },
    export: function () { doExport(); },
    install: function () { if (UI.installEvt) { UI.installEvt.prompt(); UI.installEvt = null; } },
    update: function () { if (UI.updateReady) UI.updateReady.postMessage('skipWaiting'); },
    toggle: function (v) { DB.settings[v] = !DB.settings[v]; save(); },
    reset: function () { if (!confirm('Erase all workout data on this phone? Export first if you want a copy.')) return; if (!confirm('This cannot be undone. Erase everything?')) return; DB = fresh(); P = buildProgram(DB.plan); N = P.NUTRITION; save(); UI.screen = null; UI.tab = 'today'; },
    guide: function (v) { UI.guideOpen = UI.guideOpen === v ? '' : v; },
    'guide-go': function (v) { UI.guideOpen = v; UI.guideScroll = v; },
    'guide-top': function () { UI.guideScroll = 'toc'; },
    'how-measure': function () { UI.guideOpen = 'measure'; UI.tab = 'guide'; UI.screen = null; },
    detail: function (v) { UI.detail = v; UI.screen = 'detail'; },
    'del-set': function (v) { if (!confirm('Delete this set?')) return; DB.sets = DB.sets.filter(function (s) { return s.id !== v; }); save(); },
    'del-session': function (v) {
      if (!confirm('Delete this session and all its sets? The week counter does not move back.')) return;
      DB.sets = DB.sets.filter(function (s) { return s.sid !== v; }); DB.sessions = DB.sessions.filter(function (s) { return s.id !== v; }); UI.screen = null; UI.tab = 'progress'; save();
    },
    'c-step-sleep': function (v, el) { stepVal(UI.check, 'sleep', +el.dataset.d, 0.5, 0, 14); },
    'c-step-hr': function (v, el) { stepVal(UI.check, 'hr', +el.dataset.d, 1, 30, 150); },
    'c-step-bw': function (v, el) { stepVal(UI.check, 'bw', +el.dataset.d, 0.2, 50, 400); },
    'c-step-protein': function (v, el) { stepVal(UI.check, 'protein', +el.dataset.d, 5, 0, 400); UI.check._p0 = 1; },
    'p-add': function (v) {
      var t = today(), c = checkOn(t);
      if (!c) { c = { date: t, sleep: null, hr: null, bw: null, ready: null, sore: null, pain: null, pt: false, protein: 0, note: '' }; DB.checks.push(c); DB.checks.sort(function (a, b) { return a.date < b.date ? -1 : 1; }); }
      c.protein = Math.max(0, Math.round((c.protein || 0) + (+v)));
      save(); UI.check = null; toast('Protein today: ' + c.protein + ' g');
      return true;
    },
    'c-ready': function (v) { UI.check.ready = UI.check.ready === +v ? null : +v; },
    'c-sore': function (v) { UI.check.sore = UI.check.sore === +v ? null : +v; },
    'c-pain': function (v) { UI.check.pain = UI.check.pain === +v ? null : +v; },
    'c-pt': function (v) { UI.check.pt = v === '1'; },
    'c-edit': function (v) { UI.checkDate = v; UI.check = null; window.scrollTo(0, 0); },
    'c-today': function () { UI.checkDate = null; UI.check = null; },
    'c-save': function () {
      var c = UI.check, old = checkOn(c.date), nz = function (v) { return blank(v) ? null : v; };
      var rec = { date: c.date, full: true, sleep: nz(c.sleep), hr: nz(c.hr), bw: nz(c.bw), ready: c.ready, sore: c.sore, pain: c.pain, pt: c.pt, protein: c.protein || 0, steps: c.steps > 0 ? Math.round(c.steps) : '', note: c.note || '' };
      if (old && old.protein > (c.protein || 0) && c._p0 == null) rec.protein = old.protein;
      DB.checks = DB.checks.filter(function (x) { return x.date !== c.date; }); DB.checks.push(rec); DB.checks.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      save(); UI.check = null; UI.checkDate = null; toast('Check-in saved for ' + fmtShort(rec.date)); return true;
    },
    'b-save': function () {
      var b = UI.body, rec = {};
      if (BODY_KEYS.every(function (k) { return blank(b[k]); })) { toast('Enter at least one measurement'); return true; }
      rec.date = b.date; BODY_KEYS.forEach(function (k) { rec[k] = blank(b[k]) ? null : b[k]; }); rec.note = b.note || '';
      DB.body = DB.body.filter(function (x) { return x.date !== b.date; }); DB.body.push(rec); DB.body.sort(function (a, c) { return a.date < c.date ? -1 : 1; });
      save(); UI.body = null; UI.bodyDate = null; toast('Measurements saved for ' + fmtShort(rec.date)); return true;
    },
    'k-type': function (v) { UI.cardio.type = v; },
    'k-step-min': function (v, el) { stepVal(UI.cardio, 'min', +el.dataset.d, 5, 0, 300); },
    'k-step-dist': function (v, el) { stepVal(UI.cardio, 'dist', +el.dataset.d, 0.1, 0, 50); },
    'k-rpe': function (v) { UI.cardio.rpe = UI.cardio.rpe === +v ? null : +v; },
    'k-save': function () {
      var c = UI.cardio, isInt = /Intervals|intervals/.test(c.type);
      if (blank(c.min) || !(c.min > 0)) { toast('Enter the minutes first'); return true; }
      DB.cardio.push({ date: c.date, type: c.type, min: c.min, dist: c.dist || '', hr: c.hr ? +c.hr : '', intervals: isInt ? c.intervals : '', rpe: c.rpe, note: c.note || '' });
      DB.cardio.sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
      var back = UI.cardioFrom; UI.cardio = null; UI.cardioDate = null; UI.cardioFrom = null; UI.screen = null; if (back) UI.tab = back;
      save(); toast('Cardio saved for ' + fmtShort(c.date)); return true;
    }
  };
  ['waist', 'shoulders', 'hips', 'chest', 'armL', 'armR', 'thighL', 'thighR', 'calfL', 'calfR'].forEach(function (k) {
    ACT['b-step-' + k] = function (v, el) { stepVal(UI.body, k, +el.dataset.d, 0.25, 0, 100); };
  });

  root.addEventListener('click', function (e) {
    var el = e.target.closest('[data-a]');
    if (!el || el.disabled) return;
    if (el.dataset.a === 'sheet-close' && e.target.closest('[data-stop]') && el.classList.contains('sheet')) return;
    var fn = ACT[el.dataset.a]; if (!fn) return;
    var handled = fn(el.dataset.v, el);
    if (!handled) render();
  });
  root.addEventListener('input', function (e) {
    var el = e.target; if (el.dataset && el.dataset.f === 'set-note' && DB.active) DB.active.note = el.value; /* no re-render while typing */
  });
  root.addEventListener('change', function (e) {
    var el = e.target, f = el.dataset && el.dataset.f; if (!f) return;
    var v = el.value, n = parseFloat(v);
    if (f === 'restore') { if (el.files && el.files[0]) doRestore(el.files[0]); el.value = ''; return; }
    if (f === 'nutri') {
      if (el.files && el.files[0]) { var rd = new FileReader(); rd.onload = function () { try { UI.nutriMsg = importNutrition(rd.result); } catch (err) { UI.nutriMsg = 'That file doesn\u2019t look like a Cronometer daily nutrition export. It needs Date and Energy (kcal) columns.'; } render(); }; rd.readAsText(el.files[0]); }
      el.value = ''; return;
    }
    if (f === 'c-date' || f === 'b-date' || f === 'k-date' || f === 'cal-go') {
      var okD = /^\d{4}-\d{2}-\d{2}$/.test(v);
      if (okD && f !== 'cal-go' && v > today()) { toast('That date is in the future. Pick today or an earlier day.'); return; }
      if (!okD) { render(); return; }
      if (f === 'c-date') { UI.checkDate = v === today() ? null : v; UI.check = null; }
      else if (f === 'b-date') { UI.bodyDate = v; UI.body = null; }
      else if (f === 'k-date') UI.cardio.date = v;
      else { UI.calDay = v; UI.calMonth = v.slice(0, 7); }
      render(); return;
    }
    if (f === 'w' || f === 'r') { if (!isNaN(n) && n >= 0) { DB.active[f] = f === 'r' ? Math.round(n) : n; save(); } render(); return; }
    if (f.indexOf('c-') === 0) { var k = f.slice(2); if (k === 'note') UI.check.note = v; else if (!v.trim() && k !== 'protein') UI.check[k] = null; else if (!isNaN(n)) { UI.check[k] = n; if (k === 'protein') UI.check._p0 = 1; } render(); return; }
    if (f.indexOf('b-') === 0) { var kb = f.slice(2); if (kb === 'note') UI.body.note = v; else if (!v.trim()) UI.body[kb] = null; else if (!isNaN(n)) UI.body[kb] = n; render(); return; }
    if (f.indexOf('k-') === 0) { var kk = f.slice(2); if (kk === 'note' || kk === 'intervals' || kk === 'hr') UI.cardio[kk] = v; else if (!v.trim()) UI.cardio[kk] = null; else if (!isNaN(n)) UI.cardio[kk] = n; render(); return; }
    if (f === 'set-note') { if (DB.active) { DB.active.note = v; save(); } return; }
    if (f === 'fin-min') { UI.finMin = !v.trim() || isNaN(n) ? null : Math.max(1, Math.min(600, Math.round(n))); render(); return; }
    if (f === 'ds-min') { var sx = DB.sessions.filter(function (x) { return x.id === UI.detail; })[0]; if (sx && !isNaN(n) && n > 0) { sx.min = Math.round(n); sx.endedAt = sx.startedAt + sx.min * 60000; sx.minAdjusted = true; save(); toast('Workout time saved'); } render(); return; }
    if (f === 's-start') { if (/^\d{4}-\d{2}-\d{2}$/.test(v)) { DB.settings.start = v; save(); } render(); return; }
    if (f === 'ob-bw') { var ob = DB.ob; if (!v.trim()) { ob.bw = null; ob.bwErr = null; } else if (isNaN(n) || n <= 0) { ob.bw = null; ob.bwErr = 'Please enter a number, for example 180.'; } else { var lo = ob.unit === 'kg' ? 35 : 75, hi = ob.unit === 'kg' ? 250 : 550; if (n < lo || n > hi) { ob.bw = null; ob.bwErr = 'That looks unusual for ' + ob.unit + '. Check the number and the unit.'; } else { ob.bw = Math.round(n * 10) / 10; ob.bwErr = null; } } save(); render(); return; }
    if (f === 's-hr') { DB.settings.baseHR = isNaN(n) ? null : Math.round(n); save(); render(); return; }
  });
  root.addEventListener('focusin', function (e) { if (e.target.matches && e.target.matches('.stepper input, .pairbox input')) setTimeout(function () { try { e.target.select(); } catch (x) { /* ignore */ } }, 0); });

  /* ---------- install + offline ---------- */
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); UI.installEvt = e; });
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').then(function (reg) {
      var notify = function (w) { if (w && navigator.serviceWorker.controller) { UI.updateReady = w; render(); } };
      if (reg.waiting) notify(reg.waiting);
      reg.addEventListener('updatefound', function () { var w = reg.installing; w && w.addEventListener('statechange', function () { if (w.state === 'installed') notify(w); }); });
      setInterval(function () { reg.update().catch(function () {}); }, 3600000);
    }).catch(function () {});
    var reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () { if (!reloaded) { reloaded = true; location.reload(); } });
  }

  if (DB.active) { UI.screen = null; }
  render();
  window.__wl = { DB: function () { return DB; }, UI: UI, render: render };
})();
