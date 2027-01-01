/* سیستم بچ لوگو — افزونه‌ی نسخه ۳ (روی index.html نسخه‌ی ۲٫۰٫۰ لود می‌شود)
   ۱) چینش هوشمند با لنگر  ۲) ناحیه‌ی امن گرید ۳:۴  ۳) پردازش کم‌مصرف برای گوشی
   ۴) دانلود ZIP / تکی / اشتراک مستقیم (هر تعداد عکس، خودکار دسته‌دسته)  ۵) UI فشرده‌تر و ریسپانسیو
   ۶) اصلاح نور و رنگ برای تک‌تک عکس‌ها (خودکار، پریست، اسلایدرهای کامل، اعمال روی همه) */
(function () {
'use strict';
const UA = navigator.userAgent;
const IOS = /iP(hone|ad|od)/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const MOBILE = IOS || /Android/i.test(UA);
const MAXPX = IOS ? 14e6 : 36e6;          // سقف پیکسل canvas (سافاری iOS حدود ۱۶٫۷ میلیون)
const CONF_LABEL = { high: 'دقت بالا', mid: 'دقت متوسط', low: 'دقت کم' };
const r4 = n => Math.round(n * 10000) / 10000;
const tick = () => new Promise(r => setTimeout(r, 0));

// ---------- CSS ----------
const css = document.createElement('style');
css.textContent = `
:root{--radius:13px;--shadow:0 1px 2px rgba(15,31,26,.04),0 4px 14px rgba(15,31,26,.05)}
.panel{padding:14px;margin-bottom:12px}
main.shell{padding:16px 14px 40px}
.appbar-inner{padding:8px 14px}
button{padding:9px 16px;border-radius:10px}
.pcard{padding:10px 8px 9px;gap:6px;border-radius:12px}
.tile{padding:6px;border-radius:11px}
.step{padding:14px}
.issue.info{background:var(--info-bg);color:var(--info-fg);border-color:var(--info-bd)}
.badge.smart{background:var(--info-bg);color:var(--info-fg)}
.badge.smart.low{background:var(--warn-bg);color:var(--warn-fg)}
.tile>button.sm{width:100%}
.dl-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-top:12px}
.smart-sug{font-size:13px;font-weight:600;margin:6px 0}
@media(max-width:759px){
 main.shell{padding:12px 12px 24px}
 .panel{padding:12px;border-radius:12px}
 .dl-bar,#reviewPanel .panel>.btn-row{position:sticky;bottom:0;z-index:20;background:var(--surface);
  margin:12px -12px -12px;padding:10px 12px calc(10px + env(safe-area-inset-bottom));border-top:1px solid var(--border-soft);border-radius:0 0 12px 12px}
 .dl-grid{grid-template-columns:1fr}
 .tiles{gap:8px}
}`;
document.head.appendChild(css);

// ---------- ناحیه‌ی امن: UI استوری + بریدگی گرید ۳:۴ ----------
function uiZones(r) {
  return Math.abs(Math.log(r / (9 / 16))) <= RATIO_TOLERANCE ? [{ x: 0, y: 0, w: 1, h: 0.14 }, { x: 0, y: 0.80, w: 1, h: 0.20 }] : [];
}
function gridZones(r) {
  if (r < 0.7 || r > 1.3) return [];
  if (r > 0.75) { const s = (1 - 0.75 / r) / 2; return [{ x: 0, y: 0, w: s, h: 1 }, { x: 1 - s, y: 0, w: s, h: 1 }]; }
  const s = (1 - r / 0.75) / 2;
  return [{ x: 0, y: 0, w: 1, h: s }, { x: 0, y: 1 - s, w: 1, h: s }];
}
window.safeZones = r => uiZones(r).concat(gridZones(r));
function overlapFrac(a, b) {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return (w * h) / (a.w * a.h);
}
function avoid(x, y, lw, lh, w, h, gap) {
  uiZones(w / h).forEach(z => {
    if (!rectsOverlap({ x: x / w, y: y / h, w: lw / w, h: lh / h }, z)) return;
    if (z.y >= 0.5) y = Math.min(y, z.y * h - lh - gap); else y = Math.max(y, (z.y + z.h) * h + gap);
  });
  return { x, y };
}

// ---------- چینش هوشمند (لنگر) ----------
const SMART_MODES = ['hv', 'short', 'dim'];
const MODE_KEYS = { hv: ['mxS', 'myD'], short: ['mxS', 'myS'], dim: ['mxD', 'myD'] };
function anchorFeatures(o) {
  const ref = 1000, ratio = o.ratio;
  const w = ratio >= 1 ? ref * ratio : ref, h = ratio >= 1 ? ref : ref / ratio, short = Math.min(w, h);
  const lw = short * o.sizePct / 100, lh = lw * logoAspect();
  const x = o.xFrac * w, y = o.yFrac * h;
  const right = (x + lw / 2) > w / 2, bottom = (y + lh / 2) > h / 2;
  const mx = right ? w - (x + lw) : x, my = bottom ? h - (y + lh) : y;
  return { lr: Math.log(ratio), corner: (bottom ? 'b' : 't') + (right ? 'r' : 'l'), size: o.sizePct,
    mxS: mx / short * 100, myS: my / short * 100, mxD: mx / w * 100, myD: my / h * 100,
    tx: o.textOffXPct || 0, ty: o.textOffYPct || 0, rect: { x, y, lw }, w, h, short };
}
function lerpAt(list, lr, get) {
  if (list.length === 1 || lr <= list[0].lr) return get(list[0]);
  if (lr >= list[list.length - 1].lr) return get(list[list.length - 1]);
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i], b = list[i + 1];
    if (lr >= a.lr && lr <= b.lr) { const t = b.lr === a.lr ? 0 : (lr - a.lr) / (b.lr - a.lr); return get(a) + (get(b) - get(a)) * t; }
  }
  return get(list[0]);
}
const unitPx = (key, pct, w, h, short) => key[2] === 'D' ? pct / 100 * (key[1] === 'x' ? w : h) : pct / 100 * short;
function placeFromList(list, w, h, mode, corner) {
  const lr = Math.log(w / h), short = Math.min(w, h), kx = MODE_KEYS[mode][0], ky = MODE_KEYS[mode][1];
  const size = lerpAt(list, lr, f => f.size);
  const mx = unitPx(kx, lerpAt(list, lr, f => f[kx]), w, h, short);
  const my = unitPx(ky, lerpAt(list, lr, f => f[ky]), w, h, short);
  const lw = short * size / 100, lh = lw * logoAspect();
  return { x: corner[1] === 'r' ? w - mx - lw : mx, y: corner[0] === 'b' ? h - my - lh : my, lw,
    tx: lerpAt(list, lr, f => f.tx), ty: lerpAt(list, lr, f => f.ty) };
}
function smartPredict(w, h, overrides) {
  const feats = (overrides || []).filter(o => isFinite(o.ratio) && isFinite(o.xFrac) && isFinite(o.yFrac) && isFinite(o.sizePct)).map(anchorFeatures);
  if (!feats.length) return null;
  const lr = Math.log(w / h);
  let nearest = feats[0];
  feats.forEach(f => { if (Math.abs(f.lr - lr) < Math.abs(nearest.lr - lr)) nearest = f; });
  const corner = nearest.corner;
  const group = feats.filter(f => f.corner === corner).sort((a, b) => a.lr - b.lr);
  let mode = 'hv', loo = 0;
  if (group.length >= 2) {            // leave-one-out برای انتخاب بهترین مدل
    let best = Infinity;
    SMART_MODES.forEach(m => {
      let err = 0;
      group.forEach((a, i) => {
        const p = placeFromList(group.filter((_, j) => j !== i), a.w, a.h, m, corner);
        err += (Math.abs(p.x - a.rect.x) + Math.abs(p.y - a.rect.y) + Math.abs(p.lw - a.rect.lw)) / a.short;
      });
      err /= group.length;
      if (err < best - 1e-9) { best = err; mode = m; }
    });
    loo = best;
  }
  const p = placeFromList(group, w, h, mode, corner);
  const dist = Math.abs(nearest.lr - lr);
  let level = dist <= 0.12 ? 2 : (dist <= 0.35 ? 1 : 0);
  if (group.length >= 3 && loo > 0.08) level = Math.max(0, level - 1);
  return { ...p, mode, loo, dist, conf: ['low', 'mid', 'high'][level], anchors: feats.length };
}
window.resolveConfig = function (w, h, rules) {
  const short = Math.min(w, h), d = rules.def;
  const base = { textScale: d.textScale, vignette: d.vignette };
  const o = nearestOverride(w / h, rules.overrides);
  if (o) return { ...base, logoX: Math.round(o.xFrac * w), logoY: Math.round(o.yFrac * h),
    logoWidth: Math.max(1, Math.round(short * o.sizePct / 100)),
    textOffsetX: Math.round(short * (o.textOffXPct || 0) / 100), textOffsetY: Math.round(short * (o.textOffYPct || 0) / 100), source: 'override' };
  const sp = smartPredict(w, h, rules.overrides);
  if (sp) return { ...base, logoX: Math.round(sp.x), logoY: Math.round(sp.y), logoWidth: Math.max(1, Math.round(sp.lw)),
    textOffsetX: Math.round(short * sp.tx / 100), textOffsetY: Math.round(short * sp.ty / 100), source: 'smart', conf: sp.conf, anchors: sp.anchors };
  const lw = Math.max(1, Math.round(short * d.sizePct / 100)), lh = Math.round(lw * logoAspect());
  const n = avoid(w - Math.round(short * d.marginXPct / 100) - lw, h - Math.round(short * d.marginYPct / 100) - lh, lw, lh, w, h, short * 0.015);
  return { ...base, logoX: Math.round(n.x), logoY: Math.round(n.y), logoWidth: lw, textOffsetX: 0, textOffsetY: 0, source: 'default' };
};

