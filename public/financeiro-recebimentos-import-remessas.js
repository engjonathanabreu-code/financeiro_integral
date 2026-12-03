(function(){
'use strict';
const cfg=window.ERP_SUPABASE||{};
const sb=window.supabase?.createClient?.(cfg.url,cfg.publishableKey,{auth:{persistSession:true,autoRefreshToken:true}});
if(!sb)return;
const esc=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[m]));
const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase();
const uid=()=>crypto.randomUUID();

function injectStyles(){
 if(document.getElementById('recebRemessaStyles'))return;
 const s=document.createElement('style');s.id='recebRemessaStyles';s.textContent=`
 #recebModal .receb-client-cards{display:block!important;margin-top:10px!important}
 .receb-remessa-section{margin:0 0 14px}.receb-remessa-section+.receb-remessa-section{padding-top:4px}
 .receb-remessa-title{display:flex;align-items:center;gap:10px;margin:0 2px 7px;padding:7px 10px;border-radius:9px;background:#f1f7f5;color:#234b44;font-size:12px;font-weight:800;letter-spacing:.04em;text-transform:uppercase}
 .receb-remessa-title small{font-size:11px;font-weight:600;color:#78908b;letter-spacing:0;text-transform:none}
 .receb-remessa-list{display:grid;grid-template-columns:1fr;gap:6px}
 #recebModal .receb-client-card{padding:9px 11px!important;border-radius:10px!important;display:grid!important;grid-template-columns:minmax(260px,1.35fr) minmax(390px,2fr) auto;align-items:center;gap:10px;min-height:0!important}
 #recebModal .receb-client-card-head{align-items:center!important;gap:8px!important}
 #recebModal .receb-client-card h4{font-size:14px!important;line-height:1.15!important}
 #recebModal .receb-client-code{font-size:11px!important;margin-top:2px!important}
 #recebModal .receb-client-current{margin:0!important;padding:0!important;border:0!important;display:grid!important;grid-template-columns:auto auto auto auto auto auto;gap:2px 7px!important;align-items:center;font-size:11px!important}
 #recebModal .receb-client-current span{color:#718681;white-space:nowrap}
 #recebModal .receb-client-current b{font-size:12px;white-space:nowrap}
 #recebModal .receb-card-actions{margin:0!important;display:flex!important;gap:5px!important}
 #recebModal .receb-card-actions .btn{padding:5px 9px!important;min-height:28px!important;font-size:11px!important;flex:none!important}
 #recebModal .receb-status{font-size:10px!important;padding:3px 7px!important}
 .receb-import-preview{margin-top:8px;padding:9px 11px;border:1px solid #d9e5e2;border-radius:9px;background:#f8fbfa;font-size:12px;line-height:1.45}
 .receb-import-preview b{color:#204c43}
 @media(max-width:1050px){#recebModal .receb-client-card{grid-template-columns:minmax(210px,1fr) minmax(320px,1.7fr) auto}#recebModal .receb-client-current{grid-template-columns:auto auto auto auto}.receb-client-current span:nth-of-type(3),.receb-client-current b:nth-of-type(3){display:none}}
 @media(max-width:780px){#recebModal .receb-client-card{grid-template-columns:1fr auto!important}#recebModal .receb-client-current{grid-column:1/-1;grid-template-columns:1fr auto 1fr auto 1fr auto!important;border-top:1px solid #edf2f0!important;padding-top:6px!important}#recebModal .receb-card-actions{grid-column:1/-1;justify-content:flex-end}.receb-client-current span:nth-of-type(3),.receb-client-current b:nth-of-type(3){display:block}}
 @media(max-width:540px){#recebModal .receb-client-card{display:block!important}#recebModal .receb-client-current{margin-top:7px!important;grid-template-columns:1fr auto!important}#recebModal .receb-card-actions{margin-top:7px!important;justify-content:stretch}#recebModal .receb-card-actions .btn{flex:1!important}}
 `;document.head.appendChild(s);
}

