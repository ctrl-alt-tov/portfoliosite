/* Geometry engine. No user interface in here.
   All sizes are millimetres; x runs right, y runs down, (0,0) is the block's top left.

   A letter is:
     width    block width (75 for a square)
     outline  [ [ {id,x,y}, ... ], ... ]            straight-sided shapes, before rounding
     cuts     [ {id, pts:[{x,y},...], w?}, ... ]    incisions as centre lines
     radii    { cornerKey: 's' | 'l' | number }     s/l = the font's small/large radius
   build() subtracts the incisions from the outline, finds every corner of what is left,
   and gives each corner a radius that fits. */
const Geo = (() => {
  const H = 75, SC = 1e4, C = ClipperLib;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const unit = (a, b) => { const d = dist(a, b) || 1; return { x: (b.x - a.x) / d, y: (b.y - a.y) / d }; };
  const cross = (u, v) => u.x * v.y - u.y * v.x, dot = (u, v) => u.x * v.x + u.y * v.y;
  const segDist = (p, a, b) => {
    const L = dist(a, b); if (L < 1e-9) return dist(p, a);
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (L * L)));
    return dist(p, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
  };
  const toC = path => path.map(p => ({ X: Math.round(p.x * SC), Y: Math.round(p.y * SC) }));
  const fromC = path => path.map(p => ({ x: p.X / SC, y: p.Y / SC }));

  function clip(op, subject, clips, fillS = C.PolyFillType.pftEvenOdd) {
    const c = new C.Clipper(), out = [];
    c.AddPaths(subject, C.PolyType.ptSubject, true);
    if (clips.length) c.AddPaths(clips, C.PolyType.ptClip, true);
    c.Execute(op, out, fillS, C.PolyFillType.pftNonZero);
    return out;
  }

  // drop doubled points and points in the middle of a straight side
  function tidy(path) {
    let p = path.slice(), again = true;
    while (again && p.length > 2) {
      again = false;
      for (let i = 0; i < p.length; i++) {
        const a = p[(i + p.length - 1) % p.length], b = p[i], c = p[(i + 1) % p.length];
        if (dist(a, b) < .02 || segDist(b, a, c) < .003 || (Math.abs(cross(unit(a, b), unit(b, c))) < 1e-4)) {
          p.splice(i, 1); again = true; break;
        }
      }
    }
    return p.length > 2 ? p : [];
  }

  // incision centre line -> straight-sided strip, plus the name of each of its sides
  function strip(cut, w, edges, others) {
    const P = cut.pts.filter((p, i, a) => !i || dist(p, a[i - 1]) > .05).map(p => ({ x: p.x, y: p.y }));
    if (P.length < 2) return null;
    const n = P.length, h = w / 2;
    // run past the grid point by half a width, further when the line has to break through a side
    // a line that branches off the middle of another one stops at its centre, so the fork stays clean
    const branch = q => others.some(o => dist(q, o.pts[0]) > .05 && dist(q, o.pts[o.pts.length - 1]) > .05 && o.pts.some((a, i) => i && segDist(q, o.pts[i - 1], a) < .03));
    const ext = q => branch(q) ? 0 : edges.some(e => segDist(q, e.a, e.b) < .03) ? w * 1.5 : h;
    const u0 = unit(P[1], P[0]), u1 = unit(P[n - 2], P[n - 1]), e0 = ext(P[0]), e1 = ext(P[n - 1]);
    P[0] = { x: P[0].x + u0.x * e0, y: P[0].y + u0.y * e0 };
    P[n - 1] = { x: P[n - 1].x + u1.x * e1, y: P[n - 1].y + u1.y * e1 };
    const L = [], R = [];
    for (let i = 0; i < n; i++) {
      const d0 = i ? unit(P[i - 1], P[i]) : unit(P[0], P[1]), d1 = i < n - 1 ? unit(P[i], P[i + 1]) : d0;
      let m = { x: -(d0.y + d1.y), y: d0.x + d1.x }; const l = Math.hypot(m.x, m.y) || 1; m = { x: m.x / l, y: m.y / l };
      const k = h / Math.max(.25, m.x * -d0.y + m.y * d0.x);
      L.push({ x: P[i].x + m.x * k, y: P[i].y + m.y * k }); R.push({ x: P[i].x - m.x * k, y: P[i].y - m.y * k });
    }
    const src = [], id = 'c' + cut.id;
    for (let i = 0; i < n - 1; i++) src.push({ id: `${id}.${i}L`, a: L[i], b: L[i + 1] }, { id: `${id}.${i}R`, a: R[i], b: R[i + 1] });
    src.push({ id: id + '.cap0', a: L[0], b: R[0] }, { id: id + '.cap1', a: L[n - 1], b: R[n - 1] });
    let path = toC([...L, ...R.reverse()]); if (!C.Clipper.Orientation(path)) path.reverse();
    return { path, src };
  }

  function build(g, set) {
    const edges = [];
    g.outline.forEach(o => o.forEach((p, i) => edges.push({ id: 'o' + p.id, a: p, b: o[(i + 1) % o.length] })));
    const strips = g.cuts.map(c => strip(c, c.w || set.w, edges, g.cuts.filter(o => o !== c))).filter(Boolean);
    const src = [...edges, ...strips.flatMap(s => s.src)];
    let paths = clip(C.ClipType.ctUnion, g.outline.map(toC), []);
    if (strips.length) paths = clip(C.ClipType.ctDifference, paths, strips.map(s => s.path));

    // which outline side or incision side does this bit of edge come from?
    const name = (p, d, L) => {
      const s = Math.min(.05, L / 3), q = { x: p.x + d.x * s, y: p.y + d.y * s };
      let best = null, bd = .01;
      for (const e of src) if (Math.abs(cross(unit(e.a, e.b), d)) < .02) { const k = segDist(q, e.a, e.b); if (k < bd - 1e-4) { bd = k; best = e.id; } }
      return best || 'x';
    };
    const contours = paths.map(fromC).map(tidy).filter(p => p.length > 2 && Math.abs(area(p)) > .05).map(p => {
      const n = p.length;
      return p.map((pt, i) => {
        const a = p[(i + n - 1) % n], b = p[(i + 1) % n], din = unit(a, pt), dout = unit(pt, b);
        const idIn = name(pt, { x: -din.x, y: -din.y }, dist(a, pt)), idOut = name(pt, dout, dist(pt, b));
        const turn = Math.atan2(cross(din, dout), dot(din, dout));   // >0 convex: clipper gives outer shapes a positive area
        const cap = /cap/.test(idIn + idOut) && idIn[0] === 'c' && idOut[0] === 'c' && idIn.split('.')[0] === idOut.split('.')[0];
        const bend = !cap && idIn[0] === 'c' && idIn.split('.')[0] === idOut.split('.')[0];
        const inw = { x: dout.x - din.x, y: dout.y - din.y }, il = Math.hypot(inw.x, inw.y) || 1;
        const s = turn > 0 ? 1 : -1;
        return { x: pt.x, y: pt.y, din, dout, len: dist(pt, b), idIn, idOut, key: [idIn, idOut].sort().join('|'),
          turn, convex: turn > 0, cap, bend, inward: { x: s * inw.x / il, y: s * inw.y / il } };
      });
    });
    const corners = contours.flat();

    // wanted radius
    const val = v => v === 's' ? set.s : v === 'l' ? set.l : v;
    for (const c of corners) {
      const st = g.radii[c.key]; c.stored = st;
      const cw = (g.cuts.find(k => c.idIn.split('.')[0] === 'c' + k.id) || {}).w || set.w;
      if (c.cap) { c.want = set.caps === 'round' ? cw / 2 : 0; c.hard = true; continue; }
      if (c.bend && !c.convex) { c.linked = true; c.cw = cw; continue; }
      c.want = val(st === undefined ? 's' : st); c.hard = typeof st === 'number';
    }
    for (const c of corners) if (c.linked) {   // outside of a bend follows the inside, so the incision keeps its width
      const flip = s => s.replace(/[LR]$/, m => m === 'L' ? 'R' : 'L'), k = [flip(c.idIn), flip(c.idOut)].sort().join('|');
      const mate = corners.find(m => m.key === k); const r = mate ? mate.want : 0;
      c.want = r > 0 ? r + c.cw : (set.caps === 'round' ? c.cw / 2 : 0); c.hard = false;
    }
    contours.forEach(fit);
    return { contours, corners, width: g.width };
  }

  /* Make neighbouring radii share a side that is too short for both.
     The smaller one keeps its size as long as it needs no more than half, and the larger
     takes the rest. When both need more than half, one set by hand wins from a preset one. */
  function fit(cs) {
    const n = cs.length;
    for (const c of cs) { c.k = Math.tan(Math.abs(c.turn) / 2); c.t = c.want * c.k; }
    for (let pass = 0; pass < 30; pass++) {
      let changed = false;
      for (let i = 0; i < n; i++) {
        const a = cs[i], b = cs[(i + 1) % n], L = a.len; if (a.t + b.t <= L + 1e-6) continue;
        let ta, tb;
        if (a.t <= L / 2) { ta = a.t; tb = L - ta; } else if (b.t <= L / 2) { tb = b.t; ta = L - tb; }
        else if (a.hard !== b.hard) { if (a.hard) { ta = Math.min(a.t, L); tb = L - ta; } else { tb = Math.min(b.t, L); ta = L - tb; } }
        else ta = tb = L / 2;
        a.t = Math.min(a.t, ta); b.t = Math.min(b.t, tb); changed = true;
      }
      if (!changed) break;
    }
    for (const c of cs) { c.r = c.k > 1e-6 ? c.t / c.k : 0; c.fitted = c.r < c.want - .05; }
  }

  const area = p => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a.x * b.y - b.x * a.y; }, 0) / 2;

  // drawing commands with true curves; round=false gives the straight-sided shape
  function commands(shape, round = true, reverse = false) {
    const out = [];
    for (const con of shape.contours) {
      let first = true;
      const cs = reverse ? con.slice().reverse() : con;
      for (const c of cs) {
        const t = round ? c.t : 0;
        let A = { x: c.x - c.din.x * t, y: c.y - c.din.y * t }, B = { x: c.x + c.dout.x * t, y: c.y + c.dout.y * t };
        let da = c.din, db = { x: -c.dout.x, y: -c.dout.y };
        if (reverse) { [A, B] = [B, A]; [da, db] = [db, da]; }
        out.push([first ? 'M' : 'L', A.x, A.y]); first = false;
        if (t > 1e-4) {
          const h = 4 / 3 * Math.tan(Math.abs(c.turn) / 4) * c.r;
          out.push(['C', A.x + da.x * h, A.y + da.y * h, B.x + db.x * h, B.y + db.y * h, B.x, B.y]);
        }
      }
      out.push(['Z']);
    }
    return out;
  }
  const n3 = v => +v.toFixed(3);
  const svgPath = (cmds, dx = 0, dy = 0) => cmds.map(c => c[0] + c.slice(1).map((v, i) => n3(v + (i % 2 ? dy : dx))).join(' ')).join('');

  // cut a rectangle out of the outline, or add one; points that stay put keep their id
  function box(g, r, add) {
    const rect = toC([{ x: r.x0, y: r.y0 }, { x: r.x1, y: r.y0 }, { x: r.x1, y: r.y1 }, { x: r.x0, y: r.y1 }]);
    const res = clip(add ? C.ClipType.ctUnion : C.ClipType.ctDifference, clip(C.ClipType.ctUnion, g.outline.map(toC), []), [rect]).map(fromC).map(tidy).filter(p => p.length);
    const old = g.outline.flat();
    return res.map(p => p.map(q => { const o = old.find(v => dist(v, q) < .01); return { id: o ? o.id : g.n++, x: +q.x.toFixed(4), y: +q.y.toFixed(4) }; }));
  }

  const blank = (width = 75) => ({ width, n: 5, outline: [[{ id: 1, x: 0, y: 0 }, { id: 2, x: width, y: 0 }, { id: 3, x: width, y: H }, { id: 4, x: 0, y: H }]], cuts: [], radii: {} });
  return { H, build, commands, svgPath, box, blank, dist, segDist };
})();
