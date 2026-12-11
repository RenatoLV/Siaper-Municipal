const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const deps = process.env.SIAPER_NODE_MODULES || path.join(require('node:os').homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules');
const { chromium } = require(path.join(deps, 'playwright'));

const sheets = new Map();
function sheet(rows) {
  return {
    getLastRow: () => rows.length,
    getRange(row, col, height = 1, width = 1) {
      return {
        getValues: () => rows.slice(row - 1, row - 1 + height).map(r => r.slice(col - 1, col - 1 + width)),
        getValue: () => rows[row - 1][col - 1],
        createTextFinder(pattern) {
          return {
            useRegularExpression() { return this; },
            matchCase() { return this; },
            findAll() {
              return rows.slice(row - 1, row - 1 + height)
                .flatMap((r, i) => new RegExp(pattern, 'i').test(r[col - 1]) ? [{ getRow: () => row + i }] : []);
            }
          };
        }
      };
    }
  };
}

// 1. Backend: obtenerCatalogoFuncionarios y onOpen según AuthMode
const context = vm.createContext({
  console,
  SpreadsheetApp: { openById: () => ({ getSheetByName: name => sheets.get(name) }) }
});
for (const name of ['Config.js', 'FuncionarioRepository.js']) {
  vm.runInContext(fs.readFileSync(name, 'utf8'), context);
}

const header = ['Nombre', 'RUT', 'Fecha', 'Calidad'];
const dotacionRows = [
  header,
  ['JOSE LUIS LARRONDO SALAS', '13761413-8', '', 'PLANTA'],
  ['PERSONA ADM FONDOS', '12345678-5', '', 'ADMINISTRACION DE FONDOS'],
  ['FILA INVALIDA', 'SIN-RUT', '', 'PLANTA']
];
const bajasRows = [
  header,
  ['JOSE LUIS LARRONDO SALAS', '13761413-8', new Date('2019-05-01'), 'RENUNCIA'],
  ['EX FUNCIONARIO ANTIGUO', '22222222-2', new Date('2018-01-01'), 'TERMO ANTIGUO'],
  ['EX FUNCIONARIO RECIENTE', '22222222-2', new Date('2024-03-10'), 'RENUNCIA VOLUNTARIA']
];
sheets.set('DOTACION', sheet(dotacionRows));
sheets.set('BAJASHISTORICO', sheet(bajasRows));

const cat = context.obtenerCatalogoFuncionarios();
assert.equal(cat.catalogo, true);
assert.equal(cat.items.length, 3, 'Solo 3 RUTs válidos, priorizando DOTACION y última baja');
const larrondo = cat.items.find(x => x[0] === '13761413');
assert.deepEqual(Array.from(larrondo), ['13761413', '8', 'JOSE LUIS LARRONDO SALAS', 0, 'PLANTA', 0, 1]);
const adm = cat.items.find(x => x[0] === '12345678');
assert.deepEqual(Array.from(adm), ['12345678', '5', 'PERSONA ADM FONDOS', 0, 'ADMINISTRACION DE FONDOS', 1, 0]);
const baja = cat.items.find(x => x[0] === '22222222');
assert.deepEqual(Array.from(baja), ['22222222', '2', 'EX FUNCIONARIO RECIENTE', 1, 'RENUNCIA VOLUNTARIA', 0, 1]);
console.log('OK Backend obtenerCatalogoFuncionarios: deduplicación, prioridad DOTACION, última baja y ADM de fondos');

// Verificar que onOpen en AuthMode.LIMITED / NONE no dispara alerta de error ni showModelessDialog
const mantCtx = vm.createContext({
  console,
  Date,
  Set,
  Map,
  APP_CONFIG: { sheets: { emisiones: 'Emisiones' } },
  ScriptApp: { AuthMode: { FULL: 'FULL', LIMITED: 'LIMITED', NONE: 'NONE' } },
  HtmlService: { createHtmlOutput: () => ({ setWidth() { return this; }, setHeight() { return this; } }) },
  SpreadsheetApp: {
    getActiveSpreadsheet: () => ({ getSheetByName: () => null, getSpreadsheetTimeZone: () => 'America/Santiago' }),
    getUi: () => {
      const ui = {
        menuItems: [],
        createMenu() { return { addItem(l, f) { ui.menuItems.push(f); return this; }, addToUi() {} }; },
        showModelessDialog() { uiCalls.dialog++; },
        alert(msg) { uiCalls.alert++; uiCalls.alertMsg = msg; }
      };
      return ui;
    }
  }
});
const uiCalls = { dialog: 0, alert: 0, alertMsg: '' };
vm.runInContext(fs.readFileSync('EmisionesRepository.js', 'utf8'), mantCtx);
vm.runInContext(fs.readFileSync('ReporteDecretos.js', 'utf8'), mantCtx);
vm.runInContext(fs.readFileSync('Mantenimiento.js', 'utf8'), mantCtx);

mantCtx.onOpen({ authMode: 'LIMITED' });
assert.equal(uiCalls.dialog, 0, 'En AuthMode.LIMITED no debe abrir showModelessDialog');
assert.equal(uiCalls.alert, 0, 'En AuthMode.LIMITED no debe saltar la alerta de error al abrir Sheets');
mantCtx.onOpen({ authMode: 'NONE' });
assert.equal(uiCalls.dialog, 0);
assert.equal(uiCalls.alert, 0);
mantCtx.onOpen({ authMode: 'FULL' });
assert.equal(uiCalls.dialog, 1, 'En AuthMode.FULL sí abre el reporte automáticamente');
assert.equal(uiCalls.alert, 0);
console.log('OK onOpen con AuthMode.LIMITED/NONE no muestra alerta al abrir Sheets y funciona en AuthMode.FULL');

// 2. Navegador real con IndexedDB, buscador instantáneo por RUT y Nombre y persistencia tras recarga
const html = fs.readFileSync('Index.html', 'utf8').replace(/<\?!= include\('([^']+)'\); \?>/g, (_, name) => fs.readFileSync(name + '.html', 'utf8'));
const server = http.createServer((req, res) => { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(html); });

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  let browser;
  try {
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));

    const serverCounts = { catalogo: 0, individual: 0 };
    await ctx.exposeFunction('__backend', async (method, args) => {
      if (method === 'obtenerCatalogoFuncionarios') {
        serverCounts.catalogo++;
        return context.obtenerCatalogoFuncionarios();
      }
      if (method === 'buscarFuncionarioPorRUT') {
        serverCounts.individual++;
        return context.buscarFuncionarioPorRUT(args[0]);
      }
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
    assert.equal(serverCounts.catalogo, 1);
    assert((await page.locator('#nomina-cache-status').innerText()).includes('3 funcionarios'));

    // Búsqueda por RUT desde IndexedDB sin llamar al servidor
    await page.locator('#p-run').fill('13761413');
    await page.locator('#p-dv').click();
    await page.waitForFunction(() => document.getElementById('p-nombre').value === 'JOSE LUIS LARRONDO SALAS');
    assert.equal(serverCounts.individual, 0, 'Búsqueda de RUT debe ser instantánea desde IndexedDB');

    // Buscador por nombre con teclado (ArrowDown + Enter)
    await page.locator('#p-run').fill('');
    await page.locator('#p-dv').fill('');
    await page.locator('#p-nombre').fill('LARRONDO');
    await page.locator('#p-nombre-suggest .nomina-suggest-item').first().waitFor({ state: 'visible' });
    await page.locator('#p-nombre').press('ArrowDown');
    await page.locator('#p-nombre').press('Enter');
    assert.equal(await page.locator('#p-run').inputValue(), '13761413');
    assert.equal(await page.locator('#p-dv').inputValue(), '8');
    assert.equal(await page.locator('#p-nombre').inputValue(), 'JOSE LUIS LARRONDO SALAS');
    assert.equal(serverCounts.individual, 0);

    // Buscador en Licencias con ADM DE FONDOS exige confirmación antes de rellenar nombre
    await page.locator('.tab-btn[data-tab="licencias"]').click();
    await page.locator('#l-nombre').fill('ADM FONDOS');
    await page.locator('#l-nombre-suggest .nomina-suggest-item').first().dispatchEvent('mousedown');
    await page.waitForFunction(() => !document.getElementById('app-modal').classList.contains('hidden'));
    assert.equal(await page.locator('#l-nombre').inputValue(), '', 'No completar nombre de ADM de fondos antes de confirmar');
    await page.locator('#modal-btn-confirm').click();
    assert.equal(await page.locator('#l-nombre').inputValue(), 'PERSONA ADM FONDOS');
    assert.equal(await page.locator('#l-run').inputValue(), '12345678');
    assert.equal(serverCounts.individual, 0);

    // Buscador en Calificaciones por RUT parcial con desvinculado muestra advertencia
    await page.locator('.tab-btn[data-tab="calificaciones"]').click();
    await page.locator('#c-run').fill('2222');
    await page.locator('#c-run-suggest .nomina-suggest-item').first().waitFor({ state: 'visible' });
    await page.locator('#c-run-suggest .nomina-suggest-item').first().dispatchEvent('mousedown');
    await page.waitForFunction(() => !document.getElementById('app-modal').classList.contains('hidden'));
    assert((await page.locator('#modal-title').innerText()).includes('Desvinculado'));
    await page.locator('#modal-btn-confirm').click();
    assert.equal(await page.locator('#c-nombre').inputValue(), 'EX FUNCIONARIO RECIENTE');

    // Recarga de página usa IndexedDB persistido sin volver a pedir catálogo al servidor
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.getElementById('nomina-cache-status').dataset.state === 'ready');
    assert.equal(serverCounts.catalogo, 1, 'Tras recargar debe leer desde IndexedDB sin saturar el servidor');
    await page.locator('#p-run').fill('13761413');
    await page.locator('#p-dv').click();
    await page.waitForFunction(() => document.getElementById('p-nombre').value === 'JOSE LUIS LARRONDO SALAS');
    assert.equal(serverCounts.individual, 0);

    // Nuevo funcionario en planilla + botón Actualizar nómina
    dotacionRows.push(['NUEVA PERSONA', '33333333-3', '', 'CONTRATA']);
    await page.locator('#btn-refresh-nomina').click();
    await page.waitForFunction(() => document.getElementById('nomina-cache-status').innerText.includes('4 funcionarios'));
    assert.equal(serverCounts.catalogo, 2);
    await page.locator('#p-nombre').fill('NUEVA');
    await page.locator('#p-nombre-suggest .nomina-suggest-item').first().dispatchEvent('mousedown');
    assert.equal(await page.locator('#p-run').inputValue(), '33333333');
    assert.equal(await page.locator('#p-nombre').inputValue(), 'NUEVA PERSONA');

    // Sin desbordamiento en móvil (390px) con sugerencias abiertas
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('#p-nombre').fill('LARRONDO');
    await page.locator('#p-nombre-suggest .nomina-suggest-item').first().waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= 390), true);

    assert.deepEqual(errors, []);
    console.log('OK Navegador: IndexedDB persistente, buscador instantáneo por RUT/Nombre, teclado, ADM fondos, desvinculado, actualización y móvil');
  } finally {
    if (browser) await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
