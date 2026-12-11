/**
 * Busca un funcionario en DOTACION y, si no existe allí, en BAJASHISTORICO.
 * Esta función es pública porque la invoca el cliente con google.script.run.
 */
function buscarFuncionarioPorRUT(rutBuscado) {
  try {
    if (!rutBuscado || String(rutBuscado).trim() === '') return null;

    const rutLimpio = normalizarCuerpoRut_(rutBuscado);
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

/**
 * Carga en una sola lectura todos los funcionarios de DOTACION y BAJASHISTORICO
 * para cachearlos en IndexedDB en el navegador y acelerar el buscador.
 */
function obtenerCatalogoFuncionarios() {
  try {
    const ss = getSpreadsheet_();
    const dotacionSheet = ss.getSheetByName(APP_CONFIG.sheets.dotacion);
    const bajasSheet = ss.getSheetByName(APP_CONFIG.sheets.bajasHistorico);

    const bajasPorRut = new Map();
    if (bajasSheet && bajasSheet.getLastRow() >= 2) {
      const bajasRows = bajasSheet
        .getRange(2, 1, bajasSheet.getLastRow() - 1, 4)
        .getValues();
      bajasRows.forEach(function(fila) {
        const rut = separarRut_(fila[1]);
        const rutLimpio = normalizarCuerpoRut_(rut.cuerpo);
        if (!/^\d{4,8}$/.test(rutLimpio)) return;
        const fechaMs = fechaMs_(fila[2]);
        const previo = bajasPorRut.get(rutLimpio);
        if (!previo || fechaMs > previo.fechaMs) {
          bajasPorRut.set(rutLimpio, {
            fechaMs: fechaMs,
            nombre: fila[0] ? String(fila[0]).trim() : '',
            rut: rutLimpio,
            dv: rut.dv.toUpperCase(),
            motivoBaja: fila[3] ? String(fila[3]).trim() : 'Sin motivo especificado'
          });
        }
      });
    }

    const items = [];
    const vistos = new Set();
    if (dotacionSheet && dotacionSheet.getLastRow() >= 2) {
      const dotacionRows = dotacionSheet
        .getRange(2, 1, dotacionSheet.getLastRow() - 1, 4)
        .getValues();
      dotacionRows.forEach(function(fila) {
        const rut = separarRut_(fila[1]);
        const rutLimpio = normalizarCuerpoRut_(rut.cuerpo);
        if (!/^\d{4,8}$/.test(rutLimpio) || vistos.has(rutLimpio)) return;
        vistos.add(rutLimpio);
        const calidad = fila[3] ? String(fila[3]).trim() : '';
        items.push([
          rutLimpio,
          rut.dv.toUpperCase(),
          fila[0] ? String(fila[0]).trim() : '',
          0,
          calidad,
          esCalidadAdmFondos_(calidad) ? 1 : 0,
          bajasPorRut.has(rutLimpio) ? 1 : 0
        ]);
      });
    }

    bajasPorRut.forEach(function(baja, rutLimpio) {
      if (vistos.has(rutLimpio)) return;
      vistos.add(rutLimpio);
      items.push([
        baja.rut,
        baja.dv,
        baja.nombre,
        1,
        baja.motivoBaja,
        0,
        1
      ]);
    });

    return {
      catalogo: true,
      generadoEn: Date.now(),
      items: items
    };
  } catch (error) {
    console.error('Error al obtener catálogo de funcionarios:', error);
    return { catalogo: false, items: [], error: 'No fue posible cargar la nómina.' };
  }
}

/**
 * Valida una lista de RUNs directamente contra la hoja DOTACION para detectar
 * funcionarios con calidad Administración de Fondos antes de exportar.
 */
function validarAdmFondosPorRuts(ruts) {
  try {
    const lista = Array.isArray(ruts) ? ruts : [];
    const objetivo = new Set();
    lista.forEach(function(rut) {
      const limpio = normalizarCuerpoRut_(rut);
      if (/^\d{4,8}$/.test(limpio)) objetivo.add(limpio);
    });
    if (!objetivo.size) return { validado: true, encontrados: [] };

    const ss = getSpreadsheet_();
    const dotacionSheet = ss.getSheetByName(APP_CONFIG.sheets.dotacion);
    if (!dotacionSheet || dotacionSheet.getLastRow() < 2) {
      return { validado: true, encontrados: [] };
    }

    const rows = dotacionSheet
      .getRange(2, 1, dotacionSheet.getLastRow() - 1, 4)
      .getValues();
    const encontradosPorRut = new Map();
    rows.forEach(function(fila) {
      const rut = separarRut_(fila[1]);
      const rutLimpio = normalizarCuerpoRut_(rut.cuerpo);
      if (!objetivo.has(rutLimpio)) return;
      const calidad = fila[3] ? String(fila[3]).trim() : '';
      if (!esCalidadAdmFondos_(calidad)) return;
      if (!encontradosPorRut.has(rutLimpio)) {
        encontradosPorRut.set(rutLimpio, {
          rut: rutLimpio,
          dv: rut.dv.toUpperCase(),
          nombre: fila[0] ? String(fila[0]).trim() : '',
          calidad: calidad
        });
      }
    });

    return {
      validado: true,
      encontrados: Array.from(encontradosPorRut.values())
    };
  } catch (error) {
    console.error('Error al validar ADM de fondos en DOTACION:', error);
    return { validado: false, encontrados: [], error: 'No fue posible validar ADM de fondos en la hoja DOTACION.' };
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
  } else {
    funcionario.calidad = fila[3] ? String(fila[3]).trim() : '';
    funcionario.esAdmFondos = esCalidadAdmFondos_(funcionario.calidad);
  }
  return funcionario;
}

function esCalidadAdmFondos_(calidad) {
  const normalizada = String(calidad || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase().replace(/[.]/g, '').replace(/\s+/g, ' ').trim();
  return /^(?:ADMINISTRACION|ADM)(?: DE)? FONDOS?$/.test(normalizada);
}

function normalizarCuerpoRut_(rut) {
  return String(rut || '').replace(/\./g, '').replace(/\s+/g, '').replace(/^0+(?=\d)/, '').trim();
}

function fechaMs_(valor) {
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? 0 : valor.getTime();
  const texto = String(valor || '').trim();
  const partes = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(texto);
  if (partes) return Date.UTC(Number(partes[3]), Number(partes[2]) - 1, Number(partes[1]));
  return Date.parse(texto) || 0;
}

function separarRut_(rut) {
  const partes = rut ? String(rut).trim().split('-') : [];
  return { cuerpo: partes[0] || '', dv: partes[1] || '' };
}
