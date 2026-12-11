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
          return { useRegularExpression() { return this; }, matchCase() { return this; }, findAll() {
            return rows.slice(row - 1, row - 1 + height).flatMap((r, i) => new RegExp(pattern, 'i').test(r[col - 1]) ? [{ getRow: () => row + i }] : []);
          } };
        }
      };
    }
  };
}
const context = vm.createContext({ console, SpreadsheetApp: { openById: () => ({ getSheetByName: name => sheets.get(name) }) } });
for (const name of ['Config.js', 'FuncionarioRepository.js']) vm.runInContext(fs.readFileSync(name, 'utf8'), context);
const header = ['Nombre', 'RUT', 'Fecha', 'Calidad'];
sheets.set('BAJASHISTORICO', sheet([header, ['BAJA ANTIGUA', '12345678-5', new Date('2020-01-01'), 'ADMINISTRACION DE FONDOS']]));
for (const calidad of ['ADMINISTRACION DE FONDOS', 'Administración de Fondos', ' ADM. DE FONDOS ']) {
  sheets.set('DOTACION', sheet([header, ['PERSONA ADM', '12345678-5', '', calidad]]));
  const res = context.buscarFuncionarioPorRUT('12345678');
  assert.equal(res.esAdmFondos, true);
  assert.equal(res.calidad, calidad.trim());
  assert.equal(res.desvinculado, false);
  assert.equal(res.tieneHistorialBaja, true);
}
sheets.set('DOTACION', sheet([header, ['PERSONA PLANTA', '11111111-1', '', 'PLANTA'], ['PERSONA ADM', '12345678-5', '', 'ADMINISTRACION DE FONDOS']]));
assert.equal(context.buscarFuncionarioPorRUT('11111111').esAdmFondos, false);
assert.equal(context.buscarFuncionarioPorRUT('22222222').encontrado, false);
sheets.set('DOTACION', sheet([header]));
const baja = context.buscarFuncionarioPorRUT('12345678');
assert.equal(baja.desvinculado, true);
assert.equal(baja.esAdmFondos, undefined, 'El motivo de una baja no es una calidad actual');
sheets.set('DOTACION', sheet([header, ['PERSONA PLANTA', '11111111-1', '', 'PLANTA'], ['PERSONA ADM', '12345678-5', '', 'ADMINISTRACION DE FONDOS']]));
console.log('OK Calidad de DOTACION y prioridad frente a bajas históricas');

const html = fs.readFileSync('Index.html', 'utf8').replace(/<\?!= include\('([^']+)'\); \?>/g, (_, name) => fs.readFileSync(name + '.html', 'utf8'));
const server = http.createServer((req, res) => { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(html); });
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  let browser;
  try {
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await ctx.exposeFunction('__buscar', rut => context.buscarFuncionarioPorRUT(rut));
    await ctx.addInitScript(() => {
      window.google = { script: { get run() {
        let ok, fail;
        const runner = new Proxy({}, { get(_, method) {
          if (method === 'withSuccessHandler') return fn => { ok = fn; return runner; };
          if (method === 'withFailureHandler') return fn => { fail = fn; return runner; };
          return rut => setTimeout(() => method === 'buscarFuncionarioPorRUT' ? window.__buscar(rut).then(ok, fail) : ok({ success: true, data: { items: [] } }), 20);
        } });
        return runner;
      } } };
    });
    await page.goto('http://127.0.0.1:' + server.address().port, { waitUntil: 'networkidle' });
    for (const mod of ['permisos', 'licencias', 'calificaciones']) {
      const pref = mod[0];
      await page.locator(`.tab-btn[data-tab="${mod}"]`).click();
      if (mod !== 'licencias') await page.locator(`#${pref}-numDoc`).fill('2506');
      const buscar = async rut => {
        await page.locator(`#${pref}-run`).fill(rut);
        // Permisos ya consulta al avanzar automáticamente a Fecha Desde.
        if (pref !== 'p') await page.locator(`#${pref}-dv`).click();
      };
      await buscar('12345678');
      await page.waitForFunction(() => !$('app-modal').classList.contains('hidden'));
      assert((await page.locator('#modal-message').innerText()).includes('ADMINISTRACION DE FONDOS'));
      assert.equal(await page.locator(`#${pref}-nombre`).inputValue(), '', 'No completar el ingreso antes de confirmar');
      await page.locator('#modal-btn-confirm').click();
      assert.equal(await page.locator(`#${pref}-nombre`).inputValue(), 'PERSONA ADM');
      assert.equal(await page.locator(`#${pref}-run`).inputValue(), '12345678');
      // Volver a consultar el mismo RUT usa caché y debe volver a pedir confirmación.
      await buscar('12345678');
      await page.waitForFunction(() => !$('app-modal').classList.contains('hidden'));
      await page.locator('#modal-btn-cancel').click();
      for (const field of ['run', 'dv', 'nombre']) assert.equal(await page.locator(`#${pref}-${field}`).inputValue(), '');
      assert.equal(await page.locator(`#${pref}-run`).evaluate(el => el === document.activeElement), true);
      if (mod !== 'licencias') assert.equal(await page.locator(`#${pref}-numDoc`).inputValue(), '2506');
      await buscar('12345678');
      await page.waitForFunction(() => !$('app-modal').classList.contains('hidden'));
      await page.keyboard.press('Escape');
      assert.equal(await page.locator(`#${pref}-run`).inputValue(), '');
      await buscar('11111111');
      await page.waitForFunction(p => $(p + '-nombre').value === 'PERSONA PLANTA', pref);
      assert.equal(await page.locator('#app-modal').isVisible(), false);
    }
    assert.deepEqual(await page.evaluate(() => Object.values(appData).map(rows => rows.length)), [0, 0, 0]);
    assert.deepEqual(errors, []);
    console.log('OK Tres módulos: continuar, cancelar, Escape, caché y funcionario de otra calidad');
  } finally {
    if (browser) await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
