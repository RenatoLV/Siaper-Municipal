const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { backend, row, payload } = require('./persistencia.cjs');
const deps = process.env.SIAPER_NODE_MODULES || path.join(require('node:os').homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules');
const { chromium } = require(path.join(deps, 'playwright'));

// 1. Backend: validarAdmFondosPorRuts sobre hoja DOTACION y EmisionesRepository con Descanso Complementario
const sheets = new Map();
function sheet(rows) {
  return {
    getLastRow: () => rows.length,
    getRange(r, c, height = 1, width = 1) {
      return {
        getValues: () => rows.slice(r - 1, r - 1 + height).map(x => x.slice(c - 1, c - 1 + width)),
        getValue: () => rows[r - 1][c - 1],
        createTextFinder(pattern) {
          return {
            useRegularExpression() { return this; },
            matchCase() { return this; },
            findAll() {
              return rows.slice(r - 1, r - 1 + height)
                .flatMap((x, i) => new RegExp(pattern, 'i').test(x[c - 1]) ? [{ getRow: () => r + i }] : []);
            }
          };
        }
      };
    }
  };
}

const funcCtx = vm.createContext({
  console,
  SpreadsheetApp: { openById: () => ({ getSheetByName: name => sheets.get(name) }) }
});
for (const name of ['Config.js', 'FuncionarioRepository.js']) {
  vm.runInContext(fs.readFileSync(name, 'utf8'), funcCtx);
}

const dotacionRows = [
  ['Nombre', 'RUT', 'Fecha', 'Calidad'],
  ['JOSE LUIS LARRONDO SALAS', '13761413-8', '', 'PLANTA'],
  ['DOEPKING GALVEZ OSCAR JOSEPH', '14151093-2', '14/09/2026', 'ADMINISTRACION DE FONDOS'],
  ['DONOSO DAILLE DIEGO ALONSO', '16342573-4', '14/09/2026', 'ADMINISTRACION DE FONDOS'],
  ['CABRERA AHUMADA ARACELY PAMELA', '19152348-2', '14/09/2026', 'ADMINISTRACION DE FONDOS'],
  ['PASTEN CORTES VICTORIA BELEN', '18752306-0', '14/09/2026', 'ADMINISTRACION DE FONDOS'],
  ['DIAZ PLAZA FRANCISCA BELEN', '20025726-K', '14/09/2026', 'ADMINISTRACION DE FONDOS']
];
sheets.set('DOTACION', sheet(dotacionRows));
sheets.set('BAJASHISTORICO', sheet([['Nombre', 'RUT', 'Fecha', 'Motivo']]));

const valRes = funcCtx.validarAdmFondosPorRuts(['13761413', '14151093', '16342573', '19152348', '18752306', '20025726', '20025726']);
assert.equal(valRes.validado, true);
assert.equal(valRes.encontrados.length, 5);
assert.deepEqual(Array.from(valRes.encontrados, x => x.rut).sort(), ['14151093', '16342573', '18752306', '19152348', '20025726']);
console.log('OK Backend validarAdmFondosPorRuts detecta los 5 funcionarios ADM de Fondos en DOTACION');

// Backend EmisionesRepository rechaza Descanso Complementario con V=0,W=0,X=0 y acepta >0
const { context: emCtx } = backend();
const descansoCero = row('permisos', '1477');
descansoCero[12] = '12'; descansoCero[16] = '2'; descansoCero[17] = '11';
descansoCero[21] = '0'; descansoCero[22] = '0'; descansoCero[23] = '0';
const resCero = emCtx.guardarEmision(JSON.stringify(payload({ datos: [descansoCero] })));
assert.equal(resCero.success, false);
assert.equal(resCero.errorCode, 'INVALID_ROW');
assert(resCero.message.includes('529 y 531'));

const descansoOk = descansoCero.slice();
descansoOk[21] = '1';
assert.equal(emCtx.guardarEmision(JSON.stringify(payload({ datos: [descansoOk] }))).success, true);

const descansoHorasOk = descansoCero.slice();
descansoHorasOk[10] = '1478';
descansoHorasOk[22] = '4';
assert.equal(emCtx.guardarEmision(JSON.stringify(payload({ datos: [descansoHorasOk] }))).success, true);
console.log('OK Backend EmisionesRepository bloquea Descanso Complementario 0/0/0 y permite días u horas > 0');

// 2. Navegador real: Descanso Complementario (sync + validación) y validación ADM de Fondos al exportar
const html = fs.readFileSync('Index.html', 'utf8').replace(/<\?!= include\('([^']+)'\); \?>/g, (_, name) => fs.readFileSync(name + '.html', 'utf8'));
const server = http.createServer((req, res) => { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(html); });

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  let browser;
  try {
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));

    const serverCalls = [];
    await ctx.exposeFunction('__backend', async (method, args) => {
      serverCalls.push({ method, args });
      if (method === 'obtenerCatalogoFuncionarios') return funcCtx.obtenerCatalogoFuncionarios();
      if (method === 'validarAdmFondosPorRuts') return funcCtx.validarAdmFondosPorRuts(args[0]);
      if (method === 'buscarFuncionarioPorRUT') return funcCtx.buscarFuncionarioPorRUT(args[0]);
      return { success: true, data: { items: [] } };
    });

    await ctx.addInitScript(() => {
      window.google = {
        script: {
          get run() {
            let ok, fail;
            const runner = new Proxy({}, {
              get(_, method) {
                if (method === 'withSuccessHandler') return fn => { ok = fn; return runner; };
                if (method === 'withFailureHandler') return fn => { fail = fn; return runner; };
                return (...args) => setTimeout(() => window.__backend(method, args).then(ok, fail), 15);
              }
            });
            return runner;
          }
        }
      };
    });

    await page.goto('http://127.0.0.1:' + server.address().port, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.getElementById('nomina-cache-status').dataset.state === 'ready');

    // A) Descanso Complementario: sincronización y bloqueo cuando Días/Horas/Minutos = 0
    await page.locator('#p-run').fill('13761413');
    await page.locator('#p-dv').click();
    await page.waitForFunction(() => document.getElementById('p-nombre').value === 'JOSE LUIS LARRONDO SALAS');
    await page.locator('#p-numDoc').fill('1477');
    await page.locator('#p-fDoc').fill('2024-04-16');
    await page.locator('#p-tipoInfo').selectOption('12');
    await page.locator('#p-fDesde').fill('2023-12-04');
    await page.locator('#p-fHasta').fill('2023-12-05');

    // Al seleccionar Q=4 (2 días), V se sincroniza automáticamente a 2
    await page.locator('#p-totalDias').selectOption('4');
    assert.equal(await page.locator('#p-dias2').inputValue(), '2');

    // Si el usuario lo pone en 0/0/0 manualmente, validarFormulario bloquea agregar
    await page.locator('#p-dias2').fill('0');
    await page.locator('#p-horas2').fill('0');
    await page.locator('#p-minutos2').fill('0');
    await page.locator('#btnAgregar').click();
    assert.equal(await page.evaluate(() => appData.permisos.length), 0, 'No debe agregar Descanso Complementario con 0/0/0');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'p-dias2');

    // Al usar Sugerir Días Hábiles, rellena tanto Q=4 como V=2 y permite agregar
    await page.locator('#btnSugerirDias').click();
    assert.equal(await page.locator('#p-totalDias').inputValue(), '4');
    assert.equal(await page.locator('#p-dias2').inputValue(), '2');
    await page.locator('#btnAgregar').click();
    assert.equal(await page.evaluate(() => appData.permisos.length), 1);
    assert.equal(await page.evaluate(() => appData.permisos[0][21]), '2');
    assert((await page.locator('#mini-extract-list').innerText()).includes('Ef: 2d 0h 0m'));
    console.log('OK Formulario Descanso Complementario: sincronización Q->V, Sugerir Días y bloqueo 0/0/0');

    // B) Exportación con mezcla de funcionarios normales + ADM de Fondos
    const rNormal = row('permisos', '1477');
    rNormal[2] = '13761413'; rNormal[3] = '8'; rNormal[4] = 'JOSE LUIS LARRONDO SALAS';
    const rAdm1 = row('permisos', '1477');
    rAdm1[2] = '14151093'; rAdm1[3] = '2'; rAdm1[4] = 'DOEPKING GALVEZ OSCAR JOSEPH';
    const rAdm2 = row('permisos', '1477');
    rAdm2[2] = '20025726'; rAdm2[3] = 'K'; rAdm2[4] = 'DIAZ PLAZA FRANCISCA BELEN';

    await page.evaluate(rows => { appData.permisos = rows; renderMiniList(); }, [rNormal, rAdm1, rAdm2]);

    // 1. Exportar -> Cancelar no descarga ni borra filas
    await page.locator('#btnExportar').click();
    await page.locator('#modal-title').filter({ hasText: 'ADM de Fondos detectados' }).waitFor();
    const modalMsg = await page.locator('#modal-message').innerText();
    assert(modalMsg.includes('14151093-2'));
    assert(modalMsg.includes('20025726-K'));
    assert(modalMsg.includes('DOEPKING GALVEZ OSCAR JOSEPH'));
    assert(modalMsg.includes('DIAZ PLAZA FRANCISCA BELEN'));
    await page.locator('#modal-btn-cancel').click();
    assert.equal(await page.evaluate(() => appData.permisos.length), 3);

    // 2. Exportar -> Exportar igualmente mantiene las 3 filas
    let dlPromise = page.waitForEvent('download');
    await page.locator('#btnExportar').click();
    await page.locator('#modal-title').filter({ hasText: 'ADM de Fondos detectados' }).waitFor();
    await page.locator('#modal-btn-alt').click();
    let dl = await dlPromise;
    let csvAll = fs.readFileSync(await dl.path(), 'latin1');
    assert(csvAll.includes('14151093') && csvAll.includes('20025726') && csvAll.includes('13761413'));
    assert.equal(await page.evaluate(() => appData.permisos.length), 3);
    await page.locator('#modal-btn-confirm').click();

    // 3. Exportar -> Borrar filas y exportar quita las 2 ADM de Fondos del lote y del CSV descargado
    dlPromise = page.waitForEvent('download');
    await page.locator('#btnExportar').click();
    await page.locator('#modal-title').filter({ hasText: 'ADM de Fondos detectados' }).waitFor();
    await page.locator('#modal-btn-confirm').click();
    dl = await dlPromise;
    const csvClean = fs.readFileSync(await dl.path(), 'latin1');
    assert(csvClean.includes('13761413'));
    assert(!csvClean.includes('14151093'));
    assert(!csvClean.includes('20025726'));
    assert.equal(await page.evaluate(() => appData.permisos.length), 1);
    const doneMsg = await page.locator('#modal-message').innerText();
    assert(doneMsg.includes('Se borraron 2 registro(s) de Administración de Fondos'));
    await page.locator('#modal-btn-confirm').click();

    // 4. Caso donde TODOS los registros son ADM de Fondos (Excel)
    await page.evaluate(rows => { appData.permisos = rows; renderMiniList(); }, [rAdm1, rAdm2]);
    await page.locator('#btnExportarExcel').click();
    await page.locator('#modal-title').filter({ hasText: 'Todos los registros son ADM de Fondos' }).waitFor();
    await page.locator('#modal-btn-alt').click(); // Borrar filas del lote
    assert.equal(await page.evaluate(() => appData.permisos.length), 0);

    assert(serverCalls.some(c => c.method === 'validarAdmFondosPorRuts'), 'Debe consultar validarAdmFondosPorRuts en DOTACION');
    assert.deepEqual(errors, []);
    console.log('OK Exportación valida ADM de Fondos desde DOTACION: cancelar, exportar igualmente, borrar filas y exportar, y lote 100% ADM');
  } finally {
    if (browser) await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
