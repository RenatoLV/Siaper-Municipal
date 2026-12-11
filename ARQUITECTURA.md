# Estructura del proyecto

SIAPER conserva Google Apps Script, HTML/CSS/JavaScript y Google Sheets. No incorpora frameworks ni servicios externos nuevos.

| Archivo | Responsabilidad |
|---|---|
| Config.js | Planilla y nombres de hojas. |
| WebApp.js | doGet e inclusión de parciales. |
| FuncionarioRepository.js | Búsqueda en DOTACION y BAJASHISTORICO; RUN validado antes de construir búsquedas. |
| EmisionesRepository.js | Versiones, lock, guardado idempotente, respaldo previo, historial y recuperación. |
| ReporteDecretos.js | Reporte de documentos y conteos reales al abrir Sheets, sin escrituras ni mantenimiento. |
| ClienteApiJS.html | Adaptador de google.script.run, errores, timeout de lecturas, caché de nómina de cinco minutos. |
| LogicaJS.html | Formularios, ModuleConfig, validación estructurada, modo de edición por módulo y CSV existente. |
| CargaJS.html | Borradores por sesión, snapshots de guardado, recuperación, historial y estados de nube. |
| Index.html | Vista, controles de historial, recuperación y accesibilidad. |

## Concurrencia

Cada guardado envía ID estable, versión esperada y un ID de solicitud. Bajo `LockService.getScriptLock()`, el servidor comprueba la versión actual y el módulo. Sólo actualiza si coinciden. Un reintento de la misma solicitud y datos confirma la operación sin repetirla. Un conflicto no sobreescribe: el usuario puede guardar su trabajo como copia o recuperar la versión actual. Se llama a `SpreadsheetApp.flush()` antes de liberar el lock.

La interfaz permite una sola escritura activa. Captura el módulo y una copia de los datos antes de llamar al servidor; cambiar de pestaña o seguir ingresando no cambia el destino de la respuesta. Una respuesta fallida de transporte conserva la solicitud para reintentar. Un aviso a los veinte segundos no supone que la escritura haya sido cancelada.

Las versiones protegen la aplicación desplegada, no modificaciones manuales de la hoja ni otros scripts que escriban sin este protocolo. Los tres funcionarios tienen acceso compartido al historial; no se implementan propietarios por lote ni un sistema de roles.

## Almacenamiento compatible

Se conservan las cinco primeras columnas de Emisiones:

`DATOS_JSON | FECHA | EMISION_ID | MODULO | CANTIDAD`

Para lotes grandes, DATOS_JSON contiene el primer fragmento y las columnas F en adelante continúan el JSON, con prefijo `SIAPER_CHUNK:`. Cada fragmento tiene hasta 40.000 caracteres, más el prefijo cuando corresponde. Todas las lecturas usan `leerJsonFila_`. Al guardar un lote más pequeño se vacían los fragmentos sobrantes. No leer A de forma aislada con integraciones antiguas.

Los metadatos `version`, `requestId` y `fecha` se guardan dentro del JSON; las columnas del CSV SIAPER no cambian. Un lote histórico sin versión comienza en 0. Los IDs ausentes, inválidos o repetidos se reparan al cargar el historial, con respaldo antes de cambiar un ID; se conserva cada fila y su JSON original. Los IDs de la columna C son autoritativos, incluso si un JSON antiguo contiene otro ID. No se fusionan lotes repetidos.

`EmisionesRespaldo` conserva la fila original antes de actualizar, eliminar o reparar un ID. Su JSON contiene `original` y `motivo`, también fragmentado cuando sea necesario. El panel Progreso → Ver respaldos permite recuperar una copia independiente; luego Guardar crea un lote nuevo. Si el respaldo falla, no se modifica el original. Los JSON ilegibles se conservan y se informa su cantidad en el historial. No hay purga automática de respaldos.

## Borradores

Cada carga de página crea una clave local propia. Guarda los tres lotes, sus versiones, solicitudes pendientes, todos los campos de formulario y el índice de edición por módulo. Hay recuperación de claves antiguas v1; sin una versión conocida, un borrador antiguo sólo se guarda como nuevo lote.

Antes de reemplazar trabajo o quitar un registro se conserva una copia local recuperable. Las otras pestañas no escriben sobre la misma clave. El usuario puede descartar cada borrador explícitamente. El estado de nube se calcula comparando los registros actuales con el snapshot confirmado, no por la sola existencia de un ID. Los campos del formulario aún no incorporados sólo se respaldan localmente.

