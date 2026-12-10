// FIN-01, FIN-02, FIN-14 e FIN-16: duas sessões no mesmo módulo, conflitos, reconexão, recarga,
// troca de usuário e atualização a partir do servidor. Dados sintéticos.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {fakeModules,copy}=require('./fake-modulos-supabase.cjs');
const source=fs.readFileSync(path.join(__dirname,'../public/financeiro-cloud-storage.js'),'utf8');
const {webcrypto:crypto}=require('node:crypto');
const turn=()=>new Promise(r=>setImmediate(r));
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}};

function shared(server){
 const hooks={},writes=[],receiptCalls=[],receipts=new Map();
 const table=fakeModules(server,{beforeWrite:async row=>{writes.push(row);return (await hooks.write?.(row))||null}});
 async function receipt(args){
  receiptCalls.push(copy(args));
  if(receipts.has(args.p_operacao)){
   const revision=receipts.get(args.p_operacao);
   const row=table.rows([args.p_chave]).data[0];
   return {data:{status:'salvo',dados:row.dados,revisao:row.revisao,repetido:true,revisao_operacao:revision},error:null};
  }
  const result=await table.save(args);
  if(result.data?.status==='salvo'){
   receipts.set(args.p_operacao,result.data.revisao);
   if(await hooks.loseReply?.(args))return {data:null,error:{message:'Failed to fetch'}};
  }
  return result;
 }
 return {server,table,receipt,hooks,writes,receiptCalls};
}
const drafts=store=>[...store.entries()].filter(([k])=>k.startsWith('integral_fin_pendente_v3:')).map(([,v])=>JSON.parse(v));
async function client(world,{uid='u1',admin=false,store=new Map(),local={},versioned=true,receipt=true,modal=false,hidden={},projected=null}={}){
 const listeners={};
 const context={console:{log(){},warn(){},error(){}},structuredClone,crypto,
  db:copy(local),user:{role:admin?'Administrador':'Funcionário',erpId:uid,name:uid},
  localStorage:{get length(){return store.size},key:i=>[...store.keys()][i]??null,getItem:k=>store.get(k)??null,
   setItem:(k,v)=>{if(world.hooks.full?.(k))throw Error('QuotaExceededError');store.set(k,v)},removeItem:k=>store.delete(k)},
  setTimeout(){return 1},clearTimeout(){},setInterval(){return 1},clearInterval(){},
  navigator:{onLine:true},
  document:{dispatchEvent(){},querySelector:q=>modal&&q==='.modal-backdrop'?{}:null,activeElement:null,addEventListener(){}},
  CustomEvent:function(){},render(){context.renders++},renders:0,addEventListener(){},
  save(){store.set('integral_fin_v1',JSON.stringify(context.db))}};
 context.window=context;
 let auth=null;const sessionRef={uid};
 context.IntegralERP={sb:{
  auth:{getSession:async()=>({data:{session:sessionRef.uid?{user:{id:sessionRef.uid},access_token:'t'}:null}}),onAuthStateChange(fn){auth=fn}},
  from(){return{select:cols=>{
   if(!versioned&&/revisao/.test(cols))return {then:(ok,f)=>Promise.resolve({data:null,error:{code:'42703',message:'column financeiro_estado_modulos.revisao does not exist'}}).then(ok,f),in:async()=>({data:null,error:{code:'42703',message:'column revisao does not exist'}})};
   const vis=r=>({...r,data:r.data.filter(x=>!(hidden[sessionRef.uid]||[]).includes(x.chave))});   // RLS por usuário
   return {then:(ok,f)=>Promise.resolve(vis(world.table.rows())).then(ok,f),in:async(_c,keys)=>vis(world.table.rows(keys))};
  },upsert:async rows=>{for(const r of rows){world.writes.push({chave:r.chave,dados:r.dados,legado:true});world.server[r.chave]=copy(r.dados)}return {error:null}}}},
  rpc:async(name,args)=>{
   if(name==='is_admin')return {data:typeof admin==='function'?admin(sessionRef.uid):admin,error:null};
   if(name==='financeiro_salvar_modulo_com_recibo')return versioned&&receipt?world.receipt(args):{data:null,error:{code:'PGRST202'}};
   if(name==='financeiro_salvar_modulo')return versioned?world.table.save(args):{data:null,error:{code:'PGRST202',message:'Could not find the function public.financeiro_salvar_modulo'}};
   if(name==='financeiro_listar_modulos_visiveis')return projected?projected(args):{data:null,error:{code:'PGRST202'}};
   if(name==='financeiro_salvar_modulo_visivel')return world.table.save(args);
   if(name==='financeiro_guardar_arquivo')return {data:'arq',error:null};
   return {data:null,error:{message:'rpc inesperada '+name}};
  }
 }};
 vm.createContext(context);vm.runInContext(source,context);
 const api=context.IntegralFinanceCloudStorage;assert.equal(await api.initialize(),true);
 return {context,api,store,signOut:()=>{sessionRef.uid=null;auth?.('SIGNED_OUT',null)},signIn:id=>{sessionRef.uid=id;auth?.('SIGNED_IN',{user:{id}})},setModal:v=>{modal=v}};
}
const base=()=>({trips:[{id:1,city:'A',status:'Planejada',assigned:[1]},{id:2,city:'B',status:'Planejada',assigned:[2]}],tripExpenses:[{id:10,tripId:1,value:5}]});

