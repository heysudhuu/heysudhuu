import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import * as simpleIcons from 'simple-icons';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const configPath = path.join(__dirname, 'config.json');
const dataPath = path.join(__dirname, 'data', 'github.json');
const cardsDir = path.join(__dirname, 'cards');

const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

// Load JetBrains Mono font buffers from @fontsource/jetbrains-mono
const font400Path = path.join(
  rootDir,
  'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2'
);
const font700Path = path.join(
  rootDir,
  'node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2'
);
const font400Buf = fs.readFileSync(font400Path);
const font700Buf = fs.readFileSync(font700Path);

const fontCache = new Map();
async function getFontFaceCSS(text, needsBold = true) {
  const uniqueChars = [...new Set((text + ' .,:;-_()/').split(''))].sort().join('');
  const key = `${needsBold ? 'b' : 'r'}:${uniqueChars}`;
  if (fontCache.has(key)) return fontCache.get(key);

  const sub400 = await subsetFont(font400Buf, uniqueChars, { targetFormat: 'woff2' });
  let css = `@font-face{font-family:'JBMono';font-style:normal;font-weight:400;font-display:block;src:url(data:font/woff2;base64,${sub400.toString('base64')}) format('woff2');}`;
  if (needsBold) {
    const sub700 = await subsetFont(font700Buf, uniqueChars, { targetFormat: 'woff2' });
    css += `@font-face{font-family:'JBMono';font-style:normal;font-weight:700;font-display:block;src:url(data:font/woff2;base64,${sub700.toString('base64')}) format('woff2');}`;
  }
  fontCache.set(key, css);
  return css;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function shortHash(text) {
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, 7);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function formatDateShort(iso) {
  if (!iso) return '—';
  const d = new Date(iso + 'T00:00:00Z');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function formatNumber(n) {
  if (n >= 10000) return `${(n / 1000).toFixed(1)}k`;
  return Number(n).toLocaleString('en-US');
}

function wrapText(text, maxChars) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    if (!line) {
      line = w;
    } else if ((line + ' ' + w).length <= maxChars) {
      line += ' ' + w;
    } else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// Lookup simple-icons by slug
function getIconPath(slug) {
  if (slug === 'mail') {
    return {
      viewBox: '0 0 24 24',
      svg: `<rect x="2.5" y="5" width="19" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3.5 6.5 12 13l8.5-6.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
      isStroke: true,
    };
  }
  // simple-icons exports siPython, siJavascript, etc.
  const norm = slug.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const [k, v] of Object.entries(simpleIcons)) {
    if (k.startsWith('si') && v && v.slug === norm) {
      return { viewBox: '0 0 24 24', svg: `<path d="${v.path}" fill="currentColor"/>`, isStroke: false };
    }
  }
  // Fallback line icon for anything missing in simple-icons (e.g. LinkedIn)
  if (slug === 'linkedin') {
    return {
      viewBox: '0 0 24 24',
      svg: `<rect x="3" y="3" width="18" height="18" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><line x1="8" y1="11" x2="8" y2="16.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="8" cy="7.8" r="1.2" fill="currentColor"/><path d="M12 16.5v-5.5m0 1.8c.5-1.2 1.6-2 2.8-2 1.6 0 2.7 1.1 2.7 3v2.7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
      isStroke: true,
    };
  }
  return {
    viewBox: '0 0 24 24',
    svg: `<rect x="4" y="4" width="16" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 12h8M12 8v8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
    isStroke: true,
  };
}

// ---------------------------------------------------------------------------
// Data loading (real github.json or clearly-labeled sample data)
// ---------------------------------------------------------------------------
function buildSampleData() {
  const rng = mulberry32(42069);
  const weeks = [];
  const today = new Date('2026-12-25T00:00:00Z');
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - 52 * 7 + 1);

  let total = 0;
  for (let w = 0; w < 52; w++) {
    const days = [];
    for (let d = 0; d < 7; d++) {
      const dt = new Date(start);
      dt.setUTCDate(start.getUTCDate() + w * 7 + d);
      const iso = dt.toISOString().slice(0, 10);
      // Carve a clear longest streak around weeks 30-33
      let count = 0;
      if (w >= 28 && w <= 30) {
        count = 3 + Math.floor(rng() * 8);
      } else if (w === 51 && d >= 2) {
        count = 2 + Math.floor(rng() * 5);
      } else if (rng() > 0.34) {
        count = 1 + Math.floor(Math.pow(rng(), 1.6) * 10);
      }
      total += count;
      const level = count === 0 ? 0 : count <= 2 ? 1 : count <= 4 ? 2 : count <= 7 ? 3 : 4;
      days.push({ date: iso, count, level });
    }
    weeks.push(days);
  }

  return {
    sample: true,
    username: config.username,
    stats: {
      commits: 482,
      prs: 28,
      issues: 19,
      stars: 34,
      repos: 18,
      followers: 42,
    },
    languages: [
      { name: 'Python', color: '#E1141A', percent: 44 },
      { name: 'JavaScript', color: '#F08A80', percent: 24 },
      { name: 'Kotlin', color: '#9A0B10', percent: 12 },
      { name: 'TypeScript', color: '#FF5A5E', percent: 11 },
      { name: 'Other', color: '#C96A64', percent: 9 },
    ],
    calendar: {
      totalContributions: total,
      weeks,
      longestStreak: {
        count: 21,
        start: weeks[28][0].date,
        end: weeks[30][6].date,
      },
      currentStreak: {
        count: 5,
        start: weeks[51][2].date,
        end: weeks[51][6].date,
      },
    },
  };
}

const data = fs.existsSync(dataPath)
  ? JSON.parse(fs.readFileSync(dataPath, 'utf8'))
  : buildSampleData();

// ---------------------------------------------------------------------------
// 5x7 Pixel Font (uppercase A-Z, 0-9, space)
// ---------------------------------------------------------------------------
const PIXEL_FONT = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  ' ': ['000', '000', '000', '000', '000', '000', '000'],
};

// ---------------------------------------------------------------------------
// Avatar -> 40x40 shade matrix (0..6)
// ---------------------------------------------------------------------------
async function loadAvatarMatrix(size = 40) {
  const avatarPath = path.join(rootDir, config.avatar);
  const { data: raw, info } = await sharp(avatarPath)
    .resize(size, size, { fit: 'cover', position: 'attention' })
    .greyscale()
    .normalize()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const matrix = [];
  for (let y = 0; y < info.height; y++) {
    const row = [];
    for (let x = 0; x < info.width; x++) {
      const lum = raw[y * info.width + x]; // 0 = black (hair/beard), 255 = pure white bg
      // Plain light background becomes 0 (empty square)
      if (lum > 240) {
        row.push(0);
      } else {
        // 1..6 across remaining tones; higher number = darker pixel in source photo
        const t = 1 - lum / 240; // 0 (light skin) -> 1 (black hair)
        const level = Math.min(6, Math.max(1, Math.round(t * 6)));
        row.push(level);
      }
    }
    matrix.push(row);
  }
  return matrix;
}

// ---------------------------------------------------------------------------
// Shared SVG shell helper
// ---------------------------------------------------------------------------
function svgWrap({ width, height, theme, fontCSS, style, body, ariaLabel }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(ariaLabel)}">
<style>
${fontCSS}
*{box-sizing:border-box}
text{font-family:'JBMono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
@media (prefers-reduced-motion: reduce){*{animation:none !important;transition:none !important}}
${style}
</style>
<rect x="0.75" y="0.75" width="${width - 1.5}" height="${height - 1.5}" rx="18" fill="${theme.card}" stroke="${theme.border}" stroke-width="1.5"/>
${body}
</svg>`;
}

function sampleBadge(theme, x, y) {
  if (!data.sample) return '';
  return `<g transform="translate(${x},${y})">
<rect width="92" height="22" rx="11" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
<circle cx="13" cy="11" r="3" fill="${theme.accent}"/>
<text x="22" y="15" font-size="10.5" fill="${theme.muted}">Sample data</text>
</g>`;
}

// ---------------------------------------------------------------------------
// 1. HEADER (1280 x 420)
// ---------------------------------------------------------------------------
async function renderHeader(theme, mode, avatarMatrix) {
  const W = 1280;
  const H = 420;
  const name = (config.headerName || 'DEV').toUpperCase().slice(0, 8);
  const role = config.role;
  const location = config.location;
  const fontCSS = await getFontFaceCSS(`${name}${role}${location}●`, true);

  // Left: 40x40 avatar mosaic
  const avSize = 40;
  const avStep = 8.4;
  const avSq = 6.9;
  const avX0 = 40;
  const avY0 = 42;
  const shades = theme.avatarShades;

  let avRects = '';
  for (let y = 0; y < avSize; y++) {
    for (let x = 0; x < avSize; x++) {
      const lvl = avatarMatrix[y][x];
      // In light mode: lvl=0 empty (#F1E2DD), higher lvl -> darker red (shades[lvl])
      // In dark mode: invert brightness of the subject (1..6) so lit skin glows bright red,
      // while hair/beard stay dark red and background stays empty (#24100F)!
      const fill =
        lvl === 0
          ? shades[0]
          : mode === 'dark'
          ? shades[7 - lvl]
          : shades[lvl];
      const rx = (avX0 + x * avStep).toFixed(1);
      const ry = (avY0 + y * avStep).toFixed(1);
      if (lvl === 0) {
        avRects += `<rect x="${rx}" y="${ry}" width="${avSq}" height="${avSq}" rx="1.6" fill="${fill}" opacity="0.45"/>`;
      } else {
        const delay = ((x + y) * 0.012).toFixed(3);
        avRects += `<rect class="av" x="${rx}" y="${ry}" width="${avSq}" height="${avSq}" rx="1.6" fill="${fill}" style="animation-delay:${delay}s"/>`;
      }
    }
  }

  // Right: 5x7 pixel name inside a contribution grid
  const cols = 31;
  const rows = 9;
  const nameStartX = Math.floor((cols - (name.length * 6 - 1)) / 2);
  const namePixels = new Set();
  let curX = nameStartX;
  for (const ch of name) {
    const glyph = PIXEL_FONT[ch] || PIXEL_FONT[' '];
    for (let gy = 0; gy < 7; gy++) {
      for (let gx = 0; gx < glyph[gy].length; gx++) {
        if (glyph[gy][gx] === '1') {
          namePixels.add(`${curX + gx},${gy + 1}`);
        }
      }
    }
    curX += glyph[0].length + 1;
  }

  const rng = mulberry32(1337);
  const nStep = 26;
  const nSq = 21.5;
  const nX0 = 420;
  const nY0 = 56;
  let nameRects = '';
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const isLit = namePixels.has(`${c},${r}`);
      const px = nX0 + c * nStep;
      const py = nY0 + r * nStep;
      const randLevel = Math.floor(rng() * 4);
      const baseFill = theme.squares[randLevel];
      if (isLit) {
        const delay = (c * 0.045 + r * 0.025).toFixed(3);
        const litFill = mode === 'dark' ? theme.squares[3] : theme.squares[3];
        const peakFill = mode === 'dark' ? theme.squares[4] : theme.squares[4];
        nameRects += `<rect x="${px}" y="${py}" width="${nSq}" height="${nSq}" rx="4.5" fill="${baseFill}" opacity="0.55"/>`;
        nameRects += `<rect class="lit" x="${px}" y="${py}" width="${nSq}" height="${nSq}" rx="4.5" fill="${litFill}" style="animation-delay:${delay}s"/>`;
        nameRects += `<rect class="sheen" x="${px}" y="${py}" width="${nSq}" height="${nSq}" rx="4.5" fill="${peakFill}" style="animation-delay:${(c * 0.055 + 2.8).toFixed(3)}s"/>`;
      } else {
        const bgOpacity = randLevel === 0 ? 0.45 : 0.22;
        nameRects += `<rect class="noise" x="${px}" y="${py}" width="${nSq}" height="${nSq}" rx="4.5" fill="${baseFill}" opacity="${bgOpacity}" style="animation-delay:${(rng() * 0.4).toFixed(2)}s"/>`;
      }
    }
  }

  const style = `
@keyframes avPop{
  0%,100%{opacity:1;transform:scale(1)}
  1%{opacity:0;transform:scale(0.6)}
  8%,84%{opacity:1;transform:scale(1)}
  92%{opacity:0;transform:scale(0.7)}
}
@keyframes nameBuild{
  0%,100%{opacity:1}
  2%,6%{opacity:0}
  16%,84%{opacity:1}
  92%,97%{opacity:0}
}
@keyframes nameSheen{
  0%,18%,100%{opacity:0}
  26%{opacity:0.95}
  38%{opacity:0}
}
@keyframes noiseDim{
  0%,100%{opacity:0.25}
  4%{opacity:0.85}
  14%,84%{opacity:0.22}
  92%{opacity:0.7}
}
.av{transform-box:fill-box;transform-origin:center;animation:avPop 12s ease-in-out infinite}
.lit{animation:nameBuild 12s ease-in-out infinite}
.sheen{animation:nameSheen 12s ease-in-out infinite;opacity:0}
.noise{animation:noiseDim 12s ease-in-out infinite}
`;

  const body = `
<rect x="28" y="28" width="360" height="364" rx="14" fill="${theme.card}" stroke="${theme.border}" stroke-width="1"/>
<g>${avRects}</g>
<g>${nameRects}</g>
<text x="424" y="336" font-size="18.5" font-weight="700" fill="${theme.text}">${esc(role)}</text>
<rect x="424" y="354" width="10" height="10" rx="2.5" fill="${theme.accent}"/>
<text x="444" y="364" font-size="15" fill="${theme.muted}">${esc(location)}</text>
`;

  return svgWrap({
    width: W,
    height: H,
    theme,
    fontCSS,
    style,
    body,
    ariaLabel: `${config.fullName} — ${role}, ${location}`,
  });
}

// ---------------------------------------------------------------------------
// 2. ABOUT (git log --graph)
// ---------------------------------------------------------------------------
async function renderAbout(theme) {
  const W = 1280;
  const rows = config.about || [];
  const rowH = 54;
  const H = 96 + rows.length * rowH + 22;

  const lastUpdated = data.fetchedAt
    ? `updated ${new Date(data.fetchedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}`
    : '';
  const allText =
    `about git log --graph (HEAD -> main) ${lastUpdated} ` +
    rows.map((r) => `${shortHash(r.message)} ${r.message} ${r.date}`).join(' ');
  const fontCSS = await getFontFaceCSS(allText, true);

  const lineX = 54;
  const lineY1 = 104;
  const lineY2 = 104 + (rows.length - 1) * rowH;
  const lineLen = lineY2 - lineY1;

  let commitsSvg = '';
  rows.forEach((r, i) => {
    const y = 104 + i * rowH;
    const hash = shortHash(r.message);
    const delay = (0.35 + i * 0.35).toFixed(2);
    const headTag = i === 0 ? `<tspan fill="${theme.accent}" font-weight="700" dx="8">(HEAD -&gt; main)</tspan>` : '';
    const dotFill = i === 0 ? theme.accent : theme.squares[2];
    commitsSvg += `
<g class="commit" style="animation-delay:${delay}s">
  <rect x="${lineX - 6}" y="${y - 6}" width="12" height="12" rx="3" fill="${dotFill}" stroke="${theme.card}" stroke-width="2"/>
  <text x="86" y="${y + 5}" font-size="15.5">
    <tspan fill="${theme.muted}">${hash}</tspan>${headTag}
    <tspan fill="${theme.text}" dx="8">${esc(r.message)}</tspan>
  </text>
  <text x="${W - 44}" y="${y + 5}" font-size="13.5" fill="${theme.muted}" text-anchor="end">${esc(r.date)}</text>
</g>`;
  });

  const style = `
@keyframes drawLine{
  0%,100%{stroke-dashoffset:0}
  3%{stroke-dashoffset:${lineLen}}
  22%,84%{stroke-dashoffset:0}
  94%{stroke-dashoffset:${lineLen}}
}
@keyframes commitIn{
  0%,100%{opacity:1;transform:translateX(0)}
  2%{opacity:0;transform:translateX(-10px)}
  10%,84%{opacity:1;transform:translateX(0)}
  93%{opacity:0;transform:translateX(-8px)}
}
.branch{stroke-dasharray:${lineLen};stroke-dashoffset:0;animation:drawLine 12s ease-in-out infinite}
.commit{animation:commitIn 12s ease-in-out infinite}
`;

  const body = `
<rect x="34" y="31" width="12" height="12" rx="3" fill="${theme.accent}"/>
<text x="56" y="42" font-size="15" font-weight="700" fill="${theme.text}">about</text>
<text x="116" y="42" font-size="14" fill="${theme.muted}">git log --graph</text>
${lastUpdated ? `<text x="${W - 44}" y="42" font-size="12.5" fill="${theme.muted}" text-anchor="end">${esc(lastUpdated)}</text>` : ''}
<line x1="34" y1="62" x2="${W - 34}" y2="62" stroke="${theme.border}" stroke-width="1"/>
<line class="branch" x1="${lineX}" y1="${lineY1}" x2="${lineX}" y2="${lineY2}" stroke="${theme.squares[2]}" stroke-width="2.5" stroke-linecap="round"/>
${commitsSvg}
`;

  return svgWrap({ width: W, height: H, theme, fontCSS, style, body, ariaLabel: 'About — git log' });
}

// ---------------------------------------------------------------------------
// 3. STACK (8 square tiles per row)
// ---------------------------------------------------------------------------
async function renderStack(theme) {
  const W = 1280;
  const items = config.stack || [];
  const cols = 8;
  const rows = Math.ceil(items.length / cols);
  const tileW = 138;
  const tileH = 112;
  const gap = 14;
  const gridW = cols * tileW + (cols - 1) * gap;
  const startX = Math.round((W - gridW) / 2);
  const startY = 82;
  const H = startY + rows * tileH + (rows - 1) * gap + 34;

  const allText = 'stack tools & technologies ' + items.map((s) => s.name).join(' ');
  const fontCSS = await getFontFaceCSS(allText, true);

  let tiles = '';
  items.forEach((item, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = startX + c * (tileW + gap);
    const y = startY + r * (tileH + gap);
    const icon = getIconPath(item.slug);
    const delay = (idx * 0.075).toFixed(3);
    tiles += `
<g transform="translate(${x},${y})">
  <g class="tile" style="animation-delay:${delay}s">
    <rect width="${tileW}" height="${tileH}" rx="12" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1.2"/>
    <rect x="${tileW - 18}" y="12" width="6" height="6" rx="1.5" fill="${theme.squares[2]}" opacity="0.7"/>
    <g transform="translate(${(tileW - 34) / 2}, 22) scale(${(34 / 24).toFixed(3)})" color="${theme.text}">
      ${icon.svg}
    </g>
    <text x="${tileW / 2}" y="86" font-size="13.5" font-weight="700" fill="${theme.text}" text-anchor="middle">${esc(item.name)}</text>
  </g>
</g>`;
  });

  const style = `
@keyframes flipIn{
  0%,100%{opacity:1;transform:scaleX(1)}
  2%{opacity:0;transform:scaleX(0.08)}
  9%,84%{opacity:1;transform:scaleX(1)}
  93%{opacity:0;transform:scaleX(0.08)}
}
.tile{transform-box:fill-box;transform-origin:center;animation:flipIn 12s ease-in-out infinite}
`;

  const body = `
<rect x="34" y="31" width="12" height="12" rx="3" fill="${theme.accent}"/>
<text x="56" y="42" font-size="15" font-weight="700" fill="${theme.text}">stack</text>
<text x="116" y="42" font-size="14" fill="${theme.muted}">${items.length} tools</text>
${tiles}
`;

  return svgWrap({ width: W, height: H, theme, fontCSS, style, body, ariaLabel: 'Tech stack' });
}

// ---------------------------------------------------------------------------
// 4. STATS (half width 630 x 360) — towers of stacked blocks, log scale
// ---------------------------------------------------------------------------
async function renderStats(theme) {
  const W = 630;
  const H = 360;
  const s = data.stats;
  const metrics = [
    { label: 'Commits', value: s.commits },
    { label: 'PRs', value: s.prs },
    { label: 'Issues', value: s.issues },
    { label: 'Stars', value: s.stars },
    { label: 'Repos', value: s.repos },
  ];

  const allText =
    'stats ' +
    (data.sample ? 'Sample data ' : '') +
    metrics.map((m) => `${m.label} ${formatNumber(m.value)}`).join(' ');
  const fontCSS = await getFontFaceCSS(allText, true);

  const maxBlocks = 10;
  const maxLog = Math.max(1, ...metrics.map((m) => Math.log10(m.value + 1)));
  const colW = 104;
  const startX = 55;
  const baseY = 294;
  const blockW = 64;
  const blockH = 14;
  const blockGap = 4;

  let towers = '';
  metrics.forEach((m, mi) => {
    const cx = startX + mi * colW + colW / 2;
    const count = m.value <= 0 ? 1 : Math.max(1, Math.round((Math.log10(m.value + 1) / maxLog) * maxBlocks));
    let stack = '';
    for (let b = 0; b < count; b++) {
      const by = baseY - (b + 1) * (blockH + blockGap);
      const shadeIdx = Math.min(4, Math.max(1, Math.ceil(((b + 1) / maxBlocks) * 4)));
      const delay = (mi * 0.14 + b * 0.06).toFixed(2);
      stack += `<rect class="blk" x="${cx - blockW / 2}" y="${by}" width="${blockW}" height="${blockH}" rx="3.5" fill="${theme.squares[shadeIdx]}" style="animation-delay:${delay}s"/>`;
    }
    const labelY = baseY - count * (blockH + blockGap) - 10;
    const numDelay = (mi * 0.14 + count * 0.06 + 0.1).toFixed(2);
    towers += `
${stack}
<text class="num" x="${cx}" y="${labelY}" font-size="16" font-weight="700" fill="${theme.text}" text-anchor="middle" style="animation-delay:${numDelay}s">${formatNumber(m.value)}</text>
<text x="${cx}" y="${baseY + 22}" font-size="13" fill="${theme.muted}" text-anchor="middle">${esc(m.label)}</text>
`;
  });

  const style = `
@keyframes dropIn{
  0%,100%{opacity:1;transform:translateY(0)}
  2%{opacity:0;transform:translateY(-28px)}
  9%,84%{opacity:1;transform:translateY(0)}
  93%{opacity:0;transform:translateY(14px)}
}
@keyframes numFade{
  0%,100%{opacity:1}
  2%{opacity:0}
  10%,84%{opacity:1}
  93%{opacity:0}
}
.blk{animation:dropIn 12s cubic-bezier(.22,.9,.32,1) infinite}
.num{animation:numFade 12s ease-in-out infinite}
`;

  const body = `
<rect x="28" y="29" width="12" height="12" rx="3" fill="${theme.accent}"/>
<text x="50" y="40" font-size="15" font-weight="700" fill="${theme.text}">stats</text>
${sampleBadge(theme, W - 118, 22)}
<line x1="28" y1="60" x2="${W - 28}" y2="60" stroke="${theme.border}" stroke-width="1"/>
${towers}
<line x1="36" y1="${baseY + 2}" x2="${W - 36}" y2="${baseY + 2}" stroke="${theme.border}" stroke-width="1.5"/>
`;

  return svgWrap({ width: W, height: H, theme, fontCSS, style, body, ariaLabel: 'GitHub stats' });
}

// ---------------------------------------------------------------------------
// 5. LANGUAGES (half width 630 x 360) — 10x10 grid = 100%
// ---------------------------------------------------------------------------
async function renderLanguages(theme, mode) {
  const W = 630;
  const H = 360;
  const langsRaw = (data.languages || []).slice(0, 5);
  const palette =
    mode === 'dark'
      ? [theme.squares[4], theme.squares[3], theme.squares[2], '#F2A199', '#6E4C4A']
      : [theme.squares[4], theme.squares[3], theme.squares[2], theme.squares[1], '#B89B96'];

  // Allocate exactly 100 squares proportionally
  const totalPct = langsRaw.reduce((a, l) => a + l.percent, 0) || 1;
  const langs = langsRaw.map((l, i) => ({
    ...l,
    shade: palette[i % palette.length],
    exact: (l.percent / totalPct) * 100,
    cells: Math.floor((l.percent / totalPct) * 100),
  }));
  let rem = 100 - langs.reduce((a, l) => a + l.cells, 0);
  const byFrac = [...langs].sort((a, b) => (b.exact - b.cells) - (a.exact - a.cells));
  for (let i = 0; i < rem; i++) byFrac[i % byFrac.length].cells++;

  const allText =
    'languages 1 square = 1% ' +
    (data.sample ? 'Sample data ' : '') +
    langs.map((l) => `${l.name} ${l.cells}%`).join(' ');
  const fontCSS = await getFontFaceCSS(allText, true);

  const cellColors = [];
  for (const l of langs) {
    for (let i = 0; i < l.cells; i++) cellColors.push(l.shade);
  }

  const gX = 34;
  const gY = 86;
  const step = 24;
  const sq = 20;
  let grid = '';
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 10; c++) {
      const idx = r * 10 + c;
      const delay = (idx * 0.018).toFixed(3);
      grid += `<rect x="${gX + c * step}" y="${gY + r * step}" width="${sq}" height="${sq}" rx="3.5" fill="${theme.squares[0]}" opacity="0.45"/>`;
      grid += `<rect class="lc" x="${gX + c * step}" y="${gY + r * step}" width="${sq}" height="${sq}" rx="3.5" fill="${cellColors[idx]}" style="animation-delay:${delay}s"/>`;
    }
  }

  let legend = '';
  langs.forEach((l, i) => {
    const ly = 110 + i * 44;
    legend += `
<g transform="translate(310,${ly})">
  <rect x="0" y="0" width="16" height="16" rx="4" fill="${l.shade}"/>
  <text x="26" y="13" font-size="14.5" font-weight="700" fill="${theme.text}">${esc(l.name)}</text>
  <text x="278" y="13" font-size="14.5" fill="${theme.muted}" text-anchor="end">${l.cells}%</text>
</g>`;
  });

  const style = `
@keyframes cellPop{
  0%,100%{opacity:1;transform:scale(1)}
  2%{opacity:0;transform:scale(0.35)}
  9%,84%{opacity:1;transform:scale(1)}
  93%{opacity:0;transform:scale(0.35)}
}
.lc{transform-box:fill-box;transform-origin:center;animation:cellPop 12s ease-out infinite}
`;

  const body = `
<rect x="28" y="29" width="12" height="12" rx="3" fill="${theme.accent}"/>
<text x="50" y="40" font-size="15" font-weight="700" fill="${theme.text}">languages</text>
<text x="148" y="40" font-size="13" fill="${theme.muted}">1 sq = 1%</text>
${sampleBadge(theme, W - 118, 22)}
<line x1="28" y1="60" x2="${W - 28}" y2="60" stroke="${theme.border}" stroke-width="1"/>
${grid}
${legend}
`;

  return svgWrap({ width: W, height: H, theme, fontCSS, style, body, ariaLabel: 'Top languages' });
}

