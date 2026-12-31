'use strict';

/* ------------------------------------------------------------------ *
 * Constants + tiny helpers
 * ------------------------------------------------------------------ */
const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const TABS = ['summary', 'activity', 'sleep', 'heart', 'vitals', 'insights', 'log', 'data', 'browse'];
const RANGES = { '7': 7, '14': 14, '30': 30, '90': 90, 'all': 0 };
const STAGE_COLORS = { Deep: '#3634a3', Core: '#0a84ff', REM: '#64d2ff', Awake: '#ff9f0a', InBed: '#8e8e93', Asleep: '#5e5ce6' };
const STAGE_ORDER = ['Deep', 'Core', 'REM', 'Asleep', 'Awake', 'InBed'];
const MOOD = [
  { emo: '😞', label: 'Very low' }, { emo: '😕', label: 'Low' }, { emo: '😐', label: 'Okay' },
  { emo: '🙂', label: 'Good' }, { emo: '😄', label: 'Great' }
];
const ENERGY = [
  { emo: '🪫', label: 'Drained' }, { emo: '😴', label: 'Low' }, { emo: '🙂', label: 'Okay' },
  { emo: '⚡', label: 'Good' }, { emo: '🔥', label: 'High' }
];
const STRESS = [
  { emo: '😌', label: 'Calm' }, { emo: '🙂', label: 'Mild' }, { emo: '😐', label: 'Medium' },
  { emo: '😣', label: 'High' }, { emo: '😵', label: 'Max' }
];

const STATE = {
  tab: 'summary',
  range: '30',
  metric: 'steps',
  day: null,
  heartDay: null,
  sleepNight: null,
  data: null,
  offline: false,
  installPrompt: null,
  loading: true,
  error: null,
};

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function svgUse(id) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${id}"/></svg>`;
}
function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
function avg(arr) {
  const a = arr.filter(v => v != null && !Number.isNaN(v));
  return a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
}
function sum(arr) { return arr.reduce((s, v) => s + v, 0); }
function median(arr) {
  const a = arr.filter(v => v != null).slice().sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}
function addDaysISO(iso, delta) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}
function daysBetween(a, b) {
  return Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 86400000);
}
function daysFor(n, endISO) {
  const end = endISO || STATE.data.today;
  const out = [];
  for (let i = n - 1; i >= 0; i--) out.push(addDaysISO(end, -i));
  return out;
}
function fmtDay(iso, opts = {}) {
  if (!iso) return '—';
  const d = new Date(iso + 'T12:00:00Z');
  const o = { timeZone: 'UTC', month: 'short', day: 'numeric' };
  if (opts.weekday) o.weekday = opts.weekday;
  if (opts.year) o.year = 'numeric';
  return d.toLocaleDateString('en-US', o);
}
function fmtDayShort(iso) {
  if (!iso) return '';
  return new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'numeric', day: 'numeric' });
}
function fmtFullDate(iso) {
  return new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}
function fmtTime(ts) {
  if (ts == null) return '—';
  return new Date(ts * 1000).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
}
function fmtStamp(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
function fmtDur(min) {
  if (min == null || Number.isNaN(min)) return '—';
  let m = Math.round(Math.max(0, min));
  const h = Math.floor(m / 60);
  m = m % 60;
  if (h === 0) return `${m}m`;
  return `${h}h\u00a0${String(m).padStart(2, '0')}m`;
}
function fmtNum(v, dec = 0) {
  if (v == null || Number.isNaN(Number(v))) return '—';
  return Number(v).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}
function fmtAgo(sec) {
  if (sec == null) return 'not yet';
  if (sec < 90) return 'just now';
  if (sec < 3600) return `${Math.round(sec / 60)}m ago`;
  if (sec < 86400) return `${Math.round(sec / 3600)}h ago`;
  return `${Math.round(sec / 86400)}d ago`;
}
function fmtClock(mins) {
  let m = ((Math.round(mins) % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60);
  const mm = m % 60;
  const ampm = h24 >= 12 ? 'PM' : 'AM';
  let h12 = h24 % 12;
  if (h12 === 0) h12 = 12;
  return `${h12}:${String(mm).padStart(2, '0')} ${ampm}`;
}
function clockMinutes(ts) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(ts * 1000));
  let h = Number(parts.find(p => p.type === 'hour')?.value || 0) % 24;
  const m = Number(parts.find(p => p.type === 'minute')?.value || 0);
  let mins = h * 60 + m;
  if (mins < 12 * 60) mins += 1440;
  return mins;
}
function currentHourCT() {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hour12: false }).formatToParts(new Date());
  return Number(parts.find(p => p.type === 'hour')?.value || 12) % 24;
}
function stepsByHour(rows, day) {
  const hours = Array(24).fill(0);
  if (!rows || !rows.length) return [];
  const base = new Date(day + 'T00:00:00');
  const y = base.getFullYear(), mo = base.getMonth(), da = base.getDate();
  for (const r of rows) {
    const v = Number(r[2]) || 0;
    if (!(v > 0)) continue;
    const s = Number(r[0]), e = Math.max(Number(r[1]), s + 1);
    const span = e - s;
    for (let h = 0; h < 24; h++) {
      const hs = new Date(y, mo, da, h, 0, 0).getTime() / 1000;
      const he = new Date(y, mo, da, h + 1, 0, 0).getTime() / 1000;
      const overlap = Math.max(0, Math.min(e, he) - Math.max(s, hs));
      if (overlap > 0) hours[h] += v * overlap / span;
    }
  }
  return hours.map((v, h) => ({ hour: h, v })).filter(x => x.v >= 0.5);
}
function hourLabel(h) { return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`; }
function compactNum(v) {
  const a = Math.abs(v);
  if (a >= 1000000) return (v / 1000000).toFixed(a >= 10000000 ? 0 : 1).replace(/\.0$/, '') + 'M';
  if (a >= 1000) return (v / 1000).toFixed(a >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'k';
  if (a > 0 && a < 10) return Number(v.toFixed(1)).toString();
  return String(Math.round(v));
}
function greetingWord() {
  const h = currentHourCT();
  if (h < 5) return 'Good night';
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}
function settingNum(key, fallback) {
  const v = Number(STATE.data?.settings?.[key]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}
function settingStr(key, fallback = '') {
  const v = STATE.data?.settings?.[key];
  return v == null || v === '' ? fallback : String(v);
}
function rangeDays() {
  if (STATE.range === 'all') {
    const first = STATE.data.first_date || STATE.data.today;
    return Math.max(7, Math.min(730, daysBetween(first, STATE.data.today) + 1));
  }
  return RANGES[STATE.range] || 30;
}
function notification(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), 2300);
}

/* ------------------------------------------------------------------ *
 * Data access
 * ------------------------------------------------------------------ */
function dailyRec(metric, date) { return STATE.data?.daily?.[metric]?.[date] || null; }
function dailyVal(metric, date) { const r = dailyRec(metric, date); return r && r.v != null ? r.v : null; }
function rawFor(metric, day) {
  return (STATE.data?.raw?.[metric] || []).filter(r => r[4] === day).sort((a, b) => a[0] - b[0]);
}
function sleepRec(date) { return STATE.data?.daily?.sleep?.[date] || null; }
function sleepDates() { return Object.keys(STATE.data?.daily?.sleep || {}).sort(); }
function latestSleep() {
  const dates = sleepDates();
  if (!dates.length) return null;
  const date = dates[dates.length - 1];
  return { date, rec: sleepRec(date) };
}
function latestDateWith(metric) {
  let found = null;
  const dd = STATE.data?.daily?.[metric] || {};
  for (const [date, rec] of Object.entries(dd)) {
    const v = metric === 'sleep' ? rec?.asleepMin : rec?.v;
    if (v != null && (!found || date > found)) found = date;
  }
  return found;
}
function latestMetric(metric) {
  const date = latestDateWith(metric);
  if (!date) return null;
  const rec = dailyRec(metric, date);
  return { date, v: rec?.v, rec };
}
function dailySeries(metric, days, endISO) {
  const end = endISO || STATE.data.today;
  return daysFor(days, end).map(date => {
    const rec = dailyRec(metric, date);
    return { date, v: rec && rec.v != null ? rec.v : null, rec: rec || null };
  });
}
function sleepSeries(days, endISO) {
  const end = endISO || STATE.data.today;
  return daysFor(days, end).map(date => ({ date, rec: sleepRec(date) }));
}
function windowValues(metric, n, endISO) {
  const out = [];
  for (const date of daysFor(n, endISO)) {
    let v = null;
    if (metric === 'sleep') {
      const r = dailyRec('sleep', date);
      v = r ? r.asleepMin : null;
    } else {
      v = dailyVal(metric, date);
    }
    if (v != null) out.push(v);
  }
  return out;
}
function stageTotals(rec) {
  if (!rec || !rec.stages) return [];
  return STAGE_ORDER.filter(s => (rec.stages[s] || 0) > 0).map(s => ({
    stage: s, min: rec.stages[s], color: STAGE_COLORS[s] || '#8e8e93',
  }));
}
function sleepScore(rec) {
  if (!rec) return null;
  const goal = settingNum('sleepGoalMin', 420);
  const dur = clamp(rec.asleepMin / goal * 100, 0, 105);
  const eff = rec.efficiency != null ? clamp((rec.efficiency - 55) / 40 * 100, 0, 100) : 70;
  return Math.round(clamp(dur * 0.72 + eff * 0.28, 0, 100));
}
function scoreColor(score) {
  if (score == null) return '#8e8e93';
  if (score >= 80) return '#30d158';
  if (score >= 60) return '#ff9f0a';
  return '#ff375f';
}
function bedsideStats(items) {
  if (!items.length) return null;
  const rel = items.map(x => {
    const mins = clockMinutes(x.rec.bed);
    return ((mins - 1080) % 1440 + 1440) % 1440;
  });
  const m = avg(rel);
  const sd = Math.sqrt(avg(rel.map(v => (v - m) ** 2)));
  const clock = ((m + 1080) % 1440 + 1440) % 1440;
  return { minutes: clock, label: fmtClock(clock), sd: Math.round(sd) };
}
function sleepStats(items) {
  const arr = items.filter(x => x.rec);
  if (!arr.length) return null;
  const best = arr.reduce((a, b) => (b.rec.asleepMin > a.rec.asleepMin ? b : a), arr[0]);
  return {
    count: arr.length,
    avgAsleep: avg(arr.map(x => x.rec.asleepMin)),
    avgEfficiency: avg(arr.filter(x => x.rec.efficiency != null).map(x => x.rec.efficiency)),
    bed: bedsideStats(arr),
    best,
    latest: arr[arr.length - 1],
  };
}
function readinessModel() {
  const parts = [];
  const goals = {
    sleep: settingNum('sleepGoalMin', 420),
    steps: settingNum('stepsGoal', 8000),
    active: settingNum('activeGoal', 500),
  };
  const sl = latestSleep();
  if (sl) {
    const rec = sl.rec;
    const dur = clamp(rec.asleepMin / goals.sleep * 100, 0, 105);
    const eff = rec.efficiency != null ? clamp((rec.efficiency - 55) / 40 * 100, 0, 100) : 70;
    parts.push({
      key: 'sleep', label: 'Sleep', icon: 'sleep', color: '#5e5ce6', weight: 40,
      score: Math.round(clamp(dur * 0.72 + eff * 0.28, 0, 100)),
      detail: `${fmtDur(rec.asleepMin)} vs ${fmtDur(goals.sleep)} goal${rec.efficiency != null ? ` · ${rec.efficiency}% efficiency` : ''}`,
    });
  }
  const hrDays = Object.keys(STATE.data.daily.heart_rate || {}).filter(dt => dailyRec('heart_rate', dt)).sort();
  const hrDay = hrDays.length ? hrDays[hrDays.length - 1] : null;
  const hrRec = hrDay ? dailyRec('heart_rate', hrDay) : null;
  if (hrRec && hrRec.v != null) {
    const prior = hrDays.filter(dt => dt < hrDay).slice(-30).map(dt => dailyVal('heart_rate', dt)).filter(v => v != null);
    const base = avg(prior) || hrRec.v;
    const score = base ? clamp(50 + (base - hrRec.v) / base * 450, 0, 100) : 60;
    parts.push({
      key: 'hr', label: 'Avg HR', icon: 'heart', color: '#ff375f', weight: 20,
      score: Math.round(score),
      detail: `${Math.round(hrRec.v)} bpm vs ${Math.round(base)} bpm baseline`,
    });
  }
  const yesterday = addDaysISO(STATE.data.today, -1);
  const stepsY = dailyVal('steps', yesterday);
  if (stepsY != null) {
    const score = clamp(stepsY / goals.steps * 100, 0, 100);
    parts.push({
      key: 'steps', label: 'Steps', icon: 'steps', color: '#ff9500', weight: 15,
      score: Math.round(score),
      detail: `Yesterday: ${fmtNum(Math.round(stepsY))} of ${fmtNum(goals.steps)} goal`,
    });
  }
  const totalW = sum(parts.map(p => p.weight));
  const score = totalW ? Math.round(sum(parts.map(p => p.score * p.weight)) / totalW) : null;
  return { score, parts, totalW };
}

/* ------------------------------------------------------------------ *
 * Charts (all inline SVG, responsive via container width + re-render)
 * ------------------------------------------------------------------ */
function niceNum(range, round) {
  const exp = Math.floor(Math.log10(Math.max(range, 1e-9)));
  const f = range / Math.pow(10, exp);
  let nf;
  if (round) nf = f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10;
  else nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
  return nf * Math.pow(10, exp);
}
function niceScale(min, max, ticks = 4) {
  if (min === max) {
    if (min === 0) { min = 0; max = 1; } else { const pad = Math.abs(min) * 0.1 || 1; min -= pad; max += pad; }
  }
  const range = niceNum(max - min, false);
  const step = niceNum(range / Math.max(1, ticks - 1), true);
  return { min: Math.floor(min / step) * step, max: Math.ceil(max / step) * step, step };
}
function showTip(text, x, y) {
  const t = $('#tooltip');
  t.textContent = text;
  t.hidden = false;
  const r = t.getBoundingClientRect();
  let left = clamp(x - r.width / 2, 8, window.innerWidth - r.width - 8);
  let top = y - r.height - 12;
  if (top < 8) top = y + 16;
  t.style.left = left + 'px';
  t.style.top = top + 'px';
}
function hideTip() { const t = $('#tooltip'); if (t) t.hidden = true; }
function bindTips(root = document) {
  $$('[data-tip]', root).forEach(el => {
    if (el.dataset.tipBound) return;
    el.dataset.tipBound = '1';
    el.addEventListener('mouseenter', e => showTip(el.dataset.tip, e.clientX, e.clientY));
    el.addEventListener('mousemove', e => showTip(el.dataset.tip, e.clientX, e.clientY));
    el.addEventListener('mouseleave', hideTip);
    el.addEventListener('touchstart', e => { if (e.touches[0]) showTip(el.dataset.tip, e.touches[0].clientX, e.touches[0].clientY - 10); }, { passive: true });
    el.addEventListener('touchend', () => setTimeout(hideTip, 1200), { passive: true });
  });
}
function sparkline(values, color, w = 104, h = 40) {
  const pts = values.map((v, i) => ({ v, i })).filter(p => p.v != null);
  if (pts.length < 2) return `<span class="tiny">No trend yet</span>`;
  const ys = pts.map(p => p.v);
  let mn = Math.min(...ys), mx = Math.max(...ys);
  if (mn === mx) { mn -= 1; mx += 1; }
  const pad = (mx - mn) * 0.15;
  mn -= pad; mx += pad;
  const X = p => (values.length <= 1 ? w / 2 : (p.i / (values.length - 1)) * w);
  const Y = p => h - ((p.v - mn) / (mx - mn)) * h;
  let d = '';
  let prev = null;
  for (const p of pts) {
    d += `${prev !== null && p.i === prev + 1 ? 'L' : 'M'}${X(p).toFixed(1)} ${Y(p).toFixed(1)} `;
    prev = p.i;
  }
  const area = `${d}L${X(pts[pts.length - 1]).toFixed(1)} ${h} L${X(pts[0]).toFixed(1)} ${h} Z`;
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="${area}" fill="${color}" opacity=".13"/><path d="${d.trim()}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
function ringSVG(pct, color, size = 126, stroke = 11) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = clamp(pct || 0, 0, 1);
  const off = c * (1 - p);
  const cx = size / 2;
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="var(--ring-bg)" stroke-width="${stroke}"/><circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${off.toFixed(2)}" transform="rotate(-90 ${cx} ${cx})"/></svg>`;
}
function activityRingsSVG(rows, size = 138) {
  const cx = size / 2, stroke = 10;
  let svg = `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="Activity rings">`;
  rows.forEach((row, i) => {
    const r = size / 2 - 8 - i * (stroke + 4);
    if (r <= 4) return;
    const c = 2 * Math.PI * r;
    const p = clamp(row.p || 0, 0, 1);
    svg += `<circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="var(--ring-bg)" stroke-width="${stroke}"/>`;
    if (p > 0) svg += `<circle cx="${cx}" cy="${cx}" r="${r}" fill="none" stroke="${row.color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - p)).toFixed(1)}" transform="rotate(-90 ${cx} ${cx})"/>`;
  });
  svg += '</svg>';
  return svg;
}
function emptyChartHTML(opts) {
  return `<div class="chart-empty"><b>${esc(opts?.title || 'No data yet')}</b>${esc(opts?.text || 'Nothing has synced for this range.')}</div>`;
}
function tickFmt(v, step) {
  const a = Math.abs(step);
  if (a >= 5) return compactNum(v);
  if (a >= 1) return Number(v.toFixed(a % 1 === 0 ? 0 : 1)).toString();
  if (a >= 0.1) return Number(v.toFixed(1)).toString();
  return Number(v.toFixed(2)).toString();
}
function xLabelIndices(n, pw) {
  if (n <= 0) return [];
  if (n === 1) return [0];
  const maxLabels = Math.max(2, Math.min(6, Math.floor((pw || 500) / 64)));
  const step = Math.max(1, Math.ceil((n - 1) / (maxLabels - 1)));
  const idx = new Set([0, n - 1]);
  for (let i = step; i < n - 1; i += step) idx.add(i);
  return Array.from(idx).sort((a, b) => a - b);
}

