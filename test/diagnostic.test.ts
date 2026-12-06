import { test } from 'node:test';
import assert from 'node:assert/strict';
import {parseSample,summarize,type Sample} from '../src/diagnostic.ts';
const quiet:Sample={cpu:24,availableMiB:4096,pagesInput:0,diskBusy:14,diskBytes:0,processes:[]};
test('rejeita metadados inválidos sem convertê-los em zero',()=>{
 assert.equal(parseSample({kind:'other'}),null);
 const x=parseSample({kind:'sample',cpu:180,availableMiB:0,pagesInput:30,diskBusy:NaN})!;
 assert.equal(x.cpu,null);assert.equal(x.availableMiB,0);assert.equal(x.diskBusy,null);
});
test('separa saturação de disco de espaço ocupado e ignora picos isolados',()=>{
 const single=Array.from({length:12},(_,i)=>({...quiet,cpu:i===3?100:24,diskBusy:99}));
 const d=summarize(single,8192,{free:60*1024**3,total:100*1024**3},60);
 assert.equal(d.findings.length,1);assert.match(d.findings[0].title,/Disco ocupado/);
 assert.equal(d.counts.cpu,12);
 const small=summarize(Array(12).fill(quiet),8192,{free:2*1024**3,total:100*1024**3},60);
 assert.deepEqual(small.findings.map(f=>f.title),['Pouco espaço na unidade do Windows']);
});
test('pressão de memória requer leituras de páginas e nível baixo sustentado',()=>{
 assert.equal(summarize(Array(12).fill({...quiet,availableMiB:400}),8192,null,60).findings.length,0);
 const hot={...quiet,cpu:89,availableMiB:400,pagesInput:130,processes:[{name:'dev',pid:7,cpu:22,ram:1900}]};
 const d=summarize(Array(12).fill(hot),8192,null,60);
 assert.equal(d.findings.length,2);assert.equal(d.topCpu[0].cpu,22);assert.equal(d.topRam[0].ram,1900);
 assert.equal(summarize(Array(3).fill(hot),8192,null,15,true).findings.length,0);
});
