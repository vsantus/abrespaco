import React, {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import '@fontsource/press-start-2p/latin-400.css';
import './ui.css';
import appIcon from '../assets/abrespaco-icon.png';
import broomLeft from './assets/chibi-varrendo.webp';
import broomRight from './assets/chibi-varrendo-direita.webp';
import type {Diagnostic} from './diagnostic';

type Item={id:number,parent:number|null,name:string,rel:string,bytes:number,sizeStatus:'pending'|'partial'|'complete',kind:'file'|'folder',candidate:boolean};
type Scan={root:string,entries:Item[],skipped:number,partial:boolean,cancelled:boolean};
type Installed={name:string,publisher:string,version:string};
type SweepOperation='scan'|'diagnosis'|'cleanup';
interface Bridge{
 checkUpdate:()=>Promise<{version:string}|null>;
 installUpdate:(version:string)=>Promise<'unavailable'|'cancelled'|'opened'>;
 scan:()=>Promise<Scan|null>; stop:()=>Promise<void>; reveal:(id:number)=>Promise<void>;
 trash:(id:number)=>Promise<boolean>; apps:()=>Promise<Installed[]>; settings:()=>Promise<void>;
 onOperationStarted:(cb:(op:SweepOperation)=>void)=>()=>void;
 onScanPreview:(cb:(data:Scan)=>void)=>()=>void;
 onProgress:(cb:(count:number)=>void)=>()=>void;
 diagnose:()=>Promise<Diagnostic>; stopDiagnosis:()=>Promise<void>;
 startup:()=>Promise<Array<{name:string;location:string}>>;
 startupSettings:()=>Promise<void>; performanceTools:()=>Promise<void>;
 onDiagnosisProgress:(cb:(d:{elapsed:number;readings:number})=>void)=>()=>void;
}
declare global { interface Window { abre: Bridge } }
const number=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1});
function bytes(n:number){
 const i=n<1024?0:Math.min(4,Math.floor(Math.log(n)/Math.log(1024)));
 return number.format(n/1024**i)+' '+['B','KiB','MiB','GiB','TiB'][i];
}
function sizeLabel(item:Item|undefined,scanning:boolean){
 if(item?.sizeStatus==='complete')return bytes(item.bytes);
 if(scanning)return 'Calculando…';
 if(item?.sizeStatus==='partial')return item.bytes>0?bytes(item.bytes)+' (parcial)':'Parcial, sem total';
 return 'Não calculado';
}
const PAGE_SIZE=350;
function errorText(e:unknown){return e instanceof Error?e.message:String(e)}
const tabs=['Explorar','Limpar','Desinstalar','Diagnóstico'] as const;
type Tab=typeof tabs[number];

function SweepMascot({active}:{active:boolean}){
 return <div className="sweep-mascot" aria-hidden="true" hidden={!active}>
  <img className="sweep-left" src={broomLeft} alt="" draggable={false}/>
  <img className="sweep-right" src={broomRight} alt="" draggable={false}/>
 </div>;
}

