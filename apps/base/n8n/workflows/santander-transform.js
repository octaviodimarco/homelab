// Cuerpo del nodo Code "Transformar" (modo: run once for all items).
// Fuente unica: se copia tal cual a santander-to-sure.json (lo verifica el test).
// Entrada: filas de Extract from File (xlsx, sin cabecera). Salida: un item por
// movimiento con {date, amount, name, currency}. Nunca conserva IBAN/titular/saldo.

const MINUS = /[−‒–—]/g;

// Normaliza el item a un array de celdas, sea cual sea la forma en que llegue.
function toCells(json) {
  if (Array.isArray(json)) return json;
  if (json && Array.isArray(json.row)) return json.row;
  const keys = Object.keys(json || {});
  if (keys.length && keys.every((k) => /^[A-Z]{1,2}$/.test(k))) {
    const cells = [];
    for (const k of keys) {
      const idx = k.split('').reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;
      cells[idx] = json[k];
    }
    return cells;
  }
  if (keys.length && keys.every((k) => /^\d+$/.test(k))) {
    const cells = [];
    for (const k of keys) cells[Number(k)] = json[k];
    return cells;
  }
  return Object.values(json || {});
}

const text = (v) => (v === undefined || v === null ? '' : String(v)).trim();
const norm = (v) =>
  text(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function parseDate(v) {
  if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
  if (typeof v === 'number' && isFinite(v)) {
    // Fecha serie de Excel
    return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
  }
  const s = text(v);
  let m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}

function parseAmount(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  let s = text(v).replace(MINUS, '-').replace(/[\s €]/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '');
  if (!/^[+-]?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

const rows = $input.all().map((i) => toCells(i.json));

// Localiza la cabecera real; lo anterior (metadatos, IBAN, titular, saldo) se descarta.
let headerIdx = -1;
let cols = null;
for (let r = 0; r < rows.length && headerIdx < 0; r++) {
  const idx = rows[r].findIndex((c) => norm(c) === 'fecha operacion');
  if (idx >= 0) {
    headerIdx = r;
    const find = (name) => rows[r].findIndex((c) => norm(c) === name);
    cols = {
      date: idx,
      concept: find('concepto'),
      amount: find('importe'),
      currency: find('divisa'),
    };
  }
}
if (headerIdx < 0 || cols.concept < 0 || cols.amount < 0) {
  throw new Error('Cabecera "Fecha operación/Concepto/Importe" no encontrada en el xlsx');
}

const out = [];
for (const row of rows.slice(headerIdx + 1)) {
  const date = parseDate(row[cols.date]);
  const amount = parseAmount(row[cols.amount]);
  if (!date || amount === null) continue; // filas vacias o de totales
  const name = text(row[cols.concept]).replace(/\s*[\r\n]+\s*/g, ' ');
  const cur = cols.currency >= 0 ? text(row[cols.currency]).toUpperCase() : '';
  out.push({
    json: {
      date,
      amount: (-amount).toFixed(2), // SURE: gasto positivo, ingreso negativo
      name,
      currency: cur || 'EUR',
    },
  });
}
if (!out.length) throw new Error('El xlsx no contiene movimientos');
return out;
