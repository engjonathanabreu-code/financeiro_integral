const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const rules=require('../public/financeiro-recebimentos-rules.js');
const shared=require('../public/financeiro-dre-shared.js');
const planning=require('../public/financeiro-planning-analysis.js');
const XLSX=require('../public/vendor/sheetjs/xlsx.full.min.js');
const source=name=>fs.readFileSync(path.join(__dirname,'../public',name),'utf8');
const city={id:'city',nome:'Município Teste',prefixo:'TST',ativo:true};
const base={codigo:'TST01_001',nome:'Pessoa Sintética',municipio:city.nome,municipio_id:city.id,numero_parcelas:2,valor_parcela:12.34,totalCents:2468,primeiro_vencimento:'2026-12-15',dia_vencimento:15,sourceSheet:'Clientes',sourceRow:2,errors:[],remessa:'TST01',state:'novo'};
function importer(client={}){
 const document={getElementById:()=>({}),querySelector:()=>null,addEventListener(){},documentElement:{}};
 const window={ERP_SUPABASE:{},IntegralReceivablesRules:rules,IntegralDREShared:shared,supabase:{createClient:()=>client},XLSX,addEventListener(){}};
 const context={window,document,XLSX,Date,crypto:require('node:crypto').webcrypto,MutationObserver:class{observe(){}},setTimeout(){},console};
 vm.runInNewContext(source('financeiro-recebimentos-import-remessas.js'),context);
 return window.IntegralReceivablesClientImport;
}
function workbook(rows,{date1904=false}={}){
 const wb=XLSX.utils.book_new();wb.Workbook={WBProps:{date1904}};
 XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows),'Clientes');
 const bytes=XLSX.write(wb,{type:'buffer',bookType:'xlsx'});
 return {name:'TST01.xlsx',size:bytes.length,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
}
const headers=['COD','NOME','INÍCIO','FIM','VALOR PARCELA'];