function drawBarChart(el, opts) {
  if (!el) return;
  const values = opts.values || [];
  const nonNull = values.filter(v => v.v != null);
  if (!nonNull.length) { el.innerHTML = emptyChartHTML(opts.empty); return; }
  const w = Math.max(240, el.clientWidth || 600), h = opts.height || 190;
  const m = { l: 40, r: 8, t: 14, b: 24 };
  const pw = Math.max(60, w - m.l - m.r), ph = h - m.t - m.b;
  let maxV = Math.max(...nonNull.map(x => x.v), opts.goal || 0, 0);
  if (maxV <= 0) maxV = 1;
  const yMax = niceScale(0, maxV * 1.06, 4).max || 1;
  const y = v => m.t + ph - (clamp(v, 0, yMax) / yMax) * ph;
  const slot = pw / values.length;
  const bw = Math.max(2, Math.min(28, slot * 0.62));
  const fmt = opts.formatter || (v => fmtNum(v, 0));
  const xLab = opts.xLabel || (d => fmtDayShort(d));
  let svg = `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:auto" role="img" aria-label="${esc(opts.aria || 'Bar chart')}">`;
  for (let i = 0; i < 4; i++) {
    const val = yMax * i / 3;
    const yy = y(val);
    svg += `<line class="grid-line" x1="${m.l}" y1="${yy.toFixed(1)}" x2="${w - m.r}" y2="${yy.toFixed(1)}"/>`;
    svg += `<text x="${m.l - 7}" y="${(yy + 3.5).toFixed(1)}" text-anchor="end">${esc(tickFmt(val, yMax / 3))}</text>`;
  }
  const hasSel = !!opts.selected;
  values.forEach((item, i) => {
    const cx = m.l + slot * (i + 0.5);
    if (item.v != null) {
      const top = y(item.v), y0 = y(0);
      const bh = Math.max(1, y0 - top);
      const x = cx - bw / 2;
      const rr = Math.min(4, bw / 2, bh / 2);
      const op = hasSel ? (opts.selected === item.date ? 1 : 0.42) : 0.9;
      if (bh < rr * 2) {
        svg += `<rect x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="1" fill="${opts.color}" opacity="${op}"/>`;
      } else {
        svg += `<path d="M${x.toFixed(1)} ${y0.toFixed(1)} V${(top + rr).toFixed(1)} Q${x.toFixed(1)} ${top.toFixed(1)} ${(x + rr).toFixed(1)} ${top.toFixed(1)} H${(x + bw - rr).toFixed(1)} Q${(x + bw).toFixed(1)} ${top.toFixed(1)} ${(x + bw).toFixed(1)} ${(top + rr).toFixed(1)} V${y0.toFixed(1)} Z" fill="${opts.color}" opacity="${op}"/>`;
      }
    }
    if (item.v != null) {
      const tip = opts.tooltip ? opts.tooltip(item) : `${fmtDay(item.date, { weekday: 'short' })}: ${fmt(v)}`;
      svg += `<rect x="${(m.l + slot * i).toFixed(1)}" y="${m.t}" width="${slot.toFixed(1)}" height="${ph}" fill="transparent" data-tip="${esc(tip)}" data-date="${item.date}" style="cursor:${opts.onSelect ? 'pointer' : 'default'}" aria-label="${esc(tip)}"/>`;
    }
  });
  if (opts.goal != null && opts.goal <= yMax) {
    const gy = y(opts.goal);
    svg += `<line x1="${m.l}" y1="${gy.toFixed(1)}" x2="${w - m.r}" y2="${gy.toFixed(1)}" stroke="var(--sec)" stroke-width="1.2" stroke-dasharray="4 4" opacity=".75"/>`;
    svg += `<text class="goal-label" x="${w - m.r}" y="${(gy - 4).toFixed(1)}" text-anchor="end">${esc(opts.goalLabel || 'Goal ' + fmt(opts.goal))}</text>`;
  }
  xLabelIndices(values.length, pw).forEach(i => {
    const isFirst = i === 0, isLast = i === values.length - 1;
    const cx = m.l + slot * (i + 0.5);
    const anchor = isFirst ? 'start' : isLast ? 'end' : 'middle';
    svg += `<text x="${cx.toFixed(1)}" y="${h - 6}" text-anchor="${anchor}">${esc(xLab(values[i].date))}</text>`;
  });
  svg += '</svg>';
  el.innerHTML = svg;
  bindTips(el);
  if (opts.onSelect) {
    $$('[data-date]', el).forEach(rect => rect.addEventListener('click', () => opts.onSelect(rect.dataset.date)));
  }
}

function drawLineChart(el, opts) {
  if (!el) return;
  const values = opts.values || [];
  const pts = values.map((x, i) => ({ ...x, i })).filter(x => x.v != null);
  if (!pts.length) { el.innerHTML = emptyChartHTML(opts.empty); return; }
  const w = Math.max(240, el.clientWidth || 600), h = opts.height || 190;
  const m = { l: 40, r: 10, t: 14, b: 24 };
  const pw = Math.max(60, w - m.l - m.r), ph = h - m.t - m.b;
  let minV = Math.min(...pts.map(p => p.v)), maxV = Math.max(...pts.map(p => p.v));
  if (opts.goal != null) { minV = Math.min(minV, opts.goal); maxV = Math.max(maxV, opts.goal); }
  if (opts.zero) minV = 0;
  if (minV === maxV) { const d = Math.abs(minV) * 0.1 || 1; minV -= d; maxV += d; }
  const pad = (maxV - minV) * 0.1;
  if (!opts.zero) minV -= pad;
  maxV += pad;
  if (opts.nonNegative !== false && minV < 0) minV = 0;
  const sc = niceScale(minV, maxV, 4);
  const yMin = opts.zero ? 0 : sc.min, yMax = sc.max;
  const X = p => (values.length <= 1 ? m.l + pw / 2 : m.l + (p.i / (values.length - 1)) * pw);
  const Y = v => m.t + ph - ((clamp(v, yMin, yMax) - yMin) / (yMax - yMin)) * ph;
  const fmt = opts.formatter || (v => fmtNum(v, 0));
  let svg = `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:auto" role="img" aria-label="${esc(opts.aria || 'Line chart')}">`;
  for (let i = 0; i < 4; i++) {
    const val = yMin + (yMax - yMin) * i / 3;
    const yy = Y(val);
    svg += `<line class="grid-line" x1="${m.l}" y1="${yy.toFixed(1)}" x2="${w - m.r}" y2="${yy.toFixed(1)}"/>`;
    svg += `<text x="${m.l - 7}" y="${(yy + 3.5).toFixed(1)}" text-anchor="end">${esc(tickFmt(val, (yMax - yMin) / 3))}</text>`;
  }
  if (opts.goal != null && opts.goal >= yMin && opts.goal <= yMax) {
    const gy = Y(opts.goal);
    svg += `<line x1="${m.l}" y1="${gy.toFixed(1)}" x2="${w - m.r}" y2="${gy.toFixed(1)}" stroke="var(--sec)" stroke-width="1.2" stroke-dasharray="4 4" opacity=".7"/>`;
    svg += `<text class="goal-label" x="${w - m.r}" y="${(gy - 4).toFixed(1)}" text-anchor="end">${esc(opts.goalLabel || 'Goal ' + fmt(opts.goal))}</text>`;
  }
  const segments = [];
  if (opts.connectGaps) {
    if (pts.length) segments.push(pts);
  } else {
    let cur = [];
    values.forEach((x, i) => {
      if (x.v == null) {
        if (cur.length) { segments.push(cur); cur = []; }
      } else cur.push({ ...x, i });
    });
    if (cur.length) segments.push(cur);
  }
  const baseY = Y(Math.max(yMin, 0));
  segments.forEach(seg => {
    if (!seg.length) return;
    if (seg.length > 1) {
      const d = seg.map((p, k) => `${k ? 'L' : 'M'}${X(p).toFixed(1)} ${Y(p.v).toFixed(1)}`).join(' ');
      const area = `${d} L${X(seg[seg.length - 1]).toFixed(1)} ${baseY.toFixed(1)} L${X(seg[0]).toFixed(1)} ${baseY.toFixed(1)} Z`;
      svg += `<path d="${area}" fill="${opts.color}" opacity=".11"/>`;
      svg += `<path d="${d}" fill="none" stroke="${opts.color}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
    }
  });
  pts.forEach(p => {
    const tip = opts.tooltip ? opts.tooltip(p) : `${fmtDay(p.date, { weekday: 'short' })}: ${fmt(p.v)}`;
    if (pts.length <= 45) {
      svg += `<circle cx="${X(p).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="2.6" fill="${opts.color}" stroke="var(--card)" stroke-width="1.2"/>`;
    }
    svg += `<circle cx="${X(p).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="9" fill="transparent" data-tip="${esc(tip)}"/>`;
  });
  xLabelIndices(values.length, pw).forEach(i => {
    const isFirst = i === 0, isLast = i === values.length - 1;
    const cx = m.l + (values.length <= 1 ? pw / 2 : (i / (values.length - 1)) * pw);
    const anchor = isFirst ? 'start' : isLast ? 'end' : 'middle';
    svg += `<text x="${cx.toFixed(1)}" y="${h - 6}" text-anchor="${anchor}">${esc((opts.xLabel || fmtDayShort)(values[i].date))}</text>`;
  });
  svg += '</svg>';
  el.innerHTML = svg;
  bindTips(el);
}

function drawTimeSeries(el, samples, opts) {
  if (!el) return;
  if (!samples || !samples.length) { el.innerHTML = emptyChartHTML(opts.empty); return; }
  const w = Math.max(240, el.clientWidth || 600), h = opts.height || 200;
  const m = { l: 40, r: 10, t: 14, b: 24 };
  const pw = Math.max(60, w - m.l - m.r), ph = h - m.t - m.b;
  const t0 = samples[0].t, t1 = samples[samples.length - 1].t;
  const span = Math.max(1, t1 - t0);
  const vs = samples.map(s => s.v);
  let minV = Math.min(...vs), maxV = Math.max(...vs);
  if (minV === maxV) { minV -= 5; maxV += 5; }
  const pad = (maxV - minV) * 0.12;
  minV = Math.max(0, minV - pad); maxV += pad;
  const sc = niceScale(minV, maxV, 4);
  const yMin = sc.min, yMax = sc.max;
  const X = s => m.l + ((s.t - t0) / span) * pw;
  const Y = v => m.t + ph - ((v - yMin) / (yMax - yMin)) * ph;
  let svg = `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:auto" role="img" aria-label="${esc(opts.aria || 'Time series')}">`;
  for (let i = 0; i < 4; i++) {
    const val = yMin + (yMax - yMin) * i / 3;
    const yy = Y(val);
    svg += `<line class="grid-line" x1="${m.l}" y1="${yy.toFixed(1)}" x2="${w - m.r}" y2="${yy.toFixed(1)}"/>`;
    svg += `<text x="${m.l - 7}" y="${(yy + 3.5).toFixed(1)}" text-anchor="end">${esc(tickFmt(val, (yMax - yMin) / 3))}</text>`;
  }
  const d = samples.map((s, i) => `${i ? 'L' : 'M'}${X(s).toFixed(1)} ${Y(s.v).toFixed(1)}`).join(' ');
  const baseY = Y(yMin);
  const area = `${d} L${X(samples[samples.length - 1]).toFixed(1)} ${baseY.toFixed(1)} L${X(samples[0]).toFixed(1)} ${baseY.toFixed(1)} Z`;
  svg += `<path d="${area}" fill="${opts.color}" opacity=".11"/>`;
  svg += `<path d="${d}" fill="none" stroke="${opts.color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`;
  samples.forEach(s => {
    const tip = `${fmtDay(s.day, { weekday: 'short' })} ${fmtTime(s.t)} · ${Math.round(s.v)} bpm`;
    if (samples.length <= 60) svg += `<circle cx="${X(s).toFixed(1)}" cy="${Y(s.v).toFixed(1)}" r="2.4" fill="${opts.color}" stroke="var(--card)" stroke-width="1.1"/>`;
    svg += `<circle cx="${X(s).toFixed(1)}" cy="${Y(s.v).toFixed(1)}" r="8" fill="transparent" data-tip="${esc(tip)}"/>`;
  });
  for (let k = 0; k < 4; k++) {
    const t = t0 + span * k / 3;
    const x = m.l + (k / 3) * pw;
    const anchor = k === 0 ? 'start' : k === 3 ? 'end' : 'middle';
    svg += `<text x="${x.toFixed(1)}" y="${h - 6}" text-anchor="${anchor}">${esc(fmtTime(t))}</text>`;
  }
  svg += '</svg>';
  el.innerHTML = svg;
  bindTips(el);
}

