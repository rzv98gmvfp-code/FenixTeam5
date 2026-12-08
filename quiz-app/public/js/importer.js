// Importa preguntas desde CSV, Excel (.xlsx) o un respaldo JSON.
window.Importer = (() => {
  // ---------- CSV ----------
  function parseCSV(text) {
    text = text.replace(/^﻿/, '');
    const first = text.split(/\r?\n/)[0] || '';
    const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : (first.includes('\t') ? '\t' : ',');
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === delim) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  // ---------- XLSX (lector mínimo: ZIP + XML) ----------
  async function unzip(buf) {
    const dv = new DataView(buf), td = new TextDecoder();
    let e = buf.byteLength - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('El archivo no es un Excel válido (.xlsx).');
    const count = dv.getUint16(e + 10, true);
    let p = dv.getUint32(e + 16, true);
    const files = {};
    for (let n = 0; n < count; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true);
      const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true);
      const name = td.decode(new Uint8Array(buf, p + 46, nl));
      const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
      files[name] = { method, data: new Uint8Array(buf, start, size) };
      p += 46 + nl + xl + cl;
    }
    return files;
  }
  async function readEntry(f) {
    if (!f) return null;
    let bytes = f.data;
    if (f.method === 8) {
      if (!window.DecompressionStream) throw new Error('Tu navegador no puede leer Excel; guarda el archivo como CSV.');
      const s = new Blob([f.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      bytes = new Uint8Array(await new Response(s).arrayBuffer());
    }
    return new TextDecoder().decode(bytes);
  }
  const xml = s => new DOMParser().parseFromString(s, 'application/xml');
  const byTag = (node, tag) => [...node.getElementsByTagName('*')].filter(n => n.localName === tag);
  const colIndex = ref => { const L = ref.match(/^[A-Z]+/)[0]; let n = 0; for (const ch of L) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

  async function parseXLSX(buf) {
    const files = await unzip(buf);
    const shared = [];
    const ss = await readEntry(files['xl/sharedStrings.xml']);
    if (ss) for (const si of byTag(xml(ss), 'si')) shared.push(byTag(si, 't').map(t => t.textContent).join(''));
    // Primera hoja según el libro
    let sheetPath = 'xl/worksheets/sheet1.xml';
    try {
      const wb = xml(await readEntry(files['xl/workbook.xml']));
      const rid = byTag(wb, 'sheet')[0].getAttribute('r:id') || byTag(wb, 'sheet')[0].getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      const rels = xml(await readEntry(files['xl/_rels/workbook.xml.rels']));
      const target = byTag(rels, 'Relationship').find(r => r.getAttribute('Id') === rid)?.getAttribute('Target');
      if (target) sheetPath = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
    } catch {}
    const sheetXml = await readEntry(files[sheetPath] || files[Object.keys(files).find(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))]);
    if (!sheetXml) throw new Error('No encontré ninguna hoja en el Excel.');
    const rows = [];
    for (const r of byTag(xml(sheetXml), 'row')) {
      const row = [];
      for (const c of byTag(r, 'c')) {
        const t = c.getAttribute('t'), ref = c.getAttribute('r');
        const v = byTag(c, 'v')[0]?.textContent ?? '';
        let val;
        if (t === 's') val = shared[Number(v)] ?? '';
        else if (t === 'inlineStr') val = byTag(c, 't').map(x => x.textContent).join('');
        else if (t === 'b') val = v === '1' ? 'VERDADERO' : 'FALSO';
        else val = v;
        row[ref ? colIndex(ref) : row.length] = val;
      }
      rows.push(Array.from(row, x => x ?? ''));
    }
    return rows;
  }

  // ---------- Filas → preguntas ----------
  const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  function mapRows(rows) {
    rows = rows.filter(r => r.some(c => String(c).trim()));
    if (!rows.length) return [];
    const h = rows[0].map(norm);
    const find = (...keys) => h.findIndex(c => keys.some(k => c === k || (k.length > 2 && c.startsWith(k))));
    let cols;
    const qi = find('pregunta', 'question', 'enunciado');
    if (qi >= 0) {
      const opt = (l, n) => find(`opcion ${l}`, `opcion${l}`, `respuesta ${l}`, `option ${l}`, `opcion ${n}`, `respuesta ${n}`, `option ${n}`, l);
      cols = {
        q: qi, o: [opt('a', 1), opt('b', 2), opt('c', 3), opt('d', 4)],
        c: find('correcta', 'respuesta correcta', 'correct', 'answer', 'solucion'),
        t: find('segundos', 'tiempo', 'time', 'seconds'),
        img: find('imagen', 'image', 'url imagen', 'foto'),
      };
      if (cols.o.some(x => x < 0)) cols.o = [qi + 1, qi + 2, qi + 3, qi + 4];
      rows = rows.slice(1);
    } else {
      cols = { q: 0, o: [1, 2, 3, 4], c: 5, t: 6, img: 7 };
    }
    return rows.map(r => {
      const options = cols.o.map(i => String(r[i] ?? '').trim());
      const raw = String(r[cols.c] ?? '').trim();
      let correct = 0;
      const n = norm(raw);
      if (/^[a-d]$/.test(n)) correct = n.charCodeAt(0) - 97;
      else if (/^[1-4]$/.test(n)) correct = Number(n) - 1;
      else if (n) { const k = options.findIndex(o => norm(o) === n); if (k >= 0) correct = k; }
      const time = parseInt(r[cols.t], 10);
      const img = String(r[cols.img] ?? '').trim();
      return {
        text: String(r[cols.q] ?? '').trim(), options, correct,
        time: [10, 15, 20, 30, 45, 60, 90, 120].includes(time) ? time : (time >= 5 && time <= 120 ? time : 0),
        image: /^https:\/\//i.test(img) ? img : null,
      };
    }).filter(q => q.text);
  }

  async function fromFile(file) {
    const name = file.name.toLowerCase();
    if (name.endsWith('.json')) {
      const data = JSON.parse(await file.text());
      const list = Array.isArray(data) ? data : Array.isArray(data.quizzes) ? data.quizzes : [data];
      return { kind: 'quizzes', quizzes: list.filter(q => Array.isArray(q.questions)) };
    }
    let rows;
    if (name.endsWith('.xlsx')) rows = await parseXLSX(await file.arrayBuffer());
    else if (name.endsWith('.csv') || name.endsWith('.txt') || name.endsWith('.tsv')) rows = parseCSV(await file.text());
    else if (name.endsWith('.xls')) throw new Error('El formato .xls antiguo no es compatible. En Excel usa "Guardar como" → .xlsx o .csv.');
    else throw new Error('Formato no compatible. Usa .xlsx, .csv o .json.');
    return { kind: 'questions', questions: mapRows(rows), title: file.name.replace(/\.[^.]+$/, '') };
  }

  function templateCSV() {
    const rows = [
      ['Pregunta', 'Opción A', 'Opción B', 'Opción C', 'Opción D', 'Correcta', 'Segundos', 'Imagen (URL opcional)'],
      ['¿Cuál es la capital de México?', 'Guadalajara', 'Ciudad de México', 'Monterrey', 'Puebla', 'B', '20', ''],
      ['¿Cuántos días tiene una semana?', '5', '6', '7', '8', 'C', '', ''],
    ];
    return '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
  }

  return { fromFile, templateCSV, parseCSV, parseXLSX, mapRows };
})();
