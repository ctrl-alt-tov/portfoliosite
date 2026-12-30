/* The interface: board, letter tray, step panel, word preview. */
{
  const $ = id => document.getElementById(id), H = Geo.H, esc = Out.esc, KEY = 'block-letter-builder';
  const CHARS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&!?.,-'], GRIDS = [2, 3, 4, 6, 9, 12];
  const f1 = v => +(+v).toFixed(2);
  const fresh = () => ({ name: 'openfont_custom', text: 'TRY A FONT', set: { w: 3, s: 5, l: 20, gap: 3, space: 37.5, caps: 'round', grids: [2, 3, 4, 6] }, glyphs: {} });
  const starter = () => clean(STARTER);

  let project, cur = 'R', step = 1, tool = 'points', cutTool = 'draw', free = false;
  let sel = null, draft = null, hover = null, drag = null, undo = [], redo = [], timer;

  /* ---------- project data ---------- */
  const num = (v, a, b, d) => { v = +v; return Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d; };
  function clean(p) {   // opened files are checked field by field
    if (!p || typeof p !== 'object' || typeof p.glyphs !== 'object') throw new Error();
    const o = fresh(), s = p.set || {};
    o.name = String(p.name || o.name).slice(0, 40); o.text = String(p.text ?? o.text).slice(0, 400);
    o.set = { w: num(s.w, .2, 20, 3), s: num(s.s, 0, 37.5, 5), l: num(s.l, 0, 37.5, 20), gap: num(s.gap, 0, 40, 3), space: num(s.space, 0, 150, 37.5), caps: s.caps === 'square' ? 'square' : 'round', grids: GRIDS.filter(g => (s.grids || o.set.grids).includes(g)) };
    for (const ch of Object.keys(p.glyphs).slice(0, 600)) {
      const g = p.glyphs[ch]; if ([...ch].length !== 1 || !Array.isArray(g.outline)) continue;
      const pt = q => ({ x: num(q.x, -50, 250, 0), y: num(q.y, -50, 125, 0) }), r = {};
      for (const k in g.radii || {}) { const v = g.radii[k]; r[k] = v === 's' || v === 'l' ? v : num(v, 0, 75, 5); }
      o.glyphs[ch] = { width: num(g.width, 5, 200, 75), n: num(g.n, 1, 1e9, 1000) | 0, outline: g.outline.map(c => c.map(q => ({ id: q.id | 0, ...pt(q) }))).filter(c => c.length > 2),
        cuts: (g.cuts || []).map(c => ({ id: c.id | 0, pts: c.pts.map(pt), ...(c.w ? { w: num(c.w, .2, 20, 3) } : {}) })).filter(c => c.pts.length > 1), radii: r };
    }
    return o;
  }
  const glyph = () => project.glyphs[cur] || Geo.blank();
  const snap = () => JSON.stringify({ set: project.set, glyphs: project.glyphs });
  const remember = () => { undo.push(snap()); if (undo.length > 100) undo.shift(); redo = []; };
  const write = () => { clearTimeout(timer); try { localStorage.setItem(KEY, JSON.stringify(project)); } catch (e) {} };
  const store = () => { clearTimeout(timer); timer = setTimeout(write, 300); };
  addEventListener('pagehide', write);

  /* Every change to a letter goes through here. Corners are named after the two sides that
     meet there, so when sides are split or renamed the radius is carried over by position. */
  function edit(fn, where = p => p, silent) {
    if (!silent) remember();
    const g = project.glyphs[cur] || (project.glyphs[cur] = Geo.blank());
    const before = Geo.build(g, project.set).corners.map(c => ({ ...where(c), v: c.stored }));
    fn(g);
    const next = { ...g.radii };
    for (const c of Geo.build(g, project.set).corners) {
      const o = before.find(b => Math.hypot(b.x - c.x, b.y - c.y) < .02);
      if (o) { if (o.v === undefined) delete next[c.key]; else next[c.key] = o.v; }
    }
    g.radii = next; draw();
  }
  function travel(from, to) {
    if (!from.length) return; to.push(snap()); Object.assign(project, JSON.parse(from.pop())); sel = draft = null; draw();
  }

  /* ---------- grid ---------- */
  // position of every grid line -> how many of the chosen grids have a line there
  const lines = max => {
    const m = new Map([[0, 0]]);
    for (const d of project.set.grids) for (let i = 0; i * H / d <= max + .01; i++) { const v = +(i * H / d).toFixed(4); m.set(v, (m.get(v) || 0) + 1); }
    if (![...m.keys()].some(v => Math.abs(v - max) < .001)) m.set(max, 0);
    return m;
  };
  const near = (v, list) => list.reduce((a, b) => Math.abs(b - v) < Math.abs(a - v) ? b : a);
  function snapTo(p) {
    const g = glyph(), c = { x: Math.max(0, Math.min(g.width, p.x)), y: Math.max(0, Math.min(H, p.y)) };
    if (free) return { x: Math.round(c.x * 2) / 2, y: Math.round(c.y * 2) / 2 };
    const s = { x: near(c.x, [...lines(g.width).keys()]), y: near(c.y, [...lines(H).keys()]) };
    // points you placed off the grid can be reached too
    const own = [...g.outline.flat(), ...g.cuts.flatMap(k => k.pts)].filter(q => !(drag && drag.pt === q) && Geo.dist(q, c) < 2.2).sort((a, b) => Geo.dist(a, c) - Geo.dist(b, c))[0];
    return own && Geo.dist(own, c) < Geo.dist(s, c) ? { x: own.x, y: own.y } : s;
  }
  const mm = e => { const m = $('board').getScreenCTM(); return m ? { x: (e.clientX - m.e) / m.a, y: (e.clientY - m.f) / m.d } : { x: 0, y: 0 }; };
  const reach = e => Math.max(2.2, (e.pointerType === 'touch' ? 20 : 10) / ($('board').getScreenCTM()?.a || 5));

  /* ---------- drawing the board ---------- */
  // corner labels sit just inside the letter and are pushed apart where corners are close together
  function chips(shape) {
    const L = shape.corners.filter(c => !c.cap && !c.linked).map(c => { const d = c.convex ? 5.2 : 4.6; return { c, x: c.x + c.inward.x * d, y: c.y + c.inward.y * d }; });
    for (let n = 0; n < 40; n++) for (const a of L) for (const b of L) if (a !== b) {
      const d = Geo.dist(a, b), gap = 5.6 - d; if (gap <= .01) continue;
      let u = d > .1 ? { x: (b.x - a.x) / d, y: (b.y - a.y) / d } : { x: b.c.x - a.c.x, y: b.c.y - a.c.y }; const l = Math.hypot(u.x, u.y) || 1;
      a.x -= u.x / l * gap / 2; a.y -= u.y / l * gap / 2; b.x += u.x / l * gap / 2; b.y += u.y / l * gap / 2;
    }
    return L;
  }
  function board() {
    const g = glyph(), set = project.set, shape = Geo.build(g, set), W = g.width; let s = '';
    const sharp = g.outline.map(o => 'M' + o.map(p => f1(p.x) + ' ' + f1(p.y)).join('L') + 'Z').join('');
    let grid = '';
    if (step < 4) {
      // the more grids share a line, the heavier it is; the edge of the block is always heavy
      const ln = (v, n, x) => { const edge = v === 0 || Math.abs(v - (x ? W : H)) < .001, k = edge ? 4 : Math.min(n, 5); grid += `<path d="M${x ? v + ' 0V' + H : '0 ' + v + 'H' + W}" stroke-width="${(.12 + .17 * (k - 1)).toFixed(2)}" opacity="${Math.min(1, .5 + .16 * (k - 1)).toFixed(2)}"/>`; };
      lines(W).forEach((n, v) => ln(v, n, 1)); lines(H).forEach((n, v) => ln(v, n, 0));
    }
    // one set of lines on the board, and one in another colour on the letter itself
    const shapeD = step === 1 ? sharp : Geo.svgPath(Geo.commands(shape, step > 2)), soft = step === 3 ? .3 : .6;
    if (grid) s += `<g fill="none" stroke="var(--grid-out)" opacity="${soft + .1}">${grid}</g>`;
    s += `<path d="${shapeD}" fill="var(--letter)" fill-rule="evenodd"/>`;
    if (grid) s += `<clipPath id="blb-clip"><path d="${shapeD}" clip-rule="evenodd"/></clipPath><g clip-path="url(#blb-clip)" fill="none" stroke="var(--grid-in)" opacity="${soft}">${grid}</g>`;
    if (step === 1) {
      s += g.cuts.map(c => `<path d="M${c.pts.map(p => p.x + ' ' + p.y).join('L')}" fill="none" stroke="var(--board)" stroke-width=".7" stroke-dasharray="1.4 1"/>`).join('');
      if (tool === 'points') s += g.outline.flat().map(p => `<circle cx="${p.x}" cy="${p.y}" r="1.5" fill="var(${sel === p.id ? '--sel' : '--mark'})" stroke="var(${sel === p.id ? '--on-sel' : '--on-mark'})" stroke-width=".5"/>`).join('');
      else if (drag && drag.box) { const b = drag.box; s += `<rect x="${Math.min(b.x0, b.x1)}" y="${Math.min(b.y0, b.y1)}" width="${Math.abs(b.x1 - b.x0)}" height="${Math.abs(b.y1 - b.y0)}" fill="var(${tool === 'trim' ? '--board' : '--letter'})" fill-opacity=".8" stroke="var(--mark)" stroke-width=".7"/>`; }
    }
    if (step === 2) {
      s += g.cuts.map(c => `<path d="M${c.pts.map(p => p.x + ' ' + p.y).join('L')}" fill="none" stroke="var(${sel === c.id ? '--sel' : '--mark'})" stroke-width="${sel === c.id ? 1.1 : .6}"/>` +
        (sel === c.id || cutTool === 'draw' ? c.pts.map(p => `<circle cx="${p.x}" cy="${p.y}" r="${sel === c.id ? 1.5 : .8}" fill="var(${sel === c.id ? '--sel' : '--on-mark'})" stroke="var(${sel === c.id ? '--on-sel' : '--mark'})" stroke-width=".4"/>`).join('') : '')).join('');
      if (draft) s += `<path d="M${draft.x} ${draft.y}L${(hover || draft).x} ${(hover || draft).y}" stroke="var(--board)" stroke-width="${set.w}" stroke-linecap="round" opacity=".75"/><path d="M${draft.x} ${draft.y}L${(hover || draft).x} ${(hover || draft).y}" stroke="var(--mark)" stroke-width=".6"/><circle cx="${draft.x}" cy="${draft.y}" r="1.5" fill="var(--mark)" stroke="var(--on-mark)" stroke-width=".5"/>`;
    }
    if (hover && step < 3 && !(step === 2 && cutTool === 'move')) s += `<circle cx="${hover.x}" cy="${hover.y}" r="1.9" fill="none" stroke="var(--mark)" stroke-width=".5"/><circle cx="${hover.x}" cy="${hover.y}" r="2.4" fill="none" stroke="var(--on-mark)" stroke-width=".4"/>`;
    if (step === 3) for (const p of chips(shape)) {
      const c = p.c, on = sel === c.key;
      s += `<circle cx="${f1(p.x)}" cy="${f1(p.y)}" r="2.6" fill="var(${on ? '--sel' : c.fitted ? '--red' : '--mark'})" stroke="var(${on ? '--on-sel' : '--on-mark'})" stroke-width=".35"/><text x="${f1(p.x)}" y="${f1(p.y)}" ${+c.r.toFixed(1) % 1 && c.r > 10 ? 'style="font-size:2px"' : ''} fill="var(${on ? '--on-sel' : '--on-mark'})">${+c.r.toFixed(1)}</text>`;
    }
    const b = $('board'); b.setAttribute('viewBox', `-5 -5 ${W + 10} ${H + 10}`); b.innerHTML = s; b.style.cursor = step === 4 ? 'default' : step === 3 ? 'pointer' : 'crosshair';
    return shape;
  }

  const HELP = {
    points: 'Drag a point to another grid crossing. Press on a side to add a point there.',
    trim: 'Drag a rectangle over the part you want to remove.', add: 'Drag a rectangle to fill that area in.',
    draw: 'Press a start point, then an end point. Start on the end of a line to bend it.', move: 'Press a line to select it, then drag its points.',
    3: 'Press a corner to switch between small and large. Drag it to set your own radius.', 4: ''
  };
  const say = t => { $('say').textContent = t; };
  const help = () => say(step === 1 ? HELP[tool] : step === 2 ? HELP[cutTool] : HELP[step]);

  /* ---------- side panel ---------- */
  const btn = (id, label, on, extra = '') => `<button type="button" data-do="${id}"${on === undefined ? '' : ` aria-pressed="${!!on}"`} ${extra}>${label}</button>`;
  const nf = (id, label, v, min, max, st = .01) => `<label>${label}<input type="number" data-set="${id}" id="n-${id}" value="${f1(v)}" min="${min}" max="${max}" step="${st}"></label>`;
  function panel(shape) {
    const g = glyph(), set = project.set, exists = !!project.glyphs[cur]; let h = `<p class="eyebrow"><span>Letter</span> ${esc(cur)}</p><h2>${['Outline', 'Incisions', 'Corners', 'Result'][step - 1]}.</h2>`;
    if (!exists) h += `<p>Not drawn yet. Start from the full block, or from a letter you already have.</p>`;
    const others = Object.keys(project.glyphs).filter(c => c !== cur).sort();
    const copy = others.length ? `<label class="one">Start from another letter<select data-set="copy" id="n-copy"><option value="">Choose a letter</option>${others.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select></label>` : '';
    if (!exists) h += copy;
    const gridUI = `<h3>Grid</h3><div class="six">${GRIDS.map(d => btn('grid' + d, '1/' + d, set.grids.includes(d))).join('')}</div><div class="row">${btn('free', 'Ignore the grid (steps of 0.5 mm)', free)}</div>`;
    if (step === 1) {
      h += `<div class="row">${btn('points', 'Move points', tool === 'points')}${btn('trim', 'Trim', tool === 'trim')}${btn('add', 'Fill', tool === 'add')}</div>`;
      const p = g.outline.flat().find(q => q.id === sel);
      if (p) h += `<h3>Selected point</h3><div class="two">${nf('px', 'From left, mm', p.x, 0, 200)}${nf('py', 'From top, mm', p.y, 0, 75)}</div><div class="row">${btn('delpoint', 'Delete point')}</div>`;
      h += gridUI + `<h3>Block width</h3><div class="two">${nf('width', 'Width, mm', g.width, 5, 200)}</div>`;
    } else if (step === 2) {
      h += `<div class="row">${btn('draw', 'Draw line', cutTool === 'draw')}${btn('move', 'Move or delete', cutTool === 'move')}</div>`;
      const c = g.cuts.find(k => k.id === sel);
      if (c) h += `<h3>Selected incision</h3>${c.pts.map((p, i) => `<div class="two">${nf('cx' + i, `Point ${i + 1}, left mm`, p.x, 0, 200)}${nf('cy' + i, 'Top mm', p.y, 0, 75)}</div>`).join('')}<div class="two">${nf('cw', 'Width, mm', c.w || set.w, .2, 20)}</div><div class="row">${btn('delcut', 'Delete incision')}</div>`;
      else h += `<div class="two">${nf('w', 'Width of all, mm', set.w, .2, 20)}<label>Ends<select data-set="caps" id="n-caps"><option value="round"${set.caps === 'round' ? ' selected' : ''}>Round</option><option value="square"${set.caps === 'square' ? ' selected' : ''}>Square</option></select></label></div>`;
      h += gridUI;
    } else if (step === 3) {
      const c = shape.corners.find(k => k.key === sel);
      if (c) h += '<h3>Selected corner</h3>';
      if (c) {
        h += `<div class="row">${btn('r0', 'Sharp', c.stored === 0)}${btn('rs', set.s + ' mm', c.stored === 's' || c.stored === undefined)}${btn('rl', set.l + ' mm', c.stored === 'l')}${btn('rmax', 'Largest')}</div><div class="two">${nf('r', 'Own radius, mm', c.want, 0, 75, .1)}</div><input type="range" data-set="r" id="n-rr" aria-label="Own radius" min="0" max="40" step="0.5" value="${c.want}">`;
        if (c.fitted) h += `<p class="warn">${f1(c.want)} mm does not fit next to its neighbour, so it is drawn at ${f1(c.r)} mm. A radius you set yourself gets the room first.</p>`;
      } else { h += `<p>The number on each corner is its radius in mm.</p>`; if (shape.corners.some(k => k.fitted && !k.linked && !k.cap)) h += `<p>On red corners the radius you chose does not fit, so it is reduced to the largest that does.</p>`; }
      h += `<div class="row">${btn('alls', 'All ' + set.s + ' mm')}${btn('alll', 'All ' + set.l + ' mm')}</div>`;
    } else h += `<p>${f1(g.width)} × 75 mm, ${shape.corners.length} corners.</p>`;
    if (step < 4) h += `<div class="row">${btn('next', step === 1 ? 'Next: incisions' : step === 2 ? 'Next: corners' : 'See the result', undefined, 'class="main"')}</div>`;
    h += `<h3>Download this letter</h3><div class="row">${btn('svg', 'SVG')}${btn('png', 'PNG')}</div>`;
    h += `<details id="more"><summary>More for this letter</summary>${exists ? copy : ''}<div class="row" style="margin-top:10px">${btn('flipx', 'Flip left to right')}${btn('flipy', 'Flip top to bottom')}${btn('reset', 'Back to full block')}${btn('remove', 'Delete letter')}</div></details>`;
    h += `<details id="fontset"><summary>Settings for the whole font</summary><div class="two">${nf('s', 'Small radius, mm', set.s, 0, 37.5)}${nf('l', 'Large radius, mm', set.l, 0, 37.5)}${step === 2 && !g.cuts.some(k => k.id === sel) ? '' : nf('w', 'Incision width, mm', set.w, .2, 20)}${nf('gap', 'Between blocks, mm', set.gap, 0, 40)}${nf('space', 'Word space, mm', set.space, 0, 150)}</div></details>`;
    const open = ['more', 'fontset'].filter(i => $(i)?.open), focus = document.activeElement?.closest('#panel') ? (document.activeElement.id || document.activeElement.dataset.do) : null;
    $('panel').innerHTML = h; open.forEach(i => { $(i).open = true; });
    if (focus) (document.getElementById(focus) || $('panel').querySelector(`[data-do="${focus}"]`))?.focus();
  }

  /* ---------- letters and words ---------- */
  function tray() {
    const all = [...CHARS, ...Object.keys(project.glyphs).filter(c => !CHARS.includes(c)).sort()]; if (!all.includes(cur)) all.push(cur);
    const add = $('addchar')?.value || '';
    $('tray').innerHTML = all.map(c => { const g = project.glyphs[c]; return `<button type="button" data-ch="${esc(c)}" class="${g ? 'has' : ''}" aria-current="${c === cur}" aria-label="${esc(c)}${g ? '' : ', not drawn'}">${g ? `<svg viewBox="0 0 ${g.width} ${H}"><path d="${Geo.svgPath(Geo.commands(Geo.build(g, project.set)))}"/></svg>` : esc(c)}</button>`; }).join('') +
      `<form id="addform"><input type="text" id="addchar" maxlength="2" placeholder="é, a, #" aria-label="Other character" value="${esc(add)}" autocomplete="off"><button>Add</button></form>`;
  }
  function words() {
    const L = Out.layout(project.text || ' ', project), s = $('words');
    s.setAttribute('viewBox', `-1 -1 ${L.w + 2} ${L.h + 2}`); s.setAttribute('preserveAspectRatio', 'xMinYMin meet');
    s.innerHTML = L.items.map(i => i.g ? `<path d="${Geo.svgPath(Geo.commands(Geo.build(i.g, project.set)), i.x, i.y)}"/><rect class="hit" data-ch="${esc(i.key)}" x="${i.x}" y="${i.y}" width="${i.w}" height="${H}"/>` :
      `<rect class="miss" data-ch="${esc(i.key)}" x="${i.x}" y="${i.y}" width="${i.w}" height="${H}"/><text x="${i.x + i.w / 2}" y="${i.y + H / 2}">${esc(i.ch)}</text>`).join('');
  }
  function draw(light) {
    $('app').dataset.step = step; const shape = board(); if (light) return;
    panel(shape); tray(); words(); help();
    $('steps').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.step === step));
    $('undo').disabled = !undo.length; $('redo').disabled = !redo.length;
    if (document.activeElement !== $('fname')) $('fname').value = project.name; if (document.activeElement !== $('text')) $('text').value = project.text;
    store();
  }
  const pick = ch => { cur = ch; sel = draft = hover = null; if (step === 4 || !project.glyphs[ch]) step = project.glyphs[ch] ? step : 1; draw(); };
  const go = n => { step = n; sel = draft = hover = null; draw(); };

  /* ---------- pointer on the board ---------- */
  const onEdge = p => glyph().outline.some(o => o.some((a, i) => Geo.segDist(p, a, o[(i + 1) % o.length]) < .03));
  function addCut(a, b) {
    if (Geo.dist(a, b) < .5) return;
    edit(g => {
      // a line that starts or stops on the free end of another one continues it as a bend
      const same = (p, q) => Geo.dist(p, q) < .02; let joined = false;
      for (const [p, q] of [[a, b], [b, a]]) {
        if (onEdge(p)) continue;
        const c = g.cuts.find(k => same(k.pts[0], p) || same(k.pts[k.pts.length - 1], p)); if (!c) continue;
        const end = same(c.pts[c.pts.length - 1], p), prev = end ? c.pts[c.pts.length - 2] : c.pts[1];
        const u = (p.x - prev.x) * (q.x - p.x) + (p.y - prev.y) * (q.y - p.y); if (u < -.9 * Geo.dist(p, prev) * Geo.dist(p, q)) continue;
        if (end) c.pts.push({ ...q }); else c.pts.unshift({ ...q }); joined = true; break;
      }
      if (!joined) g.cuts.push({ id: g.n++, pts: [{ ...a }, { ...b }] });
    });
  }
  const bd = $('board');
  bd.addEventListener('pointerdown', e => {
    if (e.button || drag) return; const p = mm(e), R = reach(e), g = glyph(); bd.setPointerCapture(e.pointerId); e.preventDefault(); if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    const at = { sx: e.clientX, sy: e.clientY, moved: false };
    if (step === 1 && tool === 'points') {
      let pt = g.outline.flat().filter(q => Geo.dist(q, p) < R).sort((a, b) => Geo.dist(a, p) - Geo.dist(b, p))[0], id = pt && pt.id;
      if (!pt) {
        let best = null, bestD = R;
        g.outline.forEach((o, i) => o.forEach((a, j) => { const d = Geo.segDist(p, a, o[(j + 1) % o.length]); if (d < bestD) { bestD = d; best = [i, j]; } }));
        if (!best) { if (sel !== null) { sel = null; draw(); } return; }
        const o = g.outline[best[0]], a = o[best[1]], b = o[(best[1] + 1) % o.length], L = Geo.dist(a, b), t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / L / L));
        const on = { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }, s = snapTo(on), q = Geo.segDist(s, a, b) < .05 && Geo.dist(s, a) > .5 && Geo.dist(s, b) > .5 ? s : on;
        edit(G => { id = G.n++; G.outline[best[0]].splice(best[1] + 1, 0, { id, x: q.x, y: q.y }); }); at.saved = true;
      }
      sel = id; drag = { ...at, kind: 'point', id }; draw();
    } else if (step === 1) { const s = snapTo(p); drag = { ...at, kind: 'box', box: { x0: s.x, y0: s.y, x1: s.x, y1: s.y } }; board(); }
    else if (step === 2 && cutTool === 'draw') { const s = snapTo(p); if (draft) { const d = draft; draft = null; addCut(d, s); if (Geo.dist(d, s) < .5) draw(); } else { draft = hover = s; sel = null; drag = { ...at, kind: 'line' }; draw(); say('Now press the end point.'); } }
    else if (step === 2) {
      const c = g.cuts.find(k => k.id === sel), i = c ? c.pts.findIndex(q => Geo.dist(q, p) < R) : -1;
      if (i >= 0) { drag = { ...at, kind: 'cut', id: c.id, i }; return; }
      const hit = g.cuts.map(k => [k, Math.min(...k.pts.slice(1).map((q, j) => Geo.segDist(p, k.pts[j], q)))]).filter(k => k[1] < R + 1).sort((a, b) => a[1] - b[1])[0];
      sel = hit ? hit[0].id : null; draw();
    } else if (step === 3) {
      const c = chips(Geo.build(g, project.set)).map(k => [k.c, Geo.dist(k, p)]).filter(k => k[1] < Math.max(3, R)).sort((a, b) => a[1] - b[1])[0];
      if (!c) { sel = null; draw(); return; }
      drag = { ...at, kind: 'radius', c: c[0], from: p };
    }
  });
  bd.addEventListener('pointermove', e => {
    const p = mm(e);
    if (drag && !drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 5) drag.moved = true;
    if (!drag) { if (step < 3 && e.pointerType !== 'touch') { const s = snapTo(p); if (!hover || s.x !== hover.x || s.y !== hover.y) { hover = s; board(); } } return; }
    if (!drag.moved) return;
    const g = project.glyphs[cur] || (project.glyphs[cur] = Geo.blank());
    if ((drag.kind === 'point' || drag.kind === 'cut' || drag.kind === 'radius') && !drag.saved) { remember(); drag.saved = true; }
    if (drag.kind === 'point') { const q = g.outline.flat().find(k => k.id === drag.id); drag.pt = q; const s = snapTo(p); hover = s; q.x = s.x; q.y = s.y; board(); }
    else if (drag.kind === 'cut') { const q = g.cuts.find(k => k.id === drag.id).pts[drag.i]; drag.pt = q; Object.assign(q, snapTo(p)); board(); }
    else if (drag.kind === 'box') { const s = snapTo(p); drag.box.x1 = s.x; drag.box.y1 = s.y; hover = s; board(); }
    else if (drag.kind === 'line') { hover = snapTo(p); board(); }
    else if (drag.kind === 'radius') {
      const c = drag.c, d = (p.x - drag.from.x) * c.inward.x + (p.y - drag.from.y) * c.inward.y;
      const r = largest(c.key, Math.max(0, Math.min(75, Math.round((c.r + d * 1.4) * 2) / 2))); g.radii[c.key] = r; sel = c.key; board(); say(`Radius ${r} mm`);
    }
  });
  const up = e => {
    if (!drag) return; const d = drag; drag = null;
    if (d.kind === 'box') {
      const b = d.box, r = { x0: Math.min(b.x0, b.x1), x1: Math.max(b.x0, b.x1), y0: Math.min(b.y0, b.y1), y1: Math.max(b.y0, b.y1) };
      if (r.x1 - r.x0 > .1 && r.y1 - r.y0 > .1) {
        const probe = JSON.parse(JSON.stringify(glyph())), out = Geo.box(probe, r, tool === 'add');
        if (!out.length) { draw(); say('That would remove the whole letter, so nothing was trimmed.'); return; }
        edit(g => { g.outline = Geo.box(g, r, tool === 'add'); });
      } else draw();
    } else if (d.kind === 'line') { if (d.moved && hover && Geo.dist(hover, draft) > .5) { const a = draft, b = hover; draft = null; addCut(a, b); } }
    else if (d.kind === 'radius' && !d.moved) {
      const c = d.c; sel = c.key;
      if (typeof c.stored === 'number') draw(); else { remember(); const g = project.glyphs[cur] || (project.glyphs[cur] = Geo.blank()); g.radii[c.key] = c.stored === 'l' ? 's' : 'l'; draw(); }
    } else draw();
  };
  bd.addEventListener('pointerup', up);
  bd.addEventListener('pointercancel', () => { drag = draft = null; draw(); });
  bd.addEventListener('pointerleave', () => { if (!drag && hover && !draft) { hover = null; board(); } });

  /* ---------- buttons and fields ---------- */
  const removePoint = () => edit(g => { g.outline = g.outline.map(o => o.filter(p => p.id !== sel)).filter(o => o.length > 2); if (!g.outline.length) g.outline = Geo.blank(g.width).outline.map(o => o.map(p => ({ ...p, id: g.n++ }))); sel = null; });
  const removeCut = () => edit(g => { g.cuts = g.cuts.filter(c => c.id !== sel); sel = null; });
  // the biggest radius up to v that still fits at this corner, next to its neighbours as they are now
  function largest(key, v) {
    const g = JSON.parse(JSON.stringify(glyph())); g.radii[key] = v;
    const c = Geo.build(g, project.set).corners.find(k => k.key === key); return c ? Math.min(v, Math.floor(c.r * 10 + 1e-6) / 10) : v;
  }
  const setR = v => { remember(); const g = project.glyphs[cur] || (project.glyphs[cur] = Geo.blank()); g.radii[sel] = v; draw(); };
  function flip(x) {
    const W = glyph().width, m = p => x ? { x: W - p.x, y: p.y } : { x: p.x, y: H - p.y };
    edit(g => { g.outline = g.outline.map(o => o.map(p => ({ ...p, ...m(p) }))); g.cuts.forEach(c => { c.pts = c.pts.map(m); }); }, m);
  }
  const attempt = async fn => { try { if (await fn() !== false) say('Your file is ready.'); } catch (e) { say(e.message || 'Something went wrong while making the file.'); } };
  const DO = {
    points() { tool = 'points'; sel = null; draw(); }, trim() { tool = 'trim'; sel = null; draw(); }, add() { tool = 'add'; sel = null; draw(); },
    draw() { cutTool = 'draw'; sel = null; draw(); }, move() { cutTool = 'move'; draft = null; draw(); }, free() { free = !free; draw(); },
    delpoint: removePoint, delcut: removeCut, next() { go(step + 1); },
    r0() { setR(0); }, rs() { setR('s'); }, rl() { setR('l'); }, rmax() { setR(largest(sel, 75)); },
    alls() { all('s'); }, alll() { all('l'); }, flipx() { flip(true); }, flipy() { flip(false); },
    reset() { sel = null; remember(); project.glyphs[cur] = Geo.blank(); step = 1; draw(); },
    remove() { if (!project.glyphs[cur]) return; remember(); delete project.glyphs[cur]; sel = null; step = 1; draw(); say('Letter deleted. Undo brings it back.'); },
    svg() { attempt(() => Out.save(`${Out.slug(project.name)}-${Out.fileName(cur)}.svg`, Out.letterSVG(glyph(), project.set), 'image/svg+xml')); },
    png() { attempt(async () => Out.save(`${Out.slug(project.name)}-${Out.fileName(cur)}.png`, await Out.letterPNG(glyph(), project.set))); }
  };
  function all(v) { remember(); const g = project.glyphs[cur] || (project.glyphs[cur] = Geo.blank()); for (const c of Geo.build(g, project.set).corners) if (!c.cap) g.radii[c.key] = v; sel = null; draw(); }
  $('panel').addEventListener('click', e => {
    const b = e.target.closest('[data-do]'); if (!b) return; const k = b.dataset.do;
    if (/^grid/.test(k)) { const d = +k.slice(4), a = project.set.grids; project.set.grids = a.includes(d) ? a.filter(x => x !== d) : [...a, d]; draw(); } else DO[k]();
  });
  $('panel').addEventListener('input', e => { if (e.target.id === 'n-rr') { const g = project.glyphs[cur] || (project.glyphs[cur] = Geo.blank()); if (!drag) { remember(); drag = { kind: 'slider' }; } g.radii[sel] = +e.target.value; board(); say(`Radius ${e.target.value} mm`); } });
  $('panel').addEventListener('change', e => {
    const k = e.target.dataset.set, raw = e.target.value, v = +raw; if (!k) return;
    if (k === 'copy') { if (!raw) return; remember(); project.glyphs[cur] = JSON.parse(JSON.stringify(project.glyphs[raw])); sel = null; draw(); return; }
    if (e.target.id === 'n-rr') { drag = null; draw(); return; }
    if (k === 'caps') { remember(); project.set.caps = raw; draw(); return; }
    if (raw === '' || !Number.isFinite(v)) { draw(); return; }
    const c = num(v, +e.target.min, +e.target.max, 0);
    if (k in project.set) { remember(); project.set[k] = c; draw(); }
    else if (k === 'r') setR(c);
    else if (k === 'width') edit(g => { const old = g.width; g.width = c; for (const p of [...g.outline.flat(), ...g.cuts.flatMap(q => q.pts)]) if (Math.abs(p.x - old) < .02 || p.x > c) p.x = c; });
    else if (k[0] === 'p') edit(g => { g.outline.flat().find(p => p.id === sel)[k[1]] = c; });
    else if (k === 'cw') edit(g => { g.cuts.find(q => q.id === sel).w = c; });
    else if (k[0] === 'c') edit(g => { g.cuts.find(q => q.id === sel).pts[+k.slice(2)][k[1]] = c; });
  });
  $('steps').addEventListener('click', e => { const b = e.target.closest('[data-step]'); if (b) go(+b.dataset.step); });
  $('tray').addEventListener('click', e => { const b = e.target.closest('[data-ch]'); if (b) pick(b.dataset.ch); });
  $('tray').addEventListener('submit', e => { e.preventDefault(); const c = [...$('addchar').value.trim()][0]; if (c) { $('addchar').value = ''; pick(c); } });
  $('words').addEventListener('click', e => { const b = e.target.closest('[data-ch]'); if (b) pick(b.dataset.ch); });
  $('text').addEventListener('input', e => { project.text = e.target.value.slice(0, 400); words(); store(); });
  $('fname').addEventListener('input', e => { project.name = e.target.value; store(); });
  $('undo').onclick = () => travel(undo, redo); $('redo').onclick = () => travel(redo, undo);
  const needs = () => { if (Object.keys(project.glyphs).length) return true; say('Draw at least one letter first.'); return false; };
  $('otf').onclick = () => needs() && attempt(() => Out.save(Out.slug(project.name) + '-Regular.otf', new Blob([Out.font(project)], { type: 'font/otf' })));
  $('zip').onclick = () => needs() && attempt(() => Out.save(Out.slug(project.name) + '.zip', Out.pack(project)));
  $('wordsvg').onclick = () => attempt(() => Out.save(Out.slug(project.name) + '-words.svg', Out.wordSVG(project.text, project), 'image/svg+xml'));
  $('saveproj').onclick = () => attempt(() => Out.save(Out.slug(project.name) + '.json', JSON.stringify(project), 'application/json'));
  $('open').onclick = () => $('file').click();
  $('file').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { const p = clean(JSON.parse(await f.text())); remember(); project = p; cur = Object.keys(p.glyphs)[0] || 'A'; sel = draft = null; draw(); say('Project opened.'); } catch (x) { say('This file is not a project saved from this tool.'); }
  };
  $('new').onclick = () => { $('asktext').textContent = 'Start a new, empty font? The letters you have now are removed. Save the project first if you want to keep them.'; $('ask').showModal(); };
  $('askno').onclick = () => $('ask').close();
  $('askyes').onclick = () => { $('ask').close(); remember(); project = fresh(); cur = 'A'; step = 1; sel = draft = null; draw(); };
  addEventListener('keydown', e => {
    if (e.target.closest('input,textarea,select')) return; const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? travel(redo, undo) : travel(undo, redo); }
    else if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); travel(redo, undo); }
    else if (k === 'escape') { draft = sel = null; draw(); }
    else if ((k === 'delete' || k === 'backspace') && sel !== null) { if (step === 1) removePoint(); else if (step === 2) removeCut(); }
  });

  function start(kept) {
    let p = kept && kept.project; if (!p) try { p = JSON.parse(localStorage.getItem(KEY)); } catch (e) {}
    try { project = clean(p); } catch (e) { project = starter(); }
    if (['JOY', 'GREY ONYX'].some(w => project.text === 'QUICK BLOCK\nMAZE OF ' + w)) project.text = STARTER.text;   // earlier sample sentences
    // once per browser: work saved under an earlier default name gets the current default
    try {
      const old = localStorage.getItem(KEY + '-renamed') ? ['OPENFONT-CUSTOM'] : ['Cover', 'Block Font', 'My Font', 'OPENFONT-CUSTOM'];
      if (localStorage.getItem(KEY + '-renamed') !== '2') { localStorage.setItem(KEY + '-renamed', '2'); if (old.includes(project.name)) project.name = fresh().name; }
    } catch (e) {}
    if (kept && kept.cur) { cur = kept.cur; step = kept.step; } else if (!project.glyphs[cur]) cur = Object.keys(project.glyphs)[0] || 'A';
    draw();
  }
  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => ({ project, cur, step }));
  if (hot && hot.ready) hot.ready(start); else start(hot && hot.data);
}
