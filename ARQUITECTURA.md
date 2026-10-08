# Estructura del proyecto

La aplicación es una web app de Google Apps Script que genera cargas CSV para
SIAPER. Apps Script carga todos los archivos `.js` en el mismo proyecto, por
lo que los métodos llamados desde el navegador deben mantenerse como funciones
globales.

## Backend

| Archivo | Responsabilidad |
| --- | --- |
| `Config.js` | Identificador de planilla, nombres de hojas y acceso común a Spreadsheet. |
| `WebApp.js` | Punto de entrada `doGet` e inclusión de parciales HTML. |
| `FuncionarioRepository.js` | Consulta de DOTACION y BAJASHISTORICO. |
| `EmisionesRepository.js` | Guardado, lectura resumida, recuperación y eliminación del historial de emisiones. |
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
| `Index.html` | Vista, estilos Tailwind y formularios de los tres módulos SIAPER. |
| `ClienteApiJS.html` | Único adaptador para llamadas `google.script.run`. |
| `LogicaJS.html` | Estado del formulario, validación, edición de registros y exportación CSV. |
| `CargaJS.html` | Autoguardado local e historial guardado en la nube. |

`Index.html` debe incluir primero `ClienteApiJS`, después `LogicaJS` y al final
`CargaJS`: la lógica de formulario y el historial comparten el estado de la
aplicación y el cliente API.

## Historial de emisiones

La hoja `Emisiones` conserva `DATOS_JSON` y `FECHA` por compatibilidad. Para
las emisiones nuevas agrega `EMISION_ID`, `MODULO` y `CANTIDAD`. Al abrir el
historial se completan esos metadatos en las filas antiguas sin alterar su JSON.
La lista descarga sólo los metadatos; el lote se descarga únicamente cuando el
usuario el restaura.
