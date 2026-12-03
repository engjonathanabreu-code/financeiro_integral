/* Integração das entradas ativas: prefixos -> conferência -> resultado e DRE -> XLSX.
 * Todo acesso a dados é em memória; qualquer origem externa é bloqueada. */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const XLSX = require('../../public/vendor/sheetjs/xlsx.full.min.js');
const root = path.join(__dirname, '../../public');
const origin = 'https://financeiro-integrado.test';

async function bytes(download) {
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  return Buffer.concat(chunks);
}
function spreadsheet(rows) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([
    ['COD', 'NOME', 'INÍCIO', 'FIM', 'VALOR PARCELA'], ...rows
  ]), 'Clientes');
  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}
async function fixture(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true });
  const external = [], assets = [], errors = [];
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) { external.push(url.origin); return route.abort(); }
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body:
      '<!doctype html><html lang="pt-BR"><meta name="viewport" content="width=device-width"><h1 id="title">Recebimentos</h1><div id="content"><button id="importClients">Importar dados clientes</button></div></html>' });
    const file = path.resolve(root, '.' + url.pathname);
    if (!file.startsWith(root + path.sep)) return route.abort();
    assets.push(url.pathname);
    return route.fulfill({ body: await fs.readFile(file), contentType: 'application/javascript' });
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => dialog.accept());
  await page.goto(origin + '/');
  await page.evaluate(() => {
    window.reads = []; window.writes = []; window.holdParcels = false;
    window.tables = {
      fin_receb_municipios: [{ id: 'm1', nome: 'Município Sintético', uf: 'SC', prefixo: 'TST', ativo: true }],
      fin_receb_clientes: [{ id: 'c1', municipio_id: 'm1', codigo: 'TST01_0001', nome: 'Cliente Existente', numero_parcelas: 1,
        primeiro_vencimento: '2026-12-15', valor_parcela: 100, valor_global: 100, valor_entrada: 0, dia_vencimento: 15, ativo: true }],
      fin_receb_parcelas: [], fin_receb_remessas: []
    };
    let sequence = 0;
    class Query {
      constructor(table) { this.table = table; this.filters = []; this.operation = 'select'; }
      select() { return this; }
      order(key) { this.sortKey = key; return this; }
      eq(key, value) { this.filters.push(row => row[key] === value); return this; }
      gt(key, value) { this.filters.push(row => row[key] > value); return this; }
      in(key, values) { this.filters.push(row => values.includes(row[key])); return this; }
      limit(value) { this.maximum = value; return this; }
      single() { this.one = true; return this; }
      insert(value) { this.operation = 'insert'; this.values = Array.isArray(value) ? value : [value]; return this; }
      delete() { throw Error('O ensaio não permite excluir registros.'); }
      then(resolve, reject) { return this.execute().then(resolve, reject); }
      async execute() {
        const rows = window.tables[this.table] || [];
        if (this.operation === 'insert') {
          writes.push({ table: this.table, rows: structuredClone(this.values) });
          if (this.table === 'fin_receb_parcelas' && window.holdParcels) await new Promise(done => { window.releaseParcels = done; });
          const created = this.values.map(row => ({ id: 'new-' + (++sequence), ...row }));
          rows.push(...created); window.tables[this.table] = rows;
          return { data: this.one ? created[0] : created, error: null };
        }
        reads.push(this.table);
        const selected = rows.filter(row => this.filters.every(filter => filter(row))).sort((a, b) => String(a[this.sortKey || 'id']).localeCompare(String(b[this.sortKey || 'id'])));
        const data = selected.slice(0, this.maximum ?? selected.length);
        return { data: this.one ? data[0] : structuredClone(data), error: null };
      }
    }
    const client = { auth: {
      getSession: async () => ({ data: { session: { user: { id: 'fixture-admin' } } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })
    }, from: table => new Query(table), rpc: () => { throw Error('RPC não prevista neste ensaio.'); } };
    window.supabase = { createClient: () => client };
    window.ERP_SUPABASE = {};
    window.IntegralERP = { sb: client };
    window.user = { role: 'Administrador', erpId: 'fixture-admin' };
    window.view = 'receivables';
    window.IntegralRecebimentosAccess = { allowed: () => true };
    window.alert = value => { throw Error('Alerta inesperado: ' + value); };
    window.title = value => { document.querySelector('#title').textContent = value; };
    window.save = () => {};
  });
  for (const file of ['financeiro-ui.js', 'financeiro-lazy.js', 'financeiro-dre-shared.js', 'financeiro-recebimentos-rules.js']) {
    await page.addScriptTag({ path: path.join(root, file) });
  }
  return { context, page, assets, external, errors };
}

