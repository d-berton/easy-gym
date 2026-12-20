// Minimal ZIP reader (enough for .docx). Decompression is injected so the same code works
// in Node (zlib.inflateRawSync) and in the browser (DecompressionStream('deflate-raw')).
const u16 = (v, o) => v.getUint16(o, true);
const u32 = (v, o) => v.getUint32(o, true);
export const MAX_ENTRY = 30 * 1024 * 1024;

export function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (u32(view, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Archivio ZIP non valido');
  const count = u16(view, eocd + 10);
  let p = u32(view, eocd + 16);
  const entries = new Map();
  for (let n = 0; n < count; n++) {
    if (u32(view, p) !== 0x02014b50) throw new Error('Directory ZIP danneggiata');
    const nameLen = u16(view, p + 28), extraLen = u16(view, p + 30), commentLen = u16(view, p + 32);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    entries.set(name, {method: u16(view, p + 10), size: u32(view, p + 20), rawSize: u32(view, p + 24), offset: u32(view, p + 42)});
    p += 46 + nameLen + extraLen + commentLen;
  }
  return {
    names: [...entries.keys()],
    async read(name, inflateRaw) {
      const e = entries.get(name);
      if (!e) throw new Error(`File mancante nell'archivio: ${name}`);
      if (e.rawSize > MAX_ENTRY) throw new Error('Voce ZIP troppo grande');
      if (u32(view, e.offset) !== 0x04034b50) throw new Error('Intestazione ZIP non valida');
      const start = e.offset + 30 + u16(view, e.offset + 26) + u16(view, e.offset + 28);
      const data = bytes.subarray(start, start + e.size);
      if (e.method === 0) return data;
      if (e.method === 8) return new Uint8Array(await inflateRaw(data));
      throw new Error(`Compressione ZIP non supportata (${e.method})`);
    }
  };
}
