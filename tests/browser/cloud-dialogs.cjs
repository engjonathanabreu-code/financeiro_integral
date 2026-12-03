/* UI-only persistence guards. Remote calls are replaced with an in-memory fixture. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const publicDir = path.join(__dirname, '../../public');
const origin = 'https://cloud-dialogs.test/';

(async () => {
  const browser = await chromium.launch({ headless: true, ...(process.env.BROWSER_EXECUTABLE_PATH ? { executablePath: process.env.BROWSER_EXECUTABLE_PATH } : {}) });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const unexpected = [];
    await context.route('**/*', route => {
      if (route.request().url() === origin) return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="pt-BR"><button id="openReview">Revisar conflitos</button><div id="app"><main id="content">Base sintética</main></div></html>' });
      unexpected.push(route.request().url()); return route.abort();
    });
    const page = await context.newPage(); page.setDefaultTimeout(3000);
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin);
    await page.evaluate(() => {
      window.user = { erpId: 'fixture-user', role: 'Administrador' };
      window.db = { cashflow: [] };
      window.serverRows = [{ chave: 'cashflow', dados: [], revisao: 1 }];
      window.reads = 0; window.writes = 0; window.renders = 0;
      window.render = () => window.renders++;
      window.save = () => { throw Error('Unexpected save in read-only fixture'); };
      window.IntegralERP = { sb: {
        auth: { getSession: async () => ({ data: { session: { user: { id: 'fixture-user' } } } }), onAuthStateChange: () => ({}) },
        from: () => {
          const query = { select() { return this; }, in() { return this; },
            then(resolve, reject) { reads++; return Promise.resolve({ data: structuredClone(serverRows), error: null }).then(resolve, reject); } };
          return query;
        },
        rpc: async name => {
          if (name === 'financeiro_listar_modulos_visiveis') return { data: [], error: null };
          if (name === 'is_admin') return { data: true, error: null };
          writes++; throw Error('Unexpected write/RPC in read-only fixture');
        },
        channel: () => ({ on() { return this; }, subscribe() { return this; } })
      } };
    });
    await page.addScriptTag({ path: path.join(publicDir, 'financeiro-ui.js') });
    await page.addScriptTag({ path: path.join(publicDir, 'financeiro-cloud-storage.js') });
    assert.equal(await page.evaluate(() => IntegralFinanceCloudStorage.initialize()), true);

    await page.evaluate(() => {
      const id = 'integral_fin_conflitos_v3:fixture-user:fixture-conflict';
      localStorage.setItem(id, JSON.stringify({ id, chave: 'cashflow', path: [], tipo: 'campo', local: [], servidor: [], em: '2026-12-03' }));
      document.querySelector('#openReview').focus();
      IntegralFinanceCloudStorage.openConflicts();
    });
    assert.equal(await page.getByRole('dialog').count(), 1);
    assert.equal(await page.getByRole('button', { name: 'Reaplicar minha versão' }).isDisabled(), true);
    const keepServer = page.getByRole('button', { name: 'Manter a do servidor' });
    assert.equal(await keepServer.evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('Tab');
    assert.equal(await page.getByRole('button', { name: 'Fechar', exact: true }).evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await keepServer.evaluate(el => el === document.activeElement), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#finConflictModal').count(), 0);
    assert.equal(await page.locator('#openReview').evaluate(el => el === document.activeElement), true);
    assert.equal(await page.evaluate(() => IntegralFinanceCloudStorage.conflicts().length), 1, 'opening/closing the dialog does not resolve a conflict');
    assert.equal(await page.evaluate(() => writes), 0);
    console.log('PASS conflicts: enabled initial focus, own Tab/Escape handlers, disabled reapply preserved, no writes');

    const held = await page.evaluate(async () => {
      const dialog = document.createElement('dialog'); dialog.id = 'nativeDialog';
      dialog.innerHTML = '<h2>Detalhes sintéticos</h2><button id="nativeClose">Fechar detalhes</button>';
      document.body.append(dialog); dialog.showModal(); document.querySelector('#nativeClose').focus();
      serverRows = [{ chave: 'cashflow', dados: [{ id: 'remote', value: 1 }], revisao: 2 }];
      const before = { reads, renders };
      const result = await IntegralFinanceCloudStorage.refresh();
      return { result, reads, renders, before, open: dialog.open, focused: document.activeElement.id, localRows: db.cashflow.length };
    });
    assert.equal(held.open, true); assert.equal(held.focused, 'nativeClose'); assert.equal(held.result, false);
    assert.equal(held.reads, held.before.reads); assert.equal(held.renders, held.before.renders); assert.equal(held.localRows, 0);
    const resumed = await page.evaluate(async () => {
      document.querySelector('#nativeDialog').close(); document.querySelector('#nativeDialog').remove();
      const result = await IntegralFinanceCloudStorage.refresh();
      return { result, rows: db.cashflow, renders, writes };
    });
    assert.equal(resumed.result, true); assert.equal(resumed.rows[0].id, 'remote'); assert.equal(resumed.renders, held.renders + 1); assert.equal(resumed.writes, 0);
    console.log('PASS native dialog: refresh/read/redraw wait with button focus and resume after close');

    const legacyHeld = await page.evaluate(async () => {
      const modal = document.createElement('div'); modal.id = 'legacyDialog'; modal.className = 'modal-backdrop';
      modal.innerHTML = '<section class="modal"><h2>Modal existente</h2><button>Fechar</button></section>'; document.body.append(modal);
      serverRows = [{ chave: 'cashflow', dados: [{ id: 'remote-again', value: 2 }], revisao: 3 }];
      const result = await IntegralFinanceCloudStorage.refresh(); return { result, id: db.cashflow[0].id };
    });
    assert.equal(legacyHeld.result, false); assert.equal(legacyHeld.id, 'remote');
    await page.evaluate(async () => { document.querySelector('#legacyDialog').remove(); await IntegralFinanceCloudStorage.refresh(); });
    assert.equal(await page.evaluate(() => db.cashflow[0].id), 'remote-again');
    assert.equal(await page.evaluate(() => writes), 0); assert.deepEqual(errors, []); assert.deepEqual(unexpected, []);
    console.log('PASS legacy backdrop: existing refresh guard remains effective');
    await context.close();
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
