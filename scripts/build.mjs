#!/usr/bin/env node
// Génère les cartes SVG du profil (profile/generated/) et le README.md
// à partir de profile.config.json et, s'il existe, de profile/stats.json.
// Aucune dépendance : Node.js 20+ suffit.  ->  node scripts/build.mjs

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const cfg = JSON.parse(read('profile.config.json'));
const stats = existsSync(join(ROOT, 'profile/stats.json')) ? JSON.parse(read('profile/stats.json')) : null;
const metrics = JSON.parse(read('profile/fonts/metrics.json'));
const T = cfg.theme;
const LOCALE = cfg.locale ?? 'en-US';
// Libellés de l'interface ; profile.config.json > labels les remplace (ex. pour repasser en français).
const L = {
  now: 'right now', publicRepos: 'public repos', contributionsYear: 'contributions · 1 yr', commitsYear: 'commits · 1 yr',
  currentStreak: 'current streak', longestStreak: 'longest streak', day: ' day', days: ' days',
  updated: 'updated', autoUpdate: 'updates daily', languagesPending: 'Languages: filled in on the first GitHub Actions run.',
  moreTitle: 'also on my github',
  ...cfg.labels,
};
const USER = cfg.github.username;

const W = 880;      // largeur des cartes pleine largeur
const HALF = 430;   // largeur des cartes affichées par deux
const PAD = 32;

// ---------------------------------------------------------------- polices
const FONTS = {
  title: { file: 'bricolage-800', family: 'MZ Title', weight: 800, fallback: 'Arial Black,Arial,sans-serif' },
  text: { file: 'hanken-400', family: 'MZ Text', weight: 400, fallback: 'Arial,Helvetica,sans-serif' },
  bold: { file: 'hanken-600', family: 'MZ Text', weight: 600, fallback: 'Arial,Helvetica,sans-serif' },
  mono: { file: 'jetbrains-500', family: 'MZ Mono', weight: 500, fallback: 'Menlo,Consolas,monospace' },
};
const fontB64 = {};
const fontFace = (key) => {
  const f = FONTS[key];
  fontB64[f.file] ??= readFileSync(join(ROOT, `profile/fonts/${f.file}.woff2`)).toString('base64');
  return `@font-face{font-family:"${f.family}";font-weight:${f.weight};src:url(data:font/woff2;base64,${fontB64[f.file]}) format("woff2")}`;
};

function measure(str, font, size, ls = 0) {
  const m = metrics[FONTS[font].file];
  const chars = [...String(str)];
  let w = 0;
  for (const c of chars) w += (m.adv[c] ?? m.fallback) / m.upm * size;
  return w + ls * size * Math.max(0, chars.length - 1);
}

// Découpe un texte en lignes ; la ponctuation haute française reste collée au mot précédent.
function wrap(str, font, size, max) {
  const tokens = [];
  for (const w of String(str).split(/\s+/).filter(Boolean)) {
    if (/^[:;!?»]$/.test(w) && tokens.length) tokens[tokens.length - 1] += ' ' + w;
    else tokens.push(w);
  }
  const lines = [];
  let cur = '';
  for (const w of tokens) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && measure(next, font, size) > max) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

// ---------------------------------------------------------------- SVG
const r = (n) => Math.round(n * 10) / 10;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const delay = (s) => ` style="animation-delay:${r(s)}s"`;

class Svg {
  constructor(w, h, title) {
    Object.assign(this, { w, h, title, used: new Set(), defs: [], css: [], body: [] });
  }
  text(x, y, str, { font = 'text', size = 16, fill = T.text, ls = 0, anchor, upper = false, cls = '', raw = false, extra = '' } = {}) {
    this.used.add(font);
    const content = raw ? str : esc(upper ? String(str).toUpperCase() : str);
    return `<text x="${r(x)}" y="${r(y)}" class="f-${font}${cls ? ' ' + cls : ''}" font-size="${size}" fill="${fill}"` +
      `${ls ? ` letter-spacing="${r(ls * size)}"` : ''}${anchor ? ` text-anchor="${anchor}"` : ''}${extra}>${content}</text>`;
  }
  add(...parts) { this.body.push(...parts); return this; }
  toString() {
    const faces = [...this.used].map(fontFace);
    const classes = [...this.used].map((k) => {
      const f = FONTS[k];
      return `.f-${k}{font-family:"${f.family}",${f.fallback};font-weight:${f.weight}${k === 'mono' ? ';font-variant-ligatures:none' : ''}}`;
    });
    const css = [
      ...faces, ...classes,
      '@keyframes rise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}',
      '@keyframes fade{from{opacity:0}to{opacity:1}}',
      '@keyframes breathe{from{opacity:.5}to{opacity:1}}',
      '.rise{animation:rise .8s cubic-bezier(.2,.7,.2,1) both}',
      '.halo{animation:breathe 6s ease-in-out infinite alternate}',
      ...this.css,
      '@media (prefers-reduced-motion:reduce){*{animation:none!important}.curtain{display:none}}',
    ].join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${this.w}" height="${this.h}" viewBox="0 0 ${this.w} ${this.h}" role="img" aria-labelledby="t">` +
      `<title id="t">${esc(this.title)}</title><style>${css}</style><defs>${this.defs.join('')}</defs>${this.body.join('')}</svg>`;
  }
}

