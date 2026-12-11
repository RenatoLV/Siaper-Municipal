# Revisión del instructivo de Permisos y Feriados

Revisión: 15/10/2026. Fuente: `INSTRUCTIVO-carga-masiva-Permisos-y-feriados (2).pdf`, 22 páginas. Se leyó completo y se comprobaron visualmente las tablas S:AB. Esta revisión afecta Permisos y Feriados; no rediseña las planillas de Licencias ni Calificaciones.

## Qué debe conservar el archivo

El manual, páginas 2-3, exige CSV, un funcionario por línea, datos numéricos enteros, texto alfabético en mayúsculas A-Z, sin espacios anteriores o posteriores, sin fórmulas y sin agregar ni reordenar columnas. La definición cubre exactamente A:AB (28 columnas).

También exige trabajar sobre la plantilla descargada desde SIAPER. El PDF no entrega el archivo plantilla ni especifica codificación, BOM, separador físico regional, literal completo de ambas cabeceras o terminador de línea. No es posible certificar estos detalles a partir del PDF. Se conserva provisionalmente el formato que ya tenía el proyecto al iniciar esta revisión: coma, CRLF, Windows-1252 sin BOM, sin `sep=,`, fila inicial `5,0,Version 1.0` y segunda fila de títulos. Esto es una decisión de compatibilidad pendiente de comparar con la plantilla descargada, no un requisito demostrado del manual.

No se deben incluir DATOS_JSON, EMISION_ID ni las columnas de continuación de Emisiones en el CSV SIAPER. Esas columnas pertenecen sólo al almacenamiento interno de la aplicación.

## Reglas de las 28 columnas

| Columna | Campo | Valor o regla del manual | Página |
|---|---|---|---:|
| A | Identificador de planilla | 5 identifica la plantilla; lo entrega el sistema. No rellenar ni repetir 5 por funcionario. Se conserva la estructura actual de la cabecera. | 4 |
| B | Indicador de lectura | 1 en cada fila de funcionario; 0 no habilita su lectura. Los 0 de las cabeceras son independientes de las filas de datos. | 4 |
| C | RUN | Entero sin puntos ni DV, no menor a 1000 y validado con D. | 5 |
| D | DV | 0-9 o K mayúscula; obligatorio y consistente con C. | 5 |
| E | Nombre | Nombres y apellidos, obligatorio. | 6 |
| F | Código servicio | Numérico, hasta 6 caracteres, obligatorio; debe corresponder al servicio en SIAPER. | 6 |
| G | Servicio | Nombre del servicio, obligatorio. | 6 |
| H | Código dependencia | Numérico hasta 12 caracteres; -1 si no existe dependencia emisora. | 7 |
| I | Dependencia | Nombre obligatorio cuando hay dependencia; vacío si H=-1. | 7 |
| J | Tipo de documento | RESOLUCION MUNICIPAL, DECRETO MUNICIPAL o DECRETO ALCALDICIO; debe estar creado en SIAPER. | 7 |
| K | Número de documento | Numérico, obligatorio y creado previamente en SIAPER. | 8 |
| L | Fecha documento | dd/mm/aaaa y coincidente con el documento creado en SIAPER. | 8 |
| M | Tipo de información | Sólo 1, 3, 9, 10, 11, 12 o 13. | 9 |
| N | Desde | Fecha obligatoria dd/mm/aaaa. | 9 |
| O | Hasta | Fecha obligatoria dd/mm/aaaa. | 10 |
| P | Comentario | Opcional. | 10 |
| Q | Total de días | Código 1-14 únicamente para tipos 1 y 12. Código = días × 2; 1 representa medio día. Para los demás tipos, vacío. | 11 |
| R | Motivo | Obligatorio y asociado a M; tabla inferior. -1 no se sustituye por 0. | 12-13 |
| S | Otro motivo | Opcional, sólo si consta en el acto. El manual no lo convierte en obligatorio cuando R=13. | 14 |
| T | Certificación IND | Opcional, sólo si consta en el acto: 0=NO, 1=SÍ. Vacío significa no informado y no equivale a NO. | 14 |
| U | Meses gremiales | 1-12 para permiso gremial, tipo 11. Vacío en los demás tipos. | 15 |
| V | Días efectivos | Entero 0-31; el manual indica informar siempre. Se usa 0 sin tiempo de descanso/gremial. | 15 |
| W | Horas efectivas | Entero 0-44; informar siempre. Se usa 0 sin tiempo de descanso/gremial. | 15 |
| X | Minutos efectivos | Entero 0-59; informar siempre. Se usa 0 sin tiempo de descanso/gremial. | 16 |
| Y | Beneficiario posnatal | 1=madre; 2=padre. El manual no define un código 0 ni explica qué informar fuera del posnatal. | 16 |
| Z | Reintegro media jornada | 0=NO; 1=SÍ; el manual indica informar siempre. | 17 |
| AA | Semanas posnatal | Entero 0-18; informar siempre. | 17 |
| AB | Días posnatal | Código 0-14, no cantidad decimal: 0=0 días, 1=0,5 día, 2=1 día, hasta 14=7 días. | 18 |

