const assert=require('node:assert/strict');
const {backend,row,payload,Sheet}=require('./persistencia.cjs');
const uuid=require('node:crypto').randomUUID;
const r=(doc,desde='09/10/2026')=>{const x=row('permisos',doc);x[13]=desde;return x;};
{
 const {context:b,sheets}=backend();
 const original=payload({datos:[r('283'),r('283','10/10/2026')]});
 assert(b.guardarEmision(JSON.stringify(original)).success);
 const changed=payload({datos:[r('283'),r('283','11/10/2026')]});
 changed.datos[1][2]='11111111';changed.datos[1][3]='1';
 const preview=b.prepararGuardadoEmision(JSON.stringify(changed)).data;
 assert.equal(preview.faltantes,1);
 assert.equal(b.guardarEmision(JSON.stringify({...changed,permitirFaltantes:true})).errorCode,'MISSING_RECORDS');
 assert.equal(b.guardarEmision(JSON.stringify({...changed,permitirFaltantes:'true',revisionDocumento:preview.revision})).errorCode,'MISSING_RECORDS');
 const confirmed={...changed,permitirFaltantes:true,revisionDocumento:preview.revision};
 const result=b.guardarEmision(JSON.stringify(confirmed));
 assert(result.success);assert.equal(result.id,original.id);
 assert.equal(b.guardarEmision(JSON.stringify(confirmed)).version,result.version);
 const backups=b.obtenerHistorialEmisiones(true).data.items;
 assert(backups.some(i=>JSON.stringify(b.obtenerEmisionPorId(i.id,true).data.datos)===JSON.stringify(original.datos)));
 const stale={...original,id:uuid(),version:0,requestId:uuid(),permitirFaltantes:true,revisionDocumento:preview.revision};
 assert.equal(b.guardarEmision(JSON.stringify(stale)).errorCode,'CONFLICT');
 assert.equal(sheets.get('Emisiones').rows.length,2);
 console.log('OK Guardar de igual forma exige confirmación vigente, conserva respaldo y admite reintentos.');
}
{
 const {context:b,sheets}=backend();const p=payload({datos:[r('912'),r('912','10/10/2026')]});
 assert(b.guardarEmision(JSON.stringify(p)).success);
 const duplicate=b.guardarEmision(JSON.stringify(payload({datos:p.datos})));
 assert(duplicate.success && duplicate.sinCambios);assert.equal(duplicate.id,p.id);
 assert.equal(sheets.get('Emisiones').rows.length,2);
 const small=payload({datos:[r('912')]});
 assert.equal(b.prepararGuardadoEmision(JSON.stringify(small)).data.faltantes,1);
 assert.equal(b.guardarEmision(JSON.stringify(small)).errorCode,'MISSING_RECORDS');
 const replaced=payload({datos:[r('912'),r('912','11/10/2026')]});
 replaced.datos[1][2]='11111111';replaced.datos[1][3]='1';
 assert.equal(b.guardarEmision(JSON.stringify(replaced)).errorCode,'MISSING_RECORDS');
 const renamed={...p,version:1,requestId:uuid(),datos:[r('913')]};
 assert.equal(b.guardarEmision(JSON.stringify(renamed)).errorCode,'DOCUMENT_CHANGED');
 assert.equal(b.guardarEmision(JSON.stringify(payload({datos:[r('912'),r('913')]}))).errorCode,'MIXED_DOCUMENTS');
 const extra={...p,version:1,requestId:uuid(),datos:[...p.datos,r('912','11/10/2026')]};
 const preview=b.prepararGuardadoEmision(JSON.stringify(extra)).data;
 const race={...p,version:1,requestId:uuid(),datos:[...p.datos,r('912','12/10/2026')]};
 assert(b.guardarEmision(JSON.stringify(race)).success);
 assert.equal(b.guardarEmision(JSON.stringify({...extra,id:uuid(),version:0,revisionDocumento:preview.revision})).errorCode,'CONFLICT');
 const update=payload({datos:[...race.datos,r('912','13/10/2026')]});
 update.revisionDocumento=b.prepararGuardadoEmision(JSON.stringify(update)).data.revision;
 const canonical=b.guardarEmision(JSON.stringify(update));
 assert(canonical.success);assert.equal(canonical.id,p.id);assert.equal(sheets.get('Emisiones').rows.length,2);
 assert.equal(b.guardarEmision(JSON.stringify(update)).version,canonical.version,'Reintento con ID provisional reconoce el guardado canónico');
 console.log('OK No duplicar; omisiones incluso con igual cantidad; renumeración; mezcla y concurrencia entre confirmación y escritura.');
}
{
 const env=backend();env.sheets.delete('EmisionesControl');
 const h=['DATOS_JSON','FECHA','EMISION_ID','MODULO','CANTIDAD'];
 const values=[h];
 for(const [datos,date] of [[[r('912'),r('912','10/10/2026')],'2026-10-14T10:00:00Z'],[[r('912')],'2026-10-15T10:00:00Z'],[[r('912'),r('913')],'2026-10-15T11:00:00Z']]){
   const p=payload({datos});values.push([JSON.stringify(p),new Date(date),p.id,'permisos',datos.length]);
 }
 env.sheets.set('Emisiones',new Sheet('Emisiones',values));
 assert(env.context.optimizarHistorialEmisiones().success);
 const hist=env.context.obtenerHistorialEmisiones().data.items;
 assert.equal(hist.length,2);
 assert.equal(hist.find(i=>i.documento.numero==='912').cantidad,2);
 assert.equal(hist.find(i=>i.documento.numero==='913').cantidad,1);
 const versions=env.context.obtenerHistorialEmisiones(true).data.items;
 assert(versions.some(i=>i.documento.numero==='912' && i.cantidad===1));
 const combined=env.context.obtenerHistorialEmisiones(false,true).data.items;
 assert(combined.some(i=>i.documento.numero==='912' && i.respaldo));
 assert(combined.some(i=>i.documento.numero==='912' && !i.respaldo));
 for(const i of versions) assert(env.context.obtenerEmisionPorId(i.id,true).success);
 assert(Array.from(env.sheets.keys()).some(k=>k.startsWith('EmisionesAntesOpt_')));
 const n=env.sheets.get('EmisionesRespaldo').rows.length;
 assert(env.context.optimizarHistorialEmisiones().success);
 assert.equal(env.sheets.get('EmisionesRespaldo').rows.length,n);
 console.log('OK Migración idempotente con copia completa: 912 y 913 separados, principal más completo y versiones recuperables.');
}
{
 const env=backend();env.sheets.delete('EmisionesControl');
 const h=['DATOS_JSON','FECHA','EMISION_ID','MODULO','CANTIDAD'];const p=payload();
 const small=payload({datos:[...p.datos,r('100','10/10/2026')]});
 const values=[h,[JSON.stringify(p),new Date(),p.id,'permisos',1],[JSON.stringify(small),new Date(),small.id,'permisos',2]];
 env.sheets.set('Emisiones',new Sheet('Emisiones',values));
 const original=JSON.stringify(values);env.ss.insertSheet('EmisionesRespaldo').failWrites=true;
 assert.equal(env.context.optimizarHistorialEmisiones().success,false);
 assert.equal(JSON.stringify(values),original);assert(!env.sheets.has('EmisionesControl'));
 console.log('OK Si falla el archivo de versiones, la optimización no sustituye la hoja activa.');
}