// ---------- کنترل کیفیت (بیرون‌زدگی جزئی مجاز؛ بریدگی گرید فقط اطلاع) ----------
window.runQC = function (item, cfg) {
  const issues = [], w = item.width, h = item.height, short = Math.min(w, h);
  if (cfg.hideLogo) return { issues: [{ lvl: 'warn', msg: 'برای این عکس لوگو حذف شده است (تنظیم دستی).' }], lvl: 'warn' };
  const lh = cfg.logoWidth * logoAspect();
  const vx = Math.max(0, Math.min(w, cfg.logoX + cfg.logoWidth) - Math.max(0, cfg.logoX));
  const vy = Math.max(0, Math.min(h, cfg.logoY + lh) - Math.max(0, cfg.logoY));
  if ((vx * vy) / (cfg.logoWidth * lh) < 0.5) issues.push({ lvl: 'warn', msg: 'بیش از نیمی از لوگو بیرون از قاب عکس افتاده است.' });
  if (short < 720) issues.push({ lvl: 'warn', msg: 'رزولوشن عکس پایین است (ضلع کوتاه‌تر کمتر از ۷۲۰ پیکسل).' });
  if (cfg.logoWidth < 80) issues.push({ lvl: 'warn', msg: 'لوگو روی این عکس خیلی کوچک می‌شود (کمتر از ۸۰ پیکسل عرض).' });
  if (cfg.source === 'default' && !isCommonRatio(w / h)) issues.push({ lvl: 'warn', msg: 'نسبت غیرمعمول است و ادمین برایش چینشی ثبت نکرده؛ چینش پیش‌فرض اعمال شده است.' });
  if (cfg.source === 'smart' && cfg.conf === 'low') issues.push({ lvl: 'warn', msg: 'چینش از روی ابعاد دورتر پیش‌بینی شده و دقتش کم است؛ اگر اشتباه بود «گزارش چینش اشتباه» را بزنید.' });
  const lr = { x: cfg.logoX / w, y: cfg.logoY / h, w: cfg.logoWidth / w, h: lh / h };
  if (uiZones(w / h).some(z => rectsOverlap(lr, z))) issues.push({ lvl: 'warn', msg: 'لوگو روی ناحیه‌ی دکمه‌ها و نوشته‌های استوری/ریلز می‌افتد (تقریبی).' });
  if (gridZones(w / h).some(z => overlapFrac(lr, z) > 0.15)) issues.push({ lvl: 'info', msg: 'روی گرید پروفایل اینستاگرام (۳:۴) بخشی از لوگو بریده می‌شود؛ در خود پست کامل دیده می‌شود.' });
  if (PROFILES[currentProfile].hasText && (batchText.title || batchText.date)) {
    const cw = Math.min(w, 500), c = document.createElement('canvas');
    c.width = cw; c.height = Math.round(cw * h / w);
    const sf = cw / w, m = drawComposite(c, item.img, cfg, sf, batchText);
    if (m) {
      if (m.shrinkFactor < 0.6) issues.push({ lvl: 'error', msg: 'متن برای جای موجود خیلی طولانی است و به‌شدت کوچک شده؛ متن را کوتاه‌تر کنید یا لوگو را کوچک‌تر بگیرید.' });
      else if (m.shrunk) issues.push({ lvl: 'warn', msg: 'متن برای جا شدن کنار لوگو کمی کوچک‌تر شده است.' });
      if (m.fontPx / sf < short * 0.016) issues.push({ lvl: 'warn', msg: 'اندازه‌ی متن نسبت به عکس ریز است و ممکن است خوانا نباشد.' });
    }
  }
  const lvl = issues.some(i => i.lvl === 'error') ? 'error' : (issues.some(i => i.lvl === 'warn') ? 'warn' : 'ok');
  return { issues, lvl };
};
window.issuesHTML = function (qc) {
  const bad = qc.issues.some(i => i.lvl !== 'info');
  return (bad ? '' : '<div class="issue ok">' + icon('check', 18) + '<span>مشکلی برای این عکس پیدا نشد.</span></div>') +
    qc.issues.map(i => '<div class="issue ' + i.lvl + '">' + icon(i.lvl === 'error' ? 'xcircle' : (i.lvl === 'info' ? 'info' : 'alert'), 18) + '<span>' + esc(i.msg) + '</span></div>').join('');
};
const _rs = window.renderSample;
window.renderSample = function () {
  _rs();
  const it = uploadedFiles[0];
  if (it && it.cfg.source === 'smart') $('sampleInfo').lastElementChild.textContent = 'پیش‌بینی هوشمند (' + CONF_LABEL[it.cfg.conf] + ')';
};
const _rm = window.renderModal;
window.renderModal = function () {
  _rm();
  const it = uploadedFiles[modalIdx];
  if (it && it.cfg.source === 'smart') $('mSub').textContent = $('mSub').textContent.replace('چینش پیش‌فرض', 'پیش‌بینی هوشمند');
};

// ---------- بارگذاری کم‌مصرف: پیش‌نمایش کوچک، عکس اصلی فقط موقع خروجی ----------
window.loadImageFromFile = function (file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img._url = url;
    img.onload = async () => { try { if (img.decode) await img.decode(); } catch (e) {} res(img); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('خواندن فایل تصویر ناموفق بود: ' + file.name)); };
    img.src = url;
  });
};
function makePreview(full) {
  const w = full.naturalWidth, h = full.naturalHeight, s = Math.min(1, 1600 / Math.max(w, h));
  if (s >= 1) return Promise.resolve(full);
  return new Promise(res => {
    const c = document.createElement('canvas');
    c.width = Math.round(w * s); c.height = Math.round(h * s);
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(full, 0, 0, c.width, c.height);
    c.toBlob(b => {
      c.width = c.height = 0;
      if (!b) return res(full);
      const p = new Image(), u = URL.createObjectURL(b);
      p.onload = () => { URL.revokeObjectURL(full._url); res(p); };
      p.onerror = () => res(full);
      p.src = u;
    }, 'image/jpeg', 0.9);
  });
}
let outCache = null, shareIdx = 0, outPromise = null, outGen = 0, outReady = false, progCb = null, sharePlan = null;
window.handleFileList = async function (fileList) {
  const files = Array.from(fileList).filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp)$/i.test(f.name));
  if (!files.length) { toast('فایل تصویری پیدا نشد.'); return; }
  uploadedFiles = []; sampleConfirmed = false; reviewFilter = 'all'; outCache = null; outPromise = null; outGen++; outReady = false;
  const wrap = $('loadWrap'), bar = $('loadBar');
  wrap.style.display = 'block'; bar.style.width = '0%';
  for (let i = 0; i < files.length; i++) {
    try {
      const full = await loadImageFromFile(files[i]);
      const w = full.naturalWidth, h = full.naturalHeight, prev = await makePreview(full);
      uploadedFiles.push({ file: files[i], img: prev, width: w, height: h, tweak: null, ack: false, cfg: null, qc: null });
    } catch (err) { console.error(err); }
    bar.style.width = Math.round((i + 1) / files.length * 100) + '%';
    $('loadLabel').textContent = toFa(i + 1) + ' از ' + toFa(files.length);
    await tick();
  }
  $('fileInput').value = '';
  if (!uploadedFiles.length) { wrap.style.display = 'none'; toast('خواندن عکس‌ها ناموفق بود.'); return; }
  recomputeAll();
  setTimeout(() => { wrap.style.display = 'none'; goStep(2); }, 250);
};

