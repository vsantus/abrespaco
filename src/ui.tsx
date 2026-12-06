import React, {useEffect,useMemo,useState} from 'react';
import {createRoot} from 'react-dom/client';
import '@fontsource/press-start-2p/latin-400.css';
import './ui.css';

type Item={id:number,parent:number|null,name:string,rel:string,bytes:number,kind:'file'|'folder',candidate:boolean};
type Scan={root:string,entries:Item[],skipped:number,partial:boolean,cancelled:boolean};
type Installed={name:string,publisher:string,version:string};
interface Bridge{
 scan:()=>Promise<Scan|null>; stop:()=>Promise<void>; reveal:(id:number)=>Promise<void>;
 trash:(id:number)=>Promise<boolean>; apps:()=>Promise<Installed[]>; settings:()=>Promise<void>;
 onProgress:(cb:(count:number)=>void)=>()=>void;
}
declare global { interface Window { abre: Bridge } }
const number=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1});
function bytes(n:number){
 const i=n<1024?0:Math.min(4,Math.floor(Math.log(n)/Math.log(1024)));
 return number.format(n/1024**i)+' '+['B','KiB','MiB','GiB','TiB'][i];
}
function errorText(e:unknown){return e instanceof Error?e.message:String(e)}
const tabs=['Explorar','Limpar','Desinstalar'] as const;
type Tab=typeof tabs[number];

