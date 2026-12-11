# Guardados e historial: revisión del 15/10/2026

## Diagnóstico

El CSV adjunto contiene 365 filas de guardados. Había lotes con filas de distintos decretos: 157 guardados parecían pertenecer al 912 porque la etiqueta se construía con la primera fila. Al separar las filas por servicio, tipo, número y fecha se identificaron 17 documentos, incluido el 913 con 15 registros. El 912 tiene una versión de 106 registros; su última fila de guardado contenía 49, de los cuales 15 correspondían al 913. Hay fechas distintas del 953 que se conservan como documentos independientes.

La edición del encabezado del formulario no cambiaba el número dentro de los registros ya agregados. Además, había confirmaciones repetidas del mismo contenido, y el historial podía seguir filtrando respaldos, otro módulo o una búsqueda antigua después de guardar.

## Comportamiento nuevo

1. Antes de escribir, consultar el estado actual del documento y mostrar tipo, número, fecha, cantidad, tiempo desde el anterior, cantidad anterior y cantidad de la versión más completa.
2. Si cambió el número del formulario, exigir una confirmación separada para aplicar ese documento a TODOS los registros y conservar el decreto anterior. Para comenzar otro listado, cancelar e iniciar un lote nuevo. No mezclar documentos al agregar filas.
3. Advertir la omisión de funcionarios/registros respecto de la versión más completa y de la última disponible. La comparación distingue RUN y DV, con multiplicidad: una misma persona puede tener varios registros. Incluye omisiones cuando la cantidad total no baja pero se reemplaza un funcionario por otro. El botón amarillo **Guardar de igual forma** permite continuar mediante confirmación explícita de la revisión vigente; **Cancelar** cierra sin guardar. Se conserva el respaldo anterior. Si otra sesión cambia el documento, se exige revisarlo nuevamente.
4. Volver a comprobar el estado del documento dentro del bloqueo del servidor. Si cambió desde la confirmación, no sobrescribir.
5. El contenido idéntico reutiliza el guardado, su ID y su versión. Una actualización confirmada del mismo documento usa el lote existente y respalda el contenido anterior, incluso si llega desde una sesión nueva con un ID provisional. Un reintento reconoce la misma solicitud aunque haya adoptado el ID canónico.
6. Incorporar inmediatamente al historial el resumen de la escritura confirmada, restablecer la vista de guardados y reconciliarla con el servidor. Una lectura fallida no oculta la confirmación recibida. Se ignoran respuestas anteriores y lecturas de la vista de respaldos que ya no está seleccionada.
7. Mantener la posibilidad de revisar versiones anteriores en Respaldos. No fusionar automáticamente registros o correcciones contradictorias de distintas versiones.

Licencias conserva la posibilidad de incluir números de licencia distintos dentro de un lote; las reglas de documento único y consolidación por decreto corresponden a Permisos y Calificaciones.

## Planilla y respaldo verificados

Planilla configurada: https://docs.google.com/spreadsheets/d/1cxHbCdQG0reIwyM-232LpE3R86m-rbc4kE8OGjEitdI/edit?ouid=107590953765531456795

Copia completa creada antes de reorganizar: https://docs.google.com/spreadsheets/d/1uECI5KwA9K_SBmLptC36bei4peRbG52UhKa1LnvWTyQ/edit?usp=drivesdk

Se añadió `EmisionesControl!A1:F19` en la planilla original con el diagnóstico por documento y estado `PREPARADO_V1`. No se sustituyó desde el conector la hoja activa mientras los usuarios pueden estar guardando; esa operación debe compartir el bloqueo de Apps Script.

## Activación y reorganización

El código local aún debe subirse con `clasp push` y publicarse actualizando el despliegue usado por los funcionarios. Al abrir el historial de guardados con la nueva versión:

- La reorganización se ejecuta una sola vez bajo el mismo `ScriptLock` usado para guardar.
- Lee el estado vivo de Emisiones en ese momento, incluyendo cambios posteriores al CSV adjunto.
- Crea una hoja `EmisionesAntesOpt_<id>` con una copia completa y confirma su escritura antes de sustituir datos activos.
- Separa los documentos mezclados y mantiene una fila principal por documento, prefiriendo más registros y, en empate, el guardado más reciente.
- Conserva cada contenido histórico distinto como un respaldo recuperable. Las copias idénticas permanecen en la copia íntegra, sin multiplicar la vista diaria.
- Sólo después de confirmar los respaldos escribe los principales y cambia el estado de control a `SIAPER_OPTIMIZADO_V1`. Una repetición no vuelve a archivar las mismas versiones.

