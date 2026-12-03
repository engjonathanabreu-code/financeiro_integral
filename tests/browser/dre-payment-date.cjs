const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright');
const root=path.join(__dirname,'../../public');
const oldKey='account:payment|2026-12-01|12.34';
const newKey='account:payment|2026-11-30|12.34';
const siblingKey='account:sibling|2026-11-15|20';

(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE_PATH?{executablePath:process.env.BROWSER_EXECUTABLE_PATH}:{})});
  try{
    for(const reconciled of [false,true]){
      const context=await browser.newContext();
      await context.route('**/*',route=>route.abort());
      const page=await context.newPage();
      await page.clock.install({time:new Date('2026-12-03T12:00:00Z')});
      await page.setContent('<!doctype html><html lang="pt-BR"><body><div id="app"><h2 id="title"></h2><div id="content"></div></div></body></html>');
      await page.addScriptTag({path:path.join(root,'financeiro-dre-shared.js')});
      await page.evaluate(({oldKey,siblingKey,reconciled})=>{
        window.saves=0;window.save=()=>window.saves++;
        window.user={role:'Administrador',erpId:'fixture'};
        window.db={accountMasters:[{id:'master',name:'Serviço sintético',category:'Despesa fixa'}],
          accountPayments:[
            {id:'payment',accountId:'master',status:'Paga',value:12.34,due:'2026-11-30',paidAt:'2026-12-01T01:00:00Z'},
            {id:'sibling',accountId:'master',status:'Paga',value:20,due:'2026-11-15',paidAt:'2026-11-15'}
          ],dreOverrides:{[oldKey]:'dop_pessoal',[siblingKey]:'csp_viagens','cash:unrelated-parent|2026-11-30|99':'socios'},dreMonthSource:{},dreMonthSourcePrev:{}};
        if(reconciled)db.cashflow=[{id:'bank',date:'2026-11-30',direction:'Saída',value:12.34,description:'Serviço sintético',source:'Extrato bancário',reference:'account:payment'}];
        window.IntegralFinanceCashflowEditor={allRows:()=>IntegralDREShared.realizedMovements(db,'2026-12-03')};
        window.IntegralERP={sb:{from:()=>({select(){return this},order(){return this},limit:async()=>({data:[]})})}};
      },{oldKey,siblingKey,reconciled});
      await page.addScriptTag({path:path.join(root,'financeiro-dre.js')});
      await page.evaluate(()=>IntegralDRE.render());
      assert.equal(await page.evaluate(()=>saves),0,'render/collect never persists classifications');
      const key=reconciled?'cash:bank|2026-11-30|12.34':newKey;
      async function open(line){
        await page.locator('button[data-dre-line="'+line+'"][data-dre-month="2026-11"][data-dre-kind="real"]').first().click();
        const select=page.locator('select[data-dre-reclass="'+key+'"]');await select.waitFor();return select;
      }
      let select=await open('dop_pessoal');
      assert.equal(await select.inputValue(),'dop_pessoal');assert.equal(await page.evaluate(()=>saves),0);
      await select.selectOption('investimentos');
      assert.equal(await page.evaluate(()=>saves),1);
      assert.equal(await page.evaluate(key=>db.dreOverrides[key],key),'investimentos');
      assert.equal(await page.evaluate(key=>db.dreOverrides[key],oldKey),'dop_pessoal');
      // Reopen through the actual DRE button; the explicit new choice wins.
      await page.locator('.modal-backdrop').evaluateAll(nodes=>nodes.forEach(node=>node.remove()));
      select=await open('investimentos');assert.equal(await select.inputValue(),'investimentos');
      const automatic=await select.getAttribute('data-dre-auto');
      await select.selectOption(automatic);
      assert.equal(await page.evaluate(()=>saves),2,'exactly one save per explicit action');
      const overrides=await page.evaluate(()=>db.dreOverrides);
      assert.equal(overrides[key],undefined);assert.equal(overrides[oldKey],undefined);assert.equal(overrides[newKey],undefined);
      assert.equal(overrides[siblingKey],'csp_viagens');assert.equal(overrides['cash:unrelated-parent|2026-11-30|99'],'socios');
      const lines=await page.evaluate(()=>IntegralDRE.collect('real').filter(row=>row.key.startsWith('account:')||row.key.startsWith('cash:')).map(row=>({key:row.key,line:row.line})));
      assert.equal(lines.find(row=>row.key===key).line,automatic);
      assert.equal(lines.find(row=>row.key===siblingKey).line,'csp_viagens');
      assert.equal(await page.evaluate(()=>saves),2,'collection after Auto does not persist');
      await context.close();console.log('PASS DRE payment date: real handler preserves old/new overrides and resets only its payment',reconciled?'reconciled bank':'direct account');
    }
  }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
