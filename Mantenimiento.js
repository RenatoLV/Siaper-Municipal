/** Menú y reporte de lectura. Abrir la planilla no modifica los guardados. */
function onOpen(e) {
  SpreadsheetApp.getUi().createMenu('SIAPER · Mantenimiento')
    .addItem('Revisar copias duplicadas', 'revisarDuplicadosMenu')
    .addItem('Limpiar copias idénticas con respaldo', 'limpiarDuplicadosMenu')
    .addItem('Revisar respaldos redundantes antiguos', 'revisarRespaldosAntiguosMenu')
    .addItem('Retirar respaldos redundantes de más de 7 días', 'limpiarRespaldosAntiguosMenu')
    .addItem('Ver reporte de decretos y registros', 'mostrarReporteDecretos')
    .addToUi();
  // En el activador simple (AuthMode.LIMITED / NONE) Apps Script prohíbe HtmlService y showModelessDialog;
  // abrirlo sólo con autorización completa evita la alerta de error al abrir la planilla.
  if (typeof ScriptApp === 'undefined' || !e || e.authMode === ScriptApp.AuthMode.FULL) {
    mostrarReporteDecretos();
  }
}

function respaldarHojaMantenimiento_(sheet) {
  const ss=getSpreadsheet_(),values=sheet.getRange(1,1,sheet.getLastRow(),Math.max(5,sheet.getLastColumn())).getValues();
  const nombre='AntesLimpiar_'+Utilities.getUuid().slice(0,8),backup=ss.insertSheet(nombre),width=values[0].length;
  if(backup.getMaxColumns()<width) backup.insertColumnsAfter(backup.getMaxColumns(),width-backup.getMaxColumns());
  if(backup.getMaxRows()<values.length) backup.insertRowsAfter(backup.getMaxRows(),values.length-backup.getMaxRows());
  backup.getRange(1,1,values.length,width).setNumberFormat('@').setValues(values.map(function(r){return r.map(function(v){return v instanceof Date?v.toISOString():v;});}));
  SpreadsheetApp.flush();return nombre;
}