function App(){
 const api=window.abre;
 const [tab,mode]=useState<Tab>('Explorar'),[data,setData]=useState<Scan|null>(null);
 const [folder,setFolder]=useState(0),[query,setQuery]=useState('');
 const [busy,setBusy]=useState(false),[working,setWorking]=useState(false),[progress,setProgress]=useState(0);
 const [apps,setApps]=useState<Installed[]>([]),[appsLoaded,setAppsLoaded]=useState(false);
 const [note,setNote]=useState(''),[error,setError]=useState(false);
 useEffect(()=>api.onProgress(setProgress),[api]);
 function tell(text:string,isError=false){setNote(text);setError(isError)}
 async function perform(fn:()=>Promise<void>){try{await fn()}catch(e){tell(errorText(e),true)}}
 async function analyze(){
  setBusy(true);setProgress(0);tell('');
  try {
   const next=await api.scan();
   if(next){setData(next);setFolder(0);setQuery('');if(tab==='Desinstalar') mode('Explorar');}
  }catch(e){tell(errorText(e),true)}
  finally {setBusy(false)}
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
  if(tab==='Limpar')return all.filter(x=>x.candidate&&(!q||x.rel.toLocaleLowerCase().includes(q))).sort((a,b)=>b.bytes-a.bytes);
  return all.filter(x=>x.id!==0&&(q?x.name.toLocaleLowerCase().includes(q):x.parent===folder)).sort((a,b)=>b.bytes-a.bytes);
 },[data,folder,query,tab]);
 const filteredApps=apps.filter(a=>a.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
 const current=data?.entries[folder];
 async function trash(id:number){
  setWorking(true);
  await perform(async()=>{if(await api.trash(id)){setData(null);setFolder(0);tell('Pasta movida para a Lixeira. Faça uma nova análise para atualizar os tamanhos.')}});
  setWorking(false);
 }
 return <main>
  <header><div><div className="brand"><span aria-hidden="true" className="pixel-disk"></span> Abrespaço <small>V0.1</small></div><p>UTILITÁRIO DE DISCO <span className="accent">/</span> MODO LOCAL</p></div>
   <button className="primary" onClick={()=>void analyze()} disabled={busy||working}>{busy?'Analisando…':'Escolher pasta'}</button>
  </header>
  <nav aria-label="Áreas do aplicativo">{tabs.map(t=><button key={t} aria-current={tab===t?'page':undefined} onClick={()=>void changeTab(t)} disabled={busy||working}><span className="stage" aria-hidden="true">0{tabs.indexOf(t)+1}</span> {t}</button>)}</nav>
  <section>
   {busy&&<div className="notice" role="status">Varredura ativa · {number.format(progress)} itens encontrados. <button onClick={()=>void perform(()=>api.stop())}>Parar</button></div>}
   {note&&<div className={'notice '+(error?'error':'')} role={error?'alert':'status'}>{note}</div>}
   {tab==='Desinstalar'?<>
    <h1>Aplicativos instalados</h1><p>A lista cobre apps desktop registrados. Para remover, use a opção de desinstalação do próprio Windows. Apps da Store também podem aparecer nas Configurações.</p>
    <button className="primary" disabled={busy||working} onClick={()=>void perform(()=>api.settings())}>Abrir Aplicativos instalados</button>
    <label>Localizar aplicativo<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Nome do aplicativo"/></label>
    {working?<p role="status">Carregando aplicativos…</p>:<div className="list">{filteredApps.slice(0,250).map((a,i)=><div className="row" key={a.name+i}><div><strong>{a.name}</strong><div className="muted">{[a.publisher,a.version].filter(Boolean).join(' · ')}</div></div></div>)}
     {!filteredApps.length&&<p>Nenhum aplicativo encontrado.</p>}{filteredApps.length>250&&<p>Mostrando os primeiros 250. Refine a busca pelo nome.</p>}</div>}
   </>:<>
    <h1>{tab==='Explorar'?'Mapa de armazenamento':'Limpeza revisável'}</h1>
    {tab==='Limpar'&&<p>Requer uma varredura completa da pasta selecionada. Apenas <code>.next</code> de projetos Node e <code>node_modules</code> com lockfile. O tamanho é estimado; o espaço só é recuperado quando a Lixeira é esvaziada.</p>}
    {!data?<div className="empty"><div className="empty-art" aria-hidden="true"><span/><span/><span/><span/><span/></div><strong>Pronto para varrer</strong><p>Escolha uma pasta pra ver onde o espaço está indo. A análise não apaga nada.</p></div>:<>
     <div className="summary"><strong>{bytes(data.entries[0]?.bytes??0)}</strong><span>{data.root}</span><small>{number.format(data.entries.length-1)} itens indexados</small></div>
     {(data.partial||data.skipped>0)&&<p className="notice">Os totais podem estar incompletos. {data.cancelled?'Varredura interrompida. ':data.partial?'Limite de análise atingido. ':''}{data.skipped>0?number.format(data.skipped)+' itens inacessíveis ou links ignorados.':''}</p>}
     <label>{tab==='Explorar'?'Buscar arquivos e pastas':'Filtrar pastas candidatas'}<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Digite um nome…"/></label>
     {tab==='Explorar'&&!query&&folder!==0&&<div className="crumb"><button onClick={()=>setFolder(current?.parent??0)}>↑ Voltar</button> {current?.rel}</div>}
     <div className="list">{rows.slice(0,350).map(x=><div className="row" key={x.id}><div className="file">
      {tab==='Explorar'&&x.kind==='folder'?<button className="link" onClick={()=>{setFolder(x.id);setQuery('')}}>{x.name}</button>:<strong>{x.name}</strong>}
      <div className="muted">{x.rel}</div></div><span className="size">{bytes(x.bytes)}</span>
      <button disabled={busy||working} onClick={()=>void perform(()=>api.reveal(x.id))}>Explorer</button>
      {tab==='Limpar'&&<button className="warn" disabled={busy||working||data.partial} onClick={()=>void trash(x.id)}>Mover pra Lixeira</button>}
     </div>)}{!rows.length&&<p>{tab==='Limpar'?'Nenhuma pasta elegível nessa análise.':'Nenhum item encontrado.'}</p>}
     {rows.length>350&&<p>Mostrando os 350 maiores resultados. Navegue por pasta ou refine a busca.</p>}</div>
    </>}
   </>}
  </section>
 </main>
}
createRoot(document.getElementById('root')!).render(<App/>);
