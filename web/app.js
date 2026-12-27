"use strict";
// Page addresses, referrers and event names come from strangers, so text is only ever set with textContent.
const $ = (id) => document.getElementById(id);
const DAY = 86400;
/** Set when this page was opened from a share link, which shows one site and can't change it. */
const shareKey = (location.pathname.match(/^\/share\/([^/]+)$/) || [])[1];
const statsPath = () => (shareKey ? `/api/share/${shareKey}/stats` : `/api/stats/${encodeURIComponent(state.site)}`);
const livePath = () => (shareKey ? `/api/share/${shareKey}/live` : `/api/live/${encodeURIComponent(state.site)}`);

function el(tag, props, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k in node && k !== "list") node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...kids);
  return node;
}
function svg(tag, attrs, ...kids) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...kids);
  return node;
}

// ---- words and numbers ----
const whole = new Intl.NumberFormat();
const short = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
const count = (n) => (n < 10000 ? whole.format(n) : short.format(n));
const percent = (x) => `${Math.round(x * 100)}%`;
function length(seconds) {
  const s = Math.round(seconds);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}
let regions;
try { regions = new Intl.DisplayNames(undefined, { type: "region" }); } catch { /* shows the code instead */ }
function country(code) {
  try { return regions.of(code); } catch { return code; }
}
/** Keeps a decimal for small shares, where it matters. */
const share = (a, b) => (!a || !b ? "0%" : a / b < 0.001 ? "<0.1%" : a / b < 0.0995 ? `${Math.round((a / b) * 1000) / 10}%` : percent(a / b));
const plural = (n, one, many) => `${whole.format(n)} ${n === 1 ? one : many}`;

const DIMS = {
  page: { title: "Pages", counts: "Views", index: 0 },
  event: { title: "Events", counts: "Times", index: 1 },
  source: { title: "Sources", counts: "Visits", index: 2, blank: "Direct or unknown" },
  campaign: { title: "Campaigns", counts: "Visits", index: 3 },
  country: { title: "Countries", counts: "Visits", index: 4 },
  browser: { title: "Browsers", counts: "Visits", index: 5 },
  system: { title: "Systems", counts: "Visits", index: 6 },
  device: { title: "Devices", counts: "Visits", index: 7 },
  entry: { title: "Entry pages", counts: "Visits", index: 8 },
  exit: { title: "Exit pages", counts: "Visits", index: 9 },
};
const PANELS = [["page", "entry", "exit"], ["source", "campaign"], ["country"], ["browser", "system", "device"], ["event"]];
const nameOf = (dim, value) => (value === "" ? DIMS[dim].blank || "Unknown" : dim === "country" ? country(value) : value);

const FIGURES = [
  { key: "visitors", label: "Visitors", of: (t) => t.visitors, show: count, chart: true },
  { key: "visits", label: "Visits", of: (t) => t.visits, show: count },
  { key: "views", label: "Page views", of: (t) => t.views, show: count, chart: true },
  { key: "bounce", label: "Bounce rate", of: (t) => (t.visits ? t.bounces / t.visits : 0), show: percent, points: true },
  { key: "time", label: "Average visit", of: (t) => (t.visits ? t.seconds / t.visits : 0), show: length },
];

// ---- time ranges, always in the reader's own time zone ----
const RANGES = [["24h", "24 hours"], ["7d", "7 days"], ["30d", "30 days"], ["90d", "90 days"], ["12m", "12 months"], ["custom", "Custom"]];
const isDay = (text) => /^\d{4}-\d\d-\d\d$/.test(text || "") && !Number.isNaN(Date.parse(text));
const dayText = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Where each chart point starts, where the range ends, and what one point covers. */
function span() {
  const now = new Date(), end = Math.floor(now / 1000) + 1;
  const secs = (...parts) => new Date(...parts).getTime() / 1000;
  const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()];
  if (state.range === "24h") {
    const hour = new Date(now).setMinutes(0, 0, 0) / 1000;
    return { points: Array.from({ length: 24 }, (_, i) => hour - (23 - i) * 3600), to: end, unit: "hour" };
  }
  if (state.range === "12m") return { points: Array.from({ length: 12 }, (_, i) => secs(y, m - 11 + i, 1)), to: end, unit: "month" };
  if (state.range !== "custom") {
    const days = parseInt(state.range, 10);
    return { points: Array.from({ length: days }, (_, i) => secs(y, m, d - days + 1 + i)), to: end, unit: "day" };
  }
  const [fy, fm, fd] = state.from.split("-").map(Number), [ty, tm, td] = state.until.split("-").map(Number);
  const to = Math.min(end, secs(ty, tm - 1, td + 1));
  const length = (to - secs(fy, fm - 1, fd)) / DAY;
  const step = length > 730 ? "month" : length > 180 ? "week" : "day";
  const points = [];
  for (let i = 0; points.length < 1000; i++) {
    const at = step === "month" ? (i ? secs(fy, fm - 1 + i, 1) : secs(fy, fm - 1, fd)) : secs(fy, fm - 1, fd + i * (step === "week" ? 7 : 1));
    if (at >= to) break;
    points.push(at);
  }
  return { points, to, unit: step };
}
function dateText(at, unit, long) {
  const d = new Date(at * 1000);
  if (unit === "hour") return d.toLocaleTimeString([], { hour: "numeric", ...(long && { weekday: "short", minute: "2-digit" }) });
  if (unit === "month") return d.toLocaleDateString([], { month: long ? "long" : "short", ...(long && { year: "numeric" }) });
  const text = d.toLocaleDateString([], { day: "numeric", month: "short", ...(long && unit === "day" && { weekday: "short" }), ...(long && { year: "numeric" }) });
  return long && unit === "week" ? `Week from ${text}` : text;
}

