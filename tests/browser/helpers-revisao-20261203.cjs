/* Synthetic UI only. Every browser request is intercepted; no API/ERP transport. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const publicDir = path.join(__dirname, '../../public');
const origin = 'https://helpers-review.test/';
let failures = 0;
async function check(name, run) {
  try { await run(); console.log('PASS ' + name); }
  catch (error) { failures++; console.error('FAIL ' + name + ': ' + error.message); }
}
async function pageFor(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await context.route('**/*', route => route.request().url() === origin
    ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="pt-BR"><body><button id="launch">Abrir</button><div id="app"><nav class="nav"><button data-view="receivables">Recebimentos</button><button data-view="documents">Documentos</button></nav><h1 id="title">Documentos</h1><main id="content">Documentos</main></div></body></html>' })
    : route.abort());
  const page = await context.newPage(); page.setDefaultTimeout(3000);
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin);
  return { context, page, errors };
}
(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_EXECUTABLE_PATH ? { executablePath: process.env.BROWSER_EXECUTABLE_PATH } : {}) });
  try {
    await check('stacked dialogs retain focus in the surviving top dialog; close veto remains effective', async () => {
      const { context, page, errors } = await pageFor(browser);
      try {
        await page.addScriptTag({ path: path.join(publicDir, 'financeiro-ui.js') });
        await page.evaluate(() => {
          document.querySelector('#launch').focus();
          const parent = document.createElement('div'); parent.className = 'modal-backdrop'; parent.id = 'parent';
          parent.innerHTML = '<section class="modal"><h2>Primeiro</h2><button id="childTrigger">Abrir segundo</button></section>';
          document.body.append(parent); window.parentDialog = IntegralUI.setupDialog(parent);
          const child = document.createElement('div'); child.className = 'modal-backdrop'; child.id = 'child';
          child.innerHTML = '<section class="modal"><h2>Segundo</h2><button id="childFirst">Primeiro controle</button><button id="childLast">Último controle</button></section>';
          document.body.append(child); window.veto = true;
          window.childDialog = IntegralUI.setupDialog(child, { beforeClose: () => !window.veto });
          window.parentDialog.close();
        });
        assert.equal(await page.evaluate(() => document.activeElement.id), 'childFirst');
        await page.keyboard.press('Escape'); assert.equal(await page.locator('#child').count(), 1);
        await page.locator('#childLast').focus(); await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => document.activeElement.id), 'childFirst');
        await page.evaluate(() => window.veto = false); await page.keyboard.press('Escape');
        assert.equal(await page.locator('#child').count(), 0); assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
    await check('dialog focus trap supports positive tabindex and excludes explicitly non-tabbable controls', async () => {
      const { context, page, errors } = await pageFor(browser);
      try {
        await page.addScriptTag({ path: path.join(publicDir, 'financeiro-ui.js') });
        await page.evaluate(() => {
          const modal = document.createElement('div'); modal.className = 'modal-backdrop';
          modal.innerHTML = '<section class="modal"><h2>Detalhes</h2><button tabindex="-1" id="skip">Ignorar na tabulação</button><div tabindex="2" id="positive">Detalhe navegável</div><input id="lastInput"><button style="visibility:hidden" id="hiddenControl">Oculto</button><fieldset disabled><button id="fieldsetControl">Desabilitado pelo grupo</button></fieldset><div inert><button id="inertControl">Inativo</button></div></section>';
          document.body.append(modal); IntegralUI.setupDialog(modal);
        });
        assert.equal(await page.evaluate(() => document.activeElement.id), 'positive');
        await page.locator('#skip').focus();
        assert.equal(await page.evaluate(() => document.activeElement.id), 'skip', 'tabindex=-1 remains available to intentional programmatic focus');
        await page.locator('#positive').focus();
        await page.keyboard.press('Shift+Tab'); assert.equal(await page.evaluate(() => document.activeElement.id), 'lastInput');
        await page.keyboard.press('Tab'); assert.equal(await page.evaluate(() => document.activeElement.id), 'positive');
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
    await check('user navigation supersedes an asynchronous Back/hash restoration and keeps the URL aligned', async () => {
      const { context, page, errors } = await pageFor(browser);
      try {
        await page.evaluate(() => {
          window.user = { role: 'Administrador' }; window.view = 'documents';
          window.IntegralRecebimentosAccess = { allowed: () => true };
          window.renderCalls = 0; window.holdRoute = true;
          window.IntegralReceivables = { render: async () => {
            window.renderCalls++;
            const ticket = IntegralFinanceRouter.capture('receivables');
            if (window.holdRoute) await new Promise(resolve => window.releaseRoute = resolve);
            if (!IntegralFinanceRouter.isCurrent(ticket)) return;
            document.querySelector('#content').textContent = 'Recebimentos';
          } };
          document.querySelector('[data-view="documents"]').onclick = () => {
            window.view = 'documents'; document.querySelector('#content').textContent = 'Documentos';
          };
        });
        await page.addScriptTag({ path: path.join(publicDir, 'financeiro-canonical-router.js') });
        await page.evaluate(() => { location.hash = 'modulo=receivables'; });
        await page.waitForFunction(() => typeof window.releaseRoute === 'function');
        await page.locator('[data-view="documents"]').click();
        assert.equal(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('modulo'), 'documents');
        await page.evaluate(() => { window.holdRoute = false; window.releaseRoute(); });
        assert.equal(await page.locator('#content').textContent(), 'Documentos');
        assert.equal(await page.evaluate(() => window.renderCalls), 1, 'late restoration does not trigger another render');
        await page.goBack(); await page.waitForFunction(() => document.querySelector('#content').textContent === 'Recebimentos');
        assert.equal(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('modulo'), 'receivables');
        assert.equal(await page.evaluate(() => window.renderCalls), 2, 'popstate and hashchange share one restoration');
        await page.goForward(); await page.waitForFunction(() => document.querySelector('#content').textContent === 'Documentos');
        assert.equal(new URLSearchParams(new URL(page.url()).hash.slice(1)).get('modulo'), 'documents');
        await page.locator('[data-view="receivables"]').click();
        await page.waitForFunction(() => document.querySelector('#content').textContent === 'Recebimentos');
        assert.equal(await page.evaluate(() => window.renderCalls), 3);
        await page.evaluate(() => IntegralFinanceRouter.restoreRoute());
        assert.equal(await page.evaluate(() => window.renderCalls), 4, 'explicit same-URL restoration remains available');
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
  } finally { await browser.close(); }
  if (failures) throw new Error(failures + ' helper regressions failed');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
