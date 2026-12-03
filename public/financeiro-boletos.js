/* A geração usa as mesmas fin_receb_parcelas consultadas pelo Integração. */
(function(){
'use strict';
const q=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const C=window.AilosCNAB,cfg=window.ERP_SUPABASE,sb=window.supabase.createClient(cfg.url,cfg.publishableKey);
const today=()=>new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'}),money=v=>Number(v).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
let state={},clientes=[],parcelas=[],aba='emitir',busy=false,busca='',cliente=null,modo='existentes',pedido=null,preview=null,enderecoOrigem='ausente';
async function rpc(acao,dados={}){const r=await sb.rpc('financeiro_ailos',{acao,dados});if(r.error)throw Object.assign(Error(r.error.code==='PGRST202'?'A instalação bancária ainda não foi aplicada ao banco de dados.':r.error.message),{code:r.error.code});return r.data;}
function selectClient(data){cliente=data.cliente;clientes=[cliente];parcelas=data.parcelas;state.pagadores[cliente.id]=data.pagador||{};enderecoOrigem=data.origem||'ausente';}
async function reload(){state=await rpc('painel');if(cliente){const data=await rpc('cliente',{id:cliente.id});selectClient(data);}}
function message(s,error=false){const el=q('#ailosMessage');if(el){el.className=error?'ailos-error':'ailos-notice';el.textContent=s;}}
async function action(fn){if(busy)return;busy=true;document.querySelectorAll('#ailosPanel button').forEach(b=>b.disabled=true);try{await fn();}catch(e){message(e.message,true);}finally{busy=false;document.querySelectorAll('#ailosPanel button').forEach(b=>b.disabled=false);}}
function allowed(){return window.IntegralRecebimentosAccess?.allowed()===true;}
function canConfigure(){return normProfileRole()==='administrador'}
function normProfileRole(){try{const profile=typeof user==='undefined'?window.user:user;return String(profile?.tipo||profile?.role||'').trim().toLowerCase()}catch{return ''}}
async function render(){const ticket=window.IntegralFinanceRouter?.capture('boletos');if(!allowed())throw Error('Acesso restrito ao Financeiro.');q('#title').textContent='Gerar Boletos';q('#content').innerHTML='<p role="status">Carregando cobrança bancária...</p>';try{await reload();if(ticket&&!window.IntegralFinanceRouter.isCurrent(ticket))return;draw();}catch(e){if(ticket&&!window.IntegralFinanceRouter.isCurrent(ticket))return;q('#content').innerHTML=`<section class="card"><h2>Gerar Boletos · Ailos</h2><p role="alert">${esc(e.message)}</p><p>O convênio será configurado com os dados fornecidos pela cooperativa.</p></section>`;}}
function draw(){if(!q('#content')||window.view!=='boletos')return;const ambiente=state.config?.ambiente||'homologacao';q('#content').innerHTML=`<section class="ailos-panel" id="ailosPanel"><div class="ailos-head"><div><h2>Cobrança bancária Ailos</h2><p>Encontre o cliente e gere boletos ou carnês. Registro e recebimento serão confirmados pelo retorno do banco e compartilhados com o Integração.</p></div><span class="ailos-status">${ambiente==='producao'?'Produção':'Homologação · não cobrar'}</span></div><div class="ailos-notice">${ambiente==='homologacao'?'Os testes não alteram as parcelas financeiras. Envie os arquivos de teste somente ao canal de homologação indicado pela cooperativa; não os envie para processamento de produção.':'Baixe a remessa e envie pelo Conta Online. Importe o retorno de registro antes de entregar os boletos aos clientes.'} Nesta versão, a cobrança não acrescenta juros ou multa futuros, desconto ou protesto.</div><details class="ailos-management" ${aba!=='emitir'?'open':''}><summary>Gerenciar cobranças</summary><div class="ailos-tabs" role="tablist" aria-label="Etapas da cobrança">${[['emitir','Gerar boletos'],['historico','Remessas e boletos'],['retorno','Retorno do banco'],['config','Convênio e configuração']].filter(([id])=>id!=='config'||canConfigure()).map(([id,label])=>`<button type="button" class="btn secondary" role="tab" aria-selected="${aba===id}" data-ailos-tab="${id}">${label}</button>`).join('')}</div></details><div id="ailosMessage" role="status" aria-live="polite"></div><div id="ailosBody"></div></section>`;
 document.querySelectorAll('[data-ailos-tab]').forEach(b=>b.onclick=()=>{aba=b.dataset.ailosTab;draw();});if(aba==='config'&&canConfigure())configForm();else if(aba==='historico')history();else if(aba==='retorno')returnForm();else emitForm();}
const field=(name,label,value='',type='text',extra='')=>`<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
function configForm(){const c=state.config||{ambiente:'homologacao',carteira:'01'};q('#ailosBody').innerHTML=`<form id="ailosConfig"><div class="ailos-grid">${[['nome','Razão social (até 30 caracteres)'],['cpf_cnpj','CPF/CNPJ do beneficiário'],['endereco','Endereço completo do beneficiário'],['cooperativa','Nome da cooperativa'],['convenio','Convênio (6 dígitos)'],['agencia','Agência sem dígito (4 dígitos)'],['agencia_dv','Dígito da agência'],['conta','Conta sem dígito (7 dígitos)'],['conta_dv','Dígito da conta'],['carteira','Carteira (01)']].map(([k,l])=>field(k,l,c[k]||'','text','required')).join('')}${field('ultimo_boleto','Último número de boleto já utilizado',state.ultimo_boleto??'','number','required min="0" max="999999999"')}${field('ultima_remessa','Último número de remessa já utilizado',state.ultima_remessa??'','number','required min="0" max="999999"')}<label>Ambiente<input value="Homologação" readonly></label><input type="hidden" name="ambiente" value="homologacao">${field('protocolo','Protocolo ou referência da homologação',c.protocolo||'')}</div><p><label><input type="checkbox" name="homologado" ${c.homologado?'checked':''}> A cooperativa confirmou a homologação. A emissão permanece em homologação neste lote.</label></p><p>Solicite os dados e os últimos números utilizados ao banco. Use zero somente se confirmado que nunca houve emissão. Após a primeira reserva, a identidade bancária fica bloqueada para preservar os títulos.</p><button type="submit" class="btn">Salvar configuração</button></form>`;
 q('#ailosConfig').onsubmit=e=>{e.preventDefault();action(async()=>{const f=Object.fromEntries(new FormData(e.target));for(const k of ['cpf_cnpj','convenio','agencia','agencia_dv','conta','conta_dv'])f[k]=f[k].replace(/[.\/\s-]/g,'');const {ultimo_boleto,ultima_remessa,...config}=f;config.homologado=f.homologado==='on';C.config(config);await rpc('configurar',{config,ultimo_boleto:Number(ultimo_boleto),ultima_remessa:Number(ultima_remessa)});await reload();draw();message('Configuração salva.');});};}
function emitForm(){
 q('#ailosBody').innerHTML=`<button type="button" class="btn" id="ailosFind">Buscar cliente</button>${cliente?`<div class="ailos-selected"><h3>${esc(cliente.nome)}</h3><p>CPF/CNPJ: ${esc(cliente.cpf_cnpj||'Não cadastrado')} · Código: ${esc(cliente.codigo||'—')}</p><button type="button" class="btn small secondary" id="ailosAddress">Editar endereço</button><div id="ailosAddressSummary">${addressSummary()}</div></div><div class="ailos-actions"><label>O que deseja emitir?<select id="ailosMode"><option value="existentes" ${modo==='existentes'?'selected':''}>Boletos das parcelas cadastradas</option><option value="novo" ${modo==='novo'?'selected':''}>Novo boleto ou carnê</option></select></label></div><div id="ailosIssue"></div>`:'<p>Busque por nome, CPF, código ou núcleo para selecionar um cliente cadastrado.</p>'}`;
 q('#ailosFind').onclick=searchDialog;if(!cliente)return;
 q('#ailosAddress').onclick=()=>payerForm(cliente.id);
 q('#ailosMode').onchange=e=>{modo=e.target.value;preview=null;pedido=null;issueForm();};issueForm();
}
function searchDialog(){
 const dialog=document.createElement('dialog');dialog.className='card ailos-search-dialog';dialog.setAttribute('aria-label','Buscar cliente para cobrança');
 dialog.innerHTML=`<h3>Buscar cliente</h3><form><label>Nome, CPF, código ou núcleo<input name="busca" value="${esc(busca)}" placeholder="Digite pelo menos dois caracteres" minlength="2" required autofocus></label><div class="ailos-actions"><button type="submit" class="btn">Buscar</button><button type="button" class="btn secondary" data-close>Fechar</button></div></form><p role="status" aria-live="polite"></p><div data-results></div>`;
 document.body.append(dialog);dialog.showModal();dialog.onclose=()=>dialog.remove();dialog.querySelector('[data-close]').onclick=()=>dialog.close();let offset=0,loading=false;
 async function find(){if(loading)return;loading=true;dialog.querySelectorAll('button').forEach(b=>b.disabled=true);try{
   const out=await rpc('buscar_clientes',{busca,offset});if(!dialog.isConnected)return;
   dialog.querySelector('[role=status]').textContent=out.total?`${offset+1}–${Math.min(offset+30,out.total)} de ${out.total} cliente(s)`:'Nenhum cliente encontrado.';
   dialog.querySelector('[data-results]').innerHTML=`<div class="table-wrap"><table class="table"><thead><tr><th>Cliente / CPF</th><th>Código</th><th>Núcleo</th><th></th></tr></thead><tbody>${out.clientes.map(c=>`<tr><td>${esc(c.nome)}<small>${esc(c.cpf_cnpj||'—')}</small></td><td>${esc(c.codigo||'—')}</td><td>${esc(c.nucleo||'—')}</td><td><button type="button" class="btn small" data-select="${esc(c.id)}">Selecionar</button></td></tr>`).join('')}</tbody></table></div><div class="ailos-actions">${offset?'<button type="button" class="btn secondary" data-prev>Anterior</button>':''}${offset+30<out.total?'<button type="button" class="btn secondary" data-next>Próxima</button>':''}</div>`;
   dialog.querySelectorAll('[data-select]').forEach(button=>button.onclick=async()=>{if(loading)return;loading=true;dialog.querySelectorAll('button').forEach(b=>b.disabled=true);try{const data=await rpc('cliente',{id:button.dataset.select});selectClient(data);modo='existentes';preview=null;pedido=null;dialog.close();draw();}catch(e){dialog.querySelector('[role=status]').textContent=e.message;}finally{loading=false;dialog.querySelectorAll('button').forEach(b=>b.disabled=false);}});
   const prev=dialog.querySelector('[data-prev]'),next=dialog.querySelector('[data-next]');if(prev)prev.onclick=()=>{offset-=30;find();};if(next)next.onclick=()=>{offset+=30;find();};
 }catch(e){dialog.querySelector('[role=status]').textContent=e.message;}finally{loading=false;dialog.querySelectorAll('button').forEach(b=>b.disabled=false);}}
 dialog.querySelector('form').onsubmit=e=>{e.preventDefault();busca=new FormData(e.target).get('busca').trim();offset=0;find();};
}
function addressReady(){const p=state.pagadores[cliente.id]||{};return ['endereco','bairro','cep','cidade','uf'].every(k=>String(p[k]||'').trim());}
function addressSummary(){const p=state.pagadores[cliente.id]||{};let issue='';try{C.address(p);}catch(e){issue=e.message;}const source={integracao:'Endereço carregado do cadastro no Integração.',cobranca:'Endereço de cobrança já salvo.',conflito:'Há endereços diferentes no cadastro. Confira qual usar.',ausente:'Endereço não encontrado no cadastro.'}[enderecoOrigem];return `<p class="ailos-address-source">${esc(source)}</p>${issue?`<p class="ailos-error">${esc(issue)}</p>`:''}${addressReady()?`<p>${esc(p.endereco)}<br>${esc(p.bairro)} · ${esc(p.cidade)}/${esc(p.uf)} · CEP ${esc(p.cep)}</p>`:'<p>Complete os campos do endereço antes de gerar o boleto.</p>'}`;}
function payer(){if(!state.config)throw Error('Configure o convênio em Gerenciar cobranças primeiro.');C.config(state.config);const p={...state.pagadores[cliente.id],nome:cliente.nome,cpf_cnpj:String(cliente.cpf_cnpj||'').replace(/[^0-9]/g,'')};C.payer(p,state.config);return p;}
function preflight(items){const pagador=payer();C.remessa({config:state.config,data:today(),sequencia:Number(state.ultima_remessa)+1,boletos:items.map((p,i)=>{const n=Number(state.ultimo_boleto)+i+1;return {...p,id:String(i),documento:'INT'+C.num(n,9),nosso_numero:state.config.conta+state.config.conta_dv+C.num(n,9),pagador};})});}
async function finish(acao,data){
 const signature=JSON.stringify({acao,data});if(!pedido||pedido.signature!==signature)pedido={id:crypto.randomUUID(),signature};
 const r=await rpc(acao,{...data,id:pedido.id,pagador_confirmado:state.pagadores[cliente.id]});
 const out=await rpc('finalizar',{id:r.id,confirmar:true});
 pedido=null;preview=null;download(out.nome,out.arquivo);aba='historico';await reload();draw();
 message(r.config.ambiente==='homologacao'?'Remessa de teste salva. Nenhuma cobrança foi adicionada ao cliente. Encaminhe apenas ao canal de homologação da cooperativa.':'Remessa salva e boletos vinculados ao cliente no Financeiro e no Integração. Envie ao banco e importe o retorno de registro antes de entregar o carnê.');
}
function issueForm(){if(modo==='novo'){newForm();return;}
 q('#ailosIssue').innerHTML='<div id="ailosRows"></div><div class="ailos-actions"><button type="button" class="btn" id="ailosGenerate">Gerar boletos das selecionadas</button><span>Selecione até 500 parcelas. Depois, baixe os boletos individuais ou o carnê.</span></div>';rows();
 q('#ailosGenerate').onclick=()=>action(async()=>{const ids=[...document.querySelectorAll('[data-ailos-parcela]:checked')].map(x=>x.dataset.ailosParcela);if(!ids.length||ids.length>500)throw Error('Selecione de 1 a 500 parcelas.');const selected=parcelas.filter(p=>ids.includes(p.id));preflight(selected.map(p=>({vencimento:p.vencimento,valor:Number((Number(p.valor_previsto)+Number(p.juros||0)+Number(p.multa||0)).toFixed(2))})));await finish('preparar',{parcelas:selected.map(p=>({id:p.id,versao:p.versao}))});});
}
function rows(){const env=state.config?.ambiente||'homologacao';const ps=parcelas.filter(p=>p.ativo!==false);q('#ailosRows').innerHTML=`<div class="table-wrap"><table class="table"><thead><tr><th>Selecionar</th><th>Parcela</th><th>Vencimento</th><th>Valor</th><th>Situação</th></tr></thead><tbody>${ps.map(p=>{const b=state.boletos.find(b=>b.parcela_id===p.id&&b.ambiente===env);const blocked=b||p.nosso_numero||p.linha_digitavel||!['Pendente','Inadimplente'].includes(p.status)||Number(p.valor_liquidado)>0||p.vencimento<today();return `<tr><td><input aria-label="Selecionar parcela ${p.numero}" type="checkbox" data-ailos-parcela="${p.id}" ${blocked?'disabled':''}></td><td>${p.numero}</td><td>${p.vencimento.split('-').reverse().join('/')}</td><td>${money(Number(p.valor_previsto)+Number(p.juros||0)+Number(p.multa||0))}</td><td>${esc(b?.estado||(p.nosso_numero||p.linha_digitavel?'Boleto existente':p.vencimento<today()?'Vencido · revisar parcela':p.status))}</td></tr>`;}).join('')||'<tr><td colspan="5">Este cliente não possui parcelas. Escolha “Novo boleto ou carnê” para criar.</td></tr>'}</tbody></table></div>`;}
function newForm(){
 const open=parcelas.some(p=>p.ativo!==false&&['Pendente','Inadimplente','Parcial'].includes(p.status));
 q('#ailosIssue').innerHTML=`<form id="ailosNew"><div class="ailos-grid">${field('quantidade','Quantidade de boletos',1,'number','min="1" max="500" step="1" required')}${field('valor','Valor de cada parcela (R$)','','number','min="0.01" max="99999999.99" step="0.01" required')}${field('vencimento','Primeiro vencimento',today(),'date',`min="${today()}" required`)}<label>Vencimentos<select name="periodicidade"><option value="mensal">Mensais</option><option value="igual">Todos na mesma data</option></select></label></div><p>Nos vencimentos mensais, o dia é mantido. Em meses mais curtos, usamos o último dia do mês.</p>${open?'<p class="ailos-notice">Este cliente já tem parcelas cadastradas. Para emitir essas parcelas, use a opção anterior.</p><label><input type="checkbox" name="adicionar_cobrancas" required> Quero adicionar novas cobranças às parcelas existentes.</label>':''}<p>${state.config?.ambiente==='producao'?'Ao gerar, as novas parcelas serão adicionadas ao mesmo cliente no Financeiro e no Integração.':'Em homologação, o carnê será de teste e não criará parcelas financeiras.'}</p><button type="submit" class="btn secondary">Conferir parcelas</button></form><div id="ailosPreview"></div>`;
 q('#ailosNew').oninput=()=>{preview=null;q('#ailosPreview').innerHTML='';};
 q('#ailosNew').onsubmit=e=>{e.preventDefault();action(async()=>{const f=Object.fromEntries(new FormData(e.target));const items=window.AilosCarne.plano(f);preflight(items);preview={cliente_id:cliente.id,parcelas:items.map(({valor,vencimento})=>({valor,vencimento})),adicionar_cobrancas:f.adicionar_cobrancas==='on'};
 q('#ailosPreview').innerHTML=`<h3>Conferência · ${items.length===1?'Boleto':`Carnê com ${items.length} boletos`}</h3><p>${esc(cliente.nome)} · Total: <strong>${money(items.reduce((sum,p)=>sum+Math.round(p.valor*100),0)/100)}</strong></p><div class="table-wrap ailos-preview"><table class="table"><thead><tr><th>Parcela</th><th>Vencimento</th><th>Valor</th></tr></thead><tbody>${items.map(p=>`<tr><td>${p.ordem}/${p.total}</td><td>${p.vencimento.split('-').reverse().join('/')}</td><td>${money(p.valor)}</td></tr>`).join('')}</tbody></table></div><button type="button" class="btn" id="ailosCreate">${state.config.ambiente==='homologacao'?'Gerar teste':items.length===1?'Gerar boleto e remessa':'Gerar carnê e remessa'}</button>`;
 q('#ailosCreate').onclick=()=>action(async()=>{if(!preview)throw Error('Confira as parcelas novamente.');await finish('preparar_carne',preview);});});};
}
function payerForm(id){
 const c=clientes.find(c=>c.id===id),p=state.pagadores[id]||{},dialog=document.createElement('dialog');dialog.className='card';dialog.setAttribute('aria-label','Editar endereço de cobrança');dialog.style.maxWidth='700px';
 dialog.innerHTML=`<h3>Editar endereço de cobrança · ${esc(c.nome)}</h3><p>Ajuste ou abrevie os campos para o boleto. Esta alteração fica no endereço de cobrança.</p><form class="ailos-grid">${[['endereco','Rua, número e complemento',40],['bairro','Bairro',15],['cep','CEP',8],['cidade','Cidade',15],['uf','UF',2]].map(([k,l,n])=>`<label>${l}<input name="${k}" value="${esc(p[k]||'')}" required data-limit="${n}"><small data-count="${k}"></small></label>`).join('')}<button type="submit" class="btn">Salvar endereço</button><button class="btn secondary" type="button" data-close>Cancelar</button><p role="alert"></p></form>`;
 document.body.append(dialog);dialog.showModal();dialog.querySelector('[data-close]').onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();
 function count(){dialog.querySelectorAll('[data-limit]').forEach(input=>{const v=input.name==='cep'?input.value.replace(/[.\s-]/g,''):input.value.trim().replace(/\s+/g,' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();const label=dialog.querySelector(`[data-count="${input.name}"]`);label.textContent=`${v.length}/${input.dataset.limit} caracteres`;label.className=v.length>Number(input.dataset.limit)?'ailos-error':'';});}count();dialog.querySelector('form').oninput=count;
 dialog.querySelector('form').onsubmit=async e=>{e.preventDefault();const button=e.target.querySelector('button');button.disabled=true;try{const p=C.address(Object.fromEntries(new FormData(e.target)));await rpc('pagador',{cliente_id:id,pagador:p});await reload();dialog.close();q('#ailosAddressSummary').innerHTML=addressSummary();preview=null;if(q('#ailosPreview'))q('#ailosPreview').innerHTML='';message('Endereço de cobrança salvo. Confira as parcelas para continuar.');}catch(e){dialog.querySelector('[role=alert]').textContent=e.message;if(e.field)dialog.querySelector(`[name="${e.field}"]`)?.focus();}finally{button.disabled=false;}};
}
function download(nome,arquivo){const url=URL.createObjectURL(new Blob([arquivo],{type:'text/plain;charset=us-ascii'})),a=document.createElement('a');a.href=url;a.download=nome;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function history(){q('#ailosBody').innerHTML=`<p>Recupere o mesmo arquivo quando precisar reenviar. A recuperação mantém o número da remessa e dos boletos.</p><div class="table-wrap"><table class="table"><thead><tr><th>Remessa</th><th>Ambiente</th><th>Geração</th><th>Ações</th></tr></thead><tbody>${state.remessas.map(r=>`<tr><td>${r.sequencia}</td><td>${r.ambiente==='producao'?'Produção':'Homologação'}</td><td>${r.pronta?'Gerada':'Reservada · concluir geração'}</td><td>${r.pronta?`<button type="button" class="btn small secondary" data-ailos-download="${r.id}">Baixar remessa</button>
 <button type="button" class="btn small secondary" data-ailos-pdf="${r.id}">Boletos PDF</button>
 <button type="button" class="btn small secondary" data-ailos-carne="${r.id}">Carnê PDF</button>`:
 r.ambiente==='homologacao'?`<button type="button" class="btn small" data-ailos-finish="${r.id}">Concluir geração</button>`:'Aguardando autorização comercial'}</td></tr>`).join('')||'<tr><td colspan="4">Nenhuma remessa gerada.</td></tr>'}</tbody></table></div><h3>Situação bancária</h3><div class="table-wrap"><table class="table"><thead><tr><th>Nosso número</th><th>Ambiente</th><th>Situação</th><th>Ocorrência / motivos do banco</th></tr></thead><tbody>${state.boletos.map(b=>`<tr><td>${b.nosso_numero}</td><td>${b.ambiente}</td><td>${esc(b.estado)}</td><td>${esc(b.ocorrencia||'—')} / ${esc(b.motivos||'—')}</td></tr>`).join('')||'<tr><td colspan="4">Nenhum boleto disponível nesta consulta.</td></tr>'}</tbody></table></div>`;
 document.querySelectorAll('[data-ailos-download]').forEach(b=>b.onclick=()=>action(async()=>{
  const r=await rpc('remessa',{id:b.dataset.ailosDownload});
  if(!r.arquivo)throw Error('A remessa ainda está reservada. Use Concluir geração para confirmar a emissão.');
  download(r.nome,r.arquivo);
 }));
 document.querySelectorAll('[data-ailos-finish]').forEach(b=>b.onclick=()=>action(async()=>{
  const r=await rpc('remessa',{id:b.dataset.ailosFinish});
  if(r.arquivo){await reload();draw();message('Remessa concluída. Use Baixar remessa para recuperar o arquivo.');return;}
  if(r.config.ambiente!=='homologacao')throw Error('A reserva não pertence à homologação.');
  if(!window.confirm(`Concluir a remessa de homologação ${r.sequencia} com ${r.boletos.length} boleto(s)?`))return;
  await rpc('finalizar',{id:r.id,confirmar:true});
  await reload();draw();message('Remessa concluída. Use Baixar remessa para recuperar o arquivo.');
 }));
 document.querySelectorAll('[data-ailos-pdf], [data-ailos-carne]').forEach(button=>button.onclick=()=>action(async()=>{const carne=Boolean(button.dataset.ailosCarne),r=await rpc('remessa',{id:button.dataset.ailosCarne||button.dataset.ailosPdf});if(!r.arquivo)throw Error('Conclua a geração da remessa primeiro.');const total=r.boletos.length;if(r.config.ambiente==='producao'){r.boletos=r.boletos.filter(b=>r.estados[b.id]==='Registrado');if(!r.boletos.length)throw Error('Nenhum boleto desta remessa está registrado e em aberto no banco. Importe o retorno de registro.');}for(const b of r.boletos){
   const esperado=C.boleto(r.config,b),gravado=r.codigos?.[b.id];
   if(gravado?.linha_digitavel!==esperado.linha_digitavel||gravado?.codigo_barras!==esperado.codigo_barras){
     throw Error('Os códigos gravados divergem do título. Confira a remessa antes de gerar o PDF.');
   }
  }
  const doc=await window.AilosBoletoPDF.gerar(r,{carne});doc.save(`${carne?'carne':'boletos'}-${r.config.ambiente}-${r.sequencia}.pdf`);if(r.boletos.length<total)message(`PDF com ${r.boletos.length} de ${total} boletos: inclui apenas os registrados e em aberto.`);}));}

function returnForm(){
 const area=q('#ailosBody');
 area.innerHTML=`<p>Baixe o retorno CNAB 240 no canal indicado pela cooperativa. Confira o arquivo original e as ocorrências antes de importar.</p>
 <div class="ailos-actions"><label>Arquivo de retorno<input type="file" id="ailosFile" accept=".ret,.txt,.RET,.TXT"></label>
 <label>Canal de obtenção<select id="ailosSource"><option value="">Selecione</option>
 <option value="canal_homologacao">Canal de homologação</option></select></label>
 <button type="button" class="btn secondary" id="ailosRead">Conferir arquivo</button></div><div id="ailosReturn"></div>`;
 const input=q('#ailosFile'),source=q('#ailosSource'),result=q('#ailosReturn');
 input.onchange=source.onchange=()=>{result.textContent='Gere a prévia para conferir o arquivo e o canal selecionados.';};
 q('#ailosRead').onclick=()=>action(async()=>{
  const file=input.files[0],origem=source.value;
  if(!file||!origem)throw Error('Selecione o arquivo de retorno e o canal de obtenção.');
  if(!state.config)throw Error('Configure o convênio primeiro.');
  if(file.size>3000000)throw Error('Limite de 3 MB por arquivo.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(bytes.some(byte=>byte>127))throw Error('O CNAB 240 deve ser um arquivo ASCII. Use o original da cooperativa.');
  const entrada={arquivo:new TextDecoder().decode(bytes),nome:file.name,origem};
  const {eventos,ambiente,revisao}=await rpc('previa_retorno',entrada);
  if(input.files[0]!==file||source.value!==origem)return;
  result.innerHTML=`<h3>${eventos.length} ocorrência(s) · ${esc(ambiente)}</h3><div class="table-wrap"><table class="table">
  <thead><tr><th>Nosso número</th><th>Ocorrência</th><th>Pago pelo cliente</th><th>Crédito líquido</th><th>Data</th><th>Motivos</th></tr></thead>
  <tbody>${eventos.map(e=>`<tr><td>${esc(e.nosso_numero)}</td><td>${esc({'02':'Registro aceito','03':'Registro rejeitado','06':'Liquidação','17':'Liquidação após baixa','09':'Baixa'}[e.ocorrencia]||'Conferir ocorrência')} (${esc(e.ocorrencia)})</td>
  <td>${money(e.pago_centavos/100)}</td><td>${money(e.liquido_centavos/100)}</td><td>${esc(e.data)}</td><td>${esc(e.motivos)}</td></tr>`).join('')}</tbody></table></div>
  <button type="button" class="btn" id="ailosApply">Confirmar importação${ambiente==='homologacao'?' de teste':''}</button>`;
  q('#ailosApply').onclick=()=>action(async()=>{
   if(input.files[0]!==file||source.value!==origem)throw Error('Confira o arquivo novamente.');
   if(!window.confirm('Confirma que este é o arquivo original obtido pelo canal selecionado?'))return;
   let out;
   try{out=await rpc('retorno',{...entrada,revisao});}
   catch(e){
    if(['40001','PT409'].includes(e.code)){
     q('#ailosApply')?.remove();
     const aviso=document.createElement('p');aviso.setAttribute('role','status');
     aviso.textContent='O histórico mudou desde a prévia. Use Conferir arquivo para atualizar. A seleção continua disponível.';
     result.prepend(aviso);
    }
    throw e;
   }
   await reload();draw();
   message(out.repetido?'Este retorno já havia sido importado. Nenhuma baixa foi repetida.':`${out.processados} ocorrência(s) processada(s).`);
  });
 });
}
window.IntegralBoletos={render};
})();