const offsetAt = (at) => -new Date(at * 1000).getTimezoneOffset() * 60;
/** How far the reader's clock is from UTC over a range, with the second of each change. */
function clock(from, to) {
  const out = [{ at: 0, offset: offsetAt(from) }];
  for (let a = from; a < to; a += 7 * DAY) {
    let lo = a, hi = Math.min(to, a + 7 * DAY);
    if (offsetAt(lo) === offsetAt(hi)) continue;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (offsetAt(mid) === offsetAt(a)) lo = mid; else hi = mid;
    }
    out.push({ at: hi, offset: offsetAt(hi) });
  }
  return out.slice(-60);
}

// ---- state, kept in the address so a view can be bookmarked ----
const state = { sites: [], site: "", range: "30d", from: "", until: "", filters: [], metric: "visitors", versus: "", tabs: {}, open: {}, table: false, journey: 3, data: null, span: null };

function readAddress() {
  const p = new URLSearchParams(location.hash.slice(1));
  state.site = p.get("site") || "";
  state.range = RANGES.some(([k]) => k === p.get("range")) ? p.get("range") : "30d";
  [state.from, state.until] = [p.get("from"), p.get("until")];
  if (state.range === "custom" && !(isDay(state.from) && isDay(state.until) && state.from <= state.until && state.from <= dayText(new Date()))) state.range = "30d";
  state.versus = p.get("versus") === "year" ? "year" : "";
  state.filters = [...p].filter(([k]) => Object.hasOwn(DIMS, k)).map(([by, value]) => ({ by, value }));
}
function writeAddress() {
  const p = new URLSearchParams(shareKey ? { range: state.range } : { site: state.site, range: state.range });
  if (state.range === "custom") { p.set("from", state.from); p.set("until", state.until); }
  if (state.versus) p.set("versus", state.versus);
  for (const f of state.filters) p.append(f.by, f.value);
  history.replaceState(null, "", `#${p}`);
}

async function call(path, options) {
  const r = await fetch(path, options);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `The server answered ${r.status}`);
  return r.status === 204 ? null : r.json();
}
const sendJson = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
function complain(e) {
  $("error").textContent = e ? `Couldn’t update: ${e.message}.` : "";
  $("error").hidden = !e;
}

// ---- loading ----
/** The period to compare with: the one just before, or the same dates a year earlier. */
function compared(from, to) {
  if (state.versus !== "year") return { before: Math.max(0, from - (to - from)) };
  const back = (at) => { const d = new Date(at * 1000); d.setFullYear(d.getFullYear() - 1); return Math.max(1, Math.floor(d / 1000)); };
  // A range of more than a year would overlap itself, so the comparison stops where the range starts.
  return { before: back(from), before_to: Math.min(from, back(to)) };
}
let asked = 0;
async function load(quiet) {
  if (!state.site) return;
  const mine = ++asked;
  if (!quiet) $("results").classList.add("waiting");
  const range = span(), { points, to } = range;
  try {
    const data = await call(statsPath(), sendJson("POST", {
      points, to, ...compared(points[0], to), limit: 50, filters: state.filters, clock: clock(points[0], to), journey: state.journey,
    }));
    if (mine !== asked) return;
    state.data = data;
    state.span = range;
    complain(null);
    draw();
  } catch (e) {
    if (mine === asked) complain(e);
  } finally {
    if (mine === asked) $("results").classList.remove("waiting");
  }
}
function change(patch) {
  Object.assign(state, patch);
  writeAddress();
  drawControls();
  load();
}
function toggleFilter(by, value) {
  const has = state.filters.some((f) => f.by === by && f.value === value);
  const rest = state.filters.filter((f) => f.by !== by);
  change({ filters: has ? rest : [...rest, { by, value }] });
}

// ---- drawing ----
function drawControls() {
  $("ranges").replaceChildren(...RANGES.map(([key, label]) =>
    el("button", { type: "button", ariaPressed: String(key === state.range), onclick: () => (key === "custom" ? pickDates() : change({ range: key })) }, label)));
  $("versus").value = state.versus;
  $("dates").hidden = state.range !== "custom";
  $("date-from").value = state.from || ""; $("date-to").value = state.until || "";
  $("date-from").max = $("date-to").max = dayText(new Date());
  $("chips").replaceChildren(...state.filters.map((f) =>
    el("button", { type: "button", title: "Remove filter", ariaLabel: `Remove filter: ${nameOf(f.by, f.value)}`, onclick: () => toggleFilter(f.by, f.value) },
      `${nameOf(f.by, f.value)} ✕`)));
  $("site").replaceChildren(...state.sites.map((s) => el("option", { value: s.id, selected: s.id === state.site }, s.name)));
}