function drawHypnogram(el, rec) {
  if (!el) return;
  if (!rec || !rec.blocks || !rec.blocks.length) {
    el.innerHTML = emptyChartHTML({ title: 'No sleep blocks', text: 'Stages will appear here once a device records them.' });
    return;
  }
  const w = Math.max(240, el.clientWidth || 600), h = 132;
  const m = { l: 44, r: 8, t: 8, b: 22 };
  const pw = Math.max(60, w - m.l - m.r), ph = h - m.t - m.b;
  const t0 = rec.bed, t1 = rec.wake, span = Math.max(1, t1 - t0);
  const lanes = [['Awake', 0], ['REM', 1], ['Core', 2], ['Deep', 3]];
  const laneH = ph / lanes.length;
  const bh = Math.max(6, Math.min(16, laneH - 7));
  let svg = `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:auto" role="img" aria-label="Sleep stages through the night">`;
  lanes.forEach(([name, idx]) => {
    const y = m.t + laneH * idx + laneH / 2;
    svg += `<line x1="${m.l}" y1="${y.toFixed(1)}" x2="${w - m.r}" y2="${y.toFixed(1)}" stroke="var(--sep2)" stroke-width="1"/>`;
    svg += `<text x="${m.l - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end">${name}</text>`;
  });
  rec.blocks.forEach(([s, e, stage]) => {
    const lane = stage === 'Awake' ? 0 : stage === 'REM' ? 1 : stage === 'Deep' ? 3 : 2;
    const x1 = m.l + ((s - t0) / span) * pw;
    const x2 = m.l + ((e - t0) / span) * pw;
    const bw = Math.max(1.2, x2 - x1);
    const y = m.t + laneH * lane + (laneH - bh) / 2;
    const tip = `${stage} · ${fmtTime(s)}–${fmtTime(e)} (${fmtDur((e - s) / 60)})`;
    svg += `<rect x="${x1.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh}" rx="2.5" fill="${STAGE_COLORS[stage] || '#8e8e93'}" data-tip="${esc(tip)}"/>`;
  });
  for (let k = 0; k < 4; k++) {
    const t = t0 + span * k / 3;
    const x = m.l + (k / 3) * pw;
    const anchor = k === 0 ? 'start' : k === 3 ? 'end' : 'middle';
    svg += `<text x="${x.toFixed(1)}" y="${h - 5}" text-anchor="${anchor}">${esc(fmtTime(t))}</text>`;
  }
  svg += '</svg>';
  el.innerHTML = svg;
  bindTips(el);
}

function drawStackedSleep(el, nights, selected, onSelect) {
  if (!el) return;
  const nonNull = nights.filter(n => n.rec);
  if (!nonNull.length) { el.innerHTML = emptyChartHTML({ title: 'No sleep nights yet', text: 'Sleep stages will appear once a night syncs.' }); return; }
  const w = Math.max(240, el.clientWidth || 600), h = 200;
  const m = { l: 36, r: 8, t: 14, b: 24 };
  const pw = Math.max(60, w - m.l - m.r), ph = h - m.t - m.b;
  const goalH = settingNum('sleepGoalMin', 420) / 60;
  const maxH = Math.max(...nonNull.map(n => sum(Object.values(n.rec.stages || {})) / 60), goalH);
  const yMax = Math.max(goalH + 1, Math.ceil((maxH + 0.8) / 2) * 2);
  const step = yMax > 12 ? 4 : 2;
  const y = hv => m.t + ph - (clamp(hv, 0, yMax) / yMax) * ph;
  const slot = pw / nights.length;
  const bw = Math.max(3, Math.min(30, slot * 0.66));
  let svg = `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:auto" role="img" aria-label="Sleep duration by night">`;
  for (let v = 0; v <= yMax; v += step) {
    const yy = y(v);
    svg += `<line class="grid-line" x1="${m.l}" y1="${yy.toFixed(1)}" x2="${w - m.r}" y2="${yy.toFixed(1)}"/>`;
    svg += `<text x="${m.l - 7}" y="${(yy + 3.5).toFixed(1)}" text-anchor="end">${v}h</text>`;
  }
  const hasSel = !!selected;
  const order = ['Core', 'Deep', 'REM', 'Asleep', 'Awake'];
  nights.forEach((night, i) => {
    const cx = m.l + slot * (i + 0.5);
    const x = cx - bw / 2;
    if (night.rec) {
      const rec = night.rec;
      const opacity = hasSel ? (selected === night.date ? 1 : 0.42) : 0.92;
      let cum = 0;
      order.forEach(stage => {
        const min = (rec.stages && rec.stages[stage]) || 0;
        if (min <= 0) return;
        const y1 = y(cum / 60), y2 = y((cum + min) / 60);
        const bh = Math.max(1, y1 - y2);
        svg += `<rect x="${x.toFixed(1)}" y="${y2.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="${Math.min(2.5, bh / 2)}" fill="${STAGE_COLORS[stage] || '#8e8e93'}" opacity="${opacity}"/>`;
        cum += min;
      });
      const tip = `${fmtDay(night.date, { weekday: 'short' })}: ${fmtDur(rec.asleepMin)} asleep · ${fmtTime(rec.bed)}–${fmtTime(rec.wake)}`;
      svg += `<rect x="${(m.l + slot * i).toFixed(1)}" y="${m.t}" width="${slot.toFixed(1)}" height="${ph}" fill="transparent" data-tip="${esc(tip)}" data-night="${night.date}" style="cursor:${onSelect ? 'pointer' : 'default'}" aria-label="${esc(tip)}"/>`;
    } else {
      svg += `<rect x="${x.toFixed(1)}" y="${(m.t + ph - 1).toFixed(1)}" width="${bw.toFixed(1)}" height="1.5" fill="var(--ring-bg)"/>`;
    }
  });
  const gy = y(goalH);
  svg += `<line x1="${m.l}" y1="${gy.toFixed(1)}" x2="${w - m.r}" y2="${gy.toFixed(1)}" stroke="var(--sec)" stroke-width="1.2" stroke-dasharray="4 4" opacity=".7"/>`;
  svg += `<text class="goal-label" x="${w - m.r}" y="${(gy - 4).toFixed(1)}" text-anchor="end">Goal ${fmtDur(goalH * 60)}</text>`;
  xLabelIndices(nights.length, pw).forEach(i => {
    const isFirst = i === 0, isLast = i === nights.length - 1;
    const cx = m.l + slot * (i + 0.5);
    const anchor = isFirst ? 'start' : isLast ? 'end' : 'middle';
    svg += `<text x="${cx.toFixed(1)}" y="${h - 6}" text-anchor="${anchor}">${esc(fmtDayShort(nights[i].date))}</text>`;
  });
  svg += '</svg>';
  el.innerHTML = svg;
  bindTips(el);
  if (onSelect) $$('[data-night]', el).forEach(r => r.addEventListener('click', () => onSelect(r.dataset.night)));
}

/* ------------------------------------------------------------------ *
 * Shared view components
 * ------------------------------------------------------------------ */
function pageHead(title, sub, actions = '') {
  return `<div class="page-head"><div><h1>${esc(title)}</h1>${sub ? `<div class="page-sub">${sub}</div>` : ''}</div>${actions ? `<div class="head-actions">${actions}</div>` : ''}</div>`;
}
function rangeChips(options = ['7', '30', '90', 'all']) {
  const labels = { '7': '7D', '14': '14D', '30': '30D', '90': '90D', 'all': 'All' };
  return `<div class="chips" role="group" aria-label="Date range">${options.map(r => `<button type="button" class="chip ${STATE.range === r ? 'on' : ''}" data-range="${r}">${labels[r] || r}</button>`).join('')}</div>`;
}
function rangeTitle() {
  if (STATE.range === 'all') return 'all time';
  return `last ${STATE.range} days`;
}
function metricCard({ icon, color, title, value, unit = '', sub = '', sparkValues = null, sparkColor = null, tab = null, extra = '' }) {
  return `<button type="button" class="card metric-card clickable" ${tab ? `data-tab="${tab}"` : ''} style="text-align:left">
    <span class="ico" style="--c:${color}">${svgUse(icon)}</span>
    <div class="metric-body">
      <div class="metric-head"><span class="metric-title">${esc(title)}</span>${extra}</div>
      <div class="metric-value">${value}${unit ? `<span class="unit">${esc(unit)}</span>` : ''}</div>
      <div class="metric-sub">${sub}</div>
    </div>
    <div class="metric-spark">${sparkValues ? sparkline(sparkValues, sparkColor || color) : ''}</div>
  </button>`;
}
function catItem({ icon, color, title, sub, value = '', tab, action = null }) {
  return `<button type="button" class="cat-item" ${action ? `data-action="${action}"` : `data-tab="${tab}"`}>
    <span class="ico" style="--c:${color}">${svgUse(icon)}</span>
    <span class="cat-info"><span class="cat-title">${esc(title)}</span><span class="cat-sub">${sub}</span></span>
    ${value ? `<span class="cat-val">${value}</span>` : ''}
    <svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-chevron"/></svg>
  </button>`;
}
function stageBarHTML(rec) {
  const items = stageTotals(rec);
  const total = sum(items.map(x => x.min)) || 1;
  return `<div class="sleep-stages" aria-label="Sleep stage proportions">${items.map(x => `<span style="width:${(x.min / total * 100).toFixed(1)}%;background:${x.color}" title="${x.stage} ${fmtDur(x.min)}"></span>`).join('')}</div>`;
}
function stageRowsHTML(rec) {
  return stageTotals(rec).map(x => `<div class="stage-stat"><span class="dot" style="background:${x.color}"></span><span class="nm">${x.stage === 'InBed' ? 'In bed' : x.stage}</span><span class="vl">${fmtDur(x.min)}</span></div>`).join('');
}
function nightDates(rec) {
  if (rec.startDate && rec.startDate !== rec.wakeDate) return `${fmtDay(rec.startDate)} → ${fmtDay(rec.wakeDate)}`;
  return fmtDay(rec.wakeDate || rec.startDate);
}
function sleepWindowSub(rec) {
  const bits = [`${fmtTime(rec.bed)} → ${fmtTime(rec.wake)}`];
  if (rec.windowMin != null) bits.push(`${fmtDur(rec.windowMin)} in bed`);
  if (rec.efficiency != null) bits.push(`${rec.efficiency}% efficiency`);
  return bits.join(' · ');
}
function emptyCard(icon, color, title, text) {
  return `<div class="card"><div class="empty"><span class="ico lg" style="--c:${color};background:color-mix(in srgb, ${color} 15%, transparent);color:${color}">${svgUse(icon)}</span><b>${esc(title)}</b>${text}</div></div>`;
}
function metricLabel(m) { return STATE.data?.catalog?.[m]?.label || m; }
function metricUnit(m) { return STATE.data?.catalog?.[m]?.unit || ''; }
function metricColor(m) { return STATE.data?.catalog?.[m]?.color || '#007aff'; }

/* ------------------------------------------------------------------ *
 * Summary
 * ------------------------------------------------------------------ */
