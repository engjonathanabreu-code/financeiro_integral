/* Real renderer and local SQL fixtures; all browser network is intercepted. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const {setupSolicitacoes,browserSession,syntheticRequest,readItem,id}=require('./solicitacoes-central.cjs');
const root=path.resolve(__dirname,'../..');
const styles=[...fs.readFileSync(path.join(root,'public/index.html'),'utf8').matchAll(/href="([^"?]+\.css)/g)].map(match=>match[1]);

(async()=>{
  const db=await setupSolicitacoes();
  let browser;
  try{
    for(let n=1;n<=18;n++)await syntheticRequest(db,2,id(900+n),'Solicitação lista '+String(n).padStart(2,'0'),{
      description:'Descrição completa que permanece disponível nos detalhes. '+('Informação complementar sintética. '.repeat(12)),estimatedValue:1234.56
    });
    const original=(await readItem(db,1,id(901))).request;
    browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE_PATH?{executablePath:process.env.BROWSER_EXECUTABLE_PATH}:{})});
    for(const width of [1440,1024,768,390])for(const theme of ['light','dark']){
      const session=await browserSession(browser,db,1,width),page=session.page;
      try{
        for(const file of styles)await page.addStyleTag({path:path.join(root,'public',file)});
        await page.evaluate(theme=>{
          document.documentElement.dataset.theme=theme;
          const app=document.querySelector('#app'),content=document.querySelector('#content');
          const main=document.createElement('main');main.className='main';content.className='content';
          main.append(document.querySelector('#heading'),content);app.append(main);
          const rpc=IntegralERP.sb.rpc;window.listWrites=[];
          IntegralERP.sb.rpc=(name,args)=>{
            if(!['financeiro_listar_solicitacoes','financeiro_central_solicitacoes','financeiro_listar_anexos_solicitacao'].includes(name)){
              window.listWrites.push(name);throw Error('Unexpected mutation in list fixture: '+name);
            }
            return rpc(name,args);
          };
        },theme);
        const search=page.locator('#invoiceFilters [name="search"]');
        await search.fill('Solicitação lista');
        await page.getByRole('list',{name:'Solicitações',exact:true}).waitFor();
        assert.equal(await page.locator('.invoice-list>li').count(),15);
        assert.equal(await page.locator('.invoice-list .card').count(),0,'requests have no individual cards');
        const geometry=await page.locator('.invoice-row').evaluateAll(rows=>rows.map(row=>{
          const box=row.getBoundingClientRect(),button=row.querySelector('[data-invoice-id]');
          return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,height:box.height,
            openerHeight:button.getBoundingClientRect().height,radius:getComputedStyle(button).borderRadius,
            menuHeight:row.querySelector('[data-invoice-menu-trigger]').getBoundingClientRect().height};
        }));
        for(let n=0;n<geometry.length;n++){
          const row=geometry[n];assert.ok(row.left>=0&&row.right<=width+1,JSON.stringify({width,row}));
          assert.equal(row.radius,'0px');assert.ok(row.openerHeight>=44);assert.ok(row.menuHeight>=(width<=740?44:40));
          if(n)assert.ok(row.top>=geometry[n-1].bottom-1,'one request per line');
          if(width>=1024)assert.ok(row.height<=120,'desktop list stays compact: '+row.height);
        }
        assert.equal(await page.locator('.invoice-list-head').isVisible(),width>1000);
        assert.equal(await page.locator('.invoice-value').first().textContent().then(s=>s.includes('1.234,56')),true);
        const first=page.locator('[data-invoice-id]').first();
        await first.focus();await page.keyboard.press('Tab');
        const trigger=page.locator('[data-invoice-menu-trigger]').first();
        assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
        await trigger.press('Enter');await page.getByRole('menu',{name:'Ações da solicitação',exact:true}).waitFor();
        await page.keyboard.press('Escape');assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
        await first.press('Enter');
        const dialog=page.getByRole('dialog',{name:'Detalhes da solicitação',exact:true});await dialog.waitFor();
        await dialog.getByText(original.description,{exact:true}).waitFor();
        await dialog.locator('[data-invoice-close]').click();
        await page.locator('[data-invoice-page="next"]').click();
        await page.getByText('Página 2 de 2',{exact:true}).waitFor();
        assert.equal(await page.locator('.invoice-list>li').count(),3);
        await search.fill('Solicitação lista 01');assert.equal(await page.locator('.invoice-list>li').count(),1);
        await search.fill('Sem resultado sintético');assert.equal(await page.locator('[data-invoice-row]').count(),0);
        await page.getByText('Nenhuma solicitação encontrada.',{exact:true}).waitFor();
        await search.fill('Solicitação lista');
        assert.deepEqual(await page.evaluate(()=>listWrites),[]);assert.deepEqual(session.pageErrors,[]);
        if(process.env.FINANCEIRO_QA_DIR&&[1440,390].includes(width)){
          fs.mkdirSync(process.env.FINANCEIRO_QA_DIR,{recursive:true});
          await page.locator('.invoice-list-shell').screenshot({path:path.join(process.env.FINANCEIRO_QA_DIR,`solicitacoes-lista-${theme}-${width}.png`)});
        }
        console.log('PASS list:',width,theme,'aligned compact rows, full details, keyboard/menu, search/pagination, no writes');
      }finally{await session.context.close()}
    }
    assert.deepEqual((await readItem(db,1,id(901))).request,original,'viewing the list does not alter the request');
  }finally{await browser?.close();await db.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
