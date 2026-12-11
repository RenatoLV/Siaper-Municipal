/** Borrado definitivo del historial operativo. No crea otro respaldo del borrado. */
function planEliminacionGuardados_(solicitud) {
  exigirEmision_(solicitud && typeof solicitud === 'object', 'INVALID_SELECTION', 'Selecciona los guardados que deseas borrar.');
  const documentos = solicitud.documentos || [], guardados = solicitud.guardados || [];
  exigirEmision_(Array.isArray(documentos) && Array.isArray(guardados) && Boolean(documentos.length) !== Boolean(guardados.length), 'INVALID_SELECTION', 'Selecciona documentos o guardados.');
  documentos.forEach(function(key) {
    let d; try { d = JSON.parse(key); } catch (_) {}
    exigirEmision_(Array.isArray(d) && d.length === 5 && ['permisos','calificaciones'].includes(d[0]) && d.every(function(x) { return typeof x === 'string'; }), 'INVALID_SELECTION', 'Documento inválido. Actualiza el historial.');
  });
  guardados.forEach(function(g) { exigirEmision_(g && idValido_(g.id) && typeof g.respaldo === 'boolean' && (!g.documentoClave || typeof g.documentoClave === 'string'), 'INVALID_SELECTION', 'Guardado inválido. Actualiza el historial.'); });
  const encontrados = new Set(), cambios = [], resumen = new Map();
  let ilegibles = 0;
  [false,true].forEach(function(respaldo) {
    const sheet = getSpreadsheet_().getSheetByName(respaldo ? 'EmisionesRespaldo' : APP_CONFIG.sheets.emisiones);
    if (!sheet || sheet.getLastRow()<2) return;
    const filas = sheet.getRange(2,1,sheet.getLastRow()-1,Math.max(5,sheet.getLastColumn())).getValues();
    filas.forEach(function(fila, index) {
      if (!fila[0]) return;
      let envoltorio, lote;
      try {
        envoltorio = respaldo ? JSON.parse(leerJsonFila_(fila)) : null;
        lote = parsearEmision_(respaldo ? leerJsonFila_(envoltorio.original) : leerJsonFila_(fila));
      } catch (_) { ilegibles++; return; }
      const seleccionados = guardados.filter(function(g) { return g.id === String(fila[2]) && g.respaldo === respaldo; });
      seleccionados.forEach(function(g) { exigirEmision_(g.version === undefined || g.version === lote.version,'CONFLICT','Un guardado seleccionado cambió desde que abriste el historial. Actualiza antes de borrarlo.'); });
      const quitar = lote.datos.filter(function(r) {
        const key = claveDocumento_(lote.modulo,r);
        const borrar = documentos.includes(key) || seleccionados.some(function(g) { return !g.documentoClave || g.documentoClave === key; });
        if (borrar) {
          documentos.forEach(function(d) { if(d === key) encontrados.add(d); });
          seleccionados.forEach(function(g) { if(!g.documentoClave || g.documentoClave === key) encontrados.add(JSON.stringify(g)); });
          const d = extraerDocumento_({modulo:lote.modulo,datos:[r]});
          resumen.set(key, { modulo:lote.modulo, tipo:d.tipo, numero:d.numero, fecha:d.fecha });
        }
        return borrar;
      });
      if (!quitar.length) return;
      const elegidas = new Set(quitar), restantes = lote.datos.filter(function(r) { return !elegidas.has(r); });
      cambios.push({ sheet:sheet, respaldo:respaldo, row:index+2, fila:fila, lote:lote, envoltorio:envoltorio, restantes:restantes, cantidad:quitar.length });
    });
  });
  exigirEmision_((documentos.length ? documentos : guardados.map(function(g) { return JSON.stringify(g); })).every(function(k) { return encontrados.has(k); }), 'NOT_FOUND', 'Algún guardado ya no está disponible o es ilegible. Actualiza el historial y vuelve a seleccionar.');
  const firma = JSON.stringify([solicitud,cambios.map(function(c) { return [c.respaldo,c.fila]; })]);
  const revision = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,firma,Utilities.Charset.UTF_8).map(function(b) { return ('0'+((b+256)%256).toString(16)).slice(-2); }).join('');
  return { cambios:cambios, revision:revision, documentos:Array.from(resumen.values()), ilegibles:ilegibles,
    actuales:cambios.filter(function(c) { return !c.respaldo; }).length, anteriores:cambios.filter(function(c) { return c.respaldo; }).length,
    registros:cambios.reduce(function(n,c) { return n+c.cantidad; },0) };
}
function prepararEliminacionGuardados(solicitud) {
  try { return conLockEmisiones_(function() {
    const p = planEliminacionGuardados_(solicitud);
    return respuestaEmision_(true,{revision:p.revision,documentos:p.documentos,actuales:p.actuales,anteriores:p.anteriores,registros:p.registros,ilegibles:p.ilegibles});
  }); } catch(error) { return falloEmision_(error,'preparar eliminación'); }
}
function eliminarGuardadosDefinitivamente(solicitud, revision) {
  try { return conLockEmisiones_(function() {
    const p = planEliminacionGuardados_(solicitud);
    exigirEmision_(typeof revision === 'string' && revision === p.revision,'CONFLICT','Los guardados cambiaron después de la revisión. No se borró nada. Actualiza y vuelve a confirmar.');
    let completados = 0;
    const afectados = [];
    try {
      // Descendente para que las eliminaciones no desplacen las filas pendientes.
      p.cambios.sort(function(a,b) { return Number(a.respaldo)-Number(b.respaldo) || b.row-a.row; }).forEach(function(c) {
        if (!c.restantes.length) c.sheet.deleteRow(c.row);
        else {
          const nuevo = Object.assign({},c.lote,{datos:c.restantes,cantidadRegistros:c.restantes.length,version:c.lote.version+1,requestId:null});
          let json = JSON.stringify(nuevo);
          if(c.respaldo) {
            const original = c.envoltorio.original;
            const chunks=[]; for(let i=0;i<json.length;i+=JSON_CHUNK_) chunks.push(json.slice(i,i+JSON_CHUNK_));
            c.envoltorio.original = [chunks[0],original[1],original[2],nuevo.modulo,nuevo.datos.length].concat(chunks.slice(1).map(function(x) { return 'SIAPER_CHUNK:'+x; }));
            json = JSON.stringify(c.envoltorio);
          }
          escribirFila_(c.sheet,c.row,json,[c.fila[1],c.fila[2],nuevo.modulo,nuevo.datos.length]);
        }
        completados++;
        if(!c.respaldo) afectados.push(String(c.fila[2]));
      });
      SpreadsheetApp.flush();
    } catch(error) {
      console.error('[SIAPER][borrado parcial]',error);
      return respuestaEmision_(false,{completados:completados,afectados:afectados},'La operación se interrumpió después de '+completados+' guardado(s). Actualiza el historial para comprobar el resultado antes de reintentar.','PARTIAL_DELETE');
    }
    return respuestaEmision_(true,{completados:completados,afectados:afectados},'Guardados borrados definitivamente del historial.');
  }); } catch(error) { return falloEmision_(error,'eliminación definitiva'); }
}
