const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.join(__dirname, '../../public');
const origin = 'https://financeiro-edicao.test';

async function verify(browser, mobile) {
  const context = await browser.newContext(mobile
    ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
    : { viewport: { width: 1360, height: 900 } });
  try {
    const external = [], errors = [];
    await context.route('**/*', route => {
      if (route.request().url() === origin + '/') return route.fulfill({ contentType: 'text/html',
        body: '<!doctype html><html lang="pt-BR"><meta name="viewport" content="width=device-width"><h1 id="title">Recebimentos</h1><div id="content"></div></html>' });
      external.push(new URL(route.request().url()).origin);
      return route.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(origin + '/');
    await page.evaluate(() => {
      const month = new Date().toISOString().slice(0, 7);
      const record = { id: 'c1', municipio_id: 'm1', nome: 'Cliente Teste', codigo: 'TST-1', ativo: true,
        numero_parcelas: null, dia_vencimento: null, primeiro_vencimento: null, valor_global: 150 };
      const tables = {
        fin_receb_clientes: [record], fin_receb_parcelas: [1, 2].map(numero => ({
          id: 'p' + numero, cliente_id: 'c1', numero, vencimento: month + '-15', status: 'Pendente', valor_previsto: 75
        })), fin_receb_municipios: [{ id: 'm1', nome: 'Município Teste', uf: 'SC', ativo: true }]
      };
      window.writes = []; window.alerts = []; window.alert = message => alerts.push(message);
      window.record = record;
      class Query {
        constructor(table) { this.table = table; }
        select(fields) { this.fields = fields; return this; }
        order() { return this; } limit(n) { this.n = n; return this; }
        gt(key, value) { this.after = row => row[key] > value; return this; }
        eq(k, v) { this.key = k; this.id = v; return this; }
        update(patch) { this.patch = patch; return this; }
        single() {
          if (this.table !== 'fin_receb_clientes' || this.fields !== 'id' || this.key !== 'id' || this.id !== record.id)
            throw Error('Gravação fora do escopo do teste');
          writes.push(structuredClone(this.patch));
          return new Promise((resolve, reject) => { window.finishUpdate = status => {
            delete window.finishUpdate;
            if (status === 'network') return reject(Error('Sem rede'));
            if (status === 'wrong-id') return resolve({ data: { id: 'outro' } });
            Object.assign(record, this.patch);
            resolve({ data: { id: record.id } });
          }; });
        }
        then(resolve, reject) {
          const rows = (tables[this.table] || []).filter(row => (!this.key || row[this.key] === this.id) && (!this.after || this.after(row)));
          return Promise.resolve({ data: structuredClone(rows.slice(0, this.n ?? rows.length)), error: null }).then(resolve, reject);
        }
      }
      const client = { from: table => new Query(table), auth: {
        getSession: async () => ({ data: { session: { user: { id: 'test-user' } } } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })
      } };
      window.supabase = { createClient: () => client };
      window.ERP_SUPABASE = {}; window.IntegralERP = { sb: client };
      window.user = { role: 'Administrador', erpId: 'test-user' };
      window.IntegralRecebimentosAccess = { allowed: () => true };
      window.title = value => { document.querySelector('#title').textContent = value; };
    });
    for (const file of ['financeiro.bundle.css', 'financeiro-recebimentos.css']) {
      await page.addStyleTag({ path: path.join(root, file) });
    }
    for (const file of ['financeiro-ui.js','financeiro-dre-shared.js','financeiro-recebimentos-rules.js',
      'financeiro-recebimentos.js', ...(mobile ? ['financeiro-recebimentos-client-actions.js'] : [])]) {
      await page.addScriptTag({ path: path.join(root, file) });
    }
    await page.evaluate(() => IntegralReceivables.render());
    const open = async () => {
      await page.locator('[data-open="m1"]').click();
      if (mobile) await page.locator('[data-card-edit]').click();
      else {
        await page.locator('[data-client="c1"]').click();
        await page.locator('#editC').click();
      }
      await page.getByRole('dialog', { name: 'Editar cliente' }).waitFor();
    };
    await open();
    const modal = page.locator('#recebModal'), input = modal.locator('input[name=nome]');
    const save = modal.getByRole('button', { name: 'Salvar', exact: true });
    const close = modal.locator('[data-close]').last();
    await save.click();
    assert.deepEqual(await page.evaluate(() => writes), []);
    assert.equal(await modal.locator('[name=numero_parcelas]').inputValue(), '');
    assert.equal(await modal.locator('[name=primeiro_vencimento]').inputValue(), '');

    await input.fill('Nome confirmado');
    for (const outcome of ['wrong-id', 'network', 'ok']) {
      await save.click();
      await page.waitForFunction(() => typeof window.finishUpdate === 'function');
      assert.equal(await input.isDisabled(), true);
      assert.equal(await save.isDisabled(), true);
      assert.equal(await close.isDisabled(), true);
      await page.keyboard.press('Escape');
      await page.keyboard.type('Não deve entrar no campo');
      await close.dispatchEvent('click');
      await save.dispatchEvent('click');
      assert.equal(await modal.count(), 1);
      assert.equal(await input.inputValue(), 'Nome confirmado');
      assert.equal(await page.evaluate(() => record.nome), 'Cliente Teste');
      const before = ['wrong-id','network','ok'].indexOf(outcome) + 1;
      assert.deepEqual(await page.evaluate(() => writes), Array.from({ length: before }, () => ({ nome: 'Nome confirmado' })));
      await page.evaluate(value => window.finishUpdate(value), outcome);
      if (outcome !== 'ok') {
        await page.waitForFunction(() => !document.querySelector('#recebSave').disabled);
        assert.equal(await input.inputValue(), 'Nome confirmado');
        assert.equal(await input.isEnabled(), true);
        assert.equal(await close.isEnabled(), true);
        assert.match(await page.evaluate(() => alerts.at(-1)), /Não foi possível confirmar/);
      } else {
        await modal.waitFor({ state: 'detached' });
      }
    }
    await open();
    assert.equal(await input.inputValue(), 'Nome confirmado');
    assert.equal(await modal.locator('[name=numero_parcelas]').inputValue(), '');
    assert.equal(await modal.locator('[name=dia_vencimento]').inputValue(), '');
    await page.keyboard.press('Escape');
    await modal.waitFor({ state: 'detached' });
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    console.log('PASS edição com confirmação atrasada, recusa e nova tentativa (' + (mobile ? 'mobile' : 'desktop') + ')');
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch({ headless: true,
    ...(process.env.BROWSER_EXECUTABLE_PATH ? { executablePath: process.env.BROWSER_EXECUTABLE_PATH } : {}) });
  try { await verify(browser, false); await verify(browser, true); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
