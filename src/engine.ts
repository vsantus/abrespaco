import { lstat, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';

export type Entry = { id: number; parent: number | null; name: string; rel: string; absolute: string; bytes: number; sizeStatus: 'pending'|'partial'|'complete'; kind: 'file'|'folder'; candidate: boolean };
export const LIMIT = 100_000;
const lockfiles = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb'];
export function artifacts(names: ReadonlySet<string>, name: string) {
  return names.has('package.json') && (name === '.next' ||
    (name === 'node_modules' && lockfiles.some(file => names.has(file))));
}
export function inside(root: string, target: string) {
  const p = path.relative(root, target);
  return p !== '' && !path.isAbsolute(p) && p !== '..' && !p.startsWith('..' + path.sep);
}
type ScanOptions = { maxItems?: number; onPreview?: (entries: readonly Entry[]) => void };

export async function scan(root: string, progress: (count: number) => void = () => {}, cancelled: () => boolean = () => false,
  {maxItems=LIMIT,onPreview}:ScanOptions = {}) {
  const entries: Entry[] = [{id:0,parent:null,name:path.basename(root)||root,rel:'',absolute:root,
    bytes:0,sizeStatus:'pending',kind:'folder',candidate:false}];
  let skipped=0, partial=false, processed=0;
  const canMeasure=()=>!cancelled() && processed<maxItems-1;
  const markPartial=(entry:Entry)=>{
    entry.sizeStatus=entry.bytes>0||entry.id===0?'partial':'pending';
    partial=true;
  };
  async function list(parent:Entry) {
    try {return await readdir(parent.absolute,{withFileTypes:true})}
    catch {skipped++;markPartial(parent);return null}
  }
  function add(parent:Entry,child:{name:string;isDirectory():boolean},names:ReadonlySet<string>) {
    const absolute=path.join(parent.absolute,child.name), directory=child.isDirectory();
    const entry:Entry={id:entries.length,parent:parent.id,name:child.name,absolute,rel:path.relative(root,absolute),
      bytes:0,sizeStatus:'pending',kind:directory?'folder':'file',candidate:directory&&artifacts(names,child.name)};
    entries.push(entry);
    return entry;
  }
  async function measure(entry:Entry,depth:number) {
    if(!canMeasure()){markPartial(entry);return}
    processed++;
    if(processed%350===0)progress(processed);
    try {
      const info=await lstat(entry.absolute);
      if(info.isSymbolicLink() || !(entry.kind==='folder'?info.isDirectory():info.isFile())){
        skipped++;markPartial(entry);return;
      }
      if(entry.kind==='file'){entry.bytes=info.size;entry.sizeStatus='complete';return}
    }catch{skipped++;markPartial(entry);return}
    if(depth>120||cancelled()){markPartial(entry);return}
    const children=await list(entry);
    if(!children)return;
    let complete=true;
    const names=new Set(children.filter(d=>d.isFile()).map(d=>d.name));
    for(const child of children){
      if(!child.isFile()&&!child.isDirectory()){skipped++;continue}
      if(!canMeasure()){partial=true;complete=false;break}
      const item=add(entry,child,names);
      await measure(item,depth+1);
      entry.bytes+=item.bytes;
      if(item.sizeStatus!=='complete')complete=false;
    }
    // We enumerated this folder even if only part of its size is known.
    entry.sizeStatus=complete?'complete':'partial';
  }
  const base=entries[0];
  if(cancelled())markPartial(base);
  else{
    const children=await list(base);
    if(children){
      const names=new Set(children.filter(d=>d.isFile()).map(d=>d.name));
      const direct:Entry[]=[];
      // Reserve all names at this level before a large branch spends the scan budget.
      for(const child of children){
        if(!child.isFile()&&!child.isDirectory()){skipped++;continue}
        direct.push(add(base,child,names));
      }
      onPreview?.(entries);
      let complete=true;
      for(const item of direct){
        await measure(item,1);
        base.bytes+=item.bytes;
        if(item.sizeStatus!=='complete')complete=false;
      }
      base.sizeStatus=complete?'complete':'partial';
    }
  }
  const wasCancelled=cancelled();
  if(wasCancelled){partial=true;if(base.sizeStatus==='complete')base.sizeStatus='partial'}
  progress(processed);
  return {entries,skipped,partial,cancelled:wasCancelled};
}
export async function validateCandidate(root: string, candidate: Entry) {
  if (!candidate.candidate || !inside(root,candidate.absolute)) throw Error('Item fora da limpeza permitida.');
  const parent = path.dirname(candidate.absolute);
  const rp = await realpath(parent);
  const target = await realpath(candidate.absolute);
  const [base, st] = await Promise.all([realpath(root),lstat(candidate.absolute)]);
  if (path.relative(base,root)!=='' || target!==path.join(rp,candidate.name) || target!==path.join(base,candidate.rel) || st.isSymbolicLink() || !st.isDirectory())
    throw Error('A pasta mudou desde a análise. Faça outra varredura.');
  const names = new Set((await readdir(rp, {withFileTypes:true})).filter(d=>d.isFile()).map(d=>d.name));
  if (!artifacts(names,candidate.name)) throw Error('O manifesto ou lockfile do projeto mudou.');
  return target;
}

