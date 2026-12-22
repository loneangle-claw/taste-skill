#!/usr/bin/env node
// UI 底層規則檢查：量測實際畫出來的畫面，不看原始碼。
// 用法：node check.mjs <檔案或網址> [寬x高] [--dark] [--shot 輸出.png]
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const dark = args.includes('--dark');
const si = args.indexOf('--shot');
const shot = si >= 0 ? args[si + 1] : null;
const pos = args.filter((a, i) => !a.startsWith('--') && (si < 0 || i !== si + 1));
if (!pos[0]) { console.error('用法：node check.mjs <檔案或網址> [寬x高] [--dark] [--shot 輸出.png]'); process.exit(2); }
const [w, h] = (pos[1] || '1280x800').split('x').map(Number);
const [file, hash] = pos[0].split('#');
const url = existsSync(file) ? pathToFileURL(resolve(file)).href + (hash ? '#' + hash : '') : pos[0];

let chromium;
for (const base of [process.cwd() + '/', import.meta.url]) {
  try { ({ chromium } = createRequire(base)('playwright')); break; } catch {}
}
if (!chromium) { console.error('找不到 Playwright，請改用人工逐條核對。'); process.exit(2); }

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: w, height: h }, colorScheme: dark ? 'dark' : 'light' });
await page.goto(url, { waitUntil: 'load' });
if (dark) await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
await page.waitForTimeout(800);
if (shot) await page.screenshot({ path: shot, fullPage: true });

