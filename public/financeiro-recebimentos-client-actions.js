(function(){
'use strict';

const cfg=window.ERP_SUPABASE||{};
const sb=window.supabase?.createClient?.(cfg.url,cfg.publishableKey,{auth:{persistSession:true,autoRefreshToken:true}});
const esc=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[m]));
const money=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const br=v=>v?new Date(v+'T12:00:00').toLocaleDateString('pt-BR'):'—';
const competence=v=>v?`${v.slice(5,7)}/${v.slice(0,4)}`:'—';
let cache={clients:null,municipios:null,at:0},directoryOperation=null,cacheVersion=0,historyRequest=0;
function clearCache(){cacheVersion++;directoryOperation=null;cache={clients:null,municipios:null,at:0};historyRequest++}
window.addEventListener('integral:financeiro-atualizado',clearCache);
document.addEventListener('integral-receivables-changed',clearCache);
sb?.auth?.onAuthStateChange?.(event=>{if(event==='SIGNED_OUT'||event==='SIGNED_IN'||event==='USER_UPDATED')clearCache()});

function ensureStyles(){
 if(document.getElementById('recebHistoryStyles'))return;
 const s=document.createElement('style');s.id='recebHistoryStyles';s.textContent=`
 .receb-client-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(285px,1fr));gap:12px;margin-top:14px}
 .receb-client-card{border:1px solid #d6e2df;border-radius:14px;background:#fff;padding:16px;cursor:pointer;transition:.16s ease;box-shadow:0 1px 2px rgba(0,0,0,.02)}
 .receb-client-card:hover{transform:translateY(-1px);border-color:#8fb8af;box-shadow:0 5px 16px rgba(17,67,59,.08)}
 .receb-client-card-head{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}
 .receb-client-card h4{margin:0;color:#173a34;font-size:16px;line-height:1.25}.receb-client-code{font-size:13px;color:#728b86;margin-top:5px}
 .receb-client-current{margin-top:13px;padding-top:12px;border-top:1px solid #edf2f0;display:grid;grid-template-columns:1fr auto;gap:6px 12px;font-size:13px}
 .receb-status{display:inline-flex;align-items:center;padding:4px 8px;border-radius:999px;font-size:12px;font-weight:700;background:#eef4f2;color:#325f56;white-space:nowrap}
 .receb-status.Pago{background:#e8f5ec;color:#257042}.receb-status.Inadimplente{background:#fff0ed;color:#a43a2c}.receb-status.Pendente{background:#fff7df;color:#8a6a16}
 .receb-card-actions{display:flex;gap:6px;margin-top:12px}.receb-card-actions .btn{flex:1}
 .receb-history-summary{display:grid;grid-template-columns:repeat(4,minmax(110px,1fr));gap:10px;margin-bottom:14px}.receb-history-summary .card{padding:12px}
 .receb-history-summary small{display:block;color:#6e817d;margin-bottom:4px}.receb-history-summary b{font-size:18px;color:#173a34}
 #recebHistoryModal .modal{width:min(1180px,calc(100vw - 32px));max-width:none!important}
 #recebHistoryModal .modal-body{overflow-x:hidden}
 .receb-history-wrap{overflow-x:hidden!important}
 .receb-history-table{width:100%;table-layout:fixed}
 .receb-history-table th,.receb-history-table td{white-space:normal!important;overflow-wrap:anywhere;vertical-align:middle;padding:10px 9px}
 .receb-history-table th:nth-child(1),.receb-history-table td:nth-child(1){width:13%}
 .receb-history-table th:nth-child(2),.receb-history-table td:nth-child(2){width:9%}
 .receb-history-table th:nth-child(3),.receb-history-table td:nth-child(3){width:16%}
 .receb-history-table th:nth-child(4),.receb-history-table td:nth-child(4){width:15%}
 .receb-history-table th:nth-child(5),.receb-history-table td:nth-child(5){width:16%}
 .receb-history-table th:nth-child(6),.receb-history-table td:nth-child(6){width:15%}
 .receb-history-table th:nth-child(7),.receb-history-table td:nth-child(7){width:16%}
 .receb-history-row-ref{background:#f1f8f6}
 .receb-search-wrap{position:relative;min-width:290px}.receb-search-box{display:flex;align-items:center;gap:8px;border:1px solid #cfddda;border-radius:10px;background:#fff;padding:0 10px}.receb-search-box input{border:0!important;outline:0!important;box-shadow:none!important;min-width:240px;background:transparent}.receb-search-results{position:absolute;z-index:10050;left:0;right:0;top:calc(100% + 6px);background:#fff;border:1px solid #d4e0dd;border-radius:12px;box-shadow:0 14px 35px rgba(12,49,43,.16);max-height:360px;overflow:auto;padding:6px}.receb-search-item{display:block;width:100%;text-align:left;border:0;background:transparent;padding:10px;border-radius:8px;cursor:pointer;color:#173a34}.receb-search-item:hover{background:#f1f7f5}.receb-search-item small{display:block;color:#728b86;margin-top:2px}
 @media(max-width:950px){
   #recebHistoryModal .modal{width:calc(100vw - 20px)}
   .receb-history-table{font-size:13px}
   .receb-history-table th,.receb-history-table td{padding:8px 6px}
   .receb-history-table .receb-status{font-size:11px;padding:3px 6px}
 }
 @media(max-width:720px){
   .receb-history-summary{grid-template-columns:repeat(2,1fr)}.receb-search-wrap{min-width:100%;width:100%}.receb-search-box input{min-width:0;width:100%}
   #recebHistoryModal .modal{width:calc(100vw - 12px);max-height:calc(100vh - 12px)}
   #recebHistoryModal .modal-body{padding:12px}
   .receb-history-wrap{border:0!important;overflow:visible!important}
   .receb-history-table,.receb-history-table tbody,.receb-history-table tr,.receb-history-table td{display:block;width:100%!important}
   .receb-history-table thead{display:none}
   .receb-history-table tr{border:1px solid #dbe6e3;border-radius:12px;margin-bottom:10px;padding:8px 10px;background:#fff}
   .receb-history-table tr.receb-history-row-ref{background:#f1f8f6}
   .receb-history-table td{display:grid;grid-template-columns:118px minmax(0,1fr);gap:10px;align-items:center;border:0!important;border-bottom:1px solid #edf2f0!important;padding:7px 2px!important;text-align:right;overflow-wrap:normal}
   .receb-history-table td:last-child{border-bottom:0!important}
   .receb-history-table td::before{content:attr(data-label);font-size:11px;font-weight:700;color:#728b86;text-transform:uppercase;letter-spacing:.02em;text-align:left}
   .receb-history-table td>*{justify-self:end}
   .receb-history-table td b{justify-self:end}
 }
 @media(max-width:430px){
   .receb-history-summary{grid-template-columns:1fr 1fr;gap:7px}.receb-history-summary .card{padding:9px}.receb-history-summary b{font-size:16px}
   .receb-history-table td{grid-template-columns:98px minmax(0,1fr);font-size:13px}
 }
 `;document.head.appendChild(s);
}