(async () => {
  const browser = await chromium.launch({ headless: true,
    ...(process.env.BROWSER_EXECUTABLE_PATH ? { executablePath: process.env.BROWSER_EXECUTABLE_PATH } : {}) });
  try {
    const run = await fixture(browser), { page } = run;
    for (const file of ['financeiro-recebimentos-import-remessas.js', 'financeiro-recebimentos-prefixos.js']) {
      await page.addScriptTag({ path: path.join(root, file) });
    }
    await page.getByRole('button', { name: 'Importar dados clientes', exact: true }).click();
    await page.getByRole('heading', { name: 'Conferir importação de clientes' }).waitFor();
    assert.equal(run.assets.filter(asset => asset.includes('xlsx.full')).length, 0, 'Excel não é baixado ao abrir o modal');
    const file = page.locator('#robustClientsFile'), submit = page.locator('#robustImportSave');
    await file.setInputFiles({ name: 'TST01-invalido.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: spreadsheet([['TST01_BAD', 'Inválido', '31/02/2026', '31/01/2026', '-3,00']]) });
    await page.locator('#robustStatus').getByText(/Corrija os inválidos/).waitFor();
    assert.equal(await submit.isDisabled(), true);
    assert.equal(await page.evaluate(() => writes.length), 0, 'prévia inválida não grava');
    await file.setInputFiles({ name: 'TST01-brasileiro.csv', mimeType: 'text/csv', buffer: Buffer.from(
      '\ufeffCOD;NOME;INICIO;FIM;VALOR PARCELA\r\n"TST01_0002";"Cliente CSV";"05/12/2026";"05/01/2027";"1.234,56"'
    ) });
    await page.locator('#robustStatus').getByText('Conferência pronta.', { exact: false }).waitFor();
    assert.match(await page.locator('#robustPreview').innerText(), /1 novos · 0 repetidos · 0 divergentes · 0 inválidos/);
    assert.match(await page.locator('#robustPreview').innerText(), /2 parcelas; total R\$\s*2\.469,12/);
    assert.match(await page.locator('#robustPreview').innerText(), /2026-12-15/);
    assert.equal(await page.evaluate(() => writes.length), 0, 'CSV brasileiro não grava durante a prévia');
    const valid = spreadsheet([
      ['TST01_0001', 'Cliente Existente', '15/12/2026', '15/12/2026', '100,00'],
      ['TST01_0002', 'Cliente Novo', '15/12/2026', '15/01/2027', '1.234,56']
    ]);
    await file.setInputFiles({ name: 'TST01-conferido.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: valid });
    await page.locator('#robustStatus').getByText('Conferência pronta.', { exact: false }).waitFor();
    assert.match(await page.locator('#robustPreview').innerText(), /1 novos · 1 repetidos/);
    assert.equal(await page.evaluate(() => writes.length), 0, 'nenhuma gravação antes da confirmação');
    await page.evaluate(() => { window.holdParcels = true; });
    await submit.click();
    await page.waitForFunction(() => typeof window.releaseParcels === 'function');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#recebModal').count(), 1, 'Escape não oculta o resultado de uma importação pendente');
    await page.evaluate(() => { window.holdParcels = false; window.releaseParcels(); });
    await page.locator('#robustStatus').getByText('1 cliente(s) importado(s);', { exact: false }).waitFor();
    const inserted = await page.evaluate(() => writes.filter(call => call.table === 'fin_receb_parcelas').flatMap(call => call.rows));
    assert.deepEqual(inserted.map(row => [row.vencimento, row.valor_previsto]), [['2026-12-15', 1234.56], ['2027-01-15', 1234.56]]);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Baixar resultado por linha (CSV)' }).click();
    const csv = (await bytes(await download)).toString('utf8');
    assert.match(csv, /"Ignorado \(repetido\)"/); assert.match(csv, /"Importado"/); assert.match(csv, /"Clientes";"3"/);
    assert.equal(run.assets.filter(asset => asset.includes('xlsx.full')).length, 1, 'loader compartilha a biblioteca');
    await page.locator('#recebModal [data-close]').last().click();
    for (const file of ['financeiro.bundle.css', 'financeiro-recebimentos.css', 'financeiro-design-system.css', 'financeiro-recebimentos-history-fit.css']) {
      await page.addStyleTag({ path: path.join(root, file) });
    }
    for (const file of ['financeiro-recebimentos.js', 'financeiro-recebimentos-client-actions.js']) {
      await page.addScriptTag({ path: path.join(root, file) });
    }
    await page.evaluate(() => IntegralReceivables.render());
    await page.locator('[data-open="m1"]').click();
    await page.getByRole('button', { name: 'Ver histórico', exact: true }).last().click();
    await page.locator('#recebHistoryModal .receb-history-table tbody tr').first().waitFor();
    assert.equal(await page.locator('#recebHistoryModal .receb-history-table tbody tr').count(), 2);
    const mobile = await page.locator('#recebHistoryModal .receb-history-table td').first().evaluate(cell => ({
      font: parseFloat(getComputedStyle(cell).fontSize), display: getComputedStyle(cell).display,
      clipping: getComputedStyle(cell).textOverflow
    }));
    assert.ok(mobile.font >= 13 && mobile.display === 'grid' && mobile.clipping !== 'ellipsis', JSON.stringify(mobile));
    const valueBounds = await page.locator('#recebHistoryModal .receb-history-table tbody tr').first().locator('td').evaluateAll(cells => cells.map(cell => {
      const range = document.createRange(); range.selectNodeContents(cell);
      const value = range.getBoundingClientRect(), modal = cell.closest('.modal').getBoundingClientRect();
      return { text: cell.textContent.trim(), left: value.left, right: value.right, modalLeft: modal.left, modalRight: modal.right };
    }));
    assert.ok(valueBounds.every(value => value.left >= value.modalLeft && value.right <= value.modalRight), 'Valores devem caber no modal: ' + JSON.stringify(valueBounds));
    if (process.env.FINANCEIRO_QA_DIR) {
      await fs.mkdir(process.env.FINANCEIRO_QA_DIR, { recursive: true });
      await page.screenshot({ path: path.join(process.env.FINANCEIRO_QA_DIR, 'historico-mobile.png'), fullPage: true });
    }
    assert.deepEqual(run.external, []); assert.deepEqual(run.errors, []);
    await run.context.close();
    console.log('PASS entrada ativa por prefixos, XLSX sob demanda, prévia sem escrita, confirmação, Escape pendente, CSV por linha e histórico mobile dos dados importados');

    const dre = await fixture(browser);
    await dre.page.evaluate(() => {
      window.view = 'dre'; window.planning = () => {};
      window.db = { planRevenues: [], planExpenses: [
        { id: 'active', origin: 'Previsão ativa sintética', start: '2026-12-15', total: 100, installments: 1, active: true },
        { id: 'inactive', origin: 'Previsão inativa sintética', start: '2026-12-15', total: 900, installments: 1, active: false }
      ], hrPeople: [], accountMasters: [], accountPayments: [], erpPlannedRevenues: [],
      dreMonthSourcePrev: { '2026-12': 'sistema' }, lastErpFinancialSync: '2026-12-02T12:00:00.000Z' };
      window.IntegralFinanceCashflowEditor = { allRows: () => [] };
    });
    for (const file of ['financeiro-planning-analysis.js', 'financeiro-planning-canonical.js', 'financeiro-dre.js']) {
      await dre.page.addScriptTag({ path: path.join(root, file) });
    }
    await dre.page.evaluate(() => IntegralDRE.render());
    await dre.page.locator('#dreYear').selectOption('2026');
    assert.equal(dre.assets.filter(asset => asset.includes('xlsx.full')).length, 0);
    const saved = dre.page.waitForEvent('download');
    await dre.page.locator('#dreExport').click();
    const exported = await saved;
    assert.equal(exported.suggestedFilename(), 'DRE_Integral_2026.xlsx');
    const wb = XLSX.read(await bytes(exported), { type: 'buffer' });
    assert.ok(wb.SheetNames.includes('Critérios e fontes'));
    const info = XLSX.utils.sheet_to_json(wb.Sheets['Critérios e fontes'], { header: 1 });
    assert.ok(info.some(row => row[0] === 'Gerado em (UTC)' && /T/.test(row[1])));
    assert.ok(info.some(row => row[0] === 'Última sincronização ERP registrada' && row[1] === '2026-12-02T12:00:00.000Z'));
    assert.ok(info.some(row => row[0] === '2026-12' && row[2] === 'Sistema — Planejamento'));
    const detail = XLSX.utils.sheet_to_json(wb.Sheets['Lançamentos'], { header: 1 });
    assert.ok(detail.some(row => String(row[3]).includes('Previsão ativa sintética')));
    assert.ok(!detail.some(row => String(row[3]).includes('Previsão inativa sintética')));
    assert.equal(dre.assets.filter(asset => asset.includes('xlsx.full')).length, 1);
    assert.deepEqual(dre.external, []); assert.deepEqual(dre.errors, []);
    await dre.context.close();
    console.log('PASS DRE -> exportação XLSX real com critérios/fontes/data e exclusão de previsões inativas');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
