// 人物传记、战役详解页面（地图 / 战役 / 人物 三个视图，用网址 # 切换）
(() => {
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let sb = null, battleTimer = null, cur3d = null;
let b3dLoad = null;
const load3d = () => b3dLoad ||= new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = 'battle3d.js' + (window.SB_VER ? '?v=' + window.SB_VER : ''); sc.onload = ok; sc.onerror = () => { b3dLoad = null; no(); }; document.head.append(sc); });
const SVGNS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };

function progressBar() {
  const box = document.createElement('div'); box.className = 'vprogress';
  box.innerHTML = '<span>阅读进度：第 </span><input type="number" min="1" aria-label="阅读进度" style="width:6rem"><span> 章</span>' +
    '<small>小说里的内容只显示到这一章，避免剧透；正史部分始终显示。</small>';
  const inp = box.querySelector('input'); inp.value = sb.chapter;
  inp.onchange = () => sb.setChapter(inp.value);
  return box;
}
function chapterLink(ch) {
  const a = document.createElement('a'); a.href = '#/map'; a.className = 'chlink'; a.textContent = '第 ' + ch + ' 章';
  a.title = '回到地图并跳到这一章';
  a.onclick = ev => { ev.preventDefault(); location.hash = '#/map'; setTimeout(() => sb.setChapter(ch), 30); };
  return a;
}
const isMingFac = f => f === 'ming' || String(f).startsWith('ming_');

// ───────── 战术控制区：按各部位置算双方影响范围，交界处画战线 ─────────
const GX = 100, GY = 56, SIG = 62;
function influence(b, ph) {
  const R = new Float32Array(GX * GY), M = new Float32Array(GX * GY);
  for (const [k, p] of Object.entries(ph.pos)) {
    if (!p) continue; const u = b.units[k]; if (!u) continue;
    const A = u.s === 'r' ? R : M;
    for (let j = 0; j < GY; j++) for (let i = 0; i < GX; i++) {
      const dx = (i + 0.5) * 10 - p[0], dy = (j + 0.5) * 10 - p[1];
      A[j * GX + i] += Math.exp(-(dx * dx + dy * dy) / (2 * SIG * SIG));
    }
  }
  return {R, M};
}
const hexRGB = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
function controlCanvas(b, ph, scale = 1) {
  const {R, M} = influence(b, ph), cr = hexRGB(b.sides.r.color), cm = hexRGB(b.sides.m.color);
  const small = document.createElement('canvas'); small.width = GX; small.height = GY;
  const sc = small.getContext('2d'), img = sc.createImageData(GX, GY);
  for (let k = 0; k < GX * GY; k++) {
    const r = R[k], m = M[k], tot = r + m;
    if (tot < 0.2) continue;
    const c = r > m ? cr : cm, dom = Math.abs(r - m) / tot;
    const a = Math.min(1, (tot - 0.2) / 0.3) * (0.3 + 0.12 * dom);
    img.data.set([c[0], c[1], c[2], Math.round(a * 255)], k * 4);
  }
  sc.putImageData(img, 0, 0);
  const cv = document.createElement('canvas'); cv.width = 1000 * scale; cv.height = 560 * scale;
  const ctx = cv.getContext('2d'); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, 0, 0, cv.width, cv.height);
  // 战线：R−M 的零等值线（只画双方都在场的地方）
  ctx.strokeStyle = 'rgba(150,30,25,.9)'; ctx.lineWidth = 3.5 * scale; ctx.lineCap = 'round';
  ctx.beginPath();
  const f = (i, j) => R[j * GX + i] - M[j * GX + i], both = (i, j) => Math.min(R[j * GX + i], M[j * GX + i]) > 0.12;
  const P = (x, y) => [(x + 0.5) * 10 * scale, (y + 0.5) * 10 * scale];
  for (let j = 0; j < GY - 1; j++) for (let i = 0; i < GX - 1; i++) {
    if (!(both(i, j) || both(i + 1, j + 1))) continue;
    const v = [f(i, j), f(i + 1, j), f(i + 1, j + 1), f(i, j + 1)], pts = [];
    const E = [[0, 1, i, j, i + 1, j], [1, 2, i + 1, j, i + 1, j + 1], [2, 3, i + 1, j + 1, i, j + 1], [3, 0, i, j + 1, i, j]];
    for (const [a, c, x1, y1, x2, y2] of E) if ((v[a] > 0) !== (v[c] > 0)) { const t = v[a] / (v[a] - v[c]); pts.push(P(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)); }
    if (pts.length >= 2) { ctx.moveTo(...pts[0]); ctx.lineTo(...pts[1]); if (pts.length === 4) { ctx.moveTo(...pts[2]); ctx.lineTo(...pts[3]); } }
  }
  ctx.stroke();
  return cv;
}
let showControl = true, govMode = 'tree';

