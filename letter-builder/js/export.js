/* Files: SVG, PNG, OpenType font, zip package. */
const Out = (() => {
  const U = 20, UPM = 2000;   // 20 font units per mm, so a 75 mm block is 0.75 em high
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const fileName = ch => /[A-Z0-9]/.test(ch) ? ch : /[a-z]/.test(ch) ? 'lower-' + ch : 'u' + ch.codePointAt(0).toString(16).padStart(4, '0');
  const svg = (w, h, d) => `<svg xmlns="http://www.w3.org/2000/svg" width="${+w.toFixed(3)}mm" height="${+h.toFixed(3)}mm" viewBox="0 0 ${+w.toFixed(3)} ${+h.toFixed(3)}"><path d="${d}"/></svg>\n`;
  const letterSVG = (g, set) => svg(g.width, Geo.H, Geo.svgPath(Geo.commands(Geo.build(g, set))));

  // place text on the block grid, one row per line
  function layout(text, project) {
    const { set, glyphs } = project, items = []; let W = 0, y = 0;
    for (const line of text.split('\n')) {
      let x = 0;
      for (const ch of line) {
        if (ch === ' ') { x += set.space + set.gap; continue; }
        const k = find(glyphs, ch), g = glyphs[k], w = g ? g.width : 75;
        items.push({ ch, key: k, g, x, y, w }); x += w + set.gap;
      }
      W = Math.max(W, x - set.gap); y += Geo.H + set.gap;
    }
    return { items, w: Math.max(W, 1), h: Math.max(y - set.gap, 1) };
  }
  const find = (glyphs, ch) => glyphs[ch] ? ch : glyphs[ch.toUpperCase()] ? ch.toUpperCase() : glyphs[ch.toLowerCase()] ? ch.toLowerCase() : ch;
  function wordSVG(text, project) {
    const L = layout(text, project);
    return svg(L.w, L.h, L.items.filter(i => i.g).map(i => Geo.svgPath(Geo.commands(Geo.build(i.g, project.set)), i.x, i.y)).join(''));
  }
  function letterPNG(g, set, px = 2000) {
    const c = document.createElement('canvas'), k = px / Geo.H; c.width = Math.round(g.width * k); c.height = px;
    const x = c.getContext('2d'); x.scale(k, k); x.fill(new Path2D(Geo.svgPath(Geo.commands(Geo.build(g, set)))));
    return new Promise(r => c.toBlob(r, 'image/png'));
  }

  function font(project) {
    const { set, glyphs } = project, pad = set.gap / 2;
    const toPath = g => {
      const p = new opentype.Path(), X = v => Math.round((v + pad) * U), Y = v => Math.round((Geo.H - v) * U);
      for (const c of Geo.commands(Geo.build(g, set), true, true)) {
        if (c[0] === 'M') p.moveTo(X(c[1]), Y(c[2])); else if (c[0] === 'L') p.lineTo(X(c[1]), Y(c[2]));
        else if (c[0] === 'C') p.curveTo(X(c[1]), Y(c[2]), X(c[3]), Y(c[4]), X(c[5]), Y(c[6])); else p.close();
      }
      return p;
    };
    const adv = w => Math.round((w + set.gap) * U), empty = Geo.blank(); empty.cuts = [];
    const list = [new opentype.Glyph({ name: '.notdef', advanceWidth: adv(75), path: toPath(empty) }),
      new opentype.Glyph({ name: 'space', unicode: 32, advanceWidth: adv(set.space), path: new opentype.Path() })];
    for (const ch of Object.keys(glyphs).sort((a, b) => a.codePointAt(0) - b.codePointAt(0))) {
      const codes = [ch.codePointAt(0)];   // one drawing serves both cases until the other case is drawn too
      for (const o of [ch.toLowerCase(), ch.toUpperCase()]) if (o !== ch && [...o].length === 1 && !glyphs[o]) codes.push(o.codePointAt(0));
      const gl = new opentype.Glyph({ name: /[A-Za-z]/.test(ch) ? ch : 'uni' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0'), unicode: codes[0], advanceWidth: adv(glyphs[ch].width), path: toPath(glyphs[ch]) });
      gl.unicodes = codes; list.push(gl);
    }
    const f = new opentype.Font({ familyName: project.name || 'openfont_custom', styleName: 'Regular', unitsPerEm: UPM, ascender: Math.round((Geo.H + pad) * U), descender: Math.min(-1, -Math.round(pad * U)), glyphs: list });
    return f.toArrayBuffer();
  }
  const lineHeight = set => +((Geo.H + set.gap) * U / UPM).toFixed(4);

  // plain zip without compression
  const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = b => { let c = ~0; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  function zip(files) {
    const enc = new TextEncoder(), parts = [], dir = []; let at = 0;
    const d = new Date(), time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, day = (d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate();
    const rec = (sig, f) => { const b = new DataView(new ArrayBuffer(f.reduce((s, x) => s + x[0], 4))); b.setUint32(0, sig, true); let o = 4; for (const [n, v] of f) { n === 2 ? b.setUint16(o, v, true) : b.setUint32(o, v, true); o += n; } return new Uint8Array(b.buffer); };
    for (const [name, data] of files) {
      const nm = enc.encode(name), b = typeof data === 'string' ? enc.encode(data) : new Uint8Array(data), c = crc(b);
      const common = [[2, 20], [2, 0x800], [2, 0], [2, time], [2, day], [4, c], [4, b.length], [4, b.length], [2, nm.length], [2, 0]];
      const head = rec(0x04034b50, common); parts.push(head, nm, b);
      dir.push(rec(0x02014b50, [[2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, at]]), nm); at += head.length + nm.length + b.length;
    }
    const size = dir.reduce((s, x) => s + x.length, 0);
    return new Blob([...parts, ...dir, rec(0x06054b50, [[2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, at], [2, 0]])], { type: 'application/zip' });
  }
  const slug = s => (s || 'openfont_custom').replace(/[^\p{L}\p{N}_]+/gu, '-').replace(/^-|-$/g, '') || 'openfont_custom';
  function pack(project) {
    const n = slug(project.name), fam = (project.name || 'openfont_custom').replace(/["\\\n<]/g, '');
    return zip([[`${n}/${n}-Regular.otf`, font(project)],
      [`${n}/${n}.css`, `@font-face {\n  font-family: "${fam}";\n  src: url("${n}-Regular.otf") format("opentype");\n}\n\n/* This line height leaves ${project.set.gap} mm (at 75 mm blocks) between rows, the same as between letters. */\n.block-type {\n  font-family: "${fam}";\n  line-height: ${lineHeight(project.set)};\n}\n`],
      [`${n}/project.json`, JSON.stringify(project)],
      ...Object.keys(project.glyphs).map(ch => [`${n}/svg/${fileName(ch)}.svg`, letterSVG(project.glyphs[ch], project.set)])]);
  }

  // on your own site this is a normal browser download; inside Claude it goes through Claude's download prompt
  async function save(name, data, type) {
    if (window.claude && window.claude.use) {
      const d = await window.claude.use('downloads'); if (!d) throw new Error('Downloads are not available in this view.');
      try { await d.save({ filename: name, data }); return true; } catch (e) { if (e.code === 'declined') return false; throw new Error('The file could not be saved here.'); }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type })); a.download = name;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); return true;
  }
  return { esc, fileName, letterSVG, letterPNG, wordSVG, layout, find, font, pack, save, slug };
})();
