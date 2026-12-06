const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('abre', {
 scan:()=>ipcRenderer.invoke('ab:scan'),
 checkUpdate:()=>ipcRenderer.invoke('ab:check-update'),
 installUpdate:(version)=>ipcRenderer.invoke('ab:install-update',version),
 stop:()=>ipcRenderer.invoke('ab:stop'),
 reveal:(id)=>ipcRenderer.invoke('ab:reveal',id),
 trash:(id)=>ipcRenderer.invoke('ab:trash',id),
 apps:()=>ipcRenderer.invoke('ab:apps'),
 settings:()=>ipcRenderer.invoke('ab:windows-settings'),
 diagnose:()=>ipcRenderer.invoke('ab:diagnose'),
 stopDiagnosis:()=>ipcRenderer.invoke('ab:diagnose-stop'),
 startup:()=>ipcRenderer.invoke('ab:startup-apps'),
 startupSettings:()=>ipcRenderer.invoke('ab:startup-settings'),
 performanceTools:()=>ipcRenderer.invoke('ab:performance-tools'),
 onDiagnosisProgress:(callback)=>{
   const listener=(_event,data)=>callback(data);
   ipcRenderer.on('ab:diagnosis-progress',listener);
   return ()=>ipcRenderer.removeListener('ab:diagnosis-progress',listener);
 },
 onOperationStarted:(callback)=>{
   const listener=(_event,operation)=>callback(operation);
   ipcRenderer.on('ab:operation-started',listener);
   return ()=>ipcRenderer.removeListener('ab:operation-started',listener);
 },
 onScanPreview:(callback)=>{
   const listener=(_event,data)=>callback(data);
   ipcRenderer.on('ab:scan-preview',listener);
   return ()=>ipcRenderer.removeListener('ab:scan-preview',listener);
 },
 onProgress:(callback)=>{
   const listener=(_event,count)=>callback(count);
   ipcRenderer.on('ab:progress',listener);
   return ()=>ipcRenderer.removeListener('ab:progress',listener);
 }
});
