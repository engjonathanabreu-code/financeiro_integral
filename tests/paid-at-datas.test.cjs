const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const shared=require('../public/financeiro-dre-shared.js');
const planning=require('../public/financeiro-planning-analysis.js');
const {analyze}=require('../lib/financial-consultant.js');

const samples=[
  ['2026-12-01T01:00:00Z','2026-11-30'],
  ['2026-11-30T22:00:00-03:00','2026-11-30'],
  ['2026-12-01T06:30:00+05:30','2026-11-30'],
  ['2027-01-01T02:59:59.999Z','2026-12-31'],
  ['2027-01-01T03:00:00Z','2027-01-01'],
  ['2026-12-01','2026-12-01'],
  ['2026-12-01T01:00:00','2026-12-01']
];

test('paidAt preserva datas civis e converte somente instantes com zona para São Paulo',()=>{
  for(const [input,expected]of samples)assert.equal(shared.paymentDate(input),expected,input);
  assert.equal(shared.paymentDate('2026-11-30T22:00:00-0300'),'2026-11-30');
  assert.equal(shared.paymentDate('2026-12-01T01:00Z'),'2026-11-30');
  for(const invalid of [null,undefined,'','2026-11','30/11/2026','2026-02-30','2026-02-30T01:00:00Z',
    '2026-12-01T24:00:00Z','2026-12-01T10:60:00Z','2026-12-01T10:00:60Z',
    '2026-12-01T10:00:00+24:00','2026-12-01T10:00:00+03:60','2026-12-01T99:00:00',
    '2026-12-01T01:00:00Zgarbage'])assert.equal(shared.paymentDate(invalid),'',String(invalid));
  // General civil-date parsing remains unchanged for due dates and other consumers.
  assert.equal(shared.dateKey('2026-12-01T01:00:00Z'),'2026-12-01');
});

function dreItems(data,through,year){
  const window={db:data,IntegralDREShared:shared,IntegralFinanceCashflowEditor:{allRows:()=>shared.realizedMovements(data,through)}};
  class FixedYearDate extends Date{getFullYear(){return year;}}
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../public/financeiro-dre.js'),'utf8'),{window,Date:FixedYearDate});
  return window.IntegralDRE.collect('real').filter(row=>/^(?:account|cash):/.test(row.key));
}

test('Caixa, DRE, Consultor e Planejamento incluem paidAt no mesmo dia/mês/ano local sem alterar a origem',()=>{
  for(const [paidAt,expected]of samples){
    const through='2027-02-01';
    const data={
      accountMasters:[{id:'master',name:'Aluguel sintético',category:'Despesa fixa'}],
      accountPayments:[{id:'payment',accountId:'master',status:'Paga',value:12.34,due:'2026-10-05',competence:'2026-10',paidAt}],
      dreOverrides:{},dreMonthSource:{},dreMonthSourcePrev:{}
    };
    const before=structuredClone(data);
    const movements=shared.realizedMovements(data,through);
    assert.equal(movements[0].date,expected,paidAt);
    const dre=dreItems(data,through,Number(expected.slice(0,4)));
    assert.equal(dre.length,1);assert.equal(dre[0].date,expected);assert.equal(dre[0].month,expected.slice(0,7));
    const consultant=analyze(data,[],{start:expected,end:expected},through);
    assert.equal(consultant.observado.fluxo_caixa.saidas,12.34);
    assert.equal(consultant.dre.despesas_operacionais,-12.34);
    assert.equal(consultant.series.fluxo_mensal.find(row=>row.mes===expected.slice(0,7)).saidas,12.34);
    const model=planning.createModel(data,null,{today:through,start:'2026-10-01',end:through});
    const actual=model.rows.find(row=>row.scope==='operational'&&row.phase==='actual');
    assert.equal(actual.date,expected);assert.equal(actual.paid,expected);assert.equal(actual.amount,1234);
    const criteria={scope:'operational',dateBasis:'paid',start:expected,end:expected};
    assert.equal(planning.totals(planning.selectRows(model.rows,criteria),'actual').outgoing,1234);
    // A payment instant never shifts its civil due date or monthly competency.
    assert.equal(actual.due,'2026-10-05');assert.equal(actual.competence,'2026-10');
    assert.deepEqual(data,before);
  }
});

