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

function claveDocumento_(modulo, fila) {
  const limpio = function(v) { return String(v == null ? '' : v).trim().toUpperCase().replace(/\s+/g, ' '); };
  return JSON.stringify([modulo].concat((modulo === 'licencias' ? [5,6] : [5,9,10,11]).map(function(i) { return limpio(fila[i]); })));
}
// Clasificación por documento, independiente del JSON SIAPER y de sus versiones.
function estadosIngresoDocumentos_(spreadsheet) {
  const sheet = (spreadsheet || getSpreadsheet_()).getSheetByName('EmisionesEstado');
  const estados = new Map();
  if (sheet && sheet.getLastRow() > 1) sheet.getRange(2,1,sheet.getLastRow()-1,4).getValues().forEach(function(r,i) {
    estados.set(String(r[0]), { ingresado:r[1] === true || r[1] === 'true', estadoFecha:r[2] instanceof Date ? r[2].toISOString() : String(r[2] || ''), estadoRevision:Number(r[3]) || 0, fila:i+2 });
  });
  return estados;
}
function establecerIngresoDocumento(clave, ingresado, revision) {
  try {
    exigirEmision_(typeof clave === 'string' && clave.length < 1000 && typeof ingresado === 'boolean' && Number.isInteger(revision) && revision >= 0, 'INVALID_STATUS', 'Estado de ingreso inválido. Actualiza el historial.');
    return conLockEmisiones_(function() {
      const ss = getSpreadsheet_();
      // Sólo categorizar documentos que existen, incluidos los conservados en respaldos.
      let existe = false;
      [APP_CONFIG.sheets.emisiones,'EmisionesRespaldo'].forEach(function(nombre) {
        const sheet = ss.getSheetByName(nombre);
        if (!sheet || sheet.getLastRow() < 2) return;
        sheet.getRange(2,1,sheet.getLastRow()-1,Math.max(5,sheet.getLastColumn())).getValues().forEach(function(row) {
          try {
            const contenido = nombre === 'EmisionesRespaldo' ? JSON.parse(leerJsonFila_(row)).original : row;
            const lote = parsearEmision_(leerJsonFila_(contenido));
            if (lote.datos.some(function(r) { return claveDocumento_(lote.modulo,r) === clave; })) existe = true;
          } catch(error) { /* Conservar filas históricas ilegibles. */ }
        });
      });
      exigirEmision_(existe,'NOT_FOUND','El documento ya no está disponible. Actualiza el historial.');
      const actual = estadosIngresoDocumentos_().get(clave) || {estadoRevision:0};
      exigirEmision_(actual.estadoRevision === revision,'CONFLICT','Otra sesión cambió esta categoría. Actualiza el historial antes de marcarla.');
      let sheet = ss.getSheetByName('EmisionesEstado');
      if (!sheet) {
        sheet = ss.insertSheet('EmisionesEstado');
        sheet.getRange(1,1,1,4).setValues([['DOCUMENTO_CLAVE','YA_INGRESADO','ESTADO_FECHA','ESTADO_REVISION']]);
      }
      const fecha = new Date().toISOString();
      sheet.getRange(actual.fila || Math.max(2,sheet.getLastRow()+1),1,1,4).setValues([[clave,ingresado,fecha,revision+1]]);
      return respuestaEmision_(true,{claveDocumento:clave,ingresado:ingresado,estadoFecha:fecha,estadoRevision:revision+1});
    });
  } catch(error) { return falloEmision_(error,'categorizar documento'); }
}