### Motivos permitidos

| Tipo M | Motivos R |
|---|---|
| 1, con goce | 1 personales; 2 médicos; 3 fallecimiento hijo/cónyuge; 4 hijo en gestación/padre/madre; 5 matrimonio; 6 nacimiento/adopción; 7 familiar enfermo; 13 otro; 16 interferiado. |
| 3, feriado | -1 obligatorio. |
| 9, deportistas | -1 obligatorio. |
| 10, sin goce | 8 particulares; 9 extranjero; 10 becas; 13 otro. |
| 11, gremial | -1 obligatorio. |
| 12, descanso | 11 trabajos extraordinarios tras jornada; 12 nocturnos/sábado/domingo/festivos; 15 cursos obligatorios fuera de jornada. |
| 13, posnatal | -1 obligatorio. |

### Ejemplo de cola de un feriado legal, Q:AB

| Q | R | S | T | U | V | W | X | Y | Z | AA | AB |
|---|---|---|---|---|---|---|---|---|---|---|---|
| vacío | -1 | vacío salvo descripción del acto | vacío | vacío | 0 | 0 | 0 | vacío* | 0 | 0 | 0 |

*Aplicabilidad: el manual dice que Y debe informarse siempre, pero sólo admite madre/padre y define el campo para posnatal. No explica feriado legal. Se conserva Y vacía fuera del tipo 13 para no atribuir un beneficiario ficticio. La plantilla oficial o una aclaración de SIAPER debe resolver esa ambigüedad. Los ceros Z:AB fuera de posnatal se conservan como valores neutros dentro de los rangos indicados; el PDF no incluye un ejemplo completo de feriado que los confirme. No se inventan códigos -1 o 0 para Y.

## Hallazgos en exportaciones locales

Se inspeccionaron sin modificar tres archivos del decreto 283 en Descargas:

- `Carga_Masiva_PERMISOS_(283).csv`: UTF-8 con BOM y línea inicial `sep=,`. Esa línea agrega un registro de sólo 2 columnas antes de la identificación de plantilla. Es incompatible con conservar la primera fila de la plantilla y puede explicar un rechazo estructural; no prueba que sea el archivo que se intentó cargar ahora.
- `Carga_Masiva_PERMISOS_(283) (1).csv`: ANSI, sin esa línea y 28 columnas en sus 287 registros CSV (dos cabeceras y 285 funcionarios). V:X y Z:AB estaban vacías en la fila examinada, pese a que sus fichas indican informar siempre.
- `Carga_Masiva_PERMISOS_(283) (2).csv`: ANSI, 28 columnas en los 287 registros, sin `sep=,` y con ceros numéricos. No se detectó un desfase de columnas. Esto no confirma aceptación por SIAPER ni la coincidencia exacta con su plantilla.

El mensaje recibido por el usuario es únicamente «formato csv inválido». No se tiene aún la plantilla original vacía ni una validación controlada en SIAPER. No se atribuye el rechazo actual a una causa confirmada.

## Cambios en la aplicación

- Validación previa a la descarga de 28 columnas, tipo M, motivo R, documento numérico, código de servicio/dependencia, fechas reales y rangos Q:AB.
- Se impide transformar un tipo M vacío en tipo 3 automáticamente.
- La certificación IND opcional puede quedar no informada; no se convierte silenciosamente en NO. Se agrega esa elección al formulario.
- Otro motivo vuelve a ser opcional tanto en formulario como en persistencia, conforme a S.
- Se limpian espacios externos y saltos de línea de textos para mantener un funcionario por línea; no se modifican los originales del historial.
- Se corrige el escape CSV para contemplar retorno de carro además de comas, comillas y salto de línea.
- Se elimina de la UI la atribución no comprobada a «Error 520».
- Se conserva el formato de transporte existente para evitar alternar codificaciones y cabeceras sin la plantilla como evidencia.

El formulario/servidor previo limita RUN a 7 u 8 dígitos, más estricto que el mínimo 1000 del manual. No explica un error de formato en una descarga ya generada; queda señalado para evitar confundir esa restricción de la app con el instructivo.

## Comprobación pendiente de aceptación

Descargar nuevamente la plantilla de Permisos y Feriados desde SIAPER y comparar sus dos primeras filas, separador y bytes de codificación con la exportación. Confirmar que tipo, número y fecha del acto ya estén creados en el sistema. Probar un CSV de un funcionario de prueba autorizado. Sin ese contraste y su aceptación, las pruebas locales sólo demuestran consistencia del archivo y del código.