// ---------------------------------------------------------------------------
// 6. STREAK (1280 x 260) — full year graph + longest streak highlight
// ---------------------------------------------------------------------------
async function renderStreak(theme) {
  const W = 1280;
  const H = 260;
  const cal = data.calendar;
  const weeks = cal.weeks || [];
  const lStart = cal.longestStreak?.start;
  const lEnd = cal.longestStreak?.end;
  const lRange = lStart && lEnd ? `${formatDateShort(lStart)} – ${formatDateShort(lEnd)}` : '—';
  const cStart = cal.currentStreak?.start;
  const cEnd = cal.currentStreak?.end;
  const cRange = cStart && cEnd ? `${formatDateShort(cStart)} – ${formatDateShort(cEnd)}` : '—';

  const allText =
    `streak total contributions current longest days ${formatNumber(cal.totalContributions)} ` +
    `${cal.currentStreak?.count || 0} ${cal.longestStreak?.count || 0} ${lRange} ${cRange} ` +
    (data.sample ? 'Sample data' : '');
  const fontCSS = await getFontFaceCSS(allText, true);

  const gX = 36;
  const gY = 92;
  const step = 17.5;
  const sq = 14;
  let streakIndex = 0;
  let graph = '';
  weeks.forEach((week, wi) => {
    week.forEach((day, di) => {
      const px = (gX + wi * step).toFixed(1);
      const py = (gY + di * step).toFixed(1);
      const inLongest = lStart && lEnd && day.date >= lStart && day.date <= lEnd;
      const baseFill = theme.squares[day.level || 0];
      const baseDelay = (wi * 0.014 + di * 0.01).toFixed(3);
      graph += `<rect class="sq" x="${px}" y="${py}" width="${sq}" height="${sq}" rx="2.8" fill="${baseFill}" style="animation-delay:${baseDelay}s"/>`;
      if (inLongest) {
        const hlDelay = (1.1 + streakIndex * 0.065).toFixed(3);
        streakIndex++;
        graph += `<rect class="stk" x="${px}" y="${py}" width="${sq}" height="${sq}" rx="2.8" fill="${theme.accent}" stroke="${theme.text}" stroke-width="1" style="animation-delay:${hlDelay}s"/>`;
      }
    });
  });

  const panelX = 972;
  const stats = `
<line x1="${panelX - 18}" y1="80" x2="${panelX - 18}" y2="${H - 28}" stroke="${theme.border}" stroke-width="1"/>
<g transform="translate(${panelX},92)">
  <text x="0" y="0" font-size="12" fill="${theme.muted}">TOTAL CONTRIBUTIONS</text>
  <text x="0" y="28" font-size="26" font-weight="700" fill="${theme.text}">${formatNumber(cal.totalContributions)}</text>
</g>
<g transform="translate(${panelX},152)">
  <text x="0" y="0" font-size="12" fill="${theme.muted}">CURRENT STREAK</text>
  <text x="0" y="24" font-size="20" font-weight="700" fill="${theme.text}">${cal.currentStreak?.count || 0} days</text>
  <text x="116" y="23" font-size="12" fill="${theme.muted}">${esc(cRange)}</text>
</g>
<g transform="translate(${panelX},206)">
  <text x="0" y="0" font-size="12" fill="${theme.muted}">LONGEST STREAK</text>
  <text x="0" y="24" font-size="20" font-weight="700" fill="${theme.accent}">${cal.longestStreak?.count || 0} days</text>
  <text x="116" y="23" font-size="12" fill="${theme.muted}">${esc(lRange)}</text>
</g>
`;

  const style = `
@keyframes sqIn{
  0%,100%{opacity:1}
  2%{opacity:0}
  8%,84%{opacity:1}
  93%{opacity:0}
}
@keyframes streakLight{
  0%,100%{opacity:1}
  4%,12%{opacity:0}
  18%,84%{opacity:1}
  93%{opacity:0}
}
.sq{animation:sqIn 13s ease-in-out infinite}
.stk{animation:streakLight 13s ease-in-out infinite}
`;

  const body = `
<rect x="34" y="31" width="12" height="12" rx="3" fill="${theme.accent}"/>
<text x="56" y="42" font-size="15" font-weight="700" fill="${theme.text}">streak</text>
<text x="128" y="42" font-size="13.5" fill="${theme.muted}">contribution year</text>
${sampleBadge(theme, W - 122, 24)}
<line x1="34" y1="62" x2="${W - 34}" y2="62" stroke="${theme.border}" stroke-width="1"/>
${graph}
${stats}
`;

  return svgWrap({ width: W, height: H, theme, fontCSS, style, body, ariaLabel: 'Contribution streak' });
}

