# Instalación y comprobación en Google Apps Script

## Reporte al abrir la planilla — 12/11/2026

El formato de impresión usa A4 horizontal con cabecera azul SIAPER y fecha de emisión, resumen general en la primera página, detalle en páginas siguientes, encabezados de tabla repetidos, filas alternadas y numeración de páginas. Conserva los filtros elegidos y los indica en el PDF; los resúmenes generales siguen incluyendo todos los documentos. Los colores se solicitan también al imprimir sin fondos habilitados.

El reporte incorpora el estado de `EmisionesEstado`: documentos ingresados y pendientes con sus registros asociados, porcentaje de avance, resumen por módulo y filtros por estado, módulo y texto. El detalle muestra RUT distintos por documento, último guardado, último cambio de estado y filas de origen. «Imprimir / Guardar PDF» imprime el detalle filtrado. Las marcas siguen modificándose en el historial de la aplicación: el reporte sólo las consulta y no verifica directamente la plataforma SIAPER. Un documento sin marca se considera pendiente. Actualizar también `EmisionesRepository.js`, cuya lectura de estados admite ahora la planilla abierta para mantener el funcionamiento del onOpen sin openById.

Agregar `ReporteDecretos.js` como archivo de servidor (`ReporteDecretos.gs` en el editor) y actualizar `Mantenimiento.js`. Mantener `Config.js` y `EmisionesRepository.js`, cuyas funciones de lectura utiliza el reporte. En el proyecto vinculado a la planilla, guardar los archivos y volver a abrir Google Sheets: el `onOpen` existente mantiene el menú de mantenimiento y abre una ventana no bloqueante con el reporte. No crear otro `onOpen` ni un activador adicional. Esta función de la planilla no requiere publicar otra versión de la aplicación web.

El menú **SIAPER · Mantenimiento → Ver reporte de decretos y registros** permite volver a consultar los datos actuales. Lee sólo Emisiones, reconstruye los JSON fragmentados y muestra documentos separados por módulo, servicio, tipo, número y fecha. Incluye registros por documento, filas de origen y totales de lotes, documentos, registros y RUT distintos; no suma respaldos ni copias AntesLimpiar. Si encuentra una fila ilegible avisa que el total es parcial. No modifica las hojas ni ejecuta mantenimiento. Puede probarse manualmente ejecutando `mostrarReporteDecretos` desde el editor vinculado.

## Actualización de limpieza y borrado — 19/10/2026

La presentación del historial también se reorganizó: encabezado y selección fijos, desplazamiento interno, tarjetas con número de acto destacado, selección resaltada, ayuda desplegable y menú de tres puntos para las acciones de eliminación. Publicar **Index.html**, **CargaJS.html** y **TutorialJS.html** juntos para esta mejora visual. Se conserva el ancho de 460 px en escritorio y la adaptación al ancho móvil; no se agregan dependencias.

Agregar **LocalStorageJS.html** (parcial del navegador) y **EliminacionRepository.js** (archivo de servidor, `.gs` en el editor). Actualizar juntos **Index.html**, **CargaJS.html**, **ClienteApiJS.html**, **EmisionesRepository.js** y **TutorialJS.html**. Crear una nueva versión de la implementación y recargar las sesiones. No basta con copiar únicamente CargaJS: necesita el parcial nuevo, incluido antes de CargaJS en Index. Los cambios se han probado localmente; este documento no acredita publicación en Google.

- Los borradores de SIAPER se limpian al abrir, al escribir y cada cinco minutos. Se retiran los inactivos de más de siete días, se conservan hasta diez copias inactivas y se aplica un presupuesto de 1.800.000 caracteres. Si el navegador aún rechaza una escritura por cuota compartida, se retiran copias inactivas desde la más antigua y se reintenta. Esto puede retirar borradores que no se guardaron en la nube: guardar en nube sigue siendo necesario.
- El borrador actual y las otras sesiones con señal de actividad vigente se protegen. Cada sesión renueva su señal cada minuto; expira a los diez minutos si deja de responder (por cierre, suspensión o congelación del navegador). Nunca se llama a `localStorage.clear()` ni se eliminan claves de otras aplicaciones. Si todo el espacio pertenece a sesiones protegidas o a otras aplicaciones, se mantiene el aviso de error sin reemplazar el trabajo en pantalla.
- Las copias previas a recuperar un lote se reutilizan cuando su contenido es idéntico. **Limpiar borradores anteriores** elimina únicamente copias locales inactivas, previa confirmación.
- Cada tarjeta del historial permite seleccionar un guardado. **Seleccionar visibles** sólo selecciona tarjetas desplegadas; **Borrar seleccionados** admite actuales y anteriores. Cambiar filtros o actualizar vacía la selección.
- **Borrar todo el documento** elimina el actual y todos los respaldos identificables del documento exacto en `Emisiones` y `EmisionesRespaldo`, aunque no estén visibles. Se distingue módulo, código de servicio, tipo, número y fecha. Para licencias se utiliza la selección de lotes. Los lotes históricos mezclados conservan las filas de otros documentos.
- El servidor prepara una vista previa con cantidades y documentos y calcula SHA-256 del contenido afectado. Al confirmar vuelve a verificar bajo el mismo bloqueo de los guardados; cualquier cambio invalida la operación. El borrado definitivo no crea otro respaldo ni aplica el umbral de protección automática de 50 registros. El botón **Eliminar** existente conserva su comportamiento recuperable.
- Esta eliminación corresponde al historial operativo. No borra borradores locales, copias externas ni hojas de archivo creadas antes por mantenimiento/migraciones. Las filas ilegibles no se pueden atribuir a un documento y se conservan, indicándolo en la confirmación. El trabajo abierto permanece en pantalla y, si su lote fue afectado, queda desvinculado del guardado eliminado.
- Google Sheets no proporciona una transacción para esta secuencia de operaciones. Si una escritura o eliminación falla a mitad del proceso, se informa cuántos guardados se completaron y se pide actualizar antes de reintentar. Si se pierde la conexión, se debe comprobar el historial; la aplicación no reintenta el borrado automáticamente.