async function getDirectory(force=false){
 if(!sb)return {clients:[],municipios:[]};
 if(!force&&cache.clients&&Date.now()-cache.at<30000)return cache;
 if(directoryOperation)return directoryOperation;
 const version=cacheVersion;
 const operation=Promise.all([window.IntegralReceivables.allRows('fin_receb_clientes','nome'),window.IntegralReceivables.allRows('fin_receb_municipios','nome')]).then(([clients,municipios])=>{
  if(version!==cacheVersion)throw Error('A sessão ou os dados mudaram. Pesquise novamente.');
  cache={clients,municipios,at:Date.now()};return cache;
 }).finally(()=>{if(directoryOperation===operation)directoryOperation=null});
 directoryOperation=operation;return operation;
}

function currentReferenceMonth(){return document.querySelector('#recebMonth')?.value||new Date().toISOString().slice(0,7)}

function makeModal(title,body){
 document.querySelector('#recebHistoryModal')?.remove();
 const d=document.createElement('div');d.id='recebHistoryModal';d.className='modal-backdrop';d.style.zIndex='10020';
 d.innerHTML=`<section class="modal"><header class="modal-head"><h3>${esc(title)}</h3><button type="button" class="btn icon ghost" data-history-close aria-label="Fechar janela">×</button></header><div class="modal-body">${body}</div><footer class="modal-foot"><button type="button" class="btn ghost" data-history-close>Fechar</button></footer></section>`;
 document.body.appendChild(d);window.IntegralUI?.setupDialog(d);d.querySelectorAll('[data-history-close]').forEach(b=>b.onclick=()=>d.remove());return d;
}