test('duas sessões salvando registros diferentes ao mesmo tempo: as duas alterações permanecem',async()=>{
 const world=shared(base());
 const a=await client(world,{uid:'a'}),b=await client(world,{uid:'b'});
 const gate=deferred();let paused=false;
 world.hooks.write=async row=>{if(!paused&&row.dados[0]?.city==='A-editado'){paused=true;await gate.promise}};
 a.context.db.trips[0].city='A-editado';b.context.db.trips[1].city='B-editado';
 const pa=a.api.push();await turn();                    // A leu a revisão 1 e está no meio da gravação
 assert.equal(await b.api.push(),true);                 // B grava a revisão 2 nesse intervalo
 gate.resolve();assert.equal(await pa,true);            // A recebe conflito, mescla e grava a revisão 3
 assert.deepEqual(world.server.trips.map(t=>t.city),['A-editado','B-editado']);
 assert.equal(world.table.rev('trips'),3);
 assert.equal(a.api.conflicts().length,0);
 assert.deepEqual(copy(a.context.db.trips),world.server.trips,'A já vê a alteração de B');
 assert.equal(await b.api.refresh(),true);assert.deepEqual(copy(b.context.db.trips),world.server.trips,'B recebe a de A');
});

test('duas sessões no mesmo campo: o segundo vê conflito, ninguém é sobrescrito em silêncio',async()=>{
 const world=shared(base());
 const a=await client(world,{uid:'a'}),b=await client(world,{uid:'b'});
 a.context.db.trips[0].status='Em andamento';assert.equal(await a.api.push(),true);
 b.context.db.trips[0].status='Concluída';b.context.db.trips[0].city='A2';assert.equal(await b.api.push(),true);
 assert.equal(world.server.trips[0].status,'Em andamento','valor salvo antes permanece');
 assert.equal(world.server.trips[0].city,'A2','campo sem conflito é gravado');
 const c=b.api.conflicts();assert.equal(c.length,1);assert.equal(c[0].local,'Concluída');assert.equal(c[0].servidor,'Em andamento');
 assert.equal(b.api.status(),'conflito');
 assert.equal(b.api.resolveConflict(c[0].id,false),true);assert.equal(b.api.conflicts().length,0);
 assert.equal(world.server.trips[0].status,'Em andamento');
});

