const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {backend,Sheet,row,payload}=require('./persistencia.cjs');
const env=backend(),b=env.context;vm.runInContext(fs.readFileSync('Mantenimiento.js','utf8'),b);
const headers=['DATOS_JSON','FECHA','EMISION_ID','MODULO','CANTIDAD'];
const a=row('permisos','912'),diferente=a.slice();diferente[15]='DATO EXCLUSIVO';
const active=payload({datos:[a,a,a]});env.sheets.set('Emisiones',new Sheet('Emisiones',[headers,[JSON.stringify(active),'2026-10-15',active.id,'permisos',3]]));
const backups=[headers];
const add=(id,datos,fecha)=>{
 const p=payload({datos}),original=[JSON.stringify(p),fecha,p.id,'permisos',datos.length];
 backups.push([JSON.stringify({original,motivo:'Histórico'}),fecha,id,'permisos',datos.length]);
};
add('version-antigua-1',[a],'2026-10-01'); // Cubierto y antiguo: retirar.
add('version-reciente-2',[a,a],'2026-10-14'); // Reciente: conservar.
add('version-exclusiva-3',[diferente],'2026-10-01'); // Diferencia real: conservar.
add('version-otrodoc-4',[row('permisos','913')],'2026-10-01'); // 913 no es 912.
add('version-sinfecha-5',[a],'fecha desconocida'); // No inventar antigüedad.
env.sheets.set('EmisionesRespaldo',new Sheet('EmisionesRespaldo',backups));
const ahora=Date.parse('2026-10-15T12:00:00Z');
const preview=b.conLockEmisiones_(()=>b.limpiarRespaldosAntiguos_(false,ahora));assert.equal(preview.candidatos,1);assert.equal(backups.length,6);
const result=b.conLockEmisiones_(()=>b.limpiarRespaldosAntiguos_(true,ahora));assert.equal(result.retirados,1);assert(result.respaldo);
assert.equal(env.sheets.get(result.respaldo).rows.length,6);
assert(!backups.some(r=>r[2]==='version-antigua-1'));
for(const id of ['version-reciente-2','version-exclusiva-3','version-otrodoc-4','version-sinfecha-5'])assert(backups.some(r=>r[2]===id));
assert.equal(b.conLockEmisiones_(()=>b.limpiarRespaldosAntiguos_(true,ahora)).retirados,0);
// Incluso con todos antiguos, debe quedar un anterior disponible por documento.
backups.find(r=>r[2]==='version-reciente-2')[1]='2026-10-02';
assert.equal(b.conLockEmisiones_(()=>b.limpiarRespaldosAntiguos_(true,ahora)).retirados,0);
console.log('OK Retención de 7 días: cubiertos se retiran con respaldo; recientes, exclusivos, otro decreto, fecha desconocida y último anterior permanecen.');
const protectedEnv=backend(),pctx=protectedEnv.context;vm.runInContext(fs.readFileSync('Mantenimiento.js','utf8'),pctx);
const full=payload({datos:Array.from({length:100},()=>a.slice())});
protectedEnv.sheets.set('Emisiones',new Sheet('Emisiones',[headers,[JSON.stringify(full),'2026-10-15',full.id,'permisos',100]]));
const old=[headers];
for(const [id,n,fecha] of [['menos-49',49,'2026-10-01'],['limite-50',50,'2026-10-01'],['duplicado-50',50,'2026-10-02'],['mas-51',51,'2026-10-01'],['ultimo-60',60,'2026-10-14']]){
 const p=payload({datos:Array.from({length:n},()=>a.slice())}),original=[JSON.stringify(p),fecha,p.id,'permisos',n];
 old.push([JSON.stringify({original,motivo:'Histórico'}),fecha,id,'permisos',n]);
}
protectedEnv.sheets.set('EmisionesRespaldo',new Sheet('EmisionesRespaldo',old));
assert.equal(pctx.duplicadosGuardados_(protectedEnv.sheets.get('EmisionesRespaldo'),true).length,0,'Las copias de 50 también se protegen de la limpieza de idénticos');
assert.equal(pctx.conLockEmisiones_(()=>pctx.limpiarRespaldosAntiguos_(true,ahora)).retirados,1);
assert(!old.some(r=>r[2]==='menos-49'));
for(const id of ['limite-50','duplicado-50','mas-51','ultimo-60'])assert(old.some(r=>r[2]===id));
console.log('OK Umbral 50: retira 49 cubiertos; conserva 50, 51 y las copias idénticas de 50 aunque estén cubiertas y sean antiguas.');
