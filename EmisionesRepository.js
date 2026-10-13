/** Persistencia versionada. A:E se conservan; F en adelante contienen continuación del JSON. */
const EMISION_COLUMNAS_ = { permisos: 28, licencias: 15, calificaciones: 22 };
const EMISION_HEADERS_ = ['DATOS_JSON', 'FECHA', 'EMISION_ID', 'MODULO', 'CANTIDAD'];
const JSON_CHUNK_ = 40000;

function respuestaEmision_(success, data, message, errorCode) {
  return Object.assign({ success: success, data: data || null, message: message || '', errorCode: errorCode || null }, success && data && !Array.isArray(data) ? data : {});
}
function falloEmision_(error, contexto) {
  console.error('[SIAPER][' + contexto + ']', error);
  return respuestaEmision_(false, null, error.siaperMessage || 'No fue posible completar la operación. Conserva tu trabajo y vuelve a intentar.', error.siaperCode || 'SERVER_ERROR');
}
function exigirEmision_(condicion, codigo, mensaje) {
  if (!condicion) {
    const error = new Error(codigo);
    error.siaperCode = codigo; error.siaperMessage = mensaje;
    throw error;
  }
}
function conLockEmisiones_(accion) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return accion(); }
  finally { try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); } }
}
function idValido_(id) { return typeof id === 'string' && /^[a-zA-Z0-9_-]{8,100}$/.test(id); }

function guardarEmision(datosJSON) {
  try {
    const emision = parsearEmision_(datosJSON);
    validarPayloadEmision_(emision);
    return conLockEmisiones_(function() {
      const sheet = getOrCreateEmisionesSheet_();
      const id = emision.id || Utilities.getUuid();
      const row = buscarFilaPorId_(sheet, id);
      let actual = null;
      if (row) {
        actual = parsearEmision_(leerJsonFila_(leerFila_(sheet, row)));
        exigirEmision_(actual.modulo === emision.modulo, 'MODULE_MISMATCH', 'El lote pertenece a otro módulo. Recupera el lote correcto.');
        // Un reintento de la misma solicitud devuelve la confirmación, sin otra escritura.
        if (actual.requestId === emision.requestId) {
          exigirEmision_(JSON.stringify(actual.datos) === JSON.stringify(emision.datos), 'REQUEST_MISMATCH', 'La solicitud pendiente cambió. Recupera el lote antes de continuar.');
          return respuestaEmision_(true, { id: id, version: actual.version, isUpdate: true, fecha: actual.fecha }, 'Guardado confirmado.');
        }
        exigirEmision_(emision.version === actual.version, 'CONFLICT', 'Otra persona actualizó este lote. Tu trabajo se conserva: guárdalo como copia o recupera la versión actual.');
      } else {
        exigirEmision_(emision.version === 0, 'NOT_FOUND', 'El lote ya no está disponible. Conserva tus cambios como un lote nuevo.');
      }
      const ahora = new Date();
      const payload = { id: id, modulo: emision.modulo, cantidadRegistros: emision.datos.length, datos: emision.datos,
        version: actual ? actual.version + 1 : 1, requestId: emision.requestId, fecha: ahora.toISOString() };
      if (row) respaldarFila_(sheet, row, 'Antes de actualizar');
      escribirFila_(sheet, row || sheet.getLastRow() + 1, JSON.stringify(payload), [ahora, id, payload.modulo, payload.cantidadRegistros]);
      return respuestaEmision_(true, { id: id, version: payload.version, isUpdate: Boolean(row), fecha: payload.fecha }, 'Lote guardado.');
    });
  } catch (error) { return falloEmision_(error, 'guardarEmision'); }
}

