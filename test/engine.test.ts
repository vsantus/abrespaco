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