function App(){
 const api=window.abre;
 const [tab,mode]=useState<Tab>('Explorar'),[data,setData]=useState<Scan|null>(null);
 const [page,setPage]=useState(0);
 const [folder,setFolder]=useState(0),[query,setQuery]=useState('');
 const [busy,setBusy]=useState(false),[working,setWorking]=useState(false),[progress,setProgress]=useState(0);
 const [apps,setApps]=useState<Installed[]>([]),[appsLoaded,setAppsLoaded]=useState(false);
 const [note,setNote]=useState(''),[error,setError]=useState(false);
 const [sweep,setSweep]=useState<SweepOperation|null>(null);
 const [update,setUpdate]=useState<{version:string}|null>(null);
 const [installing,setInstalling]=useState(false);
 useEffect(()=>{
  let active=true,checking=false;
  async function check(){
   if(checking)return;
   checking=true;
   try{
    const latest=await api.checkUpdate();
    if(active)setUpdate(latest);
   }catch{
    if(active)setUpdate(null);
   }finally{checking=false}
  }
  void check();
  const timer=window.setInterval(()=>void check(),30*60_000);
  return ()=>{active=false;window.clearInterval(timer)};
 },[api]);
 useEffect(()=>api.onScanPreview(next=>{setData(next);setFolder(0);setQuery('');setPage(0)}),[api]);
 useEffect(()=>api.onProgress(setProgress),[api]);
 useEffect(()=>api.onOperationStarted(operation=>{
  setSweep(operation);
  if(operation==='scan'){setData(null);setFolder(0);setQuery('');setPage(0)}
 }),[api]);
 function diagnosisBusy(active:boolean){
  setWorking(active);
  if(!active)setSweep(null);
 }
 function tell(text:string,isError=false){setNote(text);setError(isError)}
 async function perform(fn:()=>Promise<void>){try{await fn()}catch(e){tell(errorText(e),true)}}
 async function applyUpdate(){
  if(!update||installing||busy||working)return;
  setInstalling(true);tell('');
  try{
   const result=await api.installUpdate(update.version);
   if(result==='opened')tell('Instalador aberto. Siga os passos no Windows para concluir.');
   if(result==='unavailable'){setUpdate(null);tell('Essa versão não está mais disponível.')}
  }catch(e){tell(errorText(e),true)}
  finally{setInstalling(false)}
 }
 async function analyze(){
  setBusy(true);setProgress(0);tell('');
  try {
   const next=await api.scan();
   if(next){setData(next);if(tab==='Desinstalar') mode('Explorar');}
  }catch(e){tell(errorText(e),true)}
  finally {setBusy(false);setSweep(null)}
 }
 async function changeTab(t:Tab){
  mode(t);setQuery('');tell('');
  if(t==='Desinstalar'&&!appsLoaded){
   setWorking(true);
   await perform(async()=>{setApps(await api.apps());setAppsLoaded(true)});
   setWorking(false);
  }
 }
 const rows=useMemo(()=>{
  const all=data?.entries??[], q=query.trim().toLocaleLowerCase();
  const bySize=(a:Item,b:Item)=>Number(a.sizeStatus==='pending')-Number(b.sizeStatus==='pending')||b.bytes-a.bytes||a.name.localeCompare(b.name);
  if(tab==='Limpar')return all.filter(x=>x.candidate&&(!q||x.rel.toLocaleLowerCase().includes(q))).sort(bySize);
  return all.filter(x=>x.id!==0&&(q?x.name.toLocaleLowerCase().includes(q):x.parent===folder)).sort(bySize);
 },[data,folder,query,tab]);
 const pageCount=Math.max(1,Math.ceil(rows.length/PAGE_SIZE));
 const visiblePage=Math.min(page,pageCount-1);
 const resultList=useRef<HTMLDivElement>(null);
 useLayoutEffect(()=>{
  if(resultList.current)resultList.current.scrollTop=0;
 },[data?.root,folder,query,tab,visiblePage]);
 useLayoutEffect(()=>setPage(0),[data?.root,folder,query,tab]);
 const filteredApps=apps.filter(a=>a.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
 const current=data?.entries[folder];
 async function trash(id:number){
  setWorking(true);
  try{
   await perform(async()=>{if(await api.trash(id)){setData(null);setFolder(0);tell('Pasta movida para a Lixeira. Faça uma nova análise para atualizar os tamanhos.')}});
  }finally{setWorking(false);setSweep(null)}
 }
 return <main className={sweep?'is-sweeping':undefined}>
  <header><div><div className="brand"><img src={appIcon} alt="" className="brand-icon"/> Abrespaço <small>V0.3.7</small></div><p>UTILITÁRIO DE DISCO <span className="accent">/</span> MODO LOCAL</p></div>
   <div className="header-actions">
    {update&&<button className="update-button" title={'Versão '+update.version+' disponível'} onClick={()=>void applyUpdate()} disabled={busy||working||installing}>
     <span className="update-arrow" aria-hidden="true"/>{installing?'Preparando…':'Update'}
    </button>}
    <button className="primary" onClick={()=>void analyze()} disabled={busy||working||installing}>{busy?(sweep==='scan'?'Analisando…':'Escolhendo pasta…'):'Escolher pasta'}</button>
   </div>
  </header>
  <nav aria-label="Áreas do aplicativo">{tabs.map(t=><button key={t} aria-current={tab===t?'page':undefined} onClick={()=>void changeTab(t)} disabled={busy||working||installing}><span className="stage" aria-hidden="true">0{tabs.indexOf(t)+1}</span> {t}</button>)}</nav>
  <section>
   {sweep==='scan'&&<div className="notice" role="status">Varredura ativa · {number.format(progress)} itens verificados. <button onClick={()=>void perform(()=>api.stop())}>Parar</button></div>}
   {sweep==='cleanup'&&<p className="notice" role="status">Movendo pasta para a Lixeira…</p>}
   {note&&<div className={'notice '+(error?'error':'')} role={error?'alert':'status'}>{note}</div>}
   {tab==='Diagnóstico'?<DiagnosticPanel api={api} onBusy={diagnosisBusy}/>:tab==='Desinstalar'?<>
    <h1>Aplicativos instalados</h1><p>A lista cobre apps desktop registrados. Para remover, use a opção de desinstalação do próprio Windows. Apps da Store também podem aparecer nas Configurações.</p>
    <button className="primary" disabled={busy||working} onClick={()=>void perform(()=>api.settings())}>Abrir Aplicativos instalados</button>
    <label>Localizar aplicativo<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Nome do aplicativo"/></label>
    {working?<p role="status">Carregando aplicativos…</p>:<div className="list">{filteredApps.slice(0,250).map((a,i)=><div className="row" key={a.name+i}><div><strong>{a.name}</strong><div className="muted">{[a.publisher,a.version].filter(Boolean).join(' · ')}</div></div></div>)}
     {!filteredApps.length&&<p>Nenhum aplicativo encontrado.</p>}{filteredApps.length>250&&<p>Mostrando os primeiros 250. Refine a busca pelo nome.</p>}</div>}
   </>:<>
    <h1>{tab==='Explorar'?'Mapa de armazenamento':'Limpeza revisável'}</h1>
    {tab==='Limpar'&&<p>Requer uma varredura completa da pasta selecionada. Apenas <code>.next</code> de projetos Node e <code>node_modules</code> com lockfile. O tamanho é estimado; o espaço só é recuperado quando a Lixeira é esvaziada.</p>}
    {!data?<div className="empty"><div className="empty-art" aria-hidden="true"><span/><span/><span/><span/><span/></div><strong>Pronto para varrer</strong><p>Escolha uma pasta pra ver onde o espaço está indo. A análise não apaga nada.</p></div>:<>
     <div className="summary"><strong>{sizeLabel(data.entries[0],sweep==='scan')}</strong><span>{data.root}</span><small>{number.format(data.entries.length-1)} itens indexados</small></div>
     {(data.partial||data.skipped>0)&&<p className="notice">Os totais podem estar incompletos. {data.cancelled?'Varredura interrompida. ':data.partial?'Alguns itens não puderam ser medidos ou o limite de análise foi atingido. ':''}{data.skipped>0?number.format(data.skipped)+' itens inacessíveis ou links ignorados.':''}</p>}
     <label>{tab==='Explorar'?'Buscar arquivos e pastas':'Filtrar pastas candidatas'}<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Digite um nome…"/></label>
     {tab==='Explorar'&&!query&&folder!==0&&<div className="crumb"><button onClick={()=>setFolder(current?.parent??0)}>↑ Voltar</button> {current?.rel}</div>}
     {tab==='Explorar'&&!query&&folder!==0&&current?.sizeStatus!=='complete'&&
      <p className="notice">Conteúdo incompleto. Para ver tudo aqui, escolha esta pasta para uma nova análise.</p>}
     <div className="list result-list" ref={resultList} role="region" aria-label={tab==='Explorar'?'Arquivos e pastas encontrados':'Pastas candidatas à limpeza'} tabIndex={rows.length?0:undefined}>{rows.slice(visiblePage*PAGE_SIZE,(visiblePage+1)*PAGE_SIZE).map(x=><div className="row" key={x.id}><div className="file">
      {tab==='Explorar'&&x.kind==='folder'?<button className="link" disabled={busy} onClick={()=>{setFolder(x.id);setQuery('')}}>{x.name}</button>:<strong>{x.name}</strong>}
      <div className="muted">{x.rel}</div></div><span className="size">{sizeLabel(x,sweep==='scan')}</span>
      <button disabled={busy||working} onClick={()=>void perform(()=>api.reveal(x.id))}>Explorer</button>
      {tab==='Limpar'&&<button className="warn" disabled={busy||working||installing||data.partial} onClick={()=>void trash(x.id)}>Mover pra Lixeira</button>}
     </div>)}{!rows.length&&<p>{tab==='Limpar'?'Nenhuma pasta elegível nessa análise.':!query&&folder!==0&&current?.sizeStatus!=='complete'?'Nenhum item listado nesta análise.':'Nenhum item encontrado.'}</p>}
     </div>
     {pageCount>1&&<div className="crumb" role="group" aria-label="Páginas de resultados">
      <button disabled={visiblePage===0} onClick={()=>setPage(visiblePage-1)}>Anterior</button>{' '}
      <span aria-live="polite">Página {visiblePage+1} de {pageCount} · {number.format(rows.length)} itens</span>{' '}
      <button disabled={visiblePage+1===pageCount} onClick={()=>setPage(visiblePage+1)}>Próxima</button>
     </div>}
    </>}
   </>}
  </section>
  <SweepMascot active={sweep!==null}/>
 </main>
}
const percentage=(value:number|null)=>value===null?'Sem dados':number.format(value)+'%';
function DiagnosticPanel({api,onBusy}:{api:Bridge;onBusy:(busy:boolean)=>void}){
 const [running,setRunning]=useState(false);
 const [progress,setProgress]=useState({elapsed:0,readings:0});
 const [result,setResult]=useState<Diagnostic|null>(null);
 const [baseline,setBaseline]=useState<Diagnostic|null>(null);
 const [startup,setStartup]=useState<Array<{name:string;location:string}>|null>(null);
 const [error,setError]=useState('');
 useEffect(()=>api.onDiagnosisProgress(setProgress),[api]);
 async function attempt(fn:()=>Promise<void>){try{await fn()}catch(e){setError(errorText(e))}}
 async function analyze(){
  setError('');setProgress({elapsed:0,readings:0});setRunning(true);onBusy(true);
  try{
   const next=await api.diagnose();
   if(result&&!result.cancelled)setBaseline(result);setResult(next);
  }catch(e){setError(errorText(e))}
  finally{setRunning(false);onBusy(false)}
 }
 const cards=result?[
  {name:'CPU média',value:percentage(result.cpu),note:result.counts.cpu+' amostras'},
  {name:'Menor RAM disponível',value:result.availableMiB===null?'Sem dados':bytes(result.availableMiB*1024**2),note:result.counts.ram+' amostras'},
  {name:'Atividade do disco',value:percentage(result.diskBusy),note:result.diskBytes===null?'Sem taxa de leitura/escrita':bytes(result.diskBytes)+'/s de leitura + escrita'},
  {name:'Espaço livre no Windows',value:result.storage?bytes(result.storage.free):'Sem dados',note:result.storage?'de '+bytes(result.storage.total):'unidade do sistema'},
 ]:[];
 return <>
  <h1>Diagnóstico de desempenho</h1>
  <p>Observe o computador por cerca de 60 segundos enquanto a lentidão acontece. Nenhuma configuração será alterada.</p>
  <div className="diagnosis-toolbar">
   {!running?<button className="primary" onClick={()=>void analyze()}>Analisar por 60 segundos</button>:<button onClick={()=>void attempt(()=>api.stopDiagnosis())}>Parar análise</button>}
   <button onClick={()=>void attempt(()=>api.performanceTools())}>Monitor de Recursos</button>
  </div>
  {running&&<div className="notice" role="status"><strong>{progress.elapsed}/60 segundos</strong> · {progress.readings} amostras
   <progress aria-label="Progresso do diagnóstico" max={60} value={progress.elapsed}/></div>}
  {error&&<p className="notice error" role="alert">{error}</p>}
  {result&&!running&&<>
   <p className="muted">{result.durationSeconds} s · {result.samples} amostras{result.cancelled?' · análise parcial':''}</p>
   <div className="diagnostic-cards">{cards.map(c=><div className="diag-card" key={c.name}><span>{c.name}</span><strong>{c.value}</strong><small>{c.note}</small></div>)}</div>
   {result.findings.length>0?<div className="diagnostic-findings">{result.findings.map(f=><article className="notice" key={f.title}><strong>{f.title}</strong><p>{f.evidence}</p><p><b>Próximo passo:</b> {f.action}</p></article>)}</div>:
   <p className="notice">{result.cancelled||Math.min(result.counts.cpu,result.counts.ram,result.counts.disk)<6?
    'Algumas medições ficaram incompletas. Rode de novo no momento da lentidão.':
    'Não apareceu um gargalo persistente neste teste. Se o problema voltar, repita a análise nessa hora.'}</p>}
   {baseline&&!result.cancelled&&<p className="notice"><strong>Comparação com o teste anterior:</strong> CPU {percentage(baseline.cpu)} → {percentage(result.cpu)} · disco {percentage(baseline.diskBusy)} → {percentage(result.diskBusy)}.</p>}
   <div className="diagnostic-cards reports">
    <div className="diag-card"><h2>Processos por CPU</h2><small>Média aproximada durante o teste</small>
      {result.topCpu.length===0?<p>Sem dados de processos.</p>:result.topCpu.map(p=><div className="diag-row" key={p.pid+':'+p.name}><span>{p.name}</span><b>{percentage(p.cpu)}</b></div>)}</div>
    <div className="diag-card"><h2>Processos por RAM</h2><small>Pico de memória privada em uso</small>
      {result.topRam.length===0?<p>Sem dados de processos.</p>:result.topRam.map(p=><div className="diag-row" key={p.pid+':'+p.name}><span>{p.name}</span><b>{bytes(p.ram)}</b></div>)}</div>
   </div>
  </>}
  <div className="diag-startup"><h2>Ao ligar o Windows</h2><p>Veja entradas registradas na inicialização. A lista do Windows pode ser mais completa; nenhum item é desativado aqui.</p>
   <div className="diagnosis-toolbar"><button disabled={running} onClick={()=>void attempt(async()=>setStartup(await api.startup()))}>Listar entradas</button>
   <button onClick={()=>void attempt(()=>api.startupSettings())}>Abrir configurações de inicialização</button></div>
   {startup&&(!startup.length?<p>Nenhuma entrada retornou nesta consulta.</p>:startup.map((entry,i)=><div className="diag-row" key={entry.name+i}><span>{entry.name}</span><small>{entry.location}</small></div>))}
  </div>
 </>
}

createRoot(document.getElementById('root')!).render(<App/>);