/** Todos los resúmenes; la búsqueda se realiza en memoria en el navegador. */
function obtenerHistorialEmisiones(verRespaldos) {
  try {
    return conLockEmisiones_(function() {
      const ss = getSpreadsheet_();
      const sheet = ss.getSheetByName(verRespaldos ? 'EmisionesRespaldo' : APP_CONFIG.sheets.emisiones);
      if (!sheet) return respuestaEmision_(true, { items: [], omitidos: 0 });
      if (!verRespaldos) completarMetadatosHistoricos_(sheet);
      const data = sheet.getLastRow() < 2 ? [] : sheet.getRange(2, 1, sheet.getLastRow() - 1, Math.max(5, sheet.getLastColumn())).getValues();
      let omitidos = 0;
      const historial = [];
      data.forEach(function(row) {
        if (!row[0]) return;
        try {
          const parsed = verRespaldos ? JSON.parse(leerJsonFila_(row)) : parsearEmision_(leerJsonFila_(row));
          const lote = verRespaldos ? parsearEmision_(leerJsonFila_(parsed.original)) : parsed;
          const fecha = row[1] instanceof Date ? row[1].toISOString() : String(row[1] || '');
          historial.push({ id: String(row[2]), fecha: fecha, modulo: lote.modulo, cantidad: lote.datos.length,
            version: lote.version, documento: extraerDocumento_(lote),
            busqueda: extraerBusqueda_(lote), respaldo: Boolean(verRespaldos), motivo: parsed.motivo || '' });
        } catch (error) { omitidos++; console.warn('[SIAPER] Emisión ilegible; se conserva intacta.'); }
      });
      historial.sort(function(a, b) { return (Date.parse(b.fecha) || 0) - (Date.parse(a.fecha) || 0); });
      return respuestaEmision_(true, { items: historial, omitidos: omitidos });
    });
  } catch (error) { return falloEmision_(error, 'historial'); }
}
function obtenerEmisionPorId(emisionId, esRespaldo) {
  try {
    exigirEmision_(idValido_(emisionId), 'INVALID_ID', 'Identificador de lote inválido.');
    return conLockEmisiones_(function() {
      const sheet = getSpreadsheet_().getSheetByName(esRespaldo ? 'EmisionesRespaldo' : APP_CONFIG.sheets.emisiones);
      const row = sheet ? buscarFilaPorId_(sheet, emisionId) : null;
      exigirEmision_(row, 'NOT_FOUND', 'No se encontró el lote. Actualiza el historial.');
      let raw = leerJsonFila_(leerFila_(sheet, row));
      if (esRespaldo) raw = leerJsonFila_(JSON.parse(raw).original);
      const parsed = parsearEmision_(raw);
      return respuestaEmision_(true, { id: esRespaldo ? null : emisionId, modulo: parsed.modulo,
        cantidadRegistros: parsed.datos.length, datos: parsed.datos, version: esRespaldo ? 0 : parsed.version });
    });
  } catch (error) { return falloEmision_(error, 'recuperar'); }
}
function eliminarEmisionBd(emisionId, version) {
  try {
    exigirEmision_(idValido_(emisionId) && Number.isInteger(version) && version >= 0, 'INVALID_ID', 'Actualiza el historial antes de eliminar.');
    return conLockEmisiones_(function() {
      const sheet = getSpreadsheet_().getSheetByName(APP_CONFIG.sheets.emisiones);
      const row = sheet ? buscarFilaPorId_(sheet, emisionId) : null;
      exigirEmision_(row, 'NOT_FOUND', 'El lote ya no está en el historial.');
      const actual = parsearEmision_(leerJsonFila_(leerFila_(sheet, row)));
      exigirEmision_(actual.version === version, 'CONFLICT', 'El lote cambió desde que abriste el historial. Actualízalo antes de eliminar.');
      respaldarFila_(sheet, row, 'Eliminado del historial');
      sheet.deleteRow(row);
      return respuestaEmision_(true, { id: emisionId }, 'Lote eliminado. La copia permanece en Respaldos.');
    });
  } catch (error) { return falloEmision_(error, 'eliminar'); }
}
function getOrCreateEmisionesSheet_() {
  const ss = getSpreadsheet_();
  let sheet = ss.getSheetByName(APP_CONFIG.sheets.emisiones);
  if (!sheet) sheet = ss.insertSheet(APP_CONFIG.sheets.emisiones);
  asegurarEncabezadosDeEmisiones_(sheet);
  return sheet;
}
function asegurarEncabezadosDeEmisiones_(sheet) {
  if (!sheet.getLastRow()) sheet.getRange(1, 1, 1, 5).setValues([EMISION_HEADERS_]);
  else {
    const headers = sheet.getRange(1, 1, 1, 5).getValues()[0];
    exigirEmision_(headers[0] === 'DATOS_JSON' && headers[1] === 'FECHA', 'INVALID_SHEET', 'La hoja Emisiones no tiene los encabezados esperados. No se modificaron sus datos.');
    // Las hojas antiguas pueden tener sólo las dos primeras columnas.
    for (let i = 2; i < 5; i++) {
      exigirEmision_(!headers[i] || headers[i] === EMISION_HEADERS_[i], 'INVALID_SHEET', 'La estructura de Emisiones requiere revisión.');
      if (!headers[i]) sheet.getRange(1, i + 1).setValue(EMISION_HEADERS_[i]);
    }
  }
  asegurarColumnasJson_(sheet, Math.max(8, sheet.getLastColumn()));
}
function asegurarColumnasJson_(sheet, width) {
  if (sheet.getMaxColumns() < width) sheet.insertColumnsAfter(sheet.getMaxColumns(), width - sheet.getMaxColumns());
  const headers = [];
  for (let col = 6; col <= width; col++) headers.push('DATOS_JSON_' + (col - 4));
  if (headers.length) sheet.getRange(1, 6, 1, headers.length).setValues([headers]);
}
function leerFila_(sheet, row) { return sheet.getRange(row, 1, 1, Math.max(5, sheet.getLastColumn())).getValues()[0]; }
function leerJsonFila_(row) { return String(row[0] || '') + row.slice(5).map(function(v) { return String(v || '').replace(/^SIAPER_CHUNK:/, ''); }).join(''); }
function escribirFila_(sheet, row, json, metadata) {
  const chunks = [];
  for (let i = 0; i < json.length; i += JSON_CHUNK_) chunks.push(json.slice(i, i + JSON_CHUNK_));
  const values = [chunks[0]].concat(metadata, chunks.slice(1).map(function(chunk) { return 'SIAPER_CHUNK:' + chunk; }));
  const width = Math.max(8, values.length, sheet.getLastColumn());
  asegurarColumnasJson_(sheet, width);
  if (sheet.getMaxRows() < row) sheet.insertRowsAfter(sheet.getMaxRows(), row - sheet.getMaxRows());
  while (values.length < width) values.push('');
  // Plain text prevents fragments beginning with '=' from becoming formulas.
  sheet.getRange(row, 1).setNumberFormat('@');
  if (width > 5) sheet.getRange(row, 6, 1, width - 5).setNumberFormat('@');
  sheet.getRange(row, 1, 1, width).setValues([values]);
}
function respaldarFila_(sheet, row, motivo) {
  const original = leerFila_(sheet, row);
  const ss = getSpreadsheet_();
  let backup = ss.getSheetByName('EmisionesRespaldo');
  if (!backup) backup = ss.insertSheet('EmisionesRespaldo');
  asegurarEncabezadosDeEmisiones_(backup);
  const id = Utilities.getUuid();
  escribirFila_(backup, backup.getLastRow() + 1, JSON.stringify({ original: original, motivo: motivo }),
    [new Date(), id, original[3] || '', original[4] || 0]);
  // No se modifica el original si el respaldo no pudo confirmarse.
  SpreadsheetApp.flush();
}
function completarMetadatosHistoricos_(sheet) {
  asegurarEncabezadosDeEmisiones_(sheet);
  if (sheet.getLastRow() < 2) return;
  const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, Math.max(5, sheet.getLastColumn())).getValues();
  const reservados = new Set(data.map(function(row) { return String(row[2] || '').trim(); }));
  const vistos = new Set();
  data.forEach(function(row, i) {
    if (!row[0]) return;
    let parsed;
    try { parsed = parsearEmision_(leerJsonFila_(row)); }
    catch (error) { console.warn('[SIAPER] No se migra JSON ilegible en fila ' + (i + 2)); return; }
    let id = String(row[2] || '').trim();
    if (!idValido_(id) || vistos.has(id)) {
      respaldarFila_(sheet, i + 2, 'Identificador histórico reparado');
      do { id = Utilities.getUuid(); } while (reservados.has(id));
      reservados.add(id);
    }
    vistos.add(id);
    if (id !== row[2] || row[3] !== parsed.modulo || row[4] !== parsed.datos.length) {
      sheet.getRange(i + 2, 3, 1, 3).setValues([[id, parsed.modulo, parsed.datos.length]]);
    }
  });
}
function buscarFilaPorId_(sheet, emisionId) {
  if (sheet.getLastRow() < 2) return null;
  const matches = sheet.getRange(2, 3, sheet.getLastRow() - 1, 1).createTextFinder(emisionId).matchEntireCell(true).matchCase(true).findAll();
  exigirEmision_(matches.length <= 1, 'DUPLICATE_ID', 'Hay identificadores históricos repetidos. Actualiza el historial para repararlos con respaldo.');
  return matches.length ? matches[0].getRow() : null;
}
function parsearEmision_(entrada) {
  const parsed = typeof entrada === 'string' ? JSON.parse(entrada) : entrada;
  exigirEmision_(parsed && typeof parsed === 'object' && Object.prototype.hasOwnProperty.call(EMISION_COLUMNAS_, parsed.modulo) && Array.isArray(parsed.datos), 'INVALID_PAYLOAD', 'El lote tiene un formato inválido.');
  exigirEmision_(parsed.datos.every(function(row) { return Array.isArray(row) && row.length === EMISION_COLUMNAS_[parsed.modulo] && row.every(function(value) { return value === null || typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value)); }); }), 'INVALID_ROW', 'El lote contiene registros con estructura inválida. Se conserva sin modificar.');
  return { id: parsed.id || null, modulo: parsed.modulo, datos: parsed.datos, cantidadRegistros: parsed.datos.length,
    version: parsed.version === undefined ? 0 : parsed.version, requestId: parsed.requestId, fecha: parsed.fecha };
}
function validarPayloadEmision_(emision) {
  exigirEmision_(!emision.id || idValido_(emision.id), 'INVALID_ID', 'Identificador de lote inválido.');
  exigirEmision_(Number.isInteger(emision.version) && emision.version >= 0 && idValido_(emision.requestId), 'RELOAD_REQUIRED', 'Recarga la aplicación y recupera tu borrador antes de guardar.');
  exigirEmision_(emision.datos.length > 0 && emision.datos.length <= 10000, 'INVALID_PAYLOAD', 'El lote debe contener entre 1 y 10.000 registros.');
  exigirEmision_(JSON.stringify(emision).length <= 5000000, 'PAYLOAD_TOO_LARGE', 'Divide la carga en lotes menores antes de guardar.');
  emision.datos.forEach(function(row, index) {
    exigirEmision_(Array.isArray(row) && row.length === EMISION_COLUMNAS_[emision.modulo] && row.every(function(v) {
      return typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v)) || v === null;
    }), 'INVALID_ROW', 'Hay registros con una estructura inválida. Revisa el lote antes de guardar.');
    validarRegistroServidor_(emision.modulo, row, index + 1);
  });
}