/** Sólo retirar contenido completo cubierto por otra versión del MISMO documento. */
function limpiarRespaldosAntiguos_(ejecutar, ahora) {
  const ss=getSpreadsheet_(), archivo=ss.getSheetByName('EmisionesRespaldo');
  const dias=Number(APP_CONFIG.backupRetentionDays);
  exigirEmision_(Number.isInteger(dias) && dias>0,'INVALID_CONFIG','El plazo de retención debe ser un número entero de días mayor a cero.');
  const limite=(ahora||Date.now())-dias*86400000;
  if(!archivo || archivo.getLastRow()<2) return {retirados:0,candidatos:0,dias:dias,respaldo:''};
  const grupos=new Map();
  for(const nombre of [APP_CONFIG.sheets.emisiones,'EmisionesRespaldo']) {
    const sheet=ss.getSheetByName(nombre);if(!sheet || sheet.getLastRow()<2)continue;
    const respaldo=nombre==='EmisionesRespaldo';
    sheet.getRange(2,1,sheet.getLastRow()-1,Math.max(5,sheet.getLastColumn())).getValues().forEach(function(row,index){
      if(!row[0])return;
      try {
        const p=parsearEmision_(respaldo?leerJsonFila_(JSON.parse(leerJsonFila_(row)).original):leerJsonFila_(row));
        if(!p.datos.length)return;
        const key=claveDocumento_(p.modulo,p.datos[0]);
        // No retirar lotes mezclados: necesitan primero separación por documento.
        if(!p.datos.every(function(r){return claveDocumento_(p.modulo,r)===key;}))return;
        const datos=new Map();p.datos.forEach(function(r){const k=JSON.stringify(r);datos.set(k,(datos.get(k)||0)+1);});
        const fecha=row[1] instanceof Date?row[1].getTime():Date.parse(String(row[1]));
        if(!grupos.has(key))grupos.set(key,[]);
        grupos.get(key).push({fila:index+2,respaldo:respaldo,fecha:fecha,datos:datos,cantidad:p.datos.length});
      }catch(error){console.warn('[SIAPER] Retención conserva un respaldo ilegible.');}
    });
  }
  const borrar=[];
  grupos.forEach(function(items){
    // Mantener siempre un anterior accesible, incluso si es redundante y antiguo.
    const previos=items.filter(function(x){return x.respaldo;}).sort(function(a,b){return (Number.isFinite(b.fecha)?b.fecha:Infinity)-(Number.isFinite(a.fecha)?a.fecha:Infinity)||b.fila-a.fila;});
    const ultimo=previos.find(function(x){return Number.isFinite(x.fecha);});
    previos.forEach(function(x){
      if(x.cantidad>=APP_CONFIG.backupProtectedRecordCount || x===ultimo || !Number.isFinite(x.fecha) || x.fecha>=limite)return;
      const cubierto=items.some(function(y){
        if(y===x)return false;
        if(y.cantidad<x.cantidad)return false;
        // Orden estricto evita retirar mutuamente dos copias iguales.
        if(y.cantidad===x.cantidad && y.respaldo && !(y.fecha>x.fecha || (y.fecha===x.fecha && y.fila>x.fila)))return false;
        for(const [key,n] of x.datos)if((y.datos.get(key)||0)<n)return false;
        return true;
      });
      if(cubierto)borrar.push(x.fila);
    });
  });
  let copia='';
  if(ejecutar && borrar.length){copia=respaldarHojaMantenimiento_(archivo);borrar.sort(function(a,b){return b-a;}).forEach(function(fila){archivo.deleteRow(fila);});}
  return {retirados:ejecutar?borrar.length:0,candidatos:borrar.length,dias:dias,respaldo:copia};
}
function ejecutarRetencionRespaldos_() {
  if(typeof PropertiesService==='undefined')return;
  const props=PropertiesService.getScriptProperties(),ahora=Date.now();
  if(ahora-Number(props.getProperty('SIAPER_ULTIMA_RETENCION')||0)<APP_CONFIG.backupCleanupIntervalHours*3600000)return;
  try {limpiarRespaldosAntiguos_(true,ahora);props.setProperty('SIAPER_ULTIMA_RETENCION',String(ahora));}
  catch(error){console.error('[SIAPER] No se completó la retención; se conserva el respaldo y se reintentará.',error);}
}
function revisarRespaldosAntiguosMenu() {
  const r=conLockEmisiones_(function(){return limpiarRespaldosAntiguos_(false);});
  SpreadsheetApp.getUi().alert('Respaldos antiguos',r.candidatos+' copia(s) de menos de '+APP_CONFIG.backupProtectedRecordCount+' registros y más de '+r.dias+' días están completamente contenidas en otra versión del mismo documento. Se conservan los respaldos de 50 o más registros, el último anterior y todo contenido exclusivo.',SpreadsheetApp.getUi().ButtonSet.OK);
}
function limpiarRespaldosAntiguosMenu() {
  const ui=SpreadsheetApp.getUi();
  if(ui.alert('Retirar respaldos redundantes','Se retirarán sólo respaldos de menos de '+APP_CONFIG.backupProtectedRecordCount+' registros y más de '+APP_CONFIG.backupRetentionDays+' días completamente contenidos en otra versión del mismo documento, después de crear una copia íntegra. Los respaldos de 50 o más registros se conservan. ¿Continuar?',ui.ButtonSet.YES_NO)!==ui.Button.YES)return;
  const r=conLockEmisiones_(function(){return limpiarRespaldosAntiguos_(true);});
  ui.alert(r.retirados+' respaldo(s) retirado(s).'+(r.respaldo?' Copia: '+r.respaldo:''));
}