/** Opens the date boxes on the range that was showing. */
function pickDates() {
  if (state.range === "custom") return;
  const { points } = span();
  change({ range: "custom", from: dayText(new Date(points[0] * 1000)), until: dayText(new Date()) });
  $("date-from").focus();
}
function setDates() {
  const from = $("date-from").value, until = $("date-to").value;
  if (!isDay(from) || !isDay(until) || from > dayText(new Date())) return;
  // Picking a start after the end, or the reverse, moves the other one along.
  if (from > until) return change(document.activeElement === $("date-to") ? { from: until, until } : { from, until: from });
  change({ from, until });
}

/** Redraws without losing the reader's place on the keyboard. */
function draw() {
  const held = [$("figures"), $("panels"), $("goals"), $("lengths"), $("journeys"), $("returning")].find((box) => box.contains(document.activeElement));
  const place = held ? [...held.querySelectorAll("button")].indexOf(document.activeElement) : -1;
  drawAll();
  if (held) held.querySelectorAll("button")[place]?.focus({ preventScroll: true });
}

function drawAll() {
  const { now, before, live, events, micros } = state.data;
  $("live").hidden = false;
  $("live").classList.toggle("on", live > 0);
  if ($("here").matches(":popover-open")) drawHere();
  $("live-text").textContent = live ? `${whole.format(live)} here now` : "Nobody here right now";
  $("figures").replaceChildren(...FIGURES.map((f) => {
    const a = f.of(now.totals), b = f.of(before);
    let note = "nothing to compare";
    if (before.visits) {
      const diff = f.points ? Math.round(a * 100) - Math.round(b * 100) : a === b ? 0 : Math.round((a / b - 1) * 100);
      const unit = f.points ? (Math.abs(diff) === 1 ? " point" : " points") : "%";
      const size = Math.abs(diff) < 1000 ? ` ${whole.format(Math.abs(diff))}${unit}` : "";
      // Growth from next to nothing gives a huge, meaningless percentage, so it is left out.
      note = diff ? `${diff > 0 ? "▲" : "▼"}${size} from ${f.show(b)}` : "same as before";
    }
    const kids = [el("span", { className: "label" }, f.label), el("span", { className: "value" }, f.show(a)), el("span", { className: "was" }, note)];
    return f.chart
      ? el("button", { type: "button", className: "figure", ariaPressed: String(state.metric === f.key), onclick: () => { state.metric = f.key; draw(); } }, ...kids)
      : el("div", { className: "figure" }, ...kids);
  }));
  drawTrend(now.points);
  $("panels").replaceChildren(...PANELS.map((dims) => panel(dims, now.panels)), hoursPanel());
  drawGoals();
  drawJourneys();
  drawReturning();
  $("foot").textContent = `${plural(events, "event", "events")} stored. This page’s numbers took ${(micros / 1000).toFixed(micros < 10000 ? 1 : 0)} ms to work out.`;
}

function panel(dims, panels) {
  const dim = state.tabs[dims[0]] || dims[0];
  const rows = panels[DIMS[dim].index];
  const shown = state.open[dim] ? rows : rows.slice(0, 8);
  const top = rows.length ? rows[0].count : 1;
  const box = el("section", { className: "panel", ariaLabel: DIMS[dim].title });
  box.append(el("div", { className: "tabs" }, ...dims.map((d) =>
    el("button", { type: "button", ariaPressed: String(d === dim), onclick: () => { state.tabs[dims[0]] = d; draw(); } }, DIMS[d].title))));
  if (!rows.length) {
    box.append(el("p", { className: "none" }, dim === "event" ? "No custom events in this range. Add data-track to a button to record one."
      : dim === "campaign" ? "No visits with a utm_campaign tag in this range." : "Nothing in this range."));
    return box;
  }
  box.append(el("div", { className: "cols" }, el("span"), el("span", {}, DIMS[dim].counts), el("span", {}, "Visitors")));
  for (const r of shown) {
    const bar = el("i");
    bar.style.width = `${(r.count / top) * 100}%`;
    const on = state.filters.some((f) => f.by === dim && f.value === r.name);
    box.append(el("button", { type: "button", className: "item", ariaPressed: String(on), title: nameOf(dim, r.name), onclick: () => toggleFilter(dim, r.name) },
      el("span", { className: "name" }, bar, el("span", {}, nameOf(dim, r.name))),
      el("span", { className: "n" }, count(r.count)), el("span", { className: "n" }, count(r.visitors))));
  }
  if (rows.length > 8) {
    box.append(el("button", { type: "button", className: "more", onclick: () => { state.open[dim] = !state.open[dim]; draw(); } },
      state.open[dim] ? "Show fewer" : `Show ${rows.length === 50 ? "top 50" : `all ${rows.length}`}`));
  }
  return box;
}

