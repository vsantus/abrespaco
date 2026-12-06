import {app, BrowserWindow, ipcMain, dialog, shell} from 'electron';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,realpath,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {scan, validateCandidate, type Entry} from './engine.ts';
import {diagnoseWindows,startupApps} from './windows-diagnostic.ts';
import {downloadUpdate,findUpdate} from './updates.ts';

const dir=path.dirname(fileURLToPath(import.meta.url));
let win: BrowserWindow|null=null, root='', snapshot:Entry[]=[];
let busy=false, cleaning=false, updating=false, stop=false, snapshotPartial=false;
let diagnosis:AbortController|null=null;
const run=promisify(execFile);
const activate=(event:Electron.IpcMainInvokeEvent)=>{
  if (!win || win.webContents!==event.sender || event.senderFrame?.frameTreeNodeId!==win.webContents.mainFrame.frameTreeNodeId) throw Error('Origem não autorizada.');
  return win;
};
const safeEntry=(id:unknown)=>{
  if(typeof id!=='number' || !Number.isInteger(id) || !snapshot[id]) throw Error('Item não encontrado. Atualize a análise.');
  return snapshot[id];
};
// Emit only after native pickers/confirmation, not while waiting for user input.
const operationStarted=(w:BrowserWindow,operation:'scan'|'diagnosis'|'cleanup')=>{
  if(!w.isDestroyed())w.webContents.send('ab:operation-started',operation);
};
const show=(entry:Entry)=>({id:entry.id,parent:entry.parent,name:entry.name,rel:entry.rel,bytes:entry.bytes,sizeStatus:entry.sizeStatus,kind:entry.kind,candidate:entry.candidate});
ipcMain.handle('ab:scan',async(e)=>{
  const w=activate(e);
  if(busy||cleaning||diagnosis||updating) throw Error('Uma operação já está em andamento.');
  busy=true; stop=false;
  try {
    const pick=await dialog.showOpenDialog(w,{properties:['openDirectory'],title:'Escolher pasta para analisar'});
    if(pick.canceled||!pick.filePaths[0]) return null;
    root=await realpath(pick.filePaths[0]);snapshot=[];snapshotPartial=true;
    operationStarted(w,'scan');
    const res=await scan(root,(count)=>{if(!w.isDestroyed())w.webContents.send('ab:progress',count)},()=>stop, {onPreview:(entries)=>{
      if(!w.isDestroyed())w.webContents.send('ab:scan-preview',{root,entries:entries.map(show),skipped:0,partial:false,cancelled:false});
    }});
    snapshot=res.entries; snapshotPartial=res.partial;
    return {...res,root,entries:res.entries.map(show)};
  } finally {busy=false}
});
ipcMain.handle('ab:stop',(e)=>{activate(e);stop=true});
ipcMain.handle('ab:reveal',(e,id)=>{activate(e);shell.showItemInFolder(safeEntry(id).absolute)});
ipcMain.handle('ab:trash',async(e,id)=>{
  const w=activate(e); if(busy||cleaning||diagnosis||updating) throw Error('Aguarde a operação atual.');
  if(snapshotPartial) throw Error('Faça uma análise completa de uma pasta menor antes de limpar.');
  const item=safeEntry(id); cleaning=true;
  try{
    const selected=await validateCandidate(root,item);
    const answer=await dialog.showMessageBox(w,{type:'warning',title:'Mover pasta para a Lixeira',
      message:'Mover '+item.rel+' para a Lixeira?', detail:'Tamanho estimado: '+new Intl.NumberFormat('pt-BR',{style:'unit',unit:'megabyte',maximumFractionDigits:1}).format(item.bytes/1e6)+
      '. Feche processos que usam esta pasta antes de limpar. O espaço só é recuperado ao esvaziar a Lixeira.',buttons:['Cancelar','Mover para a Lixeira'],defaultId:0,cancelId:0,noLink:true});
    if(answer.response!==1)return false;
    const checked=await validateCandidate(root,item);
    if(checked!==selected)throw Error('A pasta mudou; analise novamente.');
    operationStarted(w,'cleanup');
    await shell.trashItem(checked);
    snapshot=[]; return true;
  }finally{cleaning=false}
});
const powershell=String.raw`$ErrorActionPreference='SilentlyContinue';
[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new();
$paths=@('HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*','HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*');
@(Get-ItemProperty -Path $paths | Where-Object { $_.DisplayName -and $_.SystemComponent -ne 1 } | Select-Object DisplayName,Publisher,DisplayVersion | Sort-Object DisplayName,Publisher,DisplayVersion -Unique) | ConvertTo-Json -Compress`;
ipcMain.handle('ab:diagnose',async(e)=>{
  const w=activate(e);if(busy||cleaning||diagnosis||updating)throw Error('Aguarde a operação atual.');
  const controller=new AbortController();diagnosis=controller;
  try {
    operationStarted(w,'diagnosis');
    return await diagnoseWindows(controller.signal,(elapsed,readings)=>{
    if(!w.isDestroyed())w.webContents.send('ab:diagnosis-progress',{elapsed,readings});
  })}finally{diagnosis=null}
});
ipcMain.handle('ab:diagnose-stop',(e)=>{activate(e);diagnosis?.abort()});
ipcMain.handle('ab:startup-apps',(e)=>{activate(e);return startupApps()});
ipcMain.handle('ab:startup-settings',async(e)=>{
  activate(e);if(process.platform!=='win32')throw Error('Disponível apenas no Windows.');
  await shell.openExternal('ms-settings:startupapps');
});
ipcMain.handle('ab:performance-tools',async(e)=>{
  activate(e);if(process.platform!=='win32')throw Error('Disponível apenas no Windows.');
  const resmon=path.join(process.env.SystemRoot??'C:\\Windows','System32','resmon.exe');
  const error=await shell.openPath(resmon);if(error)throw Error('Não consegui abrir o Monitor de Recursos.');
});
ipcMain.handle('ab:apps',async(e)=>{
  activate(e); if(process.platform!=='win32')return [];
  const exe=path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const {stdout}=await run(exe,['-NoLogo','-NoProfile','-NonInteractive','-Command',powershell],{windowsHide:true,timeout:12000,maxBuffer:2*1024*1024});
  if(!stdout.trim())return [];
  const rows=JSON.parse(stdout);
  return (Array.isArray(rows)?rows:[rows]).filter(Boolean).map((x)=>({name:String(x.DisplayName??''),publisher:String(x.Publisher??''),version:String(x.DisplayVersion??'')}));
});
ipcMain.handle('ab:windows-settings',async(e)=>{
  activate(e); if(process.platform!=='win32') throw Error('Disponível apenas no Windows.');
  await shell.openExternal('ms-settings:appsfeatures');
});
ipcMain.handle('ab:check-update',async(e)=>{
  activate(e);
  if(process.platform!=='win32'||process.arch!=='x64')return null;
  const update=await findUpdate(app.getVersion());
  return update?{version:update.version}:null;
});
ipcMain.handle('ab:install-update',async(e,version:unknown)=>{
  const w=activate(e);
  if(process.platform!=='win32'||process.arch!=='x64')throw Error('Atualização disponível apenas no Windows x64.');
  if(busy||cleaning||diagnosis||updating)throw Error('Aguarde a operação atual.');
  updating=true;
  let temp:string|undefined;
  let opened=false;
  try{
    const update=await findUpdate(app.getVersion());
    if(!update||update.version!==version)return 'unavailable';
    const answer=await dialog.showMessageBox(w,{
      type:'info',title:'Atualizar Abrespaço',message:'Instalar Abrespaço '+update.version+'?',
      detail:'O app vai baixar e verificar o instalador oficial do GitHub. O instalador do Windows abre em seguida para você concluir a atualização.',
      buttons:['Cancelar','Baixar e abrir instalador'],defaultId:0,cancelId:0,noLink:true,
    });
    if(answer.response!==1)return 'cancelled';
    temp=await mkdtemp(path.join(app.getPath('temp'),'abrespaco-update-'));
    const installer=path.join(temp,update.name);
    await downloadUpdate(update,installer);
    // Preserve Windows' internet-download warning for this unsigned installer.
    await writeFile(installer+':Zone.Identifier','[ZoneTransfer]\r\nZoneId=3\r\nHostUrl='+update.url+'\r\n');
    if(w.isDestroyed())return 'cancelled';
    if(await shell.openPath(installer))throw Error('Não consegui abrir o instalador verificado.');
    opened=true;
    return 'opened';
  }finally{
    updating=false;
    if(temp&&!opened)await rm(temp,{recursive:true,force:true}).catch(()=>{});
  }
});
function createWindow(){
  win=new BrowserWindow({width:1120,height:760,minWidth:650,minHeight:550,title:'Abrespaço',
    backgroundColor:'#100e25',icon:path.join(dir,'abrespaco.ico'),webPreferences:{preload:path.join(dir,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',(e)=>e.preventDefault());
  void win.loadFile(path.join(dir,'ui','index.html'));
  win.on('closed',()=>{win=null;stop=true;diagnosis?.abort()});
}
app.whenReady().then(createWindow);
app.on('window-all-closed',()=>app.quit());

