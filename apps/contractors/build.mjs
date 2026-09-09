import { mkdir, readFile, writeFile, copyFile, readdir, lstat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const production = process.argv.includes('--production');
const destination = path.join(root, 'dist');
await mkdir(destination, { recursive: true });
// Explicit allowlist prevents repository records and private routes from being published.
const assets = ['contact-form.js', 'styles.css', 'app.js', 'favicon.svg', 'social.png'];
if ((await lstat(destination)).isSymbolicLink()) throw new Error('Refusing a redirected output directory.');
const allowed = new Set([...assets, 'index.html', 'contact.html', 'robots.txt', 'sitemap.xml', '404.html']);
for (const entry of await readdir(destination, { withFileTypes: true })) {
  if (!allowed.has(entry.name) || !entry.isFile()) throw new Error(`Unexpected build output: ${entry.name}. Review before building.`);
}
for (const file of assets) await copyFile(path.join(root, 'public', file), path.join(destination, file));
for (const page of ['index.html', 'contact.html']) {
const html = (await readFile(path.join(root, 'public', page), 'utf8'))
  .replace('<!--INDEXING-->', `<meta name="robots" content="${production ? 'index,follow' : 'noindex,nofollow'}">`);
await writeFile(path.join(destination, page), html);
}
await writeFile(path.join(destination, 'robots.txt'), production
  ? 'User-agent: *\nAllow: /\nSitemap: https://contractors.getech.dev/sitemap.xml\n'
  : 'User-agent: *\nDisallow: /\n');
await writeFile(path.join(destination, 'sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + (production ? '<url><loc>https://contractors.getech.dev/</loc></url><url><loc>https://contractors.getech.dev/contact</loc></url>' : '') + '</urlset>\n');
await writeFile(path.join(destination, '404.html'), '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>Page not found | Getech</title><h1>Page not found</h1><p><a href="/">Return to Getech for contractors</a></p></html>');
console.log(`Built contractors campaign (${production ? 'indexable production artifact, not deployed' : 'noindex preview'})`);
