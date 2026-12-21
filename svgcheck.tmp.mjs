// Temporary helper: render SVGs to PNG and flag obvious layout problems.
// Usage: node svgcheck.tmp.mjs <file.svg> [more.svg ...]
// Writes PNGs to /tmp/svgcheck/<name>.png
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

mkdirSync('/tmp/svgcheck', { recursive: true });
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' });

for (const file of process.argv.slice(2)) {
  const svg = readFileSync(file, 'utf8');
  const page = await browser.newPage();
  await page.setContent(`<!doctype html><html><body style="margin:0;background:#fff">${svg}</body></html>`);
  const report = await page.evaluate(() => {
    const root = document.querySelector('svg');
    if (!root) return { error: 'no <svg> root' };
    const vb = root.viewBox.baseVal;
    const W = vb?.width || root.width.baseVal.value;
    const H = vb?.height || root.height.baseVal.value;
    const issues = [];
    const texts = [...root.querySelectorAll('text')].map((t) => ({ t: t.textContent.trim(), b: t.getBBox() }));
    for (const { t, b } of texts) {
      if (b.x < 0 || b.y < 0 || b.x + b.width > W || b.y + b.height > H) issues.push(`text outside canvas: "${t}"`);
    }
    for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i].b, c = texts[j].b;
      const ox = Math.min(a.x + a.width, c.x + c.width) - Math.max(a.x, c.x);
      const oy = Math.min(a.y + a.height, c.y + c.height) - Math.max(a.y, c.y);
      if (ox > 2 && oy > 2) issues.push(`text overlap: "${texts[i].t}" / "${texts[j].t}"`);
    }
    // Text that spills past the edge of the smallest rect it starts inside.
    const rects = [...root.querySelectorAll('rect')].map((r) => r.getBBox()).filter((r) => r.width < W - 1 || r.height < H - 1);
    for (const { t, b } of texts) {
      const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
      const host = rects.filter((r) => cx > r.x && cx < r.x + r.width && cy > r.y && cy < r.y + r.height)
        .sort((p, q) => p.width * p.height - q.width * q.height)[0];
      if (host && (b.x < host.x + 2 || b.x + b.width > host.x + host.width - 2)) issues.push(`text spills out of its box: "${t}"`);
    }
    return { W, H, texts: texts.length, issues };
  });
  const out = `/tmp/svgcheck/${basename(file, '.svg')}.png`;
  const el = await page.$('svg');
  if (el) await el.screenshot({ path: out });
  console.log(JSON.stringify({ file: resolve(file), png: out, ...report }));
  await page.close();
}
await browser.close();
