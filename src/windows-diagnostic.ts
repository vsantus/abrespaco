import {spawn,execFile} from 'node:child_process';
import {createInterface} from 'node:readline';
import os from 'node:os';
import path from 'node:path';
import {statfs} from 'node:fs/promises';
import {promisify} from 'node:util';
import {parseSample,summarize,type Sample,type Storage,type Diagnostic,SAMPLE_COUNT,PERIOD_SECONDS} from './diagnostic.ts';

const run=promisify(execFile);
const executable=()=>path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
const args=(script:string)=>['-NoLogo','-NoProfile','-NonInteractive','-Command',script];
const readOnly=String.raw`
$ErrorActionPreference='SilentlyContinue'
[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new()
$cores=[Math]::Max(1,[Environment]::ProcessorCount)
$clock=[Diagnostics.Stopwatch]::StartNew()
for($i=0; $i -lt ${SAMPLE_COUNT}; $i++){
  $c=Get-CimInstance -ClassName Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'"
  $m=Get-CimInstance -ClassName Win32_PerfFormattedData_PerfOS_Memory
  $d=Get-CimInstance -ClassName Win32_PerfFormattedData_PerfDisk_PhysicalDisk | Where-Object {$_.Name -ne '_Total' -and $null -ne $_.PercentIdleTime} | Sort-Object PercentIdleTime | Select-Object -First 1
  $processes=@(Get-CimInstance -ClassName Win32_PerfFormattedData_PerfProc_Process | Where-Object {$_.IDProcess -gt 0 -and $_.IDProcess -ne $PID} | ForEach-Object {
    [PSCustomObject]@{pid=[int]$_.IDProcess;name=([string]$_.Name -replace '#\d+$','');cpu=[Math]::Min(100,[double]$_.PercentProcessorTime/$cores);ram=[double]$_.WorkingSetPrivate}
  })
  $rank=@($processes | Sort-Object cpu -Descending | Select-Object -First 12)+@($processes | Sort-Object ram -Descending | Select-Object -First 12)
  $row=@{kind='sample';cpu=$null;availableMiB=$null;pagesInput=$null;diskBusy=$null;diskBytes=$null;processes=$rank}
  if($null -ne $c.PercentProcessorTime){$row.cpu=[double]$c.PercentProcessorTime}
  if($null -ne $m.AvailableMBytes){$row.availableMiB=[double]$m.AvailableMBytes}
  if($null -ne $m.PagesInputPersec){$row.pagesInput=[double]$m.PagesInputPersec}
  if($null -ne $d.PercentIdleTime){$row.diskBusy=[Math]::Max(0,100-[double]$d.PercentIdleTime)}
  if($null -ne $d.DiskBytesPersec){$row.diskBytes=[double]$d.DiskBytesPersec}
  [Console]::WriteLine((ConvertTo-Json -InputObject $row -Depth 4 -Compress))
  $delay=(($i+1)*${PERIOD_SECONDS*1000})-$clock.ElapsedMilliseconds
  if($delay -gt 0){Start-Sleep -Milliseconds $delay}
}
`;
async function checkStorage():Promise<Storage|null>{
 try{
  const drive=/^[A-Z]:$/i.test(process.env.SystemDrive??'')?process.env.SystemDrive!:'C:';
  const s=await statfs(drive+path.sep);
  return s.blocks>0?{free:s.bavail*s.bsize,total:s.blocks*s.bsize}:null;
 }catch{return null}
}
export async function diagnoseWindows(signal:AbortSignal,progress:(elapsed:number,readings:number)=>void):Promise<Diagnostic>{
 if(process.platform!=='win32')throw Error('O diagnóstico de desempenho está disponível no Windows.');
 const start=Date.now(),storage=checkStorage(),samples:Sample[]=[];
 const child=spawn(executable(),args(readOnly),{stdio:['ignore','pipe','ignore'],windowsHide:true});
 const rx=createInterface({input:child.stdout,crlfDelay:Infinity});
 rx.on('line',(line)=>{try{const s=parseSample(JSON.parse(line));if(s&&samples.length<SAMPLE_COUNT)samples.push(s)}catch{/* ignore unrelated output */}});
 const cancel=()=>{child.kill()};
 signal.addEventListener('abort',cancel,{once:true});
 if(signal.aborted)cancel();
 const timer=setInterval(()=>progress(Math.min(60,Math.round((Date.now()-start)/1000)),samples.length),1000);
 const watchdog=setTimeout(cancel,85_000);
 try{
  const code=await new Promise<number|null>((resolve,reject)=>{child.once('error',reject);child.once('close',resolve)});
  const duration=Math.min(85,Math.round((Date.now()-start)/1000));
  if(!signal.aborted&&samples.length===0)throw Error('Nenhum contador respondeu. Verifique se o Windows está disponível e tente de novo.');
  return summarize(samples,os.totalmem()/1024**2,await storage,duration,signal.aborted||code!==0||samples.length<6||duration<55);
 }finally{clearInterval(timer);clearTimeout(watchdog);rx.close();signal.removeEventListener('abort',cancel)}
}
export async function startupApps():Promise<Array<{name:string;location:string}>>{
 if(process.platform!=='win32')return [];
 const script=String.raw`[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new();
 $rows=@(Get-CimInstance -ClassName Win32_StartupCommand -ErrorAction Stop | Select-Object Name,Location | Sort-Object Name,Location -Unique);
 ConvertTo-Json -InputObject $rows -Compress`;
 const {stdout}=await run(executable(),args(script),{windowsHide:true,timeout:10000,maxBuffer:512*1024});
 const rows=JSON.parse(stdout);
 return (Array.isArray(rows)?rows:[]).slice(0,200).flatMap(x=>typeof x?.Name==='string'?[{name:x.Name,location:String(x.Location??'')}]:[]);
}
