const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('abre', {
 scan:()=>ipcRenderer.invoke('ab:scan'),
 stop:()=>ipcRenderer.invoke('ab:stop'),
 reveal:(id)=>ipcRenderer.invoke('ab:reveal',id),
 trash:(id)=>ipcRenderer.invoke('ab:trash',id),
 apps:()=>ipcRenderer.invoke('ab:apps'),
 settings:()=>ipcRenderer.invoke('ab:windows-settings'),
 onProgress:(callback)=>{
   const listener=(_event,count)=>callback(count);
   ipcRenderer.on('ab:progress',listener);
   return ()=>ipcRenderer.removeListener('ab:progress',listener);
 }
});