test('exclusão concorrente com edição: o registro editado é mantido e o conflito informado',async()=>{
 const world=shared(base());
 const a=await client(world,{uid:'a',admin:true}),b=await client(world,{uid:'b'});
 a.context.db.trips.splice(1,1);assert.equal(await a.api.push(),true);
 assert.equal(world.server.trips.length,1);
 b.context.db.trips[1].city='B editada depois';assert.equal(await b.api.push(),true);
 assert.deepEqual(world.server.trips.map(t=>t.id),[1,2],'edição não se perde');
 assert.equal(b.api.conflicts()[0].tipo,'excluido-no-servidor-alterado-aqui');
 // o inverso: B exclui, A tinha editado (lado servidor) — a edição permanece
 const w2=shared(base()),x=await client(w2,{uid:'x'}),y=await client(w2,{uid:'y',admin:true});
 x.context.db.trips[1].city='editada';await x.api.push();
 y.context.db.trips.splice(1,1);await y.api.push();
 assert.equal(w2.server.trips.find(t=>t.id===2).city,'editada');
 assert.equal(y.api.conflicts()[0].tipo,'excluido-aqui-alterado-no-servidor');
});

test('nenhum sucesso sem confirmação do servidor; queda de conexão guarda e reenvia',async()=>{
 const world=shared(base());const store=new Map();
 const a=await client(world,{uid:'a',store});
 world.hooks.write=()=>({message:'Failed to fetch'});
 a.context.db.trips[0].city='offline';a.context.save();
 assert.equal(await a.api.push(),false,'falha de rede não é sucesso');
 assert.equal(a.api.status(),'falha');assert.equal(world.server.trips[0].city,'A');
 assert.equal(drafts(store)[0].local[0].city,'offline');
 // Recarrega a página (mesmo navegador, mesma pessoa) com a conexão de volta.
 delete world.hooks.write;world.server.trips[1].city='B-servidor';
 const again=await client(world,{uid:'a',store,local:JSON.parse(store.get('integral_fin_v1'))});
 assert.equal(await again.api.push(),true);
 assert.deepEqual(world.server.trips.map(t=>t.city),['offline','B-servidor'],'rascunho reaplicado sobre a versão nova');
 assert.equal(drafts(store).length,0,'rascunho apagado depois de confirmado');
});

test('resposta sem confirmação explícita não é tratada como salvo',async()=>{
 const world=shared(base());const a=await client(world,{uid:'a'});
 world.table.save=async()=>({data:null,error:null});
 a.context.db.trips[0].city='x';assert.equal(await a.api.push(),false);
});

test('persistência após recarga: a outra pessoa vê o dado gravado',async()=>{
 const world=shared(base());
 const a=await client(world,{uid:'a'});a.context.db.tripExpenses.push({id:11,tripId:1,value:7});assert.equal(await a.api.push(),true);
 const b=await client(world,{uid:'b'});assert.deepEqual(copy(b.context.db.tripExpenses).map(e=>e.id),[10,11]);
});

test('quota local esgotada não bloqueia recibo de despesa e reenvio após perder resposta',async()=>{
 const world=shared(base()),a=await client(world,{uid:'a'});
 world.hooks.full=()=>true;
 let lost=false;
 world.hooks.loseReply=()=>{if(lost)return false;lost=true;return true};
 const item={id:'despesa-test',tripId:1,value:7,file:{storageBucket:'documentos',storagePath:'a/financeiro-viagens/sintetico.pdf'}};
 a.context.db.tripExpenses.push(item);
 assert.equal(await a.api.syncNow(),false);
 assert.equal(a.api.tripRecordConfirmed('tripExpenses',item.id,item),false);
 assert.equal(await a.api.syncNow(),true);
 assert.equal(a.api.tripRecordConfirmed('tripExpenses',item.id,item),true);
 assert.equal(world.receiptCalls[0].p_operacao,world.receiptCalls[1].p_operacao);
 assert.equal(world.server.tripExpenses.filter(row=>row.id===item.id).length,1);
});

