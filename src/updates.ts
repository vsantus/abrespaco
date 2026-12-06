import {createHash} from 'node:crypto';
import {createWriteStream} from 'node:fs';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';

const repo='vsantus/abrespaco';
const latestUrl='https://api.github.com/repos/'+repo+'/releases/latest';
const maxBytes=300*1024*1024;
const versionPattern=/^(0|[1-9][0-9]{0,7})\.(0|[1-9][0-9]{0,7})\.(0|[1-9][0-9]{0,7})$/;
const hostNames=new Set(['github.com','release-assets.githubusercontent.com','objects.githubusercontent.com']);
export type AppUpdate={version:string;name:string;url:string;bytes:number;sha256:string};
const asObject=(input:unknown):Record<string,unknown>|null=>
 typeof input==='object'&&input!==null?input as Record<string,unknown>:null;
const versionParts=(v:string)=>versionPattern.exec(v)?.slice(1).map(Number);
function isNewer(version:string,current:string){
 const a=versionParts(version),b=versionParts(current);
 if(!a||!b)return false;
 for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]>b[i];
 return false;
}
export function parseLatestRelease(current:string,raw:unknown):AppUpdate|null{
 const r=asObject(raw);
 if(!r||r.draft!==false||r.prerelease!==false||typeof r.tag_name!=='string'||!r.tag_name.startsWith('v'))return null;
 const version=r.tag_name.slice(1);
 if(!isNewer(version,current)||!Array.isArray(r.assets))return null;
 const name='Abrespaco-Setup-'+version+'-x64.exe';
 const url='https://github.com/'+repo+'/releases/download/v'+version+'/'+name;
 for(const rawAsset of r.assets){
  const a=asObject(rawAsset);
  if(!a||a.name!==name||a.state!=='uploaded'||a.browser_download_url!==url||
     typeof a.size!=='number'||!Number.isSafeInteger(a.size)||a.size<=0||a.size>maxBytes||
     typeof a.digest!=='string'||!/^sha256:[a-f0-9]{64}$/i.test(a.digest))continue;
  return {version,name,url,bytes:a.size,sha256:a.digest.slice(7).toLowerCase()};
 }
 return null;
}
export async function findUpdate(current:string,request:typeof fetch=fetch){
 const r=await request(latestUrl,{
  headers:{Accept:'application/vnd.github+json','User-Agent':'Abrespaco-Update'},
  redirect:'error',signal:AbortSignal.timeout(8000),
 });
 if(r.status===404)return null;
 if(!r.ok)throw Error('Não consegui consultar as versões do Abrespaço.');
 return parseLatestRelease(current,await r.json());
}
function trustedDownload(url:URL){
 return url.protocol==='https:'&&url.port===''&&!url.username&&!url.password&&hostNames.has(url.hostname);
}
async function requestInstaller(url:string,signal:AbortSignal,request:typeof fetch){
 let next=new URL(url);
 for(let i=0;i<4;i++){
  if(!trustedDownload(next))throw Error('O download não está no domínio oficial do GitHub.');
  const res=await request(next,{redirect:'manual',signal});
  if(![301,302,303,307,308].includes(res.status))return res;
  const location=res.headers.get('location');
  await res.body?.cancel();
  if(!location)break;
  next=new URL(location,next);
 }
 throw Error('Não consegui abrir o download da atualização.');
}
export async function downloadUpdate(update:AppUpdate,target:string,request:typeof fetch=fetch){
 const signal=AbortSignal.timeout(6*60_000);
 const res=await requestInstaller(update.url,signal,request);
 if(!res.ok||!res.body)throw Error('Não consegui baixar a atualização.');
 const body=res.body;
 const hash=createHash('sha256');
 let bytes=0;
 async function* verifiedChunks(){
  const reader=body.getReader();
  try{
   while(true){
    const {done,value}=await reader.read();
    if(done)break;
    bytes+=value.byteLength;
    if(bytes>update.bytes)throw Error('O instalador recebido tem tamanho diferente do publicado.');
    hash.update(value);
    yield value;
   }
   if(bytes!==update.bytes||hash.digest('hex')!==update.sha256)
    throw Error('Não consegui verificar a integridade do instalador.');
  } finally {
   await reader.cancel().catch(()=>{});
   reader.releaseLock();
  }
 }
 await pipeline(Readable.from(verifiedChunks()),createWriteStream(target,{flags:'wx'}),{signal});
}