// Fond « nuit éclairée » : verre sombre, trame de points, halos qui respirent, filet d'un pixel.
function backdrop(svg, { halos = [], radius = 18, grid = true } = {}) {
  const { w, h } = svg;
  svg.defs.push(
    `<clipPath id="clip"><rect width="${w}" height="${h}" rx="${radius}"/></clipPath>`,
    `<linearGradient id="glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${T.surface}"/><stop offset="1" stop-color="${T.bg}"/></linearGradient>`,
    `<pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="8" cy="8" r=".9" fill="${T.text}" fill-opacity=".07"/></pattern>`,
    ...halos.map((hl, i) => `<radialGradient id="h${i}"><stop offset="0" stop-color="${hl.color}" stop-opacity="${hl.op}"/><stop offset="1" stop-color="${hl.color}" stop-opacity="0"/></radialGradient>`),
  );
  svg.add(
    `<g clip-path="url(#clip)"><rect width="${w}" height="${h}" fill="url(#glass)"/>`,
    grid ? `<rect width="${w}" height="${h}" fill="url(#dots)"/>` : '',
    ...halos.map((hl, i) => `<circle class="halo" cx="${hl.x}" cy="${hl.y}" r="${hl.r}" fill="url(#h${i})"${delay(i * 1.7)}/>`),
    `</g><rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="${radius - .5}" fill="none" stroke="${T.border}"/>`,
  );
}

// Étiquette de section : trait, numéro en accent, libellé en capitales espacées.
function sectionLabel(svg, x, y, str) {
  const [num, ...rest] = str.split(' ');
  const numW = measure(num.toUpperCase(), 'mono', 12, .16);
  return `<g class="rise"><path d="M${x} ${y - 4}h24" stroke="${T.accent}" stroke-width="1.5"/>` +
    svg.text(x + 34, y, num, { font: 'mono', size: 12, fill: T.accent, ls: .16, upper: true }) +
    svg.text(x + 34 + numW + 9, y, rest.join(' '), { font: 'mono', size: 12, fill: T.muted, ls: .16, upper: true }) + '</g>';
}

