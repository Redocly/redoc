#!/usr/bin/env node
/**
 * Puts the Redoc 2 fallback (scripts/redoc2-fallback.js) inside bundles/redoc.standalone.js.
 * Redoc 2 pages load that file as a classic script, from our CDN `latest` or from an npm CDN.
 *
 * The result is one file that is two programs:
 * - As a module (a Redoc 3 page), it runs the bundle and has the same exports.
 * - As a classic script (a Redoc 2 page), it runs the bundle and then the fallback.
 *
 * With `--write`, it keeps the bundle as bundles/redoc.standalone.module.js, which package.json
 * gives to imports from npm, and writes the result in its place and as
 * bundles/redoc.standalone.min.js. Without it, it prints the result.
 *
 * Remove this file, scripts/redoc2-fallback.js, the `exports` entry in package.json and the
 * steps in publish-cdn.sh when Redoc 2 pages no longer need to work.
 */
import fs from 'node:fs';
import vm from 'node:vm';

const bundlePath = new URL('../bundles/redoc.standalone.js', import.meta.url);
const bundle = fs.readFileSync(bundlePath, 'utf8').trimEnd();

const exportStatement = bundle.match(/export\s*\{([^}]*)\}\s*;?$/);
if (!exportStatement) throw new Error('Expected a single trailing `export { … }` statement');
const exported = exportStatement[1]
  .split(',')
  .map((specifier) => specifier.trim().split(/\s+as\s+/));
const names = exported.map(([local, name = local]) => name).join(', ');

// A classic script cannot parse `import.meta` and `export`, and has no private scope. So the
// bundle runs in a function that gets `import.meta` as an argument and returns the exports.
// `await` is a keyword only in a module: a classic script reads `await /0/*!1 … /**/` as a
// division and a comment, and a module reads it as an awaited regular expression and runs the
// code in between. A minifier that reads the file as a classic script keeps a `/*!` comment, and
// keeps the comment of the exports only on one line, in a statement that it cannot remove.
const body = bundle
  .slice(0, exportStatement.index)
  .replace(/(?<!["'`])\bimport\.meta\b/g, 'importMeta');
const open = `var Redoc = (function (importMeta) { 'use strict'; `;
const call = `)(this ? { url: document.currentScript.src } : typeof await /0/*!1 || import.meta /**/);`;
// scripts/minify.js already moves the bundle into a function that returns the exports. That
// function is reused, because a function around it makes the browser parse the bundle twice.
const minified = body.match(
  new RegExp(
    String.raw`const\s*\{\s*${names.replace(/, /g, String.raw`\s*,\s*`)}\s*\}\s*=\s*\(\(\)\s*=>\s*\{`,
  ),
);
const closureEnd = /\}\)\(\);?\s*$/;
const redoc =
  minified && closureEnd.test(body) && exported.every((specifier) => specifier.length === 1)
    ? body.slice(0, minified.index) +
      open +
      body.slice(minified.index + minified[0].length).replace(closureEnd, '}') +
      call
    : `${open}${body}\nreturn { ${exported.map(([local, name = local]) => `${name}: ${local}`).join(', ')} };\n}${call}`;

// WebKit before 27 fires `DOMContentLoaded` and `load` while a module with a top-level `await`
// is not ready, so a page that imports this file adds its listeners too late. In that case only,
// a listener for these events that the page adds next runs at once.
const missedPageEvents = `(() => {
  const [page] = performance.getEntriesByType('navigation');
  const [file] = performance.getEntriesByName(import.meta.url);
  if (!page) return;
  const missed = ['DOMContentLoaded', 'load'].filter((type) => {
    const fired = page[type === 'load' ? 'loadEventStart' : 'domContentLoadedEventStart'];
    return fired && (!file || file.responseEnd <= fired);
  });
  if (missed.length === 0) return;
  for (const target of [document, window]) {
    const add = target.addEventListener;
    target.addEventListener = function (type, listener, options) {
      if (!missed.includes(type)) return add.call(this, type, listener, options);
      queueMicrotask(() => {
        const event = new Event(type);
        typeof listener === 'function' ? listener.call(this, event) : listener.handleEvent(event);
      });
    };
    setTimeout(() => delete target.addEventListener);
  }
})();`;

const output = `\uFEFF${redoc}
var keptByMinifiers = typeof await /0/*!1; ${missedPageEvents.replace(/\n\s*/g, ' ')} export var { ${names} } = Redoc; /**/;
${fs.readFileSync(new URL('./redoc2-fallback.js', import.meta.url), 'utf8')}`;

// Fails the build when a new bundle has code that a classic script cannot parse.
new vm.Script(output);

if (process.argv.includes('--write')) {
  fs.copyFileSync(bundlePath, new URL('../bundles/redoc.standalone.module.js', import.meta.url));
  fs.writeFileSync(bundlePath, output);
  // jsDelivr makes a missing `.min.js` with a minifier that reads the file as a classic script
  // and removes the `export` line. The package has the file, so jsDelivr serves it as it is.
  fs.writeFileSync(new URL('../bundles/redoc.standalone.min.js', import.meta.url), output);
} else {
  process.stdout.write(output);
}
