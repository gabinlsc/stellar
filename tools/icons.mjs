// Icônes de l'application installable (PWA), rendues depuis public/icons/icon.svg avec le navigateur de Playwright.
// Usage : node tools/icons.mjs  (PW_CHROMIUM=/chemin/vers/chromium si besoin)
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium } from '@playwright/test';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../apps/web/public/icons');
const svg = await readFile(path.join(dir, 'icon.svg'), 'utf8');
const browser = await chromium.launch(
  process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
);
// Icône « maskable » : le dessin tient dans la zone sûre (80 % du centre).
const variants = [
  { file: 'icon-192.png', size: 192, pad: 0 },
  { file: 'icon-512.png', size: 512, pad: 0 },
  { file: 'icon-maskable-512.png', size: 512, pad: 0.1 },
  { file: 'apple-touch-icon.png', size: 180, pad: 0 },
];
for (const v of variants) {
  const page = await browser.newPage({ viewport: { width: v.size, height: v.size } });
  const inner = Math.round(v.size * (1 - 2 * v.pad));
  await page.setContent(
    `<body style="margin:0;background:#141033;display:grid;place-items:center;height:100vh">
       <div style="width:${inner}px;height:${inner}px">${svg.replace('<svg ', '<svg width="100%" height="100%" ')}</div>
     </body>`,
  );
  await page.screenshot({ path: path.join(dir, v.file) });
  await page.close();
}
await browser.close();
console.log('icônes écrites dans', dir);