const png = (await page.screenshot({ fullPage: true })).toString('base64');
const out = await page.evaluate(async (png) => {
  const res = [];
  const add = (lv, rule, msg) => res.push({ lv, rule, msg });
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const cache = {};
  const rgba = (s) => cache[s] ||= (() => {
    cx.clearRect(0, 0, 1, 1); cx.fillStyle = s; cx.fillRect(0, 0, 1, 1);
    const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255];
  })();
  const lin = (v) => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  const lch = ([r, g, b]) => {
    r = lin(r); g = lin(g); b = lin(b);
    const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
    const A = 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, B = .0259040371 * l + .7827717662 * m - .808675766 * s;
    return { L: .2104542553 * l + .793617785 * m - .0040720468 * s, C: Math.hypot(A, B), H: (Math.atan2(B, A) * 180 / Math.PI + 360) % 360, B };
  };
  const lum = ([r, g, b]) => .2126 * lin(r) + .7152 * lin(g) + .0722 * lin(b);
  const con = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const hex = (c) => '#' + c.slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  const over = (t, b) => [0, 1, 2].map(i => Math.round(t[i] * t[3] + b[i] * (1 - t[3]))).concat(1);
  const bgOf = (el) => {
    const st = []; let unsure = false;
    for (let e = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.backgroundImage !== 'none') unsure = true;
      const c = rgba(s.backgroundColor); if (c[3] > 0) st.push(c); if (c[3] === 1) break;
    }
    let b = [255, 255, 255, 1]; while (st.length) b = over(st.pop(), b);
    return { c: b, unsure };
  };
  const label = (el) => {
    const c = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/)[0] : '';
    const t = (el.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 12);
    return el.tagName.toLowerCase() + c + (t ? `「${t}」` : '');
  };
  const ownText = (el) => [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
  const isCtl = (el) => el.matches('button,a,[role=button],input[type=submit],input[type=button]');
  const isField = (el) => el.matches('input,select,textarea');
  const els = [...document.body.querySelectorAll('*'), document.body].filter(e => {
    if (e.closest('svg') && e.tagName.toLowerCase() !== 'svg') return false;
    const r = e.getBoundingClientRect(), s = getComputedStyle(e);
    return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && +s.opacity > .05;
  });
  const view = innerWidth * innerHeight;
  const info = els.map(el => {
    const s = getComputedStyle(el), r = el.getBoundingClientRect(), bg = rgba(s.backgroundColor);
    const four = ['Top', 'Right', 'Bottom', 'Left'].every(k => parseFloat(s['border' + k + 'Width']) >= 1 && s['border' + k + 'Style'] !== 'none' && rgba(s['border' + k + 'Color'])[3] > .05);
    return { el, s, r, bg, four, box: bg[3] > .05 || four, area: r.width * r.height };
  });
  const by = new Map(info.map(i => [i.el, i]));
  const outer = (i) => { for (let p = i.el.parentElement; p; p = p.parentElement) { const q = by.get(p); if (q?.box) return q; } };
  const list = (a, n = 4) => [...new Set(a)].slice(0, n).join('、') + (new Set(a).size > n ? ` 等 ${new Set(a).size} 處` : '');
  const rad = (i) => { const v = i.s.borderTopLeftRadius; return v.includes('%') ? parseFloat(v) / 100 * i.r.width : parseFloat(v) || 0; };

  // S1
  let bad = [];
  for (const i of info) {
    if (!i.box) continue; const o = outer(i); if (!o) continue;
    const R = rad(o), r = rad(i); if (R < 4) continue;
    if (r >= Math.min(i.r.width, i.r.height) / 2 - 1 || R >= Math.min(o.r.width, o.r.height) / 2 - 1) continue;
    const dx = i.r.left - o.r.left, dy = i.r.top - o.r.top;
    if (dx < 1 || dy < 1 || Math.abs(dx - dy) > 4 || Math.max(dx, dy) >= R) continue;
    const want = Math.max(0, R - Math.min(dx, dy));
    if (Math.abs(want - r) > 2) bad.push(`${label(i.el)} 是 ${Math.round(r)}，應為 ${Math.round(want)}`);
  }
  if (bad.length) add('✗', 'S1 同心圓角', list(bad));
  // S2
  bad = [];
  for (const { el, s } of info) for (const k of ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'rowGap', 'columnGap', 'marginTop', 'marginBottom']) {
    if (k.startsWith('margin') && el === document.body) continue;
    const v = Math.abs(parseFloat(s[k])); if (!(v > 2)) continue;
    if (Math.abs(v / 4 - Math.round(v / 4)) > .03) bad.push(`${label(el)} ${k} ${+v.toFixed(1)}px`);
  }
  if (bad.length) add('✗', 'S2 4 點間距', list(bad));
  // S3
  bad = [];
  for (const { el, s } of info) {
    if (s.boxShadow === 'none') continue;
    const layers = s.boxShadow.split(/,(?![^(]*\))/);
    const blur = layers.some(l => parseFloat((l.match(/-?[\d.]+px/g) || [])[2]) > 0);
    if (blur && layers.length < 3) bad.push(`${label(el)} 只有 ${layers.length} 層`);
  }
  if (bad.length) add('!', 'S3 三層陰影', list(bad));
  // S4（深色）
  const page0 = bgOf(document.body).c;
  if (lch(page0).L < .35) {
    bad = [];
    for (const i of info) {
      if (i.bg[3] < 1 || i.area < view * .01 || isCtl(i.el) || isField(i.el)) continue;
      const o = outer(i); if (!o) continue;
      const a = lch(i.bg), b = lch(bgOf(o.el).c); if (a.C > .08) continue;
      if (a.L < b.L + .015) bad.push(`${label(i.el)} ${hex(i.bg)} 沒有比外層亮`);
    }
    if (bad.length) add('!', 'S4 表面層級', list(bad));
  }
  // S5
  const im = new Image(); im.src = 'data:image/png;base64,' + png; await im.decode();
  const k = Math.min(1, 400 / im.width), c2 = document.createElement('canvas');
  c2.width = im.width * k; c2.height = Math.max(1, im.height * k);
  const x2 = c2.getContext('2d'); x2.imageSmoothingEnabled = false; x2.drawImage(im, 0, 0, c2.width, c2.height);
  const px = x2.getImageData(0, 0, c2.width, c2.height).data; let sat = 0;
  for (let i = 0; i < px.length; i += 4) if (lch([px[i], px[i + 1], px[i + 2]]).C > .1) sat++;
  const pct = sat / (px.length / 4) * 100;
  if (pct > 10) add('!', 'S5 60:30:10', `鮮豔色佔畫面 ${pct.toFixed(1)}%（上限 10%，照片也會算進去）`);
  // C1
  const grays = [];
  for (const i of info) {
    const cs = []; if (i.bg[3] === 1) cs.push(i.bg); if (i.four) cs.push(rgba(i.s.borderTopColor)); if (ownText(i.el)) cs.push(rgba(i.s.color));
    for (const c of cs) if (c[3] === 1 && Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]) === 0 && c[0] > 8 && c[0] < 250) grays.push(hex(c));
  }
  if (grays.length) add('✗', 'C1 帶色中性灰', `純灰 ${list(grays, 6)}`);
  // C2
  const warm = [], cool = [];
  for (const i of info) {
    if (i.bg[3] < 1 || i.area < view * .015) continue; const c = lch(i.bg);
    if (c.C < .004 || c.C > .06) continue;
    if ([i.el, ...i.el.querySelectorAll('*')].some(e => { const t = lch(rgba(getComputedStyle(e).color)); return t.C > .09 && c.C > .01 && Math.abs(((t.H - c.H + 540) % 360) - 180) < 30; })) continue; // 語意淡底
    (c.B > .003 ? warm : c.B < -.003 ? cool : []).push(hex(i.bg));
  }
  if (warm.length && cool.length) add('✗', 'C2 單一色溫', `暖 ${list(warm, 3)} 與冷 ${list(cool, 3)} 並存`);
  // C3
  bad = info.filter(i => i.four && !isField(i.el) && !isCtl(i.el) && i.area > view * .005 && con(over(rgba(i.s.borderTopColor), bgOf(i.el).c), bgOf(i.el.parentElement || i.el).c) > 1.35).map(i => label(i.el));
  const lines = info.filter(i => !i.four && i.r.width > innerWidth * .2 && ['Top', 'Bottom'].some(q => parseFloat(i.s['border' + q + 'Width']) >= 1 && con(over(rgba(i.s['border' + q + 'Color']), bgOf(i.el).c), bgOf(i.el).c) > 1.35)).map(i => label(i.el));
  if (bad.length + lines.length > 2) add('!', 'C3 用底色不用框線', list([...bad, ...lines]));
  // 飽和色
  const vivid = (c) => c[3] > .5 && lch(c).C > .1;
  const groups = (hs, d = 20) => { const g = []; for (const h of hs) if (!g.some(q => Math.abs(((q - h + 540) % 360) - 180) < d)) g.push(h); return g; };
  // C4
  const solid = info.filter(i => isCtl(i.el) && vivid(i.bg));
  const gh = groups(solid.map(i => lch(i.bg).H));
  if (gh.length > 1) add('✗', 'C4 飽和度預算', `${gh.length} 種色相的實色按鈕：${list(solid.map(i => label(i.el)), 6)}`);
  else if (solid.filter(i => i.r.top < innerHeight).length > 2) add('!', 'C4 飽和度預算', `首屏有 ${solid.length} 個實色按鈕：${list(solid.map(i => label(i.el)))}`);
  // C5
  bad = info.filter(i => !isCtl(i.el) && vivid(i.bg) && i.area > view * .01 && (i.el.innerText || '').trim().length > 3).map(i => `${label(i.el)} ${hex(i.bg)}`);
  if (bad.length) add('!', 'C5 替細節上色', `整塊實色：${list(bad)}`);
  // C6–C8
  const uses = [];
  for (const i of info) { if (vivid(i.bg)) uses.push([i.bg, i.el]); else if (ownText(i.el) && vivid(rgba(i.s.color))) uses.push([rgba(i.s.color), i.el]); }
  for (const e of document.querySelectorAll('svg *')) { const s = getComputedStyle(e); for (const v of [s.fill, s.stroke]) if (v && v !== 'none' && !v.startsWith('url') && e.getBoundingClientRect().width) { const c = rgba(v); if (vivid(c)) uses.push([c, e.closest('[aria-label]') || e]); } }
  const hs = groups(uses.map(u => lch(u[0]).H));
  const near = (c, h) => Math.abs(((lch(c).H - h + 540) % 360) - 180) < 20;
  if (solid.length) { const H = lch(solid[0].bg).H, n = uses.filter(u => near(u[0], H)).length; if (n < 3) add('!', 'C6 重複主色', `主色只出現 ${n} 次（至少 3 次）`); }
  const wide = groups(uses.map(u => lch(u[0]).H), 45);
  if (wide.length > 4) add('✗', 'C8 色相協調', `畫面有 ${wide.length} 組色相（主色、對比色、狀態色合計通常不超過 4）`);
  const inv = hs.map(h => { const u = uses.filter(q => near(q[0], h)); return `${hex(u[0][0])} × ${u.length}：${list(u.map(q => label(q[1])), 6)}`; });
  // 對比
  bad = [];
  for (const i of info) {
    if (!ownText(i.el) || i.el.matches(':disabled')) continue; const b = bgOf(i.el); if (b.unsure) continue;
    const size = parseFloat(i.s.fontSize), big = size >= 24 || (size >= 18.6 && +i.s.fontWeight >= 700), v = con(over(rgba(i.s.color), b.c), b.c);
    if (v < (big ? 3 : 4.5) - .02) bad.push(`${label(i.el)} ${v.toFixed(1)}:1`);
  }
  if (bad.length) add('✗', '文字對比', list(bad));
  return { res, inv, pct };
}, png);
await browser.close();

console.log(`\n${pos[0]}  ${w}x${h}${dark ? ' 深色' : ''}`);
if (!out.res.length) console.log('  ✓ 自動檢查全部通過');
for (const r of out.res.sort((a, b) => (a.lv === '!') - (b.lv === '!'))) console.log(`  ${r.lv} ${r.rule}：${r.msg}`);
console.log(`  鮮豔色佔比 ${out.pct.toFixed(1)}%`);
console.log('  顏色用在哪（C7 請人工確認一色一義）：');
for (const l of out.inv) console.log('    ' + l);
process.exit(out.res.some(r => r.lv === '✗') ? 1 : 0);