Pruebas específicas: `node tests/limpieza-local.cjs`, `node tests/eliminacion.cjs` y `node tests/limpieza-interfaz.cjs`. La prueba de interfaz usa Edge y Playwright y llena realmente la cuota de localStorage de un contexto aislado. También se ejecutaron las pruebas existentes de persistencia, documentos, retención, mantenimiento, exportación e interfaz.

Los apartados siguientes describen la instalación anterior; la política local y el borrado definitivo de esta sección prevalecen donde corresponda.

Los cambios de código están aplicados localmente y pendientes de subir/publicar. En Google Drive se creó una copia completa de respaldo y se agregó EmisionesControl a la planilla original; la hoja activa se reorganizará al abrir el historial con el nuevo backend.

## Antes de actualizar

1. Los tres funcionarios deben guardar sus lotes y terminar las operaciones en curso. Los formularios aún no agregados de la versión antigua no se respaldan automáticamente: incorpórenlos al lote o conserven esos datos antes de recargar.
2. Crear una copia de la planilla en Google Drive y conservar la versión anterior del proyecto Apps Script. La actualización agregará `EmisionesRespaldo` y podrá usar F en adelante de `Emisiones` para lotes grandes; esas columnas deben estar disponibles.
3. Usar primero una copia de prueba de la planilla, cambiando sólo `APP_CONFIG.spreadsheetId` en un proyecto de prueba. No ejecutar las pruebas sobre los datos operativos.

## Archivos que se reemplazan

- `Config.js`: reemplazar completo. Se elimina la configuración antigua de 50 lotes.
- `EmisionesRepository.js`: reemplazar completo. Controla versiones, ID de solicitud, respaldos, recuperación y fragmentación de lotes grandes.
- `FuncionarioRepository.js`: reemplazar completo. Agrega validación de RUN y errores de consulta seguros.
- `ClienteApiJS.html`: reemplazar completo. Adapta las respuestas del servidor, cachea consultas y aplica timeout sólo a lecturas.
- `LogicaJS.html`: reemplazar completo. Conserva los formularios y el exportador; mejora validación, edición por módulo y descarga directa de Excel y CSV con aviso de todas las incidencias.
- `CargaJS.html`: reemplazar completo. Gestiona borradores, historial, respaldos y el guardado de los botones de nube, independiente de las descargas.
- `Index.html`: reemplazar completo. Agrega selector de borradores, vista de respaldos, actualización de historial y mensajes de estado.
- `Mantenimiento.js`: agregar como archivo de servidor. Su `onOpen` agrega el menú SIAPER · Mantenimiento con revisión y limpieza de copias idénticas con respaldo.
- `TutorialJS.html`: agregar como parcial HTML. Index lo incluye para el recorrido guiado de todos los módulos, campos, guardados, historial y accesibilidad.

Conservar `WebApp.js`, `Código.js` y `appsscript.json`. Los nombres de archivos e IDs existentes se mantienen. Los documentos y la carpeta `tests` son material local: no deben copiarse al editor de Apps Script.

En Apps Script los archivos de servidor pueden verse como `.gs`; copiar el contenido en los archivos existentes con el mismo nombre base y agregar Mantenimiento. Publicar los cambios juntos desde **Implementar → Administrar implementaciones → Editar → Nueva versión → Implementar**. Los tres funcionarios deben recargar la aplicación al terminar. Volver a abrir la planilla para ver el menú de mantenimiento. No combinar el frontend anterior con este backend.

## Primera apertura

Abrir Progreso y pulsar Actualizar. La aplicación conserva todos los lotes, respalda las filas con IDs repetidos y asigna nuevos IDs a las repeticiones. No borra ni fusiona esos registros. El Excel adjunto contiene 79 lotes; ese número sólo será la referencia de comparación si la planilla de prueba contiene exactamente los mismos datos.

