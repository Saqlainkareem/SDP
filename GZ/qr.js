/* GZVELVET Zero-Dependency QR Code Engine (Model 2, Byte Mode, EC Level M, V1-V10) + EMVCo PKR Till QR Builder */
const GZQR = (() => {
  const EC_TABLE = [
    null,
    [[1,16,10]],
    [[1,28,16]],
    [[1,44,26]],
    [[2,32,18]],
    [[2,43,24]],
    [[4,27,16]],
    [[4,31,18]],
    [[2,38,22],[2,39,22]],
    [[3,36,22],[2,37,22]],
    [[4,43,26],[1,44,26]]
  ];
  const ALIGN = [[],[],[6,18],[6,22],[6,26],[6,30],[6,34],[6,22,38],[6,24,42],[6,26,46],[6,28,50]];
  const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x = (x << 1) ^ (x & 128 ? 0x11d : 0); }
  const mul = (a, b) => (a && b) ? EXP[LOG[a] + LOG[b]] : 0;

  function rsGen(deg) {
    let p = [1];
    for (let i = 0; i < deg; i++) {
      const q = [1, EXP[i]], r = new Array(p.length + 1).fill(0);
      for (let a = 0; a < p.length; a++) for (let b = 0; b < 2; b++) r[a + b] ^= mul(p[a], q[b]);
      p = r;
    }
    return p;
  }
  function rsEncode(data, ecLen) {
    const gen = rsGen(ecLen), res = new Uint8Array(data.length + ecLen);
    res.set(data);
    for (let i = 0; i < data.length; i++) {
      const f = res[i];
      if (!f) continue;
      for (let j = 0; j < gen.length; j++) res[i + j] ^= mul(gen[j], f);
    }
    return res.slice(data.length);
  }

  function makeBytes(text) {
    const bytes = new TextEncoder().encode(String(text || ''));
    let ver = 1;
    for (; ver <= 10; ver++) {
      const cap = EC_TABLE[ver].reduce((s, [c, d]) => s + c * d, 0);
      const headerBits = 4 + (ver < 10 ? 8 : 16);
      if (headerBits + bytes.length * 8 <= cap * 8) break;
    }
    if (ver > 10) throw new Error('QR payload too long');
    const blocksSpec = EC_TABLE[ver];
    const totalData = blocksSpec.reduce((s, [c, d]) => s + c * d, 0);
    const bits = [];
    const pushBits = (v, len) => { for (let i = len - 1; i >= 0; i--) bits.push((v >> i) & 1); };
    pushBits(4, 4);
    pushBits(bytes.length, ver < 10 ? 8 : 16);
    for (const b of bytes) pushBits(b, 8);
    if (bits.length + 4 <= totalData * 8) pushBits(0, 4);
    while (bits.length % 8) bits.push(0);
    const dataBytes = [];
    for (let i = 0; i < bits.length; i += 8) {
      let v = 0;
      for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      dataBytes.push(v);
    }
    let pad = 0;
    while (dataBytes.length < totalData) dataBytes.push((pad++ & 1) ? 0x11 : 0xec);

    const dataBlocks = [], ecBlocks = [];
    let pos = 0;
    for (const [cnt, dLen, eLen] of blocksSpec) {
      for (let i = 0; i < cnt; i++) {
        const blk = dataBytes.slice(pos, pos + dLen);
        pos += dLen;
        dataBlocks.push(blk);
        ecBlocks.push(rsEncode(blk, eLen));
      }
    }
    const out = [];
    const maxD = Math.max(...dataBlocks.map(b => b.length));
    for (let i = 0; i < maxD; i++) for (const b of dataBlocks) if (i < b.length) out.push(b[i]);
    const maxE = Math.max(...ecBlocks.map(b => b.length));
    for (let i = 0; i < maxE; i++) for (const b of ecBlocks) if (i < b.length) out.push(b[i]);
    return { ver, codewords: out };
  }

  function buildMatrix(text) {
    const { ver, codewords } = makeBytes(text);
    const size = ver * 4 + 17;
    const mat = Array.from({ length: size }, () => new Int8Array(size));
    const fixed = Array.from({ length: size }, () => new Uint8Array(size));
    const set = (r, c, dark, isFixed = true) => {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      mat[r][c] = dark ? 1 : -1;
      if (isFixed) fixed[r][c] = 1;
    };
    const finder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr, c = c0 + dc;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const in7 = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark = in7 && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        set(r, c, dark);
      }
    };
    finder(0, 0); finder(0, size - 7); finder(size - 7, 0);
    for (let i = 8; i < size - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    const al = ALIGN[ver];
    for (const r of al) for (const c of al) {
      if ((r <= 8 && c <= 8) || (r <= 8 && c >= size - 8) || (r >= size - 8 && c <= 8)) continue;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
        set(r + dr, c + dc, Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0));
      }
    }
    set(size - 8, 8, true);
    for (let i = 0; i < 9; i++) { if (!fixed[8][i]) fixed[8][i] = 1; if (!fixed[i][8]) fixed[i][8] = 1; }
    for (let i = 0; i < 8; i++) { fixed[8][size - 1 - i] = 1; fixed[size - 1 - i][8] = 1; }
    if (ver >= 7) {
      for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { fixed[i][size - 11 + j] = 1; fixed[size - 11 + j][i] = 1; }
    }

    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      const up = ((size - 1 - right) >> 1) % 2 === 0;
      for (let step = 0; step < size; step++) {
        const r = up ? size - 1 - step : step;
        for (let k = 0; k < 2; k++) {
          const c = right - k;
          if (fixed[r][c]) continue;
          let bit = 0;
          if (bitIdx < totalBits) {
            bit = (codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1;
            bitIdx++;
          }
          mat[r][c] = bit ? 1 : -1;
        }
      }
    }

    const maskFn = [
      (r, c) => (r + c) % 2 === 0,
      (r, c) => r % 2 === 0,
      (r, c) => c % 3 === 0,
      (r, c) => (r + c) % 3 === 0,
      (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
      (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
      (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    ];

    function applyFormat(grid, mask) {
      let data = (0 << 3) | mask;
      let rem = data << 10;
      for (let i = 4; i >= 0; i--) if ((rem >> (i + 10)) & 1) rem ^= 0x537 << i;
      const fmt = ((data << 10) | rem) ^ 0x5412;
      const bit = k => ((fmt >> k) & 1) ? 1 : -1;
      for (let i = 0; i < 6; i++) { grid[8][i] = bit(14 - i); grid[size - 1 - i][8] = bit(14 - i); }
      grid[8][7] = bit(8); grid[size - 7][8] = bit(8);
      grid[8][8] = bit(7); grid[8][size - 8] = bit(7);
      grid[7][8] = bit(6); grid[8][size - 7] = bit(6);
      for (let i = 0; i < 6; i++) { grid[5 - i][8] = bit(5 - i); grid[8][size - 6 + i] = bit(5 - i); }
      if (ver >= 7) {
        let v = ver << 12;
        for (let i = 5; i >= 0; i--) if ((v >> (i + 12)) & 1) v ^= 0x1f25 << i;
        const vb = (ver << 12) | v;
        for (let i = 0; i < 18; i++) {
          const b = ((vb >> i) & 1) ? 1 : -1;
          grid[Math.floor(i / 3)][size - 11 + (i % 3)] = b;
          grid[size - 11 + (i % 3)][Math.floor(i / 3)] = b;
        }
      }
    }

    function penalty(grid) {
      let p = 0, dark = 0;
      for (let r = 0; r < size; r++) {
        let rc = 1, cc = 1;
        for (let c = 0; c < size; c++) {
          if (grid[r][c] > 0) dark++;
          if (c > 0) {
            if (grid[r][c] === grid[r][c - 1]) rc++; else { if (rc >= 5) p += 3 + (rc - 5); rc = 1; }
            if (grid[c][r] === grid[c - 1][r]) cc++; else { if (cc >= 5) p += 3 + (cc - 5); cc = 1; }
          }
          if (r < size - 1 && c < size - 1) {
            const s = grid[r][c] + grid[r + 1][c] + grid[r][c + 1] + grid[r + 1][c + 1];
            if (s === 4 || s === -4) p += 3;
          }
        }
        if (rc >= 5) p += 3 + (rc - 5);
        if (cc >= 5) p += 3 + (cc - 5);
      }
      const p1 = [1,-1,1,1,1,-1,1,-1,-1,-1,-1], p2 = [-1,-1,-1,-1,1,-1,1,1,1,-1,1];
      for (let r = 0; r < size; r++) for (let c = 0; c <= size - 11; c++) {
        let h1 = 1, h2 = 1, v1 = 1, v2 = 1;
        for (let k = 0; k < 11; k++) {
          if (grid[r][c + k] !== p1[k]) h1 = 0; if (grid[r][c + k] !== p2[k]) h2 = 0;
          if (grid[c + k][r] !== p1[k]) v1 = 0; if (grid[c + k][r] !== p2[k]) v2 = 0;
        }
        if (h1 || h2) p += 40;
        if (v1 || v2) p += 40;
      }
      const pct = Math.abs((dark * 100) / (size * size) - 50);
      p += Math.floor(pct / 5) * 10;
      return p;
    }

    let bestGrid = null, bestScore = Infinity;
    for (let m = 0; m < 8; m++) {
      const g = mat.map(row => new Int8Array(row));
      for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
        if (!fixed[r][c] && maskFn[m](r, c)) g[r][c] = -g[r][c];
      }
      applyFormat(g, m);
      const sc = penalty(g);
      if (sc < bestScore) { bestScore = sc; bestGrid = g; }
    }
    return bestGrid;
  }

  function toSvg(text, px = 210) {
    const g = buildMatrix(text), n = g.length, q = 3, tot = n + q * 2;
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (g[r][c] > 0) d += `M${c + q},${r + q}h1v1h-1z`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${tot} ${tot}" width="${px}" height="${px}" shape-rendering="crispEdges"><rect width="${tot}" height="${tot}" fill="#fff"/><path d="${d}" fill="#1F1B1D"/></svg>`;
  }

  function toPngDataUrl(text, scale = 8) {
    const g = buildMatrix(text), n = g.length, q = 4, tot = (n + q * 2) * scale;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = tot;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, tot, tot);
    ctx.fillStyle = '#1F1B1D';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      if (g[r][c] > 0) ctx.fillRect((c + q) * scale, (r + q) * scale, scale, scale);
    }
    return canvas.toDataURL('image/png');
  }

  function crc16(str) {
    let crc = 0xFFFF;
    for (let i = 0; i < str.length; i++) {
      crc ^= str.charCodeAt(i) << 8;
      for (let j = 0; j < 8; j++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF;
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
  }

  const tlv = (tag, val) => `${tag}${String(val.length).padStart(2, '0')}${val}`;

  function buildEmvPayload({ tillId = '', label = 'GZVELVET', title = 'GZVELVET Store', rawBase = '', amount = 0, orderRef = '' }) {
    const amtStr = amount > 0 ? Number(amount).toFixed(2) : '';
    const base = String(rawBase || '').trim();
    if (base.startsWith('000201')) {
      const tags = [];
      let i = 0;
      while (i + 4 <= base.length) {
        const tag = base.slice(i, i + 2), len = parseInt(base.slice(i + 2, i + 4), 10);
        if (isNaN(len) || i + 4 + len > base.length) break;
        const val = base.slice(i + 4, i + 4 + len);
        if (tag !== '63') tags.push([tag, val]);
        i += 4 + len;
      }
      const upsert = (t, v) => {
        const idx = tags.findIndex(x => x[0] === t);
        if (idx >= 0) tags[idx][1] = v; else tags.push([t, v]);
      };
      if (amtStr) { upsert('01', '12'); upsert('53', '586'); upsert('54', amtStr); }
      const body = tags.sort((a, b) => a[0].localeCompare(b[0])).map(([t, v]) => tlv(t, v)).join('') + '6304';
      return body + crc16(body);
    }
    const cleanTill = String(tillId || '').trim();
    const mai = tlv('00', 'PK.GZVELVET') + tlv('01', cleanTill) + (label ? tlv('02', String(label).slice(0, 25)) : '');
    const add = (orderRef ? tlv('01', String(orderRef).slice(0, 20)) : '') + tlv('05', ('TILL-' + cleanTill).slice(0, 25));
    const parts = [
      tlv('00', '01'),
      tlv('01', amtStr ? '12' : '11'),
      tlv('26', mai),
      tlv('52', '5999'),
      tlv('53', '586'),
      amtStr ? tlv('54', amtStr) : '',
      tlv('58', 'PK'),
      tlv('59', String(title || 'GZVELVET Store').slice(0, 25)),
      tlv('60', 'Lahore'),
      tlv('62', add)
    ].join('') + '6304';
    return parts + crc16(parts);
  }

  return { buildMatrix, toSvg, toPngDataUrl, buildEmvPayload };
})();
if (typeof module !== 'undefined') module.exports = GZQR;
