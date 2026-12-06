import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,realpath,rm,symlink,writeFile} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {artifacts,inside,scan,validateCandidate} from '../src/engine.ts';

test('limita candidatos a artefatos de um projeto com manifesto e, para node_modules, lockfile',()=>{
 assert.equal(artifacts(new Set(['package.json']),'.next'),true);
 assert.equal(artifacts(new Set(['package.json']),'node_modules'),false);
 assert.equal(artifacts(new Set(['package.json','pnpm-lock.yaml']),'node_modules'),true);
 assert.equal(artifacts(new Set(['package.json','pnpm-lock.yaml']),'dist'),false);
 assert.equal(inside('/exemplo/x','/exemplo/xyz'),false);
});
test('soma tamanhos, é somente leitura e revalida manifesto após a análise',async()=>{
 const tmp=await mkdtemp(path.join(os.tmpdir(),'abre-test-'));
 try{
  const root=await realpath(tmp);
  await mkdir(path.join(root,'proj','.next'),{recursive:true});
  await writeFile(path.join(root,'proj','package.json'),'{}');
  await writeFile(path.join(root,'proj','.next','chunk.js'),'abc');
  const out=await scan(root);
  assert.equal(out.entries[0].bytes,5);
  const next=out.entries.find(x=>x.name==='.next')!;
  assert.equal(next.bytes,3);
  assert.equal(await validateCandidate(root,next),next.absolute);
  await rm(path.join(root,'proj','package.json'));
  await assert.rejects(validateCandidate(root,next));
 }finally{await rm(tmp,{recursive:true,force:true})}
});
test('não segue links de diretórios e aceita cancelar',async()=>{
 const tmp=await mkdtemp(path.join(os.tmpdir(),'abre-test-'));
 try{
  const real=path.join(tmp,'target'),root=path.join(tmp,'root');
  await mkdir(real);await mkdir(root);
  await writeFile(path.join(real,'external'),'no');
  await symlink(real,path.join(root,'foreign'),process.platform==='win32'?'junction':'dir');
  const out=await scan(root);
  assert.equal(out.entries.length,1);
  assert.equal(out.skipped,1);
  assert.equal((await scan(root,undefined,()=>true)).partial,true);
 }finally{await rm(tmp,{recursive:true,force:true})}
});

test('lista as pastas diretamente na raiz antes de gastar o orçamento numa subpasta grande',async t=>{
 const tmp=await mkdtemp(path.join(os.tmpdir(),'abre-list-'));
 t.after(()=>rm(tmp,{recursive:true,force:true}));
 const a=path.join(tmp,'a-grande'), b=path.join(tmp,'z-pequena');
 await mkdir(a);await mkdir(b);
 await Promise.all(Array.from({length:10},(_,i)=>writeFile(path.join(a,i+'.txt'),'abc')));
 let previewNames:string[]=[];
 const result=await scan(tmp,undefined,undefined,{maxItems:4,onPreview:items=>{
  previewNames=items.filter(x=>x.parent===0).map(x=>x.name).sort();
  assert.ok(items.every(x=>x.sizeStatus==='pending'&&x.bytes===0));
 }});
 assert.deepEqual(previewNames,['a-grande','z-pequena']);
 assert.equal(result.entries.find(x=>x.name==='a-grande')?.sizeStatus,'partial');
 assert.equal(result.entries.find(x=>x.name==='z-pequena')?.sizeStatus,'pending');
 assert.equal(result.entries[0].bytes,6);
 assert.equal(result.partial,true);
 assert.equal(result.cancelled,false);
});

test('cancelar após listar mantém os nomes e não exibe zero como tamanho conhecido',async t=>{
 const tmp=await mkdtemp(path.join(os.tmpdir(),'abre-stop-'));
 t.after(()=>rm(tmp,{recursive:true,force:true}));
 await mkdir(path.join(tmp,'a'));await mkdir(path.join(tmp,'b'));
 let stop=false;
 const result=await scan(tmp,undefined,()=>stop,{onPreview:()=>{stop=true}});
 assert.deepEqual(result.entries.filter(x=>x.parent===0).map(x=>x.name).sort(),['a','b']);
 assert.ok(result.entries.slice(1).every(x=>x.sizeStatus==='pending'));
 assert.equal(result.partial,true);
 assert.equal(result.cancelled,true);
});

test('não corta a lista inicial mesmo com mais de 350 pastas ou que o orçamento de medição',async t=>{
 const tmp=await mkdtemp(path.join(os.tmpdir(),'abre-many-'));
 t.after(()=>rm(tmp,{recursive:true,force:true}));
 await Promise.all(Array.from({length:351},(_,i)=>mkdir(path.join(tmp,'dir-'+i))));
 const result=await scan(tmp,undefined,undefined,{maxItems:8});
 assert.equal(result.entries.filter(x=>x.parent===0).length,351);
 assert.equal(result.entries.filter(x=>x.parent===0&&x.sizeStatus==='complete').length,7);
 assert.equal(result.entries.filter(x=>x.parent===0&&x.sizeStatus==='pending').length,344);
});