// ---------- خروجی: ZIP / تکی / اشتراک مستقیم ----------
const cancelled = () => Object.assign(new Error('cancelled'), { cancelled: true });
const fail = e => { if (e && e.cancelled) return; if ($('dlMsg')) setStatus('dlMsg', 'err', 'خطا: ' + ((e && e.message) || e)); };
function renderOutputs(prog) {
  if (prog) progCb = prog;
  if (outCache && outCache.length === uploadedFiles.length) return Promise.resolve(outCache);
  if (outPromise) return outPromise;
  const gen = outGen;
  outPromise = (async () => {
    const out = [];
    for (let i = 0; i < uploadedFiles.length; i++) {
      if (gen !== outGen) throw cancelled();
      const it = uploadedFiles[i];
      let full = it.img, own = false;
      try { full = await loadImageFromFile(it.file); own = true; } catch (e) {}
      const s = Math.min(1, Math.sqrt(MAXPX / (it.width * it.height)));
      const c = document.createElement('canvas');
      c.width = Math.round(it.width * s); c.height = Math.round(it.height * s);
      c.getContext('2d').imageSmoothingQuality = 'high';
      drawComposite(c, full, it.cfg, s, batchText);
      const blob = await new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('toBlob')), 'image/jpeg', 0.92));
      c.width = c.height = 0;
      if (own) { URL.revokeObjectURL(full._url); full.src = ''; }
      out.push({ name: 'output_' + (i + 1) + '_' + it.file.name.replace(/\.[^.]+$/, '') + '.jpg', blob });
      if (progCb) progCb((i + 1) / uploadedFiles.length);
      await tick();
    }
    if (gen !== outGen) throw cancelled();
    outCache = out; outReady = true;
    return out;
  })();
  outPromise.catch(() => {}).then(() => { if (gen === outGen && !outCache) outPromise = null; });
  return outPromise;
}
function shareSupported() {
  try { return !!(navigator.share && navigator.canShare && navigator.canShare({ files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] })); }
  catch (e) { return false; }
}
function logOut() {
  const m = {};
  uploadedFiles.forEach(i => { const k = i.width + 'x' + i.height; m[k] = (m[k] || 0) + 1; });
  logDownload(uploadedFiles.length, m);
}
function guard() {
  const n = uploadedFiles.filter(i => i.qc.lvl === 'error' && !i.ack).length;
  return !n || confirm(toFa(n) + ' عکس هشدار قرمز دارد و بررسی نشده است. با همین وضعیت ادامه می‌دهید؟');
}
function busy(on) {
  document.querySelectorAll('#dlPanel .dl-grid button').forEach(b => { b.disabled = on; });
  if (!on) updateShareBtn();
}
function setProg(p, phase) {
  if (!$('dlProg')) return;
  $('dlProg').style.display = 'block';
  $('dlBar').style.width = (p * 100) + '%'; $('dlPct').textContent = toFa(Math.round(p * 100)) + '٪';
  if (phase) $('dlPhase').textContent = phase;
}
function doneMsg(txt) {
  $('dlMsg').innerHTML = '<div class="status ok">' + txt + '</div><div class="btn-row"><button onclick="resetBatch()">شروع دسته‌ی جدید</button></div>';
}
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 8000);
}
async function dlZip() {
  if (!guard()) return;
  busy(true);
  try {
    const out = await renderOutputs(p => setProg(p * 0.8, 'در حال ساخت عکس‌ها...'));
    const zip = new JSZip();
    out.forEach(o => zip.file(o.name, o.blob));
    const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' }, m => setProg(0.8 + m.percent / 500, 'در حال ساخت ZIP...'));
    saveBlob(blob, 'output.zip');
    setProg(1, 'تمام شد');
    doneMsg(toFa(out.length) + ' عکس ساخته شد.'); logOut();
  } catch (err) { fail(err); }
  busy(false);
}
async function dlEach() {
  if (!guard()) return;
  busy(true);
  try {
    const out = await renderOutputs(p => setProg(p * 0.6, 'در حال ساخت عکس‌ها...'));
    for (let i = 0; i < out.length; i++) {
      saveBlob(out[i].blob, out[i].name);
      setProg(0.6 + 0.4 * (i + 1) / out.length, 'در حال دانلود...');
      await new Promise(r => setTimeout(r, 450));
    }
    doneMsg(toFa(out.length) + ' عکس دانلود شد. اگر مرورگر پرسید، دانلود چندفایلی را اجازه بدهید.'); logOut();
  } catch (err) { fail(err); }
  busy(false);
}

