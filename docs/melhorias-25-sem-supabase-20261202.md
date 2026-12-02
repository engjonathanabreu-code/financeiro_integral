# 25 melhorias do Financeiro Integral — 02/12/2026

## Escopo autorizado

Implementação local das 25 propostas solicitadas, dividida entre três subagentes e revisada pelo agente principal. Base: `origin/main`, commit `07b71771cd395131b901903ce31325f68785826e`. Branch: `codex/25-melhorias-sem-supabase`.

Não alterar SQL, migrations, políticas, funções, Storage, configuração ou dados do Supabase. Não consultar serviços reais nos testes. Preservar os contratos de rede e as permissões já existentes. A autorização inicial cobriu implementação local. Em 02/12/2026, o usuário autorizou publicar as 25 melhorias em produção, mantendo a restrição de não mexer no Supabase.

## Critérios de entrega

Os 25 itens abaixo foram implementados localmente. A validação posterior usa dados sintéticos e não comprova funcionamento em produção ou em aparelhos físicos.

| Item | Resultado esperado |
| --- | --- |
| 1 | Importação reconhece datas brasileiras e calendário Excel 1904, rejeitando datas impossíveis. |
| 2 | Moeda brasileira é lida em centavos; valores e intervalos inválidos aparecem na conferência. |
| 3 | Importar só é permitido para a prévia concluída do arquivo atualmente selecionado. |
| 4 | DRE prevista e Planejamento excluem registros inativos pelos mesmos critérios. |
| 5 | Clientes com várias parcelas no mês mostram todas, com total e acesso individual. |
| 6 | Inadimplência usa vencimento e saldo devedor, sem depender somente do status manual. |
| 7 | Prévia mostra linhas novas, repetidas, divergentes e inválidas, parcelas e total financeiro. |
| 8 | Resultado permanece aberto, identifica falhas por linha e permite CSV; falhas preservam registros e identificam a tentativa, sem exclusão automática de compensação. |
| 9 | Excel da DRE inclui data, fontes por mês e critérios; sincronização ausente é identificada como desconhecida. |
| 10 | Histórico mobile oferece valores completos e tamanho de texto legível. |
| 11 | Renderizações atrasadas não substituem o destino mais recente da navegação. |
| 12 | Modais de Recebimentos oferecem semântica, foco, Tab, Escape e retorno ao acionador. |
| 13 | Histórico dos cards é acessível por botão e teclado. |
| 14 | Bibliotecas PDF/Excel/ZIP são carregadas sob demanda, sem quebrar os consumidores ativos. |
| 15 | Observadores e listeners são limitados ao ciclo dos módulos e descartados quando necessário. |
| 16 | Busca descarta respostas antigas e não reabre resultados depois de limpar o campo. |
| 17 | URL e histórico preservam módulo e os filtros suportados; Voltar/Avançar são testados. |
| 18 | Saídas de IA são validadas localmente antes da revisão humana. |
| 19 | CI executa testes sintéticos de navegador sem conexão a serviços reais. |
| 20 | Check inclui módulos/subpastas/servidor; lint e tipos verificam código relevante. |
| 21 | Entradas de IA são limitadas e validadas antes de documentos/cota/provedor. |
| 22 | Encerrar a conexão cancela o processamento upstream de IA ainda pendente. |
| 23 | Logs correlacionam requisição, duração e categoria sem documentos, tokens ou conteúdo financeiro. |
| 24 | Cota esgotada é distinguida de falha de autenticação ou indisponibilidade. |
| 25 | Integração usa autenticação/transporte compartilhados, conservando sua cota e sua permissão específicas. |

## Estratégia de validação

- Regressões Node com dados sintéticos e rede bloqueada; testes de banco somente em PGlite local.
- Navegador isolado com recursos locais e respostas simuladas, incluindo largura mobile, foco e histórico de navegação.
- Verificação de sintaxe, integridade dos leitores, lint, tipos e diff.
- Conferência final de que nenhum arquivo em `supabase/` mudou. Árvore Git de referência: `19d4aa6386c21714c3bf9c3d0757cc9de5a5c3f1`.

## Validação executada

- `pnpm test:offline`: **299 testes, 299 aprovados**, sem falhas, cancelamentos ou testes ignorados. Inclui 15 regressões financeiras e 15 de APIs novas. Testes que exercitam SQL usam PGlite em memória; não houve conexão ao Supabase.
- `pnpm check`: **121 arquivos JavaScript**, **91 assets locais** e **207 arquivos dos leitores por SHA-256** aprovados. A sintaxe agora inclui módulos `.mjs`, subpastas e servidor local.
- `pnpm lint` e `pnpm typecheck`: aprovados. Lint cobre APIs, bibliotecas e scripts; checagem de tipos é gradual nos helpers de autenticação, arquivos, cota, validação e transporte. O frontend legado continua coberto por sintaxe e regressões de comportamento.
- `pnpm install --frozen-lockfile --offline --ignore-scripts`: aprovado. Node `24.x`, pnpm `11.25.0`, Playwright `1.57.0`, ESLint `10.16.0` e TypeScript `5.9.3` estão declarados; dependências têm lockfile.
- `git diff --check`: aprovado.
- `git diff --exit-code HEAD -- supabase` e inventário de arquivos novos nessa pasta: vazios. Nenhum arquivo SQL, migration ou configuração do Supabase foi alterado.

