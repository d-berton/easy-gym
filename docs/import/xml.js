// Minimal XML parser: enough for OOXML (document.xml). No DOM, so it runs in Node and in the browser alike.
const ENTITIES = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"};
const decode = s => s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (m, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTITIES[e] ?? m);

function parseAttrs(src = '') {
  const attrs = {};
  for (const [, k, dq, sq] of src.matchAll(/([^\s=>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[k] = decode(dq ?? sq);
  return attrs;
}

export function parseXml(src) {
  const root = {name: '#root', attrs: {}, children: []};
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  for (const m of src.matchAll(re)) {
    const [, cdata, close, open, attrs, selfClosing, text] = m;
    const top = stack.at(-1);
    if (cdata !== undefined) top.children.push({text: cdata});
    else if (close) { if (stack.length > 1) stack.pop(); }
    else if (open) {
      const node = {name: open, attrs: parseAttrs(attrs), children: []};
      top.children.push(node);
      if (!selfClosing) { if (stack.length > 200) throw new Error('XML troppo annidato'); stack.push(node); }
    } else if (text !== undefined) top.children.push({text: decode(text)});
  }
  return root;
}

export const elements = (node, name) => node.children.filter(c => c.name === name);
export const element = (node, name) => node.children.find(c => c.name === name);

export function descendants(node, name, out = []) {
  for (const c of node.children ?? []) {
    if (c.name === name) out.push(c);
    if (c.children) descendants(c, name, out);
  }
  return out;
}

export function walk(node, visit) {
  for (const c of node.children ?? []) {
    visit(c);
    if (c.children) walk(c, visit);
  }
}