async function showHistory(clientId){
 if(!sb)return;
 const request=++historyRequest,ticket=window.IntegralFinanceRouter?.capture();
 try{
  const dir=await getDirectory();const client=dir.clients.find(c=>c.id===clientId);if(!client)return;
  const r=await sb.from('fin_receb_parcelas').select('*').eq('cliente_id',clientId).order('vencimento');if(r.error)throw r.error;
  if(request!==historyRequest||ticket&&!window.IntegralFinanceRouter.isCurrent(ticket))return;
  const ps=r.data||[],paid=ps.filter(p=>p.status==='Pago'),late=ps.filter(p=>p.status==='Inadimplente'),open=ps.filter(p=>!['Pago','Inadimplente','Cancelado'].includes(p.status));
  const ref=currentReferenceMonth();
  const body=`<div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;margin-bottom:14px;flex-wrap:wrap"><div><b>${esc(client.nome)}</b><div class="muted">${esc(client.codigo||client.cpf_cnpj||'')}</div></div><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><div class="receb-status">Competência selecionada ${competence(ref+'-01')}</div><button type="button" class="btn small" data-add-parcel>+ Parcela</button></div></div>
  <div class="receb-history-summary"><div class="card"><small>Total de parcelas</small><b>${ps.length}</b></div><div class="card"><small>Pagas</small><b>${paid.length}</b></div><div class="card"><small>Em aberto</small><b>${open.length}</b></div><div class="card"><small>Inadimplentes</small><b>${late.length}</b></div></div>
  <div class="table-wrap receb-history-wrap"><table class="table receb-history-table"><thead><tr><th>Competência</th><th>Parcela</th><th>Vencimento</th><th>Status</th><th>Valor previsto</th><th>Pago em</th><th>Valor registrado</th></tr></thead><tbody>${ps.map(p=>`<tr data-parcela-id="${esc(p.id)}" data-cliente-id="${esc(clientId)}" data-parcela-versao="${esc(p.versao??'')}" data-parcela-status="${esc(p.status??'')}" data-parcela-origem="${esc(p.origem_baixa??'')}" class="${p.vencimento?.slice(0,7)===ref?'receb-history-row-ref':''}"><td data-label="Competência"><b>${competence(p.vencimento)}</b></td><td data-label="Parcela">#${p.numero}</td><td data-label="Vencimento">${br(p.vencimento)}</td><td data-label="Status"><span class="receb-status ${esc(p.status)}">${esc(p.status||'Pendente')}</span>${p.origem_baixa==='manual'?'<small>Baixa declarada</small>':p.origem_baixa==='ailos'?'<small>Retorno bancário</small>':p.origem_baixa==='relatorio'?'<small>Relatório conferido</small>':''}</td><td data-label="Valor previsto">${money(p.valor_previsto)}</td><td data-label="Pago em">${br(p.pago_em)}</td><td data-label="Valor registrado">${['Pago','Parcial'].includes(p.status)?money(p.valor_liquidado??0):'—'}</td></tr>`).join('')||'<tr><td colspan="7">Nenhuma parcela cadastrada para este cliente.</td></tr>'}</tbody></table></div>`;
  const box=makeModal(`Histórico — ${client.nome}`,body);
  box.dataset.planoCliente=client.id;
  box.querySelector('[data-add-parcel]')?.addEventListener('click',()=>addParcel(client,ps));
 }catch(e){alert('Não foi possível carregar o histórico: '+(e.message||e));}
}