test('a data financeira independe do fuso do processo Node',()=>{
  const source=`const shared=require(${JSON.stringify(path.join(__dirname,'../public/financeiro-dre-shared.js'))});process.stdout.write(JSON.stringify(${JSON.stringify(samples)}.map(([input])=>shared.paymentDate(input))));`;
  const expected=samples.map(([,day])=>day);
  for(const timezone of ['UTC','America/Los_Angeles','Asia/Tokyo']){
    const result=execFileSync(process.execPath,['-e',source],{env:{...process.env,TZ:timezone},encoding:'utf8'});
    assert.deepEqual(JSON.parse(result),expected,timezone);
  }
});

test('conciliação com extrato local na virada do mês não duplica a Conta nem desloca seu comparativo',()=>{
  const data={
    accountMasters:[{id:'master',name:'Serviço sintético',category:'Despesa fixa'}],
    accountPayments:[{id:'payment',accountId:'master',status:'Paga',value:12.34,due:'2026-11-30',paidAt:'2026-12-01T01:00:00Z'}],
    cashflow:[{id:'bank',date:'2026-11-30',direction:'Saída',value:12.34,description:'Serviço sintético',source:'Extrato bancário',reference:'account:payment'}],
    dreOverrides:{},dreMonthSource:{},dreMonthSourcePrev:{}
  };
  const before=structuredClone(data),today='2026-12-03';
  const movements=shared.realizedMovements(data,'2026-11-30');
  assert.equal(movements.length,1);assert.equal(movements[0].id,'bank');assert.equal(movements[0].date,'2026-11-30');
  assert.equal(shared.sumMoney(movements),12.34);assert.equal(movements[0]._reconciliationDivergent,undefined);
  const dre=dreItems(data,today,2026);assert.equal(dre.length,1);assert.equal(dre[0].date,'2026-11-30');
  const november=analyze(data,[],{start:'2026-11-30',end:'2026-11-30'},today);
  const december=analyze(data,[],{start:'2026-12-01',end:'2026-12-01'},today);
  assert.equal(november.observado.fluxo_caixa.saidas,12.34);assert.equal(november.dre.despesas_operacionais,-12.34);
  assert.equal(december.observado.fluxo_caixa.saidas,0);assert.equal(december.dre.despesas_operacionais,0);
  assert.equal(december.observado.comparacao.saidas,12.34);
  assert.deepEqual(december.observado.comparacao.periodo,{start:'2026-11-30',end:'2026-11-30'});
  const model=planning.createModel(data,null,{today,start:'2026-11-30',end:'2026-12-01'});
  for(const scope of ['cash','operational']){
    const novemberRows=planning.selectRows(model.rows,{scope,dateBasis:'event',start:'2026-11-30',end:'2026-11-30'});
    assert.equal(planning.totals(novemberRows,'actual').outgoing,1234);assert.equal(planning.totals(novemberRows,'actual').count,1);
    const decemberRows=planning.selectRows(model.rows,{scope,dateBasis:'event',start:'2026-12-01',end:'2026-12-01'});
    assert.equal(planning.totals(decemberRows,'actual').outgoing,0);
  }
  assert.deepEqual(data,before);
});

test('paidAt inválido não é normalizado pelo calendário e conserva o fallback civil legado do Caixa',()=>{
  const data={accountPayments:[{id:1,status:'Paga',value:1,due:'2026-11-30',paidAt:'2026-02-30T01:00:00Z'}]};
  assert.equal(shared.cashMovements(data)[0].date,'2026-11-30');
  const model=planning.createModel(data,null,{today:'2026-12-03',start:'2026-11-01',end:'2026-12-03'});
  assert.equal(model.rows.filter(row=>row.phase==='actual'&&row.scope==='operational').length,0);
});