// ---------------------------------------------------------------------------
// 7. PROJECTS (heading + 4 half-width cards)
// ---------------------------------------------------------------------------
async function renderProjectsHeading(theme) {
  const W = 1280;
  const H = 68;
  const fontCSS = await getFontFaceCSS('projects selected repositories', true);
  const body = `
<rect x="34" y="28" width="12" height="12" rx="3" fill="${theme.accent}"/>
<text x="56" y="39" font-size="15" font-weight="700" fill="${theme.text}">projects</text>
<text x="144" y="39" font-size="13.5" fill="${theme.muted}">selected repositories</text>
<text x="${W - 34}" y="39" font-size="13" fill="${theme.muted}" text-anchor="end">${config.projects.length} repos</text>
`;
  return svgWrap({ width: W, height: H, theme, fontCSS, style: '', body, ariaLabel: 'Projects heading' });
}

async function renderProjectCard(theme, proj, idx) {
  const W = 630;
  const H = 178;
  const descLines = wrapText(proj.description, 52).slice(0, 2);
  const allText = `${proj.name} ${descLines.join(' ')} ${proj.language} ${(proj.tags || []).join(' ')} ↗`;
  const fontCSS = await getFontFaceCSS(allText, true);

  let tagsSvg = '';
  let tx = 28;
  for (const tag of proj.tags || []) {
    const tw = tag.length * 8.2 + 22;
    tagsSvg += `
<rect x="${tx}" y="128" width="${tw.toFixed(1)}" height="24" rx="12" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
<text x="${(tx + tw / 2).toFixed(1)}" y="144" font-size="11.5" fill="${theme.muted}" text-anchor="middle">${esc(tag)}</text>`;
    tx += tw + 8;
  }

  const delay = (idx * 0.16).toFixed(2);
  const style = `
@keyframes cardIn{
  0%,100%{opacity:1;transform:translateY(0)}
  2%{opacity:0;transform:translateY(8px)}
  10%,85%{opacity:1;transform:translateY(0)}
  94%{opacity:0;transform:translateY(6px)}
}
.pc{animation:cardIn 12s ease-in-out infinite}
`;

  const langLabel = proj.language || '';
  const langDotX = W - 28 - langLabel.length * 7.8 - 14;
  const body = `
<g class="pc" style="animation-delay:${delay}s">
  <rect x="28" y="28" width="10" height="10" rx="2.5" fill="${theme.accent}"/>
  <text x="48" y="38" font-size="17" font-weight="700" fill="${theme.text}">${esc(proj.name)}</text>
  <text x="${W - 28}" y="38" font-size="15" fill="${theme.muted}" text-anchor="end">↗</text>
  ${descLines.map((ln, i) => `<text x="28" y="${70 + i * 22}" font-size="13.8" fill="${theme.muted}">${esc(ln)}</text>`).join('')}
  ${tagsSvg}
  <circle cx="${langDotX.toFixed(1)}" cy="140" r="5" fill="${proj.languageColor || theme.accent}"/>
  <text x="${W - 28}" y="144" font-size="12.5" fill="${theme.text}" text-anchor="end">${esc(langLabel)}</text>
</g>
`;

  return svgWrap({ width: W, height: H, theme, fontCSS, style, body, ariaLabel: proj.name });
}

