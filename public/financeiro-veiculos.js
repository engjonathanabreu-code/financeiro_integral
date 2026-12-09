/* Controle de veículos. O banco é a autoridade; não utiliza o JSON compartilhado para gravar. */
(function(){
'use strict';
const q=(s,r=document)=>r.querySelector(s),qa=(s,r=document)=>[...r.querySelectorAll(s)];
const E=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>Number(v).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const date=v=>v?new Date(v).toLocaleString('pt-BR'):'—';
const localDate=()=>{const d=new Date();return new Date(d-d.getTimezoneOffset()*60000).toISOString().slice(0,16)};
const num=v=>Number(v).toLocaleString('pt-BR',{maximumFractionDigits:2});
let state=null,version=0,loading=false;
function currentView(){try{return view}catch{return window.view}}
function currentUser(){try{return user}catch{return window.user}}
function selectView(){try{view='vehicles'}catch{}window.view='vehicles'}
function client(){const sb=window.IntegralERP?.sb;if(!sb)throw Error('Conexão indisponível. Entre novamente.');return sb}
async function rpc(acao,p={}){const {data,error}=await client().rpc('financeiro_veiculos_api',{p_acao:acao,p});if(error)throw Error(error.message||'Falha ao salvar. Atualize e confira o histórico antes de repetir.');return data}
function ensureNav(){if(!currentUser())return;const nav=q('.sidebar > .nav')||q('.nav');if(!nav)return;let b=q('[data-view=vehicles]',nav);if(!b){b=document.createElement('button');b.type='button';b.dataset.view='vehicles';b.dataset.finIcon='car';b.textContent='Veículos';const trips=q('[data-view=trips]',nav);nav.insertBefore(b,trips?.nextSibling||null)}b.hidden=false;b.style.removeProperty('display');b.classList.toggle('active',currentView()==='vehicles')}
function dismiss(){q('#vehicleDialog')?.close();q('#vehicleDialog')?.remove()}
function dialog(title,body,submit,options={}){
 dismiss();const d=document.createElement('dialog');d.id='vehicleDialog';d.className='vehicle-dialog';
 d.setAttribute('aria-labelledby','vehicleDialogTitle');
 d.innerHTML=`<form><h2 id="vehicleDialogTitle">${E(title)}</h2>${body}<div data-submit-result role="status" aria-live="polite" class="notice"></div><div class="actions"><button class="btn ghost" type="button" data-cancel>Cancelar</button>${submit?`<button class="btn" type="submit">${E(options.label||'Salvar registro')}</button>`:''}</div></form>`;
 document.body.append(d);d.showModal();const form=q('form',d),status=q('[data-submit-result]',d),button=q('[type=submit]',d);const grid=options.lockFields?q('.form-grid',d):null;let busy=false;
 q('[data-cancel]',d).onclick=()=>{if(!busy)d.close()};
 d.addEventListener('cancel',e=>{if(busy)e.preventDefault()});d.addEventListener('close',()=>d.remove(),{once:true});
 if(submit)form.onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;button.disabled=true;q('[data-cancel]',d).disabled=true;if(grid)grid.inert=true;status.textContent='Salvando…';try{await submit(form,status);d.close();if(currentView()==='vehicles')await render()}catch(err){status.className='notice danger';status.textContent=err.message}finally{busy=false;button.disabled=false;q('[data-cancel]',d).disabled=false;if(grid)grid.inert=false}};
 return d;
}
const field=(name,label,type='text',extra='')=>`<label class="field"><span>${E(label)}</span><input name="${name}" type="${type}" ${extra}></label>`;
const PHOTO_TYPES=['image/jpeg','image/png','image/webp'];
const MiB=1024*1024, PHOTO_LIMIT=4*MiB, AI_PHOTO_LIMIT=3*MiB, SOURCE_PHOTO_LIMIT=20*MiB;
async function photo(file){
 if(!file?.size||!PHOTO_TYPES.includes(file.type))throw Error('Selecione foto JPG, PNG ou WebP.');
 if(file.size>PHOTO_LIMIT)throw Error('Cada foto deve ter até 4 MB. Reduza o tamanho e tente novamente.');
 return window.IntegralTripDocuments.capture(file);
}
async function reducePanelPhoto(file){
 const url=URL.createObjectURL(file), image=new Image();
 try{
  await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(Error('Não foi possível abrir a foto. Escolha outra foto do painel.'));image.src=url});
  const w=image.naturalWidth,h=image.naturalHeight;
  if(!w||!h||w*h>64e6)throw Error('A resolução é muito alta. Tire outra foto com resolução menor.');
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  if(!ctx)throw Error('Não foi possível ajustar a foto neste navegador.');
  try{
   for(const max of [3072,2400,1800]){
    const scale=Math.min(1,max/Math.max(w,h));
    canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
    for(const quality of [.90,.82,.72]){
     const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
     if(blob?.type==='image/jpeg'&&blob.size>0&&blob.size<=AI_PHOTO_LIMIT){
      return new File([blob],file.name.replace(/\.[^.]*$/,'')+'-compactada.jpg',{type:'image/jpeg',lastModified:file.lastModified});
     }
    }
   }
  }finally{canvas.width=canvas.height=1}
  throw Error('Não foi possível reduzir a foto sem perder legibilidade. Tire outra foto nítida do painel.');
 }finally{URL.revokeObjectURL(url)}
}
async function panelPhoto(file,limit=PHOTO_LIMIT){
 if(!file?.size||!PHOTO_TYPES.includes(file.type))throw Error('Selecione uma foto do painel em JPG, PNG ou WebP.');
 if(file.size>SOURCE_PHOTO_LIMIT)throw Error('Selecione uma foto de até 20 MB ou tire outra com resolução menor.');
 return photo(file.size>limit?await reducePanelPhoto(file):file);
}
function panelFile(form){return form.elements.foto_camera.files[0]||form.elements.foto.files[0]}
async function verifiedPanelPhoto(form){
 const picked=panelFile(form), payload=await panelPhoto(picked);
 if(picked!==panelFile(form)||!form.elements.conferencia.checked)throw Error('Confira a foto selecionada antes de salvar.');
 return payload;
}
function photoFields(){
 return `<fieldset class="field full" style="min-width:0"><legend>Foto do painel</legend><label class="field"><span>Tirar foto</span><input name="foto_camera" type="file" accept="image/jpeg,image/png,image/webp" capture="environment"></label><label class="field"><span>Escolher da galeria</span><input name="foto" type="file" accept="image/jpeg,image/png,image/webp"></label><div data-panel-photo role="status" aria-live="polite"></div><img data-panel-preview alt="Prévia da foto selecionada do painel" style="max-width:100%;max-height:160px;object-fit:contain" hidden></fieldset><div class="full"><button type="button" class="btn ghost" data-read>Extrair km com IA</button><small>A leitura é uma sugestão. Confira o painel e revise a quilometragem antes de salvar.</small><div data-ai role="status" aria-live="polite"></div></div><label class="vehicle-check full"><input name="conferencia" type="checkbox" required>Conferi a foto, a data/hora e a quilometragem informada.</label>`;
}
function bindExtraction(d,kmName){
 const form=q('form',d),button=q('[data-read]',d),output=q('[data-ai]',d),status=q('[data-panel-photo]',d),preview=q('[data-panel-preview]',d),km=q(`[name=${kmName}]`,d);
 let previewUrl;
 function clearPreview(){if(previewUrl)URL.revokeObjectURL(previewUrl);previewUrl=undefined;preview.hidden=true;preview.removeAttribute('src')}
 d.addEventListener('close',clearPreview,{once:true});
 preview.addEventListener('error',clearPreview);
 for(const i of [form.elements.foto,form.elements.foto_camera])i.onchange=()=>{
  if(i.files[0]){(i===form.elements.foto?form.elements.foto_camera:form.elements.foto).value=''}
  form.elements.conferencia.checked=false;output.textContent='';
  const f=panelFile(form);
  clearPreview();
  if(f?.size&&f.size<=SOURCE_PHOTO_LIMIT&&PHOTO_TYPES.includes(f.type)){previewUrl=URL.createObjectURL(f);preview.src=previewUrl;preview.hidden=false}
  status.textContent=!f?'':f.size>SOURCE_PHOTO_LIMIT?'A foto selecionada passa de 20 MB. Escolha outra.':f.size>PHOTO_LIMIT?'A foto será salva em uma cópia compactada, sem cortes. Confira se o número no painel está legível.':'Foto selecionada. O arquivo será salvo sem redução.';
 };
 button.onclick=async()=>{
  const original=panelFile(form),before=km.value;
  button.disabled=true;output.textContent='Lendo foto…';
  try{
   const f=await panelPhoto(original,AI_PHOTO_LIMIT);
   if(original!==panelFile(form))return;
   const response=await window.IntegralFileUploads.fetch('/api/ai-vehicle',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({image:f.dataUrl})});
   const data=await response.json();
   if(original!==panelFile(form))return;
   if(!response.ok||!data.ok)throw Error(data.details||'Leitura indisponível. Preencha manualmente.');
   output.textContent=data.odometer===null?'Quilometragem ilegível. Informe somente se conseguir confirmar na foto.':`Sugestão: ${num(data.odometer)} km. Revise o campo antes de salvar. ${data.notes||''}`;
   if(data.odometer!==null&&!q('.form-grid',d)?.inert&&km.value===before){km.value=data.odometer;form.elements.conferencia.checked=false}
  }catch(e){if(original===panelFile(form))output.textContent=e.message}finally{button.disabled=false}
 };
}
async function start(car){
 const stamp=version;try{const next=await rpc('painel');if(stamp!==version||currentView()!=='vehicles')return;state=next}catch(error){dialog('Não foi possível conferir a viagem',`<p class="notice warn">${E(error.message)}</p>`);return}
 car=state.veiculos.find(v=>v.id===car.id);if(!car)return;if(car.ocupado){dialog('Veículo em uso','<p class="notice warn">Este veículo já está em uso. Aguarde a devolução.</p>');return}
 const id=crypto.randomUUID();
 const approvals=(state.solicitacoes||[]).filter(a=>a.vehicleId===car.id&&!a.impedimento);
 if(!approvals.length){dialog('Retirada indisponível',`<p class="notice warn">A retirada do ${E(car.nome)} exige uma viagem aprovada para hoje (${day(state.hoje)}), com esse veículo escolhido.</p>${schedule()}<button class="btn" type="button" data-open-requests>Abrir Solicitações</button>`);q('[data-open-requests]').onclick=()=>{dismiss();q('.nav [data-view=invoices]')?.click()};return}
 const d=dialog(`Retirar ${car.nome}`,`<p class="muted">Responsável: ${E(currentUser()?.name||'Usuário autenticado')}. O banco registra sua identidade.</p><div class="form-grid"><label class="field full"><span>Solicitação de viagem aprovada</span><select name="solicitacao_id" required>${approvals.map(a=>`<option value="${E(a.id)}">${E(a.title)} • ${E(a.viagem.city)} • ${money(a.estimatedValue)}</option>`).join('')}</select></label>${field('retirada_em','Data e hora da retirada','datetime-local',`value="${localDate()}" required`)}${field('km_inicial','Quilometragem inicial','number',`min="${car.ultimo_km||0}" step="0.1" required`)}${field('destino','Destino','text','maxlength="300" minlength="2" required class="full"')}${photoFields()}<label class="vehicle-check full"><input name="tanque_inicial_cheio" type="checkbox">Tanque cheio na retirada (confirmado por mim)</label></div>`,async form=>{const f=new FormData(form);await rpc('retirar',{id,veiculo_id:car.id,solicitacao_id:f.get('solicitacao_id'),retirada_em:new Date(f.get('retirada_em')).toISOString(),km_inicial:f.get('km_inicial'),destino:f.get('destino'),tanque_inicial_cheio:f.has('tanque_inicial_cheio'),foto:await verifiedPanelPhoto(form)})},{lockFields:true});const selected=q('[name=solicitacao_id]',d);const fillDestination=()=>{const a=approvals.find(x=>x.id===selected.value);q('[name=destino]',d).value=a?.viagem?.city||a?.destination||''};selected.onchange=fillDestination;fillDestination();bindExtraction(d,'km_inicial');
}
const day=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'')?v.split('-').reverse().join('/'):'data não informada';
function schedule(){return `<div class="vehicle-history">${(state.solicitacoes||[]).map(a=>`<article class="card"><b>${E(a.title)}</b><p>${E(day(a.neededAt))} • ${E(state.veiculos.find(v=>v.id===a.vehicleId)?.nome||'Veículo ainda não escolhido')} • ${E(a.status)}</p><small>${E(a.impedimento||'Liberada para retirada hoje, se o veículo estiver disponível.')}</small>${!a.vehicleId?'<small>Complete o carro em Solicitações, nos detalhes do pedido.</small>':''}</article>`).join('')||'<p class="empty">Nenhuma solicitação de viagem encontrada para seu usuário.</p>'}</div>`}
function finish(u){const d=dialog('Devolver veículo',`<p>Retirada em ${date(u.retirada_em)} • ${num(u.km_inicial)} km.</p><div class="form-grid">${field('devolucao_em','Data e hora da devolução','datetime-local',`value="${localDate()}" required`)}${field('km_final','Quilometragem final','number',`min="${u.km_inicial}" step="0.1" required`)}${photoFields()}<label class="vehicle-check full"><input name="ciclo_confirmado" type="checkbox">Confirmo tanque cheio na devolução e todos os abastecimentos do trajeto vinculados, com litros revisados. Só assim será calculado consumo.</label></div>`,async form=>{const f=new FormData(form);await rpc('devolver',{id:u.id,devolucao_em:new Date(f.get('devolucao_em')).toISOString(),km_final:f.get('km_final'),ciclo_confirmado:f.has('ciclo_confirmado'),foto:await verifiedPanelPhoto(form)})},{lockFields:true});bindExtraction(d,'km_final')}
function cancel(u){dialog('Cancelar retirada sem deslocamento','<p>Permitido por 15 minutos após o registro. Se o veículo circulou, registre a devolução para preservar a quilometragem.</p><label class="field"><span>Motivo do cancelamento</span><textarea name="motivo" minlength="10" maxlength="1000" required></textarea></label>',form=>rpc('cancelar',{id:u.id,motivo:new FormData(form).get('motivo')}),{label:'Confirmar cancelamento'})}
function report(car){const id=crypto.randomUUID();dialog(`Relatar mau uso • ${car.nome}`,`<p class="notice">Seu relato e fotos serão vistos apenas por você e pelos administradores. É uma alegação, sujeita a apuração. A associação temporal ao uso anterior só ocorre após sua retirada e não prova responsabilidade.</p><label class="field"><span>Descreva o que observou</span><textarea name="descricao" minlength="10" maxlength="4000" required></textarea></label><label class="field"><span>Fotos da condição observada (1 a 3, até 4 MB cada)</span><input name="fotos" type="file" accept="image/jpeg,image/png,image/webp" multiple required></label>`,async form=>{const fs=[...form.elements.fotos.files];if(fs.length<1||fs.length>3)throw Error('Anexe de 1 a 3 fotos.');await rpc('relatar',{id,veiculo_id:car.id,descricao:new FormData(form).get('descricao'),fotos:await Promise.all(fs.map(photo))})})}
function link(u){
 const a=state.aprovacoes.find(a=>a.id===u.solicitacao_id)||{viagem:{}},es=(state.comprovantes||[]).filter(e=>String(e.tripId)===u.viagem_id&&/^combust[ií]vel$/i.test(e.type||''));
 if(!es.length){const d=dialog('Vincular comprovante existente','<p class="notice">Cadastre o comprovante de combustível na aba Viagens usando o fluxo atual. Depois atualize Veículos e vincule a despesa. Nenhum novo lançamento financeiro será criado por esta aba.</p><button type="button" class="btn" data-open-trip>Abrir viagem e comprovantes</button>');q('[data-open-trip]',d).onclick=()=>{d.close();q('.nav [data-view=trips]')?.click();window.IntegralFinanceTripsAI?.detail(u.viagem_id)};return}
 const d=dialog('Revisar e vincular combustível',`<p class="notice">Apenas vincula uma despesa existente. Confira original, valor, data e litros. Mudanças na despesa exigem nova revisão.</p><label class="field"><span>Despesa de combustível da viagem</span><select name="despesa_id">${es.map(e=>`<option value="${E(e.id)}">${E(e.date)} • ${E(e.origin)} • ${money(e.value??e.proven??e.declared??0)}</option>`).join('')}</select></label><div class="actions"><button type="button" class="btn ghost" data-original>Ver original</button><button type="button" class="btn ghost" data-receipt-ai>Revisar com IA</button></div><div data-receipt-result class="notice" role="status"></div>${field('litros','Litros confirmados no comprovante (opcional)','number','min="0.001" max="9999999" step="0.001"')}<label class="vehicle-check"><input name="revisado" type="checkbox" required>Conferi o comprovante e os dados. Campos ilegíveis permanecem sem informação.</label>`,async form=>{const f=new FormData(form),e=es.find(e=>String(e.id)===f.get('despesa_id'));await rpc('vincular',{id:u.id,despesa_id:String(e.id),esperado:e,litros:f.get('litros')})},{label:'Vincular sem duplicar'});
 const selected=()=>es.find(e=>String(e.id)===q('[name=despesa_id]',d).value);
 const result=q('[data-receipt-result]',d);
 q('[data-original]',d).onclick=async()=>{try{await window.IntegralTripDocuments.download(selected())}catch(e){result.textContent=e.message}};
 q('[data-receipt-ai]',d).onclick=async ev=>{ev.target.disabled=true;try{const e=selected(),ai=await window.IntegralTripDocuments.analyze(e,a.viagem,es.map(x=>({id:String(x.id),date:x.date,value:x.value,description:x.description})));result.textContent=`Sugestão IA: ${money(ai.value)} • ${ai.date||'data ilegível'} • ${ai.notes||''}. Confira com o original. Edite a despesa na aba Viagens se necessário.`}catch(e){result.textContent=e.message}finally{ev.target.disabled=false}};
 q('[name=despesa_id]',d).onchange=()=>{result.textContent='';q('[name=litros]',d).value='';q('[name=revisado]',d).checked=false};
}
async function analyzeEvidence(){
 const d=dialog('Análise das evidências','<p class="notice">IA para apoio à revisão humana. Custos consideram somente combustível vinculado. Relatos permanecem alegações pendentes.</p><div data-analysis-result role="status">Analisando…</div>');
 const out=q('[data-analysis-result]',d);
 try{const response=await window.IntegralFileUploads.fetch('/api/ai-vehicle',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:'analysis'})});const r=await response.json();if(!response.ok||!r.ok)throw Error(r.details||'Análise indisponível.');out.textContent='';for(const [key,label] of [['observations','Observações'],['gaps','Lacunas'],['questions','Perguntas para revisão']]){const h=document.createElement('h3');h.textContent=label;out.append(h);for(const text of r[key]){const p=document.createElement('p');p.textContent=text;out.append(p)}}}catch(e){out.textContent=e.message}
}
async function download(id){const f=await rpc('arquivo',{id});await window.IntegralTripDocuments.download({file:f})}
function metricHtml(usos,ds){const m=window.IntegralVehicleMetrics.metrics(usos,ds);return `<div class="vehicle-metrics"><div class="card metric"><h3>Distância real</h3><b>${num(m.km)} km</b><small>Somente usos devolvidos</small></div><div class="card metric"><h3>Combustível vinculado</h3><b>${money(m.centavos/100)}</b><small>Não inclui outros custos do veículo</small></div><div class="card metric"><h3>Custo de combustível / km</h3><b>${m.custoKm===null?(m.km>0?'Sem comprovantes':'Sem distância'):money(m.custoKm)}</b><small>Base: comprovantes revisados e atuais</small></div><div class="card metric"><h3>Consumo</h3><b>${m.consumo===null?'Dados insuficientes':`${num(m.consumo)} km/l`}</b><small>Somente ciclos declarados completos, tanque cheio e litros revisados</small></div></div>${m.pendentes?`<p class="notice warn">${m.pendentes} vínculo(s) com despesa alterada ou removida. Custos excluídos até nova revisão.</p>`:''}${m.semDistancia?'<p class="notice">Há devolução sem deslocamento. Nenhuma divisão por zero foi realizada.</p>':''}`}
async function render(){
 if(!currentUser())return;selectView();ensureNav();qa('.nav [data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view==='vehicles'));const target=q('#content');if(!target)return;const stamp=++version;loading=true;
 if(typeof title==='function')title('Veículos');target.dataset.canonicalView='vehicles';target.innerHTML='<div class="notice" role="status">Carregando veículos…</div>';
 try{
  const next=await rpc('painel');if(stamp!==version||currentView()!=='vehicles'||!target.isConnected)return;state=next;
  const own=state.usos.filter(u=>u.motorista===state.eu);
  target.innerHTML=`<section class="vehicle-page"><div class="toolbar"><div><h2>Controle de veículos</h2><p class="muted">Retirada, devolução e comprovantes de combustível.</p></div><div class="actions"><button type="button" class="btn ghost" data-refresh>Atualizar</button><button type="button" class="btn" data-requests>Ver solicitações de viagem</button></div></div><div class="vehicle-cars">${state.veiculos.map(car=>{const active=own.find(u=>u.veiculo_id===car.id&&u.estado==='aberto');return `<article class="card vehicle-card"><div class="vehicle-heading"><h3>${E(car.nome)}</h3><span class="badge ${car.ocupado?'warn':'ok'}">${car.ocupado?'Em uso':'Disponível'}</span></div><p class="muted">Última devolução: ${car.ultimo_km===null?'Sem registro':num(car.ultimo_km)+' km'}</p><div class="actions">${active?`<button type="button" class="btn" data-finish="${E(active.id)}">Registrar devolução</button><button type="button" class="btn ghost" data-cancel-use="${E(active.id)}">Cancelar retirada</button>`:`<button type="button" class="btn" data-start="${car.id}" ${car.ocupado?'disabled':''}>Retirar veículo</button>`}<button type="button" class="btn ghost" data-report="${car.id}">Relatar mau uso</button></div></article>`}).join('')||'<p class="empty">Nenhum veículo cadastrado.</p>'}</div><h3>Minhas solicitações de viagem</h3>${schedule()}<h3>Meus usos</h3>${history(own)}${state.admin?`<details open><summary><b>Painel administrativo</b> • histórico e análises</summary><button type="button" class="btn ghost" data-analysis>Analisar evidências com IA</button><div class="vehicle-history"><div class="toolbar"><p class="muted">Somente administradores. Relatos são alegações; fotos e associação temporal não determinam responsabilidade.</p></div>${state.veiculos.map(c=>`<h3>${E(c.nome)}</h3>${metricHtml(state.usos.filter(u=>u.veiculo_id===c.id),state.despesas)}`).join('')}<h3>Histórico de todos os usos</h3>${history(state.usos)}<h3>Orçamentos de viagem aprovados em Solicitações</h3>${state.aprovacoes.map(a=>`<article class="card"><b>${E(a.title)} • ${E(a.destination)}</b><small>${E(a.requesterName)} • ${E(a.neededAt)} • ${money(a.estimatedValue)}</small><span class="badge ok">Aprovada em Solicitações</span></article>`).join('')||'<p class="empty">Nenhuma solicitação de viagem aprovada.</p>'}</div></details>`:''}<h3>${state.admin?'Relatos para apuração':'Meus relatos'}</h3><div class="vehicle-history">${state.relatos.map(r=>`<article class="card"><b>${E(r.veiculo_id.toUpperCase())} • ${date(r.criado_em)}</b><span class="badge warn">${E(r.natureza)}</span><p>${E(r.descricao)}</p><small>${r.uso_anterior?'Vínculo temporal com uso anterior: '+E(r.uso_anterior)+'. Responsabilidade não determinada.':'Sem vínculo comprovável com uso anterior.'}</small><div class="actions">${fileButtons(null,r.id)}</div></article>`).join('')||'<p class="empty">Nenhum relato registrado.</p>'}</div><div role="status" aria-live="polite" data-page-status></div></section>`;
  bind(target);
 }catch(e){if(stamp===version&&currentView()==='vehicles')target.innerHTML=`<div class="vehicle-page"><div class="notice danger" role="alert">Não foi possível carregar veículos. ${E(e.message)}<p>Atualize a página e tente novamente. Se o problema persistir, peça à administração para conferir o acesso ao módulo.</p></div><button type="button" class="btn" data-refresh>Tentar novamente</button></div>`;q('[data-refresh]',target)?.addEventListener('click',render)}finally{if(stamp===version)loading=false}
}
function fileButtons(uso,relato){return state.arquivos.filter(f=>uso?f.uso_id===uso:f.relato_id===relato).map(f=>`<button type="button" class="btn ghost" data-file="${f.id}">Foto ${E(f.etapa)}</button>`).join('')}
function history(usos){return `<div class="vehicle-history">${usos.map(u=>`<article class="card"><div class="vehicle-heading"><b>${E(u.veiculo_id.toUpperCase())} • ${E(u.destino)}</b><span class="badge">${E(u.estado)}</span></div><p>${E(u.motorista_nome)} • ${date(u.retirada_em)} → ${date(u.devolucao_em)}</p><small>${num(u.km_inicial)} km → ${u.km_final===null?'A devolver':num(u.km_final)+' km'} ${u.estado==='devolvido'?'• '+num(u.km_final-u.km_inicial)+' km reais':''}</small>${u.cancelamento?`<p>Cancelamento: ${E(u.cancelamento)}</p>`:''}<div class="actions">${fileButtons(u.id)}${u.estado!=='cancelado'?`<button type="button" class="btn ghost" data-link="${u.id}">Vincular / revisar combustível</button>`:''}${u.estado==='aberto'&&(u.motorista===state.eu||state.admin)?`<button type="button" class="btn" data-finish="${u.id}">Devolver</button>`:''}</div>${u.estado==='devolvido'?metricHtml([u],state.despesas):''}</article>`).join('')||'<p class="empty">Nenhum uso registrado.</p>'}</div>`}
function bind(target){
 q('[data-refresh]',target).onclick=render;q('[data-requests]',target)?.addEventListener('click',()=>q('.nav [data-view=invoices]')?.click());
 const bindAll=(attr,fn)=>qa(`[${attr}]`,target).forEach(b=>b.onclick=()=>fn(b.getAttribute(attr)));
 q('[data-analysis]',target)?.addEventListener('click',analyzeEvidence);
 const use=id=>state.usos.find(u=>u.id===id),car=id=>state.veiculos.find(c=>c.id===id);
 bindAll('data-start',id=>start(car(id)));bindAll('data-finish',id=>finish(use(id)));bindAll('data-cancel-use',id=>cancel(use(id)));bindAll('data-report',id=>report(car(id)));bindAll('data-link',id=>link(use(id)));
 bindAll('data-file',async id=>{try{await download(id)}catch(e){q('[data-page-status]',target).textContent=e.message}});

}
window.addEventListener('click',e=>{if(!e.target.closest?.('.nav [data-view=vehicles]'))return;e.preventDefault();e.stopImmediatePropagation();render()},true);
// O roteador central e os guardas de perfil conhecem a nova view; navegação preserva o shell.
let scheduled=false;new MutationObserver(()=>{if(scheduled)return;scheduled=true;queueMicrotask(()=>{scheduled=false;if(!currentUser()){dismiss();state=null;version++;return}ensureNav();if(currentView()==='vehicles'&&!q('.vehicle-page')&&!loading&&q('#content')?.dataset.canonicalView!=='vehicles')render()})}).observe(document.getElementById('app')||document.body,{childList:true,subtree:true});
// Monta o shell por uma rota legada permitida e restaura a rota nova em seguida.
// Preserva byte a byte o bundle delimitado e não muda papéis ou acessos antigos.
try{const legacyApp=typeof app==='function'?app:window.app;if(legacyApp&&!legacyApp.__vehicleShell){const wrapped=function(){const vehicles=currentView()==='vehicles';if(vehicles){try{view='trips'}catch{}window.view='trips'}const out=legacyApp.apply(this,arguments);if(vehicles)render();return out};wrapped.__vehicleShell=true;try{app=wrapped}catch{}window.app=wrapped}}catch{}
window.IntegralVehicles={render,ensureNav};ensureNav();
})();