test('troca de usuário: cache de outra pessoa não entra na mescla; logout limpa e guarda rascunho só para o dono',async()=>{
 const world=shared(base());const store=new Map();
 const a=await client(world,{uid:'a',store,admin:true,local:{hrPeople:[{id:1,name:'Pessoa sintética'}]}});
 assert.deepEqual(world.server.hrPeople,[{id:1,name:'Pessoa sintética'}]);
 world.hooks.write=()=>({message:'Failed to fetch'});
 a.context.db.trips[0].city='rascunho de A';a.context.save();await a.api.push();
 a.signOut();
 assert.equal(store.has('integral_fin_v1'),false,'cache compartilhado removido no logout');
 assert.deepEqual(copy(a.context.db.trips),[],'dados fora da memória');
 assert.equal(drafts(store)[0].local[0].city,'rascunho de A','rascunho guardado para A');
 delete world.hooks.write;
 // Outra pessoa (sem acesso a RH) entra no mesmo navegador, com cache antigo de A ainda presente.
 store.set('integral_fin_v1',JSON.stringify({trips:[{id:1,city:'rascunho de A'}],hrPeople:[{id:9,name:'cache antigo'}],planRevenues:[{id:1}]}));store.set('integral_fin_v1_dono','a');
 const b=await client(world,{uid:'b',store,local:JSON.parse(store.get('integral_fin_v1'))});
 assert.equal(b.context.db.trips[0].city,'A','B não herda o rascunho de A');
 assert.ok(!JSON.stringify(b.context.db).includes('cache antigo'),'nada do cache de A fica na memória de B');
 assert.equal(await b.api.push(),true);assert.equal(world.server.trips[0].city,'A');
 assert.equal(world.server.planRevenues,undefined,'nada do cache de A é criado no servidor');
 // A volta: o rascunho é reaplicado.
 const a2=await client(world,{uid:'a',store,admin:true});
 assert.equal(await a2.api.push(),true);assert.equal(world.server.trips[0].city,'rascunho de A');
});

test('FIN-02: atualização remota aplicada sem ciclo de gravação e sem perder edição local pendente',async()=>{
 const world=shared(base());
 const a=await client(world,{uid:'a'});const writes=world.writes.length;
 world.server.trips[1].city='remoto';
 a.context.db.trips[0].city='local pendente';
 assert.equal(await a.api.refresh(),true);
 assert.equal(a.context.db.trips[1].city,'remoto');assert.equal(a.context.db.trips[0].city,'local pendente');
 assert.equal(world.writes.length,writes,'atualizar não grava nada');
 assert.equal(await a.api.refresh(),false,'sem revisão nova, nada a fazer (evento duplicado)');
 assert.equal(await a.api.push(),true);assert.deepEqual(world.server.trips.map(t=>t.city),['local pendente','remoto']);
 assert.equal(await a.api.refresh(),false,'a própria gravação não volta como mudança remota');
});

test('FIN-02: com formulário aberto a atualização espera; depois aplica',async()=>{
 const world=shared(base());const a=await client(world,{uid:'a',modal:true});
 const before=a.context.renders;world.server.trips[0].city='remoto';
 assert.equal(await a.api.refresh(),false);assert.equal(a.context.db.trips[0].city,'A');assert.equal(a.context.renders,before);
 a.setModal(false);assert.equal(await a.api.refresh(),true);assert.equal(a.context.db.trips[0].city,'remoto');assert.ok(a.context.renders>before);
});

test('sem a migration de revisão, o rascunho permanece e nenhuma gravação usa UPSERT',async()=>{
 const world=shared(base()),store=new Map();const a=await client(world,{uid:'a',versioned:false,store});
 a.context.db.trips[0].city='compat';assert.equal(await a.api.push(),false);
 assert.equal(world.server.trips[0].city,'A');assert.equal(world.writes.length,0);
 assert.equal(drafts(store)[0].local[0].city,'compat');
});

