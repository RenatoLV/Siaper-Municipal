/**
 * Persiste un lote emitido. Su firma se conserva para google.script.run.
 */
function guardarEmision(datosJSON) {
  try {
    const emision = parsearEmision_(datosJSON);
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      const sheet = getOrCreateEmisionesSheet_();
      sheet.appendRow([
        datosJSON,
        new Date(),
        Utilities.getUuid(),
        emision.modulo,
        emision.cantidadRegistros
      ]);
    } finally {
      lock.releaseLock();
    }
    return true;
  } catch (error) {
    console.error('Error al guardar emisión:', error);
    return false;
  }
}

/** Obtiene los últimos lotes válidos para el panel de historial. */
function obtenerHistorialEmisiones() {
  try {
    const sheet = getSpreadsheet_().getSheetByName(APP_CONFIG.sheets.emisiones);
    if (!sheet) return [];

    completarMetadatosHistoricos_(sheet);
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return [];
    const data = sheet.getRange(2, 1, lastRow - 1, 5).getValues();
    const historial = [];
    for (let i = data.length - 1; i >= 1 && historial.length < APP_CONFIG.historialLimit; i--) {
      try {
        const parsed = parsearEmision_(data[i][0]);
        historial.push({
          id: data[i][2],
          fecha: String(data[i][1]),
          modulo: data[i][3] || parsed.modulo,
          cantidad: data[i][4] || parsed.cantidadRegistros,
          documento: extraerDocumento_(parsed)
        });
      } catch (error) {
        console.warn('Se omitió una emisión con JSON inválido en la fila ' + (i + 1));
      }
    }
    return historial;
  } catch (error) {
    console.error('Error al obtener historial:', error);
    return [];
  }
}

/** Recupera un lote sólo cuando el usuario decide restaurarlo. */
function obtenerEmisionPorId(emisionId) {
  try {
    const sheet = getSpreadsheet_().getSheetByName(APP_CONFIG.sheets.emisiones);
    if (!sheet) return null;
    completarMetadatosHistoricos_(sheet);
    const row = buscarFilaPorId_(sheet, emisionId);
    if (!row) return null;
    const parsed = parsearEmision_(sheet.getRange(row, 1).getValue());
    return { id: emisionId, modulo: parsed.modulo, datos: parsed.datos };
  } catch (error) {
    console.error('Error al recuperar emisión:', error);
    return null;
  }
}

/** Elimina una emisión identificada por un ID estable. */
function eliminarEmisionBd(emisionId) {
  try {
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      const sheet = getSpreadsheet_().getSheetByName(APP_CONFIG.sheets.emisiones);
      if (!sheet) return false;

      completarMetadatosHistoricos_(sheet);
      const row = buscarFilaPorId_(sheet, emisionId);
      if (!row) return false;
      sheet.deleteRow(row);
      return true;
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    console.error('Error al eliminar emisión:', error);
    return false;
  }
}

function getOrCreateEmisionesSheet_() {
  const ss = getSpreadsheet_();
  let sheet = ss.getSheetByName(APP_CONFIG.sheets.emisiones);
  if (sheet) {
    asegurarEncabezadosDeEmisiones_(sheet);
    return sheet;
  }

  sheet = ss.insertSheet(APP_CONFIG.sheets.emisiones);
  sheet.appendRow(['DATOS_JSON', 'FECHA']);
  asegurarEncabezadosDeEmisiones_(sheet);
  return sheet;
}

function asegurarEncabezadosDeEmisiones_(sheet) {
  sheet.getRange(1, 1, 1, 5)
    .setValues([['DATOS_JSON', 'FECHA', 'EMISION_ID', 'MODULO', 'CANTIDAD']])
    .setFontWeight('bold');
}

function completarMetadatosHistoricos_(sheet) {
  asegurarEncabezadosDeEmisiones_(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;

  const data = sheet.getRange(2, 1, lastRow - 1, 5).getValues();
  let changed = false;
  const metadata = data.map(row => {
    if (row[2] && row[3] && row[4] !== '') return row.slice(2, 5);
    try {
      const parsed = parsearEmision_(row[0]);
      changed = true;
      return [row[2] || Utilities.getUuid(), parsed.modulo, parsed.cantidadRegistros];
    } catch (error) {
      return row.slice(2, 5);
    }
  });
  if (changed) sheet.getRange(2, 3, metadata.length, 3).setValues(metadata);
}

function buscarFilaPorId_(sheet, emisionId) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return null;
  const match = sheet.getRange(2, 3, lastRow - 1, 1)
    .createTextFinder(String(emisionId))
    .matchEntireCell(true)
    .findNext();
  return match ? match.getRow() : null;
}

function parsearEmision_(datosJSON) {
  const parsed = JSON.parse(datosJSON);
  if (!parsed || !Array.isArray(parsed.datos) || !parsed.modulo) {
    throw new Error('El lote de emisión no tiene un formato válido.');
  }
  return {
    modulo: parsed.modulo,
    cantidadRegistros: Number(parsed.cantidadRegistros) || parsed.datos.length,
    datos: parsed.datos
  };
}

function extraerDocumento_(emision) {
  const fila = emision.datos[0] || [];
  if (emision.modulo === 'licencias') {
    return { tipo: 'Licencia', numero: fila[5] || 'S/N', fecha: fila[6] || '' };
  }
  return { tipo: fila[9] || 'Documento', numero: fila[10] || 'S/N', fecha: fila[11] || '' };
}