function buildSummary() {
  const d = STATE.data;
  const today = d.today;
  const s = d.settings;
  const goals = { sleep: settingNum('sleepGoalMin', 420), steps: settingNum('stepsGoal', 8000), active: settingNum('activeGoal', 500) };
  const sl = latestSleep();
  const rd = readinessModel();
  const todaySteps = dailyVal('steps', today);
  const hour = currentHourCT();
  const greeting = `${greetingWord()}, ${s.name || 'User'}`;
  const sleepGoalTxt = fmtDur(goals.sleep);
  let insight = 'Connect a device or run the Shortcuts sync to start filling in your health summary.';
  if (sl) {
    const rec = sl.rec;
    const diff = rec.asleepMin - goals.sleep;
    const ending = fmtDay(sl.date, { weekday: 'short' });
    const isRecent = sl.date === today || sl.date === addDaysISO(today, -1);
    if (isRecent) {
      insight = diff < -15
        ? `You slept ${fmtDur(rec.asleepMin)} on the night ending ${ending} — ${fmtDur(-diff)} short of your ${sleepGoalTxt} goal.`
        : `You slept ${fmtDur(rec.asleepMin)} on the night ending ${ending}, meeting your ${sleepGoalTxt} goal.`;
    } else {
      insight = `Most recent sleep record: ${fmtDur(rec.asleepMin)} on the night ending ${fmtDay(sl.date)}.`;
    }
  } else if (todaySteps != null) {
    insight = `${fmtNum(Math.round(todaySteps))} steps so far today.`;
  }
  const heartPick = latestMetric('resting_heart_rate') || latestMetric('heart_rate');
  const hrDays = Object.keys(d.daily.heart_rate || {}).filter(dt => dailyRec('heart_rate', dt)).sort();
  const avgHrDay = hrDays.length ? hrDays[hrDays.length - 1] : null;
  const avgHrRec = avgHrDay ? dailyRec('heart_rate', avgHrDay) : null;
  const heroStats = [];
  if (sl) heroStats.push(`<div class="hero-stat"><span class="ico" style="--c:#5e5ce6">${svgUse('sleep')}</span><div><div class="hs-k">Sleep · night ending ${fmtDay(sl.date)}</div><div class="hs-v">${fmtDur(sl.rec.asleepMin)}</div></div></div>`);
  heroStats.push(`<div class="hero-stat"><span class="ico" style="--c:#ff9500">${svgUse('steps')}</span><div><div class="hs-k">Steps today</div><div class="hs-v">${todaySteps != null ? fmtNum(Math.round(todaySteps)) : '—'}</div></div></div>`);
  if (avgHrRec) heroStats.push(`<div class="hero-stat"><span class="ico" style="--c:#ff375f">${svgUse('heart')}</span><div><div class="hs-k">Average HR${avgHrDay === today ? ' today' : ' · ' + fmtDay(avgHrDay, { weekday: 'short' })}</div><div class="hs-v">${Math.round(avgHrRec.v)} <small style="font-size:11px;color:var(--sec);font-weight:600">bpm</small></div></div></div>`);
  const ringColor = scoreColor(rd.score);
  const ringPct = rd.score != null ? rd.score / 100 : 0;

  const hero = `<section class="hero">
    <div class="hero-left">
      <div class="eyebrow">${esc(fmtFullDate(today))}</div>
      <h2>${esc(greeting)}</h2>
      <div class="hero-insight">${esc(insight)}</div>
      <div class="hero-stats">${heroStats.join('')}</div>
    </div>
    <div class="hero-right">
      <div class="ring-wrap">${ringSVG(ringPct, ringColor, 128, 11)}<div class="ring-center"><div class="ring-score" style="color:${rd.score != null ? 'var(--text)' : 'var(--sec)'}">${rd.score != null ? rd.score : '—'}</div><div class="ring-label">Readiness</div><div class="ring-unit">${rd.score != null ? '/ 100' : ''}</div></div></div>
      <div class="readiness-note">${rd.score != null ? esc(rd.parts.map(p => p.label).join(' · ')) : 'Needs sleep and vitals to estimate'}</div>
    </div>
  </section>`;

  // Highlights
  const cards = [];
  if (sl) {
    const rec = sl.rec;
    const spark = sleepSeries(14).map(n => n.rec ? n.rec.asleepMin : null);
    cards.push(metricCard({
      icon: 'sleep', color: '#5e5ce6', title: 'Sleep', tab: 'sleep',
      value: fmtDur(rec.asleepMin),
      sub: `Night ending ${fmtDay(sl.date, { weekday: 'short' })} · ${fmtTime(rec.bed)}–${fmtTime(rec.wake)}${rec.efficiency != null ? ` · ${rec.efficiency}% efficiency` : ''}`,
      sparkValues: spark, extra: `<span class="pill blue">Score ${sleepScore(rec)}</span>`,
    }));
  } else {
    cards.push(metricCard({ icon: 'sleep', color: '#5e5ce6', title: 'Sleep', tab: 'sleep', value: '—', sub: 'No nights recorded yet', sparkValues: null }));
  }
  cards.push(metricCard({
    icon: 'steps', color: '#ff9500', title: 'Steps today', tab: 'activity',
    value: todaySteps != null ? fmtNum(Math.round(todaySteps)) : '—',
    sub: todaySteps != null ? `${Math.round(todaySteps / goals.steps * 100)}% of ${fmtNum(goals.steps)} goal` : (latestDateWith('steps') ? `No samples yet today · last ${fmtDay(latestDateWith('steps'))}` : 'No step data yet'),
    sparkValues: dailySeries('steps', 14).map(x => x.v),
  }));
  if (avgHrRec) {
    const series = dailySeries('heart_rate', 14).map(x => x.v);
    cards.push(metricCard({
      icon: 'heart', color: '#ff375f', title: 'Average heart rate', tab: 'heart',
      value: String(Math.round(avgHrRec.v)), unit: 'bpm',
      sub: `${avgHrDay === today ? 'Today' : 'Daily average · ' + fmtDay(avgHrDay, { weekday: 'short' })} · ${Math.round(avgHrRec.min)}–${Math.round(avgHrRec.max)} bpm`,
      sparkValues: series,
    }));
  }
  const spo2 = latestMetric('spo2');
  if (spo2) {
    cards.push(metricCard({
      icon: 'wind', color: '#64d2ff', title: 'Blood oxygen', tab: 'vitals', value: fmtNum(spo2.v, 1), unit: '%',
      sub: `Latest · ${fmtDay(spo2.date, { weekday: 'short' })}`, extra: spo2.v >= 95 ? '<span class="pill good">Normal</span>' : '<span class="pill warn">Check</span>',
      sparkValues: dailySeries('spo2', 14).map(x => x.v),
    }));
  }
  const energyToday = dailyVal('active_energy', today);
  if (energyToday != null || latestDateWith('active_energy')) {
    cards.push(metricCard({
      icon: 'flame', color: '#ff375f', title: 'Active energy', tab: 'activity',
      value: energyToday != null ? fmtNum(Math.round(energyToday)) : '—', unit: 'kcal',
      sub: energyToday != null ? `${Math.round(energyToday / goals.active * 100)}% of ${fmtNum(goals.active)} kcal goal · active calories` : `Last ${fmtDay(latestDateWith('active_energy'))}`,
      sparkValues: dailySeries('active_energy', 14).map(x => x.v),
    }));
  }
  const weight = latestMetric('weight');
  if (weight) {
    const wGoal = settingNum('weightGoalLb', 0);
    cards.push(metricCard({
      icon: 'scale', color: '#ffd60a', title: 'Weight', tab: 'vitals', value: fmtNum(weight.v, 1), unit: 'lb',
      sub: `Latest · ${fmtDay(weight.date, { weekday: 'short' })}${wGoal ? ` · goal ${fmtNum(wGoal, 0)} lb` : ''}`,
      sparkValues: dailySeries('weight', 14).map(x => x.v),
    }));
  }
  const wrist = latestMetric('sleep_wrist_temperature');
  if (wrist) {
    cards.push(metricCard({
      icon: 'temp', color: '#ff9f0a', title: 'Wrist temperature', tab: 'vitals', value: fmtNum(wrist.v, 1), unit: '°F',
      sub: `Latest · ${fmtDay(wrist.date, { weekday: 'short' })}`, sparkValues: dailySeries('sleep_wrist_temperature', 14).map(x => x.v),
    }));
  }

  let sleepCard = '';
  if (sl) {
    const rec = sl.rec;
    sleepCard = `<div class="card pad-lg">
      <div class="card-head">
        <div><div class="card-title"><span class="ico sm" style="--c:#5e5ce6">${svgUse('sleep')}</span> Sleep · night ending ${fmtDay(sl.date, { weekday: 'short' })}</div>
        <div class="card-sub">${sleepWindowSub(rec)} · ${nightDates(rec)}</div></div>
        <button type="button" class="btn small" data-tab="sleep">Details ${svgUse('arrow-right')}</button>
      </div>
      <div class="sleep-detail">
        <div class="chart" id="summaryHypno"></div>
        <div>
          ${stageBarHTML(rec)}
          <div class="stage-stats mt-12">${stageRowsHTML(rec)}</div>
          <div class="kpis mt-12">
            <div class="kpi"><div class="k">Sleep score</div><div class="v">${sleepScore(rec)}</div><div class="s">vs ${sleepGoalTxt} goal</div></div>
            <div class="kpi"><div class="k">Window</div><div class="v">${fmtDur(rec.windowMin)}</div><div class="s">${fmtTime(rec.bed)}–${fmtTime(rec.wake)}</div></div>
          </div>
        </div>
      </div>
    </div>`;
  } else {
    sleepCard = emptyCard('sleep', '#5e5ce6', 'No sleep nights yet', 'Sleep stages will appear here.');
  }

  const todayCheckin = d.checkins?.[today];
  const browseList = [
    catItem({ icon: 'activity', color: '#ff375f', title: 'Activity', sub: todaySteps != null ? `${fmtNum(Math.round(todaySteps))} steps today` : 'Steps, energy, floors', value: todaySteps != null ? `${Math.round(todaySteps / goals.steps * 100)}%` : '', tab: 'activity' }),
    catItem({ icon: 'sleep', color: '#5e5ce6', title: 'Sleep', sub: sl ? `Last night ${fmtDur(sl.rec.asleepMin)}` : 'Nights, stages, consistency', value: sl ? fmtDur(sl.rec.asleepMin) : '', tab: 'sleep' }),
    catItem({ icon: 'heart', color: '#ff375f', title: 'Heart', sub: avgHrRec ? `Average ${Math.round(avgHrRec.v)} bpm` : (heartPick ? `Latest ${Math.round(heartPick.v)} bpm` : 'Heart rate, resting HR'), value: avgHrRec ? `${Math.round(avgHrRec.v)} bpm` : (heartPick ? `${Math.round(heartPick.v)} bpm` : ''), tab: 'heart' }),
    catItem({ icon: 'vitals', color: '#64d2ff', title: 'Vitals', sub: spo2 ? `SpO₂ ${fmtNum(spo2.v, 1)}%` : 'Blood oxygen, weight, temperature', value: spo2 ? `${fmtNum(spo2.v, 1)}%` : '', tab: 'vitals' }),
    catItem({ icon: 'insights', color: '#af52de', title: 'Insights', sub: 'Trends, readiness and weekly focus', tab: 'insights' }),
    catItem({ icon: 'log', color: '#34c759', title: 'Log', sub: todayCheckin ? 'Today’s check-in saved' : 'Mood, energy, water and notes', value: todayCheckin ? 'Done' : '', tab: 'log' }),
  ];

  const html = `<div>
    ${hero}
    <div class="section-title"><span>Highlights</span><span class="section-sub">${cards.length} metrics</span></div>
    <div class="metric-list">${cards.join('')}</div>
    <div class="section-title"><span>Sleep</span><button type="button" class="more-link" data-tab="sleep">Open sleep →</button></div>
    ${sleepCard}
    <div class="section-title"><span>Last 14 days</span></div>
    <div class="grid cols-2">
      <div class="card clickable" data-tab="sleep">
        <div class="card-head"><div><div class="card-title"><span class="ico sm" style="--c:#5e5ce6">${svgUse('sleep')}</span> Sleep duration</div><div class="card-sub">Asleep per night · goal ${sleepGoalTxt}</div></div></div>
        <div class="chart" id="summarySleepChart"></div>
      </div>
      <div class="card clickable" data-tab="activity">
        <div class="card-head"><div><div class="card-title"><span class="ico sm" style="--c:#ff9500">${svgUse('steps')}</span> Steps</div><div class="card-sub">Daily total · goal ${fmtNum(goals.steps)}</div></div></div>
        <div class="chart" id="summaryStepsChart"></div>
      </div>
    </div>
    <div class="section-title"><span>Browse</span><button type="button" class="more-link" data-tab="browse">All categories →</button></div>
    <div class="cat-list">${browseList.join('')}</div>
    <p class="tiny mt-16">Data is read from your own Sealth database. No third-party services receive your health data.</p>
  </div>`;

  const draw = () => {
    if (sl) drawHypnogram($('#summaryHypno'), sl.rec);
    drawStackedSleep($('#summarySleepChart'), sleepSeries(14), null, null);
    drawBarChart($('#summaryStepsChart'), {
      values: dailySeries('steps', 14), color: '#ff9500', height: 170, goal: goals.steps,
      formatter: v => fmtNum(v), tooltip: it => `${fmtDay(it.date, { weekday: 'short' })}: ${fmtNum(it.v)} steps`,
      empty: { title: 'No step data', text: 'Steps will appear as devices sync.' },
    });
  };
  return { html, draw };
}

/* ------------------------------------------------------------------ *
 * Browse (mobile More tab + catalog)
 * ------------------------------------------------------------------ */
function buildBrowse() {
  const today = STATE.data.today;
  const sl = latestSleep();
  const todaySteps = dailyVal('steps', today);
  const heartPick = latestMetric('resting_heart_rate') || latestMetric('heart_rate');
  const spo2 = latestMetric('spo2');
  const weight = latestMetric('weight');
  const items = [
    catItem({ icon: 'activity', color: '#ff375f', title: 'Activity', sub: 'Steps, distance, active energy, floors, elevation', value: todaySteps != null ? `${fmtNum(Math.round(todaySteps))} steps` : '', tab: 'activity' }),
    catItem({ icon: 'sleep', color: '#5e5ce6', title: 'Sleep', sub: 'Nightly stages, timing, efficiency and trends', value: sl ? fmtDur(sl.rec.asleepMin) : '', tab: 'sleep' }),
    catItem({ icon: 'heart', color: '#ff375f', title: 'Heart', sub: 'Heart rate and resting heart rate', value: heartPick ? `${Math.round(heartPick.v)} bpm` : '', tab: 'heart' }),
    catItem({ icon: 'vitals', color: '#64d2ff', title: 'Vitals', sub: 'Blood oxygen, weight, wrist temperature, manual readings', value: spo2 ? `${fmtNum(spo2.v, 1)}% SpO₂` : (weight ? `${fmtNum(weight.v, 1)} lb` : ''), tab: 'vitals' }),
    catItem({ icon: 'insights', color: '#af52de', title: 'Insights', sub: 'Readiness, trends, weekly focus and consistency', tab: 'insights' }),
    catItem({ icon: 'log', color: '#34c759', title: 'Log', sub: 'Daily check-in, mood, energy, water and measurements', tab: 'log' }),
    catItem({ icon: 'data', color: '#8e8e93', title: 'Data & Settings', sub: 'Sync status, sources, goals, export and PWA', tab: 'data' }),
  ];
  const html = `<div>
    ${pageHead('Browse', 'Every health category in one place.', `<button type="button" class="btn small" data-tab="summary">${svgUse('summary')} Summary</button>`)}
    <div class="cat-list">${items.join('')}</div>
  </div>`;
  return { html, draw: null };
}

/* ------------------------------------------------------------------ *
 * Activity
 * ------------------------------------------------------------------ */
