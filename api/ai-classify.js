const { reserveAIQuota } = require('../lib/ai-quota');
const { providerData, parseOutput, sendError, noKey } = require('../lib/ai-provider');
const {requireProfile}=require('../lib/auth');
const { withRequest } = require('../lib/request-context');
const { validateInput, validateClassifications } = require('../lib/ai-validation');
module.exports = withRequest(async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });
  if(!await requireProfile(req,res,'financeiro'))return;
  if(!process.env.OPENAI_API_KEY)return sendError(res,noKey());

  try {
    validateInput(req.body || {}, 'classify');
    const { rows = [], natures = [] } = req.body || {};
    if (!Array.isArray(rows) || !rows.length) return res.status(400).json({ ok: false, error: 'ROWS_REQUIRED' });
    if (rows.length > 250) return res.status(400).json({ ok: false, error: 'TOO_MANY_ROWS' });

    const allowedNatures = Array.isArray(natures) && natures.length
      ? natures.map(String).filter(Boolean).slice(0, 80)
      : ['Despesa fixa','Despesa variável','Folha e encargos','Retirada e distribuição aos sócios','Tributos','Tarifas bancárias','Receita parcelada de clientes','Receita de contratos públicos','Receita avulsa de contratos privados','Outras receitas'];

    const cleanRows = rows.map((r = {}, i) => ({
      index: i,
      date: String(r?.date || ''),
      description: String(r?.description || '').slice(0, 300),
      reference: String(r?.reference || '').slice(0, 120),
      value: Number(r?.value || 0),
      direction: r?.direction === 'Entrada' ? 'Entrada' : 'Saída'
    }));

    const schema = {
      type: 'object',
      additionalProperties: false,
      properties: {
        classifications: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              index: { type: 'integer' },
              nature: { type: 'string', enum: allowedNatures },
              normalized_description: { type: 'string' },
              confidence: { type: 'integer', minimum: 0, maximum: 100 },
              reason: { type: 'string' }
            },
            required: ['index','nature','normalized_description','confidence','reason']
          }
        }
      },
      required: ['classifications']
    };

    const prompt = [
      'Você é o agente financeiro interno da Integral Soluções em Engenharia.',
      'Classifique movimentações bancárias brasileiras usando SOMENTE as naturezas fornecidas.',
      'Regras importantes:',
      '- Créditos de MUNICIPIO, PREFEITURA, FUNDO MUNICIPAL ou CAMARA MUNICIPAL tendem a Receita de contratos públicos.',
      '- Créditos de cobrança, boleto, bolepix ou liquidação de cobrança tendem a Receita parcelada de clientes.',
      '- DARF, DAS, SIMPLES, FGTS, INSS, ISS, IRRF e similares são tributos.',
      '- Tarifas, manutenção de conta e serviços bancários são tarifas bancárias.',
      '- Salários, benefícios e encargos são folha e encargos.',
      '- Aluguel, software, seguro, contabilidade, empréstimos e serviços recorrentes tendem a despesa fixa.',
      '- Combustível, hotéis, restaurantes, locação de veículos, pedágios, materiais e manutenção tendem a despesa variável.',
      '- Não invente vínculo contratual quando a descrição não permitir concluir. Use a natureza genérica adequada com confiança menor.',
      '- normalized_description deve ser curta, legível e útil no fluxo de caixa, sem perder o nome do favorecido/pagador quando identificável.',
      `Naturezas permitidas: ${allowedNatures.join(' | ')}`,
      'Movimentações:',
      JSON.stringify(cleanRows)
    ].join('\n');

    if(!await reserveAIQuota(req,res,'extratos'))return;
    const data=await providerData({
      model: process.env.OPENAI_FINANCE_MODEL || 'gpt-5.6-luna',
      input: prompt,
      text: { format: { type:'json_schema', name:'integral_bank_classification', strict:true, schema } }
    });
    const parsed=parseOutput(data);
    validateClassifications(parsed.classifications, cleanRows.length, allowedNatures);
    return res.status(200).json({ ok: true, model: data.model, ...parsed, reviewRequired: true });
  } catch (error) {
    return sendError(res,error);
  }
}, 'ai-classify');
