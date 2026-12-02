/* Regras de leitura e conferência; nenhuma chamada de rede ou gravação. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.IntegralReceivablesRules=factory();
})(typeof self!=='undefined'?self:this,function(){
  'use strict';
  const norm=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase();
  const MAX_INSTALLMENTS=600,MAX_ROWS=5000,MAX_FILE_BYTES=20*1024*1024,MAX_TOTAL_INSTALLMENTS=100000;
  function dateISO(value,{date1904=false,parseExcel}={}){
    let year,month,day;
    if(typeof value==='number'){
      if(!Number.isFinite(value)||value<0||!parseExcel)return null;
      const parsed=parseExcel(value,{date1904});
      if(!parsed)return null;
      ({y:year,m:month,d:day}=parsed);
    }else if(value instanceof Date){
      if(!Number.isFinite(+value))return null;
      [year,month,day]=[value.getFullYear(),value.getMonth()+1,value.getDate()];
    }else{
      const text=String(value??'').trim();
      const iso=/^(\d{4})-(\d{1,2})-(\d{1,2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.exec(text);
      const br=/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(text);
      if(iso)[year,month,day]=iso.slice(1).map(Number);
      else if(br)[day,month,year]=br.slice(1).map(Number);
      else return null;
    }
    const date=new Date(0);date.setUTCFullYear(year,month-1,day);date.setUTCHours(0,0,0,0);
    if(year<1900||year>9999||date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||date.getUTCDate()!==day)return null;
    return date.toISOString().slice(0,10);
  }
  function moneyCents(value){
    if(typeof value==='number'){
      const cents=Math.round(value*100);
      return Number.isSafeInteger(cents)&&Math.abs(value*100-cents)<1e-7?cents:null;
    }
    const text=String(value??'').trim().replace(/^R\$\s*/i,'');
    const amount=/^(-?\d+)(?:[.,](\d{1,2}))?$/.exec(text)||/^(-?\d{1,3}(?:\.\d{3})+),(\d{1,2})$/.exec(text);
    if(!amount)return null;
    const cents=Math.abs(Number(amount[1].replaceAll('.','')))*100+Number((amount[2]||'').padEnd(2,'0'));
    return Number.isSafeInteger(cents)?(amount[1].startsWith('-')?-cents:cents):null;
  }
  function monthCount(start,end){
    if(!start||!end||end<start)return null;
    const count=(Number(end.slice(0,4))-Number(start.slice(0,4)))*12+Number(end.slice(5,7))-Number(start.slice(5,7))+1;
    return count>=1&&count<=MAX_INSTALLMENTS?count:null;
  }
  function differences(entry,client){
    const fields=[];
    if(norm(entry.nome)!==norm(client.nome))fields.push('nome');
    if(entry.numero_parcelas!==Number(client.numero_parcelas))fields.push('quantidade de parcelas');
    if(entry.primeiro_vencimento!==String(client.primeiro_vencimento||'').slice(0,10))fields.push('primeiro vencimento');
    if(moneyCents(entry.valor_parcela)!==moneyCents(client.valor_parcela))fields.push('valor da parcela');
    if(moneyCents(client.valor_global)!==entry.totalCents)fields.push('valor global');
    if(moneyCents(client.valor_entrada||0)!==0)fields.push('entrada');
    if(Number(client.dia_vencimento)!==15)fields.push('dia de vencimento');
    if(client.ativo===false)fields.push('cadastro arquivado');
    return fields;
  }
  function preview(entries,clients,municipalities){
    const existing=new Map();
    for(const client of clients){const key=String(client.municipio_id)+'|'+norm(client.codigo);if(!existing.has(key))existing.set(key,[]);existing.get(key).push(client);}
    const seen=new Map();
    return entries.map(entry=>{
      const row={...entry,errors:[...(entry.errors||[])]};
      if(row.errors.length)return {...row,state:'invalido',detail:row.errors.join('; ')};
      const key=String(row.municipio_id)+'|'+norm(row.codigo),matches=existing.get(key)||[];
      if(seen.has(key)){
        const original=seen.get(key),diff=differences(row,{...original,valor_global:original.totalCents/100,valor_entrada:0});
        return {...row,state:diff.length?'divergente':'repetido',detail:diff.length?'Código repetido na planilha com diferenças: '+diff.join(', '):'Repetido na própria planilha; somente a primeira ocorrência poderá ser importada.'};
      }
      seen.set(key,row);
      if(matches.length>1)return {...row,state:'divergente',detail:'Há mais de um cadastro existente para o município e código. Confira manualmente.'};
      if(matches.length){const diff=differences(row,matches[0]);return {...row,state:diff.length?'divergente':'repetido',detail:diff.length?'Cadastro existente difere em: '+diff.join(', '):'Cadastro existente confere; será preservado.',existingId:matches[0].id};}
      return {...row,state:'novo',detail:'Novo cadastro e parcelas após confirmação.'};
    });
  }
  function csv(rows){
    const cell=value=>{let text=String(value??'');if(/^[\s]*[=+\-@]/.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"';};
    return '\ufeff'+rows.map(row=>row.map(cell).join(';')).join('\r\n');
  }
  function reportSummary(rows){
    return rows.reduce((summary,row)=>{
      if(row.result==='Importado')summary.imported++;
      else if(row.result==='Ignorado (repetido)')summary.skipped++;
      else summary.attention++;
      return summary;
    },{imported:0,skipped:0,attention:0});
  }
  function fileSelection(){
    let revision=0,current=null;
    return {
      async read(file,reader){const token=++revision;current=null;if(!file)return null;const value=await reader(file);if(token!==revision)return null;current={file,value};return current;},
      invalidate(){revision++;current=null;},
      current(file){return current?.file===file?current:null;}
    };
  }
  function balanceCents(row){return Math.max(0,(moneyCents(row.valor_previsto)||0)+(moneyCents(row.juros||0)||0)+(moneyCents(row.multa||0)||0)-(moneyCents(row.valor_liquidado||0)||0));}
  const overdue=(row,today)=>row.ativo!==false&&!['Pago','Cancelado'].includes(row.status)&&Boolean(dateISO(row.vencimento))&&row.vencimento.slice(0,10)<today&&balanceCents(row)>0;
  return {dateISO,moneyCents,monthCount,preview,differences,csv,reportSummary,fileSelection,balanceCents,overdue,MAX_INSTALLMENTS,MAX_ROWS,MAX_FILE_BYTES,MAX_TOTAL_INSTALLMENTS};
});
