/**
 * Persiste o actualiza un lote emitido sin crear copias redundantes.
 * - Si el lote ya tiene un ID registrado, actualiza esa fila específica.
 * - Si no tiene ID o es nuevo, genera un nuevo UUID y agrega la fila.
 * - NUNCA borra ni sobreescribe filas anteriores ni de otros usuarios concurrentes.
 * Su firma se conserva para google.script.run.
 */
function guardarEmision(datosJSON) {
  try {
    const lock = LockService.getScriptLock();
    // Esperar hasta 30 segundos en caso de concurrencia con otros usuarios
    lock.waitLock(30000);
    try {
      const sheet = getOrCreateEmisionesSheet_();
      const emision = parsearEmision_(datosJSON);
      
      const emisionIdSolicitado = emision.id ? String(emision.id).trim() : null;
      let filaExistente = null;
      
      if (emisionIdSolicitado) {
        filaExistente = buscarFilaPorId_(sheet, emisionIdSolicitado);
      }
      
      const ahora = new Date();
      
      if (filaExistente && filaExistente >= 2) {
        // ACTUALIZACIÓN DE GUARDADO ÚNICO:
        // Solo actualiza la fila que coincide exactamente con este ID de lote.
        // Las filas anteriores y de otros usuarios quedan completamente intactas.
        const idFinal = emisionIdSolicitado;
        const payloadActualizado = {
          id: idFinal,
          modulo: emision.modulo,
          cantidadRegistros: emision.cantidadRegistros,
          datos: emision.datos
        };
        const jsonAGuardar = JSON.stringify(payloadActualizado);
        
        sheet.getRange(filaExistente, 1, 1, 5).setValues([[
          jsonAGuardar,
          ahora,
          idFinal,
          emision.modulo,
          emision.cantidadRegistros
        ]]);
        
        return {
          success: true,
          id: idFinal,
          isUpdate: true,
          fecha: ahora.toISOString()
        };
      } else {
        // NUEVA EMISIÓN:
        // Se genera un UUID nuevo para este lote de trabajo.
        // Se agrega como fila nueva al final sin tocar los datos anteriores.
        const nuevoId = Utilities.getUuid();
        const payloadNuevo = {
          id: nuevoId,
          modulo: emision.modulo,
          cantidadRegistros: emision.cantidadRegistros,
          datos: emision.datos
        };
        const jsonAGuardar = JSON.stringify(payloadNuevo);
        
        sheet.appendRow([
          jsonAGuardar,
          ahora,
          nuevoId,
          emision.modulo,
          emision.cantidadRegistros
        ]);
        
        return {
          success: true,
          id: nuevoId,
          isUpdate: false,
          fecha: ahora.toISOString()
        };
      }
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    console.error('Error al guardar emisión:', error);
    return {
      success: false,
      error: error.message || String(error)
    };
  }
}

/** Obtiene los últimos lotes válidos para el panel de historial. */
function obtenerHistorialEmisiones() {
  try {
    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      const sheet = getSpreadsheet_().getSheetByName(APP_CONFIG.sheets.emisiones);
      if (!sheet) return [];

      completarMetadatosHistoricos_(sheet);
      const lastRow = sheet.getLastRow();
      if (lastRow < 2) return [];

      const data = sheet.getRange(2, 1, lastRow - 1, 5).getValues();
      const historial = [];
      const limite = APP_CONFIG.historialLimit || 50;

      // Iterar desde el registro más nuevo al más antiguo (incluyendo i = 0, que es la fila 2 de la planilla)
      for (let i = data.length - 1; i >= 0 && historial.length < limite; i--) {
        try {
          const rawJson = data[i][0];
          if (!rawJson) continue;

          const parsed = parsearEmision_(rawJson);
          
          let fechaStr = '';
          const fechaRaw = data[i][1];
          if (fechaRaw instanceof Date) {
            fechaStr = fechaRaw.toISOString();
          } else if (fechaRaw) {
            fechaStr = String(fechaRaw);
          }

          const emisionId = String(data[i][2] || parsed.id || '').trim();
          if (!emisionId) continue;

          historial.push({
            id: emisionId,
            fecha: fechaStr,
            modulo: data[i][3] || parsed.modulo,
            cantidad: data[i][4] !== '' ? data[i][4] : parsed.cantidadRegistros,
            documento: extraerDocumento_(parsed)
          });
        } catch (error) {
          console.warn('Se omitió una emisión con JSON inválido en la fila ' + (i + 2));
        }
      }
      return historial;
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    console.error('Error al obtener historial:', error);
    return [];
  }
}

/** Recupera un lote sólo cuando el usuario decide restaurarlo. */
function obtenerEmisionPorId(emisionId) {
  try {
    if (!emisionId) return null;
    const idLimpio = String(emisionId).trim();
    if (!idLimpio) return null;

    const sheet = getSpreadsheet_().getSheetByName(APP_CONFIG.sheets.emisiones);
    if (!sheet) return null;

    const row = buscarFilaPorId_(sheet, idLimpio);
    if (!row) return null;

    const parsed = parsearEmision_(sheet.getRange(row, 1).getValue());
    return {
      id: idLimpio,
      modulo: parsed.modulo,
      cantidadRegistros: parsed.cantidadRegistros,
      datos: parsed.datos
    };
  } catch (error) {
    console.error('Error al recuperar emisión:', error);
    return null;
  }
}

/** Elimina una emisión identificada por un ID estable con verificación estricta. */
function eliminarEmisionBd(emisionId) {
  try {
    if (!emisionId) return false;
    const idLimpio = String(emisionId).trim();
    if (!idLimpio || idLimpio === 'null' || idLimpio === 'undefined') return false;

    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      const sheet = getSpreadsheet_().getSheetByName(APP_CONFIG.sheets.emisiones);
      if (!sheet) return false;

      const row = buscarFilaPorId_(sheet, idLimpio);
      if (!row) return false;

      // Verificación estricta de seguridad: confirmar que la celda coincide con el ID
      const celdaId = String(sheet.getRange(row, 3).getValue()).trim();
      if (celdaId !== idLimpio) {
        console.warn('ID en celda no coincide con el ID solicitado para eliminar.');
        return false;
      }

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
  sheet.appendRow(['DATOS_JSON', 'FECHA', 'EMISION_ID', 'MODULO', 'CANTIDAD']);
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
    const tieneId = row[2] && String(row[2]).trim() !== '';
    const tieneModulo = row[3] && String(row[3]).trim() !== '';
    const tieneCantidad = row[4] !== '';

    if (tieneId && tieneModulo && tieneCantidad) {
      return [row[2], row[3], row[4]];
    }

    try {
      const parsed = parsearEmision_(row[0]);
      changed = true;
      return [
        tieneId ? row[2] : Utilities.getUuid(),
        row[3] || parsed.modulo,
        row[4] !== '' ? row[4] : parsed.cantidadRegistros
      ];
    } catch (error) {
      return [
        tieneId ? row[2] : Utilities.getUuid(),
        row[3] || 'desconocido',
        row[4] !== '' ? row[4] : 0
      ];
    }
  });

  if (changed) {
    sheet.getRange(2, 3, metadata.length, 3).setValues(metadata);
  }
}