// اشتراک مستقیم: هر تعداد عکس. اگر مرورگر همه را یکجا قبول کند یک‌بار، وگرنه خودکار دسته‌بندی می‌شود
function buildSharePlan(files) {
  const okN = n => { try { return navigator.canShare({ files: files.slice(0, n) }); } catch (e) { return false; } };
  const byteCap = IOS ? 90e6 : 250e6;
  let cap = files.length;
  if (!okN(cap)) {
    cap = 1;
    for (const s of [100, 60, 40, 30, 20, 15, 10, 7, 5, 3, 2]) { if (s < files.length && okN(s)) { cap = s; break; } }
  }
  const plan = []; let cur = [], bytes = 0;
  files.forEach(f => {
    if (cur.length && (cur.length >= cap || bytes + f.size > byteCap)) { plan.push(cur); cur = []; bytes = 0; }
    cur.push(f); bytes += f.size;
  });
  if (cur.length) plan.push(cur);
  return plan;
}
function updateShareBtn() {
  const b = $('dlShare'); if (!b) return;
  const parts = sharePlan ? sharePlan.length : 0;
  b.disabled = !outReady;
  b.innerHTML = icon('share', 16) + ' ' + (!outReady ? 'در حال آماده‌سازی...'
    : (sharePlan && shareIdx > 0 ? 'ادامه اشتراک (' + toFa(shareIdx + 1) + '/' + toFa(parts) + ')' : 'اشتراک‌گذاری ' + toFa(uploadedFiles.length) + ' عکس'));
}
async function shareNext() {
  if (!shareSupported()) {
    setStatus('dlMsg', 'warn', 'این مرورگر اشتراک مستقیم فایل را پشتیبانی نمی‌کند (در Chrome و Edge اندروید، Safari آیفون و مک کار می‌کند). از ZIP یا دانلود تکی استفاده کنید.');
    return;
  }
  if (!guard()) return;
  busy(true);
  try {
    const out = await renderOutputs();
    if (!sharePlan) { sharePlan = buildSharePlan(out.map(o => new File([o.blob], o.name, { type: 'image/jpeg' }))); shareIdx = 0; }
    const parts = sharePlan.length;
    while (shareIdx < parts) {
      try {
        await navigator.share({ files: sharePlan[shareIdx] });
        shareIdx++;
      } catch (e) {
        if (e.name === 'AbortError') setStatus('dlMsg', 'info', 'اشتراک لغو شد؛ برای ادامه دوباره دکمه را بزنید.');
        else if (e.name === 'NotAllowedError') setStatus('dlMsg', 'info', shareIdx > 0
          ? 'بخش ' + toFa(shareIdx) + ' از ' + toFa(parts) + ' فرستاده شد؛ برای بخش بعدی دوباره دکمه‌ی اشتراک را بزنید.'
          : 'عکس‌ها آماده است؛ یک بار دیگر دکمه‌ی اشتراک را بزنید.');
        else setStatus('dlMsg', 'err', 'اشتراک‌گذاری ناموفق بود: ' + e.message);
        break;
      }
    }
    if (shareIdx >= parts) { doneMsg('اشتراک‌گذاری ' + toFa(uploadedFiles.length) + ' عکس انجام شد.'); logOut(); shareIdx = 0; sharePlan = null; }
    else if (!$('dlMsg').firstChild) setStatus('dlMsg', 'info', 'بخش ' + toFa(shareIdx) + ' از ' + toFa(parts) + ' فرستاده شد؛ برای ادامه دوباره بزنید.');
  } catch (err) { fail(err); }
  busy(false);
}
window.renderStep3 = function () {
  outGen++; outCache = null; outPromise = null; outReady = false; shareIdx = 0; sharePlan = null; progCb = null;
  const gen = outGen;
  const items = uploadedFiles, c = { ok: 0, warn: 0, error: 0 };
  items.forEach(i => { c[i.qc.lvl]++; });
  const unack = items.filter(i => i.qc.lvl === 'error' && !i.ack).length;
  const colored = items.filter(i => i.adj).length;
  $('dlPanel').innerHTML =
    '<h2 class="ptitle">دانلود و اشتراک</h2><p class="psub">خروجی‌ها JPG هستند. اشتراک‌گذاری هر تعداد عکس را به‌صورت خودکار دسته‌دسته می‌فرستد. روی iOS عکس‌های بسیار بزرگ برای جلوگیری از بسته شدن مرورگر کمی کوچک‌تر می‌شوند.</p>' +
    '<div class="stat-row"><div class="stat">' + statB(items.length) + '<span>تعداد عکس</span></div><div class="stat">' + statB(c.ok) + '<span>بدون مشکل</span></div>' +
    '<div class="stat">' + statB(c.warn) + '<span>هشدار</span></div><div class="stat">' + statB(c.error) + '<span>نیازمند بررسی</span></div>' +
    (colored ? '<div class="stat">' + statB(colored) + '<span>اصلاح نور و رنگ</span></div>' : '') + '</div>' +
    (unack ? '<div class="status err">' + toFa(unack) + ' عکس هشدار قرمز دارد و هنوز تایید نشده است.</div>' : '') +
    '<div id="dlProg" style="display:none;margin-top:14px;"><div class="progress"><i id="dlBar"></i></div><div class="prog-label"><span id="dlPhase"></span><span id="dlPct"></span></div></div>' +
    '<div id="dlMsg"></div>' +
    '<div class="dl-bar btn-row"><div class="dl-grid" style="width:100%;margin:0;">' +
      '<button id="dlZip">' + icon('download', 16) + ' دانلود ZIP</button>' +
      '<button class="secondary" id="dlEach">' + icon('download', 16) + ' دانلود تکی (بدون ZIP)</button>' +
      '<button class="secondary" id="dlShare" disabled></button>' +
    '</div><button class="secondary block" onclick="goStep(2)">بازگشت به بررسی</button></div>';
  $('dlZip').onclick = dlZip; $('dlEach').onclick = dlEach; $('dlShare').onclick = shareNext;
  updateShareBtn();
  animateCounts($('dlPanel'));
  // آماده‌سازی در پس‌زمینه تا اشتراک با یک لمس و بدون انتظار باز شود
  setProg(0, 'در حال آماده‌سازی عکس‌ها...');
  renderOutputs(p => { if (gen === outGen) setProg(p, 'در حال آماده‌سازی عکس‌ها...'); })
    .then(() => {
      if (gen !== outGen || !$('dlPhase')) return;
      $('dlPhase').textContent = 'عکس‌ها آماده است'; updateShareBtn();
      setTimeout(() => { if (gen === outGen && $('dlProg') && !document.querySelector('#dlPanel .dl-grid button:disabled:not(#dlShare)')) $('dlProg').style.display = 'none'; }, 1200);
    }).catch(fail);
};
const _rb = window.resetBatch;
window.resetBatch = function () { outGen++; outCache = null; outPromise = null; outReady = false; _rb(); };


