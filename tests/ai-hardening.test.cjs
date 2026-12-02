const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { setImmediate: nextTurn } = require('node:timers/promises');
const classify = require('../api/ai-classify');
const receipt = require('../api/ai-receipt');
const account = require('../api/ai-account');
const integration = require('../api/integracao-financeiro-ia');
const agent = require('../api/agente-financeiro');
const { validDate, validateClients } = require('../lib/ai-validation');

const pdf = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\nfixture').toString('base64');
const period = { start: '2026-11-01', end: '2026-11-02' };
const classification = { index: 0, nature: 'Tributos', normalized_description: 'DARF', confidence: 95, reason: 'Descrição explícita' };
function response() {
  return Object.assign(new EventEmitter(), {
    statusCode: 200, headers: {}, chunks: [], writableEnded: false, destroyed: false,
    setHeader(key, value) { this.headers[key] = value; },
    status(status) { this.statusCode = status; return this; },
    json(body) { assert.equal(this.destroyed, false); this.body = body; this.writableEnded = true; return this; },
    write(chunk) { assert.equal(this.destroyed, false); this.chunks.push(JSON.parse(chunk)); },
    end() { assert.equal(this.destroyed, false); this.writableEnded = true; }
  });
}
function request(body) {
  return Object.assign(new EventEmitter(), { method: 'POST', complete: true, headers: { authorization: 'Bearer fixture-private-token' }, body });
}
function fixture(t) {
  const key = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'fixture-private-key';
  agent._test.cache.clear();
  t.after(() => { agent._test.cache.clear(); if (key === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = key; });
  const f = { providerCalls: 0, quotaCalls: [], logs: [],
    output: { classifications: [classification] }, quota: () => Response.json(true) };
  f.provider = () => Response.json({ status: 'completed', output_text: JSON.stringify(f.output) });
  t.mock.method(console, 'info', line => f.logs.push(JSON.parse(line)));
  t.mock.method(global, 'fetch', async (input, options) => {
    const url = new URL(input);
    if (url.hostname === 'api.openai.com') { f.providerCalls++; return f.provider(options); }
    if (url.pathname === '/auth/v1/user') return Response.json({ id: 'fixture-actor' });
    if (url.pathname === '/rest/v1/profiles') return Response.json([{ id: 'fixture-actor', tipo: 'Administrador', ativo: true }]);
    if (url.pathname.includes('reservar_cota_ia') || url.pathname.endsWith('integracao_financeiro_reservar_ia')) { f.quotaCalls.push(url.pathname); return f.quota(); }
    if (url.pathname.endsWith('financeiro_consultor_base')) return Response.json({ cashflow: [] });
    if (url.pathname.endsWith('fin_receb_parcelas')) return Response.json([]);
    throw new Error('Unexpected isolated fixture URL');
  });
  return f;
}
async function call(handler, body) { const res = response(); await handler(request(body), res); return res; }

test('classifications reject invalid/duplicate indexes, unknown natures and nonfinite output; valid rows stay review-only', async t => {
  const f = fixture(t);
  for (const rows of [
    [{ ...classification, index: 999 }], [{ ...classification, index: -1 }],
    [classification, classification], [{ ...classification, nature: 'Inventada' }],
    [{ ...classification, confidence: 101 }]
  ]) {
    f.output = { classifications: rows };
    const res = await call(classify, { rows: [{ description: 'DARF', value: 1 }], natures: ['Tributos'] });
    assert.equal(res.statusCode, 502); assert.equal(res.body.error, 'AI_INVALID_RESPONSE');
  }
  f.output = { classifications: [classification] };
  const res = await call(classify, { rows: [{ description: 'DARF', value: 1 }], natures: ['Tributos'] });
  assert.equal(res.statusCode, 200); assert.equal(res.body.reviewRequired, true);
});

test('input validation stops malformed/oversized context before file download, quota or provider', async t => {
  const f = fixture(t);
  for (const [handler, body] of [
    [receipt, { image: pdf, fileName: 'a'.repeat(256) }],
    [receipt, { fileUrl: 'https://forbidden.invalid/document', candidates: [null] }],
    [account, { image: pdf, accounts: [{ sector: 'x'.repeat(256) }] }],
    [classify, { rows: [{ value: Infinity }] }],
    [classify, { rows: [{ value: {}, date: '2026-02-30' }] }],
    [classify, { rows: [null] }],
    [classify, { rows: [{}], natures: ['a'.repeat(161)] }]
  ]) assert.equal((await call(handler, body)).statusCode, 400);
  assert.deepEqual(f.quotaCalls, []); assert.equal(f.providerCalls, 0);
});

test('receipt rejects impossible dates, negative values and duplicate IDs absent from candidates', async t => {
  const f = fixture(t);
  const valid = { value: 10, date: '2026-11-01', expense_type: 'Material', origin: 'Loja', description: 'Material', confidence: 90, duplicate: null, notes: '' };
  for (const patch of [{ date: '2026-02-31' }, { value: -1 }, { value: null }, { duplicate: { id: 'unknown', label: 'x', reason: 'x' } }]) {
    f.output = { ...valid, ...patch }; assert.equal((await call(receipt, { image: pdf })).statusCode, 502);
  }
  f.output = { ...valid, duplicate: { id: '1', label: 'Material', reason: 'Coincidência' } };
  const res = await call(receipt, { image: pdf, candidates: [{ id: 1, date: '2026-11-01', value: 10 }] });
  assert.equal(res.statusCode, 200); assert.equal(res.body.reviewRequired, true);
});

test('existing large directories and paidAt timestamps remain compatible with capped provider context', async t => {
  const f = fixture(t);
  f.output = { value: 10, date: '2026-11-01', expense_type: 'Material', origin: 'Loja', description: '', confidence: 90, duplicate: null, notes: '' };
  const candidates = Array.from({ length: 400 }, (_, id) => ({ id, date: '2026-11-01T13:20:00.000Z', value: 10 }));
  assert.equal((await call(receipt, { image: pdf, candidates })).statusCode, 200);
  assert.equal(f.providerCalls, 1);
});

test('account validates linked ID and payment dates/values without inferring missing information', async t => {
  const f = fixture(t);
  const valid = { account: { matchedAccountId: '', name: 'Conta', supplier: '', registration: '', category: '', sector: '', recurrence: 'Não identificada', paymentMethod: '', confidence: 50, notes: '' }, payments: [{ value: 0, dueDate: '', paymentCode: '', competence: '', notes: '' }] };
  for (const candidate of [
    { ...valid, account: { ...valid.account, matchedAccountId: 'missing' } },
    { ...valid, payments: [{ ...valid.payments[0], dueDate: '2026-04-31' }] },
    { ...valid, payments: [{ ...valid.payments[0], value: -1 }] }
  ]) { f.output = candidate; assert.equal((await call(account, { image: pdf })).statusCode, 502); }
  f.output = valid; const res = await call(account, { image: pdf });
  assert.equal(res.statusCode, 200); assert.equal(res.body.account.matchedAccountId, ''); assert.equal(res.body.reviewRequired, true);
});

test('real calendar dates and client numeric bounds preserve blanks for unknown values', () => {
  assert.equal(validDate('2024-02-29'), true); assert.equal(validDate('2026-02-29'), false); assert.equal(validDate(''), true);
  const client = { municipio: '', uf: '', nome: 'Cliente', cpf_cnpj: '', codigo: '', valor_global: 0, valor_entrada: 0, numero_parcelas: 0, valor_parcela: 0, primeiro_vencimento: '', dia_vencimento: 0 };
  assert.deepEqual(validateClients([client]), [client]);
  for (const patch of [{ dia_vencimento: 32 }, { valor_global: Infinity }, { primeiro_vencimento: '2026-02-30' }, { numero_parcelas: 1.5 }]) assert.throws(() => validateClients([{ ...client, ...patch }]), error => error.code === 'AI_INVALID_RESPONSE');
});

test('Integração preserves its own quota RPC and distinguishes daily limit, service, auth and malformed reservations', async t => {
  const f = fixture(t); f.output = { entries: [] };
  const body = { file: pdf, modo: 'pagamentos' };
  for (const [quota, status, error] of [
    [() => Response.json(false), 429, 'AI_QUOTA_EXCEEDED'],
    [() => Response.json({}, { status: 503 }), 503, 'AI_QUOTA_UNAVAILABLE'],
    [() => Response.json({}, { status: 401 }), 401, 'AI_QUOTA_FORBIDDEN'],
    [() => Response.json({}, { status: 403 }), 403, 'AI_QUOTA_FORBIDDEN'],
    [() => Response.json({}, { status: 429 }), 429, 'AI_QUOTA_EXCEEDED'],
    [() => Response.json({ code: 'P0001', message: 'Limite diário de análises atingido.' }, { status: 400 }), 429, 'AI_QUOTA_EXCEEDED'],
    [() => Response.json({ code: 'P0001', message: 'Outra falha privada.' }, { status: 400 }), 503, 'AI_QUOTA_UNAVAILABLE'],
    [() => Response.json({ allowed: true }), 503, 'AI_QUOTA_UNAVAILABLE'],
    [() => { throw new Error('private network message'); }, 503, 'AI_QUOTA_UNAVAILABLE']
  ]) { f.quota = quota; const res = await call(integration, body); assert.equal(res.statusCode, status); assert.equal(res.body.error, error); assert.equal(f.providerCalls, 0); }
  f.quota = () => Response.json(true);
  assert.equal((await call(integration, body)).statusCode, 200); assert.equal(f.providerCalls, 1);
  assert.ok(f.quotaCalls.every(route => route.endsWith('integracao_financeiro_reservar_ia')));
});

test('diagnostic contains only generated correlation ID, static route, duration, status and category', async t => {
  const f = fixture(t);
  f.provider = () => Response.json({ error: { message: 'private provider error' } }, { status: 429 });
  const res = await call(classify, { rows: [{ description: 'private financial description', value: 1 }] });
  assert.equal(res.statusCode, 503);
  const log = f.logs.at(-1);
  assert.deepEqual(Object.keys(log).sort(), ['event', 'requestId', 'route', 'durationMs', 'status', 'category'].sort());
  assert.match(log.requestId, /^[0-9a-f-]{36}$/); assert.equal(log.requestId, res.headers['X-Request-ID']);
  assert.equal(log.category, 'PROVIDER_RATE_LIMIT'); assert.equal(log.route, 'ai-classify'); assert.ok(log.durationMs >= 0);
  assert.doesNotMatch(JSON.stringify(f.logs), /private|Bearer|authorization|supabase|openai\.com|description/);
});

test('already aborted or ended requests return without network, writes or rejected promises', async t => {
  const f = fixture(t); const controller = new AbortController(); controller.abort();
  const req = request({ ...period, question: 'Resumo', stream: true }); req.signal = controller.signal;
  const res = response(); await agent(req, res);
  assert.equal(f.providerCalls, 0); assert.equal(f.quotaCalls.length, 0); assert.equal(res.body, undefined); assert.deepEqual(res.chunks, []);
  assert.equal(req.listenerCount('aborted'), 0); assert.equal(res.listenerCount('close'), 0);
  const ended = response(); ended.writableEnded = true;
  await agent(request({ ...period, question: 'Resumo', stream: true }), ended);
  assert.equal(ended.body, undefined); assert.deepEqual(ended.chunks, []); assert.equal(ended.listenerCount('close'), 0);
});

test('normal request close after completed body does not cancel provider or a successful stream', async t => {
  const f = fixture(t); const req = request({ rows: [{ value: 1 }] }); const res = response();
  f.provider = options => { req.emit('close'); assert.equal(options.signal.aborted, false); return Response.json({ status: 'completed', output_text: JSON.stringify(f.output) }); };
  await classify(req, res); assert.equal(res.statusCode, 200); assert.equal(res.body.ok, true);
  assert.equal(req.listenerCount('close'), 0); assert.equal(res.listenerCount('close'), 0);
});

test('disconnect before provider headers aborts upstream, preserves quota count and suppresses writes', async t => {
  const f = fixture(t); let upstream;
  f.provider = options => new Promise((_resolve, reject) => { upstream = options.signal; upstream.addEventListener('abort', () => reject(upstream.reason), { once: true }); });
  const req = request({ rows: [{ value: 1 }] }); const res = response(); const pending = classify(req, res);
  while (!upstream) await nextTurn();
  res.destroyed = true; res.emit('close'); await pending;
  assert.equal(upstream.aborted, true); assert.equal(res.body, undefined); assert.equal(f.quotaCalls.length, 1);
  assert.equal(f.logs.at(-1).category, 'REQUEST_CANCELLED'); assert.equal(f.logs.at(-1).status, 499);
  assert.equal(req.listenerCount('close'), 0); assert.equal(res.listenerCount('close'), 0);
});

test('browser abort signal interrupts a provider JSON body without writing a false error response', async t => {
  const f = fixture(t); const controller = new AbortController(); let upstream;
  f.provider = options => {
    upstream = options.signal;
    return { ok: true, json: () => new Promise((_resolve, reject) => upstream.addEventListener('abort', () => reject(upstream.reason), { once: true })) };
  };
  const req = request({ rows: [{ value: 1 }] }); req.signal = controller.signal;
  const res = response(); const pending = classify(req, res);
  while (!upstream) await nextTurn();
  controller.abort(); await pending;
  assert.equal(upstream.aborted, true); assert.equal(res.body, undefined); assert.equal(f.quotaCalls.length, 1);
  assert.equal(f.logs.at(-1).category, 'REQUEST_CANCELLED'); assert.equal(f.logs.at(-1).status, 499);
});

test('disconnect during streaming cancels and releases upstream reader without accepting partial output', async t => {
  const f = fixture(t); let cancelled = false, providerStream;
  f.provider = () => {
    providerStream = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('data: {"type":"response.output_text.delta","delta":"Parcial"}\n\n')); }, cancel() { cancelled = true; } });
    return { ok: true, body: providerStream };
  };
  const req = request({ ...period, question: 'Resumo', stream: true }); const res = response(); const pending = agent(req, res);
  while (!res.chunks.some(chunk => chunk.type === 'delta')) await nextTurn();
  res.destroyed = true; res.emit('close'); await pending;
  assert.equal(cancelled, true); assert.equal(providerStream.locked, false); assert.equal(res.chunks.some(chunk => chunk.type === 'done'), false);
  assert.equal(f.quotaCalls.length, 1); assert.equal(f.logs.at(-1).status, 499); assert.equal(res.listenerCount('close'), 0);
});

test('stream errors before and during reading end with sanitized error and release readers', async t => {
  const f = fixture(t);
  for (const duringRead of [false, true]) {
    let stream;
    f.provider = () => {
      if (!duringRead) throw new Error('private upstream failure');
      stream = new ReadableStream({ pull(controller) { controller.error(new Error('private reader failure')); } });
      return { ok: true, body: stream };
    };
    const res = await call(agent, { ...period, question: 'Resumo', stream: true });
    assert.equal(res.writableEnded, true); assert.equal(res.chunks.at(-1).type, 'error');
    assert.doesNotMatch(JSON.stringify(res.chunks), /private/); if (stream) assert.equal(stream.locked, false);
  }
});

test('stream with no key returns available indicators without reserving or contacting provider', async t => {
  const f = fixture(t); delete process.env.OPENAI_API_KEY;
  const res = await call(agent, { ...period, question: 'Resumo', stream: true });
  assert.equal(res.body.modo, 'indicadores'); assert.equal(f.providerCalls, 0); assert.deepEqual(f.quotaCalls, []);
});