function buildActivity() {
  const d = STATE.data;
  const today = d.today;
  const goals = { steps: settingNum('stepsGoal', 8000), active: settingNum('activeGoal', 500), floors: 10 };
  const stepsToday = dailyVal('steps', today);
  const energyToday = dailyVal('active_energy', today);
  const floorsToday = dailyVal('floors', today);
  const ringRows = [
    { name: 'Steps', color: '#ff375f', value: stepsToday, goal: goals.steps, fmt: v => fmtNum(Math.round(v)), unit: 'steps' },
    { name: 'Active energy', color: '#30d158', value: energyToday, goal: goals.active, fmt: v => fmtNum(Math.round(v)), unit: 'kcal' },
    { name: 'Floors', color: '#64d2ff', value: floorsToday, goal: goals.floors, fmt: v => fmtNum(Math.round(v)), unit: 'floors' },
  ];
  const rings = activityRingsSVG(ringRows.map(r => ({ p: r.value != null ? r.value / r.goal : 0, color: r.color })));
  const ringList = ringRows.map(r => `<div class="ring-row"><span class="dot" style="background:${r.color}"></span><div class="info"><div class="nm">${r.name}</div><div class="vv">${r.value != null ? r.fmt(r.value) : '—'} <small>/ ${r.fmt(r.goal)} ${r.unit}</small></div><div class="progress"><span style="width:${r.value != null ? clamp(r.value / r.goal * 100, 0, 100) : 0}%;background:${r.color}"></span></div></div></div>`).join('');

  const metricOptions = ['steps', 'active_energy', 'distance', 'floors', 'elevation_gain'];
  const metric = metricOptions.includes(STATE.metric) ? STATE.metric : 'steps';
  const days = rangeDays();
  const series = dailySeries(metric, days);
  const values = series.map(x => x.v).filter(v => v != null);
  const liveToday = dailyVal(metric, today);
  const goal = metric === 'steps' ? goals.steps : metric === 'active_energy' ? goals.active : metric === 'floors' ? goals.floors : null;
  const selDay = STATE.day || (liveToday != null ? today : latestDateWith(metric)) || today;
  const selRec = dailyRec(metric, selDay);
  const selVal = selRec ? selRec.v : null;
  const dec = d.catalog[metric]?.decimals || 0;
  const unit = metricUnit(metric);
  const avgVal = values.length ? avg(values) : null;
  const bestItem = series.filter(x => x.v != null).reduce((a, b) => (a == null || b.v > a.v ? b : a), null);
  const fmtV = v => fmtNum(v, dec);

  const chips = metricOptions.map(m => `<button type="button" class="chip ${m === metric ? 'on' : ''}" data-metric="${m}">${esc(metricLabel(m))}</button>`).join('');

  let chartCard = `<div class="card pad-lg">
    <div class="card-head">
      <div><div class="card-title"><span class="ico sm" style="--c:${metricColor(metric)}">${svgUse(metric === 'steps' ? 'steps' : metric === 'active_energy' ? 'flame' : metric === 'floors' ? 'activity' : metric === 'elevation_gain' ? 'activity' : 'steps')}</span> ${esc(metricLabel(metric))} · ${rangeTitle()}</div>
      <div class="card-sub">${goal ? `Goal ${fmtV(goal)} ${esc(unit)} · ` : ''}Tap a bar to inspect a day</div></div>
      ${rangeChips()}
    </div>
    <div class="chart" id="activityChart"></div>
    <div class="stat-row mt-16">
      <div class="stat"><div class="k">${selDay === today ? 'Today' : fmtDay(selDay, { weekday: 'short' })}</div><div class="v">${selVal != null ? fmtV(selVal) : '—'} <span style="font-size:12px;color:var(--sec);font-weight:600">${esc(unit)}</span></div></div>
      <div class="stat"><div class="k">Daily average</div><div class="v">${avgVal != null ? fmtV(avgVal) : '—'} <span style="font-size:12px;color:var(--sec);font-weight:600">${esc(unit)}</span></div><div class="s">${values.length} day${values.length === 1 ? '' : 's'} with data</div></div>
      <div class="stat"><div class="k">Best day</div><div class="v">${bestItem ? fmtV(bestItem.v) : '—'} <span style="font-size:12px;color:var(--sec);font-weight:600">${esc(unit)}</span></div><div class="s">${bestItem ? fmtDay(bestItem.date, { weekday: 'short' }) : ''}</div></div>
    </div>
    ${metric === 'active_energy' ? `<div class="note mt-12"><strong>Active energy</strong> (active calories) is energy burned through movement and exercise above your resting metabolism. The app totals the device-reported kcal directly; resting or basal energy is not included.</div>` : ''}
  </div>`;

  // Day detail
  let detailCard = '';
  if (selVal != null) {
    const raw = rawFor(metric, selDay);
    let rowsHtml = '';
    let detailSub = `${esc(metricLabel(metric))} · ${raw.length} sample${raw.length === 1 ? '' : 's'} · ${fmtV(selVal)} ${esc(unit)}`;
    if (metric === 'steps') {
      const hours = stepsByHour(raw, selDay);
      detailSub = `${esc(metricLabel(metric))} · ${hours.length} active hour${hours.length === 1 ? '' : 's'} · ${fmtV(selVal)} ${esc(unit)}`;
      rowsHtml = hours.length ? `<div class="tblwrap"><table><thead><tr><th>Hour</th><th class="num">Steps</th></tr></thead><tbody>${hours.map(h => `<tr><td class="nowrap">${hourLabel(h.hour)}</td><td class="num">${fmtNum(Math.round(h.v))}</td></tr>`).join('')}</tbody></table></div>` : `<div class="empty"><b>No samples yet</b>Steps will appear as devices sync.</div>`;
    } else {
      const rows = raw.slice().sort((a, b) => b[1] - a[1]).slice(0, 40);
      rowsHtml = rows.length ? `<div class="tblwrap"><table><thead><tr><th>Time</th><th class="num">Value</th></tr></thead><tbody>${rows.map(r => `<tr><td class="nowrap">${fmtTime(r[0])}${r[1] - r[0] > 60 ? '–' + fmtTime(r[1]) : ''}</td><td class="num">${fmtNum(r[2], dec)} ${esc(unit)}</td></tr>`).join('')}</tbody></table></div>${raw.length > rows.length ? `<div class="tbl-note">Showing latest ${rows.length} of ${raw.length} samples.</div>` : ''}` : `<div class="empty"><b>No raw samples</b>This day has a daily total but no sample rows in the last 90 days.</div>`;
    }
    detailCard = `<div class="card">
      <div class="card-head">
        <div><div class="card-title">${fmtDay(selDay, { weekday: 'long', year: true })}</div><div class="card-sub">${detailSub}</div></div>
        <div class="row">${selDay === today ? '<span class="pill blue">Today · in progress</span>' : ''}<button type="button" class="btn small" data-tab="log">${svgUse('plus')} Log note</button></div>
      </div>
      ${rowsHtml}
    </div>`;
  }

  const recent = dailySeries(metric, 7).reverse();
  const recentCard = `<div class="card">
    <div class="card-head"><div><div class="card-title">Last 7 days</div><div class="card-sub">Tap a row to inspect</div></div></div>
    <div class="tblwrap"><table><thead><tr><th>Day</th><th class="num">${esc(metricLabel(metric))}</th><th class="num">Goal</th></tr></thead><tbody>${recent.map(it => `<tr class="${it.v != null ? 'clickable' : ''} ${it.date === selDay ? 'sel' : ''}" ${it.v != null ? `data-day="${it.date}"` : ''}><td>${fmtDay(it.date, { weekday: 'short' })}${it.date === today ? ' <span class="pill blue">Today</span>' : ''}</td><td class="num">${it.v != null ? fmtV(it.v) + ' ' + esc(unit) : '—'}</td><td class="num">${goal && it.v != null ? Math.round(it.v / goal * 100) + '%' : '—'}</td></tr>`).join('')}</tbody></table></div>
  </div>`;

  const html = `<div>
    ${pageHead('Activity', 'Movement, energy and floors from your watch and phone.')}
    <div class="card pad-lg rings-card">
      <div class="rings-svg">${rings}</div>
      <div class="rings-list">${ringList}</div>
    </div>
    <div class="section-title"><span>Trends</span></div>
    <div class="chips mb-12" role="group" aria-label="Metric">${chips}</div>
    ${chartCard}
    <div class="grid cols-2 mt-16">${detailCard}${recentCard}</div>
  </div>`;

  const draw = () => {
    drawBarChart($('#activityChart'), {
      values: series, color: metricColor(metric), height: 220, goal, selected: selDay,
      formatter: v => fmtV(v),
      goalLabel: goal ? `Goal ${fmtV(goal)}` : '',
      xLabel: d => (days <= 10 ? fmtDay(d, { weekday: 'short' }) : fmtDayShort(d)),
      tooltip: it => `${fmtDay(it.date, { weekday: 'short' })}: ${fmtV(it.v)} ${unit}`,
      empty: { title: 'No data for this range', text: `${metricLabel(metric)} has no samples in the selected range.` },
      onSelect: date => { STATE.day = date; render(); },
    });
  };
  return { html, draw };
}

/* ------------------------------------------------------------------ *
 * Sleep
 * ------------------------------------------------------------------ */
function buildSleep() {
  const today = STATE.data.today;
  const goalMin = settingNum('sleepGoalMin', 420);
  const allDates = sleepDates();
  if (!allDates.length) {
    return {
      html: `<div>${pageHead('Sleep', '')}${emptyCard('sleep', '#5e5ce6', 'No sleep data yet', 'Sleep stages will appear here.')}</div>`,
      draw: null,
    };
  }
  const days = rangeDays();
  const nights = sleepSeries(days);
  const stats = sleepStats(nights);
  const latest = latestSleep();
  const selectedDate = STATE.sleepNight && sleepRec(STATE.sleepNight) ? STATE.sleepNight : (stats ? stats.latest.date : latest.date);
  const rec = sleepRec(selectedDate);
  const selIsLatest = selectedDate === latest.date;

  const stageRows = stageRowsHTML(rec);
  const selScore = sleepScore(rec);

  const topCard = `<div class="card pad-lg">
    <div class="card-head">
      <div>
        <div class="eyebrow">${selIsLatest ? (latest.date === today ? 'Last night' : 'Most recent night') : 'Selected night'} · night ending ${fmtDay(selectedDate, { weekday: 'short' })}</div>
        <h2 style="font-size:32px;font-weight:800;letter-spacing:-.7px;margin:6px 0 2px">${fmtDur(rec.asleepMin)} <span style="font-size:15px;color:var(--sec);font-weight:600;letter-spacing:0">asleep</span></h2>
        <div class="card-sub">${nightDates(rec)} · ${sleepWindowSub(rec)}</div>
      </div>
      <div class="row">
        <span class="pill ${selScore >= 80 ? 'good' : selScore >= 60 ? 'warn' : 'bad'}">Sleep score ${selScore}</span>
      </div>
    </div>
    <div class="sleep-detail">
      <div>
        ${stageBarHTML(rec)}
        <div class="chart mt-12" id="sleepHypno"></div>
        <div class="hypno-legend legend">${stageTotals(rec).map(x => `<span><i style="background:${x.color}"></i>${x.stage === 'InBed' ? 'In bed' : x.stage} ${fmtDur(x.min)}</span>`).join('')}</div>
      </div>
      <div>
        <div class="stage-stats">${stageRows}</div>
        <div class="kpis mt-16">
          <div class="kpi"><div class="k">Efficiency</div><div class="v">${rec.efficiency != null ? rec.efficiency + '%' : '—'}</div><div class="s">asleep / in bed</div></div>
          <div class="kpi"><div class="k">Goal</div><div class="v">${fmtDur(goalMin)}</div><div class="s">${rec.asleepMin >= goalMin ? 'Met' : fmtDur(goalMin - rec.asleepMin) + ' short'}</div></div>
        </div>
        <button type="button" class="btn small mt-12" data-tab="data">${svgUse('settings')} Sleep settings</button>
      </div>
    </div>
  </div>`;

  const avgCard = `<div class="card">
    <div class="card-head"><div><div class="card-title">Sleep over ${rangeTitle()}</div><div class="card-sub">${stats.count} night${stats.count === 1 ? '' : 's'} with data</div></div>${rangeChips(['7', '14', '30', '90', 'all'])}</div>
    <div class="chart" id="sleepChart"></div>
    <div class="legend"><span><i style="background:#0a84ff"></i>Core</span><span><i style="background:#3634a3"></i>Deep</span><span><i style="background:#64d2ff"></i>REM</span><span><i style="background:#ff9f0a"></i>Awake</span></div>
    <div class="stat-row mt-16">
      <div class="stat"><div class="k">Avg asleep</div><div class="v">${fmtDur(stats.avgAsleep)}</div><div class="s">vs ${fmtDur(goalMin)} goal</div></div>
      <div class="stat"><div class="k">Avg bedtime</div><div class="v">${stats.bed ? stats.bed.label : '—'}</div><div class="s">${stats.bed ? '±' + stats.bed.sd + ' min' : ''}</div></div>
      <div class="stat"><div class="k">Avg efficiency</div><div class="v">${stats.avgEfficiency != null ? Math.round(stats.avgEfficiency) + '%' : '—'}</div><div class="s">asleep / in bed</div></div>
      <div class="stat"><div class="k">Best night</div><div class="v">${fmtDur(stats.best.rec.asleepMin)}</div><div class="s">${fmtDay(stats.best.date, { weekday: 'short' })}</div></div>
    </div>
  </div>`;

  const historyRows = nights.filter(n => n.rec).slice().reverse().map(n => {
    const r = n.rec;
    const sc = sleepScore(r);
    return `<tr class="clickable ${n.date === selectedDate ? 'sel' : ''}" data-night="${n.date}">
      <td>${fmtDay(n.date, { weekday: 'short' })}${n.date === latest.date ? ' <span class="pill blue">Latest</span>' : ''}</td>
      <td class="num">${fmtDur(r.asleepMin)}</td>
      <td class="nowrap">${fmtTime(r.bed)}–${fmtTime(r.wake)}</td>
      <td class="num">${r.efficiency != null ? r.efficiency + '%' : '—'}</td>
      <td class="num">${sc}</td>
    </tr>`;
  }).join('');
  const historyCard = `<div class="card">
    <div class="card-head"><div><div class="card-title">Night history</div><div class="card-sub">Tap a night to view its stages</div></div></div>
    <div class="tblwrap"><table><thead><tr><th>Night ending</th><th class="num">Asleep</th><th>Window</th><th class="num">Efficiency</th><th class="num">Score</th></tr></thead><tbody>${historyRows}</tbody></table></div>
  </div>`;

  const html = `<div>
    ${pageHead('Sleep', '', rangeChips(['7', '30', '90', 'all']))}
    ${topCard}
    <div class="section-title"><span>Duration &amp; stages</span></div>
    ${avgCard}
    <div class="grid cols-2 mt-16">${historyCard}
      <div class="card"><div class="card-title">${svgUse('clock')} Consistency</div>
        <div class="stat-row mt-12">
          <div class="stat"><div class="k">Bedtime average</div><div class="v">${stats.bed ? stats.bed.label : '—'}</div><div class="s">±${stats.bed ? stats.bed.sd : '—'} min</div></div>
          <div class="stat"><div class="k">Nights logged</div><div class="v">${stats.count}</div><div class="s">in ${rangeTitle()}</div></div>
        </div>
        <div class="note mt-12">${stats.bed && stats.bed.sd <= 45 ? 'Your bedtime is fairly consistent — a steady schedule supports sleep quality.' : 'Bedtimes vary more than 45 minutes. A steadier wind-down window can help.'}</div>
      </div>
    </div>
  </div>`;

  const draw = () => {
    drawHypnogram($('#sleepHypno'), rec);
    drawStackedSleep($('#sleepChart'), nights, selectedDate, date => { STATE.sleepNight = date; render(); });
  };
  return { html, draw };
}

/* ------------------------------------------------------------------ *
 * Heart
 * ------------------------------------------------------------------ */
