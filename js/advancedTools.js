import {wireDrop,mountFileQueue,ensurePdfLib,ensureJsZip,lockToolOptions,nextFrame,showAlert} from "./main.js";
import {parsePageList,isPdf,formatSize,safeStem,makeDownload,clearDownloads,pdfBlob,checkCancel} from "./pdfPhaseUtils.js";
import {integer,resizeDimensions,uniqueName,pageGeometry,centeredText} from "./advancedMath.js";
const $=id=>document.getElementById(id);
const val=id=>$(id).value;
const checked=id=>$(id).checked;
function progress(k,text,percent){$(k+"-status").textContent=text;if(Number.isFinite(percent))$(k+"-progress").value=Math.max(0,Math.min(100,percent));}
function lock(k,busy){
  $("inp-"+k).disabled=busy;$("btn-"+k+"-run").disabled=busy;$("btn-"+k+"-reset").disabled=busy;
  $("btn-"+k+"-cancel").classList.toggle("hidden",!busy);$("btn-"+k+"-cancel").disabled=false;
  lockToolOptions($("ctrl-"+k),busy);$("ctrl-"+k).setAttribute("aria-busy",String(busy));
}
function clear(k,urls){clearDownloads($(k+"-results"),urls);$(k+"-progress").classList.add("hidden");}
function startProgress(k){$(k+"-progress").classList.remove("hidden");$(k+"-progress").value=0;}
function stop(k,state){state.cancel=true;$("btn-"+k+"-cancel").disabled=true;progress(k,"Cancelling after the current operation…");}
// PDF watermark and page numbers
const peInput=$("inp-pe"),peCtrl=$("ctrl-pe"),peUrls=new Set(),peState={cancel:false};
let peFile=null,peBusy=false;
wireDrop($("dz-pe"),peInput);
function updateEditor(){
  $("pe-watermark-options").classList.toggle("hidden",!checked("pe-watermark"));
  $("pe-number-options").classList.toggle("hidden",!checked("pe-number"));
}
peInput.addEventListener("change",()=>{
  if(peBusy)return;const file=peInput.files?.[0];peInput.value="";if(!file)return;
  if(!isPdf(file)){showAlert("Choose a PDF file.","warning");return;}
  peFile=file;clear("pe",peUrls);$("pe-label").textContent=file.name;$("pe-pages").value="";peCtrl.classList.remove("hidden");progress("pe",formatSize(file.size)+" · Choose watermark or page numbering.");
});
peCtrl.addEventListener("change",()=>{if(peBusy)return;updateEditor();clear("pe",peUrls);if(peFile)progress("pe","Ready to apply changes.");});
$("btn-pe-reset").addEventListener("click",()=>{if(peBusy)return;peFile=null;clear("pe",peUrls);peCtrl.classList.add("hidden");$("pe-label").textContent="Drop a PDF here";peInput.value="";});
$("btn-pe-cancel").addEventListener("click",()=>stop("pe",peState));
$("btn-pe-run").addEventListener("click",async()=>{
  if(peBusy||!peFile)return;
  const watermark=checked("pe-watermark"),number=checked("pe-number");
  if(!watermark&&!number){showAlert("Select watermark or page numbers.","warning");return;}
  const text=val("pe-text").trim();
  if(watermark&&(!text||/[\r\n]/.test(text))){showAlert("Enter one line of watermark text.","warning");return;}
  let fontSize,opacity,angle,start,numSize;
  try{
    if(watermark){fontSize=integer(val("pe-font"),8,120,"Font size");opacity=integer(val("pe-opacity"),5,100,"Opacity")/100;angle=integer(val("pe-angle"),-90,90,"Angle");}
    if(number){start=integer(val("pe-start"),0,100000,"First number");numSize=integer(val("pe-number-size"),6,32,"Number size");}
  }catch(e){showAlert(e.message,"warning");return;}
  peBusy=true;peState.cancel=false;lock("pe",true);clear("pe",peUrls);startProgress("pe");
  try{
    progress("pe","Opening PDF…",0);
    const {PDFDocument,StandardFonts,rgb,degrees}=await ensurePdfLib();checkCancel(peState);
    const doc=await PDFDocument.load(await peFile.arrayBuffer(),{updateMetadata:false});const all=doc.getPages(),indices=parsePageList(val("pe-pages"),all.length,true),font=await doc.embedFont(StandardFonts.Helvetica);
    if(watermark){try{font.encodeText(text);}catch{throw Error("This watermark contains unsupported characters. Use Latin/WinAnsi text.");}}
    const colors={gray:[.35,.35,.35],black:[0,0,0],red:[.7,.1,.1],blue:[.1,.25,.7]},color=rgb(...colors[val("pe-color")]);
    for(let j=0;j<indices.length;j++){
      checkCancel(peState);const index=indices[j],page=all[index],g=pageGeometry(page.getCropBox(),page.getRotation().angle);
      if(watermark){
        const size=Math.min(fontSize,Math.max(1,(g.width*.86)/font.widthOfTextAtSize(text,1)),Math.max(1,g.height*.18));
        const width=font.widthOfTextAtSize(text,size),height=font.heightAtSize(size),rad=angle*Math.PI/180;
        const halfY=(Math.abs(Math.sin(rad))*width+Math.abs(Math.cos(rad))*height)/2;
        const cy=val("pe-position")==="top"?Math.max(g.height/2,g.height-12-halfY):val("pe-position")==="bottom"?Math.min(g.height/2,12+halfY):g.height/2;
        const p=centeredText(g.width/2,cy,width,height,angle),mapped=g.map(p.x,p.y);
        page.drawText(text,{...mapped,size,font,color,opacity,rotate:degrees(g.rotation+angle)});
      }
      if(number){
        const n=start+index,format=val("pe-format"),label=format==="page"?"Page "+n:format==="total"?n+" / "+(start+all.length-1):String(n);
        const size=Math.min(numSize,Math.max(1,(g.width-12)/font.widthOfTextAtSize(label,1))),width=font.widthOfTextAtSize(label,size),pos=val("pe-number-pos");
        const x=pos.endsWith("left")?8:pos.endsWith("right")?g.width-8-width:(g.width-width)/2;
        const y=pos.startsWith("top")?g.height-size-8:8;
        page.drawText(label,{...g.map(x,y),size,font,color:rgb(.15,.15,.15),rotate:degrees(g.rotation)});
      }
      progress("pe","Editing page "+(j+1)+" / "+indices.length,90*(j+1)/indices.length);if(j%8===0)await nextFrame();
    }
    checkCancel(peState);const blob=pdfBlob(await doc.save({useObjectStreams:true,updateFieldAppearances:false}));checkCancel(peState);
    makeDownload($("pe-results"),safeStem(peFile.name)+"_edited.pdf",blob,indices.length+" page(s) edited · "+formatSize(blob.size),peUrls);
    progress("pe","PDF ready · "+formatSize(blob.size),100);
  }catch(e){clear("pe",peUrls);progress("pe",peState.cancel?"Cancelled.":"Could not edit PDF: "+e.message);}
  finally{peBusy=false;lock("pe",false);}
});
updateEditor();
// Image batch conversion
const icInput=$("inp-ic"),icCtrl=$("ctrl-ic"),icUrls=new Set(),icState={cancel:false};
let icFiles=[],icOutputs=[],icBusy=false;
wireDrop($("dz-ic"),icInput);
function clearImages(){clear("ic",icUrls);icOutputs=[];$("btn-ic-zip").classList.add("hidden");}
const icQueue=mountFileQueue(icInput,$("ic-queue"),f=>f.type.startsWith("image/"),files=>{
  icFiles=files;clearImages();icCtrl.classList.toggle("hidden",!files.length);$("ic-label").textContent=files.length?files.length+" image(s) selected":"Drop images here";progress("ic",files.length+" image(s) · Ready");
});
function updateFormat(){
  const type=val("ic-format");$("ic-quality").disabled=icBusy||type==="image/png";
  $("ic-format-note").textContent=type==="image/jpeg"?"JPG uses a white background for transparent pixels.":type==="image/png"?"PNG is lossless and keeps transparency.":"WebP keeps transparency; quality controls file size.";
}
icCtrl.addEventListener("change",()=>{if(!icBusy){clearImages();updateFormat();progress("ic","Settings changed · Ready");}});
$("btn-ic-reset").addEventListener("click",()=>{if(icBusy)return;icQueue.reset();icFiles=[];clearImages();icCtrl.classList.add("hidden");$("ic-label").textContent="Drop images here";});
$("btn-ic-cancel").addEventListener("click",()=>stop("ic",icState));
function lockImages(value){icBusy=value;lock("ic",value);$("btn-ic-zip").disabled=value;updateFormat();}
async function convert(file,type,quality,maxW,maxH){
  const url=URL.createObjectURL(file),canvas=document.createElement("canvas");
  try{
    const image=new Image();image.src=url;await image.decode();
    const [w,h]=resizeDimensions(image.naturalWidth,image.naturalHeight,maxW,maxH);
    canvas.width=w;canvas.height=h;const ctx=canvas.getContext("2d",{alpha:type!=="image/jpeg"});
    if(!ctx)throw Error("Could not create image canvas.");
    if(type==="image/jpeg"){ctx.fillStyle="#fff";ctx.fillRect(0,0,w,h);}
    ctx.drawImage(image,0,0,w,h);
    const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error("Image encoding failed.")),type,quality));
    if(blob.type!==type)throw Error("This browser does not support the selected output format.");
    return {blob,w,h};
  }finally{canvas.width=canvas.height=0;URL.revokeObjectURL(url);}
}
$("btn-ic-run").addEventListener("click",async()=>{
  if(icBusy||!icFiles.length)return;if(icFiles.length>100){showAlert("Convert at most 100 images per batch.","warning");return;}
  let maxW,maxH,quality;
  try{maxW=integer(val("ic-width"),0,8000,"Maximum width");maxH=integer(val("ic-height"),0,8000,"Maximum height");quality=integer(val("ic-quality"),10,100,"Quality")/100;}
  catch(e){showAlert(e.message,"warning");return;}
  const type=val("ic-format"),ext=type==="image/jpeg"?"jpg":type==="image/png"?"png":"webp",used=new Set(),files=icFiles.slice();
  clearImages();icState.cancel=false;lockImages(true);startProgress("ic");let failures=0;
  try{
    for(let i=0;i<files.length;i++){
      checkCancel(icState);const file=files[i];progress("ic","Converting "+(i+1)+" / "+files.length+" · "+file.name,100*i/files.length);
      try{
        const result=await convert(file,type,quality,maxW,maxH);checkCancel(icState);const name=uniqueName(file.name,ext,used);
        icOutputs.push({name,blob:result.blob});
        makeDownload($("ic-results"),name,result.blob,result.w+" × "+result.h+" px · "+formatSize(file.size)+" → "+formatSize(result.blob.size),icUrls);
      }catch(e){if(icState.cancel)throw e;failures++;const row=document.createElement("div");row.className="dm-warning";row.textContent=file.name+" — "+e.message;$("ic-results").append(row);}
      await nextFrame();
    }
    progress("ic",icOutputs.length+" converted"+(failures?" · "+failures+" failed":""),100);
  }catch(e){progress("ic",icState.cancel?"Stopped · "+icOutputs.length+" completed image(s) available.":e.message);}
  finally{$("btn-ic-zip").classList.toggle("hidden",icOutputs.length<2);lockImages(false);}
});
$("btn-ic-zip").addEventListener("click",async()=>{
  if(icBusy||icOutputs.length<2)return;icState.cancel=false;lockImages(true);startProgress("ic");
  try{
    const JSZip=await ensureJsZip();checkCancel(icState);const zip=new JSZip();for(const item of icOutputs)zip.file(item.name,item.blob);
    const blob=await zip.generateAsync({type:"blob",compression:"STORE"},m=>progress("ic","Creating ZIP… "+Math.round(m.percent)+"%",m.percent));checkCancel(icState);
    const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="docmint-converted-images.zip";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),15000);progress("ic","ZIP ready · "+formatSize(blob.size),100);
  }catch(e){progress("ic",icState.cancel?"Cancelled.":e.message);}
  finally{lockImages(false);}
});
updateFormat();
