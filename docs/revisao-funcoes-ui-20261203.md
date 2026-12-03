# Revisão de funções e interface — 03/12/2026

## Resultado e escopo

A PR [#37](https://github.com/engjonathanabreu-code/financeiro_integral/pull/37), com a correção do CSV brasileiro, foi integrada em `fdd82a3af0b318e86d920cf4db9d74e41b0802f0` e publicada em `https://financeiro-integral.vercel.app`. O CI da PR e o [CI da main](https://github.com/engjonathanabreu-code/financeiro_integral/actions/runs/47109018320) passaram. O arquivo do importador obtido do domínio de produção correspondeu ao commit validado; código com zeros iniciais, data brasileira e moeda foram conferidos com dados sintéticos e rede bloqueada.

Por autorização expressa, a exigência de aprovação manual da `main` foi removida. PR, CI obrigatório, branch atualizada e proteção contra bypass por administradores foram mantidos. Essa remoção é permanente até nova orientação do responsável; não foi tratada como a exceção temporária da PR #36.

A revisão posterior está na branch `codex/revisao-funcoes-ui-20261203`, baseada nesse merge. Participaram três subagentes, o máximo simultâneo disponível, e o agente principal na integração e QA. O lote inicial de interface foi registrado em `cfeb1df`. O usuário autorizou depois corrigir também os três achados separados, descritos abaixo. A publicação conjunta dos dois lotes foi autorizada explicitamente nesta etapa, com PR e CI obrigatórios. O registro final de publicação acompanha este relatório em `output/publicacao-revisao-20261203/relatorio-publicacao.md`.

## Inspeção

O inventário inicial identificou 68 scripts locais ativos, 19 folhas de estilo e 16 arquivos entre API, bibliotecas e servidor. A revisão incluiu o encadeamento de scripts, renderizadores substituídos, os 12 blocos de origem do bundle legado, helpers de interface, sincronização e módulos financeiros. Dependências de terceiros foram verificadas pelo mecanismo de integridade existente, sem auditoria integral do código dos fornecedores.

O legado ainda mantém funções ativas: modais e seletor de mês V2, Contas e Cadastros V4, usuários ERP V7, orçamentos V9 e importação de extrato V5 com parser V3 e detecção V6. Dashboard, Caixa, Planejamento, RH, viagens e sincronização possuem substituições ou wrappers posteriores. As correções preservam essa ordem de inicialização.

## Correções implementadas

- Interface: botões e abas com dimensões coerentes, foco visível, estados desabilitados legíveis, cores de temas e contraste; controles de toque e campos mobile maiores; movimento reduzido respeitado nos controles e indicadores.
- Recebimentos: ações dos clientes organizadas, nomes/códigos/valores completos, texto legível, remoção das regras antigas que comprimiam botões injetados pelo importador. Parser, valores e persistência não foram alterados neste lote.
- Navegação: menu rolável em telas baixas, com os 16 módulos e rodapé alcançáveis; restauração de URL sem duplicar renderização em voltar/avançar nem sobrepor uma navegação iniciada pelo usuário.
- Modais: ordem de Tab respeita elementos habilitados e visíveis, foco retorna ao modal correto e ao acionador; conflitos iniciam em ação habilitada. Atualização automática aguarda o fechamento de diálogos nativos, assim como já aguardava modais antigos.
- Caixa, DRE e Contas: ordenação e detalhes com botões nativos acionáveis por teclado; clique e ordenação existentes preservados; controles internos não abrem a conta inadvertidamente.
- Projetos: busca preserva foco/cursor e os estados de sincronização distinguem carregamento e falha; responsável e prazo deixam de ser ocultados em tablet.
- Formulários de Planejamento, Recebimentos, viagens, RH, fiscal e solicitações: ações auxiliares explicitamente `type="button"`, submissões intencionais preservadas, nomes acessíveis e mensagens de estado mais claras.
- Legado ativo: rótulos do login ERP, filtros de competência e revisão do extrato por linha associados aos campos, preservando os renderizadores e o modelo da importação.
- Consultor e veículos: retorno para falha ao copiar e orientação de indisponibilidade sem expor instruções técnicas de banco ao usuário.

A folha `public/financeiro-ui-refinements.css` centraliza os refinamentos e é carregada depois das folhas existentes. Os módulos usam as funções de interação já existentes; não foram adicionadas dependências.

## Preservação de dados e contratos

No lote inicial de interface `cfeb1df`, nenhum arquivo em `supabase/`, `api/`, `lib/` ou `server.js` foi alterado. Foram comparadas por AST 281 expressões de chamada de transporte, gravação, sessão e métodos selecionados nos 30 scripts modificados; as chamadas e seus argumentos permaneceram iguais à base. Essa comparação complementa os testes; não prova por si só todos os comportamentos. A complementação autorizada altera os cálculos de leitura em `lib/financial-consultant.js`, os dois helpers públicos, a compatibilidade de classificações em `public/financeiro-dre.js` e a validação de caminhos em `server.js`. Não altera contratos de gravação, autenticação, permissões financeiras ou arquivos de `supabase/`.

Não foram executadas migrations, operações administrativas no Supabase ou alterações dos registros existentes. A correção de datas modifica a interpretação na consulta, sem converter nem regravar timestamps históricos.

Os testes de interação usam fixtures sintéticas e interceptação de rede. A conferência visual autenticada carregou os assets locais por um gateway com bloqueio de gravações e RPCs por padrão. Nenhum cadastro, pagamento, importação, exclusão ou ação financeira real foi confirmado. RPCs de leitura fora da lista permitida também foram bloqueadas, portanto essa conferência não equivale a testar integralmente todos os módulos contra serviços reais.

## Validação

Os registros locais estão em `output/revisao-funcoes-ui-20261203/`, os da complementação em `output/correcao-pendencias-relatorio-20261203/` e a evidência da publicação em `output/publicacao-csv-20261203.json`. São artefatos locais, fora do commit.

- Suíte Node offline: **318 testes aprovados, zero falhas**, incluindo os 300 anteriores e 18 regressões novas de projeções, datas, classificações e servidor. Cobertura existente de permissões, autenticação, importação e contratos preservada. Testes que exercitam SQL usam ambientes de teste locais; não executam SQL no Supabase do projeto.
- Navegador: **13 suítes aprovadas**, cobrindo confirmações, importação, menu, ciclo de vida, fluxos integrados, helpers, apresentação dos módulos, dimensões/contraste, navegação, diálogos de sincronização, Planejamento, Consultor e classificação de pagamentos na DRE. A nova suíte `dre-payment-date` foi incluída no runner padrão, que passa a ter onze suítes; Planejamento e Consultor foram executados adicionalmente.
- Datas e classificações: casos na virada de mês/ano, offsets equivalentes, datas civis, entrada inválida e execução em três fusos do processo. UI real da DRE em fixtures verificou preservação de classificação antiga, precedência de escolha nova, retorno ao automático, classificações de outras Contas/grupos intactas e nenhuma gravação ao renderizar/coletar. Ações explícitas persistem uma vez, somente na fixture.
- Servidor: sete grupos com handler real capturado em VM e arquivos temporários reais, incluindo prefixos semelhantes, traversal codificado, symlinks, fallback, MIME, encoding/NUL, permissão, continuidade depois de erro e despacho das oito APIs. Nenhum serviço real foi chamado por esses testes.
- Verificações: sintaxe e referências de assets, integridade dos leitores, ESLint, TypeScript e `git diff --check`.
- Responsividade: fixtures em 390, 900, 1024 e 1440 px, temas claro/escuro; navegação em 1280 × 720. Botões principais medidos em 40 px no desktop e 44 px no mobile; contraste medido nos estados normal, hover, ativo e desabilitado.
- Inspeção visual do app com sessão existente: desktop e mobile, cards de clientes, busca de projetos e abertura/fechamento de detalhe da DRE por teclado. Sem erros de console nas telas inspecionadas.

A revisão não representa cobertura exaustiva de todas as combinações de permissões, todos os estados dos registros, Safari, dispositivos físicos, integrações bancárias, envio de mensagens ou operações financeiras de escrita. Esses limites são deliberados para preservar os dados.

## Complementação autorizada: três achados

1. **Previsões inativas:** `scheduled()` passa a excluir `active: false` das projeções, séries mensais e indicadores do consultor. Registros com `active: true` ou sem esse campo mantêm a regra existente; entradas, parcelas, centavos e bases separadas são preservados. O registro inativo continua no cadastro.
2. **Data de pagamentos com fuso:** `paymentDate()` compartilhado converte apenas instantes de `paidAt` com fuso explícito para `America/Sao_Paulo`, usado por Caixa/DRE/consultor e Planejamento. Exemplo: `2026-12-01T01:00:00Z` pertence a 30/11 nas duas visões. Datas civis `YYYY-MM-DD` e timestamps sem fuso mantêm sua data civil; vencimento, emissão, competência e a função geral `dateKey()` não mudam. `paymentDate()` rejeita datas inválidas. O Caixa mantém o fallback civil de vencimento preexistente; o Planejamento exclui a baixa sem data de pagamento válida. Relatórios históricos podem redistribuir esses pagamentos entre dias/meses; os registros originais e os valores permanecem intactos. A leitura também preserva reclassificações manuais indexadas pela data antiga. Quando o vínculo único e compatível com extrato suprime a Conta derivada, a classificação explícita do extrato tem precedência; na sua ausência, a classificação da Conta continua disponível. Vínculos ambíguos ou divergentes não recebem essa compatibilidade. Abrir as telas não regrava classificações; voltar à classificação automática continua sendo uma ação explícita do usuário.
3. **Contenção de arquivos:** o servidor passa a validar o caminho por segmentos, rejeitando acesso fora da pasta pública, inclusive diretórios irmãos com prefixo semelhante. Requisições malformadas são rejeitadas; assets válidos, rotas API e fallback da aplicação são preservados. Não se afirma que houve exploração ou exposição em produção.

Os três ajustes foram implementados e validados localmente, com revisão cruzada. Não há pendência de código nos três achados deste relatório. Os limites de cobertura descritos acima continuam válidos; eles não representam defeitos confirmados nem uma promessa de testar todas as combinações reais.

## Publicação e rollback

O responsável autorizou explicitamente o envio dos commits ao repositório público, a abertura da PR, o merge após CI obrigatório aprovado e a publicação em produção. A autorização inclui os refinamentos de `cfeb1df` e as correções de `2c0866e`. As proteções existentes da main devem ser mantidas, inclusive a dispensa já vigente de revisão manual. A execução passa por conferência de SHA entre branch, PR, CI, merge, deployment e arquivos servidos. Os IDs, links, resultados e limites finais ficam registrados em `output/publicacao-revisao-20261203/relatorio-publicacao.md`, artefato local entregue ao responsável.

Antes desta publicação, o domínio de produção foi reconferido no deployment `dpl_Cjd2VA9rpDyiM3aee9rj44gVb9PF`, SHA `fdd82a3af0b318e86d920cf4db9d74e41b0802f0`. O principal risco funcional é a redistribuição por dia/mês dos pagamentos históricos com horário explícito; os timestamps e valores originais não são regravados. Symlinks externos à pasta pública passam a ser recusados.

O rollback pode reverter separadamente o commit da complementação ou o de interface; nenhum deles depende de migração. Reverter o cálculo volta à interpretação anterior dos mesmos registros. O retorno de produção pode usar o deployment verificado da PR #37. A publicação do CSV tem como deployment anterior `dpl_2KZDNRR7gCSpVijxiBQnvsdWhnSW` e como deployment verificado `dpl_Cjd2VA9rpDyiM3aee9rj44gVb9PF`.
