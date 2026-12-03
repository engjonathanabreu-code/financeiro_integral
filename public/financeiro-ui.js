/* Shared, browser-only dialog and view lifecycle helpers. */
(function(root){
'use strict';
const dialogs=new Map();let nextId=0;
const focusable=dialog=>[...dialog.querySelectorAll('button,a[href],input,select,textarea,[tabindex]')]
 .filter(el=>el.tabIndex>=0&&!el.matches(':disabled')&&!el.hidden&&!el.closest('[inert]')&&el.getClientRects().length&&!['hidden','collapse'].includes(getComputedStyle(el).visibility))
 .sort((a,b)=>(a.tabIndex>0?a.tabIndex:Number.MAX_SAFE_INTEGER)-(b.tabIndex>0?b.tabIndex:Number.MAX_SAFE_INTEGER));
function setupDialog(backdrop,{trigger=document.activeElement,title,onClose,beforeClose}={}){
 if(!backdrop||dialogs.has(backdrop))return dialogs.get(backdrop);
 const dialog=backdrop.querySelector('.modal')||backdrop;
 dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.tabIndex=-1;
 const heading=dialog.querySelector('h2,h3,h4');
 if(heading){if(!heading.id)heading.id='integral-dialog-title-'+(++nextId);dialog.setAttribute('aria-labelledby',heading.id)}
 else dialog.setAttribute('aria-label',title||'Janela');
 dialog.querySelectorAll('button').forEach(button=>{if(button.textContent.trim()==='×'&&!button.hasAttribute('aria-label'))button.setAttribute('aria-label','Fechar')});
 dialog.querySelectorAll('label').forEach(label=>{const field=label.nextElementSibling;if(!label.htmlFor&&field?.matches('input,select,textarea')){if(!field.id)field.id='integral-field-'+(++nextId);label.htmlFor=field.id}});
 let disposed=false;
 function dispose(){
  if(disposed)return;disposed=true;
  const wasTop=[...dialogs.keys()].at(-1)===backdrop;dialogs.delete(backdrop);
  if(!wasTop)return;
  const top=[...dialogs.keys()].filter(el=>el.isConnected).at(-1),remaining=top&&(top.querySelector('.modal')||top);
  if(trigger?.isConnected&&(!remaining||remaining.contains(trigger)))trigger.focus();
  else if(remaining&&!remaining.contains(document.activeElement))(focusable(remaining)[0]||remaining).focus();
 }
 function close(){if(beforeClose?.()===false)return false;backdrop.remove();dispose();onClose?.();return true}
 backdrop.addEventListener('click',event=>{if(event.target.closest('[data-close],[data-history-close],[data-pclose],[data-muni-close],[data-future-close]')&&beforeClose?.()===false){event.preventDefault();event.stopImmediatePropagation()}},true);
 const api={close,dispose};dialogs.set(backdrop,api);
 (focusable(dialog)[0]||dialog).focus();return api;
}
document.addEventListener('keydown',event=>{
 const entries=[...dialogs.keys()].filter(el=>el.isConnected);const backdrop=entries.at(-1);if(!backdrop)return;
 if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();dialogs.get(backdrop).close();return}
 if(event.key!=='Tab')return;
 const dialog=backdrop.querySelector('.modal')||backdrop,items=focusable(dialog),first=items[0],last=items.at(-1);
 if(!first){event.preventDefault();dialog.focus();return}
 if(!dialog.contains(document.activeElement)){event.preventDefault();(event.shiftKey?last:first).focus()}
 else if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}
 else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}
},true);
// Dialogs are body children in this application. Avoid observing every table cell.
const bodyObserver=new MutationObserver(records=>{
 for(const [element,api]of dialogs)if(!element.isConnected)api.dispose();
 for(const record of records)for(const node of record.addedNodes)if(node.nodeType===1&&node.matches('.modal-backdrop')&&!node.querySelector('[role=dialog]'))setupDialog(node);
});
bodyObserver.observe(document.body,{childList:true});
function observeReceivables(callback){
 let contentObserver,content;const modalObservers=new Map();
 const refresh=()=>{
  const active=root.IntegralFinanceRouter?.current('receivables')??document.querySelector('#title')?.textContent?.trim()==='Recebimentos';
  const next=active?document.querySelector('#content'):null;
  if(content!==next){contentObserver?.disconnect();content=next;if(content){contentObserver=new MutationObserver(callback);contentObserver.observe(content,{childList:true,subtree:true})}}
  const currentModals=active?[...document.querySelectorAll('.modal-backdrop[id^="receb"]')]:[];
  for(const [modal,observer]of modalObservers)if(!currentModals.includes(modal)){observer.disconnect();modalObservers.delete(modal)}
  for(const modal of currentModals)if(!modalObservers.has(modal)){const observer=new MutationObserver(callback);observer.observe(modal,{childList:true,subtree:true});modalObservers.set(modal,observer)}
  if(active)callback();
 };
 const modals=new MutationObserver(records=>{if(records.some(record=>[...record.addedNodes,...record.removedNodes].some(node=>node.nodeType===1&&node.matches('.modal-backdrop'))))refresh()});
 modals.observe(document.body,{childList:true});
 document.addEventListener('integral:navigation',refresh);root.addEventListener('load',refresh,{once:true});refresh();
 return()=>{contentObserver?.disconnect();for(const observer of modalObservers.values())observer.disconnect();modals.disconnect();document.removeEventListener('integral:navigation',refresh);root.removeEventListener('load',refresh)};
}
root.IntegralUI={setupDialog,observeReceivables};
})(window);