### Verificação no navegador

As cinco suítes do runner `pnpm test:browser:ci` usam Chromium isolado, respostas sintéticas e bloqueio de origens externas:

1. `solicitacoes-confirmacao`: confirmações, rejeições, respostas perdidas e respostas atrasadas.
2. `recebimentos-importacao`: CSV, XLSX, XLS, XLSB e PDF locais; prévia, revisão e retorno perdido.
3. `menu-lateral-financeiro`: seis formatos de tela, navegação e foco.
4. `ui-melhorias`: modais, veto de fechamento, carregador concorrente/erro/retry, busca, navegação atrasada e Voltar/Avançar.
5. `melhorias-integradas`: entrada efetiva pelo listener de prefixos; planilha real lida sob demanda; nenhuma gravação antes da confirmação; manutenção do modal durante importação; CSV por linha; histórico mobile dos dados importados; download de XLSX da DRE e leitura dos critérios/fontes.

A inspeção visual em 390 px encontrou uma largura mínima de tabela herdada que escondia os valores. O CSS foi corrigido e os testes agora carregam as folhas reais e verificam a posição do texto dos valores dentro do modal com `Range.getBoundingClientRect()`, além do tamanho da fonte. A captura posterior mostra datas, status e valores completos.

### Arquivos de referência

- Regras financeiras e conferência: `public/financeiro-recebimentos-rules.js`, `public/financeiro-recebimentos-import-remessas.js`, `public/financeiro-recebimentos.js`, `public/financeiro-planning-canonical.js`, `public/financeiro-dre.js`.
- Interface e ciclo das telas: `public/financeiro-ui.js`, `public/financeiro-lazy.js`, `public/financeiro-canonical-router.js`, histórico/cards e consumidores de PDF/Excel/ZIP.
- APIs: `lib/ai-validation.js`, `lib/request-context.js`, helpers compartilhados e rotas em `api/`.
- Qualidade: `tests/melhorias-25-fluxos-financeiros.test.cjs`, `tests/ai-hardening.test.cjs`, duas novas suítes de navegador, scripts de checagem/rede offline e `.github/workflows/ci.yml`.
- Uma fixture antiga de indicadores recebeu `self:window` para aplicar o relógio simulado também ao módulo compartilhado; nenhuma regra do Caixa foi alterada por essa correção de teste.

## Limites e publicação

As verificações no navegador não criam transações entre requisições nem garantias adicionais contra concorrência entre sessões. A importação mantém as proteções existentes do servidor; em resultado incerto, preserva o cadastro e orienta conferência pela identificação da tentativa. Não atualiza automaticamente contratos divergentes.

URLs preservam módulo, competência de Recebimentos/Caixa, exercício da DRE e busca de Recebimentos. Outros filtros legados não foram convertidos. Não houve teste em aparelho físico, Safari real, provedor de IA real, banco remoto, cooperativa ou produção.

Ao concluir a implementação, as alterações estavam apenas na branch local indicada acima. Os comandos do CI foram aprovados localmente. O retorno à base pode ser feito revertendo somente o código da aplicação; não há migração de banco neste lote.

## Publicação autorizada em 02/12/2026

- Repositório confirmado: `engjonathanabreu-code/financeiro_integral`; destino Git: `main`.
- Vercel: equipe `engjonathanabreu-8997s-projects` (`team_1IhPk56Z4cXnOWUIbwwW29Ep`), projeto `financeiro-integral` (`prj_Yg4ROMWPcptaSMew0sHZh60wCe5Y`). O projeto já usa Node `24.x`.
- Produção antes deste lote: `dpl_8qJYAs3WJ62WVVqBpmnQc3dcMwav`, commit `07b71771cd395131b901903ce31325f68785826e`, domínio `https://financeiro-integral.vercel.app`, estado `READY` e candidato a rollback.
- Fluxo: commit da aplicação, push da branch, PR, CI remoto e build Vercel; só então integração em `main` e acompanhamento até produção `READY`.
- Riscos: carregamento sob demanda depende da disponibilidade das bibliotecas; mudanças de projeção e inadimplência podem mudar os totais exibidos ao excluir inativos e calcular vencimentos; validações da IA podem exigir revisão manual quando a sugestão for inválida. As regressões sintéticas cobrem esses comportamentos.
- Rollback: devolver o tráfego ao deployment de produção anterior indicado acima e, se necessário, reverter o commit da aplicação em Git. Nenhuma restauração de dados, migration ou operação no Supabase faz parte da reversão.
- Conferência hospedada: validar domínio/commit, arquivos estáticos e respostas de rotas sem sessão. Bloquear pedidos ao Supabase e ao provedor de IA no navegador de conferência; não fazer login nem gravar registros reais.

O resultado efetivo de CI, PR e deployment será registrado após a publicação; esta seção descreve o destino e o plano, não uma publicação já concluída.