test('mudança para o dia local preserva reclassificação DRE antiga sem substituir ajustes novos ou de Caixa',()=>{
  const oldKey='account:payment|2026-12-01|12.34',newKey='account:payment|2026-11-30|12.34';
  const base={accountMasters:[{id:'master',name:'Serviço sintético',category:'Despesa fixa'}],
    accountPayments:[{id:'payment',accountId:'master',status:'Paga',value:12.34,due:'2026-11-30',paidAt:'2026-12-01T01:00:00Z'}],
    dreOverrides:{[oldKey]:'dop_pessoal'},dreMonthSource:{},dreMonthSourcePrev:{}};
  const before=structuredClone(base),[movement]=shared.realizedMovements(base,'2026-12-03');
  assert.equal(movement._legacyDreKey,oldKey);assert.equal(shared.dreMovementKey(movement),newKey);
  assert.equal(shared.dreMovementLine(movement,base.dreOverrides),'dop_pessoal');
  assert.equal(dreItems(base,'2026-12-03',2026)[0].line,'dop_pessoal');
  assert.equal(shared.dreMovementLine(movement,{...base.dreOverrides,[newKey]:'investimentos'}),'investimentos');
  const newer={...base,dreOverrides:{...base.dreOverrides,[newKey]:'investimentos'}};
  assert.equal(dreItems(newer,'2026-12-03',2026)[0].line,'investimentos');
  const editedDate={...base,cashflowOverrides:{'account:payment':{date:'2026-11-20'}}};
  const [dateMovement]=shared.realizedMovements(editedDate,'2026-12-03');
  assert.equal(dateMovement.date,'2026-11-20');assert.equal(dateMovement._legacyDreKey,undefined);
  assert.equal(shared.dreMovementLine(dateMovement,editedDate.dreOverrides),'dop_admin');
  const editedValue={...base,cashflowOverrides:{'account:payment':{value:20}}};
  const [valueMovement]=shared.realizedMovements(editedValue,'2026-12-03');
  assert.equal(valueMovement.value,20);assert.equal(valueMovement._legacyDreKey,'account:payment|2026-12-01|20');
  assert.equal(shared.dreMovementLine(valueMovement,editedValue.dreOverrides),'dop_admin');
  const civil={...base,accountPayments:[{...base.accountPayments[0],paidAt:'2026-12-01'}]};
  assert.equal(shared.realizedMovements(civil,'2026-12-03')[0]._legacyDreKey,undefined);
  assert.deepEqual(base,before);
});

test('conciliação unívoca conserva aliases de pagamento com prioridade do banco e sem contaminar vínculos duvidosos',()=>{
  const oldKey='account:payment|2026-12-01|12.34',newKey='account:payment|2026-11-30|12.34';
  const payment={id:'payment',status:'Paga',value:12.34,due:'2026-11-30',paidAt:'2026-12-01T01:00:00Z'};
  const bank={id:'bank',date:'2026-11-30',direction:'Saída',value:12.34,source:'Extrato bancário',reference:'account:payment'};
  const data={accountPayments:[payment],cashflow:[bank],dreOverrides:{[oldKey]:'dop_pessoal'}};
  const before=structuredClone(data),[row]=shared.realizedMovements(data,'2026-12-03'),bankKey=shared.dreMovementKey(row);
  assert.deepEqual(row._reconciledPaymentDreKeys,[newKey,oldKey]);
  assert.equal(shared.dreMovementLine(row,data.dreOverrides),'dop_pessoal');
  assert.equal(shared.dreMovementLine(row,{...data.dreOverrides,[newKey]:'csp_viagens'}),'csp_viagens');
  assert.equal(shared.dreMovementLine(row,{...data.dreOverrides,[newKey]:'csp_viagens',[bankKey]:'investimentos'}),'investimentos');
  const grouped={...data,cashflow:[{id:'group',date:bank.date,direction:bank.direction,value:17.34,source:bank.source,mergeMode:'automatic',mergedItems:[bank,{...bank,id:'other',value:5,reference:''}]}]};
  const groupRow=shared.realizedMovements(grouped,'2026-12-03').find(item=>item._reconciledPaymentDreKeys);
  assert.ok(groupRow);assert.equal(groupRow._legacyDreKey,'cash:group|2026-11-30|17.34');
  assert.equal(shared.dreMovementLine(groupRow,{...data.dreOverrides,[newKey]:'csp_viagens',[groupRow._legacyDreKey]:'dop_admin'}),'dop_admin');
  for(const changed of [
    {...data,cashflow:[bank,{...bank,id:'second'}]},
    {...data,cashflow:[{...bank,value:20}]}
  ]){
    const rows=shared.realizedMovements(changed,'2026-12-03');
    assert.ok(rows.some(item=>item._derived));
    assert.ok(rows.filter(item=>!item._derived).every(item=>!item._reconciledPaymentDreKeys));
  }
  const civil={...data,accountPayments:[{...payment,paidAt:'2026-11-30'}]};
  assert.equal(shared.realizedMovements(civil,'2026-12-03')[0]._reconciledPaymentDreKeys,undefined);
  assert.deepEqual(data,before);
});
