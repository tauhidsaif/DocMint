import {wireDrop,ensurePdfLib,ensurePdfJs,nextFrame,lockToolOptions,showAlert} from "./main.js";
import {targetBytes,formatSize,safeStem,isPdf,makeDownload,clearDownloads,checkCancel,pdfBlob} from "./pdfPhaseUtils.js";
const byId=id=>document.getElementById(id);
const input=byId("inp-pc"), ctrl=byId("ctrl-pc"), status=byId("pc-status"), result=byId("pc-result");
const mode=byId("pc-mode"), target=byId("pc-target"), unit=byId("pc-unit"), progress=byId("pc-progress");
const run=byId("btn-pc-run"), reset=byId("btn-pc-reset"), cancel=byId("btn-pc-cancel");
const urls=new Set(), state={cancel:false};
let file=null, busy=false;
wireDrop(byId("dz-pc"),input);
function report(text,percent) { status.textContent=text; if(Number.isFinite(percent)) progress.value=Math.max(0,Math.min(100,percent)); }
function clear() { clearDownloads(result,urls); progress.classList.add("hidden"); }
function updateMode() {
  const raster=mode.value==="raster";
  byId("pc-raster-warning").classList.toggle("hidden",!raster);
  byId("pc-mode-note").textContent=raster?"Rebuild pages as JPEG images; best for scanned PDFs.":"Re-save PDF structure without rasterizing; savings may be limited.";
}
function setBusy(value) {
  busy=value; input.disabled=run.disabled=reset.disabled=value; cancel.classList.toggle("hidden",!value); cancel.disabled=false;
  lockToolOptions(ctrl,value);
  ctrl.setAttribute("aria-busy",String(value));
}
input.addEventListener("change",()=>{
  if(busy)return;
  const chosen=input.files?.[0]; input.value="";
  if(!chosen)return;
  if(!isPdf(chosen)){showAlert("Choose a PDF file.","warning");return;}
  clear();file=chosen;ctrl.classList.remove("hidden");
  byId("pc-file-label").textContent=file.name;
  report("Original size: "+formatSize(file.size));
});
ctrl.addEventListener("change",event=>{
  if(busy||!event.target.matches("input,select"))return;
  updateMode();clear();if(file)report("Original size: "+formatSize(file.size)+" · Ready to compress.");
});
reset.addEventListener("click",()=>{if(busy)return;clear();file=null;input.value="";ctrl.classList.add("hidden");byId("pc-file-label").textContent="Drop a PDF here";status.textContent="";});
cancel.addEventListener("click",()=>{state.cancel=true;cancel.disabled=true;report("Cancelling after the current operation…");});
function canvasJpeg(canvas,quality) {
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Image encoding failed.")),"image/jpeg",quality));
}
async function rasterCandidate(doc,PDFDocument,quality,dpi,attempt,totalAttempts) {
  const output=await PDFDocument.create();
  for(let number=1;number<=doc.numPages;number++){
    checkCancel(state);
    report("Pass "+attempt+"/"+totalAttempts+" · page "+number+"/"+doc.numPages+" · "+dpi+" DPI",100*((attempt-1)+(number-1)/doc.numPages)/totalAttempts);
    const page=await doc.getPage(number);
    const canvas=document.createElement("canvas");
    try {
      const base=page.getViewport({scale:1});
      const scale=Math.min(dpi/72,Math.sqrt(12000000/(base.width*base.height)),8192/Math.max(base.width,base.height));
      const viewport=page.getViewport({scale});
      canvas.width=Math.max(1,Math.ceil(viewport.width));canvas.height=Math.max(1,Math.ceil(viewport.height));
      const ctx=canvas.getContext("2d",{alpha:false});
      if(!ctx)throw new Error("Could not create a page canvas.");
      await page.render({canvasContext:ctx,viewport,background:"rgb(255,255,255)"}).promise;
      checkCancel(state);
      const jpg=await canvasJpeg(canvas,quality);
      const embedded=await output.embedJpg(await jpg.arrayBuffer());
      const outPage=output.addPage([base.width,base.height]);
      outPage.drawImage(embedded,{x:0,y:0,width:base.width,height:base.height});
    } finally {canvas.width=canvas.height=0;page.cleanup?.();}
    await nextFrame();
  }
  checkCancel(state);
  return pdfBlob(await output.save({useObjectStreams:true}));
}
run.addEventListener("click",async()=>{
  if(busy||!file)return;
  let limit;
  try{limit=targetBytes(target.value,unit.value);}catch(error){showAlert(error.message,"warning");return;}
  const original=file, method=mode.value;
  clear();state.cancel=false;setBusy(true);progress.classList.remove("hidden");progress.value=0;
  let pdfjsDoc=null,loadingTask=null;
  try{
    let best=original,kind="Original file";
    if(original.size>limit){
      report("Loading PDF tools…",0);
      const {PDFDocument}=await ensurePdfLib();checkCancel(state);
      if(method==="preserve"){
        report("Optimizing PDF structure…",25);
        const source=await PDFDocument.load(await original.arrayBuffer(),{updateMetadata:false});
        if(!source.getPageCount())throw new Error("This PDF has no pages.");
        checkCancel(state);
        const candidate=pdfBlob(await source.save({useObjectStreams:true,addDefaultPage:false,updateFieldAppearances:false}));
        if(candidate.size<best.size){best=candidate;kind="Structure optimized";}
      }else{
        const lib=await ensurePdfJs();checkCancel(state);
        loadingTask=lib.getDocument({data:new Uint8Array(await original.arrayBuffer()),isEvalSupported:false});
        pdfjsDoc=await loadingTask.promise;checkCancel(state);
        const profiles=[[160,.84],[130,.72],[105,.57],[80,.43],[60,.30],[45,.20]];
        for(let j=0;j<profiles.length;j++){
          const [dpi,quality]=profiles[j];
          const candidate=await rasterCandidate(pdfjsDoc,PDFDocument,quality,dpi,j+1,profiles.length);
          if(candidate.size<best.size){best=candidate;kind="Image-based · "+dpi+" DPI";}
          if(best.size<=limit)break;
        }
      }
    }
    checkCancel(state);
    const reached=best.size<=limit;
    const unchanged=best===original;
    const saving=Math.max(0,100*(1-best.size/original.size));
    report((reached?"Target met":"Target not reached")+" · "+formatSize(original.size)+" → "+formatSize(best.size)+" · "+saving.toFixed(1)+"% smaller"+(unchanged?" · Original retained":""),100);
    makeDownload(result,safeStem(original.name)+(unchanged?"_original":"_compressed")+".pdf",best,kind+" · "+formatSize(best.size)+(reached?" · Within target":" · Above requested maximum"),urls);
    if(!reached)showAlert("The requested size could not be reached. The smallest result found is available.","warning");
  }catch(error){
    clear();report(state.cancel||error.name==="AbortError"?"Compression cancelled.":("Could not compress PDF: "+(error.message||"Unknown error")));
    if(!state.cancel&&error.name!=="AbortError")showAlert("Could not compress this PDF. It may be encrypted or damaged.","error");
  }finally{
    try{if(loadingTask)await loadingTask.destroy();}catch{}
    setBusy(false);
  }
});
updateMode();