function buildHeart() {
  const d = STATE.data;
  const hrDates = Object.keys(d.daily.heart_rate || {}).filter(dt => dailyRec('heart_rate', dt)).sort();
  const rhr = latestMetric('resting_heart_rate');
  if (!hrDates.length && !rhr) {
    return { html: `<div>${pageHead('Heart', 'Heart rate and resting heart rate.')}${emptyCard('heart', '#ff375f', 'No heart data yet', 'Heart rate samples will appear here as the watch and phone sync.')}</div>`, draw: null };
  }
  const today = d.today;
  let day = STATE.heartDay && hrDates.includes(STATE.heartDay) ? STATE.heartDay : (hrDates[hrDates.length - 1] || null);
  if (!day) day = today;
  const daySamples = rawFor('heart_rate', day).filter(r => r[2] != null).map(r => ({ t: r[0], v: r[2], day }));
  const vals = daySamples.map(s => s.v);
  const dayChips = hrDates.slice(-7).reverse().map(dt => `<button type="button" class="chip ${dt === day ? 'on' : ''}" data-heart-day="${dt}">${fmtDay(dt, { weekday: 'short' })}</button>`).join('');
  const hrCard = daySamples.length ? `<div class="card pad-lg">
    <div class="card-head">
      <div><div class="card-title"><span class="ico sm" style="--c:#ff375f">${svgUse('heart')}</span> Heart rate · ${fmtDay(day, { weekday: 'short' })}</div>
      <div class="card-sub">${dailyVal('heart_rate', day) != null ? 'Daily average ' + Math.round(dailyVal('heart_rate', day)) + ' bpm · ' : ''}Tap or hover a point for details</div></div>
      <div class="chips">${dayChips}</div>
    </div>
    <div class="chart" id="heartDayChart"></div>
    <div class="stat-row mt-16">
      <div class="stat"><div class="k">Latest</div><div class="v">${Math.round(vals[vals.length - 1])} <span style="font-size:12px;color:var(--sec);font-weight:600">bpm</span></div></div>
      <div class="stat"><div class="k">Average</div><div class="v">${Math.round(avg(vals))} <span style="font-size:12px;color:var(--sec);font-weight:600">bpm</span></div></div>
      <div class="stat"><div class="k">Range</div><div class="v">${Math.round(Math.min(...vals))}–${Math.round(Math.max(...vals))} <span style="font-size:12px;color:var(--sec);font-weight:600">bpm</span></div></div>
    </div>
  </div>` : emptyCard('heart', '#ff375f', 'No heart rate samples on this day', 'Pick another day or wait for the next sync.');

  const cardRhr = rhr ? `<div class="card">
    <div class="card-head"><div><div class="card-title"><span class="ico sm" style="--c:#ff6961">${svgUse('heart')}</span> Resting heart rate</div><div class="card-sub">Daily resting estimate · last 30 days</div></div></div>
    <div class="metric-value">${Math.round(rhr.v)} <span class="unit">bpm</span></div><div class="metric-sub">Latest · ${fmtDay(rhr.date, { weekday: 'short' })} · 30d avg ${(() => { const a = windowValues('resting_heart_rate', 30, today); return a.length ? Math.round(avg(a)) + ' bpm' : '—'; })()}</div><div class="chart mt-12" id="rhrChart"></div>
  </div>` : '';

  const sampleRows = daySamples.slice(-14).reverse().map(s => `<tr><td class="nowrap">${fmtTime(s.t)}</td><td class="num">${Math.round(s.v)} bpm</td></tr>`).join('');
  const samplesCard = daySamples.length ? `<div class="card"><div class="card-head"><div><div class="card-title">Latest samples · ${fmtDay(day, { weekday: 'short' })}</div><div class="card-sub">Showing the most recent ${Math.min(14, daySamples.length)} of ${daySamples.length}</div></div></div><div class="tblwrap"><table><thead><tr><th>Time</th><th class="num">Heart rate</th></tr></thead><tbody>${sampleRows}</tbody></table></div></div>` : '';

  const html = `<div>
    ${pageHead('Heart', 'Heart rate and resting heart rate from your devices.')}
    ${hrCard}
    ${cardRhr ? `<div class="mt-16">${cardRhr}</div>` : ''}
    ${samplesCard ? `<div class="mt-16">${samplesCard}</div>` : ''}
  </div>`;
  const draw = () => {
    if (daySamples.length) drawTimeSeries($('#heartDayChart'), daySamples, { color: '#ff375f', height: 220, aria: 'Heart rate through the day' });
    if (rhr) drawLineChart($('#rhrChart'), {
      values: dailySeries('resting_heart_rate', 30), color: '#ff6961', height: 150, connectGaps: true,
      formatter: v => Math.round(v) + ' bpm', tooltip: p => `${fmtDay(p.date, { weekday: 'short' })}: ${Math.round(p.v)} bpm`,
      empty: { title: 'No resting HR readings', text: 'No data in the last 30 days.' },
    });
  };
  return { html, draw };
}

/* ------------------------------------------------------------------ *
 * Vitals
 * ------------------------------------------------------------------ */
function buildVitals() {
  const d = STATE.data;
  const today = d.today;
  const vitals = [
    { metric: 'spo2', icon: 'wind', title: 'Blood oxygen', color: '#64d2ff', dec: 1, unit: '%', good: v => v >= 95 ? ['Normal', 'good'] : ['Check', 'warn'] },
    { metric: 'sleep_wrist_temperature', icon: 'temp', title: 'Wrist temperature', color: '#ff9f0a', dec: 1, unit: '°F', good: null },
    { metric: 'weight', icon: 'scale', title: 'Weight', color: '#ffd60a', dec: 1, unit: 'lb', good: null },
  ];
  const cards = vitals.map(v => {
    const latest = latestMetric(v.metric);
    const hist = windowValues(v.metric, 30, today);
    const avg30 = avg(hist);
    if (!latest) {
      return `<div class="card"><div class="card-head"><div class="card-title"><span class="ico sm" style="--c:${v.color}">${svgUse(v.icon)}</span> ${v.title}</div></div><div class="empty"><b>No ${v.title.toLowerCase()} data yet</b>Sync a device or add a manual reading below.</div></div>`;
    }
    const status = v.good ? v.good(latest.v) : null;
    let sub = `Latest · ${fmtDay(latest.date, { weekday: 'short' })}`;
    if (avg30 != null) sub += ` · 30d avg ${fmtNum(avg30, v.dec)} ${v.unit}`;
    if (v.metric === 'weight' && settingNum('weightGoalLb', 0)) sub += ` · goal ${fmtNum(settingNum('weightGoalLb', 0), 0)} lb`;
    return `<div class="card">
      <div class="card-head"><div class="card-title"><span class="ico sm" style="--c:${v.color}">${svgUse(v.icon)}</span> ${v.title}</div>${status ? `<span class="pill ${status[1]}">${status[0]}</span>` : ''}</div>
      <div class="metric-value">${fmtNum(latest.v, v.dec)} <span class="unit">${v.unit}</span></div>
      <div class="metric-sub">${sub}</div>
      <div class="chart mt-12" id="vital-${v.metric}"></div>
    </div>`;
  });

  const mm = d.manualMetrics || {};
  const entries = (d.manual || []).slice(0, 40);
  const manualRows = entries.map(e => {
    const spec = mm[e.metric] || { label: e.metric, unit: '' };
    return `<div class="log-item"><span class="ico sm soft" style="--c:#64d2ff">${svgUse(e.metric === 'weight' ? 'scale' : e.metric.startsWith('bp_') ? 'heart' : e.metric === 'temperature' ? 'temp' : 'vitals')}</span><div class="grow"><div class="lt">${esc(spec.label)} · ${fmtNum(e.value, spec.decimals || 0)} ${esc(spec.unit)}</div><div class="ls">${fmtDay(e.date, { weekday: 'short', year: true })}${e.note ? ' · ' + esc(e.note) : ''}</div></div><button type="button" class="icon-btn" data-delete-manual="${e.id}" aria-label="Delete ${esc(spec.label)} entry">${svgUse('trash')}</button></div>`;
  }).join('');
  const manualList = entries.length ? `<div class="log-list mt-12">${manualRows}</div>` : `<div class="empty"><b>No manual readings yet</b>Add blood pressure, weight, glucose or temperature above.</div>`;
  const metricOptions = Object.entries(mm).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('');

  const html = `<div>
    ${pageHead('Vitals', 'Blood oxygen, body measurements and temperature, plus manual readings you log.')}
    <div class="grid cols-3">${cards.join('')}</div>
    <div class="grid cols-2 mt-16">
      <div class="card">
        <div class="card-head"><div><div class="card-title">${svgUse('plus')} Add a reading</div><div class="card-sub">Stored locally on your Sealth server</div></div></div>
        <form data-form="manual" class="form-grid">
          <div class="field"><label for="manual-metric">Measurement</label><select name="metric" id="manual-metric">${metricOptions}</select></div>
          <div class="field"><label for="manual-date">Date</label><input type="date" name="date" id="manual-date" value="${today}" max="${today}" required></div>
          <div class="field"><label for="manual-value">Value <span id="manual-unit" class="hint"></span></label><input type="number" name="value" id="manual-value" step="any" inputmode="decimal" required placeholder="Value"></div>
          <div class="field"><label for="manual-note">Note (optional)</label><input type="text" name="note" id="manual-note" maxlength="200" placeholder="e.g. morning, after walk"></div>
          <div class="field"><span></span><button type="submit" class="btn primary">${svgUse('plus')} Save reading</button></div>
        </form>
      </div>
      <div class="card">
        <div class="card-head"><div><div class="card-title">Manual readings</div><div class="card-sub">${entries.length} saved</div></div></div>
        ${manualList}
      </div>
    </div>
    <div class="note mt-16"><b>Ranges are informational, not medical advice.</b> SpO₂ is flagged “Check” below 95%. Manual readings live in the app database on your Sealth server and are never sent to a third party.</div>
  </div>`;
  const draw = () => {
    vitals.forEach(v => {
      if (!latestMetric(v.metric)) return;
      const series = dailySeries(v.metric, 30);
      drawLineChart($('#vital-' + v.metric), {
        values: series, color: v.color, height: 140, connectGaps: true,
        formatter: val => fmtNum(val, Math.max(0, v.dec - 1)) + ' ' + v.unit,
        tooltip: p => `${fmtDay(p.date, { weekday: 'short' })}: ${fmtNum(p.v, v.dec)} ${v.unit}`,
        empty: { title: 'No recent readings', text: 'Nothing in the last 30 days.' },
      });
    });
  };
  return { html, draw };
}

/* ------------------------------------------------------------------ *
 * Insights
 * ------------------------------------------------------------------ */
function computeFocus() {
  const today = STATE.data.today;
  const yesterday = addDaysISO(today, -1);
  const goal = settingNum('sleepGoalMin', 420);
  const sl = latestSleep();
  if (sl && sl.rec.asleepMin < goal - 20) {
    return {
      icon: 'sleep', color: '#5e5ce6', tab: 'sleep',
      title: 'Protect tonight’s sleep window',
      text: `Your last night (ending ${fmtDay(sl.date, { weekday: 'short' })}) was ${fmtDur(sl.rec.asleepMin)} asleep — ${fmtDur(goal - sl.rec.asleepMin)} short of your ${fmtDur(goal)} goal. An earlier wind-down is the highest-leverage move today.`,
    };
  }
  const rhr = latestMetric('resting_heart_rate');
  if (rhr) {
    const a = windowValues('resting_heart_rate', 30, today);
    const base = avg(a);
    if (base && rhr.v > base * 1.07) return { icon: 'heart', color: '#ff375f', tab: 'heart', title: 'Take it easier today', text: `Resting heart rate is ${Math.round(rhr.v)} bpm, above your 30-day baseline of ${Math.round(base)} bpm. Keep intensity moderate and prioritise recovery.` };
  }
  const stepsGoal = settingNum('stepsGoal', 8000);
  const stepsY = dailyVal('steps', yesterday);
  if (stepsY != null && stepsY < stepsGoal * 0.6) {
    return { icon: 'steps', color: '#ff9500', tab: 'activity', title: 'Add a walk today', text: `Yesterday you logged ${fmtNum(Math.round(stepsY))} of ${fmtNum(stepsGoal)} steps. A short walk today gets you back toward your goal.` };
  }
  return { icon: 'check', color: '#30d158', tab: 'summary', title: 'You’re on track today', text: 'Sleep, recovery and movement look steady against your recent baseline. Keep the routine going.' };
}

function buildInsights() {
  const d = STATE.data;
  const today = d.today;
  const yesterday = addDaysISO(today, -1);
  const rd = readinessModel();
  const focus = computeFocus();

  const focusCard = `<div class="card pad-lg" style="border-color:color-mix(in srgb, ${focus.color} 28%, transparent)">
    <div class="focus-row">
      <span class="ico lg" style="--c:${focus.color}">${svgUse(focus.icon)}</span>
      <div><div class="eyebrow">Today’s focus</div><div class="card-title" style="font-size:20px;margin-top:4px">${esc(focus.title)}</div><div class="metric-sub" style="font-size:13.5px;margin-top:6px">${esc(focus.text)}</div></div>
      <button type="button" class="btn small" data-tab="${focus.tab}">Open ${svgUse('arrow-right')}</button>
    </div>
  </div>`;

  const readinessParts = rd.parts.map(p => `<div class="ring-row"><span class="ico sm" style="--c:${p.color}">${svgUse(p.icon)}</span><div class="info"><div class="row between"><span class="nm">${esc(p.label)}</span><span class="vl" style="font-weight:750;font-size:15px">${p.score}</span></div><div class="progress"><span style="width:${p.score}%;background:${p.color}"></span></div><div class="tiny mt-4">${esc(p.detail)} · weight ${rd.totalW ? Math.round(p.weight / rd.totalW * 100) : p.weight}%</div></div></div>`).join('');
  const readinessCard = `<div class="card">
    <div class="card-head"><div><div class="card-title">${svgUse('insights')} Readiness breakdown</div><div class="card-sub">Deterministic estimate from your own data — not medical advice</div></div></div>
    ${rd.score != null ? `<div class="row" style="gap:20px;align-items:center;flex-wrap:nowrap"><div class="ring-wrap">${ringSVG(rd.score / 100, scoreColor(rd.score), 112, 10)}<div class="ring-center"><div class="ring-score" style="font-size:26px">${rd.score}</div><div class="ring-label">Readiness</div></div></div><div class="tiny" style="flex:1">Weighted across the factors that have data today. Sleep is weighted highest; missing factors are excluded and weights are renormalised.</div></div><div class="rings-list mt-16">${readinessParts}</div>` : `<div class="empty"><b>Not enough data yet</b>Wear a device for a night of sleep and a few vitals to calculate readiness.</div>`}
  </div>`;

  const trendDefs = [
    { metric: 'sleep', label: 'Sleep', icon: 'sleep', color: '#5e5ce6', end: today, good: 'up', isSleep: true },
    { metric: 'steps', label: 'Steps', icon: 'steps', color: '#ff9500', end: yesterday, good: 'up' },
    { metric: 'resting_heart_rate', label: 'Resting heart rate', icon: 'heart', color: '#ff375f', end: yesterday, good: 'down' },
    { metric: 'active_energy', label: 'Active energy', icon: 'flame', color: '#ff375f', end: yesterday, good: 'up' },
    { metric: 'weight', label: 'Weight', icon: 'scale', color: '#ffd60a', end: yesterday, good: 'neutral' },
  ];
  const trendCards = [];
  for (const t of trendDefs) {
    const cur = windowValues(t.metric, 7, t.end);
    const prev = windowValues(t.metric, 7, addDaysISO(t.end, -7));
    if (!cur.length) continue;
    const curAvg = avg(cur), prevAvg = prev.length ? avg(prev) : null;
    const delta = prevAvg != null ? curAvg - prevAvg : null;
    let valueTxt, deltaTxt, detailTxt, unitTxt = '';
    if (t.isSleep) {
      valueTxt = fmtDur(curAvg);
      deltaTxt = delta != null ? `${delta >= 0 ? '+' : '−'}${fmtDur(Math.abs(delta))}` : 'No prior week';
      detailTxt = `Average asleep per night over the last 7 nights vs the prior 7. Goal ${fmtDur(settingNum('sleepGoalMin', 420))}.`;
    } else if (t.metric === 'steps') {
      valueTxt = fmtNum(Math.round(curAvg)); unitTxt = 'steps/day';
      deltaTxt = delta != null ? `${delta >= 0 ? '+' : '−'}${fmtNum(Math.round(Math.abs(delta)))}` : 'No prior week';
      detailTxt = `Daily average over the last 7 complete days vs the prior 7. Goal ${fmtNum(settingNum('stepsGoal', 8000))}.`;
    } else if (t.metric === 'resting_heart_rate') {
      valueTxt = Math.round(curAvg) + ' bpm';
      deltaTxt = delta != null ? `${delta >= 0 ? '+' : '−'}${Math.round(Math.abs(delta))} bpm` : 'No prior week';
      detailTxt = 'Lower is generally better for the same conditions; compare with your own baseline.';
    } else if (t.metric === 'active_energy') {
      valueTxt = fmtNum(Math.round(curAvg)) + ' kcal';
      deltaTxt = delta != null ? `${delta >= 0 ? '+' : '−'}${fmtNum(Math.round(Math.abs(delta)))} kcal` : 'No prior week';
      detailTxt = 'Daily active energy over the last 7 complete days vs the prior 7.';
    } else {
      valueTxt = fmtNum(curAvg, 1) + ' lb';
      deltaTxt = delta != null ? `${delta >= 0 ? '+' : '−'}${fmtNum(Math.abs(delta), 1)} lb` : 'No prior week';
      detailTxt = settingNum('weightGoalLb', 0) ? `Goal ${fmtNum(settingNum('weightGoalLb', 0), 0)} lb.` : 'Average over the last 7 complete days vs the prior 7.';
    }
    let cls = 'neutral';
    if (delta != null && t.good !== 'neutral' && Math.abs(delta) > 0.0001) {
      const good = (t.good === 'up' && delta > 0) || (t.good === 'down' && delta < 0);
      cls = good ? 'good' : 'bad';
    }
    const arrow = delta == null || Math.abs(delta) < 0.0001 ? '' : `<svg><use href="#i-arrow-${delta > 0 ? 'up' : 'down'}"/></svg>`;
    const sparkVals = dailySeries(t.metric, 30).map(x => x.v);
    trendCards.push(`<div class="card">
      <div class="card-head"><div class="card-title"><span class="ico sm" style="--c:${t.color}">${svgUse(t.icon)}</span> ${esc(t.label)}</div><span class="delta ${cls}">${arrow}${esc(deltaTxt)}</span></div>
      <div class="metric-value">${valueTxt}${unitTxt ? `<span class="unit">${unitTxt}</span>` : ''}</div>
      <div class="metric-sub">${esc(detailTxt)}</div>
      <div class="mt-12" style="height:40px">${sparkline(sparkVals, t.color, 260, 40)}</div>
    </div>`);
  }
  if (!trendCards.length) trendCards.push(emptyCard('insights', '#af52de', 'Not enough data for trends', 'Trends appear once there are readings across more than one day.'));

  // Sleep consistency
  const slStats = sleepStats(sleepSeries(30));
  const consistencyCard = slStats ? `<div class="card">
    <div class="card-head"><div><div class="card-title">${svgUse('sleep')} Sleep consistency</div><div class="card-sub">Last 30 nights</div></div></div>
    <div class="stat-row">
      <div class="stat"><div class="k">Avg asleep</div><div class="v">${fmtDur(slStats.avgAsleep)}</div><div class="s">${slStats.count} nights</div></div>
      <div class="stat"><div class="k">Avg bedtime</div><div class="v">${slStats.bed ? slStats.bed.label : '—'}</div><div class="s">±${slStats.bed ? slStats.bed.sd : '—'} min</div></div>
    </div>
    <div class="note mt-12">${slStats.bed && slStats.bed.sd <= 45 ? 'Your sleep timing is consistent, which supports recovery.' : 'Your bedtime varies more than 45 minutes. A steadier wind-down window is a good next step.'}</div>
  </div>` : '';

  const sync = d.sync || {};
  const coverageCard = `<div class="card">
    <div class="card-head"><div><div class="card-title">${svgUse('data')} Data coverage</div><div class="card-sub">${d.first_date ? fmtDay(d.first_date, { weekday: 'short' }) + ' → ' + fmtDay(d.last_date, { weekday: 'short' }) : 'No dates yet'}</div></div></div>
    <div class="stat-row">
      <div class="stat"><div class="k">Samples</div><div class="v">${fmtNum(d.sample_count || 0)}</div></div>
      <div class="stat"><div class="k">First day</div><div class="v" style="font-size:15px">${d.first_date ? fmtDayShort(d.first_date) : '—'}</div></div>
      <div class="stat"><div class="k">Last day</div><div class="v" style="font-size:15px">${d.last_date ? fmtDayShort(d.last_date) : '—'}</div></div>
    </div>
    <div class="note mt-12">Snapshot ${sync.last_sync ? 'synced ' + fmtAgo(Math.max(0, Date.now() / 1000 - sync.last_sync)) : 'not yet synced'}. A stale sync would make today’s figures look low.</div>
  </div>`;

  const html = `<div>
    ${pageHead('Insights', 'Trends and readiness computed from your own data. No guessing, no opaque scores.')}
    ${focusCard}
    <div class="grid cols-2 mt-16">${readinessCard}${consistencyCard || coverageCard}</div>
    <div class="section-title"><span>7-day trends</span><span class="section-sub">vs prior 7 days</span></div>
    <div class="grid cols-2">${trendCards.join('')}</div>
    ${consistencyCard ? `<div class="mt-16">${coverageCard}</div>` : ''}
    <div class="note mt-16">Trends compare the last 7 complete days (sleep uses the last 7 nights) with the 7 days before that. A card is shown only when there is data in the window; sparse readings are not interpolated.</div>
  </div>`;
  return { html, draw: null };
}

