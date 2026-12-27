// Draws the comparison charts in docs/ from tools/others/results.json, in light and dark.
//   node tools/others/charts.mjs
import { readFileSync, writeFileSync } from "node:fs";
const root = new URL("../../", import.meta.url), results = JSON.parse(readFileSync(new URL("results.json", import.meta.url)));
const LOOKS = {
  light: { page: "#ffffff", ink: "#191919", soft: "#666666", rule: "#dedede", blood: "#c4262e", rest: "#8f8f8f" },
  dark: { page: "#191919", ink: "#efefef", soft: "#9c9c9c", rule: "#3a3a3a", blood: "#e5484d", rest: "#737373" },
};
const W = 860, FONT = "Inter, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const safe = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
/** Three digits at most, so nothing looks more exact than it is. */
const round = (n) => { const p = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1); return n < 100 ? Math.round(n) : Math.round(n / p) * p; };
const time = (ms) => (ms < 1000 ? `${round(ms)} ms` : `${(ms / 1000).toFixed(ms < 9950 ? 1 : 0)} s`);
const SHOW = { time, rate: (n) => `${round(n).toLocaleString("en")}/s`, size: (gb) => `${gb.toPrecision(2)} GB` };

function draw(chart, look) {
  const c = LOOKS[look], out = [], left = 214, right = 96, row = 30, bar = 18;
  const text = (x, y, s, o = {}) => out.push(`<text x="${x}" y="${y}" font-size="${o.size || 14}" fill="${o.fill || c.ink}"${o.bold ? ' font-weight="600"' : ""}${o.end ? ' text-anchor="end"' : ""}>${safe(s)}</text>`);
  let y = 34;
  text(24, y, chart.title, { size: 20, bold: true });
  for (const line of chart.about) text(24, (y += 22), line, { fill: c.soft });
  y += 22;
  for (const group of chart.groups) {
    if (group.name) { y += 12; text(24, y + 4, group.name, { bold: true }); y += 14; }
    // Each group has its own scale, always from zero, so lengths can be compared within it.
    const most = Math.max(...group.bars.map((b) => b[1])), top = y;
    for (const [name, value] of group.bars) {
      const ours = name.startsWith("Bloodcount"), w = Math.max(2, ((W - left - right) * value) / most), r = Math.min(4, w / 2), b = y + (row - bar) / 2;
      text(left - 12, y + 20, name, { end: true, bold: ours });
      out.push(`<path d="M${left} ${b}h${(w - r).toFixed(1)}a${r} ${r} 0 0 1 ${r} ${r}v${bar - 2 * r}a${r} ${r} 0 0 1 -${r} ${r}h-${(w - r).toFixed(1)}z" fill="${ours ? c.blood : c.rest}"/>`);
      text(left + w + 8, y + 20, SHOW[chart.show](value), { bold: ours });
      y += row;
    }
    out.push(`<path d="M${left} ${top}V${y}" stroke="${c.rule}"/>`);
    y += 8;
  }
  y += 10;
  for (const line of chart.notes) text(24, (y += 18), line, { fill: c.soft, size: 12 });
  y += 22;
  const says = chart.groups.map((g) => `${g.name ? g.name + ": " : ""}${g.bars.map(([n, v]) => `${n} ${SHOW[chart.show](v)}`).join(", ")}`).join(". ");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${y}" width="${W}" height="${y}" font-family="${FONT}" role="img"><title>${safe(chart.title)}</title><desc>${safe(says)}</desc><rect width="${W}" height="${y}" rx="8" fill="${c.page}"/>${out.join("")}</svg>\n`;
}
for (const chart of results.charts) for (const look of Object.keys(LOOKS)) writeFileSync(new URL(`docs/${chart.file}-${look}.svg`, root), draw(chart, look));
