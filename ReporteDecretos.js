/** Sólo lectura: usa la planilla abierta para funcionar también en el onOpen simple. */
function mostrarReporteDecretos() {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const reporte = construirReporteDecretos_(ss);
    const html = HtmlService.createHtmlOutput(renderizarReporteDecretos_(reporte))
      .setWidth(1200).setHeight(750);
    SpreadsheetApp.getUi().showModelessDialog(html, 'SIAPER · Reporte de decretos y registros');
  } catch (error) {
    console.error('[SIAPER] No fue posible abrir el reporte:', error);
    SpreadsheetApp.getUi().alert('No fue posible leer el reporte. Puedes volver a abrirlo desde SIAPER · Mantenimiento → Ver reporte de decretos y registros.');
  }
}

function construirReporteDecretos_(ss) {
  const sheet = ss.getSheetByName(APP_CONFIG.sheets.emisiones);
  const reporte = { lotes: 0, registros: 0, personas: 0, documentos: [], ilegibles: [], vacios: [],
    ingresados: 0, pendientes: 0, registrosIngresados: 0, registrosPendientes: 0,
    modulos: ['permisos', 'licencias', 'calificaciones'].map(function(modulo) {
      return { modulo: modulo, documentos: 0, ingresados: 0, pendientes: 0, registros: 0, registrosIngresados: 0, registrosPendientes: 0 };
    }),
    zonaHoraria: ss.getSpreadsheetTimeZone ? ss.getSpreadsheetTimeZone() : 'America/Santiago' };
  if (!sheet || sheet.getLastRow() < 2) return reporte;
  const estados = estadosIngresoDocumentos_(ss);
  // Una sola lectura, sin pasar por el historial: no optimiza, limpia ni repara hojas.
  const rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, Math.max(5, sheet.getLastColumn())).getValues();
  const grupos = new Map(), personas = new Set();
  rows.forEach(function(row, index) {
    if (!row[0]) return;
    let lote;
    try { lote = parsearEmision_(leerJsonFila_(row)); }
    catch (error) { reporte.ilegibles.push(index + 2); return; }
    reporte.lotes++;
    if (!lote.datos.length) reporte.vacios.push(index + 2);
    lote.datos.forEach(function(registro) {
      const clave = claveDocumento_(lote.modulo, registro);
      if (!grupos.has(clave)) {
        const licencia = lote.modulo === 'licencias';
        const estado = estados.get(clave);
        grupos.set(clave, { modulo: lote.modulo, tipo: licencia ? 'LICENCIA MÉDICA' : String(registro[9] || ''),
          numero: String(registro[licencia ? 5 : 10] || ''), fecha: String(registro[licencia ? 6 : 11] || ''),
          servicio: licencia ? 'No aplica' : String(registro[5] || '') + ' · ' + String(registro[6] || ''),
          ingresado: Boolean(estado && estado.ingresado), estadoFecha: estado ? estado.estadoFecha : '',
          ultimoGuardado: '', registros: 0, personas: new Set(), filas: new Set() });
      }
      const documento = grupos.get(clave);
      documento.registros++;
      documento.filas.add(index + 2);
      const fechaGuardado = row[1] instanceof Date ? row[1].toISOString() : String(row[1] || lote.fecha || '');
      const tiempo = function(v) {
        if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(v)) { const p = v.split('/'); return Date.UTC(Number(p[2]), Number(p[1])-1, Number(p[0])); }
        return Date.parse(v) || 0;
      };
      if (!documento.ultimoGuardado || tiempo(fechaGuardado) > tiempo(documento.ultimoGuardado)) documento.ultimoGuardado = fechaGuardado;
      reporte.registros++;
      const run = String(registro[2] || '').trim().replace(/^0+(?=\d)/, '');
      const dv = String(registro[3] || '').trim().toUpperCase();
      if (run && dv) { personas.add(run + '-' + dv); documento.personas.add(run + '-' + dv); }
    });
  });
  reporte.personas = personas.size;
  reporte.documentos = Array.from(grupos.values()).map(function(d) {
    d.filas = Array.from(d.filas); d.personas = d.personas.size;
    reporte[d.ingresado ? 'ingresados' : 'pendientes']++;
    reporte[d.ingresado ? 'registrosIngresados' : 'registrosPendientes'] += d.registros;
    return d;
  }).sort(function(a, b) {
    const fechaOrden = function(v) { return /^\d{2}\/\d{2}\/\d{4}$/.test(v) ? v.split('/').reverse().join('') : ''; };
    return fechaOrden(b.fecha).localeCompare(fechaOrden(a.fecha)) || a.numero.localeCompare(b.numero, 'es', { numeric: true }) || a.modulo.localeCompare(b.modulo);
  });
  reporte.modulos = ['permisos', 'licencias', 'calificaciones'].map(function(modulo) {
    const docs = reporte.documentos.filter(function(d) { return d.modulo === modulo; });
    return { modulo: modulo, documentos: docs.length,
      ingresados: docs.filter(function(d) { return d.ingresado; }).length,
      pendientes: docs.filter(function(d) { return !d.ingresado; }).length,
      registros: docs.reduce(function(n,d) { return n+d.registros; }, 0),
      registrosIngresados: docs.reduce(function(n,d) { return n+(d.ingresado ? d.registros : 0); }, 0),
      registrosPendientes: docs.reduce(function(n,d) { return n+(d.ingresado ? 0 : d.registros); }, 0) };
  });
  return reporte;
}

