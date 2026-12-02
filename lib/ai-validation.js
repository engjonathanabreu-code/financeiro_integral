const { aiError, invalidResponse } = require('./ai-provider');

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value, max = 2000) => typeof value === 'string' && value.length <= max;
const finite = value => typeof value === 'number' && Number.isFinite(value);
const nonnegative = value => finite(value) && value >= 0;
const confidence = value => Number.isInteger(value) && value >= 0 && value <= 100;

function validDate(value, optional = true) {
  if (optional && value === '') return true;
  if (!text(value, 10) || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validContextDate(value) {
  return validDate(value) || (text(value, 40) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)
    && validDate(value.slice(0, 10), false) && Number.isFinite(new Date(value).getTime()));
}

function input(condition) {
  if (!condition) throw aiError(400, 'INVALID_REQUEST', 'Os dados enviados para análise são inválidos ou excedem os limites. Revise e tente novamente.');
}
function output(condition) { if (!condition) throw invalidResponse(); }

// Reject oversized/untyped context before a document download or quota reservation.
function validateInput(body, kind) {
  input(record(body));
  const limits = { fileName: 255, sector: 160, context: 80 };
  for (const [key, max] of Object.entries(limits)) {
    if (body[key] !== undefined) input(text(body[key], max));
  }
  if (kind === 'receivables' && body.mode !== undefined) input(['clients', 'payments'].includes(body.mode));
  if (kind === 'receipt' || kind === 'account') {
    const rows = body[kind === 'receipt' ? 'candidates' : 'accounts'] ?? [];
    // Existing screens send their directory/history; provider context is still capped by each route.
    input(Array.isArray(rows) && rows.length <= 10000);
    for (const row of rows) {
      input(record(row));
      for (const key of ['id', 'name', 'supplier', 'registration', 'category', 'sector', 'description', 'source']) {
        if (row[key] !== undefined) input((typeof row[key] === 'number' && Number.isFinite(row[key])) || text(row[key], key === 'description' ? 2000 : 255));
      }
      if (row.date !== undefined) input(validContextDate(row.date));
      if (row.value !== undefined) input((typeof row.value === 'number' || typeof row.value === 'string') && String(row.value).trim() !== '' && finite(Number(row.value)));
    }
  }
  if (kind === 'classify') {
    input(Array.isArray(body.rows) && body.rows.length > 0 && body.rows.length <= 250);
    if (body.natures !== undefined) input(Array.isArray(body.natures) && body.natures.length <= 80 && body.natures.every(n => text(n, 160) && n.trim()));
    for (const row of body.rows) {
      input(record(row));
      if (row.date !== undefined) input(validDate(row.date));
      if (row.value !== undefined) input((typeof row.value === 'number' || typeof row.value === 'string') && String(row.value).trim() !== '' && finite(Number(row.value)));
      if (row.description !== undefined) input(text(row.description, 2000));
      if (row.reference !== undefined) input(text(row.reference, 255));
      if (row.direction !== undefined) input(['Entrada', 'Saída'].includes(row.direction));
    }
  }
}

function validateClassifications(value, count, natures) {
  output(Array.isArray(value) && value.length <= count);
  const seen = new Set();
  for (const row of value) {
    output(record(row) && Number.isInteger(row.index) && row.index >= 0 && row.index < count && !seen.has(row.index));
    output(natures.includes(row.nature) && confidence(row.confidence) && text(row.normalized_description) && text(row.reason, 4000));
    seen.add(row.index);
  }
  return value;
}

function validateReceipt(value, candidates) {
  output(record(value) && nonnegative(value.value) && validDate(value.date) && confidence(value.confidence));
  output(['expense_type', 'origin', 'description', 'notes'].every(k => text(value[k], 4000)));
  if (value.duplicate !== null) {
    output(record(value.duplicate) && text(value.duplicate.id, 255) && candidates.some(c => String(c.id) === value.duplicate.id));
    output(text(value.duplicate.label) && text(value.duplicate.reason, 4000));
  }
  return value;
}

function validateAccount(value, accounts) {
  const account = value.account;
  output(record(account) && text(account.matchedAccountId, 255) && (!account.matchedAccountId || accounts.some(a => String(a.id) === account.matchedAccountId)));
  output(['name', 'supplier', 'registration', 'category', 'sector', 'paymentMethod', 'notes'].every(k => text(account[k], 4000)));
  output(['Mensal', 'Bimestral', 'Trimestral', 'Semestral', 'Anual', 'Eventual', 'Não identificada'].includes(account.recurrence) && confidence(account.confidence));
  output(Array.isArray(value.payments) && value.payments.length > 0 && value.payments.length <= 500);
  for (const payment of value.payments) {
    output(record(payment) && nonnegative(payment.value) && validDate(payment.dueDate));
    output(text(payment.competence, 7) && (payment.competence === '' || /^\d{4}-(0[1-9]|1[0-2])$/.test(payment.competence)));
    output(text(payment.paymentCode, 500) && text(payment.notes, 4000));
  }
  return value;
}

function validateEntries(entries) {
  output(Array.isArray(entries) && entries.length <= 500);
  for (const entry of entries) {
    output(record(entry));
    for (const key of ['vencimento', 'pagamento']) output(validDate(entry[key] ?? ''));
    for (const key of ['valor_nominal', 'valor_liquidado']) output(entry[key] === undefined || nonnegative(entry[key]));
    output(entry.desconto === undefined || entry.desconto === null || nonnegative(entry.desconto));
    for (const key of ['pagador', 'cpf_cnpj', 'documento', 'nosso_numero', 'linha_digitavel']) output(entry[key] === undefined || text(entry[key], 2000));
  }
  return entries;
}

function validateClients(clients) {
  output(Array.isArray(clients) && clients.length <= 500);
  for (const client of clients) {
    output(record(client) && ['municipio', 'uf', 'nome', 'cpf_cnpj', 'codigo'].every(k => text(client[k], 1000)));
    output(['valor_global', 'valor_entrada', 'valor_parcela'].every(k => nonnegative(client[k])));
    output(Number.isInteger(client.numero_parcelas) && client.numero_parcelas >= 0 && client.numero_parcelas <= 10000);
    output(Number.isInteger(client.dia_vencimento) && client.dia_vencimento >= 0 && client.dia_vencimento <= 31 && validDate(client.primeiro_vencimento));
  }
  return clients;
}

module.exports = { validateInput, validateClassifications, validateReceipt, validateAccount, validateEntries, validateClients, validDate };