function buscarFilaPorId_(sheet, emisionId) {
  if (!emisionId) return null;
  const idBuscado = String(emisionId).trim();
  if (!idBuscado || idBuscado === 'null' || idBuscado === 'undefined') {
    return null;
  }

  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return null;

  const match = sheet.getRange(2, 3, lastRow - 1, 1)
    .createTextFinder(idBuscado)
    .matchEntireCell(true)
    .findNext();

  if (!match) return null;

  const fila = match.getRow();
  const celdaVal = String(sheet.getRange(fila, 3).getValue()).trim();
  return celdaVal === idBuscado ? fila : null;
}

function parsearEmision_(datosEntrada) {
  let parsed = datosEntrada;
  if (typeof datosEntrada === 'string') {
    try {
      parsed = JSON.parse(datosEntrada);
    } catch (e) {
      throw new Error('El lote de emisión no tiene un JSON válido.');
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('El lote de emisión no tiene un formato válido.');
  }

  const modulo = String(parsed.modulo || '').trim() || 'desconocido';
  const datos = Array.isArray(parsed.datos) ? parsed.datos : [];
  const cantidad = Number(parsed.cantidadRegistros) || datos.length;
  const id = parsed.id ? String(parsed.id).trim() : null;

  return {
    id: id,
    modulo: modulo,
    cantidadRegistros: cantidad,
    datos: datos
  };
}

function extraerDocumento_(emision) {
  const fila = (emision && Array.isArray(emision.datos) && emision.datos[0]) ? emision.datos[0] : [];
  if (emision && emision.modulo === 'licencias') {
    return { tipo: 'Licencia', numero: fila[5] || 'S/N', fecha: fila[6] || '' };
  }
  return { tipo: fila[9] || 'Documento', numero: fila[10] || 'S/N', fecha: fila[11] || '' };
}
