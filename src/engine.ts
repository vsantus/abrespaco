import { lstat, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';

export type Entry = { id: number; parent: number | null; name: string; rel: string; absolute: string; bytes: number; kind: 'file'|'folder'; candidate: boolean };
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
export async function scan(root: string, progress: (count: number) => void = () => {}, cancelled: () => boolean = () => false) {
  const entries: Entry[] = [{ id: 0, parent: null, name: path.basename(root) || root, rel: '', absolute: root, bytes: 0, kind: 'folder', candidate:false }];
  let skipped = 0, partial = false;
  async function visit(index: number, depth = 0) {
    if (cancelled() || entries.length >= LIMIT || depth > 120) { partial = true; return; }
    const parent = entries[index];
    let children;
    try { children = await readdir(parent.absolute, { withFileTypes: true }); }
    catch { skipped++; return; }
    const names = new Set(children.filter(d=>d.isFile()).map(d=>d.name));
    for (const child of children) {
      if (cancelled() || entries.length >= LIMIT) { partial = true; return; }
      if (!child.isFile() && !child.isDirectory()) { skipped++; continue; }
      const absolute = path.join(parent.absolute, child.name);
      try {
        const info = await lstat(absolute);
        if ((!info.isFile() && !info.isDirectory()) || info.isSymbolicLink()) { skipped++; continue; }
        const entry: Entry = { id:entries.length, parent:index, name:child.name, absolute,
          rel:path.relative(root, absolute), bytes:info.isFile()?info.size:0,
          kind:info.isDirectory()?'folder':'file', candidate:info.isDirectory()&&artifacts(names,child.name) };
        entries.push(entry);
        if (entries.length % 350 === 0) progress(entries.length);
        if (entry.kind==='folder') await visit(entry.id,depth+1);
        parent.bytes+=entry.bytes;
      } catch { skipped++; }
    }
  }
  await visit(0);
  return { entries, skipped, partial, cancelled:cancelled() };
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

