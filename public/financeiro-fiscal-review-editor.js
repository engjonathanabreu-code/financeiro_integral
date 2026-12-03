/* Integral Financeiro — revisão por IA, edição e exclusão dos documentos fiscais */
(function(){
'use strict';
const q=(s,r=document)=>r.querySelector(s), qa=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=(v='')=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[m]));
const money=n=>Number(n||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const fmt=d=>d?new Date(`${String(d).slice(0,10)}T12:00:00`).toLocaleDateString('pt-BR'):'—';
function data(){try{return db}catch{return window.db||null}}
function persist(){try{if(typeof save==='function')save();else window.save?.()}catch(e){console.error(e)}}
function redraw(){try{if(typeof documents==='function')documents()}catch(e){console.error(e)}setTimeout(decorate,40)}
async function sync(){try{await window.IntegralFinanceCloudStorage?.syncNow?.()}catch(e){console.warn('Sincronização pendente',e)}}
function candidates(){const d=data();return (d?.cashflow||[]).slice(-200).map(x=>({id:String(x.id||''),date:x.date||'',description:x.description||'',value:Number(x.value||0),source:x.source||''}))}
function modal(title,body){const x=document.createElement('div');x.className='modal-backdrop';x.innerHTML=`<section class="modal"><div class="modal-head"><h3>${esc(title)}</h3><button type="button" class="btn ghost small" data-x>Fechar</button></div>${body}</section>`;document.body.append(x);q('[data-x]',x).onclick=()=>x.remove();return x}
function getDocByName(name){const d=data();return (d?.docs||[]).find(x=>String(x.name||'').trim()===String(name||'').trim())}
const squash=v=>String(v??'').replace(/s+/g,' ').trim().toLowerCase();
const brDate=v=>v?new Date(v+'T12:00:00').toLocaleDateString('pt-BR'):'';
const brMoney=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
function getDocForRow(tr,name,taken){const d=data();const all=(d?.docs||[]).filter(x=>String(x.name||'').trim()===String(name||'').trim()&&!taken.has(x));if(all.length<=1)return all[0];const text=squash(tr.textContent);const exact=all.filter(x=>(!x.supplier||text.includes(squash(x.supplier)))&&(!x.date||text.includes(squash(brDate(x.date))))&&text.includes(squash(brMoney(x.value))));return (exact.length?exact:all)[0]}
function linkedCash(doc){const d=data();return (d?.cashflow||[]).filter(c=>doc.id!=null&&String(c.documentId)===String(doc.id))}
async function reviewDoc(doc,button){
 if(!doc)return;
 if(!window.IntegralFileUploads?.hasFile?.(doc)&&!doc.dataUrl)return alert('O arquivo original deste documento não está disponível para uma nova leitura da IA. Você ainda pode editar os dados manualmente.');
 const old=button?.textContent||'';if(button){button.disabled=true;button.textContent='Revisando...'}
 try{
  const image=doc.dataUrl||await window.IntegralFileUploads.dataUrlOf(doc);
  const r=await window.IntegralFileUploads.fetch('/api/ai-receipt',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({image,fileName:doc.name||'',sector:doc.sector||'Administrativo',context:'documento_fiscal_revisao',candidates:candidates()})});
  const out=await r.json().catch(()=>({}));if(!r.ok||!out?.ok)throw new Error(out?.details||out?.error||`HTTP ${r.status}`);
  if(out.origin)doc.supplier=String(out.origin).trim();
  if(/^\d{4}-\d{2}-\d{2}$/.test(String(out.date||'')))doc.date=out.date;
  if(Number.isFinite(Number(out.value)))doc.value=Number(out.value);
  if(out.expense_type)doc.cat=String(out.expense_type).trim();
  doc.status=out?.duplicate?.id?'Revisar IA':'Confirmado';doc.confidence=Number(out.confidence||0);doc.notes=String(out.notes||'');doc.aiReviewedAt=new Date().toISOString();
  persist();await sync();redraw();
 }catch(e){console.error(e);alert(`Não foi possível revisar com a IA: ${e.message||e}`)}finally{if(button){button.disabled=false;button.textContent=old}}
}
function editDoc(doc){
 const types=['Nota Fiscal','Cupom','Comprovante','Outros'], sectors=['Administrativo','Projetos','Topografia','Comercial','Financeiro','Atendimento','Pós-Protocolo'];
 const x=modal('Editar documento fiscal',`<form id="fiscalEdit"><div class="modal-body"><div class="form-grid"><div class="field full"><label>Documento</label><input name="name" value="${esc(doc.name||'')}" required></div><div class="field"><label>Tipo</label><select name="type">${types.map(v=>`<option ${v===doc.type?'selected':''}>${esc(v)}</option>`).join('')}</select></div><div class="field"><label>Fornecedor</label><input name="supplier" value="${esc(doc.supplier||'')}"></div><div class="field"><label>Data</label><input name="date" type="date" value="${esc(doc.date||'')}"></div><div class="field"><label>Categoria / natureza</label><input name="cat" value="${esc(doc.cat||'')}"></div><div class="field"><label>Setor</label><select name="sector">${[...new Set([doc.sector,...sectors].filter(Boolean))].map(v=>`<option ${v===doc.sector?'selected':''}>${esc(v)}</option>`).join('')}</select></div><div class="field"><label>Valor</label><input name="value" type="number" step="0.01" min="0" value="${Number(doc.value||0)}"></div><div class="field"><label>Status</label><select name="status">${['Confirmado','Revisar IA'].map(v=>`<option ${v===doc.status?'selected':''}>${v}</option>`).join('')}</select></div></div></div><div class="modal-foot"><button type="button" class="btn ghost" id="reviewInside">Revisar com IA</button><button type="submit" class="btn">Salvar alterações</button></div></form>`);
 const f=q('#fiscalEdit',x);q('#reviewInside',x).onclick=async e=>{x.remove();await reviewDoc(doc,e.currentTarget)};
 f.onsubmit=async e=>{e.preventDefault();const o=Object.fromEntries(new FormData(f));Object.assign(doc,o,{value:Number(o.value||0),manualEditedAt:new Date().toISOString()});for(const c of linkedCash(doc)){c.value=doc.value;if(doc.date)c.date=doc.date}persist();await sync();x.remove();redraw()};
}
async function deleteDoc(doc,button){
 if(!doc)return;
 const label=String(doc.name||'este documento').trim()||'este documento';
 if(!confirm(`Excluir o documento fiscal "${label}"?\n\nEsta ação removerá o documento da lista de Documentos Fiscais.`))return;
 const d=data();if(!d||!Array.isArray(d.docs))return alert('Não foi possível localizar a base de documentos fiscais.');
 const index=d.docs.indexOf(doc);
 if(index<0)return alert('Este documento não foi localizado para exclusão.');
 const links=linkedCash(doc);
 const removeLinks=links.length?confirm(`Este documento gerou ${links.length} lançamento(s) de saída no Fluxo de Caixa.

OK: remover também do Fluxo de Caixa.
Cancelar: manter o lançamento no Fluxo de Caixa.`):false;
 const old=button?.textContent||'×';if(button){button.disabled=true;button.textContent='…'}
 try{
  d.docs.splice(index,1);
  if(removeLinks&&Array.isArray(d.cashflow)){const ids=new Set(links);d.cashflow=d.cashflow.filter(c=>!ids.has(c))}
  persist();
  await sync();
  redraw();
 }catch(e){
  console.error(e);
  if(!d.docs.includes(doc))d.docs.splice(Math.min(index,d.docs.length),0,doc);
  persist();
  alert(`Não foi possível excluir o documento: ${e.message||e}`);
  if(button){button.disabled=false;button.textContent=old}
 }
}
function decorate(){
 if((q('#title')?.textContent||'').trim()!=='Documentos Fiscais')return;
 const table=qa('#content table').find(t=>/DOCUMENTO/i.test(q('thead',t)?.textContent||'')&&/FORNECEDOR/i.test(q('thead',t)?.textContent||''));if(!table)return;
 const hr=q('thead tr',table);if(hr&&!q('[data-fiscal-actions-head]',hr)){const th=document.createElement('th');th.dataset.fiscalActionsHead='1';th.textContent='Ações';hr.append(th)}
 const taken=new Set(qa('tbody tr',table).map(tr=>tr.__fiscalDoc).filter(Boolean));
 qa('tbody tr',table).forEach(tr=>{
  if(q('[data-fiscal-actions]',tr))return;const name=(q('td b',tr)?.textContent||q('td',tr)?.textContent||'').trim(),doc=getDocForRow(tr,name,taken);if(!doc)return;taken.add(doc);
  const td=document.createElement('td');td.dataset.fiscalActions='1';td.className='actions';td.style.whiteSpace='nowrap';td.innerHTML=`<button type="button" class="btn small ghost" data-ai>Revisar IA</button> <button type="button" class="btn small ghost" data-edit>Editar</button> <button type="button" class="btn small danger" data-delete title="Excluir documento" aria-label="Excluir documento">Excluir</button>`;tr.append(td);tr.__fiscalDoc=doc;
  q('[data-ai]',td).onclick=e=>reviewDoc(doc,e.currentTarget);q('[data-edit]',td).onclick=()=>editDoc(doc);q('[data-delete]',td).onclick=e=>deleteDoc(doc,e.currentTarget);
  const badge=qa('.badge',tr).find(b=>/Revisar IA/i.test(b.textContent||''));if(badge){badge.style.cursor='pointer';badge.title='Clique para pedir uma nova revisão da IA';badge.onclick=()=>reviewDoc(doc,badge)}
 });
}
const obs=new MutationObserver(()=>queueMicrotask(decorate));obs.observe(document.documentElement,{childList:true,subtree:true});
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',decorate);else decorate();
})();
