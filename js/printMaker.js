import {wireDrop,ensurePdfLib,lockToolOptions,showAlert} from "./main.js";
import {bounded,layoutSheet,fitImage,mmPixels,mmPoints,cropHandles,moveCropHandle,rotateCropQuad} from "./printGeometry.js";
import {enhance,fullQuad,validateQuad,suggestQuad,warp} from "./scanMath.js";
const $=id=>document.getElementById(id);
const val=id=>$(id).value;
const checked=id=>$(id).checked;
const inputNum=(id,min,max,label,integer=false)=>bounded(val(id),min,max,label,integer);
function readSheet(k,w,h,sides=1,arrangement="auto"){
  return layoutSheet({paper:val(k+"-paper"),width:w,height:h,margin:inputNum(k+"-margin",0,35,"Margin"),gap:inputNum(k+"-gap",0,25,"Spacing"),copies:inputNum(k+"-copies",0,100,"Copies",true),sides,arrangement});
}
function setCanvas(canvas,w,h){canvas.width=w;canvas.height=h;const ctx=canvas.getContext("2d",{alpha:false,willReadFrequently:true});if(!ctx)throw new Error("Canvas is unavailable.");ctx.fillStyle="#fff";ctx.fillRect(0,0,w,h);return ctx;}
function createCanvas(w,h){const c=document.createElement("canvas");setCanvas(c,w,h);return c;}
function readImage(file){
  if(!file?.type.startsWith("image/"))return Promise.reject(new Error("Choose a supported image."));
  return new Promise((resolve,reject)=>{
    const url=URL.createObjectURL(file),img=new Image();
    img.onload=()=>{URL.revokeObjectURL(url);if(!img.naturalWidth||!img.naturalHeight)reject(new Error("Image is empty."));else resolve(img);};
    img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error("Could not decode this image. Try JPG or PNG."));};
    img.src=url;
  });
}
const rotationCache=new WeakMap();
function releaseImage(image){if(!image)return;const saved=rotationCache.get(image);if(saved){saved.canvas.width=saved.canvas.height=0;rotationCache.delete(image);}}
function rotated(img,turns){
  const saved=rotationCache.get(img);if(saved?.turns===turns)return saved.canvas;
  releaseImage(img);
  const odd=turns%2,w=img.naturalWidth,h=img.naturalHeight;
  const factor=Math.min(1,4096/Math.max(w,h),Math.sqrt(12000000/(w*h)));
  const sw=Math.max(1,Math.round(w*factor)),sh=Math.max(1,Math.round(h*factor));
  const c=createCanvas(odd?sh:sw,odd?sw:sh),ctx=c.getContext("2d");
  ctx.translate(c.width/2,c.height/2);ctx.rotate(turns*Math.PI/2);ctx.drawImage(img,-sw/2,-sh/2,sw,sh);rotationCache.set(img,{turns,canvas:c});return c;
}
// Optional connected-background whitening, seeded at corners. It is not person segmentation.
function whitenPlainBackground(canvas,tolerance){
  const ctx=canvas.getContext("2d"),w=canvas.width,h=canvas.height,data=ctx.getImageData(0,0,w,h),p=data.data;
  const corners=[0,w-1,(h-1)*w,w*h-1];
  const rgb=corners.map(i=>[p[4*i],p[4*i+1],p[4*i+2]]);
  const color=[0,1,2].map(j=>rgb.reduce((sum,c)=>sum+c[j],0)/4);
  const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
  if(rgb.some(c=>dist(c,color)>tolerance*1.5))return false;
  const seen=new Uint8Array(w*h),queue=new Int32Array(w*h);let head=0,tail=0;
  function visit(i){if(seen[i])return;seen[i]=1;const j=i*4;if(Math.hypot(p[j]-color[0],p[j+1]-color[1],p[j+2]-color[2])>tolerance)return;queue[tail++]=i;p[j]=p[j+1]=p[j+2]=255;}
  for(let x=0;x<w;x++){visit(x);visit((h-1)*w+x);}
  for(let y=0;y<h;y++){visit(y*w);visit(y*w+w-1);}
  while(head<tail){const i=queue[head++],x=i%w,y=Math.floor(i/w);if(x>0)visit(i-1);if(x<w-1)visit(i+1);if(y>0)visit(i-w);if(y<h-1)visit(i+w);}
  ctx.putImageData(data,0,0);return tail>0;
}
function canvasBlob(c,type="image/jpeg",quality=.94){return new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(new Error("Could not encode image.")),type,quality));}
function download(blob,name){const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),20000);}
function previewSheet(canvas,layout,images,marks){
  const scale=Math.min(2.2,580/layout.pw,760/layout.ph),ctx=setCanvas(canvas,Math.round(layout.pw*scale),Math.round(layout.ph*scale));
  for(const cell of layout.pages[0]){
    ctx.drawImage(images[cell.side],cell.x*scale,cell.y*scale,cell.w*scale,cell.h*scale);
    if(marks){ctx.strokeStyle="#8a8a8a";ctx.lineWidth=.6;ctx.strokeRect(cell.x*scale,cell.y*scale,cell.w*scale,cell.h*scale);}
  }
}
async function sheetPdf(layout,images,marks){
  const {PDFDocument,rgb}=await ensurePdfLib(),pdf=await PDFDocument.create();
  const embedded=[];
  for(const image of images)embedded.push(await pdf.embedJpg(await(await canvasBlob(image)).arrayBuffer()));
  for(const cells of layout.pages){
    const page=pdf.addPage([mmPoints(layout.pw),mmPoints(layout.ph)]);
    for(const c of cells){
      const x=mmPoints(c.x),y=mmPoints(layout.ph-c.y-c.h),width=mmPoints(c.w),height=mmPoints(c.h);
      page.drawImage(embedded[c.side],{x,y,width,height});
      if(marks)page.drawRectangle({x,y,width,height,borderColor:rgb(.55,.55,.55),borderWidth:.35,borderOpacity:1});
    }
  }
  return new Blob([await pdf.save({useObjectStreams:true})],{type:"application/pdf"});
}
function bindDrop(k,onload,onerror){
  const input=$("inp-"+k);wireDrop($("dz-"+k),input);
  input.addEventListener("change",async()=>{
    const file=input.files?.[0];input.value="";if(!file)return;
    input.disabled=true;
    try{const image=await readImage(file);onload(image,file.name);}
    catch(error){onerror?.(error);showAlert(error.message,"error");}
    finally{input.disabled=false;}
  });
}
function setLabel(k,text){$(k+"-label").textContent=text;}
function preset(k){$(k+"-preset").addEventListener("change",()=>{const p=val(k+"-preset");if(p!=="custom"){const [w,h]=p.split("x");$(k+"-width").value=w;$(k+"-height").value=h;}});for(const key of ["width","height"])$(k+"-"+key).addEventListener("input",()=>{$(k+"-preset").value="custom";});}
function setRangeOutput(el){const o=$(el.id+"-value");if(o)o.value=el.value;}
function controlBusy(k,busy,keys){
  lockToolOptions($("ctrl-"+k),busy);
  for(const key of keys)$(key).disabled=busy;
  $("ctrl-"+k).setAttribute("aria-busy",String(busy));
}
function schedule(fn){let pending=false;return()=>{if(pending)return;pending=true;requestAnimationFrame(()=>{pending=false;fn();});};}
// Passport photo
let portrait=null,portraitTurns=0,portraitBusy=false,drag=null;
const ppCtrl=$("ctrl-pp"),ppStatus=$("pp-status");
function photoSettings(){
  const w=inputNum("pp-width",10,100,"Width"),h=inputNum("pp-height",10,100,"Height"),dpi=inputNum("pp-dpi",150,600,"Resolution");
  return {w,h,dpi,zoom:Number(val("pp-zoom"))/100,x:Number(val("pp-x"))/100,y:Number(val("pp-y"))/100,bright:Number(val("pp-bright")),bg:checked("pp-bg"),tolerance:Number(val("pp-tolerance"))};
}
function drawPhoto(settings,preview=false){
  const {w,h,dpi,zoom,x,y,bright,bg,tolerance}=settings;
  const scale=preview?Math.min(1,360/Math.max(mmPixels(w,dpi),mmPixels(h,dpi))):1;
  const cw=Math.max(1,Math.round(mmPixels(w,dpi)*scale)),ch=Math.max(1,Math.round(mmPixels(h,dpi)*scale));
  const c=createCanvas(cw,ch),ctx=c.getContext("2d"),src=rotated(portrait,portraitTurns);
  const fit=fitImage(src.width,src.height,cw,ch,"cover",zoom,x,y);
  ctx.filter="brightness("+bright+"%)";ctx.drawImage(src,fit.x,fit.y,fit.w,fit.h);ctx.filter="none";
  const backgroundApplied=bg?whitenPlainBackground(c,tolerance):false;
  return {canvas:c,backgroundApplied};
}
function renderPhoto(){
  if(!portrait||portraitBusy)return;
  const pv=$("pp-preview"),sheet=$("pp-sheet");
  try{
    const s=photoSettings(),{canvas,backgroundApplied}=drawPhoto(s,true);
    setCanvas(pv,canvas.width,canvas.height).drawImage(canvas,0,0);
    let note=mmPixels(s.w,s.dpi)+" × "+mmPixels(s.h,s.dpi)+" px · "+s.w+" × "+s.h+" mm";
    $("btn-pp-jpg").disabled=false;
    try{const layout=readSheet("pp",s.w,s.h);previewSheet(sheet,layout,[canvas],checked("pp-marks"));note+=" · "+layout.count+" copies on "+layout.pages.length+" sheet(s)";$("btn-pp-pdf").disabled=false;}
    catch(error){setCanvas(sheet,1,1);note+=" · Print sheet: "+error.message;$("btn-pp-pdf").disabled=true;}
    canvas.width=canvas.height=0;
    if(s.bg&&!backgroundApplied)note+=" · Background not uniform enough; unchanged.";
    ppStatus.textContent=note;
  }catch(error){ppStatus.textContent=error.message;setCanvas(pv,1,1);setCanvas(sheet,1,1);$("btn-pp-jpg").disabled=$("btn-pp-pdf").disabled=true;}
}
const schedulePhoto=schedule(renderPhoto);
bindDrop("pp",(image,name)=>{releaseImage(portrait);portrait=image;portraitTurns=0;for(const [key,value] of [["zoom",100],["x",0],["y",0],["bright",100]]){$("pp-"+key).value=value;setRangeOutput($("pp-"+key));}ppCtrl.classList.remove("hidden");setLabel("pp",name);schedulePhoto();});
preset("pp");
ppCtrl.addEventListener("input",e=>{if(e.target.matches("input,select")){setRangeOutput(e.target);$("pp-bg-settings").classList.toggle("hidden",!checked("pp-bg"));schedulePhoto();}});
ppCtrl.addEventListener("change",schedulePhoto);
$("pp-rotate").addEventListener("click",()=>{if(!portraitBusy){portraitTurns=(portraitTurns+1)%4;schedulePhoto();}});
$("pp-center").addEventListener("click",()=>{for(const key of ["x","y"]){$("pp-"+key).value=0;setRangeOutput($("pp-"+key));}schedulePhoto();});
const pv=$("pp-preview");
pv.addEventListener("pointerdown",e=>{if(!portrait||portraitBusy)return;drag={x:e.clientX,y:e.clientY,px:Number(val("pp-x")),py:Number(val("pp-y"))};pv.setPointerCapture(e.pointerId);});
pv.addEventListener("pointermove",e=>{if(!drag||portraitBusy)return;const r=pv.getBoundingClientRect();for(const [key,value] of [["x",drag.px+(e.clientX-drag.x)*200/Math.max(1,r.width)],["y",drag.py+(e.clientY-drag.y)*200/Math.max(1,r.height)]]){$("pp-"+key).value=Math.max(-100,Math.min(100,Math.round(value)));setRangeOutput($("pp-"+key));}schedulePhoto();});
for(const event of ["pointerup","pointercancel","lostpointercapture"])pv.addEventListener(event,()=>{drag=null;});
const ppKeys=["inp-pp","btn-pp-jpg","btn-pp-pdf","btn-pp-reset","pp-rotate","pp-center"];
async function exportPhoto(pdf){
  if(!portrait||portraitBusy||$("inp-pp").disabled)return;
  portraitBusy=true;controlBusy("pp",true,ppKeys);ppStatus.textContent="Preparing download…";
  let canvas=null;
  try{const s=photoSettings();canvas=drawPhoto(s).canvas;
    const blob=pdf?await sheetPdf(readSheet("pp",s.w,s.h),[canvas],checked("pp-marks")):await canvasBlob(canvas);
    download(blob,pdf?"passport-photo-sheet.pdf":"passport-photo-"+canvas.width+"x"+canvas.height+".jpg");showAlert("Download ready.","success");
  }catch(error){showAlert(error.message,"error");}
  finally{if(canvas)canvas.width=canvas.height=0;portraitBusy=false;controlBusy("pp",false,ppKeys);renderPhoto();}
}
$("btn-pp-jpg").addEventListener("click",()=>exportPhoto(false));$("btn-pp-pdf").addEventListener("click",()=>exportPhoto(true));
$("btn-pp-reset").addEventListener("click",()=>{if(portraitBusy||$("inp-pp").disabled)return;releaseImage(portrait);portrait=null;portraitTurns=0;drag=null;ppCtrl.classList.add("hidden");setLabel("pp","Drop a portrait here");setCanvas(pv,1,1);setCanvas($("pp-sheet"),1,1);ppStatus.textContent="";});
// Existing ID-card images. No document data is generated.
let cardImages=[null,null],cardTurns=[0,0],cardNames=["",""],cardBusy=false,loading=false;
const idCtrl=$("ctrl-id"),idStatus=$("id-status"),keys=["front","back"];
let choosing=false;
let cardQuads=[fullQuad(),fullQuad()],cropCache=[null,null],cropSession=null;
const isBusy=()=>cardBusy||loading||choosing||!!cropSession;
function cardSettings(){const w=inputNum("id-width",15,190,"Card width"),h=inputNum("id-height",15,190,"Card height");return {w,h,fit:val("id-fit"),layout:readSheet("id",w,h,cardImages[1]?2:1,val("id-arrangement"))};}
function sideSettings(i){const k=keys[i];return {filter:val("id-filter-"+k),bright:Number(val("id-bright-"+k)),contrast:Number(val("id-contrast-"+k)),shadow:checked("id-shadow-"+k)};}
function setSide(i,s){const k=keys[i];$("id-filter-"+k).value=s.filter;$("id-bright-"+k).value=s.bright;$("id-contrast-"+k).value=s.contrast;$("id-shadow-"+k).checked=s.shadow;updateOutputs(i);}
function updateOutputs(i){const k=keys[i],s=sideSettings(i);$("id-bright-"+k+"-value").value=s.bright+"%";$("id-contrast-"+k+"-value").value=s.contrast+"%";}
const raw=()=>({filter:"original",bright:100,contrast:100,shadow:false});
const auto=()=>({filter:"color",bright:100,contrast:110,shadow:true});
function clearCropCache(i){const cached=cropCache[i];if(cached){cached.canvas.width=cached.canvas.height=0;cropCache[i]=null;}}
function croppedSource(i,src){
  const q=cardQuads[i];validateQuad(q);
  const signature=JSON.stringify(q);
  if(signature===JSON.stringify(fullQuad()))return src;
  const cached=cropCache[i];
  if(cached&&cached.src===src&&cached.signature===signature)return cached.canvas;
  clearCropCache(i);
  const pixels=src.getContext("2d").getImageData(0,0,src.width,src.height);
  const result=warp(pixels.data,src.width,src.height,q,2200),canvas=createCanvas(result.width,result.height);
  canvas.getContext("2d").putImageData(new ImageData(result.data,result.width,result.height),0,0);
  cropCache[i]={src,signature,canvas};return canvas;
}
// Single crop dialog used for every import and for later edits. The old card is
// not replaced until the user explicitly applies a valid quadrilateral.
const cropDialog=$("id-crop-dialog"),cropCanvas=$("id-crop-modal-canvas"),cropNote=$("id-crop-modal-status"),cropPadding=15;
function drawModalCrop(){
  const session=cropSession;if(!session)return;
  const src=session.src,scale=Math.min(1,740/Math.max(src.width,src.height)),w=Math.max(2,Math.round(src.width*scale)),h=Math.max(2,Math.round(src.height*scale));
  const ctx=setCanvas(cropCanvas,w+2*cropPadding,h+2*cropPadding);
  ctx.fillStyle="#eef4ef";ctx.fillRect(0,0,cropCanvas.width,cropCanvas.height);ctx.drawImage(src,cropPadding,cropPadding,w,h);
  const coords=session.quad.map(q=>[cropPadding+q.x*w,cropPadding+q.y*h]);
  // Dim the area outside the crop, leaving the selected card unchanged.
  ctx.beginPath();ctx.rect(cropPadding,cropPadding,w,h);coords.forEach(([x,y],n)=>n?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.fillStyle="rgba(15,30,20,.35)";ctx.fill("evenodd");
  ctx.beginPath();coords.forEach(([x,y],n)=>n?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.strokeStyle="#00a875";ctx.lineWidth=2;ctx.stroke();
  for(const handle of cropHandles(session.quad)){
    const x=cropPadding+handle.x*w,y=cropPadding+handle.y*h;
    ctx.beginPath();
    if(handle.kind==="corner")ctx.arc(x,y,8,0,Math.PI*2);
    else if(handle.axis==="x")ctx.rect(x-5,y-12,10,24);
    else ctx.rect(x-12,y-5,24,10);
    ctx.fillStyle="#fff";ctx.fill();ctx.strokeStyle="#087b57";ctx.lineWidth=2.5;ctx.stroke();
  }
}
function modalPoint(event){
  const r=cropCanvas.getBoundingClientRect(),x=(event.clientX-r.left)*cropCanvas.width/Math.max(1,r.width),y=(event.clientY-r.top)*cropCanvas.height/Math.max(1,r.height);
  return {x:Math.max(0,Math.min(1,(x-cropPadding)/Math.max(1,cropCanvas.width-2*cropPadding))),y:Math.max(0,Math.min(1,(y-cropPadding)/Math.max(1,cropCanvas.height-2*cropPadding)))};
}
function finishCrop(apply){
  if(!cropSession)return;
  const session=cropSession;
  if(apply){try{validateQuad(session.quad);if(![0,1].includes(session.index))throw Error("Select Front or Back.");}catch(error){cropNote.textContent=error.message;return;}}
  cropSession=null;if(cropDialog.open)cropDialog.close();setCanvas(cropCanvas,1,1);
  session.resolve(apply?{quad:session.quad.map(q=>({...q})),index:session.index,turns:session.turns}:null);
}
function requestCrop(image,turns,index,quad=fullQuad(),allowSideChange=false){
  return new Promise((resolve,reject)=>{
    if(cropSession){reject(Error("A crop is already open."));return;}
    try{
      const src=rotated(image,turns);
      cropSession={src,image,turns,quad:quad.map(q=>({...q})),resolve,drag:null,index};
      $("id-crop-title").textContent=allowSideChange?"Crop & choose card side":"Crop "+keys[index]+" side";
      $("id-crop-side-picker").hidden=!allowSideChange;
      $("id-crop-front").checked=index===0;$("id-crop-back").checked=index===1;
      cropNote.textContent="Adjust corners or edges, then apply.";
      drawModalCrop();cropDialog.showModal();
    }catch(error){cropSession=null;setCanvas(cropCanvas,1,1);reject(error);}
  });
}
for(const i of [0,1])$("id-crop-"+keys[i]).addEventListener("change",()=>{if(cropSession&&$("id-crop-"+keys[i]).checked)cropSession.index=i;});
cropCanvas.addEventListener("pointerdown",event=>{
  const s=cropSession;if(!s||s.drag||event.button>0)return;
  event.preventDefault();const pt=modalPoint(event);let closest=null,dist=Infinity;
  const r=cropCanvas.getBoundingClientRect(),w=r.width*(cropCanvas.width-2*cropPadding)/cropCanvas.width,h=r.height*(cropCanvas.height-2*cropPadding)/cropCanvas.height;
  for(const handle of cropHandles(s.quad)){const d=Math.hypot((handle.x-pt.x)*w,(handle.y-pt.y)*h);if(d<dist){dist=d;closest=handle;}}
  if(!closest||dist>32)return;
  s.drag={handle:closest,pointer:event.pointerId,start:pt,quad:s.quad.map(p=>({...p}))};
  cropCanvas.setPointerCapture(event.pointerId);
  cropCanvas.style.cursor=closest.kind==="edge"?(closest.axis==="x"?"ew-resize":"ns-resize"):"crosshair";
});
cropCanvas.addEventListener("pointermove",event=>{
  const s=cropSession;if(!s?.drag||s.drag.pointer!==event.pointerId)return;
  const q=moveCropHandle(s.drag.quad,s.drag.handle,s.drag.start,modalPoint(event));
  try{validateQuad(q);s.quad=q;drawModalCrop();cropNote.textContent="Adjust corners or edges, then apply.";}catch{cropNote.textContent="Keep the corners in order without crossing.";}
});
for(const event of ["pointerup","pointercancel","lostpointercapture"])cropCanvas.addEventListener(event,e=>{if(cropSession?.drag?.pointer===e.pointerId){cropSession.drag=null;cropCanvas.style.cursor="crosshair";}});
$("id-crop-apply").addEventListener("click",()=>finishCrop(true));
$("id-crop-close").addEventListener("click",()=>finishCrop(false));
cropDialog.addEventListener("cancel",event=>{event.preventDefault();finishCrop(false);});
function rotateModal(direction){
  const s=cropSession;if(!s||s.drag)return;
  const turns=(s.turns+direction+4)%4;
  const q=rotateCropQuad(s.quad,direction);
  try{
    validateQuad(q);
    const src=rotated(s.image,turns);
    s.src=src;s.turns=turns;s.quad=q;
    drawModalCrop();cropNote.textContent="Image rotated. Adjust the crop or apply.";
  }catch(error){cropNote.textContent=error.message;}
}
$("id-crop-rotate-left").addEventListener("click",()=>rotateModal(-1));
$("id-crop-rotate-right").addEventListener("click",()=>rotateModal(1));
$("id-crop-reset").addEventListener("click",()=>{if(cropSession){cropSession.quad=fullQuad();drawModalCrop();cropNote.textContent="Full image selected."; }});
$("id-crop-suggest").addEventListener("click",()=>{
  const s=cropSession;if(!s)return;
  const src=s.src,scale=Math.min(1,320/Math.max(src.width,src.height)),small=createCanvas(Math.max(2,Math.round(src.width*scale)),Math.max(2,Math.round(src.height*scale))),ctx=small.getContext("2d");
  try{ctx.drawImage(src,0,0,small.width,small.height);const q=suggestQuad(ctx.getImageData(0,0,small.width,small.height).data,small.width,small.height);if(q){s.quad=q;drawModalCrop();cropNote.textContent="Suggested edges — adjust manually if needed.";}else cropNote.textContent="No reliable edges found. Drag the four points manually.";}finally{small.width=small.height=0;}
});
function rotateCard(i){
  clearCropCache(i);cardTurns[i]=(cardTurns[i]+1)%4;cardQuads[i]=rotateCropQuad(cardQuads[i],1);scheduleCard();
}
async function editCrop(i){
  if(isBusy()||!cardImages[i])return;enableExport(false);
  try{const q=await requestCrop(cardImages[i],cardTurns[i],i,cardQuads[i]);if(q){cardQuads[i]=q.quad;cardTurns[i]=q.turns;clearCropCache(i);}}
  catch(error){showAlert(error.message,"error");}
  finally{scheduleCard();}
}
function cardCanvas(image,turns,s,index,preview=false){
  const dpi=preview?120:300,w=mmPixels(s.w,dpi),h=mmPixels(s.h,dpi),c=createCanvas(w,h),ctx=c.getContext("2d"),src=croppedSource(index,rotated(image,turns)),r=fitImage(src.width,src.height,w,h,s.fit);
  ctx.drawImage(src,r.x,r.y,r.w,r.h);const opts=sideSettings(index);
  if(opts.filter!=="original"||opts.bright!==100||opts.contrast!==100||opts.shadow){
    const data=ctx.getImageData(0,0,w,h);enhance(data,{...opts,filter:opts.filter==="original"?"color":opts.filter});ctx.putImageData(data,0,0);
  }return c;
}
function enableExport(ok){$("btn-id-pdf").disabled=$("btn-id-print").disabled=!ok;}
function renderCard(){
  if(cardBusy||cropSession)return;
  idCtrl.classList.toggle("hidden",!cardImages.some(Boolean));
  for(let i=0;i<2;i++){$("id-enhance-"+keys[i]).classList.toggle("hidden",!cardImages[i]);updateOutputs(i);}
  for(const key of ["id-rotate-back","id-remove-back"])$(key).disabled=!cardImages[1]||isBusy();
  $("id-rotate-front").disabled=!cardImages[0]||isBusy();$("id-swap").disabled=!(cardImages[0]&&cardImages[1])||isBusy();$("id-auto-both").disabled=!cardImages.some(Boolean)||isBusy();
  enableExport(false);const canvases=[];
  try{
    const w=inputNum("id-width",15,190,"Card width"),h=inputNum("id-height",15,190,"Card height"),base={w,h,fit:val("id-fit")};
    for(let i=0;i<2;i++)if(cardImages[i]){const c=cardCanvas(cardImages[i],cardTurns[i],base,i,true);canvases[i]=c;setCanvas($("id-preview-"+keys[i]),c.width,c.height).drawImage(c,0,0);$("id-crop-status-"+keys[i]).textContent=JSON.stringify(cardQuads[i])===JSON.stringify(fullQuad())?"Full image selected.":"Perspective crop applied."; }
    if(!cardImages[0]){idStatus.textContent="Add a front/card image first.";setCanvas($("id-sheet"),1,1);return;}
    const s=cardSettings();previewSheet($("id-sheet"),s.layout,canvases,checked("id-marks"));
    const arrangement=cardImages[1]?(s.layout.vertical?(s.layout.reversed?"Back top / front bottom":"Front top / back bottom"):(s.layout.reversed?"Back left / front right":"Front left / back right")):"Front only";
    $("id-preview-note").textContent=arrangement+" · Preview of first sheet";
    idStatus.textContent=s.w+" × "+s.h+" mm per side · "+s.layout.count+" card set(s) · "+s.layout.pages.length+" sheet(s) · "+arrangement;enableExport(!isBusy());
  }catch(error){idStatus.textContent=error.message;setCanvas($("id-sheet"),1,1);}
  finally{canvases.forEach(c=>{c.width=c.height=0;});}
}
const scheduleCard=schedule(renderCard);
async function loadCard(i,file,allowSideChange=false){
  if(cardBusy||loading||!file)return;
  loading=true;enableExport(false);for(const k of keys)$("inp-id-"+k).disabled=true;
  let image=null,committed=false;
  try{
    image=await readImage(file);const q=await requestCrop(image,0,i,fullQuad(),allowSideChange);
    if(!q)return false;
    i=q.index;
    clearCropCache(i);releaseImage(cardImages[i]);cardImages[i]=image;cardQuads[i]=q.quad;cardTurns[i]=q.turns;cardNames[i]=file.name;setSide(i,raw());setLabel("id-"+keys[i],file.name);committed=true;return true;
  }
  catch(error){showAlert(error.message,"error");}
  finally{if(image&&!committed)releaseImage(image);loading=false;for(const k of keys)$("inp-id-"+k).disabled=false;scheduleCard();}
}
for(const [i,k] of keys.entries()){
  const input=$("inp-id-"+k);wireDrop($("dz-id-"+k),input);$("id-edit-crop-"+k).addEventListener("click",()=>editCrop(i));
  input.addEventListener("change",()=>{const file=input.files?.[0];input.value="";if(!isBusy())loadCard(i,file,true);});
  $("id-auto-"+k).addEventListener("click",()=>{if(!isBusy()){setSide(i,auto());scheduleCard();}});
  $("id-original-"+k).addEventListener("click",()=>{if(!isBusy()){setSide(i,raw());scheduleCard();}});
  $("id-rotate-"+k).addEventListener("click",()=>{if(!isBusy()&&cardImages[i]){rotateCard(i);}});
}
$("id-auto-both").addEventListener("click",()=>{if(!isBusy()){for(let i=0;i<2;i++)if(cardImages[i])setSide(i,auto());scheduleCard();}});
// Pasted images share the exact same crop/side dialog as uploads.
document.addEventListener("docmint:id-paste",async event=>{
  if(isBusy()){showAlert("Finish the current card operation first.","warning");return;}
  const files=Array.from(event.detail?.files||[]).filter(f=>f.type.startsWith("image/")).slice(0,10);
  if(!files.length)return;
  choosing=true;enableExport(false);
  try{
    for(const file of files){
      const suggested=!cardImages[0]?0:!cardImages[1]?1:null;
      const accepted=await loadCard(suggested,file,true);
      if(!accepted)break;
    }
  }finally{choosing=false;scheduleCard();}
});
preset("id");idCtrl.addEventListener("input",scheduleCard);idCtrl.addEventListener("change",scheduleCard);
$("id-remove-back").addEventListener("click",()=>{if(isBusy())return;clearCropCache(1);releaseImage(cardImages[1]);cardImages[1]=null;cardQuads[1]=fullQuad();cardTurns[1]=0;cardNames[1]="";setSide(1,raw());setLabel("id-back","Drop back side (optional)");setCanvas($("id-preview-back"),1,1);scheduleCard();});
$("id-swap").addEventListener("click",()=>{if(isBusy()||!cardImages[0]||!cardImages[1])return;const s=[sideSettings(1),sideSettings(0)];cardImages.reverse();cardTurns.reverse();cardNames.reverse();cardQuads.reverse();cropCache.reverse();for(let i=0;i<2;i++){setSide(i,s[i]);setLabel("id-"+keys[i],cardNames[i]);}scheduleCard();});
const idKeys=["inp-id-front","inp-id-back","btn-id-pdf","btn-id-print","btn-id-reset","id-rotate-front","id-rotate-back","id-remove-back","id-swap","id-auto-both","id-auto-front","id-auto-back","id-original-front","id-original-back","id-edit-crop-front","id-edit-crop-back"];
async function printCardSheet(layout,canvases,marks){
  const blobs=await Promise.all(canvases.map(c=>canvasBlob(c))),urls=blobs.map(b=>URL.createObjectURL(b)),frame=document.createElement("iframe");frame.title="DocMint print sheets";frame.style.cssText="position:fixed;width:1px;height:1px;right:0;bottom:0;border:0;opacity:0;pointer-events:none";document.body.append(frame);
  let timer;const cleanup=()=>{clearTimeout(timer);frame.remove();urls.forEach(url=>URL.revokeObjectURL(url));};
  try{
    const doc=frame.contentDocument,win=frame.contentWindow;if(!doc||!win)throw Error("Print frame unavailable.");
    doc.open();doc.write("<!doctype html><html><head><title>DocMint ID cards</title></head><body></body></html>");doc.close();
    const style=doc.createElement("style");style.textContent="@page{size:"+layout.pw+"mm "+layout.ph+"mm;margin:0}html,body{margin:0;padding:0;background:white}*{box-sizing:border-box}.sheet{position:relative;width:"+layout.pw+"mm;height:"+layout.ph+"mm;break-after:page;page-break-after:always;overflow:hidden}.sheet:last-child{break-after:auto;page-break-after:auto}.sheet img{position:absolute;display:block;object-fit:fill}";doc.head.append(style);
    const loaded=[];
    for(const cells of layout.pages){const sheet=doc.createElement("div");sheet.className="sheet";for(const c of cells){const img=doc.createElement("img");img.src=urls[c.side];img.alt="";img.style.cssText="left:"+c.x+"mm;top:"+c.y+"mm;width:"+c.w+"mm;height:"+c.h+"mm;"+(marks?"outline:.12mm solid #888;":"");sheet.append(img);loaded.push(img.decode());}doc.body.append(sheet);}
    await Promise.all(loaded);win.addEventListener("afterprint",cleanup,{once:true});timer=setTimeout(cleanup,300000);win.focus();win.print();
  }catch(error){cleanup();throw error;}
}
async function exportCard(print){
  if(isBusy()||!cardImages[0])return;cardBusy=true;controlBusy("id",true,idKeys);idStatus.textContent=print?"Preparing printer…":"Preparing print PDF…";const canvases=[];
  try{const s=cardSettings();canvases.push(cardCanvas(cardImages[0],cardTurns[0],s,0));if(cardImages[1])canvases.push(cardCanvas(cardImages[1],cardTurns[1],s,1));
    if(print){await printCardSheet(s.layout,canvases,checked("id-marks"));showAlert("Use Actual size / 100% and disable headers and footers.","info");}
    else{download(await sheetPdf(s.layout,canvases,checked("id-marks")),"id-card-print-sheet.pdf");showAlert("Print PDF ready.","success");}
  }catch(error){showAlert(error.message+(print?" Try Download print PDF instead.":""),"error");}
  finally{canvases.forEach(c=>{c.width=c.height=0;});cardBusy=false;controlBusy("id",false,idKeys);renderCard();}
}
$("btn-id-print").addEventListener("click",()=>exportCard(true));$("btn-id-pdf").addEventListener("click",()=>exportCard(false));
$("btn-id-reset").addEventListener("click",()=>{if(isBusy())return;for(let i=0;i<2;i++)clearCropCache(i);cardImages.forEach(releaseImage);cardImages=[null,null];cardQuads=[fullQuad(),fullQuad()];cardTurns=[0,0];cardNames=["",""];for(let i=0;i<2;i++){setSide(i,raw());setCanvas($("id-preview-"+keys[i]),1,1);}setLabel("id-front","Drop front side / card image");setLabel("id-back","Drop back side (optional)");idCtrl.classList.add("hidden");setCanvas($("id-sheet"),1,1);idStatus.textContent="";});