Las cinco primeras columnas se mantienen. Para un JSON grande, A contiene el inicio y F en adelante la continuación. La aplicación recompone el contenido; no editar, ordenar o borrar fragmentos individualmente. Las integraciones que lean solamente A necesitan usar el mismo mecanismo de reconstrucción.

## Prueba de aceptación con tres sesiones

1. Cada funcionario crea y guarda un lote diferente. Verificar que los tres aparecen y que ninguno reemplaza al otro.
2. Dos funcionarios restauran el mismo lote. El primero modifica y guarda. El segundo modifica e intenta guardar: debe aparecer conflicto y conservarse su trabajo local. **Guardar como nuevo lote** debe crear una copia.
3. Iniciar un guardado y cambiar de módulo. El ID debe quedar asociado al módulo guardado; la pestaña nueva no debe adquirir ese ID.
4. Agregar registros y escribir parte del siguiente formulario. Recargar, abrir Progreso y recuperar el borrador más reciente: deben aparecer los registros y el formulario pendiente. Hacer lo mismo durante la edición de una fila.
5. Actualizar y eliminar un lote de prueba. Activar **Ver respaldos**, recuperar la copia y guardarla como lote nuevo.
6. Probar un lote grande y comprobar que el número de registros restaurados coincide. Descargar un CSV de cada módulo y verificarlo en el entorno habitual de SIAPER antes del uso general.

## Operación diaria y límites

- Guardar en nube es explícito. El autoguardado local incluye datos aún no agregados al lote; el guardado en nube incluye sólo los registros agregados.
- Si la conexión falla después de enviar un guardado, **volver a guardar** confirma la misma solicitud. Si se ingresaron registros nuevos durante el envío pendiente, el primer reintento confirma ese envío y el siguiente guarda los cambios adicionales.
- Un borrador antiguo sin versión se guarda como copia para evitar sobrescribir trabajo reciente.
- Los respaldos se conservan sin eliminación automática. Descartar borradores locales antiguos desde su selector cuando ya estén guardados en nube y no sean necesarios.
- Los respaldos están en la misma planilla. Mantener una copia externa periódica de la planilla según el procedimiento municipal.
- La configuración actual declara ejecución como propietario y acceso `ANYONE`. Revisar en el despliegue quién puede entrar: esta entrega conserva el acceso existente y el historial compartido; el control de versiones no es un sistema de permisos.
- Las pruebas locales usan una simulación de Google Sheets y un navegador real. No sustituyen la comprobación del despliegue, de los permisos reales ni de la aceptación del archivo por SIAPER.

## Reversión

No volver a ejecutar la versión antigua sobre una hoja que ya contiene lotes fragmentados: leería sólo parte del JSON. Si es necesario revertir, detener el ingreso y conservar una copia completa del estado actual antes de volver al proyecto y planilla respaldados. Los cambios hechos después de la actualización deben conciliarse antes de sustituir datos.

## Historial y UI/UX actualizados

No existe un tope de 50 guardados en la configuración ni en la lectura del historial. Se consultan todos los lotes válidos y la interfaz presenta bloques de 24 mediante **Mostrar más lotes**; se puede avanzar hasta el último. La búsqueda y el filtro por módulo examinan todos los lotes cargados, no sólo los que se ven. El orden puede cambiarse a **Más antiguos**. Los límites de almacenamiento y ejecución propios de Google siguen aplicando; no se establece una retención automática de lotes.

El encabezado reúne Progreso e historial y Accesibilidad. Los formularios conservan campos e IDs y usan una jerarquía de secciones más clara. La validación muestra requisitos completados, tres avisos iniciales y acceso a todos los pendientes; los errores se resaltan al revisar el campo o intentar agregar. La edición se identifica y se conserva al cambiar de módulo. El historial tiene controles de búsqueda, módulo, orden, respaldos y actualización. Los paneles contienen el foco de teclado y se cierran con Escape; las pestañas permiten flechas, Inicio y Fin. El diseño se comprobó en escritorio y en un ancho móvil de 390 px.

### Aviso de ADM de fondos

Actualizar juntos `FuncionarioRepository.js` y `LogicaJS.html` y publicar una nueva versión de la aplicación. Se usa la calidad existente en la columna D de DOTACION; no requiere cambiar hojas ni migrar los guardados. Recargar la aplicación después de publicar. En los tres módulos, comprobar que «Continuar ingreso» completa el nombre y que «Cancelar» o Escape limpian RUN, DV y nombre, conservando el documento y los registros ya agregados.

### Clasificación de decretos ingresados

Actualizar `EmisionesRepository.js`, `ClienteApiJS.html`, `CargaJS.html`, `Index.html` y `TutorialJS.html`. No requiere migrar los guardados: todos comienzan pendientes. El primer check crea la hoja `EmisionesEstado`; conservarla junto con los respaldos de la planilla para mantener la categorización. El check «Ya ingresado en SIAPER» colorea el decreto verde y se comparte entre sus versiones. El filtro «Ingreso en SIAPER» permite ver todos, ya ingresados o pendientes. Desmarcar vuelve a pendiente. Es una clasificación manual y no carga el documento en SIAPER.