const rules=window.IntegralReceivablesRules;
function fileRemessa(name){const base=norm(String(name||'').replace(/\.[^.]+$/,''));const m=base.match(/(?:^|\b)([A-Z]{2,5}\d{1,3})(?:\b|\s|-|_)/);return m?.[1]||null}
function rowRemessa(code,fileName){const c=norm(code);const m=c.match(/^([A-Z]{2,5}\d{1,3})_/);if(m)return m[1];return fileRemessa(fileName)||c.match(/^([A-Z]{2,5}\d{1,3})/)?.[1]||null}
function findHeader(rows){for(let i=0;i<Math.min(rows.length,20);i++){const r=(rows[i]||[]).map(norm);if(r.some(x=>x==='COD'||x==='CODIGO'||x==='CÓDIGO')&&r.some(x=>x==='NOME'||x==='CLIENTE'))return i}return -1}
function col(headers,aliases){const n=headers.map(norm);for(const a of aliases){const i=n.indexOf(norm(a));if(i>=0)return i}return -1}
function municipalityFor(code,fileName,municipalities){
 const prefix=value=>norm(value).replace(/[^A-Z]/g,'').slice(0,5);
 const active=municipalities.filter(m=>m.ativo!==false&&prefix(m.prefixo)).sort((a,b)=>prefix(b.prefixo).length-prefix(a.prefixo).length);
 const codeMatches=active.filter(m=>norm(code).startsWith(prefix(m.prefixo)));
 const candidates=codeMatches.length?codeMatches:active.filter(m=>norm(fileName).startsWith(prefix(m.prefixo)));
 if(!candidates.length)return null;
 const longest=prefix(candidates[0].prefixo).length;
 return candidates.filter(m=>prefix(m.prefixo).length===longest).length===1?candidates[0]:null;
}
async function parseWorkbook(file,municipalities){
 if(!rules)throw Error('As regras de importação não carregaram. Atualize a página.');
 if(!file||!file.size||file.size>rules.MAX_FILE_BYTES)throw Error('Selecione uma planilha não vazia de até 20 MB.');
 if(!/\.(xlsx|xls|xlsb|csv)$/i.test(file.name))throw Error('Selecione um arquivo CSV ou Excel.');
 await window.IntegralLazy?.ensure?.('xlsx');
 if(!window.XLSX)throw Error('O leitor de Excel está indisponível. Tente novamente.');
 // CSV deve conservar texto: coerção automática troca datas BR, remove zeros
 // de códigos e transforma moeda brasileira antes das validações locais.
 const buffer=await file.arrayBuffer(),wb=XLSX.read(buffer,{type:'array',cellDates:false,raw:/\.csv$/i.test(file.name)});
 const options={date1904:Boolean(wb.Workbook?.WBProps?.date1904),parseExcel:(value,config)=>XLSX.SSF.parse_date_code(value,config)};
 const entries=[],unrecognized=[];
 for(const sheetName of wb.SheetNames){
  const rows=XLSX.utils.sheet_to_json(wb.Sheets[sheetName],{header:1,raw:true,defval:null}),hi=findHeader(rows);
  if(hi<0){if(rows.some(row=>row.some(cell=>cell!=null&&cell!=='')))unrecognized.push(sheetName);continue;}
  const h=rows[hi]||[],ci=col(h,['COD','CODIGO']),ni=col(h,['NOME','CLIENTE']),ii=col(h,['INICIO','1º VENCIMENTO','PRIMEIRO VENCIMENTO']),fi=col(h,['FIM','ULTIMO VENCIMENTO']),vi=col(h,['VLR.PARC.','VLR PARC','VALOR PARCELA','PARCELA','VALOR']);
  if(ii<0||vi<0)throw Error('Aba '+sheetName+': informe as colunas INÍCIO e VALOR PARCELA.');
  for(let r=hi+1;r<rows.length;r++){
   const row=rows[r]||[];
   if(row.every(cell=>cell==null||cell===''))continue;
   const codigo=String(row[ci]??'').trim(),nome=String(row[ni]??'').trim();
   if(['JUROS','MULTA','TOTAL','SUBTOTAL','OBS','OBSERVACAO'].includes(norm(codigo)))continue;
   if(entries.length>=rules.MAX_ROWS)throw Error('Use até '+rules.MAX_ROWS+' linhas por arquivo.');
   const start=rules.dateISO(row[ii],options),end=rules.dateISO(fi<0||row[fi]==null||row[fi]===''?row[ii]:row[fi],options);
   const amount=rules.moneyCents(row[vi]),count=rules.monthCount(start,end),city=municipalityFor(codigo,file.name,municipalities),errors=[];
   if(!codigo||!nome)errors.push('Informe código e nome');
   if(typeof row[ci]==='number'&&!Number.isSafeInteger(row[ci]))errors.push('Código numérico impreciso: use texto na planilha');
   if(!start||!end)errors.push('Data inválida: use DD/MM/AAAA ou AAAA-MM-DD');
   else if(end<start)errors.push('O fim deve ser igual ou posterior ao início');
   else if(!count)errors.push('Use de 1 a '+rules.MAX_INSTALLMENTS+' parcelas');
   if(amount==null||amount<=0)errors.push('Informe valor positivo com até duas casas decimais');
   if(!city)errors.push('Município não identificado; confira o prefixo cadastrado');
   const totalCents=amount!=null&&count?amount*count:null;
   if(totalCents!=null&&!Number.isSafeInteger(totalCents))errors.push('Valor global excede o limite de precisão');
   entries.push({codigo,nome,municipio:city?.nome||'',municipio_id:city?.id||null,remessa:rowRemessa(codigo,file.name),primeiro_vencimento:start?start.slice(0,7)+'-15':null,numero_parcelas:count,valor_parcela:amount==null?null:amount/100,totalCents,dia_vencimento:15,sourceSheet:sheetName,sourceRow:r+1,errors});
  }
 }
 if(!entries.length)throw Error('Nenhuma linha de cliente encontrada. Confira COD, NOME, INÍCIO e VALOR PARCELA.');
 if(!Number.isSafeInteger(entries.reduce((sum,row)=>sum+(row.totalCents||0),0)))throw Error('O total do arquivo excede o limite de precisão. Divida a planilha.');
 if(entries.reduce((sum,row)=>sum+(row.numero_parcelas||0),0)>rules.MAX_TOTAL_INSTALLMENTS)throw Error('O arquivo gera mais de '+rules.MAX_TOTAL_INSTALLMENTS+' parcelas. Divida a planilha.');
 return {entries,unrecognized};
}
async function sessionUser(){
 const {data,error}=await sb.auth.getSession();
 if(error||!data?.session?.user?.id)throw Error('Entre novamente para importar clientes.');
 return data.session.user.id;
}
async function assertActor(actor){if(await sessionUser()!==actor)throw Error('A sessão mudou. Feche a importação e entre novamente.');}
async function directory(actor){
 const shared=window.IntegralDREShared;
 const [municipalities,clients]=await Promise.all([
  shared.allPages(sb,'fin_receb_municipios','id,nome,prefixo,ativo'),
  shared.allPages(sb,'fin_receb_clientes','id,municipio_id,codigo,nome,numero_parcelas,primeiro_vencimento,valor_parcela,valor_global,valor_entrada,dia_vencimento,ativo')
 ]);
 await assertActor(actor);return {municipalities,clients};
}
async function readPreview(file){
 const actor=await sessionUser(),data=await directory(actor),parsed=await parseWorkbook(file,data.municipalities);
 await assertActor(actor);
 return {actor,...parsed,rows:rules.preview(parsed.entries,data.clients,data.municipalities)};
}
async function ensureRemessa(municipioId,codigo,fileName,first,actor){
 if(!codigo)return null;
 const result=await sb.from('fin_receb_remessas').select('*').eq('municipio_id',municipioId).eq('codigo',codigo).limit(1);
 if(result.error)throw result.error;
 if(result.data?.length)return result.data[0];
 await assertActor(actor);
 const created=await sb.from('fin_receb_remessas').insert({municipio_id:municipioId,codigo,nome:String(fileName).replace(/\.[^.]+$/,'')||codigo,data_emissao:first,observacoes:'Criada na importação de planilha conferida.',ativo:true}).select().single();
 if(created.error)throw created.error;return created.data;
}
function revalidate(entries,fileName,municipalities){
 return entries.map(entry=>{
  const city=municipalityFor(entry.codigo,fileName,municipalities);
  const errors=[...(entry.errors||[])];
  if(!city||String(city.id)!==String(entry.municipio_id)||norm(city.nome)!==norm(entry.municipio))errors.push('Município ou prefixo mudou após a leitura; selecione o arquivo novamente');
  return {...entry,errors};
 });
}
async function importEntries(rows,fileName,statusEl,actor){
 const report=[];
 for(const e of rows){
  const result={...e,result:e.state==='repetido'?'Ignorado (repetido)':'Não importado',detail:e.detail};
  report.push(result);
  if(e.state!=='novo')continue;
  statusEl.textContent='Importando linha '+e.sourceRow+' da aba '+e.sourceSheet+'...';
  let clientId;
  try{
   await assertActor(actor);
   const currentMunicipality=await sb.from('fin_receb_municipios').select('id,nome,prefixo,ativo').eq('id',e.municipio_id).single();
   if(currentMunicipality.error)throw currentMunicipality.error;
   if(revalidate([e],fileName,[currentMunicipality.data])[0].errors.length)throw Error('Município ou prefixo mudou; refaça a conferência.');
   const existing=await sb.from('fin_receb_clientes').select('id').eq('municipio_id',e.municipio_id).eq('codigo',e.codigo).limit(1);
   if(existing.error)throw existing.error;
   if(existing.data?.length){result.result='Não importado (cadastro mudou)';result.detail='Um cadastro com este código surgiu após a prévia. Refaça a conferência.';continue;}
   const remessa=await ensureRemessa(e.municipio_id,e.remessa,fileName,e.primeiro_vencimento,actor);
   await assertActor(actor);
   clientId=uid();result.clientId=clientId;
   const client=await sb.from('fin_receb_clientes').insert({id:clientId,municipio_id:e.municipio_id,remessa_id:remessa?.id||null,codigo:e.codigo,nome:e.nome,valor_global:e.totalCents/100,valor_entrada:0,numero_parcelas:e.numero_parcelas,valor_parcela:e.valor_parcela,primeiro_vencimento:e.primeiro_vencimento,dia_vencimento:15,ativo:true}).select().single();
   if(client.error)throw client.error;
   if(String(client.data?.id)!==String(clientId))throw Error('Identificador do cliente não confirmado.');
   const [year,month]=e.primeiro_vencimento.split('-').map(Number);
   const parcels=Array.from({length:e.numero_parcelas},(_,index)=>{
    const date=new Date(Date.UTC(year,month-1+index,15));
    return {id:uid(),cliente_id:clientId,numero:index+1,vencimento:date.toISOString().slice(0,10),valor_previsto:e.valor_parcela,status:'Pendente',valor_liquidado:0,diferenca:0};
   });
   await assertActor(actor);
   const created=await sb.from('fin_receb_parcelas').insert(parcels);
   if(created.error)throw created.error;
   result.result='Importado';result.detail='Cliente '+clientId+' e '+parcels.length+' parcelas confirmados.';
  }catch(error){
   result.result='Falha';result.detail=String(error.message||error);
   if(clientId){
    result.result='Conferência necessária';
    result.detail+=' Identificador da tentativa de cliente: '+clientId+'. O cliente e eventuais parcelas foram preservados; não há remoção automática nem compensação confirmada. Confira cliente e parcelas antes de repetir.';
   }

  }
 }
 return report;
}
function downloadReport(rows,fileName){
 const data=[['Arquivo','Aba','Linha','Código','Cliente','Situação','Detalhe','Parcelas','Valor parcela (R$)','Valor global (R$)'],...rows.map(row=>[fileName,row.sourceSheet,row.sourceRow,row.codigo,row.nome,row.result||row.state,row.detail,row.numero_parcelas,row.valor_parcela,row.totalCents==null?'':row.totalCents/100])];
 const url=URL.createObjectURL(new Blob([rules.csv(data)],{type:'text/csv;charset=utf-8'})),link=document.createElement('a');
 link.href=url;link.download='conferencia-clientes-'+fileName.replace(/\.[^.]+$/,'')+'.csv';document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
const stateLabels={novo:'Novo',repetido:'Repetido',divergente:'Divergente',invalido:'Inválido'};
function renderPreview(box,model,fileName,page=0){
 const rows=model.rows,news=rows.filter(row=>row.state==='novo'),count=state=>rows.filter(row=>row.state===state).length;
 const size=50,pages=Math.ceil(rows.length/size),part=rows.slice(page*size,(page+1)*size);
 box.innerHTML=`<div class="receb-import-preview"><b>${esc(fileName)}</b><p>${count('novo')} novos · ${count('repetido')} repetidos · ${count('divergente')} divergentes · ${count('invalido')} inválidos.</p><p>Novos: ${news.reduce((sum,row)=>sum+row.numero_parcelas,0)} parcelas; total ${esc((news.reduce((sum,row)=>sum+row.totalCents,0)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}))}. Vencimentos no dia 15.</p><p>Cadastros existentes são preservados. Corrija linhas divergentes e inválidas antes de importar.</p>${model.unrecognized.length?`<p>Abas sem cabeçalho de clientes, fora da importação: ${esc(model.unrecognized.join(', '))}.</p>`:''}<div class="table-wrap"><table class="table"><thead><tr><th>Aba / linha</th><th>Código / nome</th><th>Situação</th><th>Parcelas / primeiro vencimento</th><th>Valor parcela / global</th><th>Conferência</th></tr></thead><tbody>${part.map(row=>`<tr><td>${esc(row.sourceSheet)} / ${row.sourceRow}</td><td>${esc(row.codigo)}<br>${esc(row.nome)}</td><td>${stateLabels[row.state]}</td><td>${row.numero_parcelas||'—'} / ${esc(row.primeiro_vencimento||'—')}</td><td>${row.valor_parcela??'—'} / ${row.totalCents==null?'—':row.totalCents/100}</td><td>${esc(row.detail)}</td></tr>`).join('')}</tbody></table></div><div class="toolbar"><span>Página ${page+1} de ${pages}</span><button type="button" class="btn ghost small" data-preview-prev ${page===0?'disabled':''}>Anterior</button><button type="button" class="btn ghost small" data-preview-next ${page+1>=pages?'disabled':''}>Próxima</button><button type="button" class="btn ghost small" data-preview-csv>Baixar conferência CSV</button></div></div>`;
 box.querySelector('[data-preview-prev]').onclick=()=>renderPreview(box,model,fileName,page-1);
 box.querySelector('[data-preview-next]').onclick=()=>renderPreview(box,model,fileName,page+1);
 box.querySelector('[data-preview-csv]').onclick=()=>downloadReport(rows,fileName);
}
function openImporter(){
 if(!rules)return alert('As regras de importação estão indisponíveis. Atualize a página.');
 document.querySelector('#recebModal')?.remove();
 const trigger=document.activeElement,d=document.createElement('div');d.id='recebModal';d.className='modal-backdrop';
 d.innerHTML='<section class="modal"><header class="modal-head"><h3>Conferir importação de clientes</h3><button type="button" class="btn icon ghost" data-close>×</button></header><div class="modal-body"><label>Planilha Excel ou CSV<input id="robustClientsFile" type="file" accept=".xlsx,.xls,.xlsb,.csv"></label><p class="notice">O município segue o prefixo cadastrado. Confira novos, repetidos, valores e vencimentos antes de importar. Nenhuma diferença atualiza cadastros existentes.</p><div id="robustPreview"></div><div id="robustStatus" role="status" aria-live="polite"></div></div><footer class="modal-foot"><button type="button" class="btn ghost" data-close>Fechar</button><button type="button" class="btn" id="robustImportSave" disabled>Importar novos conferidos</button></footer></section>';
 document.body.appendChild(d);
 const input=d.querySelector('#robustClientsFile'),box=d.querySelector('#robustPreview'),status=d.querySelector('#robustStatus'),save=d.querySelector('#robustImportSave'),selection=rules.fileSelection();
 let inFlight=false,report=null,fileName='',readRevision=0,dialog,importActor,authSubscription;
 const dispose=()=>{selection.invalidate();readRevision++;authSubscription?.data?.subscription?.unsubscribe?.();dialog?.dispose();d.remove();};
 const close=()=>{if(inFlight){status.textContent='Aguarde a conclusão para conferir o resultado antes de fechar.';return;}dispose();trigger?.focus?.();};
 dialog=window.IntegralUI?.setupDialog?.(d,{trigger,beforeClose:()=>!inFlight,onClose:close});
 authSubscription=sb.auth.onAuthStateChange?.((_event,session)=>{if(importActor&&session?.user?.id!==importActor)dispose();});
 d.querySelectorAll('[data-close]').forEach(button=>button.onclick=close);
 input.onchange=async()=>{
  const revision=++readRevision,file=input.files[0];save.disabled=true;report=null;box.replaceChildren();status.textContent=file?'Lendo e preparando a conferência...':'';
  try{
   const selected=await selection.read(file,readPreview);
   if(!selected||revision!==readRevision||!d.isConnected)return;
   importActor=selected.value.actor;fileName=file.name;renderPreview(box,selected.value,fileName);
   const rows=selected.value.rows,blocked=rows.some(row=>['invalido','divergente'].includes(row.state));
   save.disabled=blocked||!rows.some(row=>row.state==='novo');
   status.textContent=blocked?'Corrija os inválidos e divergentes e selecione a planilha novamente.':save.disabled?'Não há novos cadastros para importar.':'Conferência pronta. Confirme para importar somente os novos.';
  }catch(error){if(revision!==readRevision||!d.isConnected)return;selection.invalidate();status.textContent=String(error.message||error);}
 };
 save.onclick=async()=>{
  const selected=selection.current(input.files[0]);if(!selected||save.disabled||inFlight)return;
  const model=selected.value,news=model.rows.filter(row=>row.state==='novo');
  if(!confirm('Importar '+news.length+' novos clientes e '+news.reduce((sum,row)=>sum+row.numero_parcelas,0)+' parcelas da planilha '+selected.file.name+'?'))return;
  inFlight=true;save.disabled=true;input.disabled=true;box.querySelectorAll('button').forEach(button=>button.disabled=true);
  try{
   await assertActor(model.actor);
   const fresh=await directory(model.actor),rechecked=rules.preview(revalidate(model.entries,selected.file.name,fresh.municipalities),fresh.clients,fresh.municipalities);
   if(rechecked.some((row,index)=>row.state!==model.rows[index].state||row.errors.length)){
    selection.invalidate();status.textContent='Os cadastros mudaram após a prévia. Selecione o arquivo novamente para conferir.';return;
   }
   report=await importEntries(model.rows,selected.file.name,status,model.actor);
   const {imported,attention}=rules.reportSummary(report);
   status.innerHTML=`<p>${imported} cliente(s) importado(s); ${attention} linha(s) exigem conferência. O resultado permanece aberto. As requisições são independentes; confira falhas antes de repetir.</p><button type="button" class="btn" data-download-result>Baixar resultado por linha (CSV)</button><div class="table-wrap"><table class="table"><thead><tr><th>Aba / linha</th><th>Código</th><th>Resultado</th><th>Detalhe</th></tr></thead><tbody>${report.map(row=>`<tr><td>${esc(row.sourceSheet)} / ${row.sourceRow}</td><td>${esc(row.codigo)}</td><td>${esc(row.result)}</td><td>${esc(row.detail)}</td></tr>`).join('')}</tbody></table></div>`;
   status.querySelector('[data-download-result]').onclick=()=>downloadReport(report,selected.file.name);
   selection.invalidate();save.textContent='Selecione outro arquivo para nova conferência';
   document.dispatchEvent(new CustomEvent('integral-receivables-changed',{detail:{actor:model.actor}}));
  }catch(error){status.textContent='Não foi possível concluir: '+String(error.message||error)+'. Confira os cadastros antes de repetir.';selection.invalidate();}
  finally{inFlight=false;input.disabled=false;}
 };
 return d;
}
function bindImporter(){const button=document.querySelector('#importClients');if(button)button.onclick=openImporter;}
window.IntegralReceivablesClientImport={open:openImporter,parseWorkbook,importEntries,readPreview,revalidate,municipalityFor};
async function groupRemessas(){
 injectStyles();const modal=document.querySelector('#recebModal');if(!modal)return;const title=(modal.querySelector('.modal-head h3')?.textContent||'').trim();if(!/—\s*clientes$/i.test(title))return;const cards=modal.querySelector('.receb-client-cards');if(!cards||cards.dataset.remessaGrouped==='1')return;const cardList=[...cards.querySelectorAll('.receb-client-card[data-client-id]')];if(!cardList.length)return;cards.dataset.remessaGrouped='1';
 try{const ids=cardList.map(c=>c.dataset.clientId);const [cr,rr]=await Promise.all([sb.from('fin_receb_clientes').select('id,remessa_id,codigo').in('id',ids),sb.from('fin_receb_remessas').select('id,codigo,nome')]);if(cr.error||rr.error)throw cr.error||rr.error;const clients=new Map((cr.data||[]).map(x=>[x.id,x])),rems=new Map((rr.data||[]).map(x=>[x.id,x]));const groups=new Map();cardList.forEach(card=>{const c=clients.get(card.dataset.clientId),r=c?.remessa_id?rems.get(c.remessa_id):null;const fallback=rowRemessa(c?.codigo||'','');const code=r?.codigo||fallback||'SEM REMESSA';const label=r?.nome&&norm(r.nome)!==norm(code)?`${code} — ${r.nome}`:code;if(!groups.has(code))groups.set(code,{label,cards:[]});groups.get(code).cards.push(card)});cards.innerHTML='';[...groups.entries()].sort((a,b)=>a[0].localeCompare(b[0],'pt-BR',{numeric:true})).forEach(([code,g])=>{const sec=document.createElement('section');sec.className='receb-remessa-section';sec.innerHTML=`<div class="receb-remessa-title">${esc(g.label)} <small>${g.cards.length} cliente(s)</small></div><div class="receb-remessa-list"></div>`;const list=sec.querySelector('.receb-remessa-list');g.cards.forEach(c=>list.appendChild(c));cards.appendChild(sec)})}catch(e){cards.dataset.remessaGrouped='0'}
}

injectStyles();
const enhance=()=>{bindImporter();groupRemessas()};
if(window.IntegralUI?.observeReceivables)window.IntegralUI.observeReceivables(enhance);
else window.addEventListener('load',enhance,{once:true});
})();