function renderizarReporteDecretos_(reporte) {
  const escape = function(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function(c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  const numero = function(v) { return Number(v).toLocaleString('es-CL'); };
  const fecha = function(v) {
    if (!v) return 'Sin marca';
    if (/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(v)) return escape(v);
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return escape(v);
    if (typeof Utilities !== 'undefined' && typeof Utilities.formatDate === 'function') {
      return escape(Utilities.formatDate(d, reporte.zonaHoraria, 'dd/MM/yyyy HH:mm'));
    }
    return escape(new Intl.DateTimeFormat('es-CL', {
      timeZone: reporte.zonaHoraria || 'America/Santiago',
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).format(d));
  };
  const nombres = { permisos: 'Permisos y Feriados', licencias: 'Licencias', calificaciones: 'Calificaciones' };
  const porcentaje = reporte.documentos.length ? Math.round(reporte.ingresados * 100 / reporte.documentos.length) : 0;
  const tarjetas = [[reporte.lotes, 'Lotes guardados'], [reporte.documentos.length, 'Documentos'], [reporte.registros, 'Registros'], [reporte.personas, 'RUT distintos']]
    .map(function(item) { return '<div class="tarjeta"><strong>' + numero(item[0]) + '</strong><span>' + item[1] + '</span></div>'; }).join('');
  const filas = reporte.documentos.map(function(d) {
    const estado = d.ingresado ? 'ingresado' : 'pendiente';
    return '<tr data-estado="' + estado + '" data-modulo="' + escape(d.modulo) + '" data-registros="' + d.registros + '">' +
      '<td><span class="estado ' + estado + '">' + (d.ingresado ? 'Ingresado en SIAPER' : 'Pendiente de ingreso') + '</span></td>' +
      [nombres[d.modulo], d.tipo, d.numero || 'Sin número', d.fecha || 'Sin fecha', d.servicio, numero(d.registros), numero(d.personas)]
        .map(function(v) { return '<td>' + escape(v) + '</td>'; }).join('') +
      '<td>' + fecha(d.ultimoGuardado) + '</td><td>' + fecha(d.estadoFecha) + '</td><td>' + d.filas.join(', ') + '</td></tr>';
  }).join('');
  const modulos = reporte.modulos.map(function(m) {
    return '<tr>' + [nombres[m.modulo], numero(m.documentos), numero(m.ingresados), numero(m.pendientes), numero(m.registros), numero(m.registrosIngresados), numero(m.registrosPendientes)]
      .map(function(v) { return '<td>' + escape(v) + '</td>'; }).join('') + '</tr>';
  }).join('');
  const advertencias = (reporte.ilegibles.length ? '<p class="aviso">Total parcial: no se pudieron leer las filas ' + reporte.ilegibles.join(', ') + ' de Emisiones. Sus datos se conservaron.</p>' : '') +
    (reporte.vacios.length ? '<p class="aviso">Lotes sin registros en las filas ' + reporte.vacios.join(', ') + '.</p>' : '');
  return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Reporte de decretos - SIAPER</title>
  <style>
  *{box-sizing:border-box}body{font:14px Arial,sans-serif;color:#193743;margin:22px;background:#f5f8fa}h1{font-size:24px;margin:0 0 8px}h2{font-size:17px;margin:24px 0 12px}p{line-height:1.5}.cabecera{display:flex;justify-content:space-between;gap:12px;align-items:center}.resumen{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:18px 0}.tarjeta{background:white;border:1px solid #d5e2e8;border-radius:10px;padding:16px}.tarjeta strong{display:block;font-size:28px;color:#116b5c}.tarjeta span{display:block;margin-top:6px}.avance{display:grid;grid-template-columns:1fr 1fr;gap:12px}.balance{padding:18px;border-radius:10px;border:1px solid}.balance strong{display:block;font-size:27px;margin:8px 0}.balance span{font-weight:bold}.ingresado{background:#e4f4eb;color:#155e3a;border-color:#b5dfc6}.pendiente{background:#fff2d4;color:#79500a;border-color:#efd298}.progreso{background:#dfe7eb;border-radius:9px;height:12px;overflow:hidden}.progreso div{height:100%;background:#16805b}.tabla{overflow:auto;background:white;border:1px solid #d5e2e8;border-radius:7px}#detalle{max-height:360px}table{border-collapse:collapse;width:100%;font-size:12px}th,td{text-align:left;padding:11px;border-bottom:1px solid #e0e8ed}th{position:sticky;top:0;background:#e6f2ef;z-index:1}#documentos{min-width:1400px}#documentos td:nth-child(4){font-weight:bold}#documentos td:nth-child(7),#documentos td:nth-child(8){text-align:right}.estado{display:inline-block;padding:6px 8px;border-radius:6px;font-weight:bold;white-space:nowrap}.filtros{display:grid;grid-template-columns:2fr 1fr 1fr;gap:12px;margin:14px 0}.filtros label{display:block;font-size:12px;font-weight:bold}input,select{width:100%;padding:10px;border:1px solid #b9ccd6;border-radius:6px;margin-top:6px;background:white;color:#193743}button{padding:10px 14px;border:1px solid #b9ccd6;background:white;border-radius:6px;color:#193743;cursor:pointer}.aviso{background:#fff1c9;padding:12px;border-radius:6px}.nota{font-size:12px;color:#49616d}.resultado{font-weight:bold;margin:10px 0}#resumen-modulos td:not(:first-child),#resumen-modulos th:not(:first-child){text-align:right}@media(max-width:650px){.resumen{grid-template-columns:repeat(2,1fr)}.avance,.filtros{grid-template-columns:1fr}}@media print{body{background:white;margin:0;font-size:10px}.filtros,button{display:none}.tabla,#detalle{max-height:none;overflow:visible;border:0}#documentos{min-width:0;width:100%;font-size:8px}th,td{padding:5px}th{position:static}.tarjeta,.balance{padding:8px}.tarjeta strong,.balance strong{font-size:20px}tr{break-inside:avoid}@page{size:A4 landscape;margin:10mm}}
  .print-only{display:none}
  @media print{
    :root{print-color-adjust:exact;-webkit-print-color-adjust:exact}
    body{font:10px Arial,sans-serif;color:#203b59;line-height:1.4}
    .print-only{display:block}.screen-only{display:none}
    .print-header{display:flex;justify-content:space-between;align-items:center;background:#12385c;color:white;padding:16px 20px;border-radius:6px;margin-bottom:16px}
    .print-header strong{font-size:23px;letter-spacing:2px}.print-header span{display:block;font-size:10px;color:#d9e9f7}.print-header .fecha{text-align:right;letter-spacing:0}
    .cabecera h1{font-size:22px;color:#12385c;margin-bottom:4px}
    .resumen{gap:10px;margin:14px 0}.tarjeta{border:1px solid #cadbec;background:#f0f6fc;padding:12px;border-radius:5px;border-top:3px solid #326f9f}.tarjeta strong{color:#174a76;font-size:25px}.tarjeta span{font-size:10px;color:#3b5877}
    .avance{gap:10px;break-inside:avoid}.balance{padding:12px 16px;border-radius:5px}.balance strong{font-size:22px}.balance span{font-size:11px}.balance.ingresado{background:#e8f2fa;color:#194e7c;border-color:#bfd4e6}.balance.pendiente{background:#f3f6fa;color:#465b71;border-color:#cbd6e1}.progreso{background:#e2eaf2;height:9px}.progreso div{background:#2a6fa5}
    h2{color:#174a76;border-bottom:2px solid #326f9f;padding:8px 0;margin:20px 0 10px;font-size:14px;break-after:avoid}
    .tabla{border:1px solid #cad8e5;border-radius:0;overflow:visible}.tabla table{font-size:10px}th{background:#194b76!important;color:#fff!important;font-weight:bold;border:1px solid #194b76;position:static;padding:8px 6px}td{padding:7px 6px;border-bottom:1px solid #d8e3ed;overflow-wrap:anywhere}tbody tr:nth-child(even){background:#f0f5fa}thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}
    .detalle-titulo{break-before:page;page-break-before:always;margin-top:0}
    #documentos{table-layout:fixed;min-width:0;width:100%;font-size:9px}#documentos th,#documentos td{padding:7px 5px}
    #documentos th:nth-child(1){width:12%}#documentos th:nth-child(2){width:9%}#documentos th:nth-child(3){width:10%}#documentos th:nth-child(4){width:6%}#documentos th:nth-child(5){width:8%}#documentos th:nth-child(6){width:15%}#documentos th:nth-child(7),#documentos th:nth-child(8){width:5%}#documentos th:nth-child(9),#documentos th:nth-child(10){width:11%}#documentos th:nth-child(11){width:8%}
    .estado{white-space:normal;border:1px solid;padding:4px 5px;font-size:9px;border-radius:3px}.estado.ingresado{background:#dcecf9;color:#174b75;border-color:#bad3e7}.estado.pendiente{background:#f2f4f7;color:#4e5b6a;border-color:#cbd5df}
    .resultado{border-left:3px solid #326f9f;padding:8px 10px;background:#edf4fb;margin-bottom:12px}.nota{font-size:9px;color:#49627b;line-height:1.45}.aviso{border:1px solid #e1cea0;background:#fff8e8;padding:8px;break-inside:avoid}
    .print-scope{font-size:10px;color:#3b5877;margin:0 0 10px}
    @page{size:A4 landscape;margin:12mm 10mm 15mm;@bottom-left{content:'SIAPER · Control de decretos';font:8px Arial;color:#58718a}@bottom-right{content:'Página ' counter(page) ' de ' counter(pages);font:8px Arial;color:#58718a}}
  }
  </style></head><body>
  <div class="print-only print-header"><div><strong>SIAPER</strong><span>REPORTE DE CONTROL · DECRETOS Y REGISTROS</span></div><div class="fecha">Emitido: ${fecha(new Date().toISOString())}<span>Fuente: guardados actuales de la planilla</span></div></div>
  <div class="cabecera"><h1>Control de decretos e ingreso en SIAPER</h1><button id="imprimir" type="button">Imprimir / Guardar PDF</button></div>
  <p>Detalle de los documentos guardados y su estado de ingreso. Los pendientes son los documentos que todavía no tienen la marca <b>Ya ingresado en SIAPER</b>.</p>
  <div class="resumen">${tarjetas}</div>
  <div class="avance">
    <div class="balance ingresado"><span>Ingresados en SIAPER</span><strong>${numero(reporte.ingresados)} documentos</strong>${numero(reporte.registrosIngresados)} registros asociados</div>
    <div class="balance pendiente"><span>Faltantes por ingresar</span><strong>${numero(reporte.pendientes)} documentos</strong>${numero(reporte.registrosPendientes)} registros asociados</div>
  </div>
  <p><b>${porcentaje}% de documentos marcados como ingresados</b> · ${numero(reporte.ingresados)} de ${numero(reporte.documentos.length)}</p>
  <div class="progreso" role="progressbar" aria-label="Documentos marcados como ingresados" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${porcentaje}"><div style="width:${porcentaje}%"></div></div>
  <p class="nota">El estado proviene de la marca manual del historial, guardada en EmisionesEstado. No es una verificación directa con SIAPER. La marca corresponde al documento completo, no a cada registro individual; la fecha indica el último cambio de esa marca.</p>
  ${advertencias}
  <h2>01 · Resumen por módulo</h2>
  <div class="tabla"><table id="resumen-modulos"><thead><tr><th>Módulo</th><th>Documentos</th><th>Ingresados</th><th>Pendientes</th><th>Registros</th><th>Registros de ingresados</th><th>Registros de pendientes</th></tr></thead><tbody>${modulos}</tbody></table></div>
  <h2 class="detalle-titulo">02 · Detalle de decretos y documentos</h2>
  <p id="alcance-impresion" class="print-only print-scope"></p>
  <div class="filtros">
    <label>Buscar decreto, fecha o servicio<input id="busqueda" type="search" placeholder="Ejemplo: 2506"></label>
    <label>Ingreso en SIAPER<select id="filtro-estado"><option value="">Todos</option><option value="pendiente">Faltantes por ingresar</option><option value="ingresado">Ingresados en SIAPER</option></select></label>
    <label>Módulo<select id="filtro-modulo"><option value="">Todos</option><option value="permisos">Permisos y Feriados</option><option value="licencias">Licencias</option><option value="calificaciones">Calificaciones</option></select></label>
  </div>
  <p id="resultado" class="resultado" aria-live="polite"></p>
  <div id="detalle" class="tabla"><table id="documentos"><thead><tr><th>Estado en SIAPER</th><th>Módulo</th><th>Tipo</th><th>Número</th><th>Fecha documento</th><th>Servicio</th><th>Registros</th><th>RUT distintos</th><th>Último guardado</th><th>Último cambio de estado</th><th>Fila en Emisiones</th></tr></thead><tbody>${filas}</tbody></table></div>
  <p id="sin-resultados" hidden>No hay documentos para mostrar con estos filtros.</p>
  <p class="nota screen-only">Los totales superiores y el resumen por módulo incluyen todos los documentos; los filtros sólo cambian el detalle y su subtotal. Los respaldos y las hojas AntesLimpiar no se suman. Si el mismo documento figura en varios lotes activos, se agrupan y se cuentan todos sus registros. Un mismo RUT puede tener varias actuaciones y aparecer en varios documentos.</p>
  <p class="nota screen-only">Información al abrir el reporte. Para actualizarla, vuelve a abrirlo desde <b>SIAPER · Mantenimiento → Ver reporte de decretos y registros</b>. Las marcas se cambian en el historial de la aplicación.</p>
  <script>
    function filtrar(){
      const texto=document.getElementById('busqueda').value.toLocaleLowerCase();
      const estado=document.getElementById('filtro-estado').value;
      const modulo=document.getElementById('filtro-modulo').value;
      let documentos=0,registros=0;
      document.querySelectorAll('#documentos tbody tr').forEach(function(fila){
        fila.hidden=!fila.textContent.toLocaleLowerCase().includes(texto)||(estado&&fila.dataset.estado!==estado)||(modulo&&fila.dataset.modulo!==modulo);
        if(!fila.hidden){documentos++;registros+=Number(fila.dataset.registros);}
      });
      document.getElementById('sin-resultados').hidden=documentos>0;
      document.getElementById('resultado').textContent='Mostrando '+documentos.toLocaleString('es-CL')+' documentos · '+registros.toLocaleString('es-CL')+' registros';
      const estadoTexto=document.getElementById('filtro-estado').selectedOptions[0].textContent;
      const moduloTexto=document.getElementById('filtro-modulo').selectedOptions[0].textContent;
      document.getElementById('alcance-impresion').textContent='Detalle incluido: estado '+estadoTexto+' · módulo '+moduloTexto+(texto?' · búsqueda: '+document.getElementById('busqueda').value:'')+'. Los resúmenes generales incluyen todos los documentos.';
    }
    document.getElementById('busqueda').addEventListener('input',filtrar);
    document.getElementById('filtro-estado').addEventListener('change',filtrar);
    document.getElementById('filtro-modulo').addEventListener('change',filtrar);
    document.getElementById('imprimir').addEventListener('click',function(){window.print();});
    filtrar();
  </script></body></html>`;
}