const arrow = (x, y, size, color) =>
  `<path transform="translate(${r(x)} ${r(y)}) scale(${r(size / 24 * 100) / 100})" d="M7 17L17 7M9 7h8v8" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;

const fmt = (n) => (n == null ? '—' : new Intl.NumberFormat(LOCALE).format(n).replace(/\u202f|\u00a0/g, ' '));
const pct = (x) => new Intl.NumberFormat(LOCALE, { style: 'percent' }).format(x).replace(/\u202f|\u00a0/g, ' ');
const dayUnit = (n) => (n == null ? '' : n === 1 ? L.day : L.days);

// ---------------------------------------------------------------- cartes
function header() {
  const id = cfg.identity;
  const winW = 356, winX = W - PAD - winW, winY = 62;
  const colW = winX - PAD - 30;
  const last = id.lastName + '.';
  const widest = Math.max(measure(id.firstName, 'title', 100, -.045), measure(last, 'title', 100, -.045));
  const size = Math.min(104, Math.floor(100 * colW / widest));

  // Terminal : hauteur selon le nombre de lignes (+ l'invite finale).
  const lines = cfg.terminal.lines;
  const lh = 23;
  const winH = 38 + 32 + lines.length * lh + 14;
  const y1 = winY + 8 + size * .72;
  const y2 = y1 + size * .96;
  // Le sous-titre tient sur une ligne s'il reste lisible (17 px ou plus), sinon il passe à la ligne.
  const subFit = Math.floor(10 * Math.min(19, 19 * colW / measure(id.title, 'text', 19))) / 10;
  const subSize = subFit >= 17 ? subFit : 19;
  const sub = subFit >= 17 ? [id.title] : wrap(id.title, 'text', 19, colW);
  const subY = y2 + 44;
  const subEnd = subY + (sub.length - 1) * 28;
  const divY = Math.max(winY + winH, subEnd) + 30;
  const H = divY + 82;

  const svg = new Svg(W, H, `${id.firstName} ${id.lastName} — ${id.title}`);
  backdrop(svg, {
    halos: [
      { x: 90, y: -30, r: 420, color: T.accent, op: .28 },
      { x: W - 40, y: H + 30, r: 360, color: T.accent2, op: .16 },
      { x: winX + winW / 2, y: winY + winH / 2, r: 260, color: T.accent, op: .10 },
    ],
  });

  svg.add(
    `<g class="rise">`,
    svg.text(PAD, 40, id.kicker, { font: 'mono', size: 12, fill: T.muted, ls: .16, upper: true }),
    svg.text(W - PAD, 40, id.tags, { font: 'mono', size: 12, fill: T.muted, ls: .16, upper: true, anchor: 'end' }),
    `</g>`,
    `<g class="rise"${delay(.1)}>`,
    svg.text(PAD - 3, y1, id.firstName, { font: 'title', size, ls: -.045 }),
    svg.text(PAD - 3, y2, `${esc(id.lastName)}<tspan fill="${T.accent}">.</tspan>`, { font: 'title', size, ls: -.045, raw: true }),
    `</g>`,
    `<g class="rise"${delay(.25)}>`,
    ...sub.map((l, i) => svg.text(PAD, subY + i * 28, l, { size: subSize, fill: T.text2 })),
    `</g>`,
  );

  // Fenêtre factice qui « tape » les commandes.
  svg.add(
    `<g class="rise"${delay(.2)}>`,
    `<rect x="${winX + .5}" y="${winY + .5}" width="${winW - 1}" height="${winH - 1}" rx="12" fill="${T.surface}" stroke="${T.border}"/>`,
    `<path d="M${winX + 1} ${winY + 38.5}h${winW - 2}" stroke="${T.border}"/>`,
    ...[0, 1, 2].map((i) => `<circle cx="${winX + 20 + i * 15}" cy="${winY + 19}" r="4.5" fill="${T.text}" fill-opacity=".18"/>`),
    `<rect x="${winX + 72}" y="${winY + 8}" width="${winW - 92}" height="22" rx="11" fill="${T.text}" fill-opacity=".06"/>`,
    svg.text(winX + 72 + (winW - 92) / 2, winY + 24, cfg.terminal.title, { font: 'mono', size: 14, fill: T.muted, anchor: 'middle' }),
  );
  svg.defs.push(`<clipPath id="win"><rect x="${winX + 1}" y="${winY + 39}" width="${winW - 2}" height="${winH - 40}" rx="11"/></clipPath>`);
  const tx = winX + 18;
  const promptW = measure('$ ', 'mono', 14);
  let t = .9;
  const tone = (k) => ({ accent: T.accent, accent2: T.accent2, muted: T.muted }[k] ?? T.text2);
  const rows = [...lines, { cmd: '' }];
  rows.forEach((ln, i) => {
    const y = winY + 38 + 32 + i * lh;
    if ('cmd' in ln) {
      const n = [...ln.cmd].length;
      const dur = Math.max(.2, n * .055);
      const cx = tx + promptW;
      const dx = measure(ln.cmd, 'mono', 14);
      const fin = i === rows.length - 1;
      svg.css.push(`@keyframes ty${i}{from{transform:none}to{transform:translateX(${r(dx)}px)}}`);
      svg.add(
        `<g style="animation:fade .15s linear ${r(t)}s both">${svg.text(tx, y, '$', { font: 'mono', size: 14, fill: T.accent })}</g>`,
        svg.text(cx, y, ln.cmd, { font: 'mono', size: 14, fill: T.text }),
      );
      if (!fin) {
        svg.add(
          `<g clip-path="url(#win)"><rect class="curtain" x="${r(cx)}" y="${y - 16}" width="${r(winX + winW - 2 - cx)}" height="22" fill="${T.surface}" style="animation:ty${i} ${r(dur)}s steps(${n},end) ${r(t)}s both"/></g>`,
          `<rect x="${r(cx + 1)}" y="${y - 13}" width="8" height="16" rx="1" fill="${T.accent}" opacity="0" style="animation:ty${i} ${r(dur)}s steps(${n},end) ${r(t)}s both,on ${r(dur + .2)}s linear ${r(t)}s"/>`,
        );
        t += dur + .35;
      } else {
        svg.css.push('@keyframes on{0%,100%{opacity:1}}', '@keyframes blink{0%,50%{opacity:1}50.1%,100%{opacity:0}}');
        svg.add(`<rect x="${r(cx + 1)}" y="${y - 13}" width="8" height="16" rx="1" fill="${T.accent}" opacity="0" style="animation:blink 1s linear ${r(t)}s 5"/>`);
      }
    } else {
      svg.add(`<g style="animation:fade .25s ease ${r(t)}s both">${svg.text(tx, y, ln.out, { font: 'mono', size: 14, fill: tone(ln.tone) })}</g>`);
      t += .4;
    }
  });
  svg.add(`</g>`);

  // Bandeau du bas : statut + chiffres GitHub.
  const cols = [
    { label: L.now, value: id.now, font: 'bold', size: 17 },
    { label: L.publicRepos, value: fmt(stats?.publicRepos), font: 'title', size: 30 },
    { label: L.contributionsYear, value: fmt(stats?.contributions), font: 'title', size: 30 },
  ];
  // Colonnes calées à droite selon la largeur réelle des libellés.
  const colW2 = (c) => Math.max(measure(c.label.toUpperCase(), 'mono', 12, .16), measure(c.value, c.font, c.size));
  cols[0].x = PAD;
  cols[2].x = W - PAD - colW2(cols[2]);
  cols[1].x = cols[2].x - 46 - colW2(cols[1]);
  svg.add(`<g class="rise"${delay(.4)}><path d="M${PAD} ${divY}h${W - 2 * PAD}" stroke="${T.border}"/>`);
  cols.forEach((c, i) => {
    if (i) svg.add(`<path d="M${c.x - 22} ${divY + 18}v48" stroke="${T.border}"/>`);
    svg.add(
      svg.text(c.x, divY + 30, c.label, { font: 'mono', size: 12, fill: T.muted, ls: .16, upper: true }),
      svg.text(c.x, divY + 62, c.value, { font: c.font, size: c.size, fill: T.text, ls: c.font === 'title' ? -.02 : 0 }),
    );
  });
  svg.add(`</g>`);
  return svg;
}

function journey() {
  const j = cfg.journey;
  const n = j.steps.length;
  const colW = (W - 2 * PAD) / n;
  const lineY = 168;
  const textW = colW - 26;
  const bodies = j.steps.map((s) => wrap(s.text, 'text', 15, textW));
  const H = 232 + Math.max(...bodies.map((b) => b.length)) * 22 + 12;
  const svg = new Svg(W, H, `${j.title} ${j.steps.map((s) => `${s.title} (${s.when})`).join(', ')}`);
  backdrop(svg, { halos: [{ x: W - 60, y: 10, r: 320, color: T.accent2, op: .14 }, { x: 40, y: H, r: 300, color: T.accent, op: .14 }] });
  svg.add(sectionLabel(svg, PAD, 44, j.label), `<g class="rise"${delay(.1)}>${svg.text(PAD - 1, 92, j.title, { font: 'title', size: 36, ls: -.03 })}</g>`);

  const dotX = (i) => PAD + 8 + i * colW;
  const cur = Math.min(j.current ?? 0, n - 1);
  const solidLen = dotX(cur) - dotX(0);
  svg.css.push(
    `@keyframes draw{from{stroke-dashoffset:${r(solidLen)}}to{stroke-dashoffset:0}}`,
    '@keyframes pulse{0%{transform:scale(.6);opacity:.9}100%{transform:scale(2.6);opacity:0}}',
    '.pulse{transform-box:fill-box;transform-origin:center;animation:pulse 2.4s ease-out infinite}',
  );
  svg.add(
    `<path d="M${dotX(cur)} ${lineY}H${dotX(n - 1)}" stroke="${T.border}" stroke-width="2" stroke-dasharray="2 6" stroke-linecap="round"/>`,
    `<path d="M${dotX(0)} ${lineY}H${dotX(cur)}" stroke="${T.accent}" stroke-width="2" stroke-dasharray="${r(solidLen)}" style="animation:draw 1.4s cubic-bezier(.4,0,.2,1) .4s both"/>`,
  );
  j.steps.forEach((s, i) => {
    const x = dotX(i);
    const done = i < cur, now = i === cur, hl = !!s.highlight;
    const color = hl ? T.accent2 : T.accent;
    const d = .4 + i * .3;
    let dot;
    if (hl) dot = `<circle class="pulse" cx="${x}" cy="${lineY}" r="7" fill="${T.accent2}" fill-opacity=".5"${delay(d)}/><circle cx="${x}" cy="${lineY}" r="7" fill="${T.bg}" stroke="${T.accent2}" stroke-width="2.5"/><circle cx="${x}" cy="${lineY}" r="2.5" fill="${T.accent2}"/>`;
    else if (now) dot = `<circle class="pulse" cx="${x}" cy="${lineY}" r="7" fill="${T.accent}" fill-opacity=".55"${delay(d)}/><circle cx="${x}" cy="${lineY}" r="7" fill="${T.accent}"/>`;
    else if (done) dot = `<circle cx="${x}" cy="${lineY}" r="5.5" fill="${T.accent}"/>`;
    else dot = `<circle cx="${x}" cy="${lineY}" r="5.5" fill="${T.bg}" stroke="${T.muted}" stroke-width="2"/>`;
    svg.add(
      `<g class="rise"${delay(d)}>`,
      svg.text(x - 8, lineY - 26, s.when, { font: 'mono', size: 12, fill: hl ? T.accent2 : now ? T.accent : T.muted, ls: .16, upper: true }),
      dot,
      svg.text(x - 8, lineY + 42, s.title, { font: 'bold', size: 18, fill: hl || now ? T.text : T.text }),
      ...bodies[i].map((l, k) => svg.text(x - 8, lineY + 68 + k * 22, l, { size: 15, fill: T.text2 })),
      `</g>`,
    );
    void color; void done;
  });
  return svg;
}

function stack() {
  const s = cfg.stack;
  const labelW = 168;
  const x0 = PAD + labelW, maxX = W - PAD;
  const pillH = 32, gap = 10;
  const toneColor = { accent: T.accent, accent2: T.accent2, muted: T.muted };
  const layout = [];
  let y = 140;
  for (const row of s.rows) {
    let x = x0;
    const pills = [];
    const rowY = y;
    for (const item of row.items) {
      const w = 30 + measure(item, 'bold', 15) + 16;
      if (x + w > maxX && x > x0) { x = x0; y += pillH + gap; }
      pills.push({ item, x, y, w });
      x += w + gap;
    }
    layout.push({ row, rowY, pills });
    y += pillH + 22;
  }
  const H = y + 6;
  const svg = new Svg(W, H, `${s.title} ${s.rows.map((r) => `${r.label}: ${r.items.join(', ')}`).join('. ')}`);
  backdrop(svg, { halos: [{ x: 60, y: 0, r: 340, color: T.accent, op: .16 }, { x: W, y: H, r: 300, color: T.accent2, op: .12 }] });
  svg.add(sectionLabel(svg, PAD, 44, s.label), `<g class="rise"${delay(.1)}>${svg.text(PAD - 1, 92, s.title, { font: 'title', size: 36, ls: -.03 })}</g>`);
  let k = 0;
  for (const { row, rowY, pills } of layout) {
    const c = toneColor[row.tone] ?? T.accent;
    const muted = row.tone === 'muted';
    svg.add(`<g class="rise"${delay(.2 + k * .04)}>${svg.text(PAD, rowY + 21, row.label, { font: 'mono', size: 12, fill: muted ? T.muted : c, ls: .16, upper: true })}</g>`);
    for (const p of pills) {
      svg.add(
        `<g class="rise"${delay(.25 + k++ * .05)}>`,
        `<rect x="${r(p.x + .5)}" y="${p.y + .5}" width="${r(p.w - 1)}" height="${pillH - 1}" rx="${pillH / 2}" fill="${muted ? 'none' : T.raised}" stroke="${muted ? T.muted : T.border}"${muted ? ' stroke-dasharray="3 4"' : ''}/>`,
        muted
          ? `<circle cx="${r(p.x + 16)}" cy="${p.y + pillH / 2}" r="3.5" fill="none" stroke="${c}" stroke-width="1.5"/>`
          : `<circle cx="${r(p.x + 16)}" cy="${p.y + pillH / 2}" r="7" fill="${c}" fill-opacity=".18"/><circle cx="${r(p.x + 16)}" cy="${p.y + pillH / 2}" r="3.5" fill="${c}"/>`,
        svg.text(p.x + 30, p.y + 21, p.item, { font: 'bold', size: 15, fill: muted ? T.text2 : T.text }),
        `</g>`,
      );
    }
  }
  return svg;
}

function heading(lbl, title, desc) {
  // Carte d'en-tête de section : fond sombre pour rester lisible aussi en thème clair.
  const svg = new Svg(W, 128, desc ?? title);
  backdrop(svg, { halos: [{ x: W - 100, y: 128, r: 260, color: T.accent, op: .12 }] });
  svg.add(sectionLabel(svg, PAD, 48, lbl), `<g class="rise"${delay(.1)}>${svg.text(PAD - 1, 96, title, { font: 'title', size: 36, ls: -.03 })}</g>`);
  return svg;
}

function projectCards() {
  const list = cfg.projects.featured;
  const inner = HALF - 2 * 28;
  const prepared = list.map((p) => ({ p, desc: wrap(p.description, 'text', 16, inner) }));
  const H = 196 + Math.max(...prepared.map((x) => x.desc.length)) * 24 + 70;
  return prepared.map(({ p, desc }, i) => {
    const c = i % 2 ? T.accent2 : T.accent;
    const svg = new Svg(HALF, H, `${p.name}: ${p.description} (${p.stack})`);
    backdrop(svg, { halos: [{ x: HALF - 20, y: 0, r: 260, color: c, op: .2 }] });
    const footY = H - 48;
    svg.add(
      `<g class="rise">`,
      `<circle cx="34" cy="40" r="3.5" fill="${c}"/>`,
      svg.text(46, 44, p.category, { font: 'mono', size: 12, fill: c, ls: .16, upper: true }),
      `</g><g class="rise"${delay(.1)}>`,
      svg.text(26, 108, p.name, { font: 'title', size: 46, ls: -.035 }),
      `</g><g class="rise"${delay(.2)}>`,
      ...desc.map((l, k) => svg.text(28, 148 + k * 24, l, { size: 16, fill: T.text2 })),
      svg.text(28, 148 + desc.length * 24 + 16, p.stack, { font: 'mono', size: 14, fill: T.muted }),
      `</g><g class="rise"${delay(.3)}>`,
      `<path d="M28 ${footY - 20}h${HALF - 56}" stroke="${T.border}"/>`,
      svg.text(28, footY + 10, p.cta, { font: 'bold', size: 16, fill: c }),
      arrow(28 + measure(p.cta, 'bold', 16) + 4, footY - 6, 18, c),
      `</g>`,
    );
    return svg;
  });
}

function moreRepos() {
  const list = cfg.projects.more ?? [];
  if (!list.length) return null;
  const rowH = 58;
  const H = 76 + list.length * rowH + 20;
  const svg = new Svg(W, H, `${L.moreTitle}: ${list.map((p) => `${p.name}, ${p.description}`).join('; ')}`);
  backdrop(svg, { halos: [{ x: W - 80, y: H / 2, r: 240, color: T.accent, op: .12 }] });
  svg.add(
    `<g class="rise">${svg.text(PAD, 46, L.moreTitle, { font: 'mono', size: 12, fill: T.muted, ls: .16, upper: true })}`,
    svg.text(W - PAD - 22, 46, cfg.projects.allReposLabel, { font: 'bold', size: 15, fill: T.accent, anchor: 'end' }),
    arrow(W - PAD - 18, 31, 16, T.accent), `</g>`,
  );
  list.forEach((p, i) => {
    const y = 76 + i * rowH;
    const langW = measure(p.language, 'mono', 12, .1) + 34;
    svg.add(
      `<g class="rise"${delay(.1 + i * .08)}>`,
      `<path d="M${PAD} ${y}h${W - 2 * PAD}" stroke="${T.border}"/>`,
      svg.text(PAD, y + 36, p.name, { font: 'bold', size: 17 }),
      svg.text(PAD + measure(p.name, 'bold', 17) + 16, y + 36, p.description, { size: 15, fill: T.text2 }),
      `<rect x="${r(W - PAD - langW + .5)}" y="${y + 17.5}" width="${r(langW - 1)}" height="25" rx="12.5" fill="${T.raised}" stroke="${T.border}"/>`,
      `<circle cx="${r(W - PAD - langW + 14)}" cy="${y + 30}" r="3.5" fill="${T.accent2}"/>`,
      svg.text(W - PAD - langW + 24, y + 34.5, p.language, { font: 'mono', size: 12, fill: T.text, ls: .1, upper: true }),
      `</g>`,
    );
  });
  return svg;
}

function activity() {
  const a = cfg.activity;
  const H = 358;
  const svg = new Svg(W, H, stats
    ? `${a.title} ${L.contributionsYear}: ${stats.contributions}, ${L.commitsYear}: ${stats.commits}, ${L.currentStreak}: ${stats.currentStreak}${dayUnit(stats.currentStreak)}, ${L.longestStreak}: ${stats.longestStreak}${dayUnit(stats.longestStreak)} (${L.updated} ${stats.updatedAt.slice(0, 10)}).`
    : `${a.title} ${L.autoUpdate}.`);
  backdrop(svg, { halos: [{ x: W - 120, y: 40, r: 340, color: T.accent, op: .16 }, { x: 0, y: H, r: 260, color: T.accent2, op: .1 }] });
  svg.add(sectionLabel(svg, PAD, 44, a.label), `<g class="rise"${delay(.1)}>${svg.text(PAD - 1, 92, a.title, { font: 'title', size: 36, ls: -.03 })}</g>`);
  svg.add(svg.text(W - PAD, 44, stats ? `${L.updated} ${stats.updatedAt.slice(0, 10)}` : L.autoUpdate, { font: 'mono', size: 12, fill: T.muted, ls: .1, upper: true, anchor: 'end' }));

  const metricsList = [
    [L.contributionsYear, stats?.contributions],
    [L.commitsYear, stats?.commits],
    [L.currentStreak, stats?.currentStreak, dayUnit(stats?.currentStreak)],
    [L.longestStreak, stats?.longestStreak, dayUnit(stats?.longestStreak)],
  ];
  metricsList.forEach(([label, v, unit], i) => {
    const x = PAD + (i % 2) * 210, y = 160 + Math.floor(i / 2) * 76;
    const val = fmt(v) + (v == null ? '' : unit ?? '');
    svg.add(
      `<g class="rise"${delay(.15 + i * .08)}>`,
      svg.text(x - 1, y, val, { font: 'title', size: 40, ls: -.03 }),
      svg.text(x, y + 24, label, { font: 'mono', size: 12, fill: T.muted, ls: .16, upper: true }),
      `</g>`,
    );
  });

  // Mini-calendrier des 22 dernières semaines.
  const weeks = 22, cell = 12, gap = 3;
  const gx = W - PAD - weeks * (cell + gap) + gap, gy = 118;
  const days = stats?.days?.slice(-weeks * 7) ?? [];
  const max = Math.max(1, ...days.map((d) => d.count));
  svg.css.push('@keyframes pop{from{opacity:0;transform:scale(.4)}to{opacity:1;transform:none}}', '.cell{transform-box:fill-box;transform-origin:center;animation:pop .4s ease both}');
  // aligner sur le jour de la semaine (0 = dimanche, comme GitHub)
  const offset = days.length ? new Date(days[0].date + 'T00:00:00Z').getUTCDay() : 0;
  for (let w = 0; w < weeks; w++) {
    for (let d = 0; d < 7; d++) {
      const idx = w * 7 + d - offset;
      const day = days[idx];
      if (days.length && !day) continue;
      const lvl = day ? (day.count === 0 ? 0 : Math.min(4, Math.ceil((day.count / max) * 4))) : 0;
      const fill = lvl ? T.accent : T.raised;
      const op = [1, .3, .5, .75, 1][lvl];
      svg.add(`<rect class="cell" x="${gx + w * (cell + gap)}" y="${gy + d * (cell + gap)}" width="${cell}" height="${cell}" rx="3" fill="${fill}" fill-opacity="${op}"${lvl ? '' : ` stroke="${T.border}" stroke-width=".5"`}${delay(.3 + w * .03)}/>`);
    }
  }

  // Langages des dépôts publics.
  const barY = 296, barW = W - 2 * PAD;
  const palette = [T.accent, T.accent2, '#7ADB9A', '#F2CF6B', T.muted];
  const langs = stats?.languages?.slice(0, 5) ?? [];
  svg.defs.push(`<clipPath id="bar"><rect x="${PAD}" y="${barY}" width="${barW}" height="8" rx="4"/></clipPath>`);
  if (langs.length) {
    const total = langs.reduce((s, l) => s + l.share, 0);
    let x = PAD, lx = PAD;
    svg.css.push(`@keyframes grow{from{transform:scaleX(0)}to{transform:none}}`);
    svg.add(`<g clip-path="url(#bar)"><g style="transform-origin:${PAD}px 0;animation:grow 1.2s cubic-bezier(.4,0,.2,1) .5s both">`);
    langs.forEach((l, i) => {
      const w = (l.share / total) * barW;
      svg.add(`<rect x="${r(x)}" y="${barY}" width="${r(w + 1)}" height="8" fill="${palette[i]}"/>`);
      x += w;
    });
    svg.add('</g></g>');
    langs.forEach((l, i) => {
      const txt = `${l.name} ${pct(Math.round(l.share * 100) / 100)}`;
      svg.add(`<circle cx="${r(lx + 4)}" cy="${barY + 33}" r="4" fill="${palette[i]}"/>`, svg.text(lx + 14, barY + 38, txt, { font: 'mono', size: 13, fill: T.text2 }));
      lx += measure(txt, 'mono', 13) + 36;
    });
  } else {
    svg.add(`<rect x="${PAD}" y="${barY}" width="${barW}" height="8" rx="4" fill="${T.raised}"/>`,
      svg.text(PAD, barY + 38, L.languagesPending, { font: 'mono', size: 13, fill: T.muted }));
  }
  return svg;
}

// Petites illustrations animées pour les cartes « hors du code ».
const illustrations = {
  cards(svg, x, y) {
    svg.css.push(
      '@keyframes fanL{from{transform:rotate(-10deg)}to{transform:rotate(-18deg)}}',
      '@keyframes fanR{from{transform:rotate(10deg)}to{transform:rotate(18deg)}}',
      '.cl,.cr{transform-box:fill-box;transform-origin:50% 100%}',
      '.cl{transform:rotate(-14deg);animation:fanL 3.2s ease-in-out infinite alternate}',
      '.cr{transform:rotate(14deg);animation:fanR 3.2s ease-in-out infinite alternate}',
    );
    const card = (cls, fill, stroke) => `<rect class="${cls}" x="${x}" y="${y}" width="44" height="62" rx="6" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`;
    return card('cl', T.raised, T.accent2) + card('cr', T.raised, T.accent) + card('', T.surface, T.text2) +
      `<path d="M${x + 22} ${y + 18}l8 13-8 13-8-13z" fill="none" stroke="${T.accent2}" stroke-width="1.5" stroke-linejoin="round"/>`;
  },
  xp(svg, x, y) {
    svg.css.push('@keyframes fill{from{transform:scaleX(.08)}to{transform:scaleX(.86)}}', '.xp{transform-box:fill-box;transform-origin:0 50%;animation:fill 3s cubic-bezier(.3,0,.2,1) .6s infinite alternate}');
    return svg.text(x, y + 22, 'xp', { font: 'mono', size: 12, fill: T.muted, ls: .16, upper: true }) +
      `<rect x="${x}" y="${y + 34}" width="120" height="12" rx="6" fill="${T.raised}" stroke="${T.border}"/>` +
      `<rect class="xp" x="${x + 2}" y="${y + 36}" width="116" height="8" rx="4" fill="${T.accent}"/>` +
      [0, 1, 2, 3].map((k) => `<path d="M${x + 30 + k * 24} ${y + 34}v12" stroke="${T.bg}" stroke-opacity=".6"/>`).join('');
  },
};

function outsideCards() {
  const o = cfg.outside;
  const inner = HALF - 56;
  const prepared = o.cards.map((c) => ({ c, body: wrap(c.text, 'text', 16, inner) }));
  const H = 176 + Math.max(...prepared.map((p) => p.body.length)) * 24 + 10;
  return prepared.map(({ c, body }, i) => {
    const col = i % 2 ? T.accent : T.accent2;
    const svg = new Svg(HALF, H, `${c.title}: ${c.text}`);
    backdrop(svg, { halos: [{ x: HALF, y: 0, r: 220, color: col, op: .16 }] });
    const ill = illustrations[c.id];
    if (ill) svg.add(`<g class="rise"${delay(.2)}>${ill(svg, HALF - 152 + (c.id === 'cards' ? 64 : 0), 26)}</g>`);
    const tsize = Math.min(30, Math.floor(30 * inner / measure(c.title, 'title', 30, -.03)));
    svg.add(
      `<g class="rise">${svg.text(28, 44, c.category, { font: 'mono', size: 12, fill: col, ls: .16, upper: true })}</g>`,
      `<g class="rise"${delay(.1)}>${svg.text(27, 132, c.title, { font: 'title', size: tsize, ls: -.03 })}</g>`,
      `<g class="rise"${delay(.2)}>`, ...body.map((l, k) => svg.text(28, 166 + k * 24, l, { size: 16, fill: T.text2 })), `</g>`,
    );
    return svg;
  });
}

function linkButtons() {
  return cfg.links.map((l) => {
    const w = 210, h = 60;
    const svg = new Svg(w, h, l.label);
    const tw = measure(l.label, 'bold', 17) + 24;
    const x = (w - tw) / 2;
    svg.add(
      `<rect x="4.5" y="4.5" width="${w - 9}" height="${h - 9}" rx="${(h - 9) / 2}" fill="${l.primary ? T.accent : T.bg}" stroke="${l.primary ? T.accent : T.border}"/>`,
      svg.text(x, 36, l.label, { font: 'bold', size: 17, fill: l.primary ? T.onAccent : T.text }),
      arrow(x + tw - 20, 21, 18, l.primary ? T.onAccent : T.accent),
    );
    return svg;
  });
}

// ---------------------------------------------------------------- sortie
const OUT = join(ROOT, 'profile/generated');
mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(OUT)) if (f.endsWith('.svg')) unlinkSync(join(OUT, f));

const files = {};
const save = (name, svg) => {
  const content = svg.toString();
  writeFileSync(join(OUT, `${name}.svg`), content);
  const v = createHash('sha1').update(content).digest('hex').slice(0, 8);
  files[name] = { src: `./profile/generated/${name}.svg?v=${v}`, alt: svg.title };
  return files[name];
};
const img = (name, width = '100%') => `<img src="${files[name].src}" width="${width}" alt="${esc(files[name].alt)}">`;
const link = (href, inner) => `<a href="${esc(href)}">${inner}</a>`;

save('header', header());
save('journey', journey());
save('stack', stack());
save('projects-heading', heading(cfg.projects.label, cfg.projects.title));
const projects = projectCards().map((s, i) => save(`project-${i + 1}`, s));
const more = moreRepos();
if (more) save('more-repos', more);
save('activity', activity());
save('outside-heading', heading(cfg.outside.label, cfg.outside.title));
const outside = outsideCards().map((s, i) => save(`outside-${i + 1}`, s));
const buttons = linkButtons().map((s, i) => save(`link-${i + 1}`, s));

const pairs = (names, hrefs) => {
  const out = [];
  for (let i = 0; i < names.length; i += 2) {
    const chunk = names.slice(i, i + 2).map((n, k) => (hrefs?.[i + k] ? link(hrefs[i + k], img(n, '49%')) : img(n, '49%')));
    out.push(`<p align="center">${chunk.join(' ')}</p>`);
  }
  return out.join('\n\n');
};

const repos = `https://github.com/${USER}?tab=repositories`;
const readme = [
  `<!-- Generated by scripts/build.mjs: edit profile.config.json, not this README. -->`,
  img('header'),
  img('journey'),
  img('stack'),
  img('projects-heading'),
  pairs(projects.map((_, i) => `project-${i + 1}`), cfg.projects.featured.map((p) => p.url)),
  more ? link(repos, img('more-repos')) : '',
  link(`https://github.com/${USER}`, img('activity')),
  img('outside-heading'),
  pairs(outside.map((_, i) => `outside-${i + 1}`)),
  `<p align="center">${buttons.map((_, i) => link(cfg.links[i].url, img(`link-${i + 1}`, '24%'))).join(' ')}</p>`,
].filter(Boolean).join('\n\n') + '\n';

writeFileSync(join(ROOT, 'README.md'), readme);
console.log(`README.md + ${Object.keys(files).length} SVG générés${stats ? '' : ' (sans statistiques : lance scripts/stats.mjs)'}.`);