function contenidoEmision_(modulo, datos) {
  // Igualdad de todas las celdas, independiente del orden de los funcionarios.
  return JSON.stringify([modulo,datos.map(function(r){return JSON.stringify(r);}).sort()]);
}
function entradasDocumento_(sheet, emision) {
  const key = claveDocumento_(emision.modulo, emision.datos[0]);
  const filas = sheet.getLastRow() < 2 ? [] : sheet.getRange(2, 1, sheet.getLastRow()-1, Math.max(5,sheet.getLastColumn())).getValues();
  const result = [];
  filas.forEach(function(row, i) {
    if (!row[0]) return;
    try {
      const p = parsearEmision_(leerJsonFila_(row));
      if (p.modulo !== emision.modulo) return;
      const datos = p.datos.filter(function(r) { return claveDocumento_(p.modulo,r) === key; });
      if (datos.length) result.push({ row:i+2, id:String(row[2]), version:p.version, requestId:p.requestId, fecha:row[1] instanceof Date ? row[1].toISOString() : String(row[1]), datos:datos, mixto:datos.length !== p.datos.length });
    } catch (error) { console.warn('[SIAPER] Se conserva un registro histórico ilegible.'); }
  });
  return result.sort(function(a,b) { return (Date.parse(b.fecha)||0)-(Date.parse(a.fecha)||0) || b.row-a.row; });
}
function resumenGuardado_(emision, entradas) {
  const mayor = entradas.slice().sort(function(a,b) { return b.datos.length-a.datos.length; })[0];
  const cuenta = function(datos) {
    const mapa = new Map();
    datos.forEach(function(r) {
      // Preservar cada funcionario y su cantidad de registros; las fechas/datos
      // se pueden corregir sin sustituir personas. La versión previa se respalda.
      const cols = [2,3];
      const key = JSON.stringify(cols.map(function(i) { const value=String(r[i]==null?'':r[i]).trim().toUpperCase(); return i===2 ? value.replace(/^0+/,'') : value; }));
      mapa.set(key,(mapa.get(key)||0)+1);
    });
    return mapa;
  };
  const nuevos = cuenta(emision.datos);
  const referenciaIntegra=new Map();
  [mayor,entradas[0]].filter(Boolean).forEach(function(e){cuenta(e.datos).forEach(function(n,key){referenciaIntegra.set(key,Math.max(n,referenciaIntegra.get(key)||0));});});
  let faltantes = 0;
  referenciaIntegra.forEach(function(n,key){faltantes+=Math.max(0,n-(nuevos.get(key)||0));});
  const referencia = function(e) { return e ? { id:e.id, version:e.version, fecha:e.fecha, cantidad:e.datos.length } : null; };
  return { documento:extraerDocumento_(emision), cantidad:emision.datos.length, anterior:referencia(entradas[0]), mayor:referencia(mayor), faltantes:faltantes,
    revision:JSON.stringify(entradas.map(function(e) { return [e.id,e.version,e.fecha,e.datos.length]; })) };
}
function prepararGuardadoEmision(datosJSON) {
  try {
    const e = parsearEmision_(datosJSON); validarPayloadEmision_(e);
    exigirEmision_(e.modulo === 'licencias' || e.datos.every(function(r) { return claveDocumento_(e.modulo,r) === claveDocumento_(e.modulo,e.datos[0]); }), 'MIXED_DOCUMENTS', 'El lote mezcla documentos. Separa sus registros por decreto antes de guardar.');
    return conLockEmisiones_(function() { return respuestaEmision_(true,resumenGuardado_(e,e.modulo === 'licencias' ? [] : entradasDocumento_(getOrCreateEmisionesSheet_(),e))); });
  } catch(error) { return falloEmision_(error,'preparar guardado'); }
}

