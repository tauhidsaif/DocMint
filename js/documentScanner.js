import {wireDrop,ensurePdfLib,lockToolOptions,showAlert} from "./main.js";
import {fullQuad,validateQuad,suggestQuad,warp,enhance} from "./scanMath.js";
import {formatSize} from "./pdfPhaseUtils.js";
const $=id=>document.getElementById(id);
const input=$("inp-scan"),ctrl=$("ctrl-scan"),source=$("scan-source"),preview=$("scan-preview"),status=$("scan-status"),pagesHost=$("scan-pages"),pagesPanel=$("scan-pages-panel");
const original=document.createElement("canvas");
let quad=fullQuad(),pages=[],busy=false,loading=false,drag=-1,revision=0,pendingPreview=false,previewRunning=false,worker=null,jobId=0;
const pending=new Map();
wireDrop($("dz-scan"),input);
function canvasContext(c,w,h){c.width=w;c.height=h;const ctx=c.getContext("2d",{alpha:false,willReadFrequently:true});if(!ctx)throw Error("Canvas unavailable.");ctx.fillStyle="#fff";ctx.fillRect(0,0,w,h);return ctx;}
function drawSource(){
  if(!original.width||!original.height)return;
  const scale=Math.min(1,720/Math.max(original.width,original.height)),w=Math.max(1,Math.round(original.width*scale)),h=Math.max(1,Math.round(original.height*scale)),ctx=canvasContext(source,w,h);
  ctx.drawImage(original,0,0,w,h);
  ctx.beginPath();quad.forEach((p,i)=>i?ctx.lineTo(p.x*(w-1),p.y*(h-1)):ctx.moveTo(p.x*(w-1),p.y*(h-1)));ctx.closePath();ctx.fillStyle="rgba(5,150,105,.10)";ctx.fill();ctx.strokeStyle="#00a875";ctx.lineWidth=2;ctx.stroke();
  for(let i=0;i<4;i++){const p=quad[i],x=p.x*(w-1),y=p.y*(h-1);ctx.beginPath();ctx.arc(x,y,9,0,Math.PI*2);ctx.fillStyle="#fff";ctx.fill();ctx.strokeStyle="#087b57";ctx.lineWidth=3;ctx.stroke();}
}
function syncCorner(){const p=quad[Number($("scan-corner").value)];$("scan-x").value=Math.round(p.x*1000);$("scan-y").value=Math.round(p.y*1000);}
function settings(){return {filter:$("scan-filter").value,bright:Number($("scan-bright").value),contrast:Number($("scan-contrast").value),shadow:$("scan-shadow").checked};}
function ensureWorker(){
  if(worker)return worker;
  try{
    worker=new Worker(new URL("./scanWorker.js",import.meta.url),{type:"module"});
    worker.onmessage=event=>{const m=event.data,job=pending.get(m.id);if(!job)return;pending.delete(m.id);m.error?job.reject(Error(m.error)):job.resolve(m);};
    worker.onerror=()=>{for(const job of pending.values())job.reject(Error("Scan worker could not start."));pending.clear();worker?.terminate();worker=null;};
  }catch{worker=null;}
  return worker;
}
async function processScan(maxEdge){
  validateQuad(quad);const w=original.width,h=original.height;
  if(!w||!h)throw Error("Choose a document photo first.");
  const q=quad.map(p=>({...p})),s=settings(),image=original.getContext("2d").getImageData(0,0,w,h);
  let result;const active=ensureWorker();
  if(active){
    const id=++jobId;
    try{result=await new Promise((resolve,reject)=>{pending.set(id,{resolve,reject});try{active.postMessage({id,data:image.data.buffer,width:w,height:h,quad:q,maxEdge,settings:s},[image.data.buffer]);}catch(error){pending.delete(id);reject(error);}});}
    catch{const fresh=original.getContext("2d").getImageData(0,0,w,h);result=enhance(warp(fresh.data,w,h,q,maxEdge),s);}
  }else result=enhance(warp(image.data,w,h,q,maxEdge),s);
  const c=document.createElement("canvas"),ctx=canvasContext(c,result.width,result.height);
  ctx.putImageData(new ImageData(new Uint8ClampedArray(result.data),result.width,result.height),0,0);return c;
}
function setButtons(valid){
  for(const id of ["btn-scan-jpg","btn-scan-add"])$(id).disabled=!valid||busy||loading;
  $("btn-scan-pdf").disabled=!pages.length||busy||loading;
}
function schedulePreview(){
  revision++;pendingPreview=true;
  if(previewRunning)return;
  requestAnimationFrame(renderPreview);
}
async function renderPreview(){
  if(previewRunning||!pendingPreview||busy||loading||ctrl.classList.contains("hidden"))return;
  previewRunning=true;pendingPreview=false;const rev=revision;setButtons(false);
  try{
    const c=await processScan(850);
    if(rev===revision&&!busy&&!loading){canvasContext(preview,c.width,c.height).drawImage(c,0,0);status.textContent="Preview ready · Adjust corners or download the corrected scan.";setButtons(true);}
    c.width=c.height=0;
  }catch(error){if(rev===revision&&!busy){canvasContext(preview,1,1);status.textContent=error.message;setButtons(false);}}
  finally{previewRunning=false;if(pendingPreview&&!busy&&!loading)requestAnimationFrame(renderPreview);}
}
function resetCorners(){quad=fullQuad();syncCorner();drawSource();schedulePreview();}
function detectEdges(){
  if(busy||loading||!original.width)return;
  const w=original.width,h=original.height,small=document.createElement("canvas"),scale=Math.min(1,320/Math.max(w,h));
  const ctx=canvasContext(small,Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale)));ctx.drawImage(original,0,0,small.width,small.height);
  const q=suggestQuad(ctx.getImageData(0,0,small.width,small.height).data,small.width,small.height);small.width=small.height=0;
  if(q){quad=q;syncCorner();drawSource();schedulePreview();showAlert("Suggested edges — review the four corners.","info");}
  else showAlert("No reliable edges found. Drag the corners manually.","info");
}
input.addEventListener("change",async()=>{
  if(busy||loading)return;const file=input.files?.[0];input.value="";if(!file)return;
  if(!file.type.startsWith("image/")){showAlert("Choose a document image.","warning");return;}
  loading=true;input.disabled=true;revision++;setButtons(false);
  const url=URL.createObjectURL(file);
  try{
    const img=new Image();img.src=url;await img.decode();const w=img.naturalWidth,h=img.naturalHeight;
    if(!w||!h)throw Error("Invalid image.");
    const scale=Math.min(1,2600/Math.max(w,h),Math.sqrt(5500000/(w*h)));
    canvasContext(original,Math.max(1,Math.round(w*scale)),Math.max(1,Math.round(h*scale))).drawImage(img,0,0,original.width,original.height);
    $("scan-label").textContent=file.name;ctrl.classList.remove("hidden");quad=fullQuad();syncCorner();drawSource();
  }catch(error){showAlert(error.message||"Could not open image.","error");}
  finally{URL.revokeObjectURL(url);loading=false;input.disabled=false;if(!ctrl.classList.contains("hidden"))schedulePreview();else setButtons(false);}
});
$("scan-detect").addEventListener("click",detectEdges);
$("scan-full").addEventListener("click",()=>{if(!busy&&!loading)resetCorners();});
$("scan-rotate").addEventListener("click",()=>{
  if(busy||loading||!original.width)return;
  const c=document.createElement("canvas"),ctx=canvasContext(c,original.height,original.width);ctx.translate(c.width,0);ctx.rotate(Math.PI/2);ctx.drawImage(original,0,0);
  canvasContext(original,c.width,c.height).drawImage(c,0,0);c.width=c.height=0;resetCorners();
});
function pointer(e){const r=source.getBoundingClientRect();return {x:Math.max(0,Math.min(1,(e.clientX-r.left)/Math.max(1,r.width))),y:Math.max(0,Math.min(1,(e.clientY-r.top)/Math.max(1,r.height)))};}
source.addEventListener("pointerdown",e=>{
  if(busy||loading)return;const p=pointer(e);let best=Infinity;drag=-1;
  quad.forEach((q,i)=>{const d=Math.hypot((q.x-p.x)*source.width,(q.y-p.y)*source.height);if(d<best){best=d;drag=i;}});
  $("scan-corner").value=String(drag);source.setPointerCapture(e.pointerId);quad[drag]=p;syncCorner();drawSource();revision++;setButtons(false);
});
source.addEventListener("pointermove",e=>{if(drag<0||busy||loading)return;quad[drag]=pointer(e);syncCorner();drawSource();revision++;});
for(const event of ["pointerup","pointercancel","lostpointercapture"])source.addEventListener(event,()=>{if(drag>=0){drag=-1;schedulePreview();}});
$("scan-corner").addEventListener("change",syncCorner);
for(const key of ["scan-x","scan-y"])$(key).addEventListener("input",()=>{if(busy||loading)return;const p=quad[Number($("scan-corner").value)];p.x=Number($("scan-x").value)/1000;p.y=Number($("scan-y").value)/1000;drawSource();schedulePreview();});
for(const key of ["scan-filter","scan-bright","scan-contrast","scan-shadow"])$(key).addEventListener("input",()=>{$("scan-bright-value").value=$("scan-bright").value+"%";$("scan-contrast-value").value=$("scan-contrast").value+"%";schedulePreview();});
function blobOf(c){return new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error("Could not encode scan.")),"image/jpeg",.91));}
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),15000);}
function setBusy(value){
  busy=value;input.disabled=value;lockToolOptions(ctrl,value);
  for(const id of ["scan-detect","scan-rotate","scan-full","btn-scan-reset","btn-scan-clear-pages"])$(id).disabled=value;
  setButtons(false);renderPages();
}
function renderPages(){
  pagesHost.replaceChildren();pagesPanel.classList.toggle("hidden",!pages.length);$("scan-page-count").textContent=pages.length?"· "+pages.length:"";
  pages.forEach((p,i)=>{
    const card=document.createElement("div");card.className="dm-scan-page";
    const img=document.createElement("img");img.src=p.url;img.alt="Scan page "+(i+1);img.loading="lazy";
    const row=document.createElement("div");row.className="dm-scan-row";const label=document.createElement("span");label.textContent="Page "+(i+1);row.append(label);
    for(const [text,title,disabled,action] of [["↑","Move up",i===0,()=>{[pages[i-1],pages[i]]=[pages[i],pages[i-1]];}],["↓","Move down",i===pages.length-1,()=>{[pages[i+1],pages[i]]=[pages[i],pages[i+1]];}],["×","Remove",false,()=>{URL.revokeObjectURL(p.url);pages.splice(i,1);}]]){
      const button=document.createElement("button");button.type="button";button.textContent=text;button.setAttribute("aria-label",title+" page "+(i+1));button.disabled=busy||disabled;button.addEventListener("click",()=>{if(busy||loading)return;action();renderPages();});row.append(button);
    }
    card.append(img,row);pagesHost.append(card);
  });
  $("btn-scan-pdf").disabled=busy||loading||!pages.length;
}
async function saveScan(add){
  if(busy||loading)return;
  if(add&&pages.length>=30){showAlert("Limit one scan PDF to 30 pages.","warning");return;}
  setBusy(true);revision++;status.textContent="Processing full-resolution scan…";let c=null;
  try{c=await processScan(Number($("scan-quality").value));const blob=await blobOf(c);
    if(add){pages.push({blob,width:c.width,height:c.height,url:URL.createObjectURL(blob)});showAlert("Scan page added. Choose another image or download the PDF.","success");}
    else{download(blob,"docmint-scan.jpg");showAlert("JPG ready · "+formatSize(blob.size),"success");}
  }catch(error){showAlert(error.message,"error");}
  finally{if(c)c.width=c.height=0;setBusy(false);schedulePreview();}
}
$("btn-scan-jpg").addEventListener("click",()=>saveScan(false));$("btn-scan-add").addEventListener("click",()=>saveScan(true));
$("btn-scan-pdf").addEventListener("click",async()=>{
  if(busy||loading||!pages.length)return;setBusy(true);status.textContent="Building scanned PDF…";
  try{
    const {PDFDocument}=await ensurePdfLib(),doc=await PDFDocument.create(),paper=$("scan-paper").value;
    for(const item of pages){
      const image=await doc.embedJpg(await item.blob.arrayBuffer());
      let [w,h]=paper==="letter"?[612,792]:paper==="a4"?[595.28,841.89]:[item.width*.36,item.height*.36];
      if(paper!=="auto"&&item.width>item.height)[w,h]=[h,w];
      const margin=paper==="auto"?0:12,scale=Math.min((w-margin*2)/image.width,(h-margin*2)/image.height),dw=image.width*scale,dh=image.height*scale;
      const page=doc.addPage([w,h]);page.drawImage(image,{x:(w-dw)/2,y:(h-dh)/2,width:dw,height:dh});
    }
    const blob=new Blob([await doc.save({useObjectStreams:true})],{type:"application/pdf"});download(blob,"docmint-scanned-document.pdf");showAlert(pages.length+" pages · "+formatSize(blob.size),"success");
  }catch(error){showAlert(error.message||"Could not create PDF.","error");}
  finally{setBusy(false);schedulePreview();}
});
function clearPages(){for(const p of pages)URL.revokeObjectURL(p.url);pages=[];renderPages();}
$("btn-scan-clear-pages").addEventListener("click",()=>{if(!busy&&!loading)clearPages();});
$("btn-scan-reset").addEventListener("click",()=>{
  if(busy||loading)return;revision++;pendingPreview=false;drag=-1;clearPages();original.width=original.height=0;source.width=source.height=0;preview.width=preview.height=0;ctrl.classList.add("hidden");$("scan-label").textContent="Drop a document photo here";status.textContent="";input.value="";
});