La reorganización también puede ejecutarse desde el editor de Apps Script mediante `optimizarHistorialEmisiones`. No es necesario ejecutarla además del primer acceso al historial.

No borrar la copia completa, EmisionesRespaldo, EmisionesControl ni las columnas de continuación. No volver a una versión antigua que sólo lea la columna A.

## Validación

- Simulación con el CSV completo: 17 principales y 325 versiones, conservando los 342 contenidos distintos por documento; se comprobaron las matrices de datos completas, no sólo sus cantidades. 912: 106 registros; 913: 15.
- Pruebas de servidor: idempotencia, conflicto entre usuarios, cambio 912/913, mezcla de documentos, omisiones con menor o igual cantidad, reutilización del lote canónico y fallo de respaldo.
- Pruebas en navegador: confirmación, identidad de documento, bloqueo antes de escribir, historial inmediato aun con filtros anteriores, renumeración explícita conservando el original, exportación, borradores, teclado y móvil.
- Estos resultados no afirman que la versión publicada ya esté actualizada ni que el conector haya sustituido la hoja activa. El respaldo y la pestaña de control sí están creados en Drive.

## Menú al abrir la planilla

`Mantenimiento.js` agrega `onOpen`: menú **SIAPER · Mantenimiento**, con revisión y limpieza de copias idénticas. Limpiar compara todas las celdas de cada contenido, ignora únicamente el orden de las filas y conserva la copia más reciente. No elimina versiones por tener menos funcionarios ni por compartir número de decreto. Antes de retirar duplicados crea una copia íntegra `AntesLimpiar_<id>`. La lectura y eliminación se realizan bajo bloqueo; el diálogo de confirmación ocurre antes de tomarlo. También puede limpiar contenidos repetidos de EmisionesRespaldo sin borrar sus versiones distintas. Abrir la planilla sólo agrega el menú.

La exportación valida RUN y DV y fechas reales/rangos en los tres módulos, tanto antes de iniciar el flujo como sobre el snapshot confirmado. Permisos mantiene además los códigos, campos aplicables y rangos documentados. No se afirma aceptación por Contraloría sin su validación externa.

## Acceso permanente a versiones anteriores

La vista habitual del historial incorpora los respaldos de cada documento activo dentro de **Ver guardados anteriores**, con contador y recuperación como copia. El lote activo se mantiene en la tarjeta principal aunque un respaldo tenga una fecha posterior; nunca se confunde con la versión actual. **Solo respaldos y eliminados** permite además encontrar documentos sin lote activo. La optimización mueve las versiones a respaldos sin quitar este acceso. Si no hay versiones anteriores se indica expresamente.

## Retención elegida: 7 días

Actualización: la retirada se limita a respaldos con **menos de 50 registros**. Los de **50 o más** se conservan, incluso ante la limpieza de copias idénticas de respaldos; en la consolidación inicial se archivan esas copias en lugar de descartarlas. Esta regla prevalece sobre la política general descrita abajo. Un lote activo no se elimina por su cantidad.

El usuario eligió retirar respaldos redundantes de más de 7 días. La app revisa esa retención al consultar el historial, como máximo una vez cada 24 horas; no se crea un proceso externo ni se promete ejecución si nadie usa la app. También hay revisión y ejecución manual en el menú de mantenimiento.

Sólo se retira un respaldo si todas sus filas completas, con multiplicidad, están contenidas en otra versión del mismo módulo, servicio, tipo, número y fecha de documento. No basta con comparar cantidad o RUN. Se mantienen los respaldos recientes, con datos exclusivos, fecha ilegible o lotes mezclados. Siempre se conserva al menos un respaldo anterior por documento. Antes de retirar filas se confirma una copia íntegra `AntesLimpiar_<id>`; la retirada y la lectura usan el bloqueo del servidor. Los guardados activos nunca se eliminan por tener poca cantidad. En particular, 15 filas del 913 no son redundantes por existir 107 del 912.

## Tutorial interactivo

El botón flotante Tutorial inicia un paseo con pasos numerados, resaltado del elemento, explicación y navegación por secciones. Recorre todos los campos de Permisos, Licencias y Calificaciones, incluidos los condicionales, y explica validación, edición, guardado, exportación, historial, recuperación, retención y accesibilidad. Aclara que los dos botones verdes de nube son accesos al mismo guardado y diferencia el envío como copia.

La guía no pulsa controles ni consulta o escribe datos. Muestra temporalmente campos y paneles sin cambiar valores ni activar sus eventos; al terminar restaura módulo visual, paneles, foco y desplazamiento. Se puede cerrar con Escape y navegar con teclado. Se probaron cobertura de todos los campos, datos sin cambios, ausencia de llamadas al servidor y presentación móvil.