/* Lançamento manual de uma parcela (acordo, parcela avulsa, correção de importação). */
function addParcel(client,ps){
 document.querySelector('#recebAddParcel')?.remove();
 const last=[...ps].sort((a,b)=>String(b.vencimento||'').localeCompare(String(a.vencimento||'')))[0];
 const numero=Math.max(0,...ps.map(p=>Number(p.numero||0)))+1;
 let next='';if(last?.vencimento){const [y,m,d]=last.vencimento.split('-').map(Number);const dt=new Date(y,m,1,12);dt.setDate(Math.min(d,new Date(y,m+1,0).getDate()));next=dt.toISOString().slice(0,10)}
 const d=document.createElement('div');d.id='recebAddParcel';d.className='modal-backdrop';d.style.zIndex='10030';
 d.innerHTML=`<section class="modal" style="width:min(520px,96vw)"><header class="modal-head"><h3>Nova parcela — ${esc(client.nome)}</h3><button type="button" class="btn icon ghost" data-close aria-label="Fechar janela">×</button></header><form id="recebAddParcelForm"><div class="modal-body"><div class="form-grid"><div class="field"><label>Número</label><input name="numero" type="number" min="1" value="${numero}" required></div><div class="field"><label>Vencimento</label><input name="vencimento" type="date" value="${next}" required></div><div class="field"><label>Valor previsto</label><input name="valor" type="number" step="0.01" min="0" value="${last?.valor_previsto??''}" required></div><div class="field"><label>Status</label><select name="status"><option>Pendente</option><option>Pago</option><option>Inadimplente</option></select></div><div class="field"><label>Pago em</label><input name="pago_em" type="date"></div><div class="field"><label>Valor pago</label><input name="valor_pago" type="number" step="0.01" min="0"></div></div><div class="notice warn compact" data-msg hidden></div></div><footer class="modal-foot"><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn" type="submit">Salvar parcela</button></footer></form></section>`;
 document.body.appendChild(d);window.IntegralUI?.setupDialog(d);d.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>d.remove());
 const form=d.querySelector('form'),msg=d.querySelector('[data-msg]');
 form.onsubmit=async e=>{e.preventDefault();const f=Object.fromEntries(new FormData(form)),btn=form.querySelector('[type=submit]');const paid=f.status==='Pago';
  if(paid&&!f.pago_em){msg.hidden=false;msg.textContent='Informe a data do pagamento.';return}
  if(ps.some(p=>Number(p.numero)===Number(f.numero)&&p.ativo!==false)&&!confirm(`Já existe a parcela #${f.numero} para este cliente. Salvar mesmo assim?`))return;
  btn.disabled=true;btn.textContent='Salvando...';
  const valor=Number(f.valor||0),row={id:crypto.randomUUID(),cliente_id:client.id,numero:Number(f.numero),vencimento:f.vencimento,valor_previsto:valor,status:f.status,pago_em:paid?f.pago_em:null,valor_liquidado:paid?Number(f.valor_pago||valor):null,diferenca:paid?Number(f.valor_pago||valor)-valor:0};
  const r=await sb.from('fin_receb_parcelas').insert(row).select().single();
  if(r.error){btn.disabled=false;btn.textContent='Salvar parcela';msg.hidden=false;msg.textContent='Não foi possível salvar: '+r.error.message;return}
  d.remove();await showHistory(client.id);try{await window.IntegralReceivables?.reload?.()}catch{}};
}

function reopenMunicipioWhenDeletionFinishes(municipioNome){
 const started=Date.now();const timer=setInterval(()=>{if(Date.now()-started>12000){clearInterval(timer);return;}if(document.querySelector('#recebModal'))return;const rows=[...document.querySelectorAll('[data-muni]')];const row=rows.find(r=>(r.querySelector('td b')?.textContent||'').trim()===municipioNome);if(row){clearInterval(timer);row.click();}},120);
}

function convertMunicipioToCards(){
 const modal=document.querySelector('#recebModal');if(!modal)return;
 const title=(modal.querySelector('.modal-head h3')?.textContent||'').trim();if(!title.endsWith('— clientes'))return;
 const municipioNome=title.replace(/\s*—\s*clientes\s*$/i,'').trim();
 const wrap=modal.querySelector('.table-wrap');if(!wrap||wrap.dataset.cardsReady==='1')return;
 const rows=[...wrap.querySelectorAll('tbody tr')].filter(r=>r.querySelector('button[data-client]'));if(!rows.length)return;
 const cards=document.createElement('div');cards.className='receb-client-cards';
 rows.forEach(row=>{
  const openBtn=row.querySelector('button[data-client]');const id=openBtn?.dataset.client;if(!id)return;
  const tds=row.querySelectorAll('td');const name=tds[0]?.querySelector('b')?.textContent?.trim()||'Cliente';const code=tds[0]?.querySelector('small')?.textContent?.trim()||'';const parcela=tds[1]?.textContent?.trim()||'—';const venc=tds[2]?.textContent?.trim()||'—';const status=tds[3]?.textContent?.trim()||'Sem parcela';const valor=tds[4]?.textContent?.trim()||'—';
  const card=document.createElement('article');card.className='receb-client-card';card.dataset.clientId=id;
  card.innerHTML=`<div class="receb-client-card-head"><div><h4>${esc(name)}</h4><div class="receb-client-code">${esc(code)}</div></div><span class="receb-status ${esc(status)}">${esc(status)}</span></div><div class="receb-client-current"><span>Parcela na competência</span><b>${esc(parcela)}</b><span>Vencimento</span><b>${esc(venc)}</b><span>Valor</span><b>${esc(valor)}</b></div><div class="receb-card-actions"><button type="button" class="btn small secondary" data-card-history>Ver histórico</button><button type="button" class="btn small secondary" data-card-edit>Editar</button><button type="button" class="btn small danger" data-card-delete>Excluir</button></div>`;
  card.addEventListener('click',ev=>{if(ev.target.closest('button'))return;showHistory(id)});
  card.querySelector('[data-card-history]').onclick=()=>showHistory(id);
  card.querySelector('[data-card-edit]').onclick=ev=>{ev.stopPropagation();openBtn.click();setTimeout(()=>document.querySelector('#editC')?.click(),0)};
  card.querySelector('[data-card-delete]').onclick=ev=>{ev.stopPropagation();openBtn.click();setTimeout(()=>{const del=document.querySelector('#delC');if(!del)return;del.click();cache.clients=null;reopenMunicipioWhenDeletionFinishes(municipioNome)},0)};
  cards.appendChild(card);
 });
 wrap.replaceChildren(cards);wrap.dataset.cardsReady='1';
}

