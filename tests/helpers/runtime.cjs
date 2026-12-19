const {DatabaseSync}=require('node:sqlite');
const {transformSync}=require('esbuild');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {webcrypto}=require('node:crypto');
function database(through=Infinity){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
 for(const name of fs.readdirSync('drizzle').filter(n=>n.endsWith('.sql')).sort()){
  if(Number(name.slice(0,4))>through)continue;
  sql.exec('BEGIN');try{sql.exec(fs.readFileSync('drizzle/'+name,'utf8'));sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e;}
 }
 return sql;
}
function binding(sql){
 return {prepare(query){
  function stmt(args=[]){return {query,args,bind(...values){return stmt(values)},async run(){return {success:true,meta:sql.prepare(query).run(...args)}},async first(){return sql.prepare(query).get(...args)||null},async all(){return {success:true,results:sql.prepare(query).all(...args),meta:{}}}}}
  return stmt();
 },async batch(statements){
  sql.exec('BEGIN');try{const result=statements.map(s=>{
   const p=sql.prepare(s.query);if(/^\s*(SELECT|WITH|PRAGMA)/i.test(s.query))return {success:true,results:p.all(...s.args),meta:{}};
   return {success:true,results:[],meta:p.run(...s.args)};
  });sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}
 }};
}
function loader(env){
 const cache=new Map();
 function load(filename){
  const file=path.resolve(filename);if(cache.has(file))return cache.get(file).exports;
  if(file.endsWith('.json'))return JSON.parse(fs.readFileSync(file,'utf8'));
  const module={exports:{}};cache.set(file,module);
  const ctx={module,exports:module.exports,Response,Request,URL,File,FormData,TextEncoder,Uint8Array,crypto:webcrypto,console,
   require(id){if(id==='cloudflare:workers')return {env};if(id.startsWith('.')){let target=path.resolve(path.dirname(file),id);if(!path.extname(target))target+='.ts';return load(target);}return require(id);}};
  const source=transformSync(fs.readFileSync(file,'utf8'),{loader:'ts',format:'cjs',define:{'import.meta.env.DEV':'false'}}).code;
  vm.runInNewContext(source,ctx,{filename:file});return module.exports;
 }
 return load;
}
module.exports={database,binding,loader};
