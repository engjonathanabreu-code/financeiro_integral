const assert=require('node:assert/strict');
const path=require('node:path');
const {readFileSync}=require('node:fs');
const {chromium}=require('playwright');
const root=path.join(__dirname,'../../public');
const origin='https://financeiro-ui.test/';
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const context=await browser.newContext({viewport:{width:390,height:844}});
  const requests=[];let failXlsx=true;
  await context.route('**/*',route=>{
   const url=route.request().url();requests.push(url);
   if(url===origin)return route.fulfill({contentType:'text/html',body:'<!doctype html><html><body><button id="trigger">Abrir</button><div id="app"></div></body></html>'});
   if(url.includes('xlsx.full.min.js')){if(failXlsx){failXlsx=false;return route.fulfill({status:503,body:'unavailable'})}return route.fulfill({contentType:'application/javascript',body:'window.XLSX={utils:{}};'});}
   if(url.includes('jspdf.umd'))return route.fulfill({contentType:'application/javascript',body:'window.jspdf={jsPDF:function(){}};window.jspdf.jsPDF.API={};'});
   if(url.includes('autotable'))return route.fulfill({contentType:'application/javascript',body:'window.jspdf.jsPDF.API.autoTable=function(){};'});
   return route.abort();
  });
  const page=await context.newPage();await page.goto(origin);await page.addScriptTag({path:path.join(root,'financeiro-ui.js')});
  await page.evaluate(()=>{
   document.querySelector('#trigger').focus();window.blockClose=true;
   const d=document.createElement('div');d.className='modal-backdrop';d.id='testDialog';d.innerHTML='<section class="modal"><h3>Editar</h3><label>Nome</label><input><button id="last">Salvar</button></section>';document.body.append(d);
   window.dialogApi=IntegralUI.setupDialog(d,{beforeClose:()=>!window.blockClose});
  });
  assert.equal(await page.locator('[role=dialog]').count(),1);
  assert.ok(await page.locator('[role=dialog]').getAttribute('aria-labelledby'));
  assert.equal(await page.locator('label').getAttribute('for'),await page.locator('input').getAttribute('id'));
  await page.locator('#last').focus();await page.keyboard.press('Tab');assert.equal(await page.locator('input').evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Escape');assert.equal(await page.locator('#testDialog').count(),1,'cannot dismiss a pending import');
  await page.evaluate(()=>window.blockClose=false);await page.keyboard.press('Escape');assert.equal(await page.locator('#testDialog').count(),0);assert.equal(await page.locator('#trigger').evaluate(el=>el===document.activeElement),true);
  // Mutations from an abandoned view must stop invoking its observer; disposal
  // must also prevent navigation/body mutations from reactivating that callback.
  await page.evaluate(()=>{
   document.querySelector('#app').innerHTML='<h2 id="title">Recebimentos</h2><div id="content"><span>Inicial</span></div>';
   window.lifecycleCalls=0;window.lifecycleActive=true;
   window.IntegralFinanceRouter={current:()=>window.lifecycleActive};
   window.disposeLifecycle=IntegralUI.observeReceivables(()=>window.lifecycleCalls++);
  });
  const lifecycleInitial=await page.evaluate(()=>window.lifecycleCalls);
  await page.locator('#content').evaluate(el=>el.appendChild(document.createElement('b')));
  await page.waitForFunction(previous=>window.lifecycleCalls>previous,lifecycleInitial);
  await page.evaluate(()=>{window.lifecycleActive=false;document.dispatchEvent(new Event('integral:navigation'))});
  const lifecycleInactive=await page.evaluate(()=>window.lifecycleCalls);
  await page.locator('#content').evaluate(el=>el.appendChild(document.createElement('i')));
  await page.evaluate(()=>new Promise(requestAnimationFrame));
  assert.equal(await page.evaluate(()=>window.lifecycleCalls),lifecycleInactive,'abandoned view no longer observes its old content');
  await page.evaluate(()=>{
   window.disposeLifecycle();window.lifecycleActive=true;document.dispatchEvent(new Event('integral:navigation'));
   const modal=document.createElement('div');modal.id='recebLifecycleTest';modal.className='modal-backdrop';modal.innerHTML='<section class="modal"><h3>Teste</h3></section>';document.body.append(modal);
   document.querySelector('#content').appendChild(document.createElement('em'));
  });
  await page.evaluate(()=>new Promise(requestAnimationFrame));
  assert.equal(await page.evaluate(()=>window.lifecycleCalls),lifecycleInactive,'disposed callback cannot be reactivated by navigation or a new modal');
  await page.evaluate(()=>{document.querySelector('#recebLifecycleTest').remove();document.querySelector('#app').replaceChildren();delete window.IntegralFinanceRouter});
  await page.addScriptTag({path:path.join(root,'financeiro-lazy.js')});
  const first=await page.evaluate(async()=>Promise.allSettled([IntegralLazy.ensure('xlsx'),IntegralLazy.ensure('xlsx')]).then(rs=>rs.map(r=>r.status)));
  assert.deepEqual(first,['rejected','rejected']);assert.equal(requests.filter(x=>x.includes('xlsx.full')).length,1);
  await page.evaluate(()=>IntegralLazy.ensure('xlsx'));assert.equal(requests.filter(x=>x.includes('xlsx.full')).length,2,'failed loads can retry');
  await page.evaluate(()=>Promise.all([IntegralLazy.ensure('pdf'),IntegralLazy.ensure('pdf')]));
  assert.equal(requests.filter(x=>x.includes('jspdf.umd')).length,1);assert.equal(requests.filter(x=>x.includes('autotable')).length,1);
  assert.ok(requests.findIndex(x=>x.includes('jspdf.umd'))<requests.findIndex(x=>x.includes('autotable')));
  await page.evaluate(()=>{
   document.querySelector('#app').innerHTML='<nav class="nav"><button data-view="documents">Documentos</button><button data-view="receivables">Recebimentos</button><button data-view="dashboard">Visão Geral</button></nav><h2 id="title">Documentos</h2><div id="content">Documentos</div>';
   window.view='documents';window.user={role:'Administrador'};window.IntegralRecebimentosAccess={allowed:()=>true};
   window.late=false;window.IntegralReceivables={render:async()=>{const ticket=window.IntegralFinanceRouter.capture('receivables');if(window.late)await new Promise(resolve=>window.release=resolve);if(!window.IntegralFinanceRouter.isCurrent(ticket))return;document.querySelector('#title').textContent='Recebimentos';document.querySelector('#content').innerHTML='<div class="receb-toolbar"><input id="recebMonth" type="month" value="2026-12"><div id="recebClientSearch"><input type="search"></div></div>';}};
   window.IntegralFinanceDashboard={render:()=>{document.querySelector('#title').textContent='Visão Geral';document.querySelector('#content').textContent='Visão Geral';}};
   document.querySelector('[data-view=documents]').onclick=()=>{window.view='documents';document.querySelector('#title').textContent='Documentos';document.querySelector('#content').textContent='Documentos';};
  });
  await page.addScriptTag({path:path.join(root,'financeiro-canonical-router.js')});
  await page.evaluate(()=>window.late=true);await page.locator('[data-view=receivables]').click();await page.waitForFunction(()=>typeof window.release==='function');await page.locator('[data-view=documents]').click();await page.evaluate(()=>window.release());
  assert.equal(await page.locator('#content').textContent(),'Documentos','late renderer must not replace the new view');
  await page.evaluate(()=>window.late=false);await page.locator('[data-view=receivables]').click();await page.locator('#recebMonth').waitFor();await page.locator('#recebMonth').fill('2027-01');await page.locator('#recebMonth').dispatchEvent('change');
  assert.ok(page.url().includes('competencia=2027-01'));await page.goBack();await page.waitForFunction(()=>document.querySelector('#recebMonth')?.value==='2026-12');
  await page.goForward();await page.waitForFunction(()=>document.querySelector('#recebMonth')?.value==='2027-01');
  await page.locator('#recebClientSearch input').fill('Ana');await page.locator('[data-view=documents]').click();await page.goBack();await page.waitForFunction(()=>document.querySelector('#recebClientSearch input')?.value==='Ana');
  assert.equal(await page.locator('#recebMonth').inputValue(),'2027-01');
  // Actual client search: delayed directory response after the field was cleared.
  await page.evaluate(()=>{
   document.querySelector('#recebClientSearch').remove();window.ERP_SUPABASE={};window.supabase={createClient:()=>({})};
   const clients=[{id:'1',nome:'João Teste',codigo:'COD1',municipio_id:'m'}];
   window.directoryCalls=0;IntegralReceivables.allRows=async(table)=>{window.directoryCalls++;await new Promise(resolve=>setTimeout(resolve,350));return table==='fin_receb_clientes'?clients:[{id:'m',nome:'Cidade'}]};
  });
  await page.addScriptTag({path:path.join(root,'financeiro-recebimentos-client-actions.js')});
  const search=page.locator('#recebClientSearch input');await search.fill('Joao');await page.waitForTimeout(230);await search.fill('');await page.waitForTimeout(420);
  assert.equal(await page.locator('.receb-search-results').isVisible(),false,'late result cannot reopen cleared search');
  await search.fill('Joao');await page.getByRole('button',{name:'João Teste COD1'}).waitFor();assert.equal(await page.evaluate(()=>window.directoryCalls),2,'shared directory has one read per table');
  // Mobile history never cuts monetary values or shrinks them to 9px.
  const styles=[...readFileSync(path.join(root,'index.html'),'utf8').matchAll(/rel="stylesheet" href="([a-z][\w.-]+\.css)(?:\?[^"]*)?"/g)].map(match=>match[1]);
  for(const file of styles)await page.addStyleTag({path:path.join(root,file)});
  await page.evaluate(()=>{const d=document.createElement('div');d.id='recebHistoryModal';d.className='modal-backdrop';d.innerHTML='<section class="modal"><h3>Histórico</h3><div class="modal-body"><div class="receb-history-wrap"><table class="table receb-history-table"><thead><tr><th>Valor</th></tr></thead><tbody><tr><td data-label="Competência"><b>12/2026</b></td><td data-label="Parcela">#1</td><td data-label="Vencimento">15/12/2026</td><td data-label="Status"><span class="receb-status">Pendente</span></td><td data-label="Valor previsto">R$ 1.234.567,89</td><td data-label="Pago em">—</td><td data-label="Valor registrado">—</td></tr></tbody></table></div></div></section>';document.body.append(d)});
  const style=await page.locator('#recebHistoryModal td').first().evaluate(el=>({font:getComputedStyle(el).fontSize,display:getComputedStyle(el).display,overflow:getComputedStyle(el).overflow,ellipsis:getComputedStyle(el).textOverflow}));
  assert.equal(style.font,'14px');assert.equal(style.display,'grid');assert.equal(style.overflow,'visible');assert.equal(style.ellipsis,'clip');
  const values=await page.locator('#recebHistoryModal').evaluate(modal=>{
   const bounds=modal.querySelector('.modal-body').getBoundingClientRect(),nodes=[];
   for(const cell of modal.querySelectorAll('td')){
    const walker=document.createTreeWalker(cell,NodeFilter.SHOW_TEXT);let text;
    while((text=walker.nextNode()))if(text.textContent.trim()){
     const range=document.createRange();range.selectNodeContents(text);const value=range.getBoundingClientRect();
     nodes.push({text:text.textContent,left:value.left,right:value.right,width:value.width,inside:value.left>=bounds.left&&value.right<=bounds.right&&value.width>0});
    }
   }
   return nodes;
  });
  assert.equal(values.length,7);assert.ok(values.every(value=>value.inside),JSON.stringify(values));
  const qaDirectory=process.env.FINANCEIRO_QA_DIR||require('node:os').tmpdir();
  await require('node:fs/promises').mkdir(qaDirectory,{recursive:true});
  await page.screenshot({path:path.join(qaDirectory,'ui-history-mobile.png'),fullPage:true});
  await context.close();console.log('PASS ui: dialogs, veto, lazy retry/dedupe, stale navigation/search, URL Back/Forward and mobile history');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
