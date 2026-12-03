const test = require('node:test');
const assert = require('node:assert/strict');
const { analyze, scheduled, forModel } = require('../lib/financial-consultant');
const shared = require('../public/financeiro-dre-shared');
const handler = require('../api/agente-financeiro');

const period = { start: '2026-12-01', end: '2026-12-31' };
const today = '2026-12-03';
const data = {
  cashflow: [{ id: 'cash', date: '2026-12-02', direction: 'Entrada', value: 2 }],
  planRevenues: [
    { id: 'active-revenue', active: true, origin: 'Contrato ativo', start: '2026-12-01', total: 100.01, entry: 10, installments: 3 },
    { id: 'legacy-revenue', origin: 'Contrato legado', start: '2026-12-01', total: 0.03, installments: 2 },
    { id: 'inactive-revenue', active: false, origin: 'Contrato inativo', start: '2026-12-01', total: 9000, entry: 1000, installments: 2 }
  ],
  planExpenses: [
    { id: 'active-expense', active: true, name: 'Despesa ativa', start: '2026-12-01', total: 100.01, installments: 3 },
    { id: 'legacy-expense', name: 'Despesa legada', start: '2026-12-01', total: 0.03, installments: 2 },
    { id: 'inactive-expense', active: false, name: 'Despesa inativa', start: '2026-12-01', total: 8000, installments: 2 }
  ],
  accountPayments: [{ id: 'account', active: true, due: '2026-12-10', value: 7, status: 'Pendente' }],
  erpPlannedRevenues: [{ id: 'erp', active: true, dueDate: '2026-12-05', remaining: 13, status: 'Pendente' }]
};
const parcels = [{ id: 'parcel', ativo: true, vencimento: '2026-12-11', status: 'Pendente', valor_previsto: 11, valor_liquidado: 0 }];

test('inactive manual revenues and expenses generate no entry or installment without mutating their source', () => {
  for (const [record, direction] of [[data.planRevenues[2], 'Entrada'], [data.planExpenses[2], 'Saída']]) {
    const before = structuredClone(record);
    assert.deepEqual(scheduled(record, direction), []);
    assert.deepEqual(record, before);
  }
});

test('active and legacy schedules retain their dates, directions, origins and exact cent allocation', () => {
  const revenue = { origin: 'Contrato', start: '2026-12-15', total: 100.01, entry: 10, installments: 3, cadence: 'Trimestral' };
  const expectedRevenue = [
    { date: '2026-12-15', direction: 'Entrada', value: 10, origin: 'Contrato' },
    { date: '2027-03-01', direction: 'Entrada', value: 30.01, origin: 'Contrato' },
    { date: '2027-06-01', direction: 'Entrada', value: 30, origin: 'Contrato' },
    { date: '2027-09-01', direction: 'Entrada', value: 30, origin: 'Contrato' }
  ];
  const expense = { name: 'Despesa', start: '2026-12-15', total: 100, entry: 99, installments: 3, cadence: 'Personalizado', interval: 2 };
  const expectedExpense = [
    { date: '2026-12-01', direction: 'Saída', value: 33.34, origin: 'Despesa' },
    { date: '2027-02-01', direction: 'Saída', value: 33.33, origin: 'Despesa' },
    { date: '2027-04-01', direction: 'Saída', value: 33.33, origin: 'Despesa' }
  ];
  for (const active of [undefined, true]) {
    const revenueInput = { ...revenue, ...(active === undefined ? {} : { active }) };
    const expenseInput = { ...expense, ...(active === undefined ? {} : { active }) };
    assert.deepEqual(scheduled(revenueInput, 'Entrada'), expectedRevenue);
    assert.deepEqual(scheduled(expenseInput, 'Saída'), expectedExpense);
    assert.equal(shared.sumMoney(scheduled(revenueInput, 'Entrada')), 100.01);
    assert.equal(shared.sumMoney(scheduled(expenseInput, 'Saída')), 100);
  }
});

test('consultant period and monthly series exclude inactive plans while keeping other sources separate', () => {
  const input = structuredClone(data), before = structuredClone(input);
  const actual = analyze(input, parcels, period, today);
  assert.deepEqual(actual.projecao, {
    planejamento_manual: { entradas: 10.02, saidas: 33.36 },
    contas_abertas_periodo: 7, parcelas_a_receber_periodo: 11, entradas_erp_sincronizadas: 13
  });
  assert.deepEqual(actual.series.planejado_mensal, [
    { mes: '2026-12', entradas: 10.02, saidas: 33.36 },
    { mes: '2027-01', entradas: 30.02, saidas: 33.35 },
    { mes: '2027-02', entradas: 30, saidas: 33.33 },
    { mes: '2027-03', entradas: 30, saidas: 0 },
    { mes: '2027-04', entradas: 0, saidas: 0 },
    { mes: '2027-05', entradas: 0, saidas: 0 }
  ]);
  assert.equal(shared.sumMoney(actual.series.planejado_mensal.map(row => ({ value: row.entradas }))), 100.04);
  assert.equal(shared.sumMoney(actual.series.planejado_mensal.map(row => ({ value: row.saidas }))), 100.04);
  assert.equal(actual.observado.fluxo_caixa.entradas, 2);
  const filtered = { ...data, planRevenues: data.planRevenues.slice(0, 2), planExpenses: data.planExpenses.slice(0, 2) };
  const expected = analyze(filtered, parcels, period, today);
  expected.gerado_em = actual.gerado_em;
  assert.deepEqual(actual, expected, 'inactive rows affect neither projections nor realized metrics, sources and limitations');
  assert.deepEqual(forModel(actual).projecao, actual.projecao);
  assert.deepEqual(input, before);
});

test('indicators API exposes the corrected projection with fully mocked authorized reads and no provider/quota call', async t => {
  handler._test.cache.clear(); t.after(() => handler._test.cache.clear());
  const calls = [];
  t.mock.method(global, 'fetch', async input => {
    const url = new URL(input); calls.push(url.pathname);
    if (url.pathname === '/auth/v1/user') return Response.json({ id: 'fixture-admin' });
    if (url.pathname === '/rest/v1/profiles') return Response.json([{ id: 'fixture-admin', ativo: true, tipo: 'Administrador' }]);
    if (url.pathname === '/rest/v1/rpc/financeiro_consultor_base') return Response.json(data);
    if (url.pathname === '/rest/v1/fin_receb_parcelas') return Response.json([]);
    throw Error('Unexpected real transport/provider/write blocked by fixture');
  });
  t.mock.method(console, 'info', () => {});
  const response = { statusCode: 200, setHeader() {}, status(value) { this.statusCode = value; return this; }, json(value) { this.body = value; return this; } };
  await handler({ method: 'POST', headers: { authorization: 'Bearer fixture-only' }, body: { ...period, mode: 'indicadores', refresh: true } }, response);
  assert.equal(response.statusCode, 200); assert.equal(response.body.modo, 'indicadores');
  assert.deepEqual(response.body.base.projecao.planejamento_manual, { entradas: 10.02, saidas: 33.36 });
  assert.equal(response.body.base.series.planejado_mensal[0].entradas, 10.02);
  assert.equal(response.body.base.series.planejado_mensal[0].saidas, 33.36);
  assert.ok(calls.every(route => ['/auth/v1/user', '/rest/v1/profiles', '/rest/v1/rpc/financeiro_consultor_base', '/rest/v1/fin_receb_parcelas'].includes(route)));
});
