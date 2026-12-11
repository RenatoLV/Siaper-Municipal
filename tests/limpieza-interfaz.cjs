const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {backend,row,payload}=require('./persistencia.cjs');
const deps=process.env.SIAPER_NODE_MODULES || path.join(require('node:os').homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules');
const {chromium}=require(path.join(deps,'playwright'));
const html=fs.readFileSync('Index.html','utf8').replace(/<\?!= include\('([^']+)'\); \?>/g,(_,name)=>fs.readFileSync(name+'.html','utf8'));
const env=backend(),b=env.context;
for(const doc of ['913','914']) {
 const p=payload({datos:Array.from({length:53},()=>row('permisos',doc))});assert(b.guardarEmision(p).success);
 p.version=1;p.requestId='editar-'+doc+'-123';p.datos[0][15]='EDITADO';assert(b.guardarEmision(p).success);
}
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try {
  const context=await browser.newContext({viewport:{width:1100,height:1000}}),page=await context.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await context.exposeFunction('__backend',async(method,args)=>b[method](...args));
  await context.addInitScript(()=>{
   window.google={script:{get run(){let ok,fail;const runner=new Proxy({},{get(_,method){
    if(method==='withSuccessHandler')return fn=>{ok=fn;return runner;};
    if(method==='withFailureHandler')return fn=>{fail=fn;return runner;};
    return (...args)=>setTimeout(()=>window.__backend(method,args).then(ok,fail),20);
   }});return runner;}}};
  });
  let accept=true,confirmations=[];page.on('dialog',d=>{confirmations.push(d.message());return accept?d.accept():d.dismiss();});
  await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'networkidle'});
  await page.locator('#btn-history-toggle').click();await page.waitForFunction(()=>historialCargado);
  assert.equal(await page.locator('.delete-document').count(),2);
  await page.locator('#history-select-visible').click();
  assert.equal(await page.locator('.history-card[data-selected="true"]').count(),2);
  await page.locator('#history-clear-selection').click();
  await page.locator('#history-scroll').evaluate(el=>el.scrollTop=0);
  await page.screenshot({path:'tests/ui-historial-redesign-desktop.png'});
  await page.locator('#history-panel').screenshot({path:'tests/ui-historial-final.png'});
  await page.locator('.history-menu>summary').first().click();
  assert(await page.locator('.delete-document').first().isVisible());
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#history-panel').evaluate(el=>el.inert),false,'Escape cierra primero el menú');
  assert.equal(await page.locator('.history-menu[open]').count(),0);
  // Cancelación no muta nada.
  accept=false;await page.locator('.history-menu>summary').first().click();await page.locator('.delete-document').first().click();await page.waitForFunction(()=>!historyBusy);
  assert.equal(b.obtenerHistorialEmisiones(false,true).items.length,4);
  assert(confirmations.at(-1).includes('1 versión(es) anterior(es)'));
  accept=true;
  // Seleccionar únicamente versiones anteriores de los dos documentos.
  for(const summary of await page.locator('.history-previous summary').all())await summary.click();
  for(const checkbox of await page.locator('[data-previous="true"] .history-select').all())await checkbox.check();
  assert.equal(await page.locator('#history-delete-selected').textContent(),'Borrar seleccionados (2)');
  assert.equal(await page.locator('.history-card[data-selected="true"]').count(),2);
  await page.setViewportSize({width:390,height:844});
  await page.locator('#history-scroll').evaluate(el=>el.scrollTop=0);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=390));
  assert(await page.locator('#history-selection-bar').evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
  assert(await page.locator('#btn-history-close').isVisible());
  await page.screenshot({path:'tests/ui-historial-redesign-mobile.png'});
  await page.setViewportSize({width:1100,height:1000});
  await page.locator('#history-delete-selected').click();await page.waitForFunction(()=>!historyBusy && historialCargado && historialesEnMemoria.length===2);
  assert.equal(b.obtenerHistorialEmisiones(true).items.length,0);
  assert.equal(b.obtenerHistorialEmisiones().items.length,2);
  // Documento completo: conserva el otro y limpia la selección.
  await page.locator('.history-menu>summary').first().click();await page.locator('.delete-document').first().click();await page.waitForFunction(()=>!historyBusy && historialCargado && historialesEnMemoria.length===1);
  assert.equal(await page.locator('#history-delete-selected').textContent(),'Borrar seleccionados (0)');
  // Una cuota realmente llena en el navegador se recupera sin tocar otras apps.
  await page.evaluate(()=>{
   localStorage.setItem('otro-sistema','NO BORRAR');
   for(let i=0;i<80;i++) {
    try {localStorage.setItem(BORRADOR_PREFIX+'legacy-'+i,JSON.stringify({schema:2,data:{permisos:[],licencias:[],calificaciones:[]},formularios:[],date:new Date(Date.now()-i*1000).toISOString(),padding:'x'.repeat(120000)}));}
    catch(e){if(e.name!=='QuotaExceededError')throw e;break;}
   }
   $('p-numDoc').value='FORMULARIO PENDIENTE';triggerAutoSave();
   if(!localDisponible)throw new Error('No recuperó cuota');
   if(localStorage.getItem('otro-sistema')!=='NO BORRAR')throw new Error('Borró otra aplicación');
   const antes=BorradoresLocales.entradas().length;
   conservarAntesDeReemplazar();conservarAntesDeReemplazar();
   if(BorradoresLocales.entradas().length>antes+1)throw new Error('Duplicó la recuperación');
  });
  await page.locator('.history-help>summary').click();await page.locator('#btn-clean-local').click();
  assert.equal(await page.evaluate(()=>BorradoresLocales.entradas().length),1);
  assert.equal(await page.locator('#p-numDoc').inputValue(),'FORMULARIO PENDIENTE');
  await page.setViewportSize({width:390,height:844});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=390));
  await page.screenshot({path:'tests/ui-limpieza-mobile.png'});
  assert.deepEqual(errors,[]);
  console.log('OK Navegador: cancelación, borrado múltiple de anteriores, documento completo, cuota llena, deduplicación, limpieza manual y vista móvil.');
 } finally {await browser.close();server.close();}
})().catch(e=>{console.error(e);server.close();process.exitCode=1;});