// ---------------------------------------------------------------------------
// 8. LINKS (4 quarter-width buttons)
// ---------------------------------------------------------------------------
async function renderLinkCard(theme, link, idx) {
  const W = 300;
  const H = 84;
  const fontCSS = await getFontFaceCSS(`${link.label} ${link.handle}`, true);
  const icon = getIconPath(link.slug);
  const delay = (idx * 0.14).toFixed(2);

  const style = `
@keyframes btnPop{
  0%,100%{opacity:1;transform:scale(1)}
  2%{opacity:0;transform:scale(0.95)}
  9%,85%{opacity:1;transform:scale(1)}
  94%{opacity:0;transform:scale(0.96)}
}
.lb{transform-box:fill-box;transform-origin:center;animation:btnPop 12s ease-in-out infinite}
`;

  const body = `
<g class="lb" style="animation-delay:${delay}s">
  <rect x="18" y="18" width="48" height="48" rx="12" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
  <g transform="translate(30,30)" color="${theme.accent}">${icon.svg}</g>
  <text x="82" y="38" font-size="16" font-weight="700" fill="${theme.text}">${esc(link.label)}</text>
  <text x="82" y="59" font-size="12.5" fill="${theme.muted}">${esc(link.handle)}</text>
</g>
`;

  return svgWrap({ width: W, height: H, theme, fontCSS, style, body, ariaLabel: link.label });
}

