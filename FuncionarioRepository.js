/**
 * Busca un funcionario en DOTACION y, si no existe allí, en BAJASHISTORICO.
 * Esta función es pública porque la invoca el cliente con google.script.run.
 */
function buscarFuncionarioPorRUT(rutBuscado) {
  try {
    if (!rutBuscado || String(rutBuscado).trim() === '') return null;

    const rutLimpio = String(rutBuscado).trim();
    if (!/^\d{7,8}$/.test(rutLimpio)) return { encontrado: false, error: 'RUN inválido.' };
    const ss = getSpreadsheet_();
    const activo = buscarFuncionarioActivo_(
      ss.getSheetByName(APP_CONFIG.sheets.dotacion),
      rutLimpio
    );
    const baja = buscarBajaMasReciente_(
      ss.getSheetByName(APP_CONFIG.sheets.bajasHistorico),
      rutLimpio
    );

    // DOTACION es la fuente autoritativa: un funcionario activo puede tener
    // bajas antiguas, pero nunca debe aparecer como desvinculado.
    if (activo) {
      activo.tieneHistorialBaja = Boolean(baja);
      return activo;
    }
    return baja || { encontrado: false };
  } catch (error) {
    console.error('Error al buscar funcionario:', error);
    return { encontrado: false, error: 'No fue posible consultar la nómina.' };
  }
}

function buscarFuncionarioActivo_(sheet, rutBuscado) {
  const matches = buscarRutsEnHoja_(sheet, rutBuscado);
  if (!matches.length) return null;
  return crearFuncionarioDesdeFila_(matches[0].getRow(), sheet, false);
}

function buscarBajaMasReciente_(sheet, rutBuscado) {
  const matches = buscarRutsEnHoja_(sheet, rutBuscado);
  if (!matches.length) return null;

  const filaMasReciente = matches.reduce((selected, match) => {
    const fechaSeleccionada = sheet.getRange(selected.getRow(), 3).getValue();
    const fechaActual = sheet.getRange(match.getRow(), 3).getValue();
    return fechaActual > fechaSeleccionada ? match : selected;
  });
  return crearFuncionarioDesdeFila_(filaMasReciente.getRow(), sheet, true);
}

function buscarRutsEnHoja_(sheet, rutBuscado) {
  if (!sheet) return [];

  const firstDataRow = 2;
  const lastRow = sheet.getLastRow();
  if (lastRow < firstDataRow) return [];

  return sheet
    .getRange(firstDataRow, 2, lastRow - 1, 1)
    .createTextFinder('^' + rutBuscado + '-[0-9Kk]$')
    .useRegularExpression(true)
    .matchCase(false)
    .findAll();
}

function crearFuncionarioDesdeFila_(rowNumber, sheet, desvinculado) {
  const fila = sheet.getRange(rowNumber, 1, 1, 4).getValues()[0];
  const rut = separarRut_(fila[1]);
  const funcionario = {
    encontrado: true,
    desvinculado: desvinculado,
    nombre: fila[0] ? String(fila[0]).trim() : '',
    rut: rut.cuerpo,
    dv: rut.dv.toUpperCase()
  };
  if (desvinculado) {
    funcionario.motivoBaja = fila[3]
      ? String(fila[3]).trim()
      : 'Sin motivo especificado';
  }
  return funcionario;
}

function separarRut_(rut) {
  const partes = rut ? String(rut).trim().split('-') : [];
  return { cuerpo: partes[0] || '', dv: partes[1] || '' };
}