test('CSV preserva código com zeros, datas brasileiras e moeda antes da validação',async()=>{
 const bytes=Buffer.from('\ufeffCOD;NOME;INICIO;FIM;VALOR PARCELA\r\n"0000123";"Pessoa Sintética";"05/12/2026";"05/01/2027";"1.234,56"\r\n"TST01_2";"Centavos";"15/12/2026";"15/12/2026";"0,01"\r\n"TST01_3";"Data inválida";"31/02/2026";"15/04/2026";"12,34"');
 const file={name:'TST01.csv',size:bytes.length,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
 const result=await importer().parseWorkbook(file,[city]);
 assert.equal(result.entries[0].codigo,'0000123');
 assert.equal(result.entries[0].primeiro_vencimento,'2026-12-15');
 assert.equal(result.entries[0].numero_parcelas,2);
 assert.equal(result.entries[0].valor_parcela,1234.56);
 assert.equal(result.entries[0].totalCents,246912);
 assert.equal(result.entries[0].errors.length,0);
 assert.equal(result.entries[1].totalCents,1);
 assert.match(result.entries[2].errors.join(' '),/Data inválida/);
});

test('importação interpreta datas BR estritamente e calendário Excel 1904 real',async()=>{
 assert.equal(rules.dateISO('05/12/2026'),'2026-12-05');
 assert.equal(rules.dateISO('31/12/2026'),'2026-12-31');
 assert.equal(rules.dateISO('31/02/2026'),null);
 assert.equal(rules.dateISO('29/02/2024'),'2024-02-29');
 assert.equal(rules.dateISO('12/26'),null);
 const normal=await importer().parseWorkbook(workbook([headers,['TST01_1','Teste','05/12/2026','05/01/2027','R$ 1.234,56']]),[city]);
 assert.equal(normal.entries[0].primeiro_vencimento,'2026-12-15');
 assert.equal(normal.entries[0].numero_parcelas,2);
 assert.equal(normal.entries[0].totalCents,246912);
 const serial=await importer().parseWorkbook(workbook([headers,['TST01_2','Calendário',1,32,10]],{date1904:true}),[city]);
 assert.equal(serial.entries[0].primeiro_vencimento,'1904-01-15');
 assert.equal(serial.entries[0].numero_parcelas,2);
});

test('validação conserva linhas inválidas e rejeita valores, intervalos e excesso de parcelas',async()=>{
 for(const value of ['NaN','Infinity','12e3','1,234',Infinity])assert.equal(rules.moneyCents(value),null);
 assert.equal(rules.moneyCents('1.234,56'),123456);
 assert.equal(rules.moneyCents('0,01'),1);
 assert.equal(rules.monthCount('2026-12-31','2026-12-30'),null);
 assert.equal(rules.monthCount('2026-01-01','2076-01-01'),null);
 const invalidWorkbook=workbook([headers,
  ['TST01_1','Negativo','15/12/2026','15/11/2026',-10],
  ['TST01_2','Inválida','31/02/2026','15/12/2026',100],
  ['OUT01_1','Sem prefixo','15/12/2026','15/12/2026','x']]);
 invalidWorkbook.name='arquivo.xlsx';
 const result=await importer().parseWorkbook(invalidWorkbook,[city]);
 assert.equal(result.entries.length,3);
 assert.match(result.entries[0].errors.join(' '),/posterior.*positivo/);
 assert.match(result.entries[1].errors.join(' '),/Data inválida/);
 assert.match(result.entries[2].errors.join(' '),/Município não identificado/);
});

test('prévia separa novos, repetidos, divergentes e inválidos sem atualizar cadastros',()=>{
 const existing={...base,id:'existing',municipio_id:city.id,valor_global:24.68,valor_entrada:0};
 const original=structuredClone(existing);
 const rows=rules.preview([{...base},{...base,codigo:'TST01_2'},{...base,codigo:'TST01_3',errors:['Data inválida']},{...base,codigo:'TST01_2'},{...base,valor_parcela:15}], [existing],[city]);
 assert.deepEqual(rows.map(row=>row.state),['repetido','novo','invalido','repetido','divergente']);
 assert.match(rows[4].detail,/diferenças|difere/);
 assert.deepEqual(existing,original);
 const archived=rules.preview([base],[{...existing,ativo:false}],[city]);
 assert.equal(archived[0].state,'divergente');assert.match(archived[0].detail,/arquivado/);
});

test('prévia distingue municípios de mesmo nome pelos IDs e não produz falsa duplicidade',()=>{
 const otherCity={...city,id:'other-city'};
 const existing={...base,id:'existing',municipio_id:city.id,valor_global:24.68,valor_entrada:0};
 const rows=rules.preview([base,{...base,municipio_id:otherCity.id}], [existing],[city,otherCity]);
 assert.deepEqual(rows.map(row=>row.state),['repetido','novo']);
});

test('troca de arquivo descarta prévia antiga, inclusive resposta atrasada',async()=>{
 const selection=rules.fileSelection(),a={name:'a.xlsx'},b={name:'b.xlsx'};
 let resolveA,resolveB;
 const first=selection.read(a,()=>new Promise(resolve=>resolveA=resolve));
 assert.equal(selection.current(a),null);
 const second=selection.read(b,()=>new Promise(resolve=>resolveB=resolve));
 resolveB({rows:['b']});await second;
 assert.equal(selection.current(b).value.rows[0],'b');
 resolveA({rows:['a']});assert.equal(await first,null);
 assert.equal(selection.current(a),null);assert.equal(selection.current(b).value.rows[0],'b');
 selection.invalidate();assert.equal(selection.current(b),null);
});

test('conferência recusa município arquivado, prefixo alterado e prefixo ambíguo',()=>{
 const api=importer();
 assert.equal(api.revalidate([base],'TST01.xlsx',[city])[0].errors.length,0);
 assert.ok(api.revalidate([base],'TST01.xlsx',[{...city,ativo:false}])[0].errors.length);
 assert.ok(api.revalidate([base],'TST01.xlsx',[{...city,prefixo:'NOV'}])[0].errors.length);
 assert.equal(api.municipalityFor(base.codigo,'TST01.xlsx',[city,{...city,id:'other'}]),null);
});

function database({parcelError=null,clientLost=false,archived=false,existing=false}={}){
 const calls=[];let inserted;
 const client={auth:{getSession:async()=>({data:{session:{user:{id:'actor'}}}})},from(table){
  const query={table,action:'select',values:null,filters:[],select(){return this},eq(key,value){this.filters.push([key,value]);return this},limit(){return this},single(){this.singleRow=true;return this},
   insert(values){this.action='insert';this.values=values;return this},delete(){this.action='delete';return this},
   then(resolve,reject){calls.push({table,action:this.action,values:this.values});
    if(table==='fin_receb_municipios')return Promise.resolve({data:{...city,ativo:!archived}}).then(resolve,reject);
    if(this.action==='select')return Promise.resolve({data:table==='fin_receb_remessas'?[{id:'rem'}]:table==='fin_receb_clientes'&&existing?[{id:'existing'}]:[]}).then(resolve,reject);
    if(table==='fin_receb_clientes'&&this.action==='insert'){inserted=this.values;if(clientLost)return Promise.reject(Error('Resposta perdida')).then(resolve,reject);return Promise.resolve({data:{id:this.values.id}}).then(resolve,reject);}
    if(table==='fin_receb_parcelas'&&this.action==='insert')return Promise.resolve(parcelError?{error:parcelError}:{data:null}).then(resolve,reject);
    return Promise.resolve({data:[]}).then(resolve,reject);
   }};return query;
 }};
 return {client,calls,inserted:()=>inserted};
}

test('importa valores e parcelas conferidos com ID rastreável, sem atualizar repetidos',async()=>{
 const db=database(),api=importer(db.client);
 const report=await api.importEntries([base,{...base,state:'repetido',codigo:'TST01_2'}],'TST01.xlsx',{},'actor');
 assert.equal(report[0].result,'Importado');assert.equal(report[1].result,'Ignorado (repetido)');
 assert.equal(db.inserted().valor_global,24.68);
 const parcels=db.calls.find(call=>call.table==='fin_receb_parcelas'&&call.action==='insert').values;
 assert.deepEqual(Array.from(parcels,p=>p.vencimento),['2026-12-15','2027-01-15']);
 assert.equal(parcels[0].valor_previsto,12.34);assert.equal(parcels[0].cliente_id,db.inserted().id);
 assert.equal(db.calls.filter(call=>call.action==='insert'&&call.table==='fin_receb_clientes').length,1);
});

test('falha de parcelas ou resposta perdida preserva cliente, informa linha/ID e não compensa automaticamente',async()=>{
 for(const config of [{parcelError:{message:'Falha de transporte'}},{clientLost:true}]){
  const db=database(config),report=await importer(db.client).importEntries([base],'TST01.xlsx',{},'actor');
  assert.equal(report[0].result,'Conferência necessária');assert.equal(report[0].sourceRow,2);
  assert.match(report[0].detail,/não há remoção automática/);assert.ok(report[0].detail.includes(db.inserted().id));
  assert.equal(db.calls.some(call=>call.action==='delete'),false);
 }
 const archived=database({archived:true}),report=await importer(archived.client).importEntries([base],'TST01.xlsx',{},'actor');
 assert.equal(report[0].result,'Falha');assert.equal(archived.calls.some(call=>call.action==='insert'),false);
});

test('cadastro surgido entre conferência e gravação exige atenção e impede nova inclusão',async()=>{
 const db=database({existing:true}),report=await importer(db.client).importEntries([base],'TST01.xlsx',{},'actor');
 assert.equal(report[0].result,'Não importado (cadastro mudou)');
 assert.equal(db.calls.some(call=>call.action==='insert'),false);
 assert.deepEqual(rules.reportSummary(report),{imported:0,skipped:0,attention:1});
});

test('CSV de conferência protege fórmulas e mantém aspas, acentos e linhas',()=>{
 const csv=rules.csv([['Código','Detalhe'],['=WEBSERVICE("x")','ação; "x"\nsegunda linha'],[' @SUM(1)','teste']]);
 assert.ok(csv.startsWith('\ufeff'));assert.ok(csv.includes("'="));assert.ok(csv.includes("' @"));assert.ok(csv.includes('""x""'));
});

function receivables(){
 const nodes=new Map();
 const make=key=>{if(!nodes.has(key))nodes.set(key,{innerHTML:'',textContent:'',style:{},dataset:{},querySelectorAll:()=>[],remove(){},querySelector(selector){return make(selector)}});return nodes.get(key)};
 const document={querySelector:make,querySelectorAll:()=>[],createElement:()=>make('modal'),body:{appendChild(){}}};
 const client={auth:{onAuthStateChange(){}}};
 const context={document,Date,window:{IntegralDREShared:{...shared,todayISO:()=> '2026-12-02'},supabase:{createClient:()=>client}},crypto:require('node:crypto').webcrypto};
 vm.runInNewContext(source('financeiro-recebimentos.js'),context);
 return {api:context.window.IntegralReceivables,nodes,make,window:context.window};
}

test('painel usa atraso por data e saldo, com parciais; não confunde status manual futuro',()=>{
 const {api}=receivables();
 const rows=[
  {status:'Pendente',vencimento:'2026-12-01',valor_previsto:100},
  {status:'Inadimplente',vencimento:'2026-12-05',valor_previsto:50},
  {status:'Parcial',vencimento:'2026-12-01',valor_previsto:100,valor_liquidado:40},
  {status:'Pago',vencimento:'2026-12-01',valor_previsto:30,valor_liquidado:30},
  {status:'Pendente',vencimento:'2026-12-01',valor_previsto:10,ativo:false}];
 const result=api.totals(rows);
 assert.equal(result.late,2);assert.equal(result.open,1);assert.equal(result.paid,1);assert.equal(result.expected,280);assert.equal(result.received,70);
 assert.equal(api.parcelStatus(rows[1]),'Pendente');assert.equal(api.parcelStatus(rows[2]),'Parcial · vencida');
});

test('município e detalhe exibem todas parcelas ativas na competência sem ação ambígua de baixa',()=>{
 const {api,make}=receivables(),state=api.getState();
 Object.assign(state,{month:'2026-12',municipios:[city],clientes:[{id:'c',nome:'Cliente',municipio_id:'city'}],parcelas:[
  {id:'p1',cliente_id:'c',numero:1,vencimento:'2026-12-01',valor_previsto:10,status:'Pendente'},
  {id:'p2',cliente_id:'c',numero:2,vencimento:'2026-12-15',valor_previsto:20,status:'Pendente'},
  {id:'p3',cliente_id:'c',numero:3,vencimento:'2026-12-20',valor_previsto:99,status:'Pendente',ativo:false}]});
 api.showMuni('city');assert.match(make('modal').innerHTML,/#1 \/ #2/);assert.match(make('modal').innerHTML,/30,00/);assert.doesNotMatch(make('modal').innerHTML,/#3/);
 api.clientDetail('c');assert.match(make('modal').innerHTML,/2 parcela\(s\)/);assert.match(make('modal').innerHTML,/Parcela #2/);assert.doesNotMatch(make('modal').innerHTML,/id="paidC"/);
});

test('atualização após importação preserva competência e não redesenha outro destino ou sessão',async()=>{
 let calls=0;
 const client={auth:{getSession:async()=>({data:{session:{user:{id:'actor'}}}}),onAuthStateChange(){}}};
 const window={IntegralDREShared:{...shared,allPages:async(_client,table)=>{calls++;return table==='fin_receb_clientes'?[{id:'novo',nome:'Importado'}]:[]}},
  supabase:{createClient:()=>client},IntegralFinanceRouter:{capture:()=>({id:'receivables'}),isCurrent:()=>false}};
 const title={textContent:'Documentos'},content={innerHTML:'Outra tela'},modal={remove(){assert.fail('Modal de resultado não deve ser removido')}};
 const document={querySelector:key=>key==='#title'?title:key==='#content'?content:key==='#recebModal'?modal:null,addEventListener(){}};
 vm.runInNewContext(source('financeiro-recebimentos.js'),{window,document,Date});
 const api=window.IntegralReceivables;api.getState().month='2026-11';
 assert.equal(await api.refreshAfterChange({detail:{actor:'actor'}}),true);
 assert.equal(api.getState().month,'2026-11');assert.equal(api.getState().clientes[0].id,'novo');assert.equal(content.innerHTML,'Outra tela');
 const previous=calls;assert.equal(await api.refreshAfterChange({detail:{actor:'outro'}}),false);assert.equal(calls,previous);
});

test('DRE prevista exclui registros inativos, preservando previsto diferente de saldo em aberto',()=>{
 const data={planExpenses:[{id:'off',origin:'Inativa',total:100,start:'2026-12-15',active:false},{id:'on',origin:'Ativa',total:50,start:'2026-12-15'}],accountPayments:[{id:'paid',due:'2026-12-15',value:30,status:'Paga'},{id:'inactive',due:'2026-12-15',value:999,active:false}],hrPeople:[{id:'hr',name:'Pessoa inativa',currentValue:999,active:false}]};
 const window={IntegralDREShared:shared,addEventListener(){}};
 vm.runInNewContext(source('financeiro-planning-canonical.js'),{window,document:{},db:data,Date});
 const rows=window.integralPlanningRows();
 assert.equal(rows.some(row=>row.origin==='Inativa'||row.origin==='Pessoa inativa'),false);
 assert.equal(rows.filter(row=>row.source==='Contas').length,1);
 assert.equal(rows.find(row=>row.source==='Contas').value,30);
 const model=planning.createModel(data,null,{today:'2026-12-02',start:'2026-12-01',end:'2026-12-31'});
 assert.equal(model.rows.filter(row=>row.source==='Contas'&&row.phase==='open').length,0);
 assert.equal(model.rows.some(row=>row.description==='Inativa'||row.description==='Pessoa inativa'),false);
});

test('Excel DRE informa geração, critérios, fontes por mês e última sincronização ERP',async()=>{
 let book;
 const window={IntegralDREShared:shared,IntegralFinanceCashflowEditor:{allRows:()=>[]},integralPlanningRows:()=>[],addEventListener(){}};
 const context={window,document:{querySelector:()=>null},db:{lastErpFinancialSync:'2026-12-01T12:00:00Z'},user:{role:'Administrador'},XLSX:{...XLSX,writeFile(value){book=value}},Date,alert:message=>assert.fail(message)};
 window.XLSX=context.XLSX;
 vm.runInNewContext(source('financeiro-dre.js'),context);await window.IntegralDRE.exportXlsx();
 assert.ok(book.SheetNames.includes('Critérios e fontes'));
 const rows=XLSX.utils.sheet_to_json(book.Sheets['Critérios e fontes'],{header:1});
 assert.ok(rows.some(row=>row[0]==='Gerado em (UTC)'&&/^\d{4}-/.test(row[1])));
 assert.ok(rows.some(row=>row[0]==='Última sincronização ERP registrada'&&row[1]==='2026-12-01T12:00:00Z'));
 const july=rows.find(row=>row[0]==='2026-07');assert.equal(july[1],'Planilha Fluxo de Caixa 2026');
 const december=rows.find(row=>row[0]==='2026-12');assert.equal(december[1],'Sistema — Fluxo de Caixa');assert.equal(december[2],'Sistema — Planejamento');
 assert.ok(rows.some(row=>String(row[1]).includes('não representa DRE contábil')));
});
