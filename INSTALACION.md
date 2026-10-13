# Instalación y comprobación en Google Apps Script

Los cambios están aplicados al código local. No se ha enviado código ni modificado la planilla de Google. El Excel adjunto se usó sólo como referencia.

## Antes de actualizar

1. Los tres funcionarios deben guardar sus lotes y terminar las operaciones en curso. Los formularios aún no agregados de la versión antigua no se respaldan automáticamente: incorpórenlos al lote o conserven esos datos antes de recargar.
2. Crear una copia de la planilla en Google Drive y conservar la versión anterior del proyecto Apps Script. La actualización agregará `EmisionesRespaldo` y podrá usar F en adelante de `Emisiones` para lotes grandes; esas columnas deben estar disponibles.
3. Usar primero una copia de prueba de la planilla, cambiando sólo `APP_CONFIG.spreadsheetId` en un proyecto de prueba. No ejecutar las pruebas sobre los datos operativos.

## Archivos que se reemplazan

- `Config.js`: reemplazar completo. Se elimina la configuración antigua de 50 lotes.
- `EmisionesRepository.js`: reemplazar completo. Controla versiones, ID de solicitud, respaldos, recuperación y fragmentación de lotes grandes.
- `FuncionarioRepository.js`: reemplazar completo. Agrega validación de RUN y errores de consulta seguros.
- `ClienteApiJS.html`: reemplazar completo. Adapta las respuestas del servidor, cachea consultas y aplica timeout sólo a lecturas.
- `LogicaJS.html`: reemplazar completo. Conserva los formularios y el exportador; mejora validación, edición por módulo y guardado previo a descarga.
- `CargaJS.html`: reemplazar completo. Gestiona borradores, historial, respaldos y el guardado compartido por los botones de nube y CSV.
- `Index.html`: reemplazar completo. Agrega selector de borradores, vista de respaldos, actualización de historial y mensajes de estado.

Conservar `WebApp.js`, `Código.js` y `appsscript.json`. Los nombres de archivos e IDs existentes se mantienen. Los documentos y la carpeta `tests` son material local: no deben copiarse al editor de Apps Script.

En Apps Script los archivos de servidor pueden verse como `.gs`; copiar el contenido en los archivos existentes con el mismo nombre base. Publicar los siete archivos cambiados como una misma versión desde **Implementar → Administrar implementaciones → Editar → Nueva versión → Implementar**. Los tres funcionarios deben recargar la aplicación al terminar. No combinar el frontend anterior con este backend.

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
