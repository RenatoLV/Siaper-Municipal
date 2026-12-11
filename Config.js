/**
 * Configuración central de la aplicación.
 *
 * Mantener aquí los identificadores y nombres que representan infraestructura
 * evita que los repositorios dependan de valores repartidos por el proyecto.
 */
const APP_CONFIG = Object.freeze({
  spreadsheetId: '1cxHbCdQG0reIwyM-232LpE3R86m-rbc4kE8OGjEitdI',
  backupRetentionDays: 7,
  backupProtectedRecordCount: 50,
  backupCleanupIntervalHours: 24,
  sheets: Object.freeze({
    dotacion: 'DOTACION',
    bajasHistorico: 'BAJASHISTORICO',
    emisiones: 'Emisiones'
  })
});

function getSpreadsheet_() {
  return SpreadsheetApp.openById(APP_CONFIG.spreadsheetId);
}
