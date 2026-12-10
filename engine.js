/* Plan engine: turns a stored plan (plain data, see plan-sample.js) into the PROGRAM object the app uses.
   Holds the rules that apply to every plan: weekly prescriptions by phase, RIR targets, ramp-up sets, session length
   estimates and demo links. No plan content lives here. */
function buildProgram(src) {
  var plan = JSON.parse(JSON.stringify(src)); /* own copy: defaults and estimates never write back into the stored plan */
  var S = function (o) { o.alts = o.alts || []; o.unit = o.unit || 'lb'; o.step = o.step || 5; o.inc = (o.inc === undefined ? o.step : o.inc); return o; };
  var SESSIONS = plan.SESSIONS.map(function (s) { s.ex = s.ex.map(S); return s; });
  var WARMUP = plan.WARMUP || {};
  var PHASES = plan.PHASES, PHASE_LONG = plan.PHASE_LONG;
  var TRAIN_WKS = plan.TRAIN_WKS, RETEST_KEYS = plan.RETEST_KEYS || [];

  /* Ramp-up sets for one exercise: list of { w, reps, label } from today's working weight w. Re-entry and deload weeks drop the heaviest step. */
  function ramp(ex, w, wk, test) {
    if (!ex.ramp || !(w > 0)) return [];
    var steps = ex.ramp.slice(), easy = (wk <= 2 || wk === 7 || wk === 12) && !test;
    if (easy && steps.length > 2) steps.pop();
    var step = ex.step || 5, min = ex.rampMin || 0, gap = Math.max(step, w * 0.1), out = [], last = -1;
    steps.forEach(function (s) {
      var x = Math.max(min, Math.round(w * s[0] / 100 / step) * step);
      if (x >= w || (last >= 0 && x < last + gap)) return;
      out.push({ w: x, reps: s[1], label: x === 0 || (x === min && ex.rampZero) ? ex.rampZero || '' : '' });
      last = x;
    });
    return out;
  }


  /* Effort text for reps-in-reserve targets: rir = [early sets, last set]. */
  function rirTxt(sets, rir) {
    if (!rir) return '';
    if (rir[0] === rir[1] || sets < 2) return 'RIR ' + rir[1] + ' every set';
    return 'RIR ' + rir[0] + ', last set RIR ' + rir[1];
  }
  /* Target reps in reserve for set number n (1-based) of an exercise in a week, or null. */
  function rirFor(r, n) { if (!r.rir) return null; return n >= r.sets ? r.rir[1] : r.rir[0]; }

  /* Prescription for one exercise in one week. Returns sets, rep range, effort text, RIR targets, note, and whether loads may rise. */
  function rx(ex, wk, sessKey) {
    var p1 = ex.p1, p2 = ex.p2, r;
    var mainish = ex.role === 'main' || ex.role === 'sec';
    var liftRir = ex.role !== 'power' && ex.role !== 'core' && ex.r1;
    if (wk <= 2) {
      if (mainish) r = { sets: 3, lo: 8, hi: 8, rir: [4, 3] };
      else if (ex.role === 'power') r = { sets: 2, lo: p1[1], hi: p1[2], eff: 'Learn the drill, easy speed' };
      else r = { sets: Math.max(2, p1[0] - 1), lo: p1[1], hi: p1[2], rir: liftRir ? [3, 3] : null };
      r.prog = true;
      if (wk === 2 && ex.test) r.note = 'Baseline test: after your sets, work up to a weight you can lift for 5 with 2 reps left (RIR 2). Log it as an extra set.';
      if (wk === 2 && ex.sideTest) r.note = 'Single-side test: same load both sides, reps to 1 in reserve, left first. Log it as an extra set.';
    } else if (wk <= 6) {
      r = { sets: p1[0], lo: p1[1], hi: p1[2], rir: liftRir ? ex.r1 : null, prog: true };
    } else if (wk === 7) {
      if (ex.role === 'main') r = { sets: 2, lo: 5, hi: 5, rir: [4, 4], eff: 'RIR 4 at week-6 load' };
      else if (ex.role === 'power') r = { sets: 2, lo: p1[1], hi: p1[2], eff: 'Easy speed' };
      else r = { sets: Math.ceil(p1[0] / 2), lo: p1[1], hi: p1[2], rir: liftRir ? [3, 3] : null };
      r.prog = false; r.deload = true;
      if (ex.sideTest) r.note = 'Single-side retest: same load both sides, reps to 1 in reserve, left first. Log it as an extra set.';
    } else if (wk <= 11) {
      r = { sets: p2[0], lo: p2[1], hi: p2[2], rir: liftRir ? ex.r2 : null, prog: true };
    } else {
      var retestDay = RETEST_KEYS.indexOf(sessKey) >= 0;
      if (ex.test && retestDay) r = { sets: 1, lo: 5, hi: 5, rir: [2, 2], eff: 'Retest: 5 reps, RIR 2', note: 'Full retest: warm up, then work up to a weight you can lift for 5 with 2 reps left.' };
      else if (ex.role === 'main') r = { sets: 2, lo: 5, hi: 5, rir: [4, 4] };
      else if (ex.role === 'power') r = { sets: 2, lo: p1[1], hi: p1[2], eff: 'Easy speed' };
      else r = { sets: Math.ceil(p1[0] / 2), lo: p1[1], hi: p1[2], rir: liftRir ? [3, 3] : null };
      r.prog = false; r.deload = true;
      if (ex.sideTest) r.note = 'Single-side retest: same load both sides, reps to 1 in reserve, left first. Log it as an extra set.';
    }
    if (ex.speedTest && (wk === 2 || wk === 7 || wk === 12)) r.note = plan.SPEED_TEST_NOTE || '';
    if (!r.eff && ex.effTxt && !(wk <= 2 || wk === 7 || wk === 12)) r.eff = ex.effTxt;
    if (!r.eff) r.eff = r.rir ? rirTxt(r.sets, r.rir) : (ex.role === 'power' ? 'Max speed, stop if reps slow' : 'Controlled');
    return r;
  }


  /* Session length estimate in minutes for one week: [low, high]. Counts the 10-min warm-up, ramp-up sets and primers,
     working sets (both sides of single-side lifts), prescribed rests, supersets and contrast pairs (pair: 1 = done with the
     exercise before it), test extras, and 2–3 min to move and set up between exercises. Low = bottom of the rep range and
     prescribed rests; high = top of the rep range and rests about 25% longer, which is typical once logging and plate changes are counted. */
  function estimate(sessKey, wk) {
    var sess = SESSIONS.filter(function (x) { return x.key === sessKey; })[0];
    if (!sess) return null;
    var easy = wk <= 2 || wk === 7 || wk === 12;
    function one(hi) {
      var t = 10 * 60, k = hi ? 1.25 : 1, prev = null;
      sess.ex.forEach(function (ex) {
        var r = rx(ex, wk, sessKey), reps = hi ? r.hi : r.lo;
        var work = ex.dist ? 35 : (ex.role === 'power' ? 8 + reps * 3 : 12 + reps * 4); /* seconds per set, one side */
        var sides = ex.uni ? 2 : 1, perSide = ex.uni && /per side/.test(ex.restTxt || '');
        var setT = perSide ? 2 * work + ex.rest * k : sides * work + (sides - 1) * 15;
        if (ex.pair && prev) {
          var within = prev.rest <= 30 ? prev.rest : 20;
          t += r.sets * (setT + within) + (r.sets - 1) * (ex.rest * k - prev.rest * k);
          /* the first exercise's between-set rest is replaced by the pair's round rest */
        } else {
          t += (hi ? 180 : 120);
          if (ex.ramp) {
            var n = ex.ramp.length; if (easy && n > 2 && !(ex.test && (wk === 2 || wk === 12))) n -= 1;
            t += n * (25 + 45 * k) + (hi ? 30 : 0);
          } else if (ex.warmTxt) t += hi ? 120 : 60;
          t += r.sets * setT + (r.sets - 1) * ex.rest * k;
        }
        if (r.note) t += ex.test ? (hi ? 480 : 300) : (hi ? 240 : 150);
        prev = ex;
      });
      return Math.round(t / 60 / 5) * 5;
    }
    return [one(false), one(true)];
  }
  function rangeTxt(e) { return e ? (e[0] === e[1] ? e[0] : e[0] + '–' + e[1]) + ' min' : ''; }
  function estTxt(sessKey, wk) { return rangeTxt(estimate(sessKey, wk)); }
  /* Range over a list of weeks, e.g. the training weeks 3–6 and 8–11. */
  function estSpan(sessKey, wks) {
    var e = wks.map(function (w) { return estimate(sessKey, w); });
    return rangeTxt([Math.min.apply(null, e.map(function (x) { return x[0]; })), Math.max.apply(null, e.map(function (x) { return x[1]; }))]);
  }
  SESSIONS.forEach(function (x) { x.mins = estSpan(x.key, TRAIN_WKS); }); /* Today shows the current week's estimate */

  /* Guide lines can carry session length estimates: {est:LA:train} (training weeks) or {est:LA:1,2} (listed weeks). */
  var GUIDE = (plan.GUIDE || []).map(function (g) {
    return { id: g.id, title: g.title, lines: g.lines.map(function (l) {
      return l.replace(/\{est:(\w+):([^}]+)\}/g, function (m, k, w) { return estSpan(k, w === 'train' ? TRAIN_WKS : w.split(',').map(Number)); });
    }) };
  });

  /* Short demo clip per exercise (DEMO maps names to page slugs under DEMO_BASE). Exercises not listed fall back to a YouTube search. */
  var MW = plan.DEMO_BASE || '', DEMO = plan.DEMO || {};
  function base(n) { return String(n || '').replace(/\s*\([^)]*\)/g, '').trim(); }
  function demo(name) {
    var n = String(name || ''), b = base(n), slug = DEMO[n] || DEMO[b];
    if (!slug) Object.keys(DEMO).forEach(function (k) { if (!slug && base(k) === b) slug = DEMO[k]; });
    if (slug) return { url: MW + slug, src: 'MuscleWiki' };
    var q = b.replace(/[\u2018\u2019]/g, "'");
    return { url: 'https://www.youtube.com/results?search_query=' + encodeURIComponent(q + ' exercise form short'), src: 'YouTube search' };
  }


  return { META: plan.META || {}, ORDER: plan.ORDER, NUTRITION: plan.NUTRITION, SESSIONS: SESSIONS, PHASES: PHASES, PHASE_LONG: PHASE_LONG, rx: rx, rirFor: rirFor, estimate: estimate, estTxt: estTxt, WARMUP: WARMUP, ramp: ramp, CALENDAR_DAY: plan.CALENDAR_DAY, INTERVALS: plan.INTERVALS, FRIDAY: plan.FRIDAY, GUIDE: GUIDE, demo: demo, WEEKS: plan.WEEKS || 12,
    MEASURE_DAYS: plan.MEASURE_DAYS || 28, GUIDE_URL: plan.GUIDE_URL || '' };
}