LocalStorage depende del navegador y su perfil, no viaja a otros equipos y puede fallar por cuota o configuración. La interfaz avisa del fallo; al reemplazar datos exige poder conservar la copia. El guardado en nube sigue siendo explícito. Los respaldos en la misma planilla son recuperación operativa, no una copia externa ante borrado completo de la planilla.

## CSV

Excel y CSV se descargan directamente con el lote actual, sin depender del guardado en nube. Las incidencias de todos los registros se muestran juntas en un aviso después de iniciar la descarga; ninguna bloquea el archivo. Se conservan los códigos 5, 7 y 1, encabezados, orden de columnas, comas, escape de comillas y saltos CRLF. El CSV usa ANSI sin BOM ni línea `sep=,`. El guardado en nube se realiza por separado.

## Pruebas

- `node tests/persistencia.cjs`: simulación de Sheets/LockService, tres clientes, conflictos, reintentos, lotes grandes, reparación de IDs, eliminación recuperable y fallos de respaldo.
- `node tests/interfaz.cjs`: navegador Edge headless con puente simulado de Apps Script, los tres formularios, borradores, edición, doble clic, cambio de módulo, validación, CSV y respaldos. Requiere Playwright; puede indicarse la carpeta de dependencias con `SIAPER_NODE_MODULES`.

El runtime Node se usa sólo para pruebas locales. La aplicación sigue ejecutándose en Apps Script. Ver INSTALACION.md para publicar y probar en Google.

## Historial sin tope de guardados y presentación

Se eliminó `historialLimit` de Config.js. El backend devuelve todos los resúmenes disponibles. La interfaz limita únicamente los elementos renderizados en cada bloque a 24 y permite mostrar más hasta completar los resultados; búsqueda, filtro por módulo y orden operan sobre la colección completa en memoria. El índice original se conserva después de filtrar y ordenar para que Restaurar y Eliminar apunten al lote correcto.

La UI utiliza CSS adicional sin frameworks nuevos. La validación devuelve total de requisitos y completados y diferencia pendientes de errores revisados. Los paneles fuera de pantalla son `inert`, el historial tiene fondo modal, y el foco se mantiene dentro de los paneles abiertos. Se conservan los controles e IDs previos.

## Categoría de ingreso en SIAPER

El historial permite marcar manualmente cada documento como «Ya ingresado en SIAPER» (verde) o pendiente, buscar por esa categoría y filtrar ambos estados. La marca no envía datos a SIAPER. Es independiente de la selección para borrar y se aplica al documento completo, incluidas sus versiones anteriores y respaldos.

La hoja `EmisionesEstado` conserva `DOCUMENTO_CLAVE`, `YA_INGRESADO`, `ESTADO_FECHA` y `ESTADO_REVISION`. Se crea automáticamente al clasificar el primer documento. La clave distingue módulo, servicio, tipo, número y fecha; las licencias usan número y fecha de emisión. Los documentos sin categoría previa aparecen pendientes. Las escrituras usan el lock y una revisión para impedir que una sesión desactualizada sobrescriba otra. No modifica el JSON, la versión del guardado ni las columnas exportadas a Excel/CSV. Al guardar otra versión del mismo decreto se conserva la categoría. Un nuevo documento tiene su propia categoría.

Validación: `node tests/estado-ingreso.cjs` y `node tests/interfaz.cjs` (marcar/desmarcar, persistencia, colores, versiones y filtros).

## Aviso por calidad ADM de fondos

La búsqueda lee `DOTACION!D` (Calidad (Grupo)) y devuelve `calidad` y `esAdmFondos`. Reconoce ADMINISTRACION DE FONDOS y ADM DE FONDOS, ignorando tildes, mayúsculas, puntos y espacios repetidos. En BAJASHISTORICO la columna D sigue siendo Motivo; no se interpreta como calidad.

En Permisos, Licencias y Calificaciones se muestra «Funcionario calidad ADM de fondos» antes de completar el nombre. «Continuar ingreso» completa al funcionario; «Cancelar» o Escape vacían RUN, DV y nombre, actualizan el borrador local y devuelven el foco al RUN. Los campos comunes del documento y los registros ya incorporados se conservan. Cada consulta, incluida la respuesta en caché, exige confirmar nuevamente. Las respuestas y decisiones obsoletas no cambian otro RUT o módulo.

Validación: `node tests/adm-fondos.cjs` comprueba la lectura de calidad, prioridad de activos, cancelación, Escape, continuación, caché y otros grupos en los tres módulos con navegador real.