/** Average page views in each hour of the week. */
function hoursPanel() {
  const { insights } = state.data, { points, to } = state.span;
  const box = el("section", { className: "panel", ariaLabel: "Busiest hours" }, el("div", { className: "tabs" }, el("h2", {}, "Busiest hours")));
  if (!insights.hours.some(Boolean)) { box.append(el("p", { className: "none" }, "Nothing in this range.")); return box; }
  // A range rarely has the same number of each weekday, so totals would favour some days.
  const times = new Array(168).fill(0);
  const from = Math.max(points[0], insights.returning.length ? insights.returning[0].at : 0);
  for (let at = from; at < to; at += 3600) {
    const d = new Date(at * 1000);
    times[d.getDay() * 24 + d.getHours()]++;
  }
  const means = insights.hours.map((n, i) => n / Math.max(1, times[i]));
  const most = Math.max(...means);
  const dayName = (d, style) => new Date(2023, 0, 1 + d).toLocaleDateString([], { weekday: style });
  const hourName = (h) => new Date(2023, 0, 1, h).toLocaleTimeString([], { hour: "numeric" });
  const table = el("table", { className: "hours" },
    el("caption", { className: "hide" }, "Average page views in each hour of the week"),
    el("thead", {}, el("tr", {}, el("td"), ...[0, 6, 12, 18].map((h) => el("th", { colSpan: 6, scope: "colgroup" }, hourName(h))))),
    el("tbody", {}, ...[1, 2, 3, 4, 5, 6, 0].map((d) => el("tr", {}, el("th", { scope: "row" }, dayName(d, "short")),
      ...Array.from({ length: 24 }, (_, h) => {
        const mean = means[d * 24 + h];
        const cell = el("td", {}, el("span", { className: "hide" }, mean < 10 ? mean.toFixed(1) : whole.format(Math.round(mean))));
        if (mean) cell.style.background = `color-mix(in oklab, var(--blood) ${Math.round(8 + (92 * mean) / most)}%, var(--page))`;
        cell.onpointerenter = () => {
          const r = cell.getBoundingClientRect();
          showTip(r.right, r.top, `${dayName(d, "long")}, ${hourName(h)} to ${hourName((h + 1) % 24)}`, [[cell.textContent, "page views on average"]]);
        };
        return cell;
      })))));
  table.onpointerleave = hideTip;
  const top = means.indexOf(most);
  box.append(table, el("p", { className: "none" }, `Busiest on ${dayName(Math.floor(top / 24), "long")}s at ${hourName(top % 24)}.`));
  return box;
}

const stepText = (s) => (s.by === "event" ? `Event: ${s.value}` : `Viewed ${s.value}`);
function drawGoals() {
  const { goals, insights, now } = state.data, all = now.totals.visitors;
  $("goals").replaceChildren(...goals.map((g, i) => {
    const counts = insights.goals[i], done = counts[counts.length - 1];
    return el("section", { className: "panel", ariaLabel: g.name },
      el("div", { className: "head" }, el("h3", {}, g.name), shareKey ? "" : el("button", { type: "button", className: "quiet", ariaLabel: `Edit ${g.name}`, onclick: () => openGoal(i) }, "Edit")),
      el("p", { className: "was" }, `${share(done, all)} of visitors did this`),
      el("div", { className: "cols" }, el("span"), el("span", {}, "Visitors"), el("span", {}, "Kept")),
      ...[{ text: "All visitors", n: all }, ...g.steps.map((s, k) => ({ text: stepText(s), n: counts[k], of: k ? counts[k - 1] : all }))].map((r) => {
        const bar = el("i");
        bar.style.width = `${all ? (r.n / all) * 100 : 0}%`;
        return el("div", { className: "item", title: r.text }, el("span", { className: "name" }, bar, el("span", {}, r.text)),
          el("span", { className: "n" }, count(r.n)), el("span", { className: "n" }, r.of === undefined ? "" : share(r.n, r.of)));
      }));
  }));
  $("goals-box").hidden = Boolean(shareKey) && !goals.length;
  if (!goals.length) $("goals").append(el("p", { className: "none" }, "Pick a page or event that matters, like a signup, and see how many visitors get there. Add steps to see where they drop off."));
}

function drawJourneys() {
  const { visits, paths } = state.data.journeys, all = state.data.now.totals.visits;
  $("lengths").replaceChildren(...[2, 3, 4, 5].map((n) =>
    el("button", { type: "button", ariaPressed: String(n === state.journey), onclick: () => { state.journey = n; load(); } }, `${n} steps`)));
  if (!paths.length) {
    $("journeys").replaceChildren(el("p", { className: "none" }, all ? "No visit in this range was that long." : "Nothing in this range."));
    return;
  }
  const asked = paths[0].steps.length;
  const shown = state.open.journeys ? paths : paths.slice(0, 8);
  $("journeys").replaceChildren(
    el("p", { className: "was" }, `The most common ways to start a visit. ${share(visits, all)} of visits had ${asked} steps or more. A step is a page or an event, and reloads don’t count.`),
    el("div", { className: "cols" }, el("span"), el("span", {}, "Visits"), el("span", {}, "Of all")),
    ...shown.map((p) => {
      const bar = el("i");
      bar.style.width = `${(p.visits / paths[0].visits) * 100}%`;
      return el("div", { className: "item path" },
        el("span", { className: "name" }, bar, el("span", {}, p.steps.map((s) => (s.by === "event" ? `Event: ${s.value}` : s.value)).join(" → "))),
        el("span", { className: "n" }, count(p.visits)), el("span", { className: "n" }, share(p.visits, all)));
    }));
  if (paths.length > 8) $("journeys").append(el("button", { type: "button", className: "more", onclick: () => { state.open.journeys = !state.open.journeys; draw(); } }, state.open.journeys ? "Show fewer" : `Show ${paths.length === 50 ? "top 50" : `all ${paths.length}`}`));
}

