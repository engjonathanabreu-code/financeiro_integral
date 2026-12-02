/* Optional export libraries: one shared load per feature, retry after failure. */
(function(root){
'use strict';
const pending=new Map();
const specs={
 zip:{url:'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js',ready:()=>!!root.JSZip},
 xlsx:{url:'vendor/sheetjs/xlsx.full.min.js?v=0.20.3',ready:()=>!!root.XLSX},
 jspdf:{url:'https://cdn.jsdelivr.net/npm/jspdf@2.5.2/dist/jspdf.umd.min.js',ready:()=>!!root.jspdf?.jsPDF},
 autotable:{url:'https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.4/dist/jspdf.plugin.autotable.min.js',ready:()=>!!root.jspdf?.jsPDF?.API?.autoTable}
};
function load(name){
 const spec=specs[name];if(!spec)return Promise.reject(Error('Recurso desconhecido.'));
 if(spec.ready())return Promise.resolve();if(pending.has(name))return pending.get(name);
 const promise=new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src=spec.url;script.async=true;
  let timer;const finish=error=>{clearTimeout(timer);script.onload=null;script.onerror=null;if(error){script.remove();reject(error)}else resolve()};
  script.onload=()=>finish(spec.ready()?null:Error('O recurso não ficou disponível. Tente novamente.'));
  script.onerror=()=>finish(Error('Não foi possível carregar o recurso. Verifique a conexão e tente novamente.'));
  timer=setTimeout(()=>finish(Error('O carregamento demorou demais. Tente novamente.')),20000);document.head.appendChild(script);
 }).catch(error=>{pending.delete(name);throw error});pending.set(name,promise);return promise;
}
async function ensure(name){if(name==='pdf'){await load('jspdf');await load('autotable');return}await load(name)}
root.IntegralLazy={ensure};
})(window);