// ───────── 人物 ─────────
function peopleList(root) {
  const cur = sb.chapter;
  root.innerHTML = '<h2>人物传记</h2><p>每位人物分“正史”和“小说”两部分对照。正史为本站根据通行史料自行概括；小说部分随阅读进度解锁。</p>';
  root.append(progressBar());
  const groups = [['义军', p => !isMingFac(p.fac) && p.tag !== '传说人物'], ['明军', p => isMingFac(p.fac)], ['传说人物', p => p.tag === '传说人物']];
  for (const [title, test] of groups) {
    const list = sb.people.filter(test).sort((a, b) => (a.novel[0]?.[0] ?? 1e9) - (b.novel[0]?.[0] ?? 1e9));
    if (!list.length) continue;
    const h = document.createElement('h3'); h.textContent = title; root.append(h);
    const grid = document.createElement('div'); grid.className = 'cards';
    for (const p of list) {
      const first = p.novel[0]?.[0], seen = first && first <= cur;
      const a = document.createElement('a'); a.className = 'card'; a.href = '#/people/' + p.id;
      const col = sb.factions[p.fac]?.color || '#888';
      a.style.setProperty('--faction', col);
      a.innerHTML = '<b>' + esc(p.name) + '</b>' + (p.alias ? '<span>' + esc(p.alias) + '</span>' : '') +
        '<small>' + esc(p.years) + ' · ' + (seen ? '第 ' + first + ' 章登场' : '小说中尚未登场') + '</small>';
      grid.append(a);
    }
    root.append(grid);
  }
}
function personPage(root, id) {
  const p = sb.people.find(x => x.id === id);
  if (!p) { root.innerHTML = '<p>没有找到这个人物。</p><p><a href="#/people">返回人物列表</a></p>'; return; }
  const cur = sb.chapter;
  root.innerHTML = '';
  const back = document.createElement('p'); back.innerHTML = '<a href="#/people">← 人物列表</a>'; root.append(back);
  const h = document.createElement('h2'); h.innerHTML = esc(p.name) + ' <small>' + [p.alias, p.years, p.tag].filter(Boolean).map(esc).join(' · ') + '</small>';
  root.append(h, progressBar());
  const facKey = sb.factions['ming_' + p.name] ? 'ming_' + p.name : p.fac;
  if (sb.factions[facKey]) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = '在地图上看：' + sb.fname(facKey, cur);
    b.onclick = () => { location.hash = '#/map'; setTimeout(() => sb.showFaction(facKey), 60); };
    root.append(b);
  }
  const cols = document.createElement('div'); cols.className = 'bio-cols';
  const real = document.createElement('section'); real.className = 'bio real';
  real.innerHTML = '<h3>正史上的' + esc(p.name) + '</h3>' + p.real.map(t => '<p>' + esc(t) + '</p>').join('') +
    (p.tag === '传说人物' ? '<p><small>此人真实性存疑，以上为传说中的说法及学界意见。</small></p>' : '');
  const novel = document.createElement('section'); novel.className = 'bio novel';
  const nh = document.createElement('h3'); nh.textContent = '小说里的' + p.name; novel.append(nh);
  const shown = p.novel.filter(([c]) => c <= cur), hidden = p.novel.length - shown.length;
  if (!shown.length) { const t = document.createElement('p'); t.textContent = '截至第 ' + cur + ' 章，此人在小说中尚未登场。'; novel.append(t); }
  const ol = document.createElement('ol'); ol.className = 'bio-tl';
  for (const [c, t] of shown) { const li = document.createElement('li'); li.append(chapterLink(c), ' ', sb.linkNames(t)); ol.append(li); }
  novel.append(ol);
  if (hidden) { const t = document.createElement('p'); t.className = 'locked'; t.textContent = '后面还有 ' + hidden + ' 条，读到第 ' + p.novel.find(([c]) => c > cur)[0] + ' 章后解锁。'; novel.append(t); }
  cols.append(real, novel); root.append(cols);

  const cmp = document.createElement('section'); cmp.className = 'bio compare';
  cmp.innerHTML = '<h3>正史与小说对照</h3>';
  const cs = p.diff.filter(([c]) => c <= cur);
  if (!cs.length) cmp.insertAdjacentHTML('beforeend', '<p class="locked">对照内容涉及剧情，读到第 ' + Math.min(...p.diff.map(d => d[0])) + ' 章后解锁。</p>');
  const ul = document.createElement('ul');
  for (const [c, t] of cs) { const li = document.createElement('li'); li.append(chapterLink(c), ' ', sb.linkNames(t)); ul.append(li); }
  cmp.append(ul);
  const more = p.diff.length - cs.length;
  if (cs.length && more) cmp.insertAdjacentHTML('beforeend', '<p class="locked">还有 ' + more + ' 条对照，继续阅读后解锁。</p>');
  root.append(cmp);

  // 地图记录里提到此人的事件
  const evs = sb.events.filter(e => e.chapter <= cur && ((e.title || '') + (e.note || '')).includes(p.name));
  if (evs.length) {
    const sec = document.createElement('section'); sec.className = 'bio';
    sec.innerHTML = '<h3>地图记录中的' + esc(p.name) + '（共 ' + evs.length + ' 条，显示最近 12 条）</h3>';
    const ul2 = document.createElement('ul');
    for (const e of evs.slice(-12).reverse()) {
      const li = document.createElement('li'); li.append(chapterLink(e.chapter), ' ' + (e.place ? e.place + '：' : ''), sb.linkNames(e.title));
      ul2.append(li);
    }
    sec.append(ul2); root.append(sec);
  }
}

