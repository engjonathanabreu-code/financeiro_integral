const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const {PassThrough}=require('node:stream');

const source=fs.readFileSync(path.join(__dirname,'../server.js'),'utf8');
const apiRoutes=['ai-account','ai-classify','ai-health','ai-receipt','ai-vehicle','ai-receivables','integracao-financeiro-ia','agente-financeiro'];
function fixture(t,{permissionError}={}){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'financeiro-static-boundary-'));
 t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 const root=path.join(directory,'public'),sibling=path.join(directory,'public-backup');
 fs.mkdirSync(path.join(root,'assets'),{recursive:true});fs.mkdirSync(sibling);
 const index='<html lang="pt-BR">SPA SINTÉTICA</html>',secret='ARQUIVO SINTÉTICO FORA DA RAIZ';
 fs.writeFileSync(path.join(root,'index.html'),index);
 fs.writeFileSync(path.join(root,'assets/app.js'),'window.synthetic=true;');
 fs.writeFileSync(path.join(root,'assets/arquivo com espaço.js'),'window.spaces=true;');
 for(const extension of ['css','mjs','wasm','svg','png','ico','webmanifest'])fs.writeFileSync(path.join(root,'assets/test.'+extension),'synthetic '+extension);
 fs.writeFileSync(path.join(sibling,'sibling.txt'),secret);
 fs.writeFileSync(path.join(directory,'outside.txt'),secret);
 fs.symlinkSync('app.js',path.join(root,'assets/inside-link.js'));
 fs.symlinkSync('../public-backup/sibling.txt',path.join(root,'outside-link.txt'));
 fs.symlinkSync('../public-backup',path.join(root,'outside-dir'),'dir');
 const denied=path.join(root,'assets/denied.js');fs.writeFileSync(denied,'NOT READABLE');
 const deniedReal=fs.realpathSync(denied);
 const reads=[],apiCalls=[],listens=[];let handler;
 const fileSystem={...fs,
  realpath(filename,callback){
   if(permissionError==='resolve'&&filename===denied)return queueMicrotask(()=>callback(Object.assign(Error('denied'),{code:'EACCES'})));
   return fs.realpath(filename,callback);
  },
  readFile(filename,callback){
   reads.push(filename);
   if(permissionError==='read'&&(filename===denied||filename===deniedReal))return queueMicrotask(()=>callback(Object.assign(Error('denied'),{code:'EPERM'})));
   return fs.readFile(filename,callback);
  }
 };
 vm.runInNewContext(source,{
  __dirname:directory,process:{env:{PORT:'32123'}},console:{log(){}},
  require(name){
   if(name==='http')return {createServer(callback){handler=callback;return {listen(port,ready){listens.push(port);ready();}}}};
   if(name==='fs')return fileSystem;
   if(name==='path')return path;
   if(name.startsWith('./api/'))return async(req,res)=>{apiCalls.push({name,method:req.method,url:req.url,body:req.body});return res.status(200).json({route:name,method:req.method,body:req.body});};
   throw Error('Unexpected dependency: '+name);
  }
 });
 assert.equal(typeof handler,'function');assert.deepEqual(listens,['32123']);
 function request(target,{method='GET',body}={}){
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('Handler did not finish: '+target)),3000);timer.unref();
   const req=new PassThrough();Object.assign(req,{url:target,method,headers:{}});
   const res={statusCode:200,headers:{},headersSent:false,
    setHeader(name,value){this.headers[name.toLowerCase()]=value;},
    writeHead(status,headers={}){this.statusCode=status;this.headersSent=true;for(const [name,value]of Object.entries(headers))this.setHeader(name,value);},
    end(data){clearTimeout(timer);resolve({status:this.statusCode,headers:this.headers,body:Buffer.isBuffer(data)?data.toString():String(data??'')});}
   };
   try{const pending=handler(req,res);pending?.catch?.(error=>{clearTimeout(timer);reject(error)});req.end(body??'');}catch(error){clearTimeout(timer);reject(error);}
  });
 }
 return {directory,root,sibling,index,secret,reads,apiCalls,request};
}

test('bloqueia traversal bruto e percent-encoded para diretório irmão com mesmo prefixo',async t=>{
 const f=fixture(t);
 // Demonstra a insuficiência da condição anterior usando somente arquivo sintético.
 const escaped=path.join(f.root,'/../public-backup/sibling.txt');
 assert.equal(escaped.startsWith(f.root),true);assert.equal(fs.readFileSync(escaped,'utf8'),f.secret);
 for(const target of ['/../public-backup/sibling.txt','/assets/../../public-backup/sibling.txt','/%2e%2e/public-backup/sibling.txt','/..%2fpublic-backup%2fsibling.txt','/%2E%2E%2Fpublic-backup/sibling.txt','/../outside.txt']){
  const result=await f.request(target);assert.equal(result.status,403,target);assert.equal(result.body,'Forbidden');assert.ok(!result.body.includes(f.secret));
 }
 assert.deepEqual(f.reads,[],'nenhum arquivo externo deve ser lido');
 assert.equal((await f.request('/')).body,f.index,'o handler continua atendendo após tentativas inválidas');
});