/** Migración única, con el mismo bloqueo que usan los tres usuarios al guardar. */
function optimizarHistorialEmisiones_() {
  const ss=getSpreadsheet_();
  let control=ss.getSheetByName('EmisionesControl');
  if (control && control.getRange(1,1).getValue()==='SIAPER_OPTIMIZADO_V1') return;
  const sheet=ss.getSheetByName(APP_CONFIG.sheets.emisiones);
  if (!sheet || sheet.getLastRow()<2) return;
  const source=sheet.getRange(1,1,sheet.getLastRow(),Math.max(8,sheet.getLastColumn())).getValues();
  const grupos=new Map(); const ilegibles=[];
  source.slice(1).forEach(function(row,i) {
    if (!row[0]) return;
    try {
      const p=parsearEmision_(leerJsonFila_(row)); const partes=new Map();
      p.datos.forEach(function(r) { const k=p.modulo==='licencias' ? JSON.stringify(['licencias',row[2]]) : claveDocumento_(p.modulo,r); if (!partes.has(k)) partes.set(k,[]); partes.get(k).push(r); });
      partes.forEach(function(datos,key) {
        if (!grupos.has(key)) grupos.set(key,[]);
        grupos.get(key).push({original:row,datos:datos,modulo:p.modulo,version:p.version,id:String(row[2]),fecha:row[1],pos:i,mixto:partes.size>1});
      });
    } catch(error) { ilegibles.push(row); }
  });
  // Confirmar copia íntegra ANTES de sustituir filas de la hoja activa.
  const nombreBackup='EmisionesAntesOpt_'+Utilities.getUuid().slice(0,8);
  const backup=ss.insertSheet(nombreBackup);
  if (backup.getMaxColumns()<source[0].length) backup.insertColumnsAfter(backup.getMaxColumns(),source[0].length-backup.getMaxColumns());
  if (backup.getMaxRows()<source.length) backup.insertRowsAfter(backup.getMaxRows(),source.length-backup.getMaxRows());
  backup.getRange(1,1,source.length,source[0].length).setNumberFormat('@').setValues(source.map(function(row){return row.map(function(v){return v instanceof Date ? v.toISOString() : v;});}));
  SpreadsheetApp.flush();
  let archivo=ss.getSheetByName('EmisionesRespaldo');
  if (!archivo) archivo=ss.insertSheet('EmisionesRespaldo');
  asegurarEncabezadosDeEmisiones_(archivo);
  const chunkRow=function(json,meta) {
    meta=meta.map(function(v){return v instanceof Date ? v.toISOString() : v;});
    const chunks=[]; for(let j=0;j<json.length;j+=JSON_CHUNK_) chunks.push(json.slice(j,j+JSON_CHUNK_));
    return [chunks[0]].concat(meta,chunks.slice(1).map(function(c){return 'SIAPER_CHUNK:'+c;}));
  };
  const activos=[]; const versiones=[]; const indice=[];
  const usados=new Set();
  grupos.forEach(function(items,key) {
    // Preferir más registros; la fecha desempata. Las otras versiones se conservan.
    items.sort(function(a,b){return b.datos.length-a.datos.length || (new Date(b.fecha).getTime()||0)-(new Date(a.fecha).getTime()||0) || b.pos-a.pos;});
    const elegido=items[0]; const ultimo=items.slice().sort(function(a,b){return (new Date(b.fecha).getTime()||0)-(new Date(a.fecha).getTime()||0) || b.pos-a.pos;})[0];
    const vistos=new Set();
    items.forEach(function(item,index) {
      const keyDatos=JSON.stringify(item.datos); if(vistos.has(keyDatos) && item.datos.length<APP_CONFIG.backupProtectedRecordCount) return; vistos.add(keyDatos);
      let id=item.id;
      if(item.mixto || usados.has(id) || !idValido_(id)) id=Utilities.getUuid();
      usados.add(id);
      const payload={id:id,modulo:item.modulo,datos:item.datos,cantidadRegistros:item.datos.length,version:item.version,fecha:item.fecha instanceof Date ? item.fecha.toISOString() : String(item.fecha)};
      const fila=chunkRow(JSON.stringify(payload),[item.fecha,id,item.modulo,item.datos.length]);
      if(index===0) activos.push(fila);
      else versiones.push(chunkRow(JSON.stringify({original:fila,motivo:'Versión histórica conservada al optimizar '+extraerDocumento_(payload).numero}),[item.fecha,Utilities.getUuid(),item.modulo,item.datos.length]));
    });
    indice.push([key,extraerDocumento_({modulo:elegido.modulo,datos:elegido.datos}).numero,elegido.datos.length,ultimo.datos.length,ultimo.fecha instanceof Date ? ultimo.fecha.toISOString() : String(ultimo.fecha),nombreBackup]);
  });
  const escribirBloque=function(dest,start,rows) {
    if(!rows.length)return;
    const width=Math.max(8,dest.getLastColumn(),...rows.map(function(r){return r.length;}));
    asegurarColumnasJson_(dest,width);
    if(dest.getMaxRows()<start+rows.length-1) dest.insertRowsAfter(dest.getMaxRows(),start+rows.length-1-dest.getMaxRows());
    const values=rows.map(function(r){return r.concat(Array(width-r.length).fill(''));});
    dest.getRange(start,1,values.length,width).setNumberFormat('@').setValues(values);
  };
  escribirBloque(archivo,archivo.getLastRow()+1,versiones);
  SpreadsheetApp.flush();
  const filas=activos.concat(ilegibles);
  while(filas.length<source.length-1) filas.push([]);
  escribirBloque(sheet,2,filas);
  SpreadsheetApp.flush();
  if(!control) control=ss.insertSheet('EmisionesControl');
  control.getRange(1,1,1,6).setValues([['SIAPER_OPTIMIZADO_V1','Completado',activos.length,versiones.length,new Date().toISOString(),nombreBackup]]);
  if(indice.length) control.getRange(3,1,indice.length,6).setValues(indice);
}
function optimizarHistorialEmisiones() {
  try { return conLockEmisiones_(function(){optimizarHistorialEmisiones_();return respuestaEmision_(true,{optimizado:true});}); }
  catch(error){return falloEmision_(error,'optimizar historial');}
}

