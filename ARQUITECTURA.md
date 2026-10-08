# Estructura del proyecto

La aplicación es una web app de Google Apps Script que genera cargas CSV para
SIAPER. Apps Script carga todos los archivos `.js` en el mismo proyecto, por
lo que los métodos llamados desde el navegador deben mantenerse como funciones
globales.

## Backend

| Archivo | Responsabilidad |
| --- | --- |
| `Config.js` | Identificador de planilla, nombres de hojas, límite de historial y acceso común a Spreadsheet. |
| `WebApp.js` | Punto de entrada `doGet` e inclusión de parciales HTML. |
| `FuncionarioRepository.js` | Consulta de DOTACION y BAJASHISTORICO. |
| `EmisionesRepository.js` | Guardado único in-place, lectura resumida, recuperación y eliminación protegida de emisiones. |
| `Código.js` | Archivo de compatibilidad; ya no contiene lógica. |

Las funciones públicas conservan sus nombres para que el frontend siga
llamándolas mediante `google.script.run`:

- `buscarFuncionarioPorRUT`
- `guardarEmision`
- `obtenerHistorialEmisiones`
- `obtenerEmisionPorId`
- `eliminarEmisionBd`

## Frontend

| Archivo | Responsabilidad |
| --- | --- |
| `Index.html` | Vista, estilos Tailwind, barra de acciones con guardado directo y formularios de los tres módulos SIAPER. |
| `ClienteApiJS.html` | Único adaptador para llamadas `google.script.run`. |
| `LogicaJS.html` | Estado del formulario, validación, edición de registros, rastreo de lote activo (`currentEmisionId`) y exportación CSV. |
| `CargaJS.html` | Autoguardado local, sincronización in-place en la nube, control de concurrencia e historial. |

`Index.html` debe incluir primero `ClienteApiJS`, después `LogicaJS` y al final
`CargaJS`: la lógica de formulario y el historial comparten el estado de la
aplicación y el cliente API.

## Historial de emisiones y Guardado Único Concurrente

La hoja `Emisiones` utiliza las columnas:
`['DATOS_JSON', 'FECHA', 'EMISION_ID', 'MODULO', 'CANTIDAD']`.

### Lógica de Guardado Único (Prevención de Duplicados)
1. **Identificador Estable (`EMISION_ID`)**:
   - Cada lote de trabajo activo en el navegador mantiene un identificador único (`window.currentEmisionId`).
   - Al guardar por primera vez (o al exportar CSV), si no hay ID, el servidor genera un nuevo UUID y agrega la fila.
   - En guardados posteriores o exportaciones sucesivas del mismo lote, el cliente envía el `EMISION_ID` y el servidor **actualiza esa fila en su lugar** (`isUpdate: true`). No se generan filas duplicadas ni copias innecesarias.
2. **Protección Concurrente para Múltiples Usuarios**:
   - El backend utiliza `LockService.getScriptLock().waitLock(30000)` en todas las operaciones de escritura y sincronización.
   - Cada usuario o estación de trabajo trabaja con su propio `EMISION_ID`.
   - El guardado de un usuario **NUNCA modifica, sobreescribe ni elimina** los datos de otro usuario ni emisiones anteriores.
3. **Protección Contra Pérdida de Datos**:
   - Si no se encuentra un ID en la hoja o el ID es nulo/inválido, el backend **siempre agrega una nueva fila**, asegurando que jamás se sobreescriba un registro previo por error.
   - La eliminación (`eliminarEmisionBd`) valida estrictamente que el ID solicitado coincida exactamente con la celda antes de borrar.
   - El historial recorre todos los registros válidos (incluyendo el primer registro de la hoja) y el límite se configuró en 50 para evitar que lotes anteriores desaparezcan de la vista.