test('transição com RPC antiga ainda exige revisão e só aceita confirmação explícita',async()=>{
 const world=shared(base());const a=await client(world,{uid:'a',receipt:false});
 a.context.db.trips[0].city='compat';assert.equal(await a.api.push(),true);
 assert.equal(world.server.trips[0].city,'compat');assert.equal(world.writes.at(-1).legado,undefined);
});

test('timeout no fallback versionado não reaplica uma mudança que o servidor divergiu depois',async()=>{
 const world=shared(base()),store=new Map(),a=await client(world,{uid:'a',store,receipt:false});
 const save=world.table.save;
 world.table.save=async args=>{await save(args);return {error:{message:'Failed to fetch'}}};
 a.context.db.trips[0].city='Enviado';
 assert.equal(await a.api.push(),false);
 assert.equal(world.server.trips[0].city,'Enviado');
 world.server.trips[0].city='Alteração posterior';
 world.table.save=save;
 assert.equal(await a.api.push(),false);
 assert.equal(world.server.trips[0].city,'Alteração posterior');
 assert.equal(world.writes.length,1);
 assert.equal(drafts(store)[0].operation.mode,'legado');
 assert.equal(drafts(store)[0].local[0].city,'Enviado');
});

test('erro permanente: aviso não manda recarregar; descartar volta à versão do servidor',async()=>{
 const world=shared(base());const a=await client(world,{uid:'a'});
 world.hooks.write=()=>({code:'42501',message:'Somente ADM pode aprovar.'});
 a.context.db.trips[0].status='Aprovada';assert.equal(await a.api.push(),false);
 assert.equal(a.api.status(),'falha');assert.equal(a.context.db.trips[0].status,'Aprovada','alteração local preservada até a pessoa decidir');
});

test('recusa de orçamento fechado (40001 ou PT409) bloqueia o módulo com aviso, sem nova tentativa automática',async()=>{
 for(const code of ['40001','PT409']){
  const world=shared({...base(),budgetRecords:[{id:1,name:'Orçamento sintético',status:'Fechado'}]});const a=await client(world,{uid:'a'});
  const timers=[];a.context.setTimeout=(_fn,ms)=>{timers.push(ms);return 1};
  world.hooks.write=row=>row.chave==='budgetRecords'?{code,message:'Um orçamento foi fechado. Atualize a tela antes de salvar.'}:null;
  a.context.db.budgetRecords[0].name='Edição sobre versão antiga';a.context.db.trips[0].city='A-editado';
  assert.equal(await a.api.push(),false);
  assert.equal(a.api.status(),'falha');
  assert.ok(!timers.includes(5000),'sem repetição a cada 5 s: '+code);
  assert.equal(world.server.trips[0].city,'A-editado','os demais módulos continuam sendo salvos');
  assert.equal(a.context.db.budgetRecords[0].name,'Edição sobre versão antiga','alteração local preservada até a pessoa decidir');
  const writes=world.writes.length;
  assert.equal(await a.api.push(),false);
  assert.equal(world.writes.length,writes,'módulo bloqueado não é reenviado sem nova edição');
  assert.equal(world.server.budgetRecords[0].name,'Orçamento sintético');
 }
});

// ---- Regressões da revisão de 21/10/2026 ----
test('ordem das chaves do jsonb: depois de salvar nada fica pendente nem é regravado; exclusão alheia não ressuscita',async()=>{
 const world=shared(base());const store=new Map();
 const a=await client(world,{uid:'a',store}),b=await client(world,{uid:'b'});
 a.context.db.trips.push({id:3,city:'C',status:'Planejada',start:'2026-11-01',sector:'Comercial',assigned:[]});
 assert.equal(await a.api.push(),true);
 const writes=world.writes.length;
 assert.equal(await a.api.push(),true);assert.equal(world.writes.length,writes,'nada é reenviado');
 assert.equal(drafts(store).length,0,'sem rascunho pendente');
 await b.api.refresh();b.context.db.trips=b.context.db.trips.filter(t=>t.id!==3);assert.equal(await b.api.push(),true);
 assert.equal(await a.api.refresh(),true);await a.api.push();
 assert.deepEqual(world.server.trips.map(t=>t.id),[1,2],'registro excluído por B continua excluído');
 assert.equal(a.api.conflicts().length,0,'sem conflito falso');
});