function guardarEmision(datosJSON) {
  try {
    const emision = parsearEmision_(datosJSON);
    validarPayloadEmision_(emision);
    return conLockEmisiones_(function() {
      const sheet = getOrCreateEmisionesSheet_();
      exigirEmision_(emision.modulo === 'licencias' || emision.datos.every(function(r) { return claveDocumento_(emision.modulo,r) === claveDocumento_(emision.modulo,emision.datos[0]); }), 'MIXED_DOCUMENTS', 'El lote mezcla documentos. Separa sus registros por decreto antes de guardar.');
      let id = emision.id || Utilities.getUuid();
      let row = buscarFilaPorId_(sheet, id);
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
        exigirEmision_(emision.modulo === 'licencias' || claveDocumento_(actual.modulo,actual.datos[0]) === claveDocumento_(emision.modulo,emision.datos[0]), 'DOCUMENT_CHANGED', 'El documento cambió. Guarda el nuevo decreto como un lote independiente; el anterior se conserva.');
        if (contenidoEmision_(actual.modulo,actual.datos) === contenidoEmision_(emision.modulo,emision.datos)) return respuestaEmision_(true,{id:id,version:actual.version,isUpdate:true,fecha:actual.fecha,sinCambios:true,documento:extraerDocumento_(actual),cantidad:actual.datos.length},'Sin cambios.');
      } else {
        exigirEmision_(emision.version === 0, 'NOT_FOUND', 'El lote ya no está disponible. Conserva tus cambios como un lote nuevo.');
      }
      const entradas = emision.modulo === 'licencias' ? [] : entradasDocumento_(sheet,emision);
      const reintento=entradas.find(function(e){return e.requestId===emision.requestId;});
      if(reintento){
        exigirEmision_(JSON.stringify(reintento.datos)===JSON.stringify(emision.datos),'REQUEST_MISMATCH','La solicitud pendiente cambió. Recupera el lote antes de continuar.');
        return respuestaEmision_(true,{id:reintento.id,version:reintento.version,isUpdate:true,fecha:reintento.fecha,documento:extraerDocumento_(emision),cantidad:reintento.datos.length},'Guardado confirmado.');
      }
      const previo = resumenGuardado_(emision,entradas);
      exigirEmision_(!emision.revisionDocumento || emision.revisionDocumento === previo.revision, 'CONFLICT', 'El decreto cambió mientras confirmabas. Revisa nuevamente el guardado.');
      exigirEmision_(!previo.faltantes || (emision.permitirFaltantes === true && emision.revisionDocumento === previo.revision), 'MISSING_RECORDS', 'El lote omite '+previo.faltantes+' registro(s) de la versión más completa ('+(previo.mayor ? previo.mayor.cantidad : 0)+'). Recupera esa versión o confirma Guardar de igual forma. No se sobrescribió ningún registro.');
      const igual = entradas.find(function(e) { return !e.mixto && contenidoEmision_(emision.modulo,e.datos) === contenidoEmision_(emision.modulo,emision.datos); });
      if (igual) return respuestaEmision_(true,{ id:igual.id,version:igual.version,isUpdate:true,fecha:igual.fecha,sinCambios:true,documento:previo.documento,cantidad:igual.datos.length },'El mismo contenido ya está guardado.');
      if(!row && entradas.some(function(e){return !e.mixto;})) {
        exigirEmision_(Boolean(emision.revisionDocumento),'RELOAD_REQUIRED','El documento ya tiene un lote. Recarga la app y confirma su actualización antes de guardar.');
        const destino=entradas.filter(function(e){return !e.mixto;}).sort(function(a,b){return b.datos.length-a.datos.length;})[0];
        id=destino.id; row=destino.row; actual=parsearEmision_(leerJsonFila_(leerFila_(sheet,row)));
      }
      const ahora = new Date();
      const payload = { id: id, modulo: emision.modulo, cantidadRegistros: emision.datos.length, datos: emision.datos,
        version: actual ? actual.version + 1 : 1, requestId: emision.requestId, fecha: ahora.toISOString() };
      if (row) respaldarFila_(sheet, row, 'Antes de actualizar');
      escribirFila_(sheet, row || sheet.getLastRow() + 1, JSON.stringify(payload), [ahora, id, payload.modulo, payload.cantidadRegistros]);
      return respuestaEmision_(true, { id: id, version: payload.version, isUpdate: Boolean(row), fecha: payload.fecha, documento:previo.documento,cantidad:payload.datos.length }, 'Lote guardado.');
    });
  } catch (error) { return falloEmision_(error, 'guardarEmision'); }
}

