import {wireDrop,ensurePdfLib,ensureJsZip,nextFrame,lockToolOptions,showAlert} from "./main.js";
import {splitGroups,formatSize,safeStem,isPdf,makeDownload,clearDownloads,checkCancel,pdfBlob} from "./pdfPhaseUtils.js";
const byId=id=>document.getElementById(id);
const input=byId("inp-sp"),ctrl=byId("ctrl-sp"),status=byId("sp-status"),results=byId("sp-results");
const mode=byId("sp-mode"),ranges=byId("sp-ranges"),chunk=byId("sp-chunk"),progress=byId("sp-progress");
const run=byId("btn-sp-run"),reset=byId("btn-sp-reset"),cancel=byId("btn-sp-cancel"),zipButton=byId("btn-sp-zip");
const urls=new Set(),state={cancel:false};
let file=null,busy=false,total=0,outputs=[];
wireDrop(byId("dz-sp"),input);
function report(text,percent){status.textContent=text;if(Number.isFinite(percent))progress.value=Math.max(0,Math.min(100,percent));}
function clear(){clearDownloads(results,urls);outputs=[];zipButton.classList.add("hidden");progress.classList.add("hidden");}
function setBusy(value){busy=value;input.disabled=run.disabled=reset.disabled=zipButton.disabled=value;cancel.classList.toggle("hidden",!value);cancel.disabled=false;lockToolOptions(ctrl,value);ctrl.setAttribute("aria-busy",String(value));}
function updateMode(){
  const m=mode.value;
  byId("sp-range-field").classList.toggle("hidden",m!=="extract"&&m!=="ranges");
  byId("sp-chunk-field").classList.toggle("hidden",m!=="chunks");
  ranges.placeholder=m==="ranges"?"e.g. 1-3; 4-6; 7":"e.g. 1, 3-5";
  byId("sp-range-hint").textContent=m==="ranges"?"Separate output PDFs with semicolons. Use commas inside each group.":"Use commas and ranges. Blank selects all pages.";
}
input.addEventListener("change",async()=>{
  if(busy)return;
  const chosen=input.files?.[0];input.value="";
  if(!chosen)return;
  if(!isPdf(chosen)){showAlert("Choose a PDF file.","warning");return;}
  clear();file=chosen;total=0;ranges.value="";ctrl.classList.remove("hidden");byId("sp-file-label").textContent=file.name;
  state.cancel=false;setBusy(true);report("Reading page count…");
  try{
    const {PDFDocument}=await ensurePdfLib();
    const document=await PDFDocument.load(await chosen.arrayBuffer(),{updateMetadata:false});checkCancel(state);
    total=document.getPageCount();
    if(!total)throw new Error("This PDF has no pages.");
    report(total+" pages · "+formatSize(chosen.size)+" · Choose how to split.");
  }catch(error){file=null;total=0;report(state.cancel?"Loading cancelled.":"Could not open PDF: "+(error.message||"Unknown error"));}finally{setBusy(false);run.disabled=!file;}
});
ctrl.addEventListener("change",event=>{if(busy||!event.target.matches("input,select"))return;updateMode();clear();if(file)report(total+" pages · Ready to split.");});
reset.addEventListener("click",()=>{if(busy)return;clear();file=null;total=0;input.value="";ranges.value="";ctrl.classList.add("hidden");byId("sp-file-label").textContent="Drop a PDF here";status.textContent="";});
cancel.addEventListener("click",()=>{state.cancel=true;cancel.disabled=true;report("Cancelling after the current operation…");});
run.addEventListener("click",async()=>{
  if(busy||!file)return;
  let groups;
  try{groups=splitGroups(mode.value,ranges.value,chunk.value,total);}catch(error){showAlert(error.message,"warning");report(error.message);return;}
  clear();state.cancel=false;setBusy(true);progress.classList.remove("hidden");progress.value=0;
  try{
    const {PDFDocument}=await ensurePdfLib();
    const original=await PDFDocument.load(await file.arrayBuffer(),{updateMetadata:false});
    const stem=safeStem(file.name);
    const generated=[];
    for(let index=0;index<groups.length;index++){
      checkCancel(state);
      const group=groups[index];report("Creating PDF "+(index+1)+" / "+groups.length,100*index/groups.length);
      const out=await PDFDocument.create();
      const pages=await out.copyPages(original,group);checkCancel(state);
      for(const page of pages)out.addPage(page);
      const blob=pdfBlob(await out.save({useObjectStreams:true}));
      const suffix=groups.length===1?"_extracted":"_part_"+String(index+1).padStart(3,"0");
      generated.push({name:stem+suffix+".pdf",blob,count:group.length});
      await nextFrame();
    }
    checkCancel(state);
    outputs=generated;
    for(const item of outputs)makeDownload(results,item.name,item.blob,item.count+" page(s) · "+formatSize(item.blob.size),urls);
    zipButton.classList.toggle("hidden",outputs.length<2);
    report(outputs.length+" PDF(s) ready · "+formatSize(outputs.reduce((n,item)=>n+item.blob.size,0)),100);
  }catch(error){clear();report(state.cancel?"Splitting cancelled.":"Could not split PDF: "+(error.message||"Unknown error"));if(!state.cancel)showAlert("Could not split this PDF.","error");}
  finally{setBusy(false);}
});
zipButton.addEventListener("click",async()=>{
  if(busy||outputs.length<2)return;
  state.cancel=false;setBusy(true);progress.classList.remove("hidden");progress.value=0;
  try{
    const JSZip=await ensureJsZip();checkCancel(state);
    const zip=new JSZip();for(const item of outputs)zip.file(item.name,item.blob);
    const blob=await zip.generateAsync({type:"blob",compression:"STORE"},meta=>report(state.cancel?"Cancelling after ZIP creation…":"Creating ZIP… "+Math.round(meta.percent)+"%",meta.percent));
    checkCancel(state);
    const url=URL.createObjectURL(blob);
    const anchor=document.createElement("a");anchor.href=url;anchor.download=safeStem(file.name)+"_split.zip";document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),15000);
    report("ZIP ready · "+formatSize(blob.size),100);
  }catch(error){report(state.cancel?"ZIP cancelled.":"Could not create ZIP: "+(error.message||"Unknown error"));}
  finally{setBusy(false);}
});
updateMode();