// ---------------------------------------------------------------------------
// 9. FOOTER (1280 x 116)
// ---------------------------------------------------------------------------
async function renderFooter(theme) {
  const W = 1280;
  const H = 116;
  const text = `$ git push origin main Everything up-to-date ${config.username}`;
  const fontCSS = await getFontFaceCSS(text, true);

  const count = 42;
  const x0 = 36;
  const y0 = 60;
  const step = 28.8;
  const sq = 22;
  let bar = '';
  for (let i = 0; i < count; i++) {
    const shade = theme.squares[Math.min(4, Math.max(2, Math.floor((i / count) * 4) + 1))];
    const delay = (0.2 + i * 0.045).toFixed(3);
    bar += `<rect x="${(x0 + i * step).toFixed(1)}" y="${y0}" width="${sq}" height="${sq}" rx="4" fill="${theme.squares[0]}" opacity="0.45"/>`;
    bar += `<rect class="pb" x="${(x0 + i * step).toFixed(1)}" y="${y0}" width="${sq}" height="${sq}" rx="4" fill="${shade}" style="animation-delay:${delay}s"/>`;
  }

  const style = `
@keyframes fillSq{
  0%,100%{opacity:1}
  2%,6%{opacity:0}
  12%,84%{opacity:1}
  92%,97%{opacity:0}
}
@keyframes doneFade{
  0%,100%{opacity:1}
  2%,18%{opacity:0}
  26%,84%{opacity:1}
  92%,97%{opacity:0}
}
.pb{animation:fillSq 11s ease-in-out infinite}
.done{animation:doneFade 11s ease-in-out infinite}
`;

  const body = `
<text x="36" y="42" font-size="16" font-weight="700" fill="${theme.text}"><tspan fill="${theme.accent}">$</tspan> git push origin main</text>
<text class="done" x="${W - 36}" y="42" font-size="15" font-weight="700" fill="${theme.accent}" text-anchor="end">Everything up-to-date</text>
${bar}
`;

  return svgWrap({ width: W, height: H, theme, fontCSS, style, body, ariaLabel: 'git push origin main — Everything up-to-date' });
}

