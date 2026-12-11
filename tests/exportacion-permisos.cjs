const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { row } = require('./persistencia.cjs');
const source = fs.readFileSync('LogicaJS.html', 'utf8');
const context = vm.createContext({ Date, Uint8Array, Uint32Array, DataView, TextEncoder });
vm.runInContext(source.slice(source.indexOf('function cleanTextoSiaper('), source.indexOf('function setRadioVal(')), context);
vm.runInContext(source.slice(source.indexOf('function validarIdentidadFechasCSV('), source.indexOf('function iniciarDescargaPlanilla(')), context);
const normalize = r => context.normalizarPermisoCSV(r, 1);
for (const mod of ['permisos','licencias','calificaciones']) {
  const good=row(mod);context.validarIdentidadFechasCSV(mod,good,1);
  const badDv=good.slice();badDv[3]='0';assert.throws(()=>context.validarIdentidadFechasCSV(mod,badDv,1),/verificador/);
  const badDate=good.slice();badDate[mod==='licencias'?7:mod==='permisos'?13:15]='31/02/2026';assert.throws(()=>context.validarIdentidadFechasCSV(mod,badDate,1),/inexistente/);
}
const base = tipo => {
  const r = row(); r[12] = tipo;
  r[16] = ['1','12'].includes(tipo) ? '2' : '';
  r[17] = ({'1':'1','3':'-1','9':'-1','10':'8','11':'-1','12':'11','13':'-1'})[tipo];
  r[19] = ''; r[20] = tipo === '11' ? '1' : '';
  r[21] = tipo === '12' ? '1' : '0'; r[22] = '0'; r[23] = '0';
  r[24] = tipo === '13' ? '1' : ''; r[25] = '0'; r[26] = '0'; r[27] = '0';
  return r;
};
for (const tipo of ['1','3','9','10','11','12','13']) {
  const r = base(tipo); const before = JSON.stringify(r); const out = normalize(r);
  assert.equal(out.length,28); assert.equal(out[1],'1'); assert.equal(out[12],tipo);
  assert.equal(JSON.stringify(r),before, 'El historial original no se modifica');
}
const feriado = normalize(base('3'));
assert.deepEqual(Array.from(feriado.slice(16)), ['', '-1', '', '', '', '0', '0', '0', '', '0', '0', '0']);
for (const value of ['', '0', '1']) { const r = base('9'); r[19] = value; assert.equal(normalize(r)[19],value); }
const otro = base('1'); otro[17] = '13'; assert.equal(normalize(otro)[18], '');
for (const [tipo, col, value] of [
  ['3',12,''], ['3',12,'0'], ['1',17,'8'], ['10',17,'1'], ['1',16,'0'], ['12',16,'15'],
  ['9',19,'2'], ['11',20,'0'], ['11',20,'13'], ['11',21,'32'], ['12',22,'45'], ['12',23,'60'],
  ['13',24,'0'], ['13',24,''], ['13',25,'2'], ['13',26,'19'], ['13',27,'15'],
  ['3',10,'ABC'], ['3',5,'1234567'], ['3',11,'2026-10-08'], ['3',13,'31/02/2026']
]) { const r = base(tipo); r[col] = value; assert.throws(() => normalize(r), /Registro 1:/); }
const descansoHoras = base('12'); descansoHoras[21] = '0'; descansoHoras[22] = '4'; descansoHoras[23] = '30';
assert.deepEqual(Array.from(normalize(descansoHoras).slice(21, 24)), ['0', '4', '30']);
const descansoCero = base('12'); descansoCero[21] = '0'; descansoCero[22] = '0'; descansoCero[23] = '0';
assert.throws(() => normalize(descansoCero), /529 y 531/);
const noDep = base('3'); noDep[7] = '-1'; noDep[8] = 'NO CORRESPONDE'; assert.equal(normalize(noDep)[8],'');
const text = base('3'); text[15] = '  comentario\ncon, coma  '; assert.equal(normalize(text)[15], 'COMENTARIO CON, COMA');
const before = base('3'); before[14] = '01/01/2020'; assert.throws(() => normalize(before), /anterior/);
const xlsxRows = context.prepararFilasExportacion('permisos', [base('3')]);
assert.equal(xlsxRows.length, 3);
assert.equal(xlsxRows[0][0], '5');
assert.equal(xlsxRows[1][2], 'RUN');
const xlsxBytes = context.generarXlsxBytes(xlsxRows, 'PERMISOS');
assert(xlsxBytes instanceof Uint8Array && xlsxBytes.length > 500);
assert.equal(xlsxBytes[0], 0x50); // 'P'
assert.equal(xlsxBytes[1], 0x4b); // 'K'
console.log('OK Siete tipos de permiso; rangos Q:AB, campos opcionales, fechas, códigos, Excel (.xlsx) y conservación del lote original.');
