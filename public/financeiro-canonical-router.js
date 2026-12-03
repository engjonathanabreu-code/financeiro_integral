/* Integral Financeiro — roteador canônico oficial.
   Todas as telas especiais passam por um único controlador de navegação. */
(function(){
'use strict';
const canonicalViews=new Set(['dashboard','planning','hr','receivables','boletos','dre','vehicles']);
const q=(s,r=document)=>r.querySelector(s);
const qa=(s,r=document)=>Array.from(r.querySelectorAll(s));
function currentView(){try{return typeof view!=='undefined'?view:window.view}catch{return window.view}}
let navigationVersion=0;
function announce(){document.dispatchEvent(new CustomEvent('integral:navigation',{detail:{view:currentView(),version:navigationVersion}}))}
function setView(id){if(currentView()!==id)navigationVersion++;try{view=id}catch{}window.view=id;announce()}
function capture(id=currentView()){return {id,version:navigationVersion}}
function isCurrent(ticket){return ticket?.id===currentView()&&ticket.version===navigationVersion}
function currentUser(){try{return typeof user!=='undefined'?user:window.user}catch{return window.user}}
function norm(v){return String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()}
function canSeeReceivables(){return window.IntegralRecebimentosAccess?.allowed()===true}
function isAdmin(){return norm(currentUser()?.role||currentUser()?.tipo)==='administrador'}
function setActive(id){qa('.nav [data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===id))}
function ensureNav(){
  const nav=q('.nav');if(!nav)return;
  if(isAdmin()){
    nav.querySelectorAll('[data-view="reports"]').forEach(x=>x.remove());
    qa('.nav button').forEach(x=>{if((x.textContent||'').trim()==='Relatórios')x.remove()});
    if(!nav.querySelector('[data-view="dashboard"]')){const b=document.createElement('button');b.dataset.view='dashboard';b.textContent='Visão Geral';nav.prepend(b)}
  }
  if(canSeeReceivables()){
    if(!nav.querySelector('[data-view="boletos"]')){const b=document.createElement('button');b.dataset.view='boletos';b.textContent='Gerar Boletos';nav.appendChild(b);}
    nav.querySelectorAll('[data-view="recebimentos"],[data-view="receipts"]').forEach(x=>x.remove());
    let b=nav.querySelector('[data-view="receivables"]');
    if(!b){b=document.createElement('button');b.dataset.view='receivables';b.textContent='Recebimentos';const cash=nav.querySelector('[data-view="cashflow"]');nav.insertBefore(b,cash||nav.firstChild)}
  }
  if(isAdmin()&&window.IntegralDRE&&!nav.querySelector('[data-view="dre"]')){
    const b=document.createElement('button');b.dataset.view='dre';b.textContent='DRE';const cash=nav.querySelector('[data-view="cashflow"]');nav.insertBefore(b,cash?cash.nextSibling:null);
  }
}
let activeRender=null;
async function renderCanonical(id){
  if(!canonicalViews.has(id))return false;
  if(['receivables','boletos'].includes(id)&&!canSeeReceivables())return false;
  if(id==='dre'&&!isAdmin())return false;
  navigationVersion++;setView(id);ensureNav();setActive(id);
  const ticket=capture(id);activeRender=ticket;
  const c=q('#content');if(c)c.removeAttribute('data-canonical-view');
  try{
    if(id==='vehicles'){
      await window.IntegralVehicles.render();
    }else if(id==='dashboard'){
      const fn=window.IntegralFinanceDashboard?.render||window.renderFinanceDashboardFinal;if(typeof fn!=='function')return false;await fn();
    }else if(id==='planning'){
      const fn=window.planningCanonical;if(typeof fn!=='function')return false;await fn();
    }else if(id==='hr'){
      const fn=window.IntegralFinanceRH?.render;if(typeof fn!=='function')return false;await fn();
    }else if(id==='boletos'){
      await window.IntegralBoletos.render();
    }else if(id==='dre'){
      const fn=window.IntegralDRE?.render;if(typeof fn!=='function')throw new Error('Módulo DRE não carregado.');await fn();
    }else if(id==='receivables'){
      const fn=window.IntegralReceivables?.render;if(typeof fn!=='function')throw new Error('Módulo de Recebimentos não carregado.');await fn();
    }
    if(!isCurrent(ticket))return false;
    const out=q('#content');if(out)out.dataset.canonicalView=id;
    announce();
    setActive(id);return true;
  }catch(err){if(!isCurrent(ticket))return false;console.error('Roteador canônico:',id,err);const out=q('#content');/* Marca a tela como tratada para o observer não tentar renderizar de novo em loop. */if(out){out.innerHTML=`<div class="notice danger">Não foi possível carregar esta tela: ${String(err?.message||err).replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[m]))}. Clique no menu para tentar novamente.</div>`;out.dataset.canonicalView=id}return false}finally{if(activeRender===ticket)activeRender=null}
}

let pendingCanonical=null;
function requestCanonical(id){
 if(pendingCanonical?.id===id||activeRender?.id===id&&isCurrent(activeRender))return;
 const pending={id,ticket:capture(id)};pendingCanonical=pending;
 queueMicrotask(async()=>{
  if(!isCurrent(pending.ticket)){if(pendingCanonical===pending)pendingCanonical=null;return}
  try{await renderCanonical(id)}finally{if(pendingCanonical===pending)pendingCanonical=null}
 });
}
const knownViews=new Set([...canonicalViews,'accounts','institutionalClients','erpProjects','documents','cashflow','budgets','trips','invoices','registers','users','financialAgent']);
const fields={competencia:'#recebMonth,#cashEditMonth',ano:'#dreYear',busca:'#recebClientSearch input'};
let restoring=false,initialRestored=false,restoringHash=null,restoringButton=null,observedHash=location.hash;
function readRoute(){const params=new URLSearchParams(location.hash.slice(1));return {module:params.get('modulo'),params}}
function writeRoute(id,{replace=false}={}){
 if(restoring||!knownViews.has(id))return;
 const before=readRoute(),params=new URLSearchParams();params.set('modulo',id);
 if(before.module===id)for(const key of Object.keys(fields))if(before.params.has(key))params.set(key,before.params.get(key));
 if(id==='invoices'&&before.params.has('solicitacao'))params.set('solicitacao',before.params.get('solicitacao'));
 const next='#'+params.toString();if(location.hash!==next)history[replace?'replaceState':'pushState'](history.state,'',next);
 observedHash=location.hash;
}
function validField(key,value){return key==='competencia'?/^\d{4}-(0[1-9]|1[0-2])$/.test(value):key==='ano'?/^\d{4}$/.test(value):value.length<=160}
function restoreFields(params){
 for(const [key,selector]of Object.entries(fields)){
  const value=params.get(key),field=q(selector);if(value===null||!field||!validField(key,value))continue;
  if(field.value!==value){field.value=value;field.dispatchEvent(new Event(key==='busca'?'input':'change',{bubbles:true}))}
 }
}
async function restoreRoute(){
 const hash=location.hash;observedHash=hash;if(restoring&&restoringHash===hash)return;
 const route=readRoute(),id=route.module;if(!knownViews.has(id)||!currentUser())return;
 ensureNav();const button=q(`.nav [data-view="${id}"]`);if(!button||button.hidden||button.disabled)return;
 restoring=true;restoringHash=hash;
 try{
  if(canonicalViews.has(id)){setView(id);await renderCanonical(id)}else{
   restoringButton=button;try{button.click()}finally{restoringButton=null}
   await new Promise(resolve=>setTimeout(resolve,0));
  }
  if(currentView()===id&&location.hash===hash)restoreFields(route.params);
 }finally{if(restoringHash===hash){restoring=false;restoringHash=null}}
}
document.addEventListener('click',ev=>{
 const btn=ev.target.closest?.('.nav [data-view]');if(!btn)return;
 const id=btn.dataset.view;if(!knownViews.has(id))return;
 if(['receivables','boletos'].includes(id)&&!canSeeReceivables()){ev.preventDefault();ev.stopImmediatePropagation();return}
 if(restoring&&btn!==restoringButton){restoring=false;restoringHash=null}
 writeRoute(id);setView(id);
 if(!canonicalViews.has(id)){setTimeout(announce,0);return}
 ev.preventDefault();ev.stopImmediatePropagation();ensureNav();setActive(id);requestCanonical(id);
},true);
function fieldChanged(event){
 if(restoring)return;
 const key=Object.keys(fields).find(name=>event.target.matches?.(fields[name]));if(!key)return;
 if(key==='busca'&&event.type!=='input'||key!=='busca'&&event.type!=='change')return;
 const id=currentView();if(!knownViews.has(id)||!validField(key,event.target.value))return;
 writeRoute(id,{replace:true});const route=readRoute();if(event.target.value)route.params.set(key,event.target.value);else route.params.delete(key);
 const next='#'+route.params.toString();if(location.hash!==next)history[key==='busca'?'replaceState':'pushState'](history.state,'',next);
 observedHash=location.hash;
}
document.addEventListener('input',fieldChanged,true);document.addEventListener('change',fieldChanged,true);
document.addEventListener('click',event=>{if(event.target.closest?.('#prevMonth,#nextMonth'))queueMicrotask(()=>{const field=q('#recebMonth');if(field)fieldChanged({type:'change',target:field})})});
// A history traversal can emit both events, even after a fast render has finished.
function restoreFromHistory(){if(location.hash!==observedHash)restoreRoute()}
window.addEventListener('popstate',restoreFromHistory);window.addEventListener('hashchange',restoreFromHistory);

/* A shell (sidebar, #content, botão Sair) é responsabilidade exclusiva do
   app legado e precisa SEMPRE ser montada, inclusive no login. */
try{
  const legacyApp=typeof app==='function'?app:null;
  if(legacyApp&&!legacyApp.__canonicalWrapped){
    const wrappedApp=function(){
      const result=legacyApp.apply(this,arguments);
      queueMicrotask(ensureNav);
      return result;
    };
    wrappedApp.__canonicalWrapped=true;
    wrappedApp.__legacyApp=legacyApp;
    app=wrappedApp;window.app=wrappedApp;
  }
}catch{}

/* O render legado é quem pinta a tela de negócio. Para views canônicas ele
   não desenha nada — assim Documentos nunca sobrescreve Recebimentos. */
try{
  const legacyRender=typeof render==='function'?render:window.render;
  if(typeof legacyRender==='function'&&!legacyRender.__canonicalRenderWrapped){
    const wrappedRender=function(){
      const id=currentView();
      if(canonicalViews.has(id)){ ensureNav(); requestCanonical(id); return; }
      return legacyRender.apply(this,arguments);
    };
    wrappedRender.__canonicalRenderWrapped=true;
    wrappedRender.__legacyRender=legacyRender;
    render=wrappedRender;window.render=wrappedRender;
  }
}catch{}

let reconcileScheduled=false;
function reconcile(){
  reconcileScheduled=false;ensureNav();if(!initialRestored&&currentUser()&&q('.nav')){initialRestored=true;if(readRoute().module){restoreRoute();return}}const id=currentView();if(!canonicalViews.has(id)||activeRender?.id===id&&isCurrent(activeRender))return;
  const c=q('#content');if(!c||c.dataset.canonicalView===id)return;requestCanonical(id);
}
function scheduleReconcile(){if(reconcileScheduled)return;reconcileScheduled=true;queueMicrotask(reconcile)}
const root=q('#app');if(root)new MutationObserver(scheduleReconcile).observe(root,{childList:true,subtree:true});
window.addEventListener('load',scheduleReconcile,{once:true});setTimeout(scheduleReconcile,0);
window.IntegralFinanceRouter={render:renderCanonical,canonicalViews:[...canonicalViews],ensureNav,capture,isCurrent,current:id=>currentView()===id,readRoute,restoreRoute};
window.__INTEGRAL_FINANCEIRO_CANONICAL__='2026-09-09-shellfix';
})();