// ---------------------------------------------------------------------------
// README.md generator
// ---------------------------------------------------------------------------
function pic(name, alt, width = '100%', v = '') {
  const q = v ? `?v=${v}` : '';
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="./profile/cards/${name}-dark.svg${q}"><source media="(prefers-color-scheme: light)" srcset="./profile/cards/${name}-light.svg${q}"><img alt="${esc(alt)}" src="./profile/cards/${name}-dark.svg${q}" width="${width}"></picture>`;
}

function writeReadme() {
  const cacheKey = crypto
    .createHash('sha1')
    .update(JSON.stringify({ t: data.fetchedAt || Date.now(), p: config.projects, th: config.activeTheme }))
    .digest('hex')
    .slice(0, 8);
  const projectLinks = config.projects.map(
    (p, i) => `<a href="${esc(p.url)}">${pic(`project-${i + 1}`, `${p.name} — ${p.description}`, '49%', cacheKey)}</a>`
  );
  const socialLinks = config.links.map(
    (l, i) => `<a href="${esc(l.url)}">${pic(`link-${i + 1}`, `${l.label} (${l.handle})`, '23%', cacheKey)}</a>`
  );

  const md = `<div align="center">

${pic('header', `${config.fullName} — ${config.role}`, '100%', cacheKey)}

${pic('about', 'About — git log', '100%', cacheKey)}

${pic('stack', 'Tech stack', '100%', cacheKey)}

${pic('stats', 'GitHub stats', '49%', cacheKey)}
${pic('languages', 'Top languages', '49%', cacheKey)}

${pic('streak', 'Contribution year and longest streak', '100%', cacheKey)}

${pic('projects-heading', 'Selected projects', '100%', cacheKey)}

${projectLinks[0]}
${projectLinks[1]}

${projectLinks[2]}
${projectLinks[3]}

${socialLinks.join('\n')}

${pic('footer', 'git push origin main — Everything up-to-date', '100%', cacheKey)}

</div>
`;

  fs.writeFileSync(path.join(rootDir, 'README.md'), md, 'utf8');
}

// ---------------------------------------------------------------------------
// Run all renders
// ---------------------------------------------------------------------------
async function main() {
  fs.mkdirSync(cardsDir, { recursive: true });
  const avatarMatrix = await loadAvatarMatrix(40);

  const cliTheme = process.argv.find((a) => a.startsWith('--theme='))?.split('=')[1];
  const themeName = cliTheme || config.activeTheme || 'red';
  const activeThemes = config.themePresets?.[themeName] || config.themes;
  if (!activeThemes?.light || !activeThemes?.dark) {
    throw new Error(`Unknown theme "${themeName}". Available: ${Object.keys(config.themePresets || {}).join(', ')}`);
  }

  let count = 0;
  for (const mode of ['light', 'dark']) {
    const theme = activeThemes[mode];
    const outputs = [
      ['header', await renderHeader(theme, mode, avatarMatrix)],
      ['about', await renderAbout(theme)],
      ['stack', await renderStack(theme)],
      ['stats', await renderStats(theme)],
      ['languages', await renderLanguages(theme, mode)],
      ['streak', await renderStreak(theme)],
      ['projects-heading', await renderProjectsHeading(theme)],
      ['footer', await renderFooter(theme)],
    ];

    for (let i = 0; i < config.projects.length; i++) {
      outputs.push([`project-${i + 1}`, await renderProjectCard(theme, config.projects[i], i)]);
    }
    for (let i = 0; i < config.links.length; i++) {
      outputs.push([`link-${i + 1}`, await renderLinkCard(theme, config.links[i], i)]);
    }

    for (const [name, svg] of outputs) {
      fs.writeFileSync(path.join(cardsDir, `${name}-${mode}.svg`), svg, 'utf8');
      count++;
    }
  }

  writeReadme();
  console.log(`Rendered ${count} SVG cards (${themeName} theme) into profile/cards/ and updated README.md (${data.sample ? 'sample data' : 'live GitHub data'}).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
