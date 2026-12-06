import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseLatestRelease,findUpdate,downloadUpdate} from '../src/updates.ts';

const payload='instalador fictício para o teste';
const hash=createHash('sha256').update(payload).digest('hex');
const version='0.3.10';
const name='Abrespaco-Setup-'+version+'-x64.exe';
const url='https://github.com/vsantus/abrespaco/releases/download/v'+version+'/'+name;
const asset={name,state:'uploaded',size:Buffer.byteLength(payload),digest:'sha256:'+hash,browser_download_url:url};
const release={tag_name:'v'+version,draft:false,prerelease:false,assets:[asset]};

test('só oferece versão estável mais nova e instalador íntegro publicado',()=>{
 assert.equal(parseLatestRelease('0.3.9',release)?.version,version);
 for(const v of ['0.3.10','0.4.0','invalid'])assert.equal(parseLatestRelease(v,release),null);
 for(const r of [
  {...release,draft:true},{...release,prerelease:true},{...release,assets:[]},
  {...release,assets:[{...asset,digest:null}]},
  {...release,assets:[{...asset,browser_download_url:'https://example.com/test.exe'}]},
  {...release,assets:[{...asset,size:0}]},
 ])assert.equal(parseLatestRelease('0.3.9',r),null);
});
test('sem release, a consulta não oferece atualização',async()=>{
 assert.equal(await findUpdate('0.3.4',async()=>new Response('',{status:404})),null);
 await assert.rejects(findUpdate('0.3.4',async()=>new Response('',{status:429})));
});
test('valida tamanho e SHA-256; recusa redirecionamento externo',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'abrespaco-update-test-'));
 try{
  const update=parseLatestRelease('0.3.4',release)!;
  const target=join(dir,'ok.exe');
  await downloadUpdate(update,target,async(input)=>String(input)===url?
   new Response(null,{status:302,headers:{location:'https://release-assets.githubusercontent.com/test'}}):new Response(payload));
  assert.equal(await readFile(target,'utf8'),payload);
  await assert.rejects(downloadUpdate(update,join(dir,'bad.exe'),async()=>new Response('ruim')),/integridade/);
  await assert.rejects(downloadUpdate(update,join(dir,'too-big.exe'),async()=>new Response(payload+'1')),/tamanho/);
  await assert.rejects(downloadUpdate(update,join(dir,'unsafe.exe'),async()=>new Response(null,{status:302,headers:{location:'https://example.com/test'}})),/domínio oficial/);
 }finally{await rm(dir,{recursive:true,force:true})}
});
