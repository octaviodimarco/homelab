// Test local: node apps/base/n8n/workflows/santander-to-sure.test.js
// Solo datos FALSOS. Ejecuta el cuerpo del nodo Code tal como va en el workflow.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const code = fs.readFileSync(path.join(__dirname, 'santander-transform.js'), 'utf8');
const run = (items) => new Function('$input', code)({ all: () => items.map((json) => ({ json })) });
const csv = (items) =>
  ['date,amount,name,currency']
    .concat(items.map((i) => [i.json.date, i.json.amount, `"${i.json.name.replace(/"/g, '""')}"`, i.json.currency].join(',')))
    .join('\n');

// 1) El JSON del workflow lleva exactamente el mismo codigo
const wf = JSON.parse(fs.readFileSync(path.join(__dirname, 'santander-to-sure.json'), 'utf8'));
const node = wf.nodes.find((n) => n.name === 'Transformar');
assert.strictEqual(node.parameters.jsCode, code, 'jsCode del workflow desincronizado con santander-transform.js');

// 2) Fixture falso: bloque previo + "Movimientos" + cabecera + 30 filas
const MIN = '−';
const pre = [
  ['', 'Cuenta:', 'ES00 0000 0000 0000 0000 0000'],
  ['', 'Titular:', 'TITULAR FALSO'],
  ['', 'Saldo:', '9.999,99'],
  [],
  ['', 'Movimientos'],
  ['', 'Fecha operación', 'Fecha valor', 'Concepto', 'Importe', 'Saldo', 'Divisa'],
];
const body = [];
for (let i = 1; i <= 30; i++) {
  const d = String((i % 28) + 1).padStart(2, '0');
  let amount = `${MIN}${i},${String(i * 7 % 100).padStart(2, '0')}`;
  if (i === 5) amount = `${MIN}2.962,51`;
  if (i === 6) amount = '1.234,50'; // ingreso
  body.push(['', `${d}/03/2025`, `${d}/03/2025`, i === 8 ? `  COMPRA\nTARJ. :*1234 \r\n  BAR FALSO  ` : `COMPRA FALSA ${i}`, amount, '100,00', 'EUR']);
}
body.push(['', '', '', '', '', '', '']); // fila vacia
body.push(['', 'Total', '', '', '', '', '']); // total
const rows = pre.concat(body);

function check(items, label) {
  assert.strictEqual(items.length, 30, `${label}: 30 movimientos`);
  const c = csv(items);
  const lines = c.split('\n');
  assert.strictEqual(lines[0], 'date,amount,name,currency');
  assert.strictEqual(lines.length, 31);
  assert.strictEqual(lines[1], '2025-03-02,1.07,"COMPRA FALSA 1",EUR');
  assert.strictEqual(items[4].json.amount, '2962.51', 'gasto con U+2212 y miles -> positivo');
  assert.strictEqual(items[5].json.amount, '-1234.50', 'ingreso -> negativo');
  assert.strictEqual(items[7].json.name, 'COMPRA TARJ. :*1234 BAR FALSO', 'concepto sin saltos de linea');
  assert.ok(!/ES00|TITULAR|9\.999|9999/.test(c), 'sin IBAN/titular/saldo');
  assert.ok(!c.includes(MIN));
}

// Formas de entrega posibles de Extract from File sin cabecera
const asArrays = rows;
const asLetters = rows.map((r) => Object.fromEntries(r.map((v, i) => [String.fromCharCode(65 + i), v]).filter(([, v]) => v !== '')));
const asRow = rows.map((r) => ({ row: r }));
for (const [label, shape] of [['arrays', asArrays], ['letras', asLetters], ['row', asRow]]) {
  check(run(shape), label);
}

// Fecha como serie de Excel y como ISO
const xl = run([['Fecha operación', 'Concepto', 'Importe', 'Divisa'], [45718, 'X', -5, 'EUR'], ['2025-03-03', 'Y', '10,5', 'eur']]);
assert.deepStrictEqual(xl.map((i) => i.json), [
  { date: '2025-03-02', amount: '5.00', name: 'X', currency: 'EUR' },
  { date: '2025-03-03', amount: '-10.50', name: 'Y', currency: 'EUR' },
]);

// Sin cabecera -> error generico (sin contenido)
assert.throws(() => run([['nada', 'aqui']]), /Cabecera/);

console.log('OK: todos los tests pasan');