test('troca de usuário na mesma aba: módulos sem acesso ficam vazios, não somem',async()=>{
 const world=shared({...base(),hrPeople:[{id:1,name:'Pessoa sintética'}],accounts:[{id:1}]});
 const a=await client(world,{uid:'a',admin:u=>u==='a',hidden:{b:['hrPeople','accounts']}});
 assert.equal(a.context.db.hrPeople.length,1);
 a.signOut();a.signIn('b');await a.api.initialize();
 assert.deepEqual(copy(a.context.db.hrPeople),[],'dados de RH de A não ficam para B');
 assert.ok(Array.isArray(a.context.db.accounts),'chave mantida como lista vazia (telas legadas fazem .filter)');
 assert.equal(a.context.db.trips.length,2);
});

test('Solicitações (gravadas pela RPC própria) nunca ficam pendentes nem viram rascunho',async()=>{
 const world=shared({...base(),invoiceRequests:[]});const store=new Map();
 const a=await client(world,{uid:'a',store});
 a.context.db.invoiceRequests=[{id:'r1',status:'Pendente'}];a.context.save();
 assert.equal(drafts(store).length,0);
 world.server.invoiceRequests=[{id:'r1',status:'Aprovada'}];
 assert.equal(await a.api.refresh(),true);assert.equal(a.context.db.invoiceRequests[0].status,'Aprovada');
 assert.equal(a.api.conflicts().length,0);
});

test('logout durante um envio: o restante não é gravado com a sessão seguinte',async()=>{
 const world=shared(base());const a=await client(world,{uid:'a'});
 const gate=deferred();let first=true;
 world.hooks.write=async()=>{if(first){first=false;await gate.promise}};
 a.context.db.trips[0].city='x';a.context.db.tripExpenses[0].value=99;
 const p=a.api.push();await turn();
 a.signOut();gate.resolve();await p;
 assert.equal(world.server.tripExpenses[0].value,5,'segundo módulo não foi enviado depois do logout');
 assert.equal(world.writes.filter(w=>w.chave==='tripExpenses').length,0);
});

test('ids duplicados no servidor não fundem registros diferentes',async()=>{
 const world=shared({trips:[{id:1,city:'A'},{id:1,city:'B'}]});const a=await client(world,{uid:'a'});
 world.server.trips=[{id:1,city:'A'},{id:1,city:'B2'}];
 assert.equal(await a.api.refresh(),true);
 assert.deepEqual(copy(a.context.db.trips).map(t=>t.city),['A','B2']);
 assert.equal(await a.api.push(),true);assert.deepEqual(world.server.trips.map(t=>t.city),['A','B2']);
});

test('conflito no módulo inteiro não oferece reaplicar (desfaria o trabalho dos outros)',async()=>{
 const world=shared({lastErpSyncReason:'a'});const a=await client(world,{uid:'a',admin:true});
 world.server.lastErpSyncReason='servidor';a.context.db.lastErpSyncReason='local';
 assert.equal(await a.api.push(),true);
 const c=a.api.conflicts();assert.equal(c.length,1);assert.deepEqual(copy(c[0].path),[]);
 assert.equal(a.api.resolveConflict(c[0].id,true),false);assert.equal(world.server.lastErpSyncReason,'servidor');
 assert.equal(a.api.resolveConflict(c[0].id,false),true);
});

