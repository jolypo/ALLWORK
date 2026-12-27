import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
const source = readFileSync('app/StorageSummary.tsx','utf8');
const {outputText} = ts.transpileModule(source, {
  fileName:'StorageSummary.tsx',
  compilerOptions:{module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.ReactJSX, target:ts.ScriptTarget.ES2022}
});
const component = {};
new Function('require','exports',outputText)(createRequire(import.meta.url), component);
const users = [{enabled:true, count:2, bytes:23e9},{enabled:false,count:1,bytes:1e9}];
const show = usage => renderToStaticMarkup(createElement(component.default,{users,usage}));
const withLimit = show({storage:{usage:25e9,limit:100e9}});
assert.equal(component.bytes(users[0].bytes),'23 GB');
for (const label of ['1 من أصل 2','24 GB','25 GB','100 GB','75 GB']) assert.ok(withLimit.includes(label),label);
const credits = show({storage:{usage:25e9},credits:{usage:8.5,limit:30}});
assert.ok(credits.includes('8.50') && credits.includes('30') && credits.includes('غير متاح'));
assert.ok(!credits.includes('<progress'));
assert.ok(!show(undefined).includes('NaN'));
console.log('PASS storage totals, counts, limits, credits and missing plan');