/** Repite las comprobaciones básicas del formulario sin transformar datos. */
function validarRegistroServidor_(modulo, row, numero) {
  const error = function(ok, detalle) { exigirEmision_(ok, 'INVALID_ROW', 'Registro ' + numero + ': ' + detalle); };
  const texto = function(i) { return String(row[i] == null ? '' : row[i]).trim(); };
  const obligatorios = modulo === 'licencias' ? [2,3,4,5,6,7,8,9,10,11,12,13,14] :
    modulo === 'permisos' ? [2,3,4,5,6,9,10,11,12,13,14,17] : [2,3,4,5,6,9,10,11,12,14,15,16,18,19,20,21];
  error(obligatorios.every(function(i) { return texto(i) !== ''; }), 'faltan datos obligatorios. Revisa el formulario.');
  const run = texto(2);
  error(/^\d{7,8}$/.test(run), 'el RUN no es válido.');
  let suma = 0, multiplicador = 2;
  for (let i = run.length - 1; i >= 0; i--) { suma += Number(run[i]) * multiplicador; multiplicador = multiplicador === 7 ? 2 : multiplicador + 1; }
  const resto = 11 - suma % 11;
  error(texto(3).toUpperCase() === (resto === 11 ? '0' : resto === 10 ? 'K' : String(resto)), 'el dígito verificador no corresponde al RUN.');
  const fechas = modulo === 'licencias' ? [6,7,9] : modulo === 'permisos' ? [11,13,14] : [11,15,16,20];
  const fechasUTC = {};
  fechas.forEach(function(i) {
    const partes = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texto(i));
    error(Boolean(partes), 'hay una fecha inválida.');
    const fecha = new Date(Date.UTC(Number(partes[3]), Number(partes[2]) - 1, Number(partes[1])));
    error(fecha.getUTCFullYear() === Number(partes[3]) && fecha.getUTCMonth() === Number(partes[2]) - 1 && fecha.getUTCDate() === Number(partes[1]), 'hay una fecha que no existe en el calendario.');
    fechasUTC[i] = fecha.getTime();
  });
  const rango = modulo === 'licencias' ? [7,9] : modulo === 'permisos' ? [13,14] : [15,16];
  error(fechasUTC[rango[0]] <= fechasUTC[rango[1]], 'la fecha de término es anterior al inicio.');
  if (modulo === 'licencias') {
    const dias = Number(texto(8));
    error(Number.isInteger(dias) && dias > 0, 'la cantidad de días debe ser un entero positivo.');
    error(fechasUTC[9] - fechasUTC[7] === (dias - 1) * 86400000, 'el término no corresponde a la cantidad de días.');
  }
  if (modulo === 'calificaciones') error(Number.isFinite(Number(texto(14))) && Number(texto(14)) >= 0 && Number(texto(14)) <= 100, 'el puntaje debe estar entre 0 y 100.');
  if (modulo === 'permisos' && texto(17) === '13') error(texto(18) !== '', 'completa la descripción de Otro Motivo.');
}
function extraerDocumento_(emision) {
  const fila = emision.datos[0] || [];
  if (emision.modulo === 'licencias') return { tipo: 'Licencia', numero: fila[5] || 'S/N', fecha: fila[6] || '' };
  return { tipo: fila[9] || 'Documento', numero: fila[10] || 'S/N', fecha: fila[11] || '' };
}
function extraerBusqueda_(emision) {
  const indices = emision.modulo === 'licencias' ? [5, 6] : [9, 10, 11];
  return Array.from(new Set(emision.datos.map(function(row) { return indices.map(function(i) { return row[i] || ''; }).join(' '); }))).join(' ');
}
