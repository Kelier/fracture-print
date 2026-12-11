import assert from 'node:assert/strict';
import { createReadStream } from 'node:fs';
import { access, stat, mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = fileURLToPath(new URL('../site/', import.meta.url));
const TYPES = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.webp':'image/webp','.png':'image/png','.woff2':'font/woff2','.mp3':'audio/mpeg','.mp4':'video/mp4','.svg':'image/svg+xml','.json':'application/json'};
/** 在回环地址挂载子目录，检查卡片在非根路径的真实加载行为。 */
async function serve(request, response) {
  try {
    const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (!path.startsWith('/card/')) throw new Error();
    const file = resolve(ROOT, path.slice(6) || 'index.html');
    if (!file.startsWith(resolve(ROOT) + sep) || !(await stat(file)).isFile()) throw new Error();
    response.setHeader('Content-Type', TYPES[extname(file)] || 'application/octet-stream');
    createReadStream(file).on('error', () => response.destroy()).pipe(response);
  } catch {
    response.writeHead(404).end();
  }
}
/** 使用沙箱的 Chromium 或开发机指定的 Chrome。 */
async function findChrome() {
  for (const path of [process.env.CHROME_PATH, '/usr/bin/chromium-browser', '/usr/bin/chromium', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean)) {
    try { await access(path); return path; } catch { continue; }
  }
  throw new Error('没有找到 Chromium，请设置 CHROME_PATH');
}
const server = createServer(serve);
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
try {
  browser = await chromium.launch({ executablePath: await findChrome(), headless: true, args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader','--enable-unsafe-webgpu','--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: {width:960,height:600}, reducedMotion:'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => { if (response.status() >= 400) errors.push(response.status() + ' ' + response.url()); });
  await page.route(/^https?:/, async route => {
    if (new URL(route.request().url()).origin === origin) await route.continue();
    else { errors.push('外部依赖 '+route.request().url().split('?')[0]); await route.abort(); }
  });
  page.setDefaultTimeout(60000);
  await page.goto(origin + '/card/index.html', {waitUntil:'domcontentloaded'});
  assert.equal(await page.title(), '裂相 · 网点雕刻');
  const node = id => page.locator('#' + id);
  await node('models').click();
  assert.equal(await page.locator('.edition-list button').count(), 8);
  await page.keyboard.press('Escape');
  await node('open-folio').click();
  assert.equal(await page.locator('#folio [data-mode]').count(), 6);
  await page.locator('#folio [data-mode="pins"]').click();
  for (const id of [4, 5]) await page.locator('[data-ws-mark="' + id + '"]').click();
  await page.getByRole('button',{name:'落锤',exact:true}).click();
  await page.locator('[data-ws-mark="0"]').click();
  assert.equal(await node('ws-result-title').innerText(),'题面完成');
  await node('open-folio').click();
  await page.locator('#folio [data-mode="echo"]').click();
  await page.locator('[data-ws-mark="0"]').click();
  assert.equal(await node('ws-count').innerText(),'02');
  assert.deepEqual(errors, []);
  await mkdir('.verify', {recursive:true});
  await writeFile('.verify/report.json', JSON.stringify({ok:true,passed:['editions','pins','echo','offline']}));
  console.log('通过：卡片子路径加载、离线资源和主要交互');
} catch (error) {
  console.error(error.message);
  process.exitCode=1;
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
}
