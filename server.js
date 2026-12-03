const http=require('http'),fs=require('fs'),path=require('path');
const aiAccountHandler=require('./api/ai-account');
const aiClassifyHandler=require('./api/ai-classify');
const aiHealthHandler=require('./api/ai-health');
const aiReceiptHandler=require('./api/ai-receipt');
const aiVehicleHandler=require('./api/ai-vehicle');
const aiReceivablesHandler=require('./api/ai-receivables');
const integracaoFinanceiroIA=require('./api/integracao-financeiro-ia');
const agenteFinanceiro=require('./api/agente-financeiro');
const root=path.join(__dirname,'public');
const types={'.html':'text/html','.css':'text/css','.js':'application/javascript','.mjs':'application/javascript','.wasm':'application/wasm','.png':'image/png','.svg':'image/svg+xml','.ico':'image/x-icon','.webmanifest':'application/manifest+json'};
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data))};
const readJson=req=>new Promise((resolve,reject)=>{
  let body='',tooLarge=false;
  req.setEncoding('utf8');
  req.on('data',chunk=>{
    if(tooLarge)return;
    body+=chunk;
    if(body.length<=12_000_000)return;
    tooLarge=true;
    body='';
    reject(Object.assign(new Error('PAYLOAD_TOO_LARGE'),{statusCode:413}));
  });
  req.on('end',()=>{
    if(tooLarge)return;
    try{resolve(body?JSON.parse(body):{})}catch(error){reject(error)}
  });
  req.on('error',reject);
});
function vercelResponseCompat(res){
  if(typeof res.status!=='function')res.status=function(code){this.statusCode=code;return this};
  if(typeof res.json!=='function')res.json=function(data){if(!this.headersSent)this.setHeader('Content-Type','application/json; charset=utf-8');this.end(JSON.stringify(data));return this};
  return res;
}
async function withJsonBody(req,res,handler){
  if(req.method!=='POST')return handler(req,vercelResponseCompat(res));
  try{req.body=await readJson(req);return handler(req,vercelResponseCompat(res));}
  catch(e){return json(res,e.statusCode||400,{ok:false,error:e.statusCode===413?'PAYLOAD_TOO_LARGE':'INVALID_JSON'})}
}
async function aiAccount(req,res){return withJsonBody(req,res,aiAccountHandler)}
async function aiReceipt(req,res){return withJsonBody(req,res,aiReceiptHandler)}
async function aiReceivables(req,res){return withJsonBody(req,res,aiReceivablesHandler)}
function withinRoot(base,file){
 const relative=path.relative(base,file);
 return relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative);
}
function staticError(res,status){
 res.writeHead(status,{'Content-Type':status===404?'text/html':'text/plain; charset=utf-8'});
 res.end(status===404?'404':status===403?'Forbidden':'Bad Request');
}
function serveStatic(pathname,res){
 let decoded;
 try{decoded=decodeURIComponent(pathname)}catch{return staticError(res,400)}
 if(decoded.includes('\0'))return staticError(res,400);
 const file=path.resolve(root,'.'+path.sep+(decoded==='/'?'/index.html':decoded));
 if(!withinRoot(root,file))return staticError(res,403);
 fs.realpath(root,(rootError,realRoot)=>{
  if(rootError)return staticError(res,['EACCES','EPERM'].includes(rootError.code)?403:404);
  function readVerified(filename,fallback){
   function failed(error){
    if(fallback&&['ENOENT','ENOTDIR','EISDIR'].includes(error.code))return readVerified(path.join(root,'index.html'),false);
    return staticError(res,['EACCES','EPERM'].includes(error.code)?403:404);
   }
   fs.realpath(filename,(resolveError,resolved)=>{
    if(resolveError)return failed(resolveError);
    if(!withinRoot(realRoot,resolved))return staticError(res,403);
    fs.readFile(resolved,(readError,data)=>{
     if(readError)return failed(readError);
     res.writeHead(200,{'Content-Type':types[path.extname(filename)]||'application/octet-stream'});
     res.end(data);
    });
   });
  }
  readVerified(file,true);
 });
}
http.createServer((req,res)=>{
 const pathname=(req.url||'/').split('?')[0];
 if(pathname==='/api/ai-classify')return withJsonBody(req,res,aiClassifyHandler);
 if(pathname==='/api/agente-financeiro')return withJsonBody(req,res,agenteFinanceiro);
 if(pathname==='/api/ai-account')return aiAccount(req,res);
 if(pathname==='/api/ai-vehicle')return withJsonBody(req,res,aiVehicleHandler);
 if(pathname==='/api/ai-receipt')return aiReceipt(req,res);
 if(pathname==='/api/integracao-financeiro-ia')return withJsonBody(req,res,integracaoFinanceiroIA);
 if(pathname==='/api/ai-receivables')return aiReceivables(req,res);
 if(pathname==='/api/ai-health')return withJsonBody(req,res,aiHealthHandler);
 return serveStatic(pathname,res);
}).listen(process.env.PORT||3000,()=>console.log('Integral Financeiro em http://localhost:'+(process.env.PORT||3000)));
