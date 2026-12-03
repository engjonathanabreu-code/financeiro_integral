# Revisão de funções e interface — 03/12/2026

## Resultado e escopo

A PR [#37](https://github.com/engjonathanabreu-code/financeiro_integral/pull/37), com a correção do CSV brasileiro, foi integrada em `fdd82a3af0b318e86d920cf4db9d74e41b0802f0` e publicada em `https://financeiro-integral.vercel.app`. O CI da PR e o [CI da main](https://github.com/engjonathanabreu-code/financeiro_integral/actions/runs/47109018320) passaram. O arquivo do importador obtido do domínio de produção correspondeu ao commit validado; código com zeros iniciais, data brasileira e moeda foram conferidos com dados sintéticos e rede bloqueada.

Por autorização expressa, a exigência de aprovação manual da `main` foi removida. PR, CI obrigatório, branch atualizada e proteção contra bypass por administradores foram mantidos. Essa remoção é permanente até nova orientação do responsável; não foi tratada como a exceção temporária da PR #36.

A revisão posterior está na branch `codex/revisao-funcoes-ui-20261203`, baseada nesse merge. Participaram três subagentes, o máximo simultâneo disponível, e o agente principal na integração e QA. Este segundo lote está preparado localmente; não foi publicado nem enviado ao GitHub.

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

Nenhum arquivo em `supabase/`, `api/`, `lib/` ou `server.js` foi alterado. Não foram executadas migrations nem operações administrativas no Supabase. Foram comparadas por AST 281 expressões de chamada de transporte, gravação, sessão e métodos selecionados nos 30 scripts modificados; as chamadas e seus argumentos permaneceram iguais à base. Essa comparação complementa os testes; não prova por si só todos os comportamentos.

Os testes de interação usam fixtures sintéticas e interceptação de rede. A conferência visual autenticada carregou os assets locais por um gateway com bloqueio de gravações e RPCs por padrão. Nenhum cadastro, pagamento, importação, exclusão ou ação financeira real foi confirmado. RPCs de leitura fora da lista permitida também foram bloqueadas, portanto essa conferência não equivale a testar integralmente todos os módulos contra serviços reais.

## Validação

Os registros locais estão em `output/revisao-funcoes-ui-20261203/` e a evidência da publicação em `output/publicacao-csv-20261203.json`. São artefatos locais, fora do commit.

- Suíte Node offline: 300 testes aprovados, incluindo cálculos, permissões, autenticação, importação e contratos existentes. Testes que exercitam SQL usam ambientes de teste locais; não executam SQL no Supabase do projeto.
- Navegador: execução final das dez suítes padrão, cobrindo confirmações, importação, menu, ciclo de vida, fluxos integrados, helpers, apresentação dos módulos, dimensões/contraste, navegação e diálogos de sincronização.
- Verificações: sintaxe e referências de assets, integridade dos leitores, ESLint, TypeScript e `git diff --check`.
- Responsividade: fixtures em 390, 900, 1024 e 1440 px, temas claro/escuro; navegação em 1280 × 720. Botões principais medidos em 40 px no desktop e 44 px no mobile; contraste medido nos estados normal, hover, ativo e desabilitado.
- Inspeção visual do app com sessão existente: desktop e mobile, cards de clientes, busca de projetos e abertura/fechamento de detalhe da DRE por teclado. Sem erros de console nas telas inspecionadas.

A revisão não representa cobertura exaustiva de todas as combinações de permissões, todos os estados dos registros, Safari, dispositivos físicos, integrações bancárias, envio de mensagens ou operações financeiras de escrita. Esses limites são deliberados para preservar os dados.

## Achados separados, sem alteração neste lote

1. `lib/financial-consultant.js`, função `scheduled()`: um lançamento de planejamento com `active: false` entra na projeção do consultor, enquanto a tela de Planejamento o exclui. Reproduzido com fixture sintética de R$ 120. Corrigir muda o resultado financeiro e exige uma tarefa específica.
2. `financeiro-dre-shared.js` e `financeiro-planning-analysis.js`: datas históricas em timestamp UTC podem cair em meses diferentes ao extrair o dia diretamente ou converter para São Paulo. Exemplo sintético: `2026-12-01T01:00:00Z` corresponde a 01/12 no primeiro tratamento e 30/11 no segundo. Os formulários atuais gravam datas `YYYY-MM-DD`; não foi afirmado que novos lançamentos sofram esse caso. Padronizar isso altera o período de relatórios e ficou separado.
3. `server.js`: a validação de caminho por `startsWith(root)` aceita um diretório irmão que compartilhe o prefixo, se o arquivo existir. Reproduzido sinteticamente. Exposição desse caminho em produção não foi verificada. Ajustar a política de arquivos do servidor ficou fora deste lote de interface/interação.

## Publicação e rollback

Este lote pode ser revisado e publicado por PR após autorização específica. O CI da branch remota ainda não existe, pois não houve push. O rollback das alterações de interface é a reversão do commit deste lote ou o retorno ao deployment da PR #37, sem operação de banco. A publicação do CSV tem como deployment anterior `dpl_2KZDNRR7gCSpVijxiBQnvsdWhnSW` e como deployment verificado `dpl_Cjd2VA9rpDyiM3aee9rj44gVb9PF`.