test('função versionada fora do ar por instantes não derruba para o UPSERT sem versão',async()=>{
 const world=shared(base());const a=await client(world,{uid:'a'});
 const save=world.table.save;let fail=true;
 world.table.save=async args=>fail?{data:null,error:{code:'PGRST202',message:'Could not find the function public.financeiro_salvar_modulo'}}:save(args);
 a.context.db.trips[0].city='depois';
 assert.equal(await a.api.push(),false);assert.equal(world.writes.some(w=>w.legado),false,'nada pelo caminho antigo');
 fail=false;assert.equal(await a.api.push(),true);assert.equal(world.server.trips[0].city,'depois');
});

test('revogação de atribuição atualiza a projeção sem reenviar rascunho com registro oculto',async()=>{
 const world=shared(base()), store=new Map();
 let visible=world.server.trips;
 const projected=()=>({data:[{chave:'trips',revisao:1,dados:copy(visible)}],error:null});
 const session=await client(world,{uid:'colaborador',store,projected});
 session.context.db.trips[0].city='Rascunho preservado';
 visible=[world.server.trips[1]];
 assert.equal(await session.api.refresh(),true);
 assert.deepEqual(copy(session.context.db.trips),visible);
 const key=[...store.keys()].find(k=>k.startsWith('integral_fin_rascunho_acesso_restrito_v2:colaborador:trips:'));
 assert.equal(JSON.parse(store.get(key)).local[0].city,'Rascunho preservado');
 assert.equal(await session.api.push(),true);
 assert.equal(world.writes.length,0);
});

test('duas abas do mesmo usuário preservam rascunhos independentes antes de recuperar',async()=>{
 const world=shared(base()),store=new Map();
 const a=await client(world,{uid:'a',store}),b=await client(world,{uid:'a',store});
 a.context.db.trips[0].city='Rascunho A';a.context.save();
 b.context.db.trips[1].city='Rascunho B';b.context.save();
 assert.equal(drafts(store).length,2);
 const next=await client(world,{uid:'a',store});
 assert.deepEqual(copy(next.context.db.trips).map(t=>t.city),['Rascunho A','Rascunho B']);
 assert.equal(await next.api.push(),true);
 assert.deepEqual(world.server.trips.map(t=>t.city),['Rascunho A','Rascunho B']);
});

test('perda da resposta, recarga e edição alheia mantêm a operação confirmada sem reaplicá-la',async()=>{
 const world=shared(base()),store=new Map(),a=await client(world,{uid:'a',store});
 world.hooks.loseReply=()=>true;
 a.context.db.trips[0].city='Primeiro nome';await a.api.push();
 a.context.db.trips[1].city='Edição depois do envio';a.context.save();
 delete world.hooks.loseReply;
 world.server.trips[0].city='Nome posterior do servidor';
 const recovered=await client(world,{uid:'a',store});
 assert.equal(await recovered.api.push(),true);
 assert.equal(world.receiptCalls[1].p_operacao,world.receiptCalls[0].p_operacao);
 assert.deepEqual(world.server.trips.map(t=>t.city),['Nome posterior do servidor','B']);
 assert.equal(await recovered.api.push(),true);
 assert.deepEqual(world.server.trips.map(t=>t.city),['Nome posterior do servidor','Edição depois do envio']);
 assert.equal(recovered.api.conflicts().length,0);
});

test('recuperação do recibo também preserva rascunho comum do mesmo módulo criado em outra aba',async()=>{
 const world=shared(base()),store=new Map();
 const a=await client(world,{uid:'a',store}),b=await client(world,{uid:'a',store});
 b.context.db.trips[1].city='Outra aba';b.context.save();
 world.hooks.loseReply=()=>true;
 a.context.db.trips[0].city='Confirmado, resposta perdida';
 assert.equal(await a.api.push(),false);
 delete world.hooks.loseReply;
 world.server.trips[0].city='Alteração posterior';
 const c=await client(world,{uid:'a',store});
 assert.equal(await c.api.push(),true);
 assert.equal(await c.api.push(),true);
 assert.deepEqual(world.server.trips.map(t=>t.city),['Alteração posterior','Outra aba']);
});

