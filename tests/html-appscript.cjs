const fs = require('node:fs');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = fs.readFileSync('LogicaJS.html', 'utf8');
const generator = source.slice(source.indexOf('function generarXlsxBytes('), source.indexOf('function iniciarDescargaPlanilla('));
// HtmlService procesa los parciales antes de incluirlos: evitar etiquetas XML literales.
assert(!/<\/?[A-Za-z!?]/.test(generator), 'El generador XLSX contiene etiquetas literales que atraviesan HtmlService');
const index = fs.readFileSync('Index.html', 'utf8').replace(/<\?!= include\('([^']+)'\); \?>/g, (_, name) => fs.readFileSync(name + '.html', 'utf8'));
assert(!index.includes('<?'), 'Quedan scriptlets sin resolver');
for (const match of index.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) new vm.Script(match[1]);
console.log('OK Inclusiones y sintaxis del HTML ensamblado; XML protegido para HtmlService. No sustituye una ejecución remota.');
