/** Punto de entrada de la aplicación web. */
function doGet() {
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle('Plataforma Cargas Masivas SIAPER')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Incluye parciales HTML desde Index.html. */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/** Punto de entrada explícito del check del historial para google.script.run. */
function actualizarEstadoIngreso(solicitudJson) {
  try {
    const solicitud = JSON.parse(solicitudJson);
    exigirEmision_(solicitud && typeof solicitud === 'object', 'INVALID_STATUS', 'Solicitud de categoría inválida.');
    return establecerIngresoDocumento(solicitud.clave, solicitud.ingresado, solicitud.revision);
  } catch (error) {
    return falloEmision_(error, 'actualizar estado de ingreso');
  }
}
