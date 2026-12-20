// Raw DEFLATE decompression for .docx. Uses the native stream when the browser supports 'deflate-raw'
// (older Safari versions do not), otherwise a small pure-JS decoder.
const LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

function table(lengths) {
  const count = new Uint16Array(16), offs = new Uint16Array(16), symbols = new Uint16Array(lengths.length);
  for (const l of lengths) count[l]++;
  count[0] = 0;
  for (let i = 1; i < 16; i++) offs[i] = offs[i - 1] + count[i - 1];
  lengths.forEach((l, s) => { if (l) symbols[offs[l]++] = s; });
  return {count, symbols};
}

const fixed = (() => {
  const l = new Uint8Array(288).fill(8, 0, 144).fill(9, 144, 256).fill(7, 256, 280).fill(8, 280);
  return [table(l), table(new Uint8Array(30).fill(5))];
})();

export function inflateJs(src, limit = 30 * 1024 * 1024) {
  let pos = 0, bit = 0, bitCount = 0, out = new Uint8Array(Math.max(1024, src.length * 4)), n = 0;
  const bits = need => {
    while (bitCount < need) { if (pos >= src.length) throw new Error('truncated'); bit |= src[pos++] << bitCount; bitCount += 8; }
    const v = bit & ((1 << need) - 1);
    bit >>>= need; bitCount -= need;
    return v;
  };
  const decode = ({count, symbols}) => {
    let code = 0, first = 0, index = 0;
    for (let len = 1; len < 16; len++) {
      code |= bits(1);
      const c = count[len];
      if (code - c < first) return symbols[index + (code - first)];
      index += c; first += c; first <<= 1; code <<= 1;
    }
    throw new Error('bad code');
  };
  const put = b => {
    if (n >= limit) throw new Error('too-large');
    if (n === out.length) { const bigger = new Uint8Array(out.length * 2); bigger.set(out); out = bigger; }
    out[n++] = b;
  };
  let last;
  do {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      bit = 0; bitCount = 0;
      const len = src[pos] | (src[pos + 1] << 8);
      pos += 4;
      for (let i = 0; i < len; i++) put(src[pos++]);
    } else if (type === 1 || type === 2) {
      let lit = fixed[0], dist = fixed[1];
      if (type === 2) {
        const nlen = bits(5) + 257, ndist = bits(5) + 1, ncode = bits(4) + 4;
        const cl = new Uint8Array(19);
        for (let i = 0; i < ncode; i++) cl[ORDER[i]] = bits(3);
        const clTable = table(cl), lengths = new Uint8Array(nlen + ndist);
        for (let i = 0; i < nlen + ndist;) {
          const sym = decode(clTable);
          if (sym < 16) lengths[i++] = sym;
          else {
            const prev = sym === 16 ? lengths[i - 1] : 0;
            const rep = sym === 16 ? 3 + bits(2) : sym === 17 ? 3 + bits(3) : 11 + bits(7);
            for (let k = 0; k < rep; k++) lengths[i++] = prev;
          }
        }
        lit = table(lengths.subarray(0, nlen)); dist = table(lengths.subarray(nlen));
      }
      for (;;) {
        const sym = decode(lit);
        if (sym < 256) put(sym);
        else if (sym === 256) break;
        else {
          const s = sym - 257, len = LBASE[s] + bits(LEXT[s]), d = decode(dist), back = DBASE[d] + bits(DEXT[d]);
          for (let k = 0; k < len; k++) put(out[n - back]);
        }
      }
    } else throw new Error('bad block');
  } while (!last);
  return out.slice(0, n);
}

export async function inflateRaw(bytes) {
  if (typeof DecompressionStream !== 'undefined') {
    try {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch { /* format not supported here: use the fallback */ }
  }
  return inflateJs(bytes);
}
