const { requestERP } = require('./auth');
const { assertActive } = require('./request-context');

async function reserveAIQuota(req, res, route, { agent = false } = {}) {
  assertActive();
  let status = 503;
  let error = 'AI_QUOTA_UNAVAILABLE';
  let details = 'Não foi possível confirmar a cota de IA. Tente novamente.';
  try {
    const response = await requestERP('/rest/v1/rpc/financeiro_reservar_cota_ia', req.headers.authorization, {
      method: 'POST',
      body: JSON.stringify({ p_rota: route }),
    });
    if (response.ok) {
      const allowed = await response.json();
      if (allowed === true) return true;
      if (allowed === false) {
        status = 429;
        error = 'AI_QUOTA_EXCEEDED';
        details = 'Limite diário de IA atingido para esta função. A cota renova à meia-noite de Brasília.';
      }
    } else if (response.status === 429) {
      status = 429; error = 'AI_QUOTA_EXCEEDED'; details = 'Limite de IA atingido para esta função. Tente novamente após a renovação da cota.';
    } else if ([401, 403].includes(response.status)) {
      status = response.status;
      error = 'AI_QUOTA_FORBIDDEN';
      details = 'Sua sessão não está autorizada para esta função de IA. Confira o acesso ou entre novamente.';
    }
  } catch {
    // Sem confirmação da reserva, a solicitação termina antes de usar o provedor.
  }
  assertActive();
  if(!res.destroyed&&!res.writableEnded)res.status(status).json(agent ? { erro: details, codigo: error } : { ok: false, error, details });
  return false;
}

// This route keeps the Integração quota/RPC; it must not consume the Financeiro quota.
async function reserveIntegrationAIQuota(req, res) {
  let status = 503, error = 'AI_QUOTA_UNAVAILABLE';
  let message = 'Não foi possível confirmar a cota de análises. Tente novamente.';
  try {
    assertActive();
    const response = await requestERP('/rest/v1/rpc/integracao_financeiro_reservar_ia', req.headers.authorization, { method: 'POST', body: '{}' });
    if (response.ok) {
      const allowed = await response.json();
      if (allowed === true) return true;
      if (allowed === false) status = 429;
    } else if ([401, 403].includes(response.status)) {
      status = response.status; error = 'AI_QUOTA_FORBIDDEN';
      message = 'Sua sessão não está autorizada para esta análise. Confira o acesso ou entre novamente.';
    } else if (response.status === 429) status = 429;
    else if (response.status === 400) {
      // Older deployments signal their daily limit as an explicit SQL exception.
      const details = await response.json();
      if (details?.code === 'P0001' && /limite.{0,50}(?:di[aá]ri|an[aá]lis|\bia\b)/i.test(String(details.message))) status = 429;
    }
  } catch { /* fail closed; no provider request without an explicit successful reserve */ }
  assertActive();
  if (status === 429) {
    error = 'AI_QUOTA_EXCEEDED'; message = 'Limite diário de análises atingido. Tente novamente após a renovação da cota.';
  }
  if (!res.destroyed && !res.writableEnded) res.status(status).json({ message, error });
  return false;
}

module.exports = { reserveAIQuota, reserveIntegrationAIQuota };