const BACK = [1, 2, 3, 4, 5, 6, 7, 14, 21, 28];
function drawReturning() {
  const days = state.data.insights.returning.filter((d) => d.visitors);
  if (!days.some((d) => d.back.length)) {
    $("returning").replaceChildren(el("p", { className: "none" }, days.length ? "Pick a longer range to see how many new visitors come back." : "Nobody new in this range."));
    return;
  }
  const rows = [...days].reverse().map((d) => ({ name: dateText(d.at, "day", true), visitors: d.visitors, cells: BACK.map((n) => (d.back.length < n ? null : [d.back[n - 1], d.visitors])) }));
  const total = BACK.map((n) => {
    const known = days.filter((d) => d.back.length >= n);
    return known.length ? [known.reduce((a, d) => a + d.back[n - 1], 0), known.reduce((a, d) => a + d.visitors, 0)] : null;
  });
  const most = Math.max(...[...rows.flatMap((r) => r.cells), ...total].filter(Boolean).map(([a, b]) => a / b)) || 1;
  const line = (r) => el("tr", {}, el("th", { scope: "row" }, r.name), el("td", {}, count(r.visitors)), ...r.cells.map((c) => {
    if (!c) return el("td");
    const cell = el("td", { title: `${whole.format(c[0])} of ${plural(c[1], "visitor", "visitors")}` }, share(...c));
    if (c[0]) cell.style.background = `color-mix(in oklab, var(--blood) ${Math.round(4 + (41 * c[0]) / c[1] / most)}%, var(--page))`;
    return cell;
  }));
  const shown = state.open.returning ? rows : rows.slice(0, 7);
  $("returning").replaceChildren(
    el("p", { className: "was" }, "Of the visitors first seen on a day, how many were active again that many days later. Everyone gets a new number every 30 days for privacy, so nobody is followed for longer, and regulars look new right after a change."),
    el("div", { className: "wide-table" }, el("table", { className: "returning" },
      el("thead", {}, el("tr", {}, el("th", {}, "First seen"), el("th", {}, "New visitors"), ...BACK.map((n) => el("th", {}, `Day ${n}`)))),
      el("tbody", {}, line({ name: "All days", visitors: days.reduce((a, d) => a + d.visitors, 0), cells: total }), ...shown.map(line)))));
  if (rows.length > 7) $("returning").append(el("button", { type: "button", className: "more", onclick: () => { state.open.returning = !state.open.returning; draw(); } }, state.open.returning ? "Show fewer" : `Show all ${rows.length} days`));
}

/** The gap between grid lines: the smallest round number that needs at most five of them. */
function niceStep(most) {
  for (let size = 1; ; size *= 10) {
    const step = [1, 2, 2.5, 5].map((m) => m * size).find((s) => Number.isInteger(s) && s * 5 >= most);
    if (step) return step;
  }
}

