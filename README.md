# SIAPER Municipal — Plataforma de Cargas Masivas

Aplicación web desarrollada en **Google Apps Script** (con **Google Sheets** como almacenamiento) para confeccionar, validar, respaldar y exportar planillas de carga masiva compatibles con el sistema **SIAPER** de la Contraloría General de la República (CGR).

---

## Base normativa e instructivos

Las validaciones, estructura de columnas, tipos de datos y reglas de exportación CSV están implementadas en base a los instructivos oficiales de carga masiva de la CGR incluidos en este repositorio:

| Módulo | Manual de referencia |
|---|---|
| **Permisos y Feriados** | `INSTRUCTIVO-carga-masiva-Permisos-y-feriados (2).pdf` |
| **Licencias Médicas** | `INSTRUCTIVO-carga-masiva-licencias-medicas (1).pdf` |
| **Calificaciones** | `INSTRUCTIVO-carga-masiva-calificaciones-20160930 (1).pdf` |

Para el detalle de reglas aplicadas en Permisos y Feriados puede consultarse [REVISION_EXPORTACION_PERMISOS.md](REVISION_EXPORTACION_PERMISOS.md).

---

## Funcionalidades principales

- **Tres módulos de carga masiva:** Permisos y Feriados, Licencias Médicas y Calificaciones, con formularios específicos, edición por fila y validación estructurada antes de exportar.
- **Exportación compatible con SIAPER:** Descarga directa en formato **CSV** (codificación Windows-1252 sin BOM ni línea `sep=,`, encabezados oficiales CGR en mayúsculas sin tildes, separador coma y saltos CRLF) y **Excel**.
- **Consulta de nómina municipal:** Búsqueda de funcionarios por RUN en las hojas `DOTACION` y `BAJASHISTORICO`, con caché en cliente y alerta preventiva cuando el funcionario pertenece a calidad **ADM de fondos**.
- **Guardado concurrente en la nube:** Control de versiones por lote y bloqueo en servidor (`LockService`), guardados idempotentes, soporte para lotes grandes mediante fragmentación (`SIAPER_CHUNK:`) y respaldos automáticos en `EmisionesRespaldo`.
- **Historial y seguimiento de ingreso:** Búsqueda, filtros por módulo, ordenamiento, eliminación recuperable o definitiva por documento (con verificación SHA-256) y clasificación manual de documentos como **Ya ingresado en SIAPER** o pendiente en `EmisionesEstado`.
- **Borradores locales y recuperación:** Autoguardado por sesión en `localStorage` con gestión de cuota, recuperación de borradores anteriores y tutorial guiado integrado.
- **Reporte y mantenimiento en Google Sheets:** Menú **SIAPER · Mantenimiento** al abrir la planilla para revisar/limpiar copias idénticas y generar un reporte de decretos y registros con exportación a PDF en A4 horizontal.

---

## Estructura del proyecto

### Servidor (Google Apps Script)
| Archivo | Responsabilidad |
|---|---|
| `Config.js` | Identificador de la planilla y nombres de hojas (`DOTACION`, `BAJASHISTORICO`, `Emisiones`). |
| `WebApp.js` / `Código.js` | Punto de entrada web (`doGet`) e inclusión de parciales HTML. |
| `FuncionarioRepository.js` | Consulta y validación de RUN en `DOTACION` y `BAJASHISTORICO`. |
| `EmisionesRepository.js` | Lectura/escritura de lotes, control de versiones, respaldos, fragmentación y estados. |
| `EliminacionRepository.js` | Vista previa y borrado definitivo por documento con verificación SHA-256. |
| `Mantenimiento.js` | Menú en Google Sheets para mantenimiento y limpieza segura con respaldo. |
| `ReporteDecretos.js` | Reporte de decretos, registros, RUT distintos y avance de ingreso en SIAPER. |
| `appsscript.json` | Configuración de runtime V8, zona horaria (`America/Santiago`), servicio Sheets v4 y despliegue web. |

### Interfaz Web (HTML / JS / Tailwind CSS)
| Archivo | Responsabilidad |
|---|---|
| `Index.html` | Estructura principal, formularios, paneles modales de historial/respaldos y accesibilidad. |
| `LogicaJS.html` | Lógica de formularios, validaciones según manual CGR, modo edición y exportación CSV/Excel. |
| `CargaJS.html` | Gestión de sesiones, borradores, sincronización con la nube e historial. |
| `LocalStorageJS.html` | Política de almacenamiento local, protección de sesiones activas y limpieza de cuota. |
| `ClienteApiJS.html` | Adaptador hacia `google.script.run`, manejo de errores, timeouts y caché de nómina. |
| `TutorialJS.html` | Recorrido interactivo guiado dentro de la aplicación. |

### Documentación y pruebas locales
- [ARQUITECTURA.md](ARQUITECTURA.md): Detalle técnico de concurrencia, almacenamiento, borradores y pruebas.
- [INSTALACION.md](INSTALACION.md): Guía de actualización, publicación en Google Apps Script y pruebas de aceptación.
- [AUDITORIA_GUARDADOS.md](AUDITORIA_GUARDADOS.md) / [AUDITORIA_Y_PLAN.md](AUDITORIA_Y_PLAN.md): Análisis previos y mejoras de persistencia.
- `tests/`: Suite de pruebas locales en Node.js (`.cjs`) con simulación de Google Sheets/LockService y pruebas de interfaz en navegador real (Edge + Playwright).

---

## Pruebas locales

Las pruebas se ejecutan con **Node.js** de forma local (el archivo `.claspignore` excluye `tests/**`, `*.md` y `*.pdf` al desplegar en Apps Script):

```bash
# Pruebas de persistencia, concurrencia, respaldos y eliminación
node tests/persistencia.cjs
node tests/eliminacion.cjs
node tests/estado-ingreso.cjs
node tests/mantenimiento.cjs

# Pruebas de exportación y validaciones
node tests/exportacion-permisos.cjs
node tests/exportacion-validaciones.cjs

# Pruebas de interfaz en navegador (requiere Playwright / Edge)
node tests/interfaz.cjs
node tests/adm-fondos.cjs
```

---

## Despliegue en Google Apps Script

1. Configurar el `spreadsheetId` correspondiente en `Config.js` y el `scriptId` en `.clasp.json`.
2. Subir los archivos mediante `clasp push` o copiando los archivos `.js` (como `.gs`) y `.html` en el editor de Google Apps Script.
3. Publicar desde **Implementar → Administrar implementaciones → Nueva versión**.
4. Revisar los detalles completos de migración y verificación en [INSTALACION.md](INSTALACION.md).