test('symlinks internos são servidos e symlinks para fora são recusados, inclusive no fallback',async t=>{
 const f=fixture(t);
 const inside=await f.request('/assets/inside-link.js');assert.equal(inside.status,200);assert.equal(inside.body,'window.synthetic=true;');
 for(const target of ['/outside-link.txt','/outside-dir/sibling.txt']){
  const result=await f.request(target);assert.equal(result.status,403,target);assert.equal(result.body,'Forbidden');
 }
 assert.ok(f.reads.every(filename=>path.relative(fs.realpathSync(f.root),filename).split(path.sep)[0]!=='..'));
 fs.unlinkSync(path.join(f.root,'index.html'));fs.symlinkSync('../public-backup/sibling.txt',path.join(f.root,'index.html'));
 const fallback=await f.request('/rota-sem-arquivo');assert.equal(fallback.status,403);assert.ok(!fallback.body.includes(f.secret));
});

test('mantém assets, tipos MIME, nomes escapados e fallback SPA dentro da raiz',async t=>{
 const f=fixture(t);
 const expected={js:'application/javascript',mjs:'application/javascript',css:'text/css',wasm:'application/wasm',svg:'image/svg+xml',png:'image/png',ico:'image/x-icon',webmanifest:'application/manifest+json'};
 for(const [extension,mime]of Object.entries(expected)){
  const target=extension==='js'?'/assets/app.js?cache=1':'/assets/test.'+extension;
  const result=await f.request(target);assert.equal(result.status,200,target);assert.equal(result.headers['content-type'],mime);
 }
 assert.equal((await f.request('/assets/arquivo%20com%20espa%C3%A7o.js')).body,'window.spaces=true;');
 for(const target of ['/','/planejamento','/contas/pagamento/123?origem=menu','/api/rota-desconhecida','/missing.js','/assets','/%252e%252e/public-backup/sibling.txt']){
  const result=await f.request(target);assert.equal(result.status,200,target);assert.equal(result.headers['content-type'],'text/html');assert.equal(result.body,f.index);
 }
 assert.ok(f.reads.every(filename=>path.relative(fs.realpathSync(f.root),filename).split(path.sep)[0]!=='..'));
});

test('encoding inválido e NUL recebem 400 sem lançar nem interromper próximas requisições',async t=>{
 const f=fixture(t);
 for(const target of ['/%','/%GG','/%E0%A4%A','/%C0%AE%2e','/assets/app.js%00','/\0']){
  const result=await f.request(target);assert.equal(result.status,400,target);assert.equal(result.body,'Bad Request');
 }
 assert.deepEqual(f.reads,[]);
 const next=await f.request('/assets/app.js');assert.equal(next.status,200);assert.equal(next.body,'window.synthetic=true;');
});

test('erros de permissão não servem arquivo nem usam fallback para disfarçar a recusa',async t=>{
 for(const permissionError of ['resolve','read']){
  const f=fixture(t,{permissionError}),result=await f.request('/assets/denied.js');
  assert.equal(result.status,403);assert.equal(result.body,'Forbidden');assert.ok(!f.reads.includes(path.join(f.root,'index.html')));
  assert.equal((await f.request('/planejamento')).body,f.index);
 }
});

test('fallback ausente continua 404 sem expor conteúdo externo',async t=>{
 const f=fixture(t);fs.unlinkSync(path.join(f.root,'index.html'));
 const result=await f.request('/missing-route');assert.equal(result.status,404);assert.equal(result.body,'404');
});

test('preserva despacho das oito APIs, JSON e query sem aplicar resolução estática',async t=>{
 const f=fixture(t);
 for(const route of apiRoutes){
  const result=await f.request('/api/'+route+'?invalid-query=%',{method:'POST',body:'{"marker":"sintético"}'});
  assert.equal(result.status,200,route);assert.equal(result.headers['content-type'],'application/json; charset=utf-8');
  assert.deepEqual(JSON.parse(result.body),{route:'./api/'+route,method:'POST',body:{marker:'sintético'}});
 }
 assert.equal(f.apiCalls.length,8);assert.deepEqual(f.reads,[]);
 const before=f.apiCalls.length,badJson=await f.request('/api/ai-account',{method:'POST',body:'{invalid'});
 assert.equal(badJson.status,400);assert.equal(JSON.parse(badJson.body).error,'INVALID_JSON');assert.equal(f.apiCalls.length,before);
 const get=await f.request('/api/ai-health');assert.equal(get.status,200);assert.equal(JSON.parse(get.body).route,'./api/ai-health');
});