// ---------- ادمین: پنل هوشمند، تایید پیش‌بینی، پیشنهاد اپراتور ----------
function ensureSmartPanel() {
  if ($('smartStep')) return;
  const sec = $('adm-rules'), d = document.createElement('div');
  d.className = 'step'; d.id = 'smartStep';
  d.innerHTML = '<div class="step-head"><span class="step-num">★</span><span class="step-title">چینش هوشمند (یادگیری از ابعاد ثبت‌شده)</span></div>' +
    '<div class="canvas-hint" style="text-align:right;margin:0 0 10px;">دو سه ابعاد اصلی (مثلاً ۱:۱، ۹:۱۶، ۱۶:۹) را ثبت کنید؛ بقیه پیش‌بینی می‌شوند. هر پیش‌بینی را «تایید» کنید تا خودش لنگر شود.</div>' +
    '<div class="chips" id="smartChips"></div><div class="smart-sug" id="smartSuggest"></div>' +
    '<div class="btn-row"><button id="smartConfirmAll">تایید همه‌ی پیش‌بینی‌ها</button></div><div id="smartStatus"></div>';
  sec.insertBefore(d, sec.children[1]);
  $('smartConfirmAll').onclick = confirmAllSmart;
}
function renderSmart() {
  ensureSmartPanel();
  const an = getRules(currentProfile).overrides, rules = adminRules();
  const cov = COMMON_RATIOS.filter(([a, b]) => nearestOverride(a / b, an)).length;
  const sm = adminImages.filter(it => resolveConfig(it.w, it.h, rules).source === 'smart').length;
  $('smartChips').innerHTML = '<span class="chip info">' + toFa(an.length) + ' لنگر</span><span class="chip">پوشش ' + toFa(cov) + ' از ' + toFa(COMMON_RATIOS.length) + '</span><span class="chip warn">' + toFa(sm) + ' پیش‌بینی منتظر تایید</span>';
  let sug = 'ابتدا ۱:۱ و ۹:۱۶ و ۱۶:۹ را ثبت کنید.';
  if (an.length) {
    let best = null, bd = 0.05;
    COMMON_RATIOS.forEach(([a, b]) => {
      if (nearestOverride(a / b, an)) return;
      const d = Math.min(...an.map(o => Math.abs(Math.log(a / b / o.ratio))));
      if (d > bd) { bd = d; best = a / b; }
    });
    sug = best ? 'ثبت بعدیِ مفید: نسبت ' + ratioLabel(best) : 'همه‌ی نسبت‌های رایج پوشش داده شده‌اند.';
  }
  $('smartSuggest').textContent = sug;
  $('smartConfirmAll').disabled = !sm;
}
function anchorOf(it, cfg) {
  const s = Math.min(it.w, it.h);
  return { v: 2, kind: 'ratio', ratio: it.ratio, xFrac: r4(cfg.logoX / it.w), yFrac: r4(cfg.logoY / it.h), sizePct: r4(cfg.logoWidth / s * 100),
    textOffXPct: r4(cfg.textOffsetX / s * 100), textOffYPct: r4(cfg.textOffsetY / s * 100) };
}
const postAnchor = (it, cfg, n) => postToSheet({ action: 'save', id: 'p_' + (Date.now() + n), profile: currentProfile, presetName: it.w + 'x' + it.h, width: it.w, height: it.h, config: anchorOf(it, cfg) });
async function confirmSmart(i) {
  const it = adminImages[i];
  setStatus('smartStatus', 'info', 'در حال ثبت...');
  try {
    const r = await postAnchor(it, resolveConfig(it.w, it.h, adminRules()), 0);
    if (r.success) { await fetchPresets(currentProfile); setStatus('smartStatus', 'ok', 'تایید شد و به لنگرها اضافه شد.'); }
    else setStatus('smartStatus', 'warn', 'خطا: ' + (r.error || ''));
  } catch (e) { setStatus('smartStatus', 'warn', 'خطا: ' + e.message); }
}
async function confirmAllSmart() {
  const rules = adminRules(), seen = {}, jobs = [];
  adminImages.forEach(it => {
    const cfg = resolveConfig(it.w, it.h, rules), k = Math.round(it.ratio * 1000);
    if (cfg.source === 'smart' && !seen[k]) { seen[k] = 1; jobs.push([it, cfg]); }
  });
  if (!jobs.length) return;
  setStatus('smartStatus', 'info', 'در حال ثبت ' + toFa(jobs.length) + ' مورد...');
  try {
    for (let i = 0; i < jobs.length; i++) await postAnchor(jobs[i][0], jobs[i][1], i);
    await fetchPresets(currentProfile);
    setStatus('smartStatus', 'ok', toFa(jobs.length) + ' پیش‌بینی تایید شد.');
  } catch (e) { setStatus('smartStatus', 'warn', 'خطا: ' + e.message); }
}
window.renderAdminGrid = function () {
  const holder = $('adminGrid');
  holder.innerHTML = '';
  if (!adminImages.length) { holder.innerHTML = '<div class="status info">تصویر تستی وجود ندارد.</div>'; return; }
  const rules = adminRules(), safe = $('admSafe').checked, grid = document.createElement('div');
  grid.className = 'tiles';
  adminImages.forEach((it, i) => {
    const cfg = resolveConfig(it.w, it.h, rules), tile = document.createElement('div');
    tile.className = 'tile' + (i === adminSel ? ' sel' : '');
    tile.onclick = () => selectAdmin(i);
    const c = document.createElement('canvas');
    c.width = 220; c.height = Math.round(220 * it.h / it.w);
    drawComposite(c, it.img, cfg, c.width / it.w, DEMO_TEXT);
    if (safe) drawSafeOverlay(c.getContext('2d'), c.width, c.height, it.w / it.h);
    const badge = cfg.source === 'override' ? '<span class="badge ovr">اصلاح‌شده</span>'
      : cfg.source === 'smart' ? '<span class="badge smart ' + (cfg.conf === 'low' ? 'low' : '') + '">هوشمند · ' + CONF_LABEL[cfg.conf] + '</span>' : '<span class="badge">پیش‌فرض</span>';
    const meta = document.createElement('div');
    meta.className = 'tile-meta';
    meta.innerHTML = '<span dir="ltr">' + esc(it.label) + '</span>' + badge;
    tile.appendChild(c); tile.appendChild(meta);
    if (cfg.source === 'smart') {
      const b = document.createElement('button');
      b.className = 'secondary sm'; b.textContent = 'تایید';
      b.onclick = e => { e.stopPropagation(); confirmSmart(i); };
      tile.appendChild(b);
    }
    grid.appendChild(tile);
  });
  holder.appendChild(grid);
};
window.renderAdmin = function () {
  ensureSmartPanel();
  renderAdminGrid();
  if (adminSel >= 0 && ed) redrawEditor();
  renderSmart();
};
window.reportBad = async function (w, h, btn) {
  const it = uploadedFiles[modalIdx], t = it && it.tweak && !it.tweak.noLogo ? it.tweak : null;
  btn.disabled = true; btn.textContent = 'در حال ارسال...';
  const config = { v: 2, kind: 'report', ratio: w / h, w, h };
  if (t) config.proposal = { xFrac: r4(t.xFrac), yFrac: r4(t.yFrac), sizePct: r4(t.sizePct), textOffXPct: r4(t.textOffXPct || 0), textOffYPct: r4(t.textOffYPct || 0) };
  const r = await postQueued({ action: 'save', id: 'p_' + Date.now(), profile: currentProfile, presetName: 'report', width: w, height: h, config });
  if (r === 'ok') btn.innerHTML = icon('check', 16) + (t ? ' گزارش و پیشنهاد ارسال شد' : ' گزارش شد');
  else if (r === 'queued') btn.innerHTML = icon('clock', 16) + ' در صف ارسال';
  else { btn.innerHTML = icon('alert', 16) + ' ارسال نشد'; btn.disabled = false; }
};
window.renderReportsList = function () {
  const holder = $('reportsList'), reports = getRules(currentProfile).reports;
  renderAdminNav();
  if (!reports.length) { holder.innerHTML = '<div class="status ok" style="margin-top:0;">گزارشی برای این پروفایل وجود ندارد.</div>'; return; }
  holder.innerHTML = '';
  const tbl = document.createElement('table'), tb = document.createElement('tbody');
  tbl.className = 'tbl';
  tbl.innerHTML = '<thead><tr><th>ابعاد</th><th>نسبت</th><th>زمان</th><th></th></tr></thead>';
  reports.slice().sort((a, b) => b.ts - a.ts).forEach(r => {
    const tr = document.createElement('tr');
    tr.innerHTML = '<td>' + toFa(r.w) + '×' + toFa(r.h) + (r.proposal ? ' <span class="badge smart">پیشنهاد اپراتور</span>' : '') + '</td><td>' + ratioLabel(r.ratio) + '</td><td>' + (r.ts > 1e12 ? fmtDateTime(r.ts) : '—') + '</td><td></td>';
    const b = document.createElement('button');
    b.className = 'secondary sm'; b.textContent = r.proposal ? 'دیدن پیشنهاد' : 'باز کردن برای اصلاح';
    b.onclick = () => addReportTile(r.w, r.h, r.proposal);
    tr.lastChild.appendChild(b); tb.appendChild(tr);
  });
  tbl.appendChild(tb); holder.appendChild(tbl);
};
window.addReportTile = async function (w, h, p) {
  const it = await makeSyntheticImage(w, h);
  it.label = w + '×' + h; it.synthetic = false;
  adminImages.unshift(it);
  showAdminSection('rules');
  selectAdmin(0);
  if (p && isFinite(p.xFrac) && isFinite(p.yFrac)) {
    ed = { xFrac: p.xFrac, yFrac: p.yFrac, sizePct: p.sizePct, textOffXPct: p.textOffXPct || 0, textOffYPct: p.textOffYPct || 0 };
    $('edSize').value = ed.sizePct; $('edTxtX').value = ed.textOffXPct; $('edTxtY').value = ed.textOffYPct;
    redrawEditor();
    setStatus('edStatus', 'info', 'چینش پیشنهادی اپراتور بارگذاری شد؛ اگر درست است «ثبت» کنید.');
  }
};
window.addEventListener('load', () => { const b = $('mReport'); if (b) b.onclick = () => { const it = uploadedFiles[modalIdx]; if (it) reportBad(it.width, it.height, b); }; });

// =====================================================================
// اصلاح نور و رنگ (روی هر عکس جدا؛ قبل از درج لوگو و متن اعمال می‌شود)
// =====================================================================
const ADJ_KEYS = ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'temperature', 'tint', 'vibrance', 'saturation', 'fade', 'sharpness'];
const ADJ_DEF = {}; ADJ_KEYS.forEach(k => { ADJ_DEF[k] = 0; });
const adjIsId = a => !a || ADJ_KEYS.every(k => !a[k]);
const clampN = (v, a, b) => v < a ? a : (v > b ? b : v);
const s2l = v => v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
const l2s = v => v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;

