export type Proc = { pid:number; name:string; cpu:number; ram:number };
export type Sample = { cpu:number|null; availableMiB:number|null; pagesInput:number|null; diskBusy:number|null; diskBytes:number|null; processes:Proc[] };
export type Storage = {free:number;total:number};
export type Finding = { title:string; evidence:string; action:string };
export type Diagnostic = {
 samples:number; cancelled:boolean; durationSeconds:number; timestamp:number;
 cpu:number|null; availableMiB:number|null; diskBusy:number|null; diskBytes:number|null;
 counts:{cpu:number;ram:number;disk:number}; storage:Storage|null; findings:Finding[];
 topCpu:Proc[]; topRam:Proc[];
};
export const SAMPLE_COUNT=12, PERIOD_SECONDS=5;
const format=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:0});
const valid=(n:unknown,max=Infinity):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=max;
function average(nums:number[]){return nums.length?nums.reduce((a,b)=>a+b,0)/nums.length:null}
function formatPercent(value:number){return format.format(value)+'%'}
function sortLeader(list:Proc[],key:'cpu'|'ram'){return [...list].sort((a,b)=>b[key]-a[key]).slice(0,5)}
export function parseSample(raw:unknown):Sample|null{
 if(!raw||typeof raw!=='object')return null;
 const obj=raw as Record<string,unknown>;
 if(obj.kind!=='sample')return null;
 const p=(Array.isArray(obj.processes)?obj.processes:[]).slice(0,64).flatMap(p=>{
  if(!p||!valid(p.pid,4_294_967_295)||p.pid===0||typeof p.name!=='string'||!p.name.trim())return [];
  if(!valid(p.cpu,100)||!valid(p.ram))return [];
  return [{pid:p.pid,name:p.name.slice(0,100),cpu:p.cpu,ram:p.ram}];
 });
 return {cpu:valid(obj.cpu,100)?obj.cpu:null,availableMiB:valid(obj.availableMiB)?obj.availableMiB:null,
 pagesInput:valid(obj.pagesInput)?obj.pagesInput:null,diskBusy:valid(obj.diskBusy,100)?obj.diskBusy:null,
 diskBytes:valid(obj.diskBytes)?obj.diskBytes:null,processes:p};
}
export function summarize(samples:Sample[],totalMiB:number,storage:Storage|null,durationSeconds:number,cancelled=false):Diagnostic{
 const series=(key:'cpu'|'availableMiB'|'diskBusy'|'diskBytes')=>samples.flatMap(s=>s[key]===null?[]:[s[key]]);
 const cpu=series('cpu'),ram=series('availableMiB'),disk=series('diskBusy'),rate=series('diskBytes');
 const proc=new Map<string,{pid:number;name:string;cpuSum:number;ramMax:number}>();
 for(const sample of samples){
  const seen=new Set<string>();
  for(const p of sample.processes){
   const key=p.pid+':'+p.name;if(seen.has(key))continue;seen.add(key);
   const cur=proc.get(key)??{pid:p.pid,name:p.name,cpuSum:0,ramMax:0};
   cur.cpuSum+=p.cpu;cur.ramMax=Math.max(p.ram,cur.ramMax);proc.set(key,cur);
  }
 }
 const ranked=Array.from(proc.values()).map(p=>({pid:p.pid,name:p.name,cpu:p.cpuSum/Math.max(samples.length,1),ram:p.ramMax}));
 const findings:Finding[]=[];
 const minimum=6;
 if(!cancelled&&cpu.length>=minimum&&cpu.filter(x=>x>=85).length>=Math.ceil(cpu.length/2))
  findings.push({title:'CPU ocupada por vários períodos',evidence:'Uso médio de '+formatPercent(average(cpu)!)+'.',action:'Revise os processos no topo e repita o teste sem a tarefa mais pesada.'});
 const memoryLimit=Math.max(512,Math.min(2048,totalMiB*.10));
 if(!cancelled&&ram.length>=minimum&&samples.filter(s=>s.availableMiB!==null&&s.availableMiB<memoryLimit&&s.pagesInput!==null&&s.pagesInput>=50).length>=Math.ceil(ram.length/2))
  findings.push({title:'Sinais de pressão de memória',evidence:'Pouca RAM disponível junto com leituras frequentes de páginas do disco. Essas leituras, isoladamente, não provam falta de RAM.',action:'Feche manualmente um app pesado que possa parar e compare com outra análise.'});
 if(!cancelled&&disk.length>=minimum&&disk.filter(x=>x>=90).length>=Math.ceil(disk.length/2))
  findings.push({title:'Disco ocupado durante a análise',evidence:'O disco mais ocupado chegou a pelo menos 90% de atividade em metade ou mais das amostras válidas.',action:'Abra o Monitor de Recursos do Windows para identificar quem lê ou grava. Limpeza de espaço não resolve necessariamente esse gargalo.'});
 if(!cancelled&&storage&&storage.free<Math.min(storage.total*.10,10*1024**3))
  findings.push({title:'Pouco espaço na unidade do Windows',evidence:'Só '+formatPercent(storage.free/storage.total*100)+' do volume do Windows está livre.',action:'Revise o que ocupa espaço na aba Explorar. Isso não prova a causa da lentidão.'});
 return {samples:samples.length,cancelled,durationSeconds,timestamp:Date.now(),cpu:average(cpu),
  availableMiB:ram.length?Math.min(...ram):null,diskBusy:average(disk),diskBytes:average(rate),
  counts:{cpu:cpu.length,ram:ram.length,disk:disk.length},storage,findings,
  topCpu:sortLeader(ranked,'cpu').filter(x=>x.cpu>0),topRam:sortLeader(ranked,'ram').filter(x=>x.ram>0)};
}