/* ------------------------------------------------------------------ *
 * Log
 * ------------------------------------------------------------------ */
function scaleHTML(group, title, options, value) {
  return `<div>
    <span class="form-label">${esc(title)}</span>
    <div class="scale" role="group" aria-label="${esc(title)}">${options.map((o, i) => `<button type="button" data-scale="${group}" data-value="${i + 1}" class="${Number(value) === i + 1 ? 'on' : ''}" aria-pressed="${Number(value) === i + 1}"><span class="emo">${i + 1}</span>${esc(o.label)}</button>`).join('')}</div>
    <input type="hidden" name="${group}" id="in-${group}" value="${value || ''}">
  </div>`;
}
function buildLog() {
  const d = STATE.data;
  const today = d.today;
  const c = d.checkins?.[today] || {};
  const mm = d.manualMetrics || {};
  const metricOptions = Object.entries(mm).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('');
  const firstSpec = mm.weight || Object.values(mm)[0] || { unit: '' };
  const checkins = Object.entries(d.checkins || {}).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 14);
  const historyRows = checkins.map(([date, ci]) => {
    const bits = [];
    if (ci.mood) bits.push(`Mood ${MOOD[ci.mood - 1]?.label || ci.mood}`);
    if (ci.energy) bits.push(`Energy ${ENERGY[ci.energy - 1]?.label || ci.energy}`);
    if (ci.stress) bits.push(`Stress ${STRESS[ci.stress - 1]?.label || ci.stress}`);
    if (ci.water_oz != null) bits.push(`${fmtNum(ci.water_oz, 0)} oz water`);
    if (ci.caffeine_mg != null) bits.push(`${fmtNum(ci.caffeine_mg, 0)} mg caffeine`);
    return `<div class="log-item"><div class="grow"><div class="lt">${fmtDay(date, { weekday: 'short', year: true })}${date === today ? ' <span class="pill blue">Today</span>' : ''}</div><div class="ls">${esc(bits.join(' · ') || 'Saved check-in')}${ci.notes ? `<br>“${esc(ci.notes)}”` : ''}</div></div><span class="when">${ci.updated_at ? fmtTime(new Date(ci.updated_at).getTime() / 1000) : ''}</span></div>`;
  }).join('');

  const html = `<div>
    ${pageHead('Log', 'A quick daily check-in and manual measurements. Everything here stays on your Sealth server.', `<button type="button" class="btn small" data-tab="vitals">${svgUse('vitals')} Vitals</button>`)}
    <div class="grid cols-2">
      <div class="card pad-lg">
        <div class="card-head"><div><div class="card-title"><span class="ico sm" style="--c:#34c759">${svgUse('log')}</span> Daily check-in</div><div class="card-sub" id="checkin-sub">${d.checkins?.[today] ? 'Today is saved — edit and save again to update.' : 'How are you doing today?'}</div></div></div>
        <form data-form="checkin" id="checkin-form" class="stack" style="gap:14px">
          <div class="field" style="max-width:190px"><label for="checkin-date">Date</label><input type="date" name="date" id="checkin-date" value="${today}" max="${today}"></div>
          ${scaleHTML('mood', 'Mood', MOOD, c.mood)}
          ${scaleHTML('energy', 'Energy', ENERGY, c.energy)}
          ${scaleHTML('stress', 'Stress', STRESS, c.stress)}
          <div class="form-grid">
            <div class="field"><label for="in-water">Water (oz)</label><input type="number" name="water_oz" id="in-water" min="0" max="400" step="1" inputmode="decimal" placeholder="e.g. 64" value="${c.water_oz ?? ''}"></div>
            <div class="field"><label for="in-caffeine">Caffeine (mg)</label><input type="number" name="caffeine_mg" id="in-caffeine" min="0" max="2000" step="1" inputmode="decimal" placeholder="e.g. 180" value="${c.caffeine_mg ?? ''}"></div>
          </div>
          <div class="field"><label for="in-notes">Notes</label><textarea name="notes" id="in-notes" maxlength="1000" placeholder="Sleep, symptoms, workout, what you ate…">${esc(c.notes || '')}</textarea></div>
          <div class="row between"><span class="tiny">Scale: 1 = low · 5 = high</span><button type="submit" class="btn primary">${svgUse('check')} Save check-in</button></div>
        </form>
      </div>
      <div class="stack">
        <div class="card">
          <div class="card-head"><div><div class="card-title">${svgUse('plus')} Manual measurement</div><div class="card-sub">Weight, blood pressure, glucose, temperature</div></div></div>
          <form data-form="manual" class="form-grid">
            <div class="field"><label for="log-manual-metric">Measurement</label><select name="metric" id="log-manual-metric">${metricOptions}</select></div>
            <div class="field"><label for="log-manual-date">Date</label><input type="date" name="date" id="log-manual-date" value="${today}" max="${today}" required></div>
            <div class="field"><label for="log-manual-value">Value <span id="log-manual-unit" class="hint">${esc(firstSpec.unit || '')}</span></label><input type="number" name="value" id="log-manual-value" step="any" inputmode="decimal" required placeholder="Value"></div>
            <div class="field"><label for="log-manual-note">Note</label><input type="text" name="note" id="log-manual-note" maxlength="200" placeholder="Optional"></div>
            <div class="field"><span></span><button type="submit" class="btn primary">${svgUse('plus')} Add reading</button></div>
          </form>
        </div>
        <div class="card">
          <div class="card-head"><div><div class="card-title">${svgUse('clock')} Recent check-ins</div><div class="card-sub">${checkins.length} saved</div></div></div>
          ${historyRows ? `<div class="log-list">${historyRows}</div>` : `<div class="empty"><b>No check-ins yet</b>Your first daily check-in will appear here.</div>`}
        </div>
      </div>
    </div>
    <div class="note mt-16">Check-ins are stored in <span class="mono">app.db</span> on your Sealth server and exported with your health data.</div>
  </div>`;
  return { html, draw: null };
}

/* ------------------------------------------------------------------ *
 * Data & Settings
 * ------------------------------------------------------------------ */
