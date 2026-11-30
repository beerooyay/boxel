import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [site, revision] = process.argv.slice(2);
if (!site || !/^[0-9a-f]{7,64}$/.test(revision)) throw Error('Expected the staged site and its Git revision');

// A returning player may still have an older rig or map in the browser cache.
// Give static and dynamic module imports the same revision as the entry point.
const moduleURL = /(\bfrom\s*|\bimport\s*(?:\(\s*)?)(['"])(\.\.?\/[^'"\s]+?\.js(?:\?[^'"\s]*)?)\2/g;
for (const directory of ['demo', 'ffi']) {
  for (const file of await readdir(join(site, directory))) {
    if (!file.endsWith('.js')) continue;
    const path = join(site, directory, file);
    const source = await readFile(path, 'utf8');
    const stamped = source.replace(moduleURL, (_, prefix, quote, url) =>
      prefix + quote + url + (url.includes('?') ? '&' : '?') + 'v=' + revision + quote);
    if (stamped !== source) await writeFile(path, stamped);
  }
}
const template = await readFile(join(site, 'demo/index.html'), 'utf8');
for (const [file, prefix] of [['index.html', './demo/'], ['demo/index.html', './']]) {
  const page = template.replace('href="field-menu.css"', `href="${prefix}field-menu.css?v=${revision}"`)
    .replace('data-src="game.js"', `data-src="${prefix}game.js?v=${revision}"`);
  await writeFile(join(site, file), page);
}