test('falha de quota impede substituir a edição por um conflito sem cópia persistida',async()=>{
 const world=shared(base()),store=new Map(),a=await client(world,{uid:'a',store});
 a.context.db.trips[0].city='Edição local';
 world.server.trips[0].city='Edição remota';
 world.hooks.full=k=>k.startsWith('integral_fin_conflitos_v3:');
 assert.equal(await a.api.push(),false);
 assert.equal(a.api.status(),'rascunho');
 assert.equal(a.context.db.trips[0].city,'Edição local');
 assert.equal(drafts(store)[0].local[0].city,'Edição local');
 delete world.hooks.full;
 assert.equal(await a.api.push(),true);
 assert.equal(a.api.conflicts()[0].local,'Edição local');
});

test('rascunho v2 fica disponível para reversão e é conciliado só uma vez pelo cliente novo',async()=>{
 const world=shared(base()),store=new Map(),original=JSON.stringify({uid:'a',keys:{
  trips:{base:JSON.stringify(world.server.trips),revisao:1,local:world.server.trips.map((t,i)=>i? t : {...t,city:'Rascunho v2'})}
 }});
 store.set('integral_fin_pendente_v2:a',original);
 const a=await client(world,{uid:'a',store});
 assert.equal(await a.api.push(),true);
 assert.equal(world.server.trips[0].city,'Rascunho v2');
 assert.equal(store.get('integral_fin_pendente_v2:a'),original);
 world.server.trips[0].city='Nova revisão';
 const b=await client(world,{uid:'a',store});
 assert.equal(b.context.db.trips[0].city,'Nova revisão');
 assert.equal(b.api.conflicts().length,0);
});

test('migrar módulo legado ainda não existente preserva IDs repetidos e multiplicidade',async()=>{
 const world=shared({}),store=new Map(),x={id:1,city:'A'},y={id:1,city:'B'};
 store.set('integral_fin_v1',JSON.stringify({trips:[x,x]}));
 store.set('integralFinanceiro',JSON.stringify({trips:[x,y]}));
 await client(world,{uid:'a',admin:true,local:{trips:[x,x]},store});
 assert.deepEqual(world.server.trips,[x,x,y]);
});

test('navegador que se declara offline por engano: a alteração é enviada mesmo assim',async()=>{
 const world=shared(base());
 const a=await client(world,{uid:'a'});
 a.context.navigator.onLine=false;                      // falso negativo: a rede funciona
 a.context.db.trips[0].city='A-editado';
 assert.equal(await a.api.push(),true);
 assert.equal(world.server.trips[0].city,'A-editado');
 assert.equal(a.api.status(),'salvo');
});

test('sem conexão de fato: a alteração fica pendente neste navegador e é enviada ao reconectar',async()=>{
 const world=shared(base());
 const a=await client(world,{uid:'a'});
 const rpc=a.context.IntegralERP.sb.rpc;
 a.context.navigator.onLine=false;
 a.context.IntegralERP.sb.rpc=async name=>name==='financeiro_salvar_modulo_com_recibo'
  ?{data:null,error:{message:'Failed to fetch'}}:rpc(name);
 a.context.db.trips[0].city='A-editado';
 assert.equal(await a.api.push(),false);
 assert.equal(a.api.status(),'pendente');
 assert.equal(world.server.trips[0].city,'A','nada foi gravado');
 assert.equal(drafts(a.store).some(d=>d.chave==='trips'&&d.local[0].city==='A-editado'),true,'rascunho preservado');
 a.context.navigator.onLine=true;a.context.IntegralERP.sb.rpc=rpc;
 assert.equal(await a.api.push(),true);
 assert.equal(world.server.trips[0].city,'A-editado');
 assert.equal(world.table.rev('trips'),2,'uma única gravação, sem duplicar a operação');
});
