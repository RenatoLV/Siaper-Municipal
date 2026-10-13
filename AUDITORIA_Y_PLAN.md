# Auditoría y plan SIAPER — 8 de octubre de 2026

## Evidencia y prioridades

Se revisaron todos los archivos fuente de la aplicación y la estructura del Excel adjunto, sin modificarlo. El Excel contiene 79 emisiones de permisos (28 columnas por registro), 13 repeticiones de ID, 2.465 filas de dotación y 2.188 bajas. El mayor JSON tiene 73.083 caracteres. No se adjuntó el PDF de capturas de interfaces mencionado en el texto: los PDF del proyecto son instructivos; la revisión de interfaz parte del HTML.

| Prioridad / problema actual | Riesgo | Cambio propuesto e impacto | Código |
|---|---|---|---|
| 1. LockService serializa pero no verifica la versión leída | Dos funcionarios sobrescriben el mismo lote | Comparar versión dentro del lock; rechazar conflictos conservando el trabajo local | EmisionesRepository.js / guardarEmision; CargaJS.html |
| 2. IDs repetidos en datos existentes | Restauración o eliminación de otra fila | Respaldo antes de asignar nuevos IDs a repeticiones; no fusionar ni borrar filas | completarMetadatosHistoricos_ |
| 3. Actualización y borrado irreversibles | No hay recuperación de versiones | Hoja EmisionesRespaldo; recuperar copias como lotes nuevos | EmisionesRepository.js / respaldarFila_ |
| 4. JSON completo en una celda | Fallo al guardar lotes grandes | Fragmentos de 40.000 caracteres, A y F en adelante; conservar A:E y reconstruir al leer | leerJsonFila_ / escribirFila_ |
| 5. Exportación y guardado duplican lógica; callbacks usan currentTab mutable | Doble guardado y asociación de ID al módulo equivocado | Una operación de guardado, captura del módulo y snapshot; exportar después de confirmación | CargaJS.html / guardarProgresoEnNube; LogicaJS.html |
| 6. Autoguardado sólo conserva registros y usa una clave compartida | Se pierde formulario, otra pestaña reemplaza borrador | Borrador por sesión, formulario e índice; recuperación explícita y copia antes de reemplazar | CargaJS.html |
| 7. Tener ID equivale visualmente a estar sincronizado | Usuario cierra con cambios pendientes | Comparar contenido con último snapshot confirmado, informar fallos locales y nube | actualizarEstadoLoteUI |
| 8. Historial limitado a 50 y búsqueda sólo del primer documento | Lotes antiguos y documentos secundarios invisibles | Todos los resúmenes, búsqueda local y vista de respaldos | obtenerHistorialEmisiones / renderizarHistorial |
| 9. Borrar una fila previa no ajusta editIndex; cambio de pestaña resetea otro formulario | Se edita una persona diferente | Preservar índice por módulo y validar límites | LogicaJS.html / removeRow / cargarParaEdicion |
| 10. Validación monolítica y campos sin asociación a errores | Fechas/números erróneos y duplicados accidentales | Configuración de requisitos, mensajes con foco, advertencia de duplicados | LogicaJS.html / validarActual |

## Etapas

1. Protección de datos: concurrencia, respaldos, IDs, tamaños, guardado único. Verificar con escenarios de tres clientes, actualización obsoleta, respuesta perdida, eliminación y fallos de escritura.
2. Centralización acotada: estado de persistencia por módulo, borradores y adaptador API. Mantener appData y nombres públicos para evitar una reescritura.
3. Ingreso e historial: recuperación, estados honestos, índice de edición, validación y duplicados. Conservar carga rápida y accesibilidad.
4. Optimización posterior: paginación del historial si el volumen lo exige, separación completa de reglas SIAPER/exportador, validación oficial exhaustiva contra instructivos. No introducir reglas oficiales nuevas en esta entrega.

## Otras observaciones

- El manifiesto declara ejecución como propietario y acceso ANYONE. La edición compartida se protege contra conflictos, pero un ID no constituye autorización. Revisar quién puede acceder al despliegue en Google; no cambiar permisos sin conocer las cuentas municipales.
- RUT y nombres se sincronizan actualmente entre formularios; las consultas pueden sobrescribir un campo mientras se edita. Se debe aislar cada formulario e invalidar respuestas antiguas.
- El CSV actual incluye BOM, línea `sep=,`, dos encabezados, comas y CRLF. Preservar exactamente este comportamiento; conservarlo no certifica aceptación por Contraloría.
- La exportación descargaba aunque fallara la copia en nube. Debe informar el resultado real y permitir reintento sin duplicar.
- No se publican cambios en Google por editar estos archivos locales. Se requiere desplegar la versión y hacer una prueba de aceptación con tres sesiones.

## Referencias técnicas

- https://developers.google.com/apps-script/reference/lock/lock — exclusión mutua y flush antes de liberar el lock.
- https://developers.google.com/apps-script/guides/html/communication — llamadas asíncronas y orden de respuesta.

## Entrega implementada y validada

Se aplicaron los diez cambios prioritarios de la tabla, con centralización acotada. Se mantienen nombres de archivos, funciones públicas, IDs existentes y stack. La validación de servidor rechaza estructuras inválidas, RUN/DV incorrectos, campos básicos faltantes, fechas imposibles o invertidas, días de licencia inconsistentes y puntajes fuera de rango, sin corregir silenciosamente los registros.

Verificación realizada:

- Nueve escenarios de servidor con Sheets/LockService simulados: tres clientes, conflicto, reintento, lotes grandes, IDs repetidos, recuperación, fallo de respaldo, historial completo y payloads inválidos.
- Navegador Edge: carga de los tres módulos, RUT formateado, conservación de campos comunes, guardado durante cambio de módulo, doble clic, edición después de borrar, recuperación de formulario y de índice tras recarga, dos pestañas con borradores independientes, foco de validación y respaldos.
- Comparación del código de encabezados y formateo CSV contra `4f397fa`, y descarga real con BOM. Revisión visual del formulario e historial.
- Sintaxis de los scripts y revisión de diferencias sin errores de espacios.

La separación completa del exportador y las reglas oficiales queda para una etapa posterior; no se cambiaron las reglas de transformación de las filas ni las cabeceras. La sugerencia de días hábiles existente sólo considera sábados y domingos y limita su código: requiere revisión específica antes de tratarla como cálculo de feriados legales. La validación oficial exhaustiva, autorización por cuentas y pruebas sobre un despliegue real no se dan por realizadas. La guía INSTALACION.md detalla la activación y las comprobaciones pendientes en Google.

## Segunda entrega: historial y UI/UX

Se elimina la configuración residual de 50 lotes; no hay límite de cantidad de guardados establecido por la aplicación. La interfaz presenta bloques de 24 ampliables y busca en todos los resúmenes. Prueba del servidor con 131 lotes y prueba de interfaz con más de 120, mostrando todos y encontrando un documento posterior al lote 50.

Se aplican las prioridades R a V del texto adjunto: apariencia institucional, formulario por secciones, navegación clara, validación con contador y barra de progreso, avisos contextuales al revisar, edición distinguible, estados de guardado, historial más ancho con fecha/hora/documento/cantidad, filtros locales, foco de teclado, cierre con Escape, accesibilidad y diseño móvil. Se excluyen borradores completamente vacíos de la recuperación para facilitar la selección. El CSV y las protecciones de concurrencia anteriores se conservan.
