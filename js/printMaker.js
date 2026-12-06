import {wireDrop,ensurePdfLib,lockToolOptions,showAlert} from "./main.js";
import {bounded,layoutSheet,fitImage,mmPixels,mmPoints} from "./printGeometry.js";
const $=id=>document.getElementById(id);
const val=id=>$(id).value;
const checked=id=>$(id).checked;
const inputNum=(id,min,max,label,integer=false)=>bounded(val(id),min,max,label,integer);
function readSheet(k,w,h,sides=1){
  return layoutSheet({paper:val(k+"-paper"),width:w,height:h,margin:inputNum(k+"-margin",0,35,"Margin"),gap:inputNum(k+"-gap",0,25,"Spacing"),copies:inputNum(k+"-copies",0,100,"Copies",true),sides});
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
let cardImages=[null,null],cardTurns=[0,0],cardBusy=false;
const idCtrl=$("ctrl-id"),idStatus=$("id-status");
function cardSettings(){const w=inputNum("id-width",15,190,"Card width"),h=inputNum("id-height",15,190,"Card height");return {w,h,fit:val("id-fit"),layout:readSheet("id",w,h,cardImages[1]?2:1)};}
function cardCanvas(image,turns,s,preview=false){
  const dpi=preview?90:300,w=mmPixels(s.w,dpi),h=mmPixels(s.h,dpi),c=createCanvas(w,h),ctx=c.getContext("2d"),src=rotated(image,turns),r=fitImage(src.width,src.height,w,h,s.fit);
  ctx.drawImage(src,r.x,r.y,r.w,r.h);return c;
}
function renderCard(){
  if(cardBusy)return;
  idCtrl.classList.toggle("hidden",!cardImages[0]&&!cardImages[1]);
  for(const key of ["id-rotate-back","id-remove-back"])$(key).disabled=!cardImages[1];
  $("id-rotate-front").disabled=!cardImages[0];
  if(!cardImages[0]){$("btn-id-pdf").disabled=true;idStatus.textContent="Add a front/card image first.";setCanvas($("id-sheet"),1,1);return;}
  const canvases=[];
  try{const s=cardSettings();canvases.push(cardCanvas(cardImages[0],cardTurns[0],s,true));if(cardImages[1])canvases.push(cardCanvas(cardImages[1],cardTurns[1],s,true));
    previewSheet($("id-sheet"),s.layout,canvases,checked("id-marks"));
    idStatus.textContent=s.w+" × "+s.h+" mm per side · "+s.layout.count+" card set(s) · "+s.layout.pages.length+" sheet(s)"+(cardImages[1]?(s.layout.vertical?" · Stacked pairs":" · Side-by-side pairs"):"");
    $("btn-id-pdf").disabled=false;
  }catch(error){idStatus.textContent=error.message;$("btn-id-pdf").disabled=true;setCanvas($("id-sheet"),1,1);}
  finally{canvases.forEach(c=>{c.width=c.height=0;});}
}
const scheduleCard=schedule(renderCard);
for(const [index,key] of [[0,"id-front"],[1,"id-back"]])bindDrop(key,(image,name)=>{releaseImage(cardImages[index]);cardImages[index]=image;cardTurns[index]=0;setLabel(key,name);scheduleCard();});
preset("id");idCtrl.addEventListener("input",scheduleCard);idCtrl.addEventListener("change",scheduleCard);
for(const [index,key] of [[0,"front"],[1,"back"]])$("id-rotate-"+key).addEventListener("click",()=>{if(!cardBusy&&cardImages[index]){cardTurns[index]=(cardTurns[index]+1)%4;scheduleCard();}});
$("id-remove-back").addEventListener("click",()=>{if(cardBusy||$("inp-id-back").disabled)return;releaseImage(cardImages[1]);cardImages[1]=null;cardTurns[1]=0;setLabel("id-back","Drop back side (optional)");scheduleCard();});
const idKeys=["inp-id-front","inp-id-back","btn-id-pdf","btn-id-reset","id-rotate-front","id-rotate-back","id-remove-back"];
$("btn-id-pdf").addEventListener("click",async()=>{
  if(cardBusy||!cardImages[0]||$("inp-id-front").disabled||$("inp-id-back").disabled)return;
  cardBusy=true;controlBusy("id",true,idKeys);idStatus.textContent="Preparing print PDF…";const canvases=[];
  try{const s=cardSettings();canvases.push(cardCanvas(cardImages[0],cardTurns[0],s));if(cardImages[1])canvases.push(cardCanvas(cardImages[1],cardTurns[1],s));
    download(await sheetPdf(s.layout,canvases,checked("id-marks")),"id-card-print-sheet.pdf");showAlert("Print PDF ready.","success");
  }catch(error){showAlert(error.message,"error");}
  finally{canvases.forEach(c=>{c.width=c.height=0;});cardBusy=false;controlBusy("id",false,idKeys);renderCard();}
});
$("btn-id-reset").addEventListener("click",()=>{if(cardBusy||$("inp-id-front").disabled||$("inp-id-back").disabled)return;cardImages.forEach(releaseImage);cardImages=[null,null];cardTurns=[0,0];setLabel("id-front","Drop front side / card image");setLabel("id-back","Drop back side (optional)");idCtrl.classList.add("hidden");setCanvas($("id-sheet"),1,1);idStatus.textContent="";});
