const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync('ClienteApiJS.html','utf8').replace(/<\/?script>/g,'');
let ok, fail, request, result, failure, timers = 0;
const runner = {
  withSuccessHandler(fn) { ok = fn; return this; },
  withFailureHandler(fn) { fail = fn; return this; },
  actualizarEstadoIngreso(json) { request = JSON.parse(json); }
};
// El punto de entrada explícito funciona sin depender de Function.apply.
runner.actualizarEstadoIngreso.apply = undefined;
const context = vm.createContext({console:{error(){}}, google:{script:{run:runner}}, setTimeout(){ timers++; },clearTimeout(){}, recibir:r=>{result=r;},fallar:e=>{failure=e;}});
vm.runInContext(source,context);
vm.runInContext("SiaperApi.establecerIngreso('documento',true,0,recibir,fallar)",context);
assert.deepEqual(request,{clave:'documento',ingresado:true,revision:0});
assert.equal(timers,0,'Una escritura no debe expirar antes de confirmarse');
ok({success:true,data:{ingresado:true,estadoRevision:1}});
assert.equal(result.ingresado,true);
assert.equal(failure,undefined);
delete runner.actualizarEstadoIngreso;
vm.runInContext("SiaperApi.establecerIngreso('documento',false,1,recibir,fallar)",context);
assert.equal(failure.errorCode,'STALE_CLIENT');
assert(failure.message.includes('Ctrl+F5'));
console.log('OK Llamada explícita del check y diagnóstico de pestaña sin función disponible.');
