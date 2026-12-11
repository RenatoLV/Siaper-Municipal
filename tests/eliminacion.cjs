const assert=require('node:assert/strict');
const {backend,row,payload,Sheet}=require('./persistencia.cjs');
const e=backend(),b=e.context;
const a=payload({datos:[row('permisos','913')]}),otro=payload({datos:[row('permisos','914')]});
assert(b.guardarEmision(a).success);assert(b.guardarEmision(otro).success);
const edit=JSON.parse(JSON.stringify(a));edit.version=1;edit.requestId='solicitud-nueva-123';edit.datos[0][15]='CORREGIDO';assert(b.guardarEmision(edit).success);
const mismoNumeroOtroAno=payload({datos:[row('permisos','913')]});mismoNumeroOtroAno.datos[0][11]='08/10/2025';assert(b.guardarEmision(mismoNumeroOtroAno).success);
const key=b.claveDocumento_('permisos',a.datos[0]),request={documentos:[key]};
let plan=b.prepararEliminacionGuardados(request);assert(plan.success);assert.equal(plan.actuales,1);assert.equal(plan.anteriores,1);
assert.equal(b.prepararEliminacionGuardados({guardados:[{id:a.id,respaldo:false,version:1}]}).errorCode,'CONFLICT');
assert.equal(e.sheets.get('Emisiones').rows.length,4,'Preparar no borra');
// Detectar contenido cambiado incluso con la misma versión, fecha y cantidad.
const active=e.sheets.get('Emisiones').rows.find(r=>r[2]===a.id),before=active[0];
active[0]=active[0].replace('CORREGIDO','CAMBIADO');
assert.equal(b.eliminarGuardadosDefinitivamente(request,plan.revision).errorCode,'CONFLICT');assert.equal(e.sheets.get('Emisiones').rows.length,4);
active[0]=before;
assert(b.eliminarGuardadosDefinitivamente(request,plan.revision).success);
assert.equal(b.obtenerEmisionPorId(a.id).errorCode,'NOT_FOUND');assert(b.obtenerEmisionPorId(otro.id).success);assert(b.obtenerEmisionPorId(mismoNumeroOtroAno.id).success);
assert.equal(e.sheets.get('EmisionesRespaldo').rows.length,1,'No crea nuevos respaldos');
// Borrar varios de una selección y preservar documento con mismo número de otro año.
const r2={guardados:[{id:otro.id,respaldo:false},{id:mismoNumeroOtroAno.id,respaldo:false}]};
plan=b.prepararEliminacionGuardados(r2);assert(plan.success);assert.equal(plan.actuales,2);assert(b.eliminarGuardadosDefinitivamente(r2,plan.revision).success);assert.equal(e.sheets.get('Emisiones').rows.length,1);
// Respaldo histórico mezclado y fragmentado: borrar sólo 913, conservar 914 y sus metadatos.
const mixed=payload({datos:[row('permisos','913'),row('permisos','914')]});mixed.datos[1][15]='X'.repeat(80000);
b.conLockEmisiones_(()=>{
 b.escribirFila_(e.sheets.get('Emisiones'),2,JSON.stringify(mixed),[new Date(),mixed.id,'permisos',2]);
 b.respaldarFila_(e.sheets.get('Emisiones'),2,'Mixto antiguo');
});
plan=b.prepararEliminacionGuardados(request);assert.equal(plan.actuales,1);assert.equal(plan.anteriores,1);assert(b.eliminarGuardadosDefinitivamente(request,plan.revision).success);
assert.equal(b.obtenerEmisionPorId(mixed.id).datos.length,1);assert.equal(b.obtenerEmisionPorId(mixed.id).datos[0][10],'914');
const backup=e.sheets.get('EmisionesRespaldo').rows[1][2];const recovered=b.obtenerEmisionPorId(backup,true);assert.equal(recovered.datos.length,1);assert.equal(recovered.datos[0][15].length,80000);
const backupOnly={guardados:[{id:backup,respaldo:true}]};plan=b.prepararEliminacionGuardados(backupOnly);assert(b.eliminarGuardadosDefinitivamente(backupOnly,plan.revision).success);assert(b.obtenerEmisionPorId(mixed.id).success);
assert.equal(b.prepararEliminacionGuardados({guardados:[]}).success,false);
assert.equal(b.prepararEliminacionGuardados({guardados:[{id:'no-existe-123',respaldo:false}]}).errorCode,'NOT_FOUND');
// Si Sheets falla después de una eliminación, informar el resultado parcial exacto.
const z=payload({datos:[row('permisos','999')]});assert(b.guardarEmision(z).success);
const partial={guardados:[{id:mixed.id,respaldo:false},{id:z.id,respaldo:false}]};plan=b.prepararEliminacionGuardados(partial);
const sheet=e.sheets.get('Emisiones'),del=sheet.deleteRow.bind(sheet);let calls=0;sheet.deleteRow=n=>{if(++calls===2)throw new Error('red');del(n);};
const result=b.eliminarGuardadosDefinitivamente(partial,plan.revision);assert.equal(result.errorCode,'PARTIAL_DELETE');assert.equal(result.data.completados,1);assert.equal(e.isLocked(),false);
console.log('OK Borrado: vista previa, conflictos, documento exacto, selección múltiple, respaldos, lotes mixtos/grandes y fallos parciales.');
