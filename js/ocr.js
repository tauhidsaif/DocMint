import {wireDrop,mountFileQueue,loadExternalScript,ensurePdfJs,lockToolOptions,nextFrame,showAlert} from "./main.js";
import {parsePageList,isPdf,formatSize} from "./pdfPhaseUtils.js";
const $=id=>document.getElementById(id);
const input=$("inp-ocr"),ctrl=$("ctrl-ocr"),status=$("ocr-status"),progress=$("ocr-progress"),output=$("ocr-output"),panel=$("ocr-output-panel");
const run=$("btn-ocr-run"),reset=$("btn-ocr-reset"),cancel=$("btn-ocr-cancel");
let files=[],busy=false,stopping=false,worker=null,finished=0,planned=1;
wireDrop($("dz-ocr"),input);
const queue=mountFileQueue(input,$("ocr-queue"),f=>isPdf(f)||f.type.startsWith("image/"),selected=>{
  files=selected;ctrl.classList.toggle("hidden",!files.length);
  $("ocr-label").textContent=files.length?files.length+" file(s) selected":"Drop images or a PDF here";
  status.textContent=files.length?files.length+" file(s) · "+formatSize(files.reduce((n,f)=>n+f.size,0))+" · Ready":"";
  if(!files.length)clear();
});
function clear(){output.value="";panel.classList.add("hidden");progress.classList.add("hidden");updateCount();}
function updateCount(){const text=output.value;$("ocr-count").textContent=text.length.toLocaleString()+" characters";$("btn-ocr-copy").disabled=$("btn-ocr-txt").disabled=!text.trim()||busy;}
function setBusy(value){
  busy=value;input.disabled=run.disabled=reset.disabled=value;output.readOnly=value;cancel.classList.toggle("hidden",!value);cancel.disabled=false;
  lockToolOptions(ctrl,value);ctrl.setAttribute("aria-busy",String(value));updateCount();
}
function report(text,percent){status.textContent=text;if(Number.isFinite(percent))progress.value=Math.max(0,Math.min(100,percent));}
function checkStop(){if(stopping)throw new DOMException("Stopped","AbortError");}
function appendText(title,text,confidence,multiple){
  panel.classList.remove("hidden");
  const header=multiple?"--- "+title+" ---\n":"";
  const content=text.trim()||"[No text detected]";
  output.value+=(output.value?"\n\n":"")+header+content;
  updateCount();
  return Number.isFinite(confidence)?confidence:null;
}
async function imageCanvas(file){
  const url=URL.createObjectURL(file);
  try{
    const image=new Image();image.src=url;await image.decode();
    const w=image.naturalWidth,h=image.naturalHeight;
    if(!w||!h)throw Error("Empty image: "+file.name);
    const scale=Math.min(2,3000/Math.max(w,h),Math.sqrt(6000000/(w*h)));
    const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
    const ctx=canvas.getContext("2d",{alpha:false});ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);return canvas;
  }finally{URL.revokeObjectURL(url);}
}
async function pdfPageCanvas(doc,index){
  const page=await doc.getPage(index+1),base=page.getViewport({scale:1});
  const scale=Math.min(220/72,3200/Math.max(base.width,base.height),Math.sqrt(7000000/(base.width*base.height)));
  const viewport=page.getViewport({scale}),canvas=document.createElement("canvas");
  canvas.width=Math.max(1,Math.ceil(viewport.width));canvas.height=Math.max(1,Math.ceil(viewport.height));
  try{await page.render({canvasContext:canvas.getContext("2d",{alpha:false}),viewport,background:"rgb(255,255,255)"}).promise;return canvas;}
  catch(error){canvas.width=canvas.height=0;throw error;}
  finally{page.cleanup?.();}
}
async function recognize(canvas){
  checkStop();
  try{const {data}=await worker.recognize(canvas);return data;}
  finally{canvas.width=canvas.height=0;}
}
run.addEventListener("click",async()=>{
  if(busy||!files.length)return;
  if(output.value.trim()&&!window.confirm("Replace the current extracted text?"))return;
  clear();stopping=false;finished=0;planned=1;setBusy(true);progress.classList.remove("hidden");progress.value=0;
  const jobs=[],tasks=[];let confidenceTotal=0,confidenceCount=0,errors=0;
  try{
    const selection=files.slice(),range=$("ocr-pages").value,language=$("ocr-lang").value,mode=$("ocr-mode").value;
    if(selection.length>50)throw Error("Choose at most 50 files per run.");
    report("Preparing documents…",0);
    for(const file of selection){
      checkStop();
      if(isPdf(file)){
        const lib=await ensurePdfJs();checkStop();
        const task=lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false});tasks.push(task);
        const doc=await task.promise;checkStop();
        const indexes=parsePageList(range,doc.numPages,true);
        for(const index of indexes)jobs.push({title:file.name+" · page "+(index+1),canvas:()=>pdfPageCanvas(doc,index)});
      }else jobs.push({title:file.name,canvas:()=>imageCanvas(file)});
      if(jobs.length>50)throw Error("Limit one OCR run to 50 pages or images. Select a smaller PDF page range.");
    }
    planned=jobs.length;if(!planned)throw Error("No pages selected.");
    report("Loading OCR engine and language data…",0);
    const engine=await loadExternalScript("https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js","Tesseract");checkStop();
    worker=await engine.createWorker(language.split("+"),1,{
      workerPath:"https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js",
      logger:event=>{
        if(stopping)return;
        const p=Number.isFinite(event.progress)?event.progress:0;
        if(event.status==="recognizing text")report("Recognizing "+(finished+1)+" / "+planned+" · "+Math.round(p*100)+"%",100*(finished+p)/planned);
        else if(finished===0)report("OCR: "+event.status+" · "+Math.round(p*100)+"%",0);
      },
      errorHandler:error=>console.error("OCR worker:",error)
    });
    checkStop();await worker.setParameters({tessedit_pageseg_mode:mode==="auto"?"3":mode,preserve_interword_spaces:"1"});
    for(const job of jobs){
      checkStop();report("Reading "+(finished+1)+" / "+planned+" · "+job.title,100*finished/planned);
      let canvas=null;
      try{
        canvas=await job.canvas();checkStop();
        const data=await recognize(canvas);canvas=null;
        const c=appendText(job.title,data.text||"",data.confidence,jobs.length>1);
        if(c!==null){confidenceTotal+=c;confidenceCount++;}
      }catch(error){
        if(stopping||error.name==="AbortError")throw error;
        errors++;appendText(job.title,"[Could not recognize this page: "+(error.message||"Unknown error")+"]",null,true);
      }finally{if(canvas)canvas.width=canvas.height=0;}
      finished++;await nextFrame();
    }
    report("Processed "+finished+" / "+planned+" · "+(confidenceCount?"Average OCR confidence "+Math.round(confidenceTotal/confidenceCount)+"%":"No confidence score")+(errors?" · "+errors+" failed":"")+" · Review text before use.",100);
  }catch(error){
    report(stopping||error.name==="AbortError"?"Stopped · "+finished+" page(s) processed. Available text retained.":"OCR failed: "+(error.message||"Unknown error"));
    if(!stopping&&error.name!=="AbortError")showAlert("OCR could not finish. Check the source file and connection.","error");
  }finally{
    try{await worker?.terminate();}catch{}worker=null;
    for(const task of tasks){try{await task.destroy();}catch{}}
    setBusy(false);
  }
});
cancel.addEventListener("click",()=>{stopping=true;cancel.disabled=true;report("Stopping after the current operation…");});
reset.addEventListener("click",()=>{if(busy)return;queue.reset();files=[];clear();ctrl.classList.add("hidden");$("ocr-label").textContent="Drop images or a PDF here";status.textContent="";});
output.addEventListener("input",updateCount);
$("btn-ocr-copy").addEventListener("click",async()=>{
  if(busy||!output.value.trim())return;
  try{await navigator.clipboard.writeText(output.value);showAlert("Text copied.","success");}
  catch{output.focus();output.select();showAlert("Text selected. Press Ctrl+C to copy.","info");}
});
$("btn-ocr-txt").addEventListener("click",()=>{
  if(busy||!output.value.trim())return;
  const url=URL.createObjectURL(new Blob(["\ufeff",output.value],{type:"text/plain;charset=utf-8"})),anchor=document.createElement("a");
  anchor.href=url;anchor.download="docmint-ocr.txt";document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),15000);
});
