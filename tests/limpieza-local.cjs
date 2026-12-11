const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('LocalStorageJS.html','utf8').replace(/<\/?script>/g,'');
let ahora=Date.now(),limite=Infinity;
const storage={};
Object.defineProperties(storage,{
  getItem:{value:k=>Object.hasOwn(storage,k)?storage[k]:null},
  setItem:{value:(k,v)=>{const total=Object.keys(storage).filter(x=>x!==k).reduce((n,x)=>n+storage[x].length,0)+String(v).length;if(total>limite){const e=new Error('Quota');e.name='QuotaExceededError';throw e;}storage[k]=String(v);}},
  removeItem:{value:k=>{delete storage[k];}}
});
const intervals=[];
function session(key){
 const ctx=vm.createContext({localStorage:storage,Date:class extends Date{static now(){return ahora;}},setInterval:(fn,ms)=>intervals.push({fn,ms}),window:{addEventListener(){}},document:{addEventListener(){}}});
 vm.runInContext(source+';globalThis.manager=BorradoresLocales;',ctx);ctx.manager.iniciar(key);return ctx.manager;
}
const prefix='siaper_borrador_v2_',current=prefix+'actual';
const draft=(n=1,age=0)=>({data:{permisos:[[n]],licencias:[],calificaciones:[]},date:new Date(ahora-age).toISOString()});
storage.setItem('otra-aplicacion','NO BORRAR');
storage.setItem(prefix+'vencido',JSON.stringify(draft(0,8*86400000)));
const a=session(current);assert.equal(storage.getItem(prefix+'vencido'),null);
a.escribir(current,JSON.stringify(draft()));
let uuid=0;a.conservar(draft(),()=>String(++uuid));a.conservar(draft(),()=>String(++uuid));
assert.equal(a.entradas().length,2,'Misma copia de recuperación no se duplica');
assert.equal(uuid,1);
const otherKey=prefix+'otra-activa',b=session(otherKey);b.escribir(otherKey,JSON.stringify(draft(999)));
for(let i=0;i<30;i++){ahora++;a.conservar(draft(i),()=>String(++uuid));}
assert(a.entradas().length<=12,'Diez recuperables más dos sesiones activas');
assert(storage.getItem(current));assert(storage.getItem(otherKey));assert.equal(storage.getItem('otra-aplicacion'),'NO BORRAR');
a.limpiar(true);assert.equal(a.entradas().length,2,'Limpieza manual conserva ambas sesiones');
storage.setItem(prefix+'viejo',JSON.stringify(draft(1,9*86400000)));
intervals.find(i=>i.ms===300000).fn();assert.equal(storage.getItem(prefix+'viejo'),null,'Limpieza periódica');
// Cuota compartida: se liberan copias inactivas, conservando contenido activo y ajeno.
storage.setItem(prefix+'grande',JSON.stringify({...draft(88),extra:'x'.repeat(4000)}));
limite=Object.keys(storage).reduce((n,k)=>n+storage[k].length,0)+50;
a.escribir(current,JSON.stringify({...draft(99),extra:'y'.repeat(1000)}));
assert.equal(storage.getItem(prefix+'grande'),null);assert.equal(JSON.parse(storage.getItem(current)).data.permisos[0][0],99);
assert(storage.getItem(otherKey));assert.equal(storage.getItem('otra-aplicacion'),'NO BORRAR');
const original=storage.getItem(current);limite=100;
assert.throws(()=>a.escribir(current,JSON.stringify({...draft(),extra:'z'.repeat(10000)})),/Quota/);
assert.equal(storage.getItem(current),original,'Fallo definitivo no reemplaza el borrador activo');
console.log('OK Borradores: deduplicación, retención, límite, limpieza periódica/manual, cuota realista y protección de otras sesiones/aplicaciones.');
