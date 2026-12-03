(function(){
'use strict';
const q=(s,r=document)=>r.querySelector(s),qa=(s,r=document)=>[...r.querySelectorAll(s)];
const cfg=window.ERP_SUPABASE||{};const sb=window.supabase?.createClient(cfg.url,cfg.publishableKey,{auth:{persistSession:true,autoRefreshToken:true}});
let state={municipios:[],clientes:[],parcelas:[],month:new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,7)};
const esc=(v='')=>String(v).replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[m]));
const money=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}),br=v=>v?new Date(v+'T12:00:00').toLocaleDateString('pt-BR'):'—',uid=()=>crypto.randomUUID();
function modal(title,body,save,label='Salvar',beforeClose){q('#recebModal')?.remove();const d=document.createElement('div');d.id='recebModal';d.className='modal-backdrop';d.innerHTML=`<section class="modal"><header class="modal-head"><h3>${esc(title)}</h3><button type="button" class="btn icon ghost" data-close aria-label="Fechar janela">×</button></header><div class="modal-body">${body}</div><footer class="modal-foot"><button type="button" class="btn ghost" data-close>Fechar</button>${save?`<button type="button" class="btn" id="recebSave">${label}</button>`:''}</footer></section>`;document.body.appendChild(d);window.IntegralUI?.setupDialog?.(d,{title,beforeClose});qa('[data-close]',d).forEach(x=>x.onclick=()=>{if(beforeClose?.()!==false)d.remove()});if(save)q('#recebSave',d).onclick=save}
let receivablesOwner,loadOperation;
async function sessionUser(){
  const {data,error}=await sb.auth.getSession();
  if(error)throw error;
  return data?.session?.user?.id;
}
function clearForeignReceivables(_event,session){
  if(!receivablesOwner||session?.user?.id===receivablesOwner)return;
  receivablesOwner=undefined;
  Object.assign(state,{municipios:[],clientes:[],parcelas:[]});
  q('#recebModal')?.remove();
  if(q('#title')?.textContent==='Recebimentos')q('#content')?.replaceChildren();
}
sb?.auth.onAuthStateChange?.(clearForeignReceivables);
async function allRows(table,order){
  if(!sb)throw Error('Supabase não inicializado.');
  const actor=await sessionUser();
  if(!actor)throw Error('Entre novamente para consultar os recebimentos.');
  const rows=await window.IntegralDREShared.allPages(sb,table,'*');
  if(await sessionUser()!==actor)throw Error('A sessão mudou. Abra Recebimentos novamente.');
  if(order!=='id')rows.sort((a,b)=>String(a[order]??'').localeCompare(String(b[order]??''),'pt-BR'));
  return rows;
}
async function load(){
  if(!sb)throw Error('Supabase não inicializado.');
  const actor=await sessionUser();
  if(!actor)throw Error('Entre novamente para consultar os recebimentos.');
  if(loadOperation?.actor===actor)return loadOperation.promise;
  if(receivablesOwner&&receivablesOwner!==actor)clearForeignReceivables(null,{user:{id:actor}});
  receivablesOwner=actor;
  const pending={actor};
  pending.promise=(async()=>{
    const [municipios,clientes,parcelas]=await Promise.all([
      allRows('fin_receb_municipios','nome'),allRows('fin_receb_clientes','nome'),allRows('fin_receb_parcelas','vencimento')
    ]);
    if(await sessionUser()!==actor||receivablesOwner!==actor||loadOperation!==pending){
      throw Error('A sessão mudou. Abra Recebimentos novamente.');
    }
    Object.assign(state,{municipios,clientes,parcelas});
  })().finally(()=>{if(loadOperation===pending)loadOperation=null});
  loadOperation=pending;
  return pending.promise;
}
const activeClientIds=()=>{const off=new Set(state.municipios.filter(m=>m.ativo===false).map(m=>m.id));return new Set(state.clientes.filter(c=>c.ativo!==false&&!off.has(c.municipio_id)).map(c=>c.id))};
const monthRows=()=>{const ids=activeClientIds();return state.parcelas.filter(p=>p.vencimento?.slice(0,7)===state.month&&p.ativo!==false&&ids.has(p.cliente_id))};
function overdue(row){
 const shared=window.IntegralDREShared,today=shared.todayISO();
 return row.ativo!==false&&!['Pago','Cancelado'].includes(row.status)&&Boolean(shared.dateKey(row.vencimento))&&row.vencimento.slice(0,10)<today&&shared.outstanding(row)>0;
}
function parcelStatus(row){
 if(['Pago','Cancelado'].includes(row.status))return row.status;
 if(overdue(row))return row.status==='Parcial'?'Parcial · vencida':'Inadimplente';
 return row.status==='Inadimplente'?'Pendente':row.status||'Pendente';
}
function totals(rows){
 const shared=window.IntegralDREShared,a=rows.filter(p=>p.ativo!==false&&p.status!=='Cancelado'),paid=a.filter(p=>p.status==='Pago'),late=a.filter(overdue),open=a.filter(p=>p.status!=='Pago'&&!overdue(p)&&shared.outstanding(p)>0);
 const sum=(items,fn)=>items.reduce((value,row)=>value+shared.cents(fn(row)),0)/100;
 return {n:a.length,paid:paid.length,late:late.length,open:open.length,expected:sum(a,shared.parcelFaceValue),received:sum(a.filter(p=>['Pago','Parcial'].includes(p.status)),p=>p.valor_liquidado??0),declaradas:sum(a.filter(p=>p.origem_baixa==='manual'),p=>p.valor_liquidado??0),pct:a.length?Math.round(paid.length/a.length*100):0};
}
function render(){if(!q('#content'))return;q('#title').textContent='Recebimentos';const rows=monthRows(),t=totals(rows),trs=state.municipios.filter(m=>m.ativo!==false).map(m=>{const cs=state.clientes.filter(c=>c.municipio_id===m.id&&c.ativo!==false),ids=new Set(cs.map(c=>c.id)),z=totals(rows.filter(p=>ids.has(p.cliente_id)));return`<tr data-muni="${m.id}"><td><b>${esc(m.nome)}</b><small class="muted">${esc(m.uf)}</small></td><td>${cs.length}</td><td>${z.n}<small class="muted">${money(z.expected)}</small></td><td>${z.paid}<small class="muted">${money(z.received)}</small></td><td>${z.open}</td><td>${z.late}</td><td><b>${z.pct}%</b></td><td><button type="button" class="btn small secondary" data-open="${m.id}">Ver clientes</button></td></tr>`}).join('');q('#content').innerHTML=`<div class="toolbar receb-toolbar"><div class="left receb-month-nav"><button type="button" class="btn secondary" id="prevMonth" aria-label="Competência anterior">‹</button><input id="recebMonth" aria-label="Competência dos recebimentos" type="month" value="${state.month}"><button type="button" class="btn secondary" id="nextMonth" aria-label="Próxima competência">›</button></div><div class="right"><button type="button" class="btn secondary" id="recebDelinquency">Relatório de inadimplência</button><button type="button" class="btn secondary" id="importClients">Importar clientes</button><button type="button" class="btn secondary" id="importReport">Importar relatório</button><button type="button" class="btn secondary" id="newMuni">+ Município</button><button type="button" class="btn" id="newClient">+ Cliente</button></div></div><div class="grid cols-4"><div class="card metric"><h3>Parcelas do mês</h3><b>${t.n}</b><small>${money(t.expected)}</small></div><div class="card metric"><h3>Pagas</h3><b>${t.paid}</b><small>${money(t.received)} registrados · ${money(t.declaradas)} em baixas declaradas</small></div><div class="card metric"><h3>Em aberto / inadimplentes</h3><b>${t.open} / ${t.late}</b></div><div class="card metric"><h3>Adimplência</h3><b>${t.pct}%</b></div></div><h3 class="section-title">Municípios — ${state.month.split('-').reverse().join('/')}</h3><div class="table-wrap"><table class="table receb-muni-table"><thead><tr><th>Município</th><th>Clientes</th><th>Parcelas a receber</th><th>Pagas</th><th>Em aberto</th><th>Inadimplentes</th><th>%</th><th></th></tr></thead><tbody>${trs||'<tr><td colspan="8">Nenhum município cadastrado.</td></tr>'}</tbody></table></div>`;q('#recebMonth').onchange=e=>{state.month=e.target.value;render()};q('#prevMonth').onclick=()=>shift(-1);q('#nextMonth').onclick=()=>shift(1);q('#newMuni').onclick=newMuni;q('#newClient').onclick=()=>clientForm();q('#importClients').onclick=importClients;q('#importReport').onclick=importReport;qa('[data-open]').forEach(b=>b.onclick=e=>{e.stopPropagation();showMuni(b.dataset.open)});qa('[data-muni]').forEach(r=>r.onclick=()=>showMuni(r.dataset.muni))}
function shift(n){const[y,m]=state.month.split('-').map(Number),d=new Date(y,m-1+n,1);state.month=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;render()}
function newMuni(){modal('Novo município',`<form id="mf" class="form-grid"><div class="field full"><label>Município</label><input name="nome" required></div><div class="field"><label>UF</label><input name="uf" value="SC" maxlength="2"></div></form>`,async()=>{const f=Object.fromEntries(new FormData(q('#mf'))),r=await sb.from('fin_receb_municipios').insert({nome:f.nome.trim(),uf:f.uf.toUpperCase()});if(r.error)return alert(r.error.message);q('#recebModal').remove();await load();render()})}
function showMuni(id){
 const m=state.municipios.find(x=>x.id===id),cs=state.clientes.filter(c=>c.municipio_id===id&&c.ativo!==false),rows=monthRows();
 modal(`${m?.nome||'Município'} — clientes`,`<div class="receb-detail-head"><span>Competência <b>${state.month.split('-').reverse().join('/')}</b></span><button type="button" class="btn small" id="addHere">+ Cliente</button></div><div class="table-wrap"><table class="table"><thead><tr><th>Cliente</th><th>Parcelas</th><th>Vencimentos</th><th>Status</th><th>Total na competência</th><th></th></tr></thead><tbody>${cs.map(c=>{
  const parcels=rows.filter(x=>x.cliente_id===c.id).sort((a,b)=>String(a.vencimento).localeCompare(String(b.vencimento))||Number(a.numero)-Number(b.numero));
  return `<tr><td><b>${esc(c.nome)}</b><small class="muted">${esc(c.cpf_cnpj||c.codigo||'')}</small></td><td>${parcels.length?parcels.map(p=>'#'+esc(p.numero)).join(' / '):'—'}</td><td>${parcels.length?parcels.map(p=>br(p.vencimento)).join(' / '):'—'}</td><td>${parcels.length?parcels.map(p=>esc(parcelStatus(p))).join(' / '):'Sem parcela'}</td><td>${parcels.length?money(totals(parcels).expected):'—'}</td><td><button type="button" class="btn small secondary" data-client="${c.id}">Abrir</button></td></tr>`;
 }).join('')||'<tr><td colspan="6">Nenhum cliente neste município.</td></tr>'}</tbody></table></div>`,null);
 q('#addHere').onclick=()=>{q('#recebModal').remove();clientForm(null,id)};
 qa('[data-client]').forEach(b=>b.onclick=()=>clientDetail(b.dataset.client));
}
function clientDetail(id){const c=state.clientes.find(x=>x.id===id),parcels=monthRows().filter(x=>x.cliente_id===id),p=parcels.length===1?parcels[0]:null;modal(`Cliente — ${c.nome}`,`<div class="receb-client-actions"><button type="button" class="btn secondary" id="editC">Editar</button>${p&&['Pendente','Inadimplente'].includes(p.status)&&!p.pago_em&&!Number(p.valor_liquidado)?'<button type="button" class="btn secondary" id="paidC">Registrar baixa manual</button><button type="button" class="btn secondary" id="lateC">Marcar inadimplente</button>':''}<button type="button" class="btn danger" id="delC">Excluir</button></div><div class="receb-summary"><span>Contrato ${money(c.valor_global)} · ${c.numero_parcelas||0} × ${money(c.valor_parcela)}</span>${parcels.length?`<span>${parcels.length} parcela(s) · total ${money(totals(parcels).expected)}</span><ul>${parcels.map(item=>`<li>Parcela #${esc(item.numero)} · ${br(item.vencimento)} · <b>${esc(parcelStatus(item))}</b> · ${money(window.IntegralDREShared.parcelFaceValue(item))}</li>`).join('')}</ul><button type="button" class="btn secondary" id="recebOpenAllHistory">Histórico e ações por parcela</button>`:'<span>Sem parcela nesta competência.</span>'}</div>`,null);if(q('#recebOpenAllHistory'))q('#recebOpenAllHistory').onclick=()=>window.IntegralReceivablesHistory?.show?.(id);q('#editC').onclick=()=>{q('#recebModal').remove();clientForm(c)};if(q('#paidC')){q('#paidC').onclick=async event=>{
 const button=event.currentTarget;
 if(!confirm('Confirma a baixa manual pelo valor previsto mais os encargos registrados?'))return;
 button.disabled=true;
 try{
  const {error}=await sb.rpc('financeiro_baixa_manual',{p_id:p.id,p_versao:p.versao,p_status:p.status,p_acao:'baixar',p_motivo:null});
  if(error)throw error;
  q('#recebModal')?.remove();await load();render();
 }catch(error){alert('Não foi possível confirmar a baixa. Reabra a parcela e confira o estado atual. '+(error.message||error));}
 finally{button.disabled=false;}
};q('#lateC').onclick=async()=>{const r=await sb.from('fin_receb_parcelas').update({status:'Inadimplente',pago_em:null,valor_liquidado:0,diferenca:0}).eq('id',p.id).eq('versao',p.versao).select('id').single();if(r.error)return alert(r.error.message);q('#recebModal').remove();await load();render()}}q('#delC').onclick=async()=>{const paidCount=state.parcelas.filter(x=>x.cliente_id===id&&['Pago','Parcial'].includes(x.status)).length;if(paidCount)return alert(`${c.nome} tem ${paidCount} parcela(s) com pagamento registrado. Para não perder o histórico, use "Arquivar" em vez de excluir.`);if(!confirm(`Excluir ${c.nome} e suas parcelas em aberto? Esta ação não pode ser desfeita.`))return;const r=await sb.from('fin_receb_clientes').delete().eq('id',id);if(r.error)return alert(r.error.message);q('#recebModal').remove();await load();render()}}
function clientForm(c=null,muni=null){if(!state.municipios.length)return alert('Cadastre um município primeiro.');const selected=muni||c?.municipio_id||state.municipios[0].id;let inicial,salvando=false;modal(c?'Editar cliente':'Novo cliente',`<form id="cf" class="form-grid"><div class="field"><label>Município</label><select name="municipio_id">${state.municipios.map(m=>`<option value="${m.id}" ${m.id===selected?'selected':''}>${esc(m.nome)}/${m.uf}</option>`).join('')}</select></div><div class="field"><label>Cliente</label><input name="nome" value="${esc(c?.nome||'')}" required></div><div class="field"><label>CPF/CNPJ</label><input name="cpf_cnpj" value="${esc(c?.cpf_cnpj||'')}"></div><div class="field"><label>Código</label><input name="codigo" value="${esc(c?.codigo||'')}"></div><div class="field"><label>Valor global</label><input name="valor_global" type="number" step=".01" value="${c?.valor_global??''}"></div><div class="field"><label>Entrada</label><input name="valor_entrada" type="number" step=".01" value="${c?.valor_entrada??(c?'':0)}"></div><div class="field"><label>Parcelas</label><input name="numero_parcelas" type="number" value="${c?.numero_parcelas??(c?'':24)}"></div><div class="field"><label>Valor parcela</label><input name="valor_parcela" type="number" step=".01" value="${c?.valor_parcela??''}"></div><div class="field"><label>1º vencimento</label><input name="primeiro_vencimento" type="date" value="${c?.primeiro_vencimento||''}" ${c?'':'required'}></div><div class="field"><label>Dia vencimento</label><input name="dia_vencimento" type="number" value="${c?.dia_vencimento??(c?'':15)}"></div></form>`,async()=>{if(salvando)return;const form=q('#cf'),f=Object.fromEntries(new FormData(form)),row={municipio_id:f.municipio_id,nome:f.nome.trim(),cpf_cnpj:f.cpf_cnpj||null,codigo:f.codigo||null,valor_global:Number(f.valor_global||0),valor_entrada:Number(f.valor_entrada||0),numero_parcelas:Number(f.numero_parcelas||1),valor_parcela:Number(f.valor_parcela||0),primeiro_vencimento:f.primeiro_vencimento||null,dia_vencimento:Number(f.dia_vencimento||15)};if(c){
 const alterados=Object.fromEntries(Object.entries(row).filter(([k])=>f[k]!==inicial[k]));
 for(const k of ['numero_parcelas','dia_vencimento'])if(k in alterados)alterados[k]=f[k]===''?null:Number(f[k]);
 if(!Object.keys(alterados).length)return alert('Nenhuma alteração para salvar.');
 salvando=true;
 const janela=q('#recebModal');
 const controles=qa('input:not(:disabled),select:not(:disabled),textarea:not(:disabled),button:not(:disabled)',janela);
 controles.forEach(el=>{el.disabled=true});
 form.setAttribute('aria-busy','true');
 try{
  const r=await sb.from('fin_receb_clientes').update(alterados).eq('id',c.id).select('id').single();
  if(r.error||r.data?.id!==c.id)throw new Error(r.error?.message||'');
 }catch(error){
  alert('Não foi possível confirmar a gravação do cliente. '+(error.message||''));
  return;
 }finally{
  salvando=false;
  controles.forEach(el=>{el.disabled=false});
  form.removeAttribute('aria-busy');
 }
 janela?.remove();
 await load();render();
 return;
}else{const ins=await sb.from('fin_receb_clientes').insert(row).select().single();if(ins.error)return alert(ins.error.message);const d0=new Date(f.primeiro_vencimento+'T12:00:00'),ps=[];for(let i=0;i<row.numero_parcelas;i++){const d=new Date(d0.getFullYear(),d0.getMonth()+i,1,12);d.setDate(Math.min(row.dia_vencimento,new Date(d.getFullYear(),d.getMonth()+1,0).getDate()));ps.push({id:uid(),cliente_id:ins.data.id,numero:i+1,vencimento:d.toISOString().slice(0,10),valor_previsto:row.valor_parcela,status:'Pendente'})}const pr=await sb.from('fin_receb_parcelas').insert(ps);if(pr.error){await sb.from('fin_receb_clientes').delete().eq('id',ins.data.id);return alert('Não foi possível gerar as parcelas; o cliente não foi salvo. '+pr.error.message)}}q('#recebModal').remove();await load();render()},'Salvar',()=>!salvando);if(c)inicial=Object.fromEntries(new FormData(q('#cf')))}
function fileData(file){return new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsDataURL(file)})}
function importClients(){modal('Importar dados clientes',`<div class="form-grid"><div class="field full"><label>Planilha Excel</label><input id="clientsFile" type="file" accept=".xlsx,.xls,.xlsb,.csv"></div><div class="field full"><div class="notice">Importe a base de clientes com município, nome, valores, parcelas e vencimentos.</div></div><div id="clientsStatus" class="field full"></div></div>`,async()=>{const file=q('#clientsFile').files[0];if(!file)return alert('Selecione a planilha.');q('#recebSave').disabled=true;q('#clientsStatus').textContent='Interpretando planilha com IA...';try{const data=await fileData(file),r=await window.IntegralFileUploads.fetch('/api/ai-receivables',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({file:data,fileName:file.name,mode:'clients'})}),raw=await r.text();let j={};try{j=JSON.parse(raw)}catch{throw new Error(`Falha do servidor ao interpretar a planilha (HTTP ${r.status}).`)}if(!r.ok||!j.ok)throw new Error(j.details||j.error||'Falha na importação');let n=0;for(const x of(j.clients||j.entries||[])){const city=String(x.municipio||x.cidade||'').trim(),name=String(x.nome||x.cliente||'').trim();if(!city||!name)continue;let m=state.municipios.find(z=>z.nome.toLowerCase()===city.toLowerCase());if(!m){const mr=await sb.from('fin_receb_municipios').insert({nome:city,uf:String(x.uf||'SC').toUpperCase()}).select().single();if(mr.error)continue;m=mr.data;state.municipios.push(m)}const count=Math.max(1,Number(x.numero_parcelas||x.parcelas||1)),entry=Number(x.valor_entrada||x.entrada||0),global=Number(x.valor_global||0),vp=Number(x.valor_parcela||0)||(global?Math.max(0,(global-entry)/count):0),first=x.primeiro_vencimento||x.vencimento_inicial||null,day=Number(x.dia_vencimento||15),ins=await sb.from('fin_receb_clientes').insert({municipio_id:m.id,nome:name,cpf_cnpj:x.cpf_cnpj||null,codigo:x.codigo||null,valor_global:global||entry+vp*count,valor_entrada:entry,numero_parcelas:count,valor_parcela:vp,primeiro_vencimento:first,dia_vencimento:day}).select().single();if(ins.error)continue;if(first){const d0=new Date(first+'T12:00:00'),ps=[];for(let i=0;i<count;i++){const d=new Date(d0.getFullYear(),d0.getMonth()+i,1,12);d.setDate(Math.min(day,new Date(d.getFullYear(),d.getMonth()+1,0).getDate()));ps.push({id:uid(),cliente_id:ins.data.id,numero:i+1,vencimento:d.toISOString().slice(0,10),valor_previsto:vp,status:'Pendente'})}await sb.from('fin_receb_parcelas').insert(ps)}n++}q('#clientsStatus').innerHTML=`<div class="notice ok"><b>${n}</b> cliente(s) importado(s).</div>`;await load();setTimeout(()=>{q('#recebModal')?.remove();render()},900)}catch(e){q('#clientsStatus').innerHTML=`<div class="notice danger">${esc(e.message)}</div>`;q('#recebSave').disabled=false}},'Importar')}
function importReport(){
 const importer=window.IntegralReceivablesImport;
 if(!importer)return alert('O importador está indisponível. Atualize a página e tente novamente.');
 importer.open();
}
async function refreshAfterChange(event){
 const actor=await sessionUser();
 if(!actor||(event?.detail?.actor&&event.detail.actor!==actor))return false;
 const ticket=window.IntegralFinanceRouter?.capture('receivables');
 const wasVisible=ticket?window.IntegralFinanceRouter.isCurrent(ticket):q('#title')?.textContent==='Recebimentos';
 // Termine uma consulta anterior antes de buscar o estado posterior à alteração.
 if(loadOperation)try{await loadOperation.promise}catch{}
 await load();
 if(await sessionUser()!==actor)return false;
 if(wasVisible&&(!ticket||window.IntegralFinanceRouter.isCurrent(ticket))&&q('#title')?.textContent==='Recebimentos')render();
 return true;
}
document.addEventListener?.('integral-receivables-changed',event=>{refreshAfterChange(event).catch(error=>{
 if(q('#title')?.textContent!=='Recebimentos')return;
 const content=q('#content');if(!content)return;
 const notice=document.createElement('p');notice.className='notice warn';notice.setAttribute('role','status');notice.textContent='Não foi possível atualizar os indicadores. Reabra Recebimentos para conferir os dados atuais. '+String(error.message||error);content.prepend(notice);
})});
async function renderView(){const ticket=window.IntegralFinanceRouter?.capture('receivables');await load();if(ticket&&!window.IntegralFinanceRouter.isCurrent(ticket))return false;render();return true}
window.IntegralReceivables={render:renderView,reload:load,getState:()=>state,allRows,totals,parcelStatus,showMuni,clientDetail,refreshAfterChange};
})();