let focusAt = -1;
function drawTrend(points) {
  const { unit, to } = state.span;
  // The current hour, day, week or month isn't over, so its drop isn't real yet.
  const open = to >= Date.now() / 1000 - 60;
  const label = FIGURES.find((f) => f.key === state.metric).label;
  $("trend-title").textContent = `${label} per ${state.span.unit}`;
  $("as-table").textContent = state.table ? "Show as chart" : "Show as table";
  $("as-table").setAttribute("aria-pressed", String(state.table));
  $("plot").hidden = state.table;
  $("trend-table").hidden = !state.table;
  if (state.table) {
    hideTip();
    $("trend-table").replaceChildren(el("table", {},
      el("thead", {}, el("tr", {}, el("th", {}, "When"), el("th", {}, "Visitors"), el("th", {}, "Page views"))),
      el("tbody", {}, ...[...points].reverse().map((p, i) => el("tr", {}, el("td", {}, dateText(p.at, unit, true) + (i || !open ? "" : ", so far")),
        el("td", {}, whole.format(p.visitors)), el("td", {}, whole.format(p.views)))))));
    return;
  }
  const box = $("plot"), W = box.clientWidth, H = box.clientHeight;
  if (!W) return;
  const pad = { l: 46, r: 12, t: 10, b: 26 };
  const most = Math.max(1, ...points.map((p) => p[state.metric]));
  const step = niceStep(most);
  const top = Math.ceil(most / step) * step;
  const x = (i) => pad.l + (points.length < 2 ? 0 : (i / (points.length - 1)) * (W - pad.l - pad.r));
  const y = (n) => H - pad.b - (n / top) * (H - pad.t - pad.b);
  const chart = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", tabindex: 0, "aria-label": `${$("trend-title").textContent}. Use the arrow keys to read values.` });
  for (let n = 0; n <= top; n += step) {
    chart.append(svg("line", { class: "grid", x1: pad.l, x2: W - pad.r, y1: y(n), y2: y(n) }),
      svg("text", { x: pad.l - 8, y: y(n) + 4, "text-anchor": "end" }, top < 10000 ? whole.format(n) : short.format(n)));
  }
  const every = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor((W - pad.l) / 84))));
  for (let i = points.length - 1; i >= 0; i -= every) {
    const end = i === points.length - 1;
    if (x(i) < pad.l + 18) break;
    chart.append(svg("text", { x: x(i), y: H - 6, "text-anchor": end ? "end" : "middle" }, dateText(points[i].at, unit)));
  }
  const spots = points.map((p, i) => `${x(i).toFixed(1)},${y(p[state.metric]).toFixed(1)}`);
  const last = points.length - 1;
  const line = `M${spots.join("L")}`;
  chart.append(svg("path", { class: "wash", d: `${line}L${x(last)},${y(0)}L${x(0)},${y(0)}Z` }), svg("path", { class: "line", d: `M${spots.slice(0, open ? last : last + 1).join("L")}` }));
  if (open && last > 0) chart.append(svg("path", { class: "line unfinished", d: `M${spots.slice(last - 1).join("L")}` }));
  const cross = svg("line", { class: "cross", y1: pad.t, y2: H - pad.b, visibility: "hidden" });
  const mark = svg("circle", { class: "mark", r: 5 });
  chart.append(cross, mark);

  function show(i, touchTip) {
    const p = points[i];
    mark.setAttribute("cx", x(i)); mark.setAttribute("cy", y(p[state.metric]));
    cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i));
    cross.setAttribute("visibility", touchTip ? "visible" : "hidden");
    if (!touchTip) return hideTip();
    const r = chart.getBoundingClientRect();
    showTip(r.left + x(i), r.top + y(p[state.metric]), dateText(p.at, unit, true) + (open && i === last ? ", so far" : ""),
      [[whole.format(p.visitors), p.visitors === 1 ? "visitor" : "visitors"], [whole.format(p.views), p.views === 1 ? "page view" : "page views"]]);
  }
  const rest = () => { focusAt = -1; show(last, false); };
  chart.addEventListener("pointermove", (e) => {
    const at = e.clientX - chart.getBoundingClientRect().left;
    focusAt = Math.min(last, Math.max(0, Math.round(((at - pad.l) / (W - pad.l - pad.r)) * last)));
    show(focusAt, true);
  });
  chart.addEventListener("pointerleave", rest);
  chart.addEventListener("blur", rest);
  chart.addEventListener("keydown", (e) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!move) return;
    e.preventDefault();
    focusAt = Math.min(last, Math.max(0, (focusAt < 0 ? last + 1 : focusAt) + move));
    show(focusAt, true);
  });
  const hadFocus = box.contains(document.activeElement);
  box.replaceChildren(chart);
  if (hadFocus) chart.focus();
  if (focusAt >= 0 && focusAt <= last) show(focusAt, true); else show(last, false);
}

function showTip(x, y, title, rows) {
  const tip = $("tip");
  tip.replaceChildren(el("div", {}, title), ...rows.map(([n, name]) => el("div", {}, el("b", {}, n), ` ${name}`)));
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  tip.style.left = `${x + 14 + r.width > innerWidth - 8 ? x - r.width - 14 : x + 14}px`;
  tip.style.top = `${Math.max(8, y - r.height / 2)}px`;
}
function hideTip() { $("tip").hidden = true; }

// ---- sites ----
function siteForm(form, cancel) {
  const name = el("input", { name: "name", required: true, maxLength: 100, placeholder: "My portfolio" });
  const domain = el("input", { name: "domain", maxLength: 200, placeholder: "example.com" });
  const row = el("div", { className: "row" }, el("button", { type: "submit", className: "main" }, "Add site"));
  if (cancel) row.append(el("button", { type: "button", onclick: cancel }, "Cancel"));
  form.replaceChildren(el("label", {}, "Name", name), el("label", {}, "Domain (optional)", domain), row);
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const made = await call("/api/sites", sendJson("POST", { name: name.value, domain: domain.value }));
      form.reset();
      if (cancel) cancel();
      state.filters = [];
      await start(made.id);
      openSetup();
    } catch (err) { complain(err); }
  };
}
function openSetup() {
  const site = state.sites.find((s) => s.id === state.site);
  $("setup-title").textContent = `Set up ${site.name}`;
  $("snippet").textContent = `<script async src="${location.origin}/script.js" data-site="${site.id}"></script>`;
  $("delete-name").textContent = site.name;
  $("confirm").value = "";
  $("delete").disabled = true;
  $("copy").textContent = "Copy";
  $("keep-error").hidden = true;
  if (![...$("keep").options].some((o) => +o.value === site.keep_days)) $("keep").append(el("option", { value: site.keep_days }, `${site.keep_days} days`));
  $("keep").value = site.keep_days;
  drawShare();
  $("setup").showModal();
}
function drawShare() {
  const { share: key } = state.sites.find((s) => s.id === state.site);
  $("share-on").hidden = Boolean(key);
  $("share-made").hidden = !key;
  $("share-url").value = key ? `${location.origin}/share/${key}` : "";
  $("share-copy").textContent = "Copy";
  $("share-local").hidden = !key || !["localhost", "127.0.0.1"].includes(location.hostname);
  $("share-error").hidden = true;
}
async function setShared(shared) {
  try {
    await call(`/api/sites/${encodeURIComponent(state.site)}`, sendJson("PATCH", { shared }));
    state.sites = await call("/api/sites");
    drawShare();
    $(shared ? "share-copy" : "share-on").focus();
  } catch (err) {
    $("share-error").textContent = `Couldn’t change that: ${err.message}.`;
    $("share-error").hidden = false;
  }
}
async function startShared() {
  const site = await call(`/api/share/${shareKey}`).catch(complain);
  if (!site) { $("error").append(" Ask whoever sent it for a new one."); return; }
  state.site = "shared";
  document.title = `${site.name} · Bloodcount`;
  $("shared-name").textContent = site.name;
  $("shared-name").hidden = $("report").hidden = false;
  $("add-goal").hidden = true;
  writeAddress();
  drawControls();
  await load();
}