/** Todos los resúmenes; la búsqueda se realiza en memoria en el navegador. */
function obtenerHistorialEmisiones(verRespaldos, incluirAnteriores) {
  try {
    return conLockEmisiones_(function() {
      const ss = getSpreadsheet_();
      if (!verRespaldos) optimizarHistorialEmisiones_();
      if (typeof ejecutarRetencionRespaldos_==='function') ejecutarRetencionRespaldos_();
      const sheet = ss.getSheetByName(verRespaldos ? 'EmisionesRespaldo' : APP_CONFIG.sheets.emisiones);
      if (!sheet) return respuestaEmision_(true, { items: [], omitidos: 0 });
      if (!verRespaldos) completarMetadatosHistoricos_(sheet);
      const data = (sheet.getLastRow() < 2 ? [] : sheet.getRange(2, 1, sheet.getLastRow() - 1, Math.max(5, sheet.getLastColumn())).getValues()).map(function(row){return {row:row,respaldo:Boolean(verRespaldos)};});
      if(!verRespaldos && incluirAnteriores) {
        const archivo=ss.getSheetByName('EmisionesRespaldo');
        if(archivo && archivo.getLastRow()>1) archivo.getRange(2,1,archivo.getLastRow()-1,Math.max(5,archivo.getLastColumn())).getValues().forEach(function(row){data.push({row:row,respaldo:true});});
      }
      let omitidos = 0;
      const historial = [];
      const estadosIngreso = estadosIngresoDocumentos_();
      const activos=new Set();
      data.forEach(function(entry) {
        const row=entry.row, esRespaldo=entry.respaldo;
        if (!row[0]) return;
        try {
          const parsed = esRespaldo ? JSON.parse(leerJsonFila_(row)) : parsearEmision_(leerJsonFila_(row));
          const lote = esRespaldo ? parsearEmision_(leerJsonFila_(parsed.original)) : parsed;
          const fecha = row[1] instanceof Date ? row[1].toISOString() : String(row[1] || '');
          const grupos = new Map();
          lote.datos.forEach(function(r) { const key=lote.modulo === 'licencias' ? 'licencias' : claveDocumento_(lote.modulo,r); if (!grupos.has(key)) grupos.set(key,[]); grupos.get(key).push(r); });
          grupos.forEach(function(datos,key) {
            const clave=claveDocumento_(lote.modulo,datos[0]);
            if(!esRespaldo) activos.add(clave);
            if(esRespaldo && !verRespaldos && !activos.has(clave)) return;
            const parte={modulo:lote.modulo,datos:datos};
            historial.push({ id:String(row[2]),fecha:fecha,modulo:lote.modulo,cantidad:datos.length,version:lote.version,
              ingresado:Boolean((estadosIngreso.get(clave) || {}).ingresado),estadoFecha:(estadosIngreso.get(clave) || {}).estadoFecha || '',estadoRevision:(estadosIngreso.get(clave) || {}).estadoRevision || 0,
              documento:extraerDocumento_(parte),claveDocumento:clave,documentoClave:grupos.size>1 ? key : null, mixto:grupos.size>1,
              busqueda:extraerBusqueda_(parte),respaldo:esRespaldo,motivo:parsed.motivo||'' });
          });
        } catch (error) { omitidos++; console.warn('[SIAPER] Emisión ilegible; se conserva intacta.'); }
      });
      historial.sort(function(a, b) { return (Date.parse(b.fecha) || 0) - (Date.parse(a.fecha) || 0); });
      return respuestaEmision_(true, { items: historial, omitidos: omitidos, retencionDias:APP_CONFIG.backupRetentionDays, registrosProtegidos:APP_CONFIG.backupProtectedRecordCount });
    });
  } catch (error) { return falloEmision_(error, 'historial'); }
}
function obtenerEmisionPorId(emisionId, esRespaldo, documentoClave) {
  try {
    exigirEmision_(idValido_(emisionId), 'INVALID_ID', 'Identificador de lote inválido.');
    return conLockEmisiones_(function() {
      const sheet = getSpreadsheet_().getSheetByName(esRespaldo ? 'EmisionesRespaldo' : APP_CONFIG.sheets.emisiones);
      const row = sheet ? buscarFilaPorId_(sheet, emisionId) : null;
      exigirEmision_(row, 'NOT_FOUND', 'No se encontró el lote. Actualiza el historial.');
      let raw = leerJsonFila_(leerFila_(sheet, row));
      if (esRespaldo) raw = leerJsonFila_(JSON.parse(raw).original);
      const parsed = parsearEmision_(raw);
      const datos = documentoClave ? parsed.datos.filter(function(r) { return claveDocumento_(parsed.modulo,r)===documentoClave; }) : parsed.datos;
      exigirEmision_(datos.length>0,'NOT_FOUND','No se encontró este documento dentro del lote.');
      return respuestaEmision_(true, { id: esRespaldo || documentoClave ? null : emisionId, modulo: parsed.modulo,
        cantidadRegistros: datos.length, datos: datos, version: esRespaldo || documentoClave ? 0 : parsed.version });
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
    version: parsed.version === undefined ? 0 : parsed.version, requestId: parsed.requestId, fecha: parsed.fecha, revisionDocumento:parsed.revisionDocumento, permitirFaltantes:parsed.permitirFaltantes === true };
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
  error(/^\d{4,8}$/.test(run) && Number(run)>=1000, 'el RUN no es válido.');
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
    const codigos={10:['1','2','3','4','5','6','7'],11:['1','2'],12:['1','2','3'],13:['0','1'],14:['0','1']};
    Object.keys(codigos).forEach(function(i){error(codigos[i].includes(texto(Number(i))),'código de licencia inválido en la columna '+(Number(i)+1)+'.');});
  }
  if (modulo === 'calificaciones') error(Number.isFinite(Number(texto(14))) && Number(texto(14)) >= 0 && Number(texto(14)) <= 100, 'el puntaje debe estar entre 0 y 100.');
  if (modulo === 'calificaciones') error(['1','2','3','4'].includes(texto(12)),'lista de calificación inválida.');
  if(modulo==='permisos') {
    const tipo=texto(12),motivos={'1':['1','2','3','4','5','6','7','13','16'],'3':['-1'],'9':['-1'],'10':['8','9','10','13'],'11':['-1'],'12':['11','12','15'],'13':['-1']};
    error(Boolean(motivos[tipo]) && motivos[tipo].includes(texto(17)),'el motivo no corresponde al tipo de permiso.');
    const entero=function(i,min,max){error(/^\d+$/.test(texto(i)) && Number(texto(i))>=min && Number(texto(i))<=max,'valor fuera de rango en la columna '+(i+1)+'.');};
    if(['1','12'].includes(tipo)) entero(16,1,14);
    if(tipo==='9' && texto(19)!=='') error(['0','1'].includes(texto(19)),'la certificación IND debe ser 0, 1 o no informada.');
    if(tipo==='11') entero(20,1,12);
    if(['11','12'].includes(tipo)){
      entero(21,0,31);entero(22,0,44);entero(23,0,59);
      if(tipo==='12') error(Number(texto(21))+Number(texto(22))+Number(texto(23))>0,'en descanso complementario debes informar días, horas o minutos efectivos mayores a 0 (errores SIAPER 529 y 531).');
    }
    if(tipo==='13'){error(['1','2'].includes(texto(24)),'beneficiario posnatal inválido.');error(['0','1'].includes(texto(25)),'reintegro posnatal inválido.');entero(26,0,18);entero(27,0,14);}
  }
  // Columna S (Otro Motivo): opcional si consta en el acto, instructivo p. 14.
}
function extraerDocumento_(emision) {
  const fila = emision.datos[0] || [];
  if (emision.modulo === 'licencias') return { tipo: 'Licencia', numero: fila[5] || 'S/N', fecha: fila[6] || '' };
  return { tipo: fila[9] || 'Documento', numero: fila[10] || 'S/N', fecha: fila[11] || '', servicio: fila[5] || '' };
}
function extraerBusqueda_(emision) {
  const indices = emision.modulo === 'licencias' ? [5, 6] : [9, 10, 11];
  return Array.from(new Set(emision.datos.map(function(row) { return indices.map(function(i) { return row[i] || ''; }).join(' '); }))).join(' ');
}