// ───────── 战役 ─────────
function battleList(root) {
  const cur = sb.chapter;
  root.innerHTML = '<h2>战役详解</h2><p>按章节顺序排列。战场图为示意图，依据原文中的方位和距离绘制，不按比例。尚未读到的战役只显示章节。</p>';
  root.append(progressBar());
  const grid = document.createElement('div'); grid.className = 'cards';
  for (const b of sb.battles) {
    const open = b.chapters[0] <= cur;
    const el = document.createElement(open && b.id ? 'a' : 'div'); el.className = 'card' + (b.id ? '' : ' planned') + (open ? '' : ' locked');
    if (open && b.id) el.href = '#/battles/' + b.id;
    el.innerHTML = open
      ? '<b>' + esc(b.name) + '</b><small>第 ' + b.chapters[0] + '–' + b.chapters[1] + ' 章 · ' + (b.id ? '有战场推演' : '详解整理中') + '</small>'
      : '<b>第 ' + b.chapters[0] + ' 章起的战役</b><small>读到后解锁</small>';
    grid.append(el);
  }
  root.append(grid);
}
function battlePage(root, id) {
  const b = sb.battles.find(x => x.id === id), cur = sb.chapter;
  root.innerHTML = '<p><a href="#/battles">← 战役列表</a></p>';
  if (!b) { root.insertAdjacentHTML('beforeend', '<p>没有找到这场战役。</p>'); return; }
  if (b.chapters[0] > cur) { root.insertAdjacentHTML('beforeend', '<p class="locked">这场战役从第 ' + b.chapters[0] + ' 章开始，读到后解锁。</p>'); root.append(progressBar()); return; }
  const h = document.createElement('h2'); h.innerHTML = esc(b.name) + ' <small>第 ' + b.chapters[0] + '–' + b.chapters[1] + ' 章 · ' + esc(b.date) + ' · ' + esc(b.place) + '</small>';
  const brief = document.createElement('p'); brief.append(sb.linkNames(b.brief));
  root.append(h, progressBar(), brief);
  const loc = document.createElement('button'); loc.type = 'button'; loc.textContent = '在地图上看战场位置';
  loc.onclick = () => { location.hash = '#/map'; setTimeout(() => { sb.map.invalidateSize(); sb.map.flyTo(b.ll, 9); }, 60); };
  root.append(loc);

  const legend = document.createElement('div'); legend.className = 'legend';
  for (const s of Object.values(b.sides)) legend.insertAdjacentHTML('beforeend', '<span class="faction-key" style="--faction:' + s.color + '"><span class="swatch"></span>' + esc(s.name) + '</span>');
  root.append(legend);

  const wrap = document.createElement('div'); wrap.className = 'bwrap';
  const svg = svgEl('svg', {viewBox: '0 0 1000 560', class: 'bfield', role: 'img', 'aria-label': b.name + '战场示意图'});
  const defs = svgEl('defs');
  for (const [k, s] of Object.entries(b.sides)) {
    const m = svgEl('marker', {id: 'arr-' + k, viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse'});
    m.append(svgEl('path', {d: 'M0,0 L10,5 L0,10 z', fill: s.color})); defs.append(m);
  }
  svg.append(defs, svgEl('rect', {x: 0, y: 0, width: 1000, height: 560, class: 't-bg'}));
  const pts = a => a.map(p => p.join(',')).join(' ');
  for (const t of b.terrain) {
    svg.append(t.k === 'area' ? svgEl('polygon', {points: pts(t.pts), class: 't-' + t.cls}) : svgEl('polyline', {points: pts(t.pts), class: 't-' + t.cls}));
    if (t.label) { const tx = svgEl('text', {x: t.at[0], y: t.at[1], class: 'tl tl-' + t.cls}); tx.textContent = t.label; svg.append(tx); }
  }
  for (const [n, x, y] of b.marks) {
    if (!/^[←↑→↓↖↗↘↙]/.test(n)) svg.append(svgEl('circle', {cx: x, cy: y, r: 4, class: 'mk'}));
    const tx = svgEl('text', {x: x + 7, y: y - 6, class: 'ml'}); tx.textContent = n; svg.append(tx);
  }
  const ctrlImg = svgEl('image', {x: 0, y: 0, width: 1000, height: 560, preserveAspectRatio: 'none', class: 'ctrl'});
  const arrowG = svgEl('g'), unitG = svgEl('g'), xG = svgEl('g');
  svg.append(ctrlImg, arrowG, unitG, xG);
  const unitEls = {};
  for (const [k, u] of Object.entries(b.units)) {
    const g = svgEl('g', {class: 'unit'}); const col = b.sides[u.s].color;
    const title = svgEl('title'); title.textContent = u.label + '：' + u.note;
    const w = u.label.length * 13 + 12;
    g.append(title, svgEl('rect', {x: -w / 2, y: -11, width: w, height: 21, rx: 4, fill: col, stroke: '#fff4dc', 'stroke-width': 1.5}));
    const tx = svgEl('text', {x: 0, y: 4, class: 'ul'}); tx.textContent = u.label; g.append(tx);
    unitG.append(g); unitEls[k] = g;
  }
  wrap.append(svg);
  const box3d = document.createElement('div'); box3d.className = 'b3d'; box3d.hidden = true;
  let mode = '2d';
  if (b.relief) {
    const tog = document.createElement('div'); tog.className = 'bar viewtog';
    const b2 = document.createElement('button'), b3 = document.createElement('button');
    b2.type = b3.type = 'button'; b2.textContent = '示意图'; b3.textContent = '3D 地形';
    const views3 = document.createElement('span'); views3.className = 'bar'; views3.hidden = true;
    for (const [k, t] of [['oblique', '斜视'], ['valley', b.relief.closeLabel || '河谷近景'], ['top', '俯视']]) {
      const x = document.createElement('button'); x.type = 'button'; x.textContent = t; x.onclick = () => cur3d?.setView(k); views3.append(x);
    }
    const setMode = async m => {
      mode = m; b2.setAttribute('aria-pressed', String(m === '2d')); b3.setAttribute('aria-pressed', String(m === '3d'));
      wrap.hidden = m === '3d'; box3d.hidden = m !== '3d'; views3.hidden = m !== '3d';
      if (m === '3d' && !cur3d) {
        box3d.innerHTML = '<p class="b3d-msg">正在生成地形……</p>';
        try { await load3d(); } catch { box3d.innerHTML = '<p class="b3d-msg">3D 模块加载失败，请刷新再试。</p>'; return; }
        await new Promise(r => setTimeout(r, 30));
        if (mode !== '3d' || !box3d.isConnected) return;
        box3d.innerHTML = '';
        try { cur3d = window.Battle3D.create(box3d, b); show(idx); }
        catch (err) { console.error(err); box3d.innerHTML = '<p class="b3d-msg">这台设备的浏览器无法显示 3D（需要 WebGL）。</p>'; }
        const hint = document.createElement('div'); hint.className = 'b3d-hint'; hint.textContent = '拖动旋转 · 右键或双指平移 · 滚轮或双指缩放'; box3d.append(hint);
      }
    };
    b2.onclick = () => setMode('2d'); b3.onclick = () => setMode('3d');
    tog.append(b2, b3, views3); root.append(tog);
    b2.setAttribute('aria-pressed', 'true');
    const note = document.createElement('p'); note.innerHTML = '<small>' + esc(b.relief.note) + '</small>';
    root.append(note);
  }

  const panel = document.createElement('div'); panel.className = 'bpanel';
  const steps = document.createElement('div'); steps.className = 'bar';
  const ttl = document.createElement('h3'), txt = document.createElement('p');
  const nav = document.createElement('div'); nav.className = 'bar';
  const prev = document.createElement('button'), play = document.createElement('button'), next = document.createElement('button');
  prev.textContent = '上一步'; play.textContent = '自动播放'; next.textContent = '下一步';
  [prev, play, next].forEach(x => x.type = 'button'); nav.append(prev, play, next);
  const ctl = document.createElement('label'); ctl.className = 'ctl-toggle';
  ctl.innerHTML = '<input type="checkbox"> 控制区与战线'; const ctlBox = ctl.querySelector('input'); ctlBox.checked = showControl;
  ctlBox.onchange = () => { showControl = ctlBox.checked; show(idx); };
  nav.append(ctl);
  panel.append(steps, ttl, txt, nav);
  root.append(wrap, box3d, panel);

  const avail = b.phases.filter(ph => ph.ch <= cur).length;
  let idx = 0;
  const btns = b.phases.map((ph, i) => {
    const x = document.createElement('button'); x.type = 'button';
    x.textContent = (i + 1) + '. ' + (ph.ch <= cur ? ph.title : '第 ' + ph.ch + ' 章解锁');
    x.disabled = ph.ch > cur; x.onclick = () => { stopB(); show(i); }; steps.append(x); return x;
  });
  function show(i) {
    idx = i; const ph = b.phases[i];
    btns.forEach((x, j) => x.setAttribute('aria-pressed', String(j === i)));
    ttl.textContent = ph.title + '（' + ph.time + ' · 第 ' + ph.ch + ' 章）';
    txt.textContent = ''; txt.append(sb.linkNames(ph.text));
    for (const [k, g] of Object.entries(unitEls)) {
      const p = ph.pos[k];
      if (p) { g.style.transform = 'translate(' + p[0] + 'px,' + p[1] + 'px)'; g.style.opacity = 1; } else g.style.opacity = 0;
    }
    arrowG.innerHTML = '';
    for (const a of ph.arrows) arrowG.append(svgEl('polyline', {points: pts(a.pts), class: 'arrow', stroke: b.sides[a.s].color, 'marker-end': 'url(#arr-' + a.s + ')'}));
    xG.innerHTML = '';
    for (const [x, y, t] of ph.x || []) {
      xG.append(svgEl('path', {d: `M${x - 9},${y - 9}L${x + 9},${y + 9}M${x + 9},${y - 9}L${x - 9},${y + 9}`, class: 'xmark'}));
      const tx = svgEl('text', {x: x - 14, y: y + 26, class: 'ml xl'}); tx.textContent = t; xG.append(tx);
    }
    const cc = showControl ? controlCanvas(b, ph, 1) : null;
    ctrlImg.setAttribute('href', cc ? cc.toDataURL() : 'data:,'); ctrlImg.style.display = cc ? '' : 'none';
    cur3d?.show(ph, showControl ? controlCanvas(b, ph, 1.6) : null);
    prev.disabled = i === 0; next.disabled = i >= avail - 1;
  }
  function stopB() { clearInterval(battleTimer); battleTimer = null; play.textContent = '自动播放'; }
  prev.onclick = () => { stopB(); if (idx > 0) show(idx - 1); };
  next.onclick = () => { stopB(); if (idx < avail - 1) show(idx + 1); };
  play.onclick = () => {
    if (battleTimer) return stopB();
    if (idx >= avail - 1) show(0);
    play.textContent = '暂停';
    battleTimer = setInterval(() => { if (idx >= avail - 1) stopB(); else show(idx + 1); }, 6000);
  };
  show(0);
  if (avail < b.phases.length) panel.insertAdjacentHTML('beforeend', '<p class="locked">后面还有 ' + (b.phases.length - avail) + ' 个阶段，继续阅读后解锁。</p>');

  if (cur >= b.chapters[1] && b.result) {
    const card = document.createElement('section'); card.className = 'bio compare';
    card.innerHTML = '<h3>战果</h3><dl class="result">' + b.result.map(([k, v]) => '<dt>' + esc(k) + '</dt><dd></dd>').join('') + '</dl>';
    card.querySelectorAll('dd').forEach((dd, i) => dd.append(sb.linkNames(b.result[i][1])));
    root.append(card);
  }
}

// ───────── 军政府架构 ─────────
function govPage(root) {
  const G = sb.gov, cur = sb.chapter;
  root.innerHTML = '<h2>义军政权架构</h2><p>按阅读进度显示当时的机构和人选。颜色表示出身营头；点人名可看人物传记。</p>';
  root.append(progressBar());
  if (!G) return;
  const st = G.stages.find(s => cur >= s.from && cur <= s.to);
  if (!st) { root.insertAdjacentHTML('beforeend', '<p class="locked">此时义军还没有统一的政权机构，读到第 ' + G.stages[0].from + ' 章后解锁。</p>'); return; }
  const legend = document.createElement('div'); legend.className = 'legend';
  for (const [, [nm, fk]] of Object.entries(G.ying)) legend.insertAdjacentHTML('beforeend', '<span class="faction-key" style="--faction:' + (fk && sb.factions[fk] ? sb.factions[fk].color : '#8a8a8a') + '"><span class="swatch"></span>' + esc(nm) + '</span>');
  const head = document.createElement('div'); head.className = 'gov-stage';
  head.innerHTML = '<h3>' + esc(st.name) + '</h3><p>' + esc(st.desc) + '</p>';
  root.append(head, legend);
  const yc = y => { const v = y && G.ying[y]; return v && v[1] && sb.factions[v[1]] ? sb.factions[v[1]].color : '#8a8a8a'; };
  const holdersAt = h => {   // 同一章起任的多人都显示；后来的接替前任
    const ok = (h || []).filter(x => x[0] <= cur); if (!ok.length) return [];
    const last = Math.max(...ok.map(x => x[0])); const firstSet = ok.filter(x => x[0] === last);
    return firstSet.length > 1 || ok.length === 1 ? firstSet : [ok[ok.length - 1]];
  };
  const prev = h => { const ok = (h || []).filter(x => x[0] <= cur); return ok.length > 1 && ok[ok.length - 1][0] !== ok[0][0] ? ok.slice(0, -1) : []; };
  function card(n, cls = '') {
    const el = document.createElement('div'); el.className = 'gov-card ' + cls;
    const hs = holdersAt(n.h);
    el.style.setProperty('--faction', hs.length ? yc(hs[0][2]) : '#536159');
    const t = document.createElement('b'); t.textContent = n.t; el.append(t);
    for (const [, name, y] of hs) { const p = document.createElement('div'); p.className = 'gov-holder'; p.style.setProperty('--faction', yc(y)); p.append(sb.linkNames(name)); el.append(p); }
    const pv = prev(n.h); if (pv.length) { const s = document.createElement('small'); s.textContent = '前任：' + pv.map(x => x[1] + '（第 ' + x[0] + ' 章起）').join('、'); el.append(s); }
    if (n.d) { const d = document.createElement('small'); d.className = 'gov-desc'; d.textContent = n.d; el.append(d); }
    const chips = (n.chips || []).filter(c => (c.f ?? 0) <= cur);
    if (chips.length) {
      const box = document.createElement('div'); box.className = 'gov-chips';
      for (const c of chips) {
        const ch = document.createElement('span'); ch.className = 'gov-chip'; const hh = holdersAt(c.h);
        ch.style.setProperty('--faction', hh.length ? yc(hh[0][2]) : '#536159');
        ch.append(c.t + (hh.length ? '：' : ''));
        hh.forEach((x, i) => { if (i) ch.append('、'); ch.append(sb.linkNames(x[1])); });
        box.append(ch);
      }
      el.append(box);
    }
    return el;
  }
  const tree = st.name === '革命军政府' ? G.gov : G.alliance;
  const tog = document.createElement('div'); tog.className = 'bar viewtog';
  for (const [m, t] of [['tree', '树状图'], ['cards', '卡片']]) {
    const bt = document.createElement('button'); bt.type = 'button'; bt.textContent = t; bt.setAttribute('aria-pressed', String(govMode === m));
    bt.onclick = () => { govMode = m; const y = scrollY; govPage(root); scrollTo(0, y); }; tog.append(bt);
  }
  root.append(tog);
  if (govMode === 'tree') {
    // 纵向树：摄政官（盟主）为根，各机构依次往下展开；点节点可收起/展开
    const holderSpan = (h) => { const f = document.createDocumentFragment(); holdersAt(h).forEach(([, name, y], i) => {
      const sp = document.createElement('span'); sp.className = 'gt-holder'; sp.style.setProperty('--faction', yc(y)); if (i) f.append(' '); sp.append(sb.linkNames(name)); f.append(sp); }); return f; };
    const mk = (title, h, desc, kids) => {
      const li = document.createElement('li'); const box = document.createElement('div'); box.className = 'gt-node';
      const hs = holdersAt(h); box.style.setProperty('--faction', hs.length ? yc(hs[0][2]) : '#687a6e');
      const b = document.createElement('b'); b.textContent = title; box.append(b, holderSpan(h));
      if (desc) { const d = document.createElement('small'); d.textContent = desc; box.append(d); }
      li.append(box);
      const ks = kids.filter(Boolean);
      if (ks.length) {
        const ul = document.createElement('ul'); ks.forEach(k => ul.append(k)); li.append(ul);
        const tg = document.createElement('button'); tg.type = 'button'; tg.className = 'gt-tog'; tg.textContent = '−'; tg.setAttribute('aria-label', '收起或展开');
        tg.onclick = () => { const c = ul.hidden = !ul.hidden; tg.textContent = c ? '+' : '−'; }; box.prepend(tg);
      }
      return li;
    };
    const fromNode = n => n.f <= cur ? mk(n.t, n.h, n.d, (n.chips || []).filter(c => (c.f ?? 0) <= cur).map(c => mk(c.t, c.h, '', []))) : null;
    const [root0, ...rest] = tree.top.filter(n => n.f <= cur);
    const branches = [...rest.map(fromNode),
      ...tree.cols.map(col => col.kids ? mk(col.t, [], col.d, col.kids.map(fromNode)) : fromNode(col))];
    const ul = document.createElement('ul'); ul.className = 'gtree';
    ul.append(mk(root0.t, root0.h, root0.d, branches));
    const wrapT = document.createElement('div'); wrapT.className = 'gtree-wrap'; wrapT.append(ul);
    // 默认展开两层，更细的下属机构先收起
    const setAll = open => wrapT.querySelectorAll('ul ul').forEach(u => { let dep = 0; for (let a = u.parentElement; a && a !== wrapT; a = a.parentElement) if (a.tagName === 'UL') dep++; const deep = dep >= 3; const v = open === null ? deep : !open;
      u.hidden = v; const tg = u.parentElement.querySelector(':scope > .gt-node > .gt-tog'); if (tg) tg.textContent = v ? '+' : '−'; });
    setAll(null);
    const ctl = document.createElement('div'); ctl.className = 'bar';
    for (const [t, v] of [['全部展开', true], ['收起细项', null]]) { const bt = document.createElement('button'); bt.type = 'button'; bt.textContent = t; bt.onclick = () => setAll(v); ctl.append(bt); }
    root.append(ctl, wrapT);
  }
  const top = document.createElement('div'); top.className = 'gov-top';
  if (govMode === 'tree') top.hidden = true;
  for (const n of tree.top) if (n.f <= cur) top.append(card(n, 'gov-head'));
  root.append(top);
  const cols = document.createElement('div'); cols.className = 'gov-cols';
  for (const col of tree.cols) {
    if (col.kids) {
      const sec = document.createElement('section'); sec.className = 'gov-col';
      sec.innerHTML = '<h4>' + esc(col.t) + '</h4>' + (col.d ? '<p><small>' + esc(col.d) + '</small></p>' : '');
      const shown = col.kids.filter(k => k.f <= cur);
      for (const k of shown) sec.append(card(k));
      const hidden = col.kids.length - shown.length;
      if (hidden) sec.insertAdjacentHTML('beforeend', '<p class="locked">还有 ' + hidden + ' 个职位，继续阅读后解锁。</p>');
      cols.append(sec);
    } else if (col.f <= cur) { const sec = document.createElement('section'); sec.className = 'gov-col'; sec.append(card(col)); cols.append(sec); }
  }
  if (govMode === 'tree') cols.hidden = true;
  root.append(cols);
  const ms = G.milestones.filter(m => m[0] <= cur);
  if (ms.length) {
    const sec = document.createElement('section'); sec.className = 'bio'; sec.innerHTML = '<h3>建制大事</h3>';
    const ul = document.createElement('ul');
    for (const [c, t] of ms) { const li = document.createElement('li'); li.append(chapterLink(c), ' ', sb.linkNames(t)); ul.append(li); }
    sec.append(ul); root.append(sec);
  }
}

// ───────── 联系站长 ─────────
function contactPage(root) {
  const mail = ['tonyshen0511', 'gmail.com'].join('@');
  root.innerHTML = '<h2>联系站长</h2>' +
    '<p>发现地点、时间、势力标错了，或者有想看的战役、人物，欢迎发邮件告诉我。来信时最好写上章节号，方便我核对。</p>' +
    '<div class="contact-box"><span class="contact-mail"></span>' +
    '<button type="button" id="copy-mail">复制邮箱</button> <a class="btnlike" id="write-mail">写邮件</a>' +
    '<small id="copy-status" role="status"></small></div>' +
    '<h3>致谢</h3><p>番茄书友「王铁本铁」提供了大别山根据地地图，帮助校正了天堂寨、青天村、火烧岭等地点和根据地范围。也欢迎更多书友提供地图或指出错误。</p>' +
    '<p><small>本站为读者自制，与原作者、番茄小说无关；原著问题请到番茄小说书页或作者粉丝群交流。</small></p>';
  root.querySelector('.contact-mail').textContent = mail;
  const w = root.querySelector('#write-mail');
  w.href = 'mailto:' + mail + '?subject=' + encodeURIComponent('剧情沙盘反馈');
  root.querySelector('#copy-mail').onclick = async () => {
    const st = root.querySelector('#copy-status');
    try { await navigator.clipboard.writeText(mail); st.textContent = '已复制'; }
    catch { st.textContent = '复制失败，请长按邮箱手动复制'; }
  };
}

// ───────── 路由 ─────────
function route() {
  if (!sb) return;
  stopBattle();
  const [, view = 'map', id] = (location.hash || '#/map').replace(/^#\/?/, '#/').split('/').map(decodeURIComponent);
  const main = $('main'), pv = $('view-pages');
  document.querySelectorAll('#views a').forEach(a => a.setAttribute('aria-current', a.dataset.view === view ? 'page' : 'false'));
  if (view !== 'people' && view !== 'battles' && view !== 'contact' && view !== 'gov') {
    main.hidden = false; pv.hidden = true; sb.map.invalidateSize(); return;
  }
  main.hidden = true; pv.hidden = false;
  if (view === 'contact') contactPage(pv);
  else if (view === 'gov') govPage(pv);
  else if (view === 'people') id ? personPage(pv, id) : peopleList(pv);
  else id ? battlePage(pv, id) : battleList(pv);
  window.scrollTo(0, 0);
}
function stopBattle() { clearInterval(battleTimer); battleTimer = null; if (cur3d) { cur3d.dispose(); cur3d = null; } }
function init() {
  sb = window.__sb; if (!sb) return;
  window.addEventListener('hashchange', route);
  // 阅读进度改变时，当前若在人物/战役页面就刷新（保持滚动位置）
  window.addEventListener('sb:chapter', () => { if (!$('view-pages').hidden) { const y = scrollY; route(); scrollTo(0, y); } });
  route();
}
if (window.__sb) init(); else window.addEventListener('sb:ready', init, {once: true});
})();
