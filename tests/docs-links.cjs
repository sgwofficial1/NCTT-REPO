const {transformSync}=require('esbuild'),fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite'),{webcrypto}=require('node:crypto');
const sql=new DatabaseSync(':memory:');for(const file of fs.readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())sql.exec(fs.readFileSync('drizzle/'+file,'utf8').replaceAll('--> statement-breakpoint',''));
const objects=new Map();const bucket={async put(key,bytes){objects.set(key,bytes)},async delete(key){objects.delete(key)}};
const db={prepare(query){return {bind(...args){return {async first(){return sql.prepare(query).get(...args)||null},async all(){return {results:sql.prepare(query).all(...args)}},async run(){return sql.prepare(query).run(...args)}}}}}};
const load=require('./helpers/runtime.cjs').loader({DB:db,BUCKET:bucket});
const helpers=load('lib/docs.ts'),route=load('app/api/docs/route.ts');
async function upload(task,owner='alice',folder=null,contents='%PDF-1.7\nDummy test document') {const form=new FormData();form.set('file',new File([contents],'test.pdf',{type:'application/pdf'}));form.set('category','Housing');if(task)form.set('linkedTask',task);if(folder)form.set('folderId',folder);return route.POST(new Request('https://site.test/api/docs',{method:'POST',headers:{...(owner?{'oai-authenticated-user-id':owner}:{}),origin:'https://site.test'},body:form}))}
async function list(owner='alice'){return (await route.GET(new Request('https://site.test/api/docs',{headers:{'oai-authenticated-user-id':owner}}))).json()}
(async()=>{
 assert.equal((await upload('dd2648',null)).status,401);assert.equal((await upload('unknown')).status,400);assert.equal(objects.size,0);
 const records=[];for(const key of helpers.PREIC_TASKS){let res=await upload(key);assert.equal(res.status,201);records.push(await res.json())}
 assert.equal(records.length,6);assert.equal(new Set(records.map(r=>r.folderId)).size,1);for(const r of records){assert.equal(r.category,'TRP');assert.equal(typeof r.linkedTask,'string')}
 let a=await list();assert.equal(a.folders.length,2);assert.equal(a.docs.length,6);assert.equal(a.folders.find(f=>f.name==='Pre-Initial Counseling').parentId,a.folders.find(f=>f.name==='TRP').id);
 const b=await upload('jst','bob');assert.equal(b.status,201);let bob=await b.json();assert.notEqual(bob.folderId,records[0].folderId);assert.equal((await list('bob')).docs.length,1);
 assert.equal((await upload('jst','bob',records[0].folderId)).status,400);assert.equal((await upload('jst','alice',null,'not a PDF')).status,400);assert.equal(objects.size,7);
 await Promise.all([upload('dd2648'),upload('vmet')]);assert.equal((await list()).folders.length,2,'concurrent uploads reuse the same folder path');
 let res=await route.PATCH(new Request('https://site.test/api/docs',{method:'PATCH',headers:{origin:'https://site.test','oai-authenticated-user-id':'alice'},body:JSON.stringify({id:records[0].id,name:'renamed.pdf',category:'TRP',folderId:records[0].folderId,linkedTask:'roob'})}));assert.equal(res.status,200);assert.equal((await list()).docs.find(d=>d.id===records[0].id).linkedTask,'roob');
 console.log('PASS: all six upload links, automatic folders, owner isolation, concurrent folder reuse, format checks, auth and link editing.');
})().catch(e=>{console.error(e);process.exitCode=1});
