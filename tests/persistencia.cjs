const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
class Sheet {
  constructor(name, rows = []) { this.name = name; this.rows = rows; this.maxCols = 26; this.maxRows = 1000; }
  getLastRow() { return this.rows.length; }
  getLastColumn() { return Math.max(0, ...this.rows.map(r => r.length)); }
  getMaxColumns() { return this.maxCols; }
  getMaxRows() { return this.maxRows; }
  insertColumnsAfter(_, n) { this.maxCols += n; }
  insertRowsAfter(_, n) { this.maxRows += n; }
  deleteRow(row) { this.rows.splice(row - 1, 1); }
  getRange(row, col, height = 1, width = 1) {
    const sheet = this;
    return {
      getValues() { return Array.from({ length: height }, (_, i) => Array.from({ length: width }, (_, j) => sheet.rows[row + i - 1]?.[col + j - 1] ?? '')); },
      getValue() { return this.getValues()[0][0]; },
      setValues(values) {
        if (sheet.failWrites) throw new Error('Simulated write failure');
        for (const r of values) for (const v of r) if (typeof v === 'string' && v.length > 50000) throw new Error('Cell too large');
        values.forEach((r, i) => { sheet.rows[row + i - 1] ||= []; r.forEach((v, j) => sheet.rows[row + i - 1][col + j - 1] = v); });
        return this;
      },
      setValue(v) { return this.setValues([[v]]); },
      setFontWeight() { return this; }, setNumberFormat() { return this; },
      createTextFinder(id) { return { matchEntireCell() { return this; }, matchCase() { return this; }, findAll() {
        return Array.from({ length: height }, (_, i) => row + i).filter(r => sheet.rows[r - 1]?.[col - 1] === id).map(r => ({ getRow: () => r }));
      } }; }
    };
  }
}
function backend() {
  const sheets = new Map(); let held = false; let flushes = 0;
  const ss = { getSheetByName: n => sheets.get(n), insertSheet(n) { const sheet = new Sheet(n); sheets.set(n, sheet); return sheet; } };
  const context = vm.createContext({ console: { error() {}, warn() {} }, Date, Set,
    Utilities: { getUuid: () => crypto.randomUUID(), DigestAlgorithm:{SHA_256:'sha256'}, Charset:{UTF_8:'utf8'}, computeDigest:(algorithm,value,charset)=>Array.from(crypto.createHash(algorithm).update(value,charset).digest()) },
    SpreadsheetApp: { openById: () => ss, flush() { assert.equal(held, true); flushes++; } },
    LockService: { getScriptLock: () => ({ waitLock() { assert.equal(held, false); held = true; }, releaseLock() { assert.equal(held, true); held = false; } }) }
  });
  for (const name of ['Config.js', 'EmisionesRepository.js', 'EliminacionRepository.js', 'WebApp.js']) vm.runInContext(fs.readFileSync(name, 'utf8'), context);
  ss.insertSheet('EmisionesControl').getRange(1,1).setValue('SIAPER_OPTIMIZADO_V1');
  return { context, sheets, ss, isLocked: () => held, flushes: () => flushes };
}
const row = (mod = 'permisos', doc = '100') => {
  const r = Array(({ permisos: 28, licencias: 15, calificaciones: 22 })[mod]).fill('');
  Object.assign(r, { 1: '1', 2: '12345678', 3: '5', 4: 'PERSONA PRUEBA' });
  if (mod === 'licencias') Object.assign(r, { 5: doc, 6: '08/10/2026', 7: '09/10/2026', 8: '3', 9: '11/10/2026', 10: '1', 11: '1', 12: '1', 13: '1', 14: '0' });
  else {
    Object.assign(r, { 5: '483', 6: 'SERVICIO PRUEBA', 7: '-1', 9: 'DECRETO MUNICIPAL', 10: doc, 11: '08/10/2026' });
    if (mod === 'permisos') Object.assign(r, { 12: '3', 13: '09/10/2026', 14: '15/10/2026', 17: '-1' });
    else Object.assign(r, { 12: '1', 14: '95.5', 15: '01/09/2025', 16: '31/08/2026', 18: 'DECRETO MUNICIPAL', 19: '400', 20: '01/01/2020', 21: 'SERVICIO PRUEBA' });
  }
  return r;
};
const payload = (opts = {}) => ({ id: crypto.randomUUID(), requestId: crypto.randomUUID(), modulo: 'permisos', version: 0, datos: [row()], ...opts });
const tests = [];
function test(name, fn) { fn(); tests.push(name); console.log('OK', name); }
function runTests() {
  test('Tres clientes crean lotes independientes y una edición obsoleta no sobrescribe', () => {
    const { context: b, sheets, isLocked } = backend();
    const p = ['100','200','300'].map(doc => payload({datos:[row('permisos',doc)]}));
    const results = p.map(x => b.guardarEmision(JSON.stringify(x)));
    assert(results.every(r => r.success)); assert.equal(sheets.get('Emisiones').rows.length, 4);
    const changed = row(); changed[15] = 'CORRECCION';
    const edit = { ...p[0], version: 1, requestId: crypto.randomUUID(), datos: [changed] };
    assert.equal(b.guardarEmision(JSON.stringify(edit)).version, 2);
    const conflict = b.guardarEmision(JSON.stringify({ ...edit, requestId: crypto.randomUUID(), datos: [row()] }));
    assert.equal(conflict.errorCode, 'CONFLICT');
    assert.equal(b.obtenerEmisionPorId(p[0].id).data.datos[0][15], 'CORRECCION'); assert.equal(isLocked(), false);
    assert.equal(b.obtenerHistorialEmisiones(true).data.items.length, 1);
  });
  test('Reintento tras respuesta perdida no duplica ni vuelve a actualizar', () => {
    const { context: b, sheets } = backend(); const p = payload();
    b.guardarEmision(JSON.stringify(p)); const res = b.guardarEmision(JSON.stringify(p));
    assert.equal(res.version, 1); assert.equal(sheets.get('Emisiones').rows.length, 2);
    const changed = b.guardarEmision(JSON.stringify({ ...p, datos: [row('permisos', '999')] }));
    assert.equal(changed.errorCode, 'REQUEST_MISMATCH');
  });
  test('Lote mayor a 73.000 caracteres y reducción posterior sin fragmentos residuales', () => {
    const { context: b, sheets } = backend(); const large = row(); large[15] = 'A'.repeat(165000);
    const p = payload({ datos: [large] }); assert(b.guardarEmision(JSON.stringify(p)).success);
    assert.equal(b.obtenerEmisionPorId(p.id).data.datos[0][15].length, 165000);
    assert.deepEqual(sheets.get('Emisiones').rows[0].slice(5), ['DATOS_JSON_2', 'DATOS_JSON_3', 'DATOS_JSON_4', 'DATOS_JSON_5']);
    assert(sheets.get('Emisiones').rows[1].length > 5);
    assert(b.guardarEmision(JSON.stringify({ ...p, version: 1, requestId: crypto.randomUUID(), datos: [row()] })).success);
    assert.equal(b.obtenerEmisionPorId(p.id).data.datos[0][15], '');
    const backup = b.obtenerHistorialEmisiones(true).data.items[0];
    assert.equal(b.obtenerEmisionPorId(backup.id, true).data.datos[0][15].length, 165000);
  });
  test('Repara IDs repetidos sin perder filas, con copias y migración idempotente', () => {
    const { context: b, ss, sheets } = backend(); const p = payload(); delete p.version; delete p.requestId;
    const h = ['DATOS_JSON','FECHA','EMISION_ID','MODULO','CANTIDAD'];
    const rows = [h, [JSON.stringify(p), new Date(), p.id, p.modulo, 1], [JSON.stringify({ ...p, datos: [row('permisos','999')] }), new Date(), p.id, p.modulo, 1]];
    sheets.set('Emisiones', new Sheet('Emisiones', rows));
    assert.equal(b.obtenerEmisionPorId(p.id).errorCode, 'DUPLICATE_ID');
    const before = rows.slice(1).map(r => r[0]);
    const list = b.obtenerHistorialEmisiones().data.items; assert.equal(list.length, 2); assert.notEqual(list[0].id, list[1].id);
    assert.deepEqual(rows.slice(1).map(r => r[0]), before);
    b.obtenerHistorialEmisiones(); assert.equal(b.obtenerHistorialEmisiones(true).data.items.length, 1);
    assert.equal(b.obtenerEmisionPorId(list[0].id).data.version, 0);
  });
  test('Eliminar exige versión actual y permite recuperar copia independiente', () => {
    const { context: b } = backend(); const p = payload(); b.guardarEmision(JSON.stringify(p));
    assert.equal(b.eliminarEmisionBd(p.id, 0).errorCode, 'CONFLICT');
    assert(b.eliminarEmisionBd(p.id, 1).success); assert.equal(b.obtenerEmisionPorId(p.id).errorCode, 'NOT_FOUND');
    const backup = b.obtenerHistorialEmisiones(true).data.items[0]; const restored = b.obtenerEmisionPorId(backup.id, true).data;
    assert.equal(restored.id, null); assert.equal(restored.version, 0); assert.equal(restored.datos[0][10], '100');
    assert.equal(b.guardarEmision(JSON.stringify({ ...p, version: 1, requestId: crypto.randomUUID() })).errorCode, 'NOT_FOUND');
  });
  test('Fallo de respaldo impide actualizar y eliminar; libera lock', () => {
    const { context: b, ss, isLocked } = backend(); const p = payload(); b.guardarEmision(JSON.stringify(p));
    ss.insertSheet('EmisionesRespaldo').failWrites = true;
    assert.equal(b.guardarEmision(JSON.stringify({ ...p, datos:[Object.assign(row(),{15:'CAMBIO'})], version: 1, requestId: crypto.randomUUID() })).success, false);
    assert.equal(b.eliminarEmisionBd(p.id, 1).success, false);
    assert.equal(b.obtenerEmisionPorId(p.id).data.version, 1); assert.equal(isLocked(), false);
  });
  test('Historial incluye más de 50 lotes y documentos secundarios', () => {
    const { context: b } = backend(); for (let i = 0; i < 130; i++) b.guardarEmision(JSON.stringify(payload({datos:[row('permisos', String(1000+i))]})));
    const p = payload({ datos: [row('permisos','222')] }); b.guardarEmision(JSON.stringify(p));
    const items = b.obtenerHistorialEmisiones().data.items; assert.equal(items.length, 131); assert(items.find(r => r.id === p.id).busqueda.includes('222'));
  });
  test('Payloads inválidos y mezcla de módulos se rechazan', () => {
    const { context: b } = backend();
    for (const value of ['{invalid', JSON.stringify(payload({ modulo: '__proto__' })), JSON.stringify(payload({ datos: [[{}]] })), JSON.stringify(payload({ version: -1 }))]) assert.equal(b.guardarEmision(value).success, false);
    const p = payload(); b.guardarEmision(JSON.stringify(p));
    assert.equal(b.guardarEmision(JSON.stringify({ ...p, modulo: 'licencias', datos: [row('licencias')], version: 1, requestId: crypto.randomUUID() })).errorCode, 'MODULE_MISMATCH');
  });
  test('Servidor rechaza RUN/DV, fecha imposible y licencia manipulados', () => {
    const { context: b } = backend();
    const invalidDv = row(); invalidDv[3] = '0';
    const invalidDate = row(); invalidDate[13] = '31/02/2026';
    const invalidLicense = row('licencias'); invalidLicense[8] = '-1';
    for (const [modulo, registro] of [['permisos', invalidDv], ['permisos', invalidDate], ['licencias', invalidLicense]]) assert.equal(b.guardarEmision(JSON.stringify(payload({ modulo, datos: [registro] }))).errorCode, 'INVALID_ROW');
  });
  console.log(`${tests.length} escenarios backend aprobados.`);
}
if (require.main === module) runTests();
module.exports = { backend, row, payload, Sheet };
