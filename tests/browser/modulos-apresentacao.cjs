const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const ts=require('typescript');
const {chromium}=require('playwright');
const root=path.join(__dirname,'../../public');
const origin='https://modulos-financeiro.test/';
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const context=await browser.newContext({viewport:{width:1280,height:900}});
  const unexpected=[];
  await context.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin.slice(0,-1)){unexpected.push(url.href);return route.abort();}
   if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="pt-BR"><body><nav class="nav"></nav><h1 id="title"></h1><main id="content"></main></body></html>'});
   const filename=path.join(root,url.pathname);
   if(!filename.startsWith(root+path.sep)||!fs.existsSync(filename)){unexpected.push(url.href);return route.abort();}
   return route.fulfill({contentType:/\.mjs$|\.js$/.test(filename)?'application/javascript':'text/plain',body:fs.readFileSync(filename)});
  });
  async function fixture(){
   const page=await context.newPage();await page.goto(origin);
   await page.evaluate(()=>{
    window.writes=0;window.calls=[];window.alerts=[];window.alert=value=>alerts.push(value);window.confirm=()=>true;
    window.user={role:'Administrador',erpId:'ui-admin',name:'Admin Sintético'};window.view='';window.adminNav=[];
    window.app=()=>{};window.render=()=>{};window.documents=()=>{};window.cashflow=()=>{};window.save=()=>window.writes++;
    window.$=(selector,host=document)=>host.querySelector(selector);window.$$=(selector,host=document)=>[...host.querySelectorAll(selector)];
    window.title=text=>document.querySelector('#title').textContent=text;
    window.esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
    window.money=value=>Number(value||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});window.fmt=String;
    const today=new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'}),month=today.slice(0,7);
    window.fixtureMonth=month;window.v2state={cashMonth:month};window.v2picker=(value,id)=>`<input id="${id}" type="month" value="${value}">`;
    window.db={cashflow:[{id:'a',date:month+'-01',direction:'Entrada',value:20,description:'Entrada A',kind:'Outras receitas',source:'Manual'},{id:'b',date:month+'-02',direction:'Entrada',value:10,description:'Entrada B',kind:'Outras receitas',source:'Manual'}],accountPayments:[],accountMasters:[],planRevenues:[],planExpenses:[],hrPeople:[],erpPlannedRevenues:[],usersMvp:[],trips:[],docs:[]};
    window.tables={clientes:[{id:'institution',nome:'Instituição Sintética',estado:'SC'}],projetos:[{id:'p1',nome:'Projeto Alfa',tipo_servico:'Projetos',cliente_id:'institution',valor_contrato:100,status:'Planejado'},{id:'p2',nome:'Projeto Beta',tipo_servico:'REURB',cliente_id:'institution',valor_contrato:50,status:'Planejado'}],etapas_projeto:[],pagamentos:[],documentos:[],planos_trabalho:[],fin_receb_municipios:[{id:'city',nome:'Município Sintético',ativo:true}],fin_receb_clientes:[],fin_receb_parcelas:[]};
    window.client={auth:{getSession:async()=>({data:{session:{user:{id:'ui-admin'}}}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},channel:()=>({on(){return this},subscribe(){return this}}),
     from(table){const query={cursor:undefined,select(){return this},order(){return this},gt(_field,value){this.cursor=value;return this},limit(){return this},then(resolve,reject){calls.push({table});return Promise.resolve({data:(tables[table]||[]).filter(row=>this.cursor===undefined||row.id>this.cursor)}).then(resolve,reject)}};return query;},
     async rpc(name,args){calls.push({name,args});if(name==='financeiro_ailos'&&args.acao==='painel')return {data:{config:{ambiente:'homologacao'},pagadores:{},boletos:[],remessas:[]}};if(name==='financeiro_ailos'&&args.acao==='buscar_clientes')return {data:{clientes:[],total:0}};if(name==='financeiro_veiculos_api'&&args.p_acao==='painel'){if(window.vehicleError)return {error:{message:window.vehicleError}};return {data:{eu:'ui-admin',admin:true,veiculos:[],usos:[],despesas:[],solicitacoes:[],aprovacoes:[],relatos:[],arquivos:[]}};}throw Error('Gravação ou RPC não permitida neste teste: '+name);}};
    window.ERP_SUPABASE={};window.supabase={createClient:()=>client};window.IntegralERP={sb:client};window.IntegralRecebimentosAccess={allowed:()=>true};
    window.v2modal=(heading,body)=>{const backdrop=document.createElement('div');backdrop.className='modal-backdrop';backdrop.innerHTML=`<section class="modal"><header class="modal-head"><h3>${esc(heading)}</h3><button type="button" data-close>Fechar</button></header>${body}</section>`;document.body.appendChild(backdrop);backdrop.querySelector('[data-close]').onclick=()=>backdrop.remove();return backdrop;};
    window.fetch=()=>{throw Error('Rede externa desabilitada para os módulos neste ensaio')};
   });
   await page.addScriptTag({path:path.join(root,'financeiro-ui.js')});
   await page.addScriptTag({path:path.join(root,'financeiro-dre-shared.js')});
   return page;
  }
  const cash=await fixture();
  await cash.addScriptTag({path:path.join(root,'financeiro-cashflow-editor.js')});
  await cash.evaluate(()=>IntegralFinanceCashflowEditor.render());
  assert.equal(await cash.locator('#cashEditMonth[aria-label="Competência do Fluxo de Caixa"]').count(),1);
  const valueSort=cash.getByRole('button',{name:'Ordenar entradas por Valor'});
  await valueSort.focus();await valueSort.press('Enter');
  assert.deepEqual(await cash.locator('table').first().locator('tbody tr').evaluateAll(rows=>rows.map(row=>row.querySelector('td b').textContent)),['Entrada B','Entrada A']);
  assert.equal(await valueSort.locator('..').getAttribute('aria-sort'),'ascending');
  assert.equal(await valueSort.evaluate(element=>element===document.activeElement),true);
  await valueSort.press('Space');
  assert.deepEqual(await cash.locator('table').first().locator('tbody tr').evaluateAll(rows=>rows.map(row=>row.querySelector('td b').textContent)),['Entrada A','Entrada B']);
  assert.equal(await valueSort.locator('..').getAttribute('aria-sort'),'descending');
  assert.equal(await cash.evaluate(()=>writes),0);
  console.log('PASS Caixa: Enter/Espaço ordenam uma vez, preservam foco e não gravam.');

  await cash.addScriptTag({path:path.join(root,'financeiro-dre.js')});
  await cash.evaluate(()=>IntegralDRE.render());
  for(const selector of ['button[data-dre-kind="real"]:not([data-dre-month="all"])','button[data-dre-month="all"]']){
   const detail=cash.locator(selector).first();assert.ok(await detail.getAttribute('aria-label'));
   await detail.focus();await detail.press('Space');await cash.locator('.modal-backdrop').waitFor();
   assert.equal(await cash.getByRole('dialog').count(),1);
   await cash.keyboard.press('Escape');await cash.locator('.modal-backdrop').waitFor({state:'detached'});
   assert.equal(await detail.evaluate(element=>element===document.activeElement),true);
  }
  await cash.locator('[data-dre-tab="comp"]').click();
  const comparison=cash.locator('button.dre-detail-button[data-dre-kind="comp"]').first();await comparison.focus();await comparison.press('Enter');
  await cash.locator('.modal-backdrop').waitFor();assert.equal(await cash.getByRole('dialog').count(),1);await cash.keyboard.press('Escape');
  assert.equal(await cash.evaluate(()=>writes),0);
  console.log('PASS DRE: células, totais e comparação abrem por teclado; sem reclassificação/gravação.');

  const accounts=await fixture();
  await accounts.evaluate(()=>{
   window.opened=[];window.innerActions=[];window.view='accounts';
   db.accountMasters=[{id:1,name:'Conta Alfa',supplier:'Fornecedor A'},{id:2,name:'Conta Beta',supplier:'Fornecedor B'}];
   db.accountPayments=[{id:11,accountId:1,due:fixtureMonth+'-01',value:20,status:'Pendente'},{id:12,accountId:2,due:fixtureMonth+'-02',value:10,status:'Pendente'}];
   v2state.accountsMode='month';v2state.accountsMonth=fixtureMonth;
   window.v2month=value=>String(value||'').slice(0,7);window.v2monthLabel=String;
   window.v2master=id=>db.accountMasters.find(row=>row.id===id);window.badgeStatus=esc;
   window.v2AccountModal=id=>opened.push(id);
  });
  // O renderer testado é a atribuição V4 real do bundle, sem executar bootstrap ou autenticação.
  const bundle=fs.readFileSync(path.join(root,'financeiro.bundle.js'),'utf8');
  const accountsStart=bundle.indexOf('accounts=function(){',bundle.indexOf('SOURCE: patch-v4.js'));
  const accountsEnd=bundle.indexOf('\n  cashflow=function(){',accountsStart);
  assert.ok(accountsStart>0&&accountsEnd>accountsStart);
  await accounts.addScriptTag({content:bundle.slice(accountsStart,accountsEnd)});
  await accounts.addScriptTag({path:path.join(root,'patch-v32-accounts-sort.js')});
  await accounts.evaluate(()=>window.accounts());
  const opener=accounts.getByRole('button',{name:'Abrir conta Conta Alfa'});await opener.waitFor();
  assert.equal(await accounts.locator('tr[role="button"],td[role="button"]').count(),0);
  await opener.focus();await opener.press('Enter');await opener.press('Space');
  assert.deepEqual(await accounts.evaluate(()=>opened),[1,1]);
  await accounts.evaluate(()=>{
   const row=document.querySelector('tr[data-v4master="1"]');
   for(const label of ['Editar detalhe sintético','Arquivar pagamento sintético']){
    const button=document.createElement('button');button.type='button';button.textContent=label;button.onclick=()=>innerActions.push(label);row.lastElementChild.appendChild(button);
   }
  });
  await accounts.getByRole('button',{name:'Editar detalhe sintético'}).click();
  await accounts.getByRole('button',{name:'Arquivar pagamento sintético'}).focus();await accounts.keyboard.press('Enter');
  assert.deepEqual(await accounts.evaluate(()=>opened),[1,1]);assert.equal(await accounts.evaluate(()=>innerActions.length),2);
  await accounts.locator('thead th').filter({hasText:'Valor'}).press('Enter');
  assert.deepEqual(await accounts.locator('tbody tr').evaluateAll(rows=>rows.map(row=>row.dataset.v4master)),['2','1']);
  await accounts.locator('tr[data-v4master="2"] td').nth(1).click();
  assert.deepEqual(await accounts.evaluate(()=>opened),[1,1,2]);assert.equal(await accounts.evaluate(()=>writes),0);
  console.log('PASS Contas legadoV4 + wrapper ativo: Enter/Espaço abrem uma vez; controles internos não abrem a linha; ordenação preservada.');

  const legacy=await fixture();
  const tree=ts.createSourceFile('financeiro.bundle.js',bundle,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  function legacyFunction(name){let found;const visit=node=>{if(ts.isFunctionDeclaration(node)&&node.name?.text===name)found=node.getText(tree);ts.forEachChild(node,visit)};visit(tree);assert.ok(found,name);return found;}
  function legacyVariable(name,start,end){let found;const visit=node=>{if(ts.isVariableDeclaration(node)&&node.name.getText(tree)===name&&node.getStart(tree)>start&&node.getStart(tree)<end)found=node.initializer.getText(tree);ts.forEachChild(node,visit)};visit(tree);assert.ok(found,name);return found;}
  const v5start=bundle.indexOf('SOURCE: patch-v5.js'),v5end=bundle.indexOf('SOURCE: patch-v6.js');
  await legacy.evaluate(()=>{document.body.insertAdjacentHTML('beforeend','<div id="app"></div>');window.matrix=()=>{};db.natures=[{name:'Despesa fixa',active:true}];window.IntegralBankImporter={};});
  await legacy.addScriptTag({content:legacyFunction('renderERPLogin')+'\n'+legacyFunction('v2picker')+'\nconst activeNatures='+legacyVariable('activeNatures',v5start,v5end)+';\nconst natureOptions='+legacyVariable('natureOptions',v5start,v5end)+';\n'+legacyFunction('reviewAiRows')+'\n'+legacyFunction('openAiImporter')});
  await legacy.evaluate(()=>{renderERPLogin('Erro sintético');document.querySelector('#content').innerHTML=v2picker(fixtureMonth,'v2AccountsMonth')+v2picker(fixtureMonth,'v2DocsMonth');});
  await legacy.addScriptTag({path:path.join(root,'financeiro-incrementos.js')});
  assert.equal(await legacy.getByLabel('E-mail',{exact:true}).count(),1);assert.equal(await legacy.getByLabel('Senha',{exact:true}).count(),1);
  assert.equal(await legacy.locator('#erpErr[role="alert"]').count(),1);
  assert.equal(await legacy.locator('#v2AccountsMonth').getAttribute('aria-label'),'Competência das contas');
  assert.equal(await legacy.locator('#v2DocsMonth').getAttribute('aria-label'),'Competência dos documentos fiscais');
  await legacy.evaluate(()=>openAiImporter());await legacy.getByLabel('Arquivo CSV do extrato bancário').waitFor();await legacy.keyboard.press('Escape');
  await legacy.evaluate(()=>{
   window.rowsUnderReview=[{date:'2026-12-01',description:'Movimentação sintética',direction:'Saída',value:10,kind:'Despesa fixa',confidence:90,selected:true}];
   window.reviewBefore=JSON.stringify(rowsUnderReview);reviewAiRows(rowsUnderReview,'sintetico.csv');
  });
  await legacy.getByRole('checkbox',{name:'Selecionar movimentação 1',exact:true}).waitFor();
  assert.equal(await legacy.getByRole('combobox',{name:'Natureza da movimentação 1',exact:true}).count(),1);
  assert.equal(await legacy.getByRole('textbox',{name:'Descrição da movimentação 1',exact:true}).count(),1);
  await legacy.keyboard.press('Escape');
  assert.equal(await legacy.evaluate(()=>JSON.stringify(rowsUnderReview)===reviewBefore),true);
  assert.equal(await legacy.evaluate(()=>writes),0);assert.deepEqual(await legacy.evaluate(()=>calls),[]);
  console.log('PASS Legado: login, competências e revisão real do Extrato IA rotulados externamente; dados e chamadas preservados.');

  const projects=await fixture();await projects.evaluate(()=>view='erpProjects');
  await projects.addScriptTag({path:path.join(root,'financeiro-erp-projects.js')});await projects.evaluate(()=>render());
  await projects.locator('#erpProjectSearch').waitFor();
  const search=projects.getByRole('textbox',{name:'Buscar projeto, cliente, tipo ou responsável'});
  await search.focus();await search.pressSequentially('Projeto Alfa');
  assert.equal(await search.inputValue(),'Projeto Alfa');assert.equal(await search.evaluate(element=>element===document.activeElement),true);
  assert.equal(await search.evaluate(element=>element.selectionStart),12);
  assert.equal(await projects.locator('[data-erp-open-project]').count(),1);
  assert.equal(await projects.locator('[data-erp-open-project]').textContent(),'Projeto Alfa');
  assert.equal(await projects.evaluate(()=>writes),0);
  console.log('PASS Projetos: digitação contínua, foco/cursor e filtro original preservados.');

  const receiving=await fixture();await receiving.addScriptTag({path:path.join(root,'financeiro-recebimentos.js')});
  await receiving.evaluate(()=>IntegralReceivables.render());
  assert.equal(await receiving.getByRole('button',{name:'Competência anterior'}).count(),1);
  assert.equal(await receiving.getByRole('button',{name:'Próxima competência'}).count(),1);
  await receiving.locator('#newClient').click();
  assert.equal(await receiving.locator('#recebSave').getAttribute('type'),'button');
  assert.equal(await receiving.getByRole('button',{name:'Fechar janela'}).count(),1);
  assert.equal(await receiving.evaluate(()=>writes),0);await receiving.keyboard.press('Escape');
  console.log('PASS Recebimentos: navegação mensal nomeada e controles auxiliares não submetem.');

  const planningPage=await fixture();
  await planningPage.addScriptTag({path:path.join(root,'financeiro-planning-analysis.js')});
  await planningPage.addScriptTag({path:path.join(root,'financeiro-planning-canonical.js')});
  await planningPage.evaluate(()=>planningCanonical());await planningPage.locator('#pcNewRevenue').click();
  assert.equal(await planningPage.locator('#pcRevenue button[type="submit"]').textContent(),'Salvar receita');
  await planningPage.locator('#pcRevenue').evaluate(form=>{window.formSubmits=0;form.addEventListener('submit',event=>{event.preventDefault();event.stopImmediatePropagation();window.formSubmits++},true)});
  await planningPage.locator('#pcRevenue [name="origin"]').fill('Receita sintética');
  await planningPage.locator('#pcRevenue [name="total"]').fill('10');
  await planningPage.locator('#pcRevenue button[type="submit"]').click();
  assert.equal(await planningPage.evaluate(()=>formSubmits),1);assert.equal(await planningPage.evaluate(()=>writes),0);
  await planningPage.keyboard.press('Escape');
  console.log('PASS Planejamento: submit explícito preservado; teste intercepta antes de salvar.');

  const bank=await fixture();await bank.evaluate(()=>{window.AilosCNAB={};window.view='boletos'});
  await bank.addScriptTag({path:path.join(root,'financeiro-boletos.js')});await bank.evaluate(()=>IntegralBoletos.render());
  await bank.locator('#ailosFind').click();
  assert.equal(await bank.getByRole('dialog',{name:'Buscar cliente para cobrança'}).count(),1);
  assert.equal(await bank.getByRole('button',{name:'Buscar',exact:true}).getAttribute('type'),'submit');
  await bank.getByRole('textbox',{name:'Nome, CPF, código ou núcleo'}).fill('ZZ');
  await bank.getByRole('textbox',{name:'Nome, CPF, código ou núcleo'}).press('Enter');
  await bank.getByText('Nenhum cliente encontrado.',{exact:true}).waitFor();
  const beforeClose=await bank.evaluate(()=>calls.length);await bank.getByRole('button',{name:'Fechar',exact:true}).click();
  assert.equal(await bank.evaluate(()=>calls.length),beforeClose);assert.equal(await bank.evaluate(()=>writes),0);
  console.log('PASS Boletos: busca nativa por Enter e fechar sem nova requisição.');

  const vehicles=await fixture();await vehicles.addScriptTag({path:path.join(root,'financeiro-veiculos-metrics.js')});await vehicles.addScriptTag({path:path.join(root,'financeiro-veiculos.js')});
  await vehicles.evaluate(()=>IntegralVehicles.render());await vehicles.getByText('Nenhum veículo cadastrado.',{exact:true}).waitFor();
  await vehicles.evaluate(()=>{window.vehicleError='Acesso negado ao módulo';return IntegralVehicles.render()});
  assert.match(await vehicles.getByRole('alert').textContent(),/Acesso negado/);
  assert.doesNotMatch(await vehicles.getByRole('alert').textContent(),/migra|SQL|JSON/i);
  assert.equal(await vehicles.getByRole('button',{name:'Tentar novamente'}).getAttribute('type'),'button');
  assert.equal(await vehicles.evaluate(()=>writes),0);
  console.log('PASS Veículos: estado vazio e erro acionável preservando acesso negado.');

  const installment=await fixture();
  await installment.evaluate(async()=>{const module=await import('/editor-plano-parcelas.mjs');window.editorCalls=[];await module.abrirEditorPlano({clienteId:'synthetic',rpc:async(name,args)=>{editorCalls.push({name,args});if(Object.keys(args).length!==1)throw Error('Gravações desabilitadas');return {parcelas:[{id:'p',numero:1,status:'Pendente',versao:1,valor_previsto:10,vencimento:'2027-01-15'}]}}});});
  await installment.getByRole('heading',{name:'Revisar quantidade e valores de parcelas'}).waitFor();
  await installment.getByRole('textbox',{name:'Motivo da revisão'}).fill('Conferência visual sintética');
  await installment.getByRole('button',{name:'Conferir prévia'}).click();
  assert.equal(await installment.locator('dialog button:not([type="button"])').count(),0);
  await installment.getByRole('button',{name:'Voltar para editar'}).click();
  assert.equal(await installment.evaluate(()=>editorCalls.length),1);
  await installment.getByRole('button',{name:'Cancelar revisão'}).click();
  assert.equal(await installment.locator('dialog').count(),0);
  console.log('PASS Editor de parcelas: prévia/voltar/cancelar sem nova chamada financeira.');

  assert.deepEqual(unexpected,[]);await context.close();
  console.log('PASS Todas as requisições limitadas à origem sintética; nenhum serviço real acessado.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