// جدول تبدیل ۲۵۶تایی: نوردهی (در فضای خطی با شانه‌ی نرم)، نقطه‌ی سیاه/سفید، کنتراست S-منحنی، فید
function buildLUT(a) {
  const gain = Math.pow(2, (a.exposure || 0) / 100 * 1.6);
  const bp = -(a.blacks || 0) / 100 * 0.12, wp = 1 - (a.whites || 0) / 100 * 0.15;
  const c = (a.contrast || 0) / 100, f = (a.fade || 0) / 100 * 0.2;
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) {
    let v = i / 255;
    if (gain !== 1) {
      let x = s2l(v) * gain;
      if (x > 0.8) x = 0.8 + 0.2 * Math.tanh((x - 0.8) / 0.2);   // جلوگیری از سوختن ناگهانی روشن‌ها
      v = l2s(clampN(x, 0, 1));
    }
    v = clampN((v - bp) / (wp - bp), 0, 1);
    if (c > 0) { const s = v * v * (3 - 2 * v); v += (s - v) * c * 0.95; }
    else if (c < 0) v = 0.5 + (v - 0.5) * (1 + c * 0.75);
    if (f) v = f + v * (1 - f);
    lut[i] = Math.round(clampN(v, 0, 1) * 255);
  }
  return lut;
}
function toneBuf(d, n, P) {
  const lut = P.lut, wr = P.wr, wg = P.wg, wb = P.wb, sh = P.sh, hl = P.hl, sat = P.sat, vib = P.vib;
  const doWB = wr !== 1 || wg !== 1 || wb !== 1, doSH = sh !== 0 || hl !== 0, doSat = sat !== 0 || vib !== 0;
  for (let i = 0; i < n; i += 4) {
    let r = d[i], g = d[i + 1], b = d[i + 2];
    if (doWB) {
      r *= wr; g *= wg; b *= wb;
      if (r > 255) r = 255; if (g > 255) g = 255; if (b > 255) b = 255;
    }
    r = lut[r | 0]; g = lut[g | 0]; b = lut[b | 0];
    if (doSH) {
      const L = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255, iv = 1 - L;
      const dl = (sh * iv * iv + hl * L * L) * 255;
      r += dl; g += dl; b += dl;
      if (r < 0) r = 0; if (g < 0) g = 0; if (b < 0) b = 0;
      if (r > 255) r = 255; if (g > 255) g = 255; if (b > 255) b = 255;
    }
    if (doSat) {
      const mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
      const mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
      const sp = mx > 0 ? (mx - mn) / mx : 0;
      const k = (1 + sat) * (1 + vib * (1 - sp));
      const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      r = y + (r - y) * k; g = y + (g - y) * k; b = y + (b - y) * k;
    }
    d[i] = r; d[i + 1] = g; d[i + 2] = b;
  }
}
// پردازش نواری (کم‌مصرف برای عکس‌های بزرگ موبایل)؛ شارپ با همسایه‌ی ۱ پیکسلی بدون درز بین نوارها
window.applyAdjust = function (ctx, W, H, a) {
  if (adjIsId(a) || !W || !H) return;
  const t = (a.temperature || 0) / 100, p = (a.tint || 0) / 100;
  const P = {
    lut: buildLUT(a),
    wr: (1 + 0.30 * t) * (1 + 0.05 * p), wb: (1 - 0.30 * t) * (1 + 0.05 * p), wg: 1 - 0.20 * p,
    sh: (a.shadows || 0) / 100 * 0.22, hl: (a.highlights || 0) / 100 * 0.25,
    sat: (a.saturation || 0) / 100, vib: (a.vibrance || 0) / 100 * 0.9
  };
  const sharp = clampN((a.sharpness || 0) / 100, 0, 1) * 1.4;
  const rowBytes = W * 4, SH = clampN(Math.floor(2e6 / W), 24, 2048);
  let carry = null;
  try {
    for (let y0 = 0; y0 < H; y0 += SH) {
      const y1 = Math.min(H, y0 + SH), inner = y1 - y0, rd1 = sharp ? Math.min(H, y1 + 1) : y1;
      const img = ctx.getImageData(0, y0, W, rd1 - y0), d = img.data;
      const nextCarry = sharp ? d.slice((inner - 1) * rowBytes, inner * rowBytes) : null;
      toneBuf(d, d.length, P);
      if (sharp) {
        const tot = rd1 - y0, S = new Uint8ClampedArray((tot + 2) * rowBytes);
        let top;
        if (carry) { top = carry.slice(); toneBuf(top, top.length, P); } else top = d.slice(0, rowBytes);
        S.set(top, 0); S.set(d, rowBytes);
        if (rd1 === y1) S.set(d.subarray((tot - 1) * rowBytes, tot * rowBytes), (tot + 1) * rowBytes);
        for (let r = 1; r <= inner; r++) {
          const o = r * rowBytes, u = o - rowBytes, dn = o + rowBytes, oo = (r - 1) * rowBytes;
          for (let x = 0; x < W; x++) {
            const xl = (x > 0 ? x - 1 : 0) * 4, xr = (x < W - 1 ? x + 1 : x) * 4, xc = x * 4;
            for (let ch = 0; ch < 3; ch++) {
              const c = S[o + xc + ch];
              const bl = (S[u + xl + ch] + 2 * S[u + xc + ch] + S[u + xr + ch] + 2 * S[o + xl + ch] + 4 * c + 2 * S[o + xr + ch] + S[dn + xl + ch] + 2 * S[dn + xc + ch] + S[dn + xr + ch]) / 16;
              d[oo + xc + ch] = c + (c - bl) * sharp;
            }
          }
        }
      }
      ctx.putImageData(img, 0, y0, 0, 0, W, inner);
      carry = nextCarry;
    }
  } catch (err) { console.warn('اصلاح رنگ اعمال نشد:', err); }
};

// اصلاح خودکار: هیستوگرام (نوردهی، نقطه‌ی سیاه/سفید، سایه/هایلایت) + تعادل سفیدی ملایم
function autoAdjust(img) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, s = Math.min(1, 200 / Math.max(iw, ih));
  const c = document.createElement('canvas');
  c.width = Math.max(8, Math.round(iw * s)); c.height = Math.max(8, Math.round(ih * s));
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  const hist = new Float64Array(256);
  let n = 0, sr = 0, sg = 0, sb = 0, m = 0, dark = 0, bright = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], gg = d[i + 1], b = d[i + 2], L = (0.2126 * r + 0.7152 * gg + 0.0722 * b) | 0;
    hist[L]++; n++;
    if (L > 40 && L < 215) { sr += r; sg += gg; sb += b; m++; }
    if (L < 60) dark++; if (L > 225) bright++;
  }
  c.width = c.height = 0;
  const pct = q => { let acc = 0; for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= q * n) return i / 255; } return 1; };
  const p1 = pct(0.005), p99 = pct(0.995), med = pct(0.5);
  const ev = clampN(Math.log2(s2l(0.46) / s2l(Math.max(0.03, med))) * 0.55, -1, 1);
  const shift = v => l2s(clampN(s2l(v) * Math.pow(2, ev), 0, 1));
  const lo = shift(p1), hi = shift(p99);
  const a = { ...ADJ_DEF };
  a.exposure = Math.round(ev / 1.6 * 100);
  a.blacks = -Math.round(clampN(lo * 0.7 / 0.12 * 100, 0, 70));
  a.whites = Math.round(clampN((1 - hi) * 0.7 / 0.15 * 100, 0, 70));
  const df = dark / n, bf = bright / n;
  a.shadows = Math.round(clampN((df - 0.15) * 90, 0, 40));
  a.highlights = -Math.round(clampN((bf - 0.04) * 200, 0, 40));
  a.contrast = 8; a.vibrance = 18; a.saturation = 3; a.sharpness = 25;
  if (m > n * 0.2) {
    const ar = sr / m, ag = sg / m, ab = sb / m, gray = (ar + ag + ab) / 3 || 1;
    a.temperature = Math.round(clampN(-(ar - ab) / gray * 45, -15, 15));
    a.tint = Math.round(clampN((ag - (ar + ab) / 2) / gray * 60, -10, 10));
  }
  return a;
}
const ADJ_PRESETS = [
  ['natural', 'طبیعی', { contrast: 6, vibrance: 14, shadows: 10, highlights: -10, sharpness: 15 }],
  ['bright', 'روشن و شفاف', { exposure: 14, shadows: 25, whites: 12, contrast: 8, vibrance: 18, sharpness: 20 }],
  ['warm', 'گرم', { temperature: 22, tint: 4, vibrance: 10, contrast: 5, exposure: 4 }],
  ['cool', 'سرد', { temperature: -20, tint: -3, contrast: 6, vibrance: 8 }],
  ['punch', 'پرکنتراست', { contrast: 28, saturation: 14, vibrance: 10, highlights: -12, shadows: 8, blacks: -10, sharpness: 25 }],
  ['soft', 'ملایم', { contrast: -14, fade: 14, saturation: -8, shadows: 12, highlights: -8 }],
  ['bw', 'سیاه‌وسفید', { saturation: -100, contrast: 18, sharpness: 15 }]
];
const ADJ_GROUPS = [
  { id: 'light', title: 'نور', items: [['exposure', 'نوردهی'], ['contrast', 'کنتراست'], ['highlights', 'هایلایت‌ها'], ['shadows', 'سایه‌ها'], ['whites', 'سفیدی‌ها'], ['blacks', 'سیاهی‌ها']] },
  { id: 'color', title: 'رنگ', items: [['temperature', 'دما', ['سرد', 'گرم']], ['tint', 'تینت', ['سبز', 'سرخابی']], ['vibrance', 'ویبرنس'], ['saturation', 'اشباع'], ['fade', 'مات‌کردن (فید)']] },
  { id: 'detail', title: 'جزئیات', items: [['sharpness', 'وضوح و شارپ']] }
];
const ONE_WAY = { sharpness: 1, fade: 1 };
ICON_PATHS.sparkle = '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>';
ICON_PATHS.share = '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>';
ICON_PATHS.eye = '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>';

