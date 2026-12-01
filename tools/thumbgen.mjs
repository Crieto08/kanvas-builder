// node tools/thumbgen.mjs [http://localhost:5173] — writes public/thumbs/<id>.webp
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)(process.env.PW || 'playwright');
import fs from 'fs';
const url = (process.argv[2] || 'http://localhost:5173') + '/tools/thumbgen.html' + (process.argv[3] ? '?only=' + process.argv[3] : '');
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage();
p.on('console', (m) => console.log('[page]', m.text()));
await p.goto(url);
await p.waitForFunction(() => window.THUMBS, null, { timeout: 0, polling: 2000 });
const t = await p.evaluate(() => window.THUMBS);
fs.mkdirSync('public/thumbs', { recursive: true });
for (const [id, u] of Object.entries(t)) fs.writeFileSync(`public/thumbs/${id}.webp`, Buffer.from(u.split(',')[1], 'base64'));
console.log('wrote', Object.keys(t).length);
await b.close();