// ---- goals ----
let editing = -1;
function addStep(step, focus) {
  const input = el("input", { required: true, maxLength: 400, value: step.value, ariaLabel: "Page or event name", autocomplete: "off" });
  const by = el("select", { ariaLabel: "Kind of step" }, el("option", { value: "page" }, "Views page"), el("option", { value: "event" }, "Triggers event"));
  const suit = () => { input.setAttribute("list", `known-${by.value}`); input.placeholder = by.value === "page" ? "/pricing" : "signup"; };
  by.value = step.by;
  by.onchange = suit;
  suit();
  const row = el("div", { className: "step" }, by, input, el("button", { type: "button", ariaLabel: "Remove step", onclick: () => { row.remove(); countSteps(); $("add-step").focus(); } }, "✕"));
  $("goal-steps").append(row);
  countSteps();
  if (focus) input.focus();
}
function countSteps() {
  const rows = $("goal-steps").children;
  $("add-step").disabled = rows.length >= 8;
  for (const r of rows) r.lastChild.disabled = rows.length === 1;
}
function openGoal(i) {
  const goal = state.data.goals[i] || { name: "", steps: [{ by: "page", value: "" }] };
  editing = i;
  $("goal-title").textContent = i < 0 ? "Add a goal" : "Edit goal";
  $("delete-goal").hidden = i < 0;
  $("goal-error").hidden = true;
  $("goal-name").value = goal.name;
  $("goal-steps").replaceChildren();
  goal.steps.forEach((s) => addStep(s));
  for (const by of ["page", "event"]) $(`known-${by}`).replaceChildren(...state.data.now.panels[DIMS[by].index].map((r) => el("option", { value: r.name })));
  $("goal").showModal();
}
async function saveGoals(goals) {
  try {
    await call(`/api/sites/${encodeURIComponent(state.site)}`, sendJson("PATCH", { goals }));
    $("goal").close();
  } catch (err) {
    $("goal-error").textContent = `Couldn’t save that: ${err.message}.`;
    $("goal-error").hidden = false;
  }
}
$("add-goal").onclick = () => { if (state.data) openGoal(-1); };
$("add-step").onclick = () => addStep({ by: "page", value: "" }, true);
$("close-goal").onclick = () => $("goal").close();
$("goal").addEventListener("close", () => load(true));
$("goal-form").onsubmit = (e) => {
  e.preventDefault();
  const steps = [...$("goal-steps").children].map((r) => ({ by: r.children[0].value, value: r.children[1].value.trim() }));
  const goal = { name: $("goal-name").value.trim(), steps };
  saveGoals(editing < 0 ? [...state.data.goals, goal] : state.data.goals.map((g, i) => (i === editing ? goal : g)));
};
$("delete-goal").onclick = () => saveGoals(state.data.goals.filter((_, i) => i !== editing));

async function start(prefer) {
  if (shareKey) return startShared();
  state.sites = await call("/api/sites");
  const wanted = prefer || state.site;
  state.site = (state.sites.find((s) => s.id === wanted) || state.sites[0] || { id: "" }).id;
  const none = !state.sites.length;
  $("start").hidden = !none;
  $("report").hidden = $("site-tools").hidden = none;
  if (none) { $("live").hidden = true; return; }
  writeAddress();
  drawControls();
  await load();
}