function buildData() {
  const d = STATE.data;
  const sync = d.sync || {};
  const age = sync.last_sync ? Math.max(0, Date.now() / 1000 - sync.last_sync) : (sync.db_mtime ? Math.max(0, Date.now() / 1000 - sync.db_mtime) : null);
  const stale = age == null || age > 900;
  const sources = d.sources || [];
  const s = d.settings || {};
  const sleepH = (Number(s.sleepGoalMin) || 420) / 60;
  const swState = 'serviceWorker' in navigator ? (navigator.serviceWorker.controller ? 'active' : 'registered (reload to activate)') : 'unsupported';
  const html = `<div>
    ${pageHead('Data & Settings', 'Sync health, sources, goals, export and app installation.')}
    <div class="grid cols-2">
      <div class="card">
        <div class="card-head"><div><div class="card-title"><span class="ico sm" style="--c:${stale ? '#ff9f0a' : '#34c759'}">${svgUse('data')}</span> Health snapshot</div><div class="card-sub">Read-only health database</div></div><span class="pill ${stale ? 'warn' : 'good'}">${stale ? 'Check sync' : 'Fresh'}</span></div>
        <div class="kpis">
          <div class="kpi"><div class="k">Last sync</div><div class="v" style="font-size:15px">${sync.last_sync ? fmtAgo(age) : 'Never'}</div><div class="s">${sync.last_sync ? esc(fmtStamp(sync.last_sync_iso)) : 'timer not run'}</div></div>
          <div class="kpi"><div class="k">Samples</div><div class="v">${fmtNum(d.sample_count || 0)}</div><div class="s">rows in snapshot</div></div>
          <div class="kpi"><div class="k">Coverage</div><div class="v" style="font-size:15px">${d.first_date ? esc(fmtDayShort(d.first_date)) + ' → ' + esc(fmtDayShort(d.last_date)) : '—'}</div><div class="s">${d.first_date ? fmtDay(d.first_date, { year: true }) + ' onward' : ''}</div></div>
          <div class="kpi"><div class="k">Snapshot</div><div class="v" style="font-size:15px">${sync.db_mtime_iso ? esc(fmtAgo(Math.max(0, Date.now() / 1000 - sync.db_mtime))) : '—'}</div><div class="s">${sync.db_bytes ? Math.round(sync.db_bytes / 1024) + ' KB' : ''}</div></div>
        </div>
        ${stale ? `<div class="note warn mt-12"><b>Sync looks stale.</b> The database is more than 15 minutes old.</div>` : `<div class="note mt-12">The data comes from the shared SQLite database written by the ingest API on this server.</div>`}
      </div>
      <div class="card">
        <div class="card-head"><div><div class="card-title">${svgUse('clock')} Sources</div><div class="card-sub">${sources.length} ingest source${sources.length === 1 ? '' : 's'}</div></div></div>
        ${sources.length ? `<div class="tblwrap"><table><thead><tr><th>Source</th><th class="num">Rows</th><th>Newest sample</th><th>Last upload</th></tr></thead><tbody>${sources.map(src => `<tr><td>${esc(src.label)}</td><td class="num">${fmtNum(src.samples)}</td><td class="nowrap">${esc(fmtStamp(src.last_sample))}</td><td class="nowrap">${esc(fmtStamp(src.last_received))}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><b>No sources yet</b>Ingest has not delivered data.</div>'}
        <div class="note mt-12">Apple Health sends sleep stages, heart rate, SpO₂, resting heart rate, wrist temperature and steps via the Shortcuts ingest (no active energy yet). TicWatch sends steps, heart rate, distance, active energy, floors and elevation through Health Services. The ESP32 watch sends step snapshots. Newest sample shows the latest timestamp any metric from that source has covered.</div>
      </div>
    </div>

    <div class="section-title"><span>Goals &amp; profile</span></div>
    <div class="card">
      <form data-form="settings" id="settings-form" class="form-grid">
        <div class="field"><label for="set-name">Display name</label><input type="text" name="name" id="set-name" maxlength="40" value="${esc(s.name || 'User')}"></div>
        <div class="field"><label for="set-sleep">Sleep goal (hours)</label><input type="number" name="sleepHours" id="set-sleep" min="4" max="12" step="0.25" value="${Number(sleepH.toFixed(2))}" required></div>
        <div class="field"><label for="set-steps">Steps goal</label><input type="number" name="stepsGoal" id="set-steps" min="1000" max="50000" step="500" value="${Number(s.stepsGoal) || 8000}" required></div>
        <div class="field"><label for="set-active">Active energy goal (kcal)</label><input type="number" name="activeGoal" id="set-active" min="100" max="4000" step="50" value="${Number(s.activeGoal) || 500}" required></div>
        <div class="field"><label for="set-weight">Weight goal (lb, optional)</label><input type="number" name="weightGoalLb" id="set-weight" min="40" max="700" step="0.5" value="${esc(s.weightGoalLb || '')}" placeholder="Optional"></div>
        <div class="field"><label for="set-units">Distance units</label><select name="units" id="set-units"><option value="imperial" ${s.units !== 'metric' ? 'selected' : ''}>Imperial</option><option value="metric" ${s.units === 'metric' ? 'selected' : ''}>Metric</option></select></div>
        <div class="field"><span></span><button type="submit" class="btn primary">${svgUse('check')} Save settings</button></div>
      </form>
    </div>

    <div class="section-title"><span>App &amp; export</span></div>
    <div class="grid cols-3">
      <div class="card">
        <div class="card-head"><div><div class="card-title">${svgUse('install')} Install as app</div><div class="card-sub">PWA · standalone · offline-ready</div></div></div>
        <div class="metric-sub">Add Health to your home screen or dock. It opens full-screen, keeps the last synced snapshot available offline, and keeps the last synced snapshot available offline.</div>
        <div class="row mt-12"><button type="button" class="btn primary" data-action="install" ${STATE.installPrompt ? '' : 'disabled'}>${svgUse('download')} ${STATE.installPrompt ? 'Install Health' : 'Use browser install menu'}</button></div>
        <div class="tiny mt-8">Service worker: ${esc(swState)}</div>
      </div>
      <div class="card">
        <div class="card-head"><div><div class="card-title">${svgUse('download')} Export data</div><div class="card-sub">Your data, no lock-in</div></div></div>
        <div class="metric-sub">Download daily aggregates and sleep nights as CSV, or the full payload as JSON.</div>
        <div class="row mt-12"><a class="btn" href="/api/export.csv" download>${svgUse('download')} CSV</a><a class="btn" href="/api/export.json" download>${svgUse('download')} JSON</a></div>
      </div>
      <div class="card">
        <div class="card-head"><div><div class="card-title">${svgUse('clock')} Aggregation</div><div class="card-sub">All sources, duplicates removed</div></div></div>
        <div class="metric-sub">Devices are combined across the day. Where two sources cover the same time, sums (steps, active energy) take the higher reading for that slice and averages take source priority TicWatch → Apple Health → iPhone → ESP32 watch. Non-overlapping time adds together. Whole-day watch totals are used only when a day has no interval data.</div>
      </div>
    </div>

    <p class="tiny mt-20">Sealth ${esc(d.version || '')} · Self-hosted · Local time ${esc(d.tz)}. This app is a personal record, not a medical device.</p>
  </div>`;
  return { html, draw: null };
}

/* ------------------------------------------------------------------ *
 * Render + interaction
 * ------------------------------------------------------------------ */
function buildCurrent() {
  switch (STATE.tab) {
    case 'activity': return buildActivity();
    case 'sleep': return buildSleep();
    case 'heart': return buildHeart();
    case 'vitals': return buildVitals();
    case 'insights': return buildInsights();
    case 'log': return buildLog();
    case 'data': return buildData();
    case 'browse': return buildBrowse();
    default: return buildSummary();
  }
}

function updateChrome() {
  $$('.nav-item').forEach(btn => btn.classList.toggle('active', btn.dataset.nav === STATE.tab));
  $$('.tab').forEach(btn => {
    const nav = btn.dataset.nav;
    const active = nav === STATE.tab || (nav === 'browse' && ['vitals', 'insights', 'log', 'data', 'browse'].includes(STATE.tab));
    btn.classList.toggle('active', active);
  });
  const foot = $('#side-foot');
  if (foot) {
    if (!STATE.data) {
      foot.innerHTML = `<span class="sync-dot stale"></span><b>Loading data…</b>`;
    } else {
      const sync = STATE.data.sync || {};
      const age = sync.last_sync ? Math.max(0, Date.now() / 1000 - sync.last_sync) : (sync.db_mtime ? Math.max(0, Date.now() / 1000 - sync.db_mtime) : null);
      const stale = age == null || age > 900;
      foot.innerHTML = `<span class="sync-dot ${stale ? 'stale' : ''}"></span><b>${age == null ? 'Not synced' : 'Synced ' + fmtAgo(age)}</b><br>${fmtNum(STATE.data.sample_count || 0)} samples · v${esc(STATE.data.version || '')}`;
    }
  }
  const banner = $('#offline-banner');
  if (banner) banner.hidden = !STATE.offline;
}

function render() {
  const view = $('#view');
  if (!STATE.data) {
    view.innerHTML = STATE.loading ? `<div class="loading"><div class="spinner"></div>Loading your health data…</div>` : `<div class="card error-card"><span class="ico xl" style="--c:#ff375f">${svgUse('wifi-off')}</span><h1>Health data unavailable</h1><p>${esc(STATE.error || 'The app could not load /api/health.')}</p><p class="tiny">Check that the Sealth service is running and that this device can reach it.</p><button type="button" class="btn primary" data-action="retry">Retry</button></div>`;
    updateChrome();
    return;
  }
  let built;
  try {
    built = buildCurrent();
  } catch (err) {
    console.error(err);
    view.innerHTML = `<div class="card error-card"><h1>Something went wrong</h1><p>${esc(err.message || String(err))}</p><button type="button" class="btn primary" data-action="retry">Reload</button></div>`;
    updateChrome();
    return;
  }
  view.innerHTML = built.html;
  updateChrome();
  bindTips(view);
  if (built.draw) {
    requestAnimationFrame(() => {
      try { built.draw(); bindTips(view); } catch (err) { console.error('draw failed', err); }
    });
  }
}

async function refresh() {
  const res = await fetch('/api/health', { headers: { 'Accept': 'application/json' }, cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  STATE.data = data;
  STATE.offline = navigator.onLine === false;
  STATE.error = null;
  try {
    localStorage.setItem('health:last', JSON.stringify({ savedAt: Date.now(), data }));
    localStorage.setItem('health:lastAt', String(Date.now()));
  } catch (_) { /* storage may be full or blocked */ }
  return data;
}
function loadCached() {
  try {
    const raw = localStorage.getItem('health:last');
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.data && parsed.data.daily) {
      STATE.data = parsed.data;
      STATE.offline = true;
      return true;
    }
  } catch (_) { /* ignore */ }
  return false;
}

async function boot() {
  const hash = (location.hash || '').replace(/^#/, '');
  STATE.tab = TABS.includes(hash) ? hash : 'summary';
  STATE.loading = true;
  render();
  try {
    await refresh();
  } catch (err) {
    if (!loadCached()) {
      STATE.error = err.message || 'Network error';
      STATE.loading = false;
      render();
      return;
    }
  }
  STATE.loading = false;
  render();
  initPWA();
  setInterval(async () => {
    if (document.hidden || !navigator.onLine) return;
    if (STATE.tab === 'log' && $('#view').querySelector('input:focus, textarea:focus, select:focus')) return;
    try { await refresh(); if (STATE.tab !== 'log') render(); } catch (_) { /* keep last data */ }
  }, 120000);
}

function navTo(tab) {
  if (tab === 'more' || tab === 'browse') tab = 'browse';
  if (!TABS.includes(tab)) tab = 'summary';
  if (STATE.tab === tab && location.hash === '#' + tab) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  STATE.tab = tab;
  if (tab === 'activity') STATE.day = null;
  history.pushState({ tab }, '', '#' + tab);
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function handleScale(btn) {
  const group = btn.dataset.scale;
  const val = Number(btn.dataset.value);
  const hidden = $('#in-' + group);
  if (!hidden) return;
  const isOn = btn.classList.contains('on');
  $$(`[data-scale="${group}"]`).forEach(b => { b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); });
  if (isOn) {
    hidden.value = '';
  } else {
    btn.classList.add('on');
    btn.setAttribute('aria-pressed', 'true');
    hidden.value = String(val);
  }
}

function fillCheckinForm(date) {
  const c = STATE.data?.checkins?.[date] || {};
  $$('#checkin-form [data-scale]').forEach(btn => {
    const on = Number(btn.dataset.value) === Number(c[btn.dataset.scale] || 0);
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  for (const g of ['mood', 'energy', 'stress']) {
    const el = $('#in-' + g);
    if (el) el.value = c[g] ?? '';
  }
  const water = $('#in-water'), caffeine = $('#in-caffeine'), notes = $('#in-notes'), sub = $('#checkin-sub');
  if (water) water.value = c.water_oz ?? '';
  if (caffeine) caffeine.value = c.caffeine_mg ?? '';
  if (notes) notes.value = c.notes || '';
  if (sub) sub.textContent = STATE.data?.checkins?.[date] ? 'Saved — edit and save again to update.' : 'How are you doing on this day?';
}

async function submitCheckin(form) {
  const fd = new FormData(form);
  const numOrNull = v => (v === '' || v == null ? null : Number(v));
  const body = {
    date: fd.get('date') || STATE.data.today,
    mood: numOrNull(fd.get('mood')),
    energy: numOrNull(fd.get('energy')),
    stress: numOrNull(fd.get('stress')),
    water_oz: numOrNull(fd.get('water_oz')),
    caffeine_mg: numOrNull(fd.get('caffeine_mg')),
    notes: String(fd.get('notes') || '').trim() || null,
  };
  if (body.mood == null && body.energy == null && body.stress == null && body.water_oz == null && body.caffeine_mg == null && !body.notes) {
    notification('Add at least one field before saving');
    return;
  }
  await apiPost('/api/checkin', body);
  await refresh();
  const y = window.scrollY;
  STATE.tab = 'log';
  render();
  window.scrollTo(0, y);
  notification('Check-in saved');
}

async function submitManual(form) {
  const fd = new FormData(form);
  const body = {
    date: fd.get('date') || STATE.data.today,
    metric: fd.get('metric'),
    value: Number(fd.get('value')),
    note: String(fd.get('note') || '').trim() || null,
  };
  if (!Number.isFinite(body.value)) { notification('Enter a numeric value'); return; }
  await apiPost('/api/manual', body);
  await refresh();
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
  notification('Reading saved');
}

async function submitSettings(form) {
  const fd = new FormData(form);
  const hours = Number(fd.get('sleepHours'));
  const body = {
    name: String(fd.get('name') || '').trim() || 'User',
    sleepGoalMin: Math.round(hours * 60),
    stepsGoal: Math.round(Number(fd.get('stepsGoal'))),
    activeGoal: Math.round(Number(fd.get('activeGoal'))),
    weightGoalLb: fd.get('weightGoalLb') ? Number(fd.get('weightGoalLb')) : '',
    units: String(fd.get('units') || 'imperial'),
  };
  await apiPost('/api/settings', body);
  await refresh();
  render();
  notification('Settings saved');
}

async function deleteManual(id) {
  if (!id) return;
  try {
    await apiPost('/api/manual/delete', { id: Number(id) });
    await refresh();
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
    notification('Reading deleted');
  } catch (err) {
    notification(err.message || 'Delete failed');
  }
}

async function apiPost(path, body) {
  let res;
  try {
    res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch (err) {
    throw new Error('Network error — try again when online');
  }
  let j = null;
  try { j = await res.json(); } catch (_) { /* ignore */ }
  if (!res.ok) throw new Error(j && j.error ? j.error : `Request failed (${res.status})`);
  return j;
}

/* ------------------------------------------------------------------ *
 * PWA
 * ------------------------------------------------------------------ */
function initPWA() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').then(reg => {
      if (STATE.tab === 'data') render();
    }).catch(err => console.warn('SW registration failed', err));
  }
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    STATE.installPrompt = e;
    const btn = $('#install-btn');
    if (btn) btn.hidden = false;
    if (STATE.tab === 'data') render();
  });
  window.addEventListener('appinstalled', () => {
    STATE.installPrompt = null;
    const btn = $('#install-btn');
    if (btn) btn.hidden = true;
    notification('Health installed');
    if (STATE.tab === 'data') render();
  });
  updateInstallBtn();
}
function updateInstallBtn() {
  const btn = $('#install-btn');
  if (!btn) return;
  const standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  btn.hidden = !STATE.installPrompt || standalone;
}
async function installApp() {
  if (!STATE.installPrompt) { notification('Use your browser’s Install / Add to Home Screen menu'); return; }
  const prompt = STATE.installPrompt;
  STATE.installPrompt = null;
  prompt.prompt();
  try { await prompt.userChoice; } catch (_) { /* ignore */ }
  updateInstallBtn();
  if (STATE.tab === 'data') render();
}

/* ------------------------------------------------------------------ *
 * Event wiring
 * ------------------------------------------------------------------ */
document.addEventListener('click', e => {
  const nav = e.target.closest('[data-nav]');
  if (nav) { navTo(nav.dataset.nav); return; }
  const tab = e.target.closest('[data-tab]');
  if (tab) { navTo(tab.dataset.tab); return; }
  const rng = e.target.closest('[data-range]');
  if (rng) { STATE.range = rng.dataset.range; render(); return; }
  const met = e.target.closest('[data-metric]');
  if (met) { STATE.metric = met.dataset.metric; STATE.day = null; render(); return; }
  const day = e.target.closest('[data-day]');
  if (day) { STATE.day = day.dataset.day; render(); return; }
  const night = e.target.closest('[data-night]');
  if (night && !night.closest('.chart')) { STATE.sleepNight = night.dataset.night; render(); return; }
  const hday = e.target.closest('[data-heart-day]');
  if (hday) { STATE.heartDay = hday.dataset.heartDay; render(); return; }
  const scale = e.target.closest('[data-scale]');
  if (scale) { handleScale(scale); return; }
  const del = e.target.closest('[data-delete-manual]');
  if (del) { deleteManual(del.dataset.deleteManual); return; }
  const act = e.target.closest('[data-action]');
  if (act) {
    const a = act.dataset.action;
    if (a === 'install') installApp();
    else if (a === 'retry') { STATE.loading = true; STATE.error = null; render(); refresh().then(() => { STATE.loading = false; render(); }).catch(err => { STATE.loading = false; STATE.error = err.message; render(); }); }
  }
});

document.addEventListener('submit', async e => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  const btn = form.querySelector('button[type="submit"]');
  if (btn) btn.disabled = true;
  try {
    const kind = form.dataset.form;
    if (kind === 'checkin') await submitCheckin(form);
    else if (kind === 'manual') await submitManual(form);
    else if (kind === 'settings') await submitSettings(form);
  } catch (err) {
    notification(err.message || 'Save failed');
  } finally {
    if (btn && btn.isConnected) btn.disabled = false;
  }
});

document.addEventListener('change', e => {
  if (e.target.id === 'checkin-date') fillCheckinForm(e.target.value);
  if (e.target.id === 'manual-metric' || e.target.id === 'log-manual-metric') {
    const sel = e.target;
    const spec = STATE.data?.manualMetrics?.[sel.value];
    const unitEl = sel.id === 'manual-metric' ? $('#manual-unit') : $('#log-manual-unit');
    if (unitEl && spec) unitEl.textContent = spec.unit || '';
  }
});

window.addEventListener('popstate', () => {
  const hash = (location.hash || '').replace(/^#/, '');
  STATE.tab = TABS.includes(hash) ? hash : 'summary';
  render();
});
window.addEventListener('online', () => { STATE.offline = false; updateChrome(); });
window.addEventListener('offline', () => { STATE.offline = true; updateChrome(); });

let resizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (!STATE.data) return;
    const active = document.activeElement;
    if (active && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName)) return;
    render();
  }, 180);
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && navigator.onLine && STATE.data) {
    refresh().then(() => { if (STATE.tab !== 'log') render(); }).catch(() => {});
  }
});

boot();
