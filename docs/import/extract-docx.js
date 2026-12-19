import {readZip} from './zip.js';
import {parseXml, element, elements, descendants, walk} from './xml.js';

function paragraphText(p) {
  let out = '';
  walk(p, n => {
    if (n.name === 'w:t') out += n.children.map(c => c.text ?? '').join('');
    else if (n.name === 'w:tab' || n.name === 'w:br') out += ' ';
  });
  return out;
}

function parseCell(tc) {
  const lines = elements(tc, 'w:p').map(paragraphText).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const fill = element(element(tc, 'w:tcPr') ?? {children: []}, 'w:shd')?.attrs['w:fill'] ?? '';
  return {text: lines.join(' / '), lines, fill: /^[0-9a-f]{6}$/i.test(fill) ? fill.toLowerCase() : ''};
}

// Returns the document as an ordered list of tables and paragraphs.
// Cells keep their text, their lines and their background colour (the user's traffic light).
export async function extractDocx(bytes, inflateRaw) {
  const zip = readZip(bytes);
  const xml = new TextDecoder().decode(await zip.read('word/document.xml', inflateRaw));
  const body = descendants(parseXml(xml), 'w:body')[0];
  if (!body) throw new Error('Documento Word non valido');
  const blocks = [];
  for (const node of body.children) {
    if (node.name === 'w:tbl') {
      blocks.push({type: 'table', rows: elements(node, 'w:tr').map(tr => elements(tr, 'w:tc').map(parseCell))});
    } else if (node.name === 'w:p') {
      const text = paragraphText(node).replace(/\s+/g, ' ').trim();
      if (text) blocks.push({type: 'p', text});
    }
  }
  return blocks;
}