function duplicadosGuardados_(sheet, respaldo) {
  if (!sheet || sheet.getLastRow()<2) return [];
  const values=sheet.getRange(2,1,sheet.getLastRow()-1,Math.max(5,sheet.getLastColumn())).getValues();
  const grupos=new Map();
  values.forEach(function(row,index){
    if(!row[0]) return;
    try {
      const raw=respaldo ? JSON.parse(leerJsonFila_(row)).original : row;
      const p=parsearEmision_(leerJsonFila_(raw));
      if(respaldo && p.datos.length>=APP_CONFIG.backupProtectedRecordCount)return;
      const key=contenidoEmision_(p.modulo,p.datos);
      if(!grupos.has(key)) grupos.set(key,[]);
      grupos.get(key).push({fila:index+2,fecha:row[1] instanceof Date ? row[1].getTime() : Date.parse(String(row[1]))||0});
    } catch(error) { console.warn('[SIAPER] La limpieza conserva una fila ilegible.'); }
  });
  const borrar=[];
  grupos.forEach(function(items){
    items.sort(function(a,b){return b.fecha-a.fecha || b.fila-a.fila;});
    items.slice(1).forEach(function(item){borrar.push(item.fila);});
  });
  return borrar.sort(function(a,b){return b-a;});
}

function limpiarDuplicadosGuardados_(ejecutar) {
  const ss=getSpreadsheet_(); const detalles=[];
  for (const nombre of [APP_CONFIG.sheets.emisiones,'EmisionesRespaldo']) {
    const sheet=ss.getSheetByName(nombre); const filas=duplicadosGuardados_(sheet,nombre==='EmisionesRespaldo');
    let copia='';
    if(ejecutar && filas.length) {
      const values=sheet.getRange(1,1,sheet.getLastRow(),Math.max(5,sheet.getLastColumn())).getValues();
      copia='AntesLimpiar_'+Utilities.getUuid().slice(0,8);
      const backup=ss.insertSheet(copia); const width=values[0].length;
      if(backup.getMaxColumns()<width) backup.insertColumnsAfter(backup.getMaxColumns(),width-backup.getMaxColumns());
      if(backup.getMaxRows()<values.length) backup.insertRowsAfter(backup.getMaxRows(),values.length-backup.getMaxRows());
      backup.getRange(1,1,values.length,width).setNumberFormat('@').setValues(values.map(function(r){return r.map(function(v){return v instanceof Date?v.toISOString():v;});}));
      SpreadsheetApp.flush();
      filas.forEach(function(fila){sheet.deleteRow(fila);});
    }
    detalles.push({hoja:nombre,duplicados:filas.length,respaldo:copia});
  }
  return detalles;
}

function revisarDuplicadosMenu() {
  const detalles=conLockEmisiones_(function(){return limpiarDuplicadosGuardados_(false);});
  SpreadsheetApp.getUi().alert('Copias idénticas',detalles.map(function(d){return d.hoja+': '+d.duplicados+' copia(s) repetida(s).';}).join('\n')+'\nSe comparan todas las celdas; igual cantidad no significa igual contenido.',SpreadsheetApp.getUi().ButtonSet.OK);
}
function limpiarDuplicadosMenu() {
  const ui=SpreadsheetApp.getUi();
  if(ui.alert('Limpiar copias idénticas','Se conservará la copia más reciente de cada contenido y se creará un respaldo completo antes de retirar duplicados. Las versiones con datos distintos se conservan. ¿Continuar?',ui.ButtonSet.YES_NO)!==ui.Button.YES) return;
  // El diálogo no mantiene el lock: leer nuevamente tras confirmar evita índices obsoletos.
  try {
    const detalles=conLockEmisiones_(function(){return limpiarDuplicadosGuardados_(true);});
    ui.alert('Limpieza terminada',detalles.map(function(d){return d.hoja+': '+d.duplicados+' copia(s) retirada(s)'+(d.respaldo?' · respaldo '+d.respaldo:'');}).join('\n'),ui.ButtonSet.OK);
  } catch(error) { ui.alert('No se completó la limpieza. Se conservan los respaldos creados. '+error.message); }
}