function normalizeSearch(value){return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').trim()}
function addSearch(){
 if(document.querySelector('#recebClientSearch')||document.querySelector('#title')?.textContent?.trim()!=='Recebimentos')return;
 const toolbar=document.querySelector('.receb-toolbar');if(!toolbar)return;
 ensureStyles();
 const left=toolbar.querySelector('.left')||toolbar,holder=document.createElement('div');holder.className='receb-search-wrap';holder.id='recebClientSearch';
 holder.innerHTML='<div class="receb-search-box"><span aria-hidden="true">🔎</span><input type="search" aria-label="Buscar cliente por nome, código ou CPF/CNPJ" placeholder="Nome, código ou CPF/CNPJ" autocomplete="off" aria-controls="recebSearchResults" aria-expanded="false"></div><div id="recebSearchResults" class="receb-search-results" role="region" aria-label="Resultados da busca de clientes" aria-live="polite" hidden></div><span class="muted" role="status" aria-live="polite" data-search-status></span>';left.appendChild(holder);
 const input=holder.querySelector('input'),results=holder.querySelector('.receb-search-results'),status=holder.querySelector('[data-search-status]');
 let generation=0,timer;
 const hide=()=>{generation++;clearTimeout(timer);results.hidden=true;input.setAttribute('aria-expanded','false')};
 async function search(term,request){
  try{
   const dir=await getDirectory();if(request!==generation||!holder.isConnected||normalizeSearch(input.value)!==term)return;
   const digits=term.replace(/\D/g,'');
   const found=dir.clients.filter(c=>c.ativo!==false&&([c.nome,c.codigo].some(value=>normalizeSearch(value).includes(term))||digits.length>=3&&String(c.cpf_cnpj||'').replace(/\D/g,'').includes(digits)));
   const shown=found.slice(0,50),municipios=new Map(dir.municipios.map(m=>[m.id,m]));
   results.innerHTML=shown.map(c=>`<button type="button" class="receb-search-item" data-search-client="${esc(c.id)}"><b>${esc(c.nome)}</b><small>${esc(c.codigo||'')} · ${esc(municipios.get(c.municipio_id)?.nome||'Município não informado')}</small></button>`).join('')||'<div class="muted" style="padding:10px">Nenhum cliente encontrado.</div>';
   status.textContent=found.length>50?`${found.length} clientes encontrados. Mostrando os primeiros 50; refine a busca.`:`${found.length} cliente(s) encontrado(s).`;
   results.hidden=false;input.setAttribute('aria-expanded','true');
  }catch(error){if(request!==generation||!holder.isConnected)return;status.textContent='Não foi possível consultar os clientes. Tente novamente.';results.hidden=true;input.setAttribute('aria-expanded','false')}
 }
 input.addEventListener('input',()=>{const term=normalizeSearch(input.value),request=++generation;clearTimeout(timer);results.hidden=true;input.setAttribute('aria-expanded','false');status.textContent='';if(term.length<2)return;timer=setTimeout(()=>search(term,request),180)});
 holder.addEventListener('click',event=>{const button=event.target.closest('[data-search-client]');if(!button)return;hide();input.value=button.querySelector('b')?.textContent||input.value;showHistory(button.dataset.searchClient)});
 holder.addEventListener('focusout',()=>queueMicrotask(()=>{if(!holder.contains(document.activeElement))hide()}));
 holder.addEventListener('keydown',event=>{if(event.key==='Escape'){hide();input.focus()}if(event.key==='ArrowDown'&&event.target===input&&!results.hidden){event.preventDefault();results.querySelector('button')?.focus()}});
}

ensureStyles();
window.IntegralReceivablesHistory={show:showHistory};
window.IntegralUI?.observeReceivables(()=>{convertMunicipioToCards();addSearch()});
})();
