const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const { row } = require('./persistencia.cjs');
const deps = process.env.SIAPER_NODE_MODULES || path.join(require('node:os').homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules');
const { chromium } = require(path.join(deps, 'playwright'));
const html = fs.readFileSync('Index.html', 'utf8').replace(/<\?!= include\('([^']+)'\); \?>/g, (_, name) => fs.readFileSync(name + '.html', 'utf8'));
const server = http.createServer((req, res) => { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(html); });
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ channel: 'msedge', headless: true });
    const page = await browser.newPage({ acceptDownloads: true });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('http://127.0.0.1:' + server.address().port, { waitUntil: 'networkidle' });
    // La nube falla y hay edición/guardado en curso: ninguno debe frenar el archivo.
    await page.evaluate(() => {
      window.__cloudCalls = 0;
      guardarProgresoEnNube = () => { window.__cloudCalls++; throw Error('Nube no disponible'); };
      guardadoEnCurso = true; historyBusy = true; editIndex = 0;
      actualizarEstadoLoteUI();
    });
    for (const modulo of ['permisos', 'licencias', 'calificaciones']) {
      const bad = row(modulo); bad[3] = 'INVALIDO'; bad[4] = '';
      if (modulo === 'permisos') { bad[7] = 'DEPENDENCIA-INVALIDA'; bad[8] = ''; bad[10] = 'ABC'; }
      const third = row(modulo); third[3] = 'INVALIDO';
      const lote = [bad, row(modulo), third];
      for (const formato of ['csv', 'excel']) {
        await page.evaluate(({ modulo, lote }) => { currentTab = modulo; appData[modulo] = lote; }, { modulo, lote });
        const downloadPromise = page.waitForEvent('download', { timeout: 10000 });
        await page.locator(formato === 'csv' ? '#btnExportar' : '#btnExportarExcel').click();
        const download = await downloadPromise;
        assert(download.suggestedFilename().endsWith(formato === 'csv' ? '.csv' : '.xlsx'));
        const bytes = fs.readFileSync(await download.path());
        assert(bytes.length > 100);
        if (formato === 'excel') assert.equal(bytes.subarray(0, 2).toString(), 'PK');
        const message = await page.locator('#modal-message').innerText();
        assert(message.includes('Registro 1: el dígito verificador'));
        assert(message.includes('Registro 1: falta el nombre'));
        assert(message.includes('Registro 3: el dígito verificador'));
        if (modulo === 'permisos') {
          assert(message.includes('H debe ser un código'));
          assert(message.includes('K, número de documento'));
          assert(bytes.toString(formato === 'csv' ? 'latin1' : 'utf8').includes('DEPENDENCIA-INVALIDA'));
        }
        assert.equal(await page.evaluate(() => window.__cloudCalls), 0);
        assert.deepEqual(await page.evaluate(modulo => appData[modulo], modulo), lote);
        await page.locator('#modal-btn-confirm').click();
      }
    }
    // Datos especialmente incompletos tampoco deben lanzar excepciones ni ocultar otros errores.
    const incidencias = await page.evaluate(() => {
      const errores = [];
      prepararFilasExportacion('permisos', [[], Array(28).fill('INVALIDO')], errores);
      return errores;
    });
    assert(incidencias.some(e => e.includes('Registro 1:')));
    assert(incidencias.some(e => e.includes('Registro 2:')));
    assert(incidencias.some(e => e.includes('M no es válido')));
    assert.deepEqual(errors, []);
    console.log('OK Descargas reales CSV y Excel en los tres módulos: múltiples incidencias, H/I, nube no disponible, operación en curso y lote original intacto.');
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