let adjMode = 'logo', adjGroup = 'light', adjRaf = 0, adjFull = 0;
const curItem = () => uploadedFiles[modalIdx];
function setAdj(it, a) {
  it.adj = adjIsId(a) ? null : a;
  if (it.cfg) it.cfg.adj = it.adj;
  outCache = null; outPromise = null; outReady = false;
}
function buildAdjUI() {
  const root = $('mAdj'); if (!root || root._built) return; root._built = true;
  const tabs = ADJ_GROUPS.map(g => '<button type="button" data-g="' + g.id + '"' + (g.id === adjGroup ? ' class="on"' : '') + '>' + g.title + '</button>').join('');
  const groups = ADJ_GROUPS.map(g => '<div class="adj-grp' + (g.id === adjGroup ? ' on' : '') + '" data-g="' + g.id + '">' + g.items.map(([k, lab, ends]) =>
    '<div class="slider-row adj-row" data-k="' + k + '"><div class="slider-label"><span>' + lab + '</span><span class="adj-val">۰</span></div>' +
    '<input type="range" data-k="' + k + '" min="' + (ONE_WAY[k] ? 0 : -100) + '" max="100" step="1" value="0" aria-label="' + lab + '">' +
    (ends ? '<div class="adj-ends"><span>' + ends[0] + '</span><span>' + ends[1] + '</span></div>' : '') + '</div>').join('') + '</div>').join('');
  root.innerHTML =
    '<div class="adj-top"><button type="button" id="adjAuto">' + icon('sparkle', 16) + ' خودکار</button>' +
    '<button type="button" class="secondary" id="adjCmp" title="نگه دارید تا عکس اصلی را ببینید">' + icon('eye', 16) + ' عکس اصلی</button>' +
    '<button type="button" class="secondary" id="adjReset">' + icon('refresh', 16) + ' بازنشانی</button></div>' +
    '<div class="adj-presets" id="adjPresets">' + ADJ_PRESETS.map(p => '<button type="button" data-p="' + p[0] + '">' + p[1] + '</button>').join('') + '</div>' +
    '<div class="seg adj-tabs" id="adjTabs">' + tabs + '</div>' + groups +
    '<div class="adj-bulk"><button type="button" class="secondary sm" id="adjAll">' + icon('check', 14) + ' اعمال روی همه‌ی عکس‌ها</button></div>' +
    '<div class="canvas-hint" style="text-align:right;margin-top:10px;">برای صفر کردن هر اسلایدر، روی نام آن دوبار بزنید. نوار «قبل/بعد» زیر عکس هم کار می‌کند.</div>';
}
function paintRow(inp) {
  const row = inp.closest('.adj-row'), v = Number(inp.value), mn = Number(inp.min), mx = Number(inp.max);
  const pos = (v - mn) / (mx - mn) * 100, k = inp.dataset.k;
  let trk;
  if (k === 'temperature') trk = 'linear-gradient(90deg,#4F8EDB,#CBD5D1 50%,#F2A33A)';
  else if (k === 'tint') trk = 'linear-gradient(90deg,#3FB27F,#CBD5D1 50%,#D5539B)';
  else {
    const a = mn < 0 ? Math.min(50, pos) : 0, b = mn < 0 ? Math.max(50, pos) : pos;
    trk = 'linear-gradient(90deg,var(--surface-3) ' + a + '%,var(--primary) ' + a + '%,var(--primary) ' + b + '%,var(--surface-3) ' + b + '%)';
  }
  inp.style.setProperty('--trk', trk);
  row.classList.toggle('chg', v !== 0);
  row.querySelector('.adj-val').textContent = (v > 0 && mn < 0 ? '+' : '') + toFa(v);
}
function syncAdj() {
  const it = curItem(); if (!it) return;
  buildAdjUI();
  const a = it.adj || ADJ_DEF;
  $('mAdj').querySelectorAll('input[data-k]').forEach(inp => { inp.value = a[inp.dataset.k] || 0; paintRow(inp); });
  const hit = ADJ_PRESETS.find(p => ADJ_ZERO_EQ(it.adj, p[2]));
  $('mAdj').querySelectorAll('#adjPresets button').forEach(b => b.classList.toggle('on', !!hit && b.dataset.p === hit[0]));
}
function ADJ_ZERO_EQ(a, p) { if (!a) return false; return ADJ_KEYS.every(k => (a[k] || 0) === (p[k] || 0)); }
function applyModeVisibility() {
  const color = adjMode === 'color', guest = role === 'guest';
  buildAdjUI();
  $('mAdj').style.display = color ? 'block' : 'none';
  $('mTweak').style.display = (!color && !guest) ? 'block' : 'none';
  $('mBA').classList.toggle('drag-on', !color && !guest);
  $('mSafeRow').style.display = color ? 'none' : '';
  $('mIssues').style.display = color ? 'none' : '';
  $('mModes').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.mode === adjMode));
}
function adjRedraw() {
  if (!adjRaf) adjRaf = requestAnimationFrame(() => {
    adjRaf = 0;
    const it = curItem(); if (!it) return;
    const a = $('mBA').querySelector('.ba-a'), cw = Math.min(it.width, MOBILE ? 480 : 680);
    a.width = cw; a.height = Math.round(cw * it.height / it.width);
    drawComposite(a, it.img, it.cfg, cw / it.width, batchText);
  });
  clearTimeout(adjFull);
  adjFull = setTimeout(() => { if (modalIdx >= 0) modalDraw(); }, 170);
}
function setupAdjEvents() {
  const modal = $('modal'), root = $('mAdj');
  buildAdjUI();
  $('mModes').addEventListener('click', e => {
    const b = e.target.closest('button[data-mode]'); if (!b) return;
    adjMode = b.dataset.mode; applyModeVisibility();
  });
  // در تب رنگ، کشیدن روی عکس لوگو را جابه‌جا نکند (اسکرول راحت‌تر شود)
  modal.addEventListener('pointerdown', e => { if (adjMode === 'color' && e.target.closest && e.target.closest('#mBA')) e.stopPropagation(); }, true);
  root.addEventListener('input', e => {
    const inp = e.target; if (!inp.dataset || !inp.dataset.k) return;
    const it = curItem(); if (!it) return;
    const a = { ...ADJ_DEF, ...(it.adj || {}) }; a[inp.dataset.k] = Number(inp.value);
    setAdj(it, a); paintRow(inp);
    root.querySelectorAll('#adjPresets button').forEach(b => b.classList.remove('on'));
    adjRedraw();
  });
  root.addEventListener('dblclick', e => {
    const lab = e.target.closest('.slider-label'); if (!lab) return;
    const inp = lab.parentElement.querySelector('input'), it = curItem(); if (!inp || !it) return;
    inp.value = 0; inp.dispatchEvent(new Event('input', { bubbles: true }));
  });
  root.addEventListener('click', e => {
    const it = curItem(); if (!it) return;
    const g = e.target.closest('#adjTabs button');
    if (g) { adjGroup = g.dataset.g; root.querySelectorAll('#adjTabs button').forEach(b => b.classList.toggle('on', b === g)); root.querySelectorAll('.adj-grp').forEach(x => x.classList.toggle('on', x.dataset.g === adjGroup)); return; }
    const pb = e.target.closest('#adjPresets button');
    if (pb) { const p = ADJ_PRESETS.find(x => x[0] === pb.dataset.p); setAdj(it, { ...ADJ_DEF, ...p[2] }); syncAdj(); modalDraw(); return; }
    if (e.target.closest('#adjAuto')) { setAdj(it, autoAdjust(it.img)); syncAdj(); modalDraw(); toast('اصلاح خودکار اعمال شد؛ با اسلایدرها دقیق‌ترش کنید.'); return; }
    if (e.target.closest('#adjReset')) { setAdj(it, null); syncAdj(); modalDraw(); return; }
    if (e.target.closest('#adjAll')) {
      uploadedFiles.forEach(x => setAdj(x, it.adj ? { ...it.adj } : null));
      toast(it.adj ? 'همین تنظیمات روی همه‌ی ' + toFa(uploadedFiles.length) + ' عکس اعمال شد.' : 'اصلاح رنگ همه‌ی عکس‌ها برداشته شد.');
    }
  });
  const cmp = $('adjCmp'); let keep = 100;
  const hold = on => { const r = $('mRange'); if (on) { keep = Number(r.value); baSet($('mBA'), 0); } else baSet($('mBA'), keep); };
  cmp.addEventListener('pointerdown', e => { e.preventDefault(); hold(true); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => cmp.addEventListener(ev, () => { if (cmp._on) { cmp._on = false; hold(false); } }));
  cmp.addEventListener('pointerdown', () => { cmp._on = true; });
}
const _rm2 = window.renderModal;
window.renderModal = function () {
  _rm2(); syncAdj(); applyModeVisibility();
  const h = document.querySelector('#modal .modal-head'); if (h) $('modal').style.setProperty('--mh', h.offsetHeight + 'px');
};
window.addEventListener('resize', () => { const h = document.querySelector('#modal .modal-head'); if (h && modalIdx >= 0) $('modal').style.setProperty('--mh', h.offsetHeight + 'px'); });

// ---------- ابزار دسته‌ای در صفحه‌ی بررسی ----------
function renderRevTools() {
  const box = $('revTools'); if (!box) return;
  const n = uploadedFiles.filter(i => i.adj).length;
  box.innerHTML = '<button type="button" class="secondary sm" id="autoAll">' + icon('sparkle', 14) + ' اصلاح خودکار نور و رنگ همه</button>' +
    (n ? '<button type="button" class="secondary sm" id="resetAll">' + icon('refresh', 14) + ' حذف اصلاح رنگ (' + toFa(n) + ')</button>' : '');
  $('autoAll').onclick = async () => {
    const btn = $('autoAll'); btn.disabled = true;
    for (let i = 0; i < uploadedFiles.length; i++) {
      setAdj(uploadedFiles[i], autoAdjust(uploadedFiles[i].img));
      btn.textContent = 'در حال اصلاح ' + toFa(i + 1) + ' از ' + toFa(uploadedFiles.length);
      await tick();
    }
    renderReview(); toast('اصلاح خودکار روی همه اعمال شد؛ هر عکس را می‌توانید جدا دقیق‌تر کنید.');
  };
  if ($('resetAll')) $('resetAll').onclick = () => { uploadedFiles.forEach(x => setAdj(x, null)); renderReview(); };
}
const _rr = window.renderReview;
window.renderReview = function () { _rr(); renderRevTools(); };
setupAdjEvents();

// ---------- UI: نرم‌تر و مدرن‌تر + پنل نور و رنگ ----------
const css2 = document.createElement('style');
css2.textContent = `
html{scroll-behavior:smooth}
:root{--ease:cubic-bezier(.2,.8,.2,1)}
.panel,.tile,.stat,.pcard,.chip,.modal-card{transition:transform .25s var(--ease),box-shadow .25s var(--ease),border-color .2s,background .2s}
.panel{border-radius:16px}
.tile{border-radius:14px;content-visibility:auto;contain-intrinsic-size:150px 200px}
.tile:hover{box-shadow:0 8px 22px rgba(15,31,26,.10);transform:translateY(-2px)}
.tile canvas{transition:transform .35s var(--ease)}
.tile:hover canvas{transform:scale(1.015)}
button{transition:background .18s,transform .12s var(--ease),box-shadow .2s,opacity .2s}
button:active:not(:disabled){transform:scale(.97)}
.modal{backdrop-filter:blur(7px);-webkit-backdrop-filter:blur(7px);background:rgba(8,18,14,.55)}
.modal-card{border-radius:22px;box-shadow:0 24px 60px rgba(0,0,0,.28)}
.modal-head{position:sticky;top:-18px;z-index:6;background:var(--surface);margin:-18px -18px 12px;padding:16px 18px 10px;border-bottom:1px solid var(--border-soft)}
.badge.adjb{background:linear-gradient(135deg,#F2A33A,#D5539B);color:#fff}
.rev-tools{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px}
.rev-tools:empty{display:none}
.m-modes{display:flex;width:100%;margin:8px 0 4px}
.m-modes button{flex:1}
.seg button{transition:background .2s,color .2s}
/* پیش‌نمایش مودال: متناسب با صفحه و چسبیده هنگام تنظیم */
#mBA{width:fit-content;max-width:100%;margin:0 auto}
#mBA canvas.ba-b{width:auto;max-width:100%;max-height:72vh;max-height:72dvh}
.modal-body>div:first-child{position:sticky;top:calc(var(--mh,64px) - 18px);align-self:start;z-index:4}
.modal-body>div:first-child .ba-ctl{max-width:560px;margin-inline:auto}
.adj{margin-top:10px;padding:14px;border:1px solid var(--border-soft);border-radius:16px;background:var(--surface-2);animation:fadeInUp .25s var(--ease) both}
.adj-top{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.adj-top button{padding:9px 4px;font-size:12.5px;gap:5px;white-space:nowrap;border-radius:11px;user-select:none;-webkit-user-select:none;touch-action:manipulation}
#adjAuto{background:linear-gradient(135deg,var(--primary),var(--mint));color:#fff}
.adj-presets{display:flex;gap:6px;overflow-x:auto;padding:12px 0 4px;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.adj-presets::-webkit-scrollbar{display:none}
.adj-presets button{flex:none;background:var(--surface);color:var(--ink);border:1px solid var(--border);padding:6px 14px;border-radius:999px;font-size:12.5px;font-weight:600;min-height:34px}
.adj-presets button:hover{background:var(--surface-3)}
.adj-presets button.on{background:var(--primary-soft);border-color:var(--primary);color:var(--primary)}
.adj-tabs{display:flex;width:100%;margin:10px 0 14px}
.adj-tabs button{flex:1}
.adj-grp{display:none}
.adj-grp.on{display:block;animation:fadeInUp .25s var(--ease) both}
.adj-row{margin-bottom:15px}
.adj-row .slider-label{cursor:pointer;user-select:none;-webkit-user-select:none}
.adj-row.chg .slider-label span:first-child{color:var(--primary)}
.adj-val{min-width:38px;text-align:left;direction:ltr}
.adj-ends{display:flex;justify-content:space-between;direction:ltr;font-size:11px;color:var(--muted-2);margin-top:4px}
.adj input[type=range]{direction:ltr;height:26px;background:transparent;touch-action:pan-y}
.adj input[type=range]::-webkit-slider-runnable-track{height:5px;background:var(--trk,var(--surface-3));border-radius:999px}
.adj input[type=range]::-moz-range-track{height:5px;background:var(--trk,var(--surface-3));border-radius:999px}
.adj input[type=range]::-webkit-slider-thumb{width:22px;height:22px;margin-top:-8.5px;box-shadow:0 1px 4px rgba(0,0,0,.3);transition:transform .15s}
.adj input[type=range]:active::-webkit-slider-thumb{transform:scale(1.18)}
.adj input[type=range]::-moz-range-thumb{width:18px;height:18px}
.adj-bulk{margin-top:6px}
.dl-grid{grid-template-columns:repeat(auto-fit,minmax(170px,1fr))}
@media(max-width:759px){
 .modal-head{top:-14px;margin:-14px -14px 10px;padding:12px 14px 10px}
 .modal-body{display:block}
 .modal-body>div:first-child{top:calc(var(--mh,64px) - 14px);background:var(--surface);padding-bottom:8px;border-bottom:1px solid var(--border-soft);margin-bottom:10px}
 #mBA canvas.ba-b{max-height:34vh;max-height:34dvh}
}
`;
document.head.appendChild(css2);

})();