siteForm($("first-form"));
siteForm($("add-form"), () => $("add").close());
$("open-add").onclick = () => $("add").showModal();
$("open-setup").onclick = openSetup;
$("close-setup").onclick = () => $("setup").close();
$("copy").onclick = async () => {
  try { await navigator.clipboard.writeText($("snippet").textContent); $("copy").textContent = "Copied"; }
  catch { getSelection().selectAllChildren($("snippet")); $("copy").textContent = "Selected, press copy"; }
};
$("share-on").onclick = () => setShared(true);
$("share-off").onclick = () => { if (confirm("Stop sharing? The link stops working for everyone who has it.")) setShared(false); };
$("share-copy").onclick = async () => {
  try { await navigator.clipboard.writeText($("share-url").value); $("share-copy").textContent = "Copied"; }
  catch { $("share-url").select(); $("share-copy").textContent = "Selected, press copy"; }
};
$("keep").onchange = async () => {
  const site = state.sites.find((s) => s.id === state.site), days = +$("keep").value;
  const cutoff = Date.now() / 1000 - days * DAY;
  if (days && site.oldest && site.oldest < cutoff
    && !confirm(`Delete everything ${site.name} recorded before ${new Date(cutoff * 1000).toLocaleDateString()}? This can’t be undone.`)) {
    $("keep").value = site.keep_days;
    return;
  }
  try {
    await call(`/api/sites/${encodeURIComponent(site.id)}`, sendJson("PATCH", { keep_days: days }));
    site.keep_days = days;
    $("keep-error").hidden = true;
  } catch (err) {
    $("keep").value = site.keep_days;
    $("keep-error").textContent = `Couldn’t save that: ${err.message}.`;
    $("keep-error").hidden = false;
  }
};
$("dates").onchange = setDates;
$("dates").onsubmit = (e) => { e.preventDefault(); setDates(); };
async function drawHere() {
  try {
    const { visitors, pages } = await call(livePath());
    $("here-list").replaceChildren(...(visitors ? [el("table", {}, el("tbody", {}, ...pages.slice(0, 50).map((p) =>
      el("tr", {}, el("td", {}, p.name), el("td", {}, whole.format(p.count))))))] : [el("p", { className: "none" }, "Nobody right now.")]));
  } catch (err) { $("here-list").textContent = `Couldn’t load this: ${err.message}.`; }
}
$("here").addEventListener("beforetoggle", (e) => { if (e.newState === "open") drawHere(); });
$("confirm").oninput = () => { $("delete").disabled = $("confirm").value !== $("delete-name").textContent; };
$("delete-form").onsubmit = async (e) => {
  e.preventDefault();
  if ($("delete").disabled) return;
  try {
    await call(`/api/sites/${encodeURIComponent(state.site)}`, { method: "DELETE" });
    state.site = "";
    $("setup").close();
    state.filters = [];
    await start();
  } catch (err) { complain(err); }
};
$("versus").onchange = () => change({ versus: $("versus").value });

/** Everything on the page as one spreadsheet, with a column that says which part each row belongs to. */
function csv() {
  const { now, before, insights, goals, journeys } = state.data, { points, unit } = state.span;
  const rows = [["part", "name", "count", "visitors"]];
  // Names come from strangers, and a spreadsheet would run one that starts like a formula.
  const safe = (v) => { const t = String(v); return typeof v === "string" && /^[=+\-@\t\r]/.test(t) ? `'${t}` : t; };
  const when = (at) => { const d = new Date(at * 1000); return dayText(d) + (unit === "hour" ? ` ${String(d.getHours()).padStart(2, "0")}:00` : ""); };
  for (const [part, t] of [["Total", now.totals], ["Compared with", before]]) {
    rows.push([part, "Visits", t.visits, t.visitors], [part, "Page views", t.views, ""], [part, "Visits with one page or event", t.bounces, ""], [part, "Seconds on site", t.seconds, ""]);
  }
  for (const p of now.points) rows.push([`Page views per ${unit}`, when(p.at), p.views, p.visitors]);
  for (const [dim, d] of Object.entries(DIMS)) for (const r of now.panels[d.index]) rows.push([d.title, nameOf(dim, r.name), r.count, r.visitors]);
  goals.forEach((g, i) => g.steps.forEach((s, k) => rows.push([`Goal: ${g.name}`, `${k + 1}. ${stepText(s)}`, "", insights.goals[i][k]])));
  for (const p of journeys.paths) rows.push(["Journeys", p.steps.map((s) => (s.by === "event" ? `Event: ${s.value}` : s.value)).join(" → "), p.visits, ""]);
  return rows.map((r) => r.map((v) => `"${safe(v).replaceAll('"', '""')}"`).join(",")).join("\r\n");
}
$("save-csv").onclick = () => {
  if (!state.data) return;
  const { points, to } = state.span;
  // The mark at the start tells Excel that this is UTF-8.
  const url = URL.createObjectURL(new Blob(["\ufeff", csv()], { type: "text/csv" }));
  el("a", { href: url, download: `bloodcount ${dayText(new Date(points[0] * 1000))} to ${dayText(new Date((to - 1) * 1000))}.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};
$("site").onchange = () => change({ site: $("site").value, filters: [] });
$("as-table").onclick = () => { state.table = !state.table; draw(); };
addEventListener("hashchange", () => { readAddress(); start().catch(complain); });
new ResizeObserver(() => { if (state.data && !state.table) drawTrend(state.data.now.points); }).observe($("plot"));
$("setup").addEventListener("close", () => load(true));
setInterval(() => { if (!document.hidden && !document.querySelector("dialog[open]")) load(true); }, 10000);

readAddress();
start().catch(complain);
