const status=document.getElementById("dm-offline-status"),prepare=document.getElementById("dm-offline-prepare"),install=document.getElementById("dm-install");
let registration=null,installEvent=null,busy=false;
function report(message){status.textContent=message;}
if("serviceWorker" in navigator && window.isSecureContext){
  navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"}).then(async reg=>{
    registration=reg;await navigator.serviceWorker.ready;
    if(!busy)report(navigator.onLine?"App shell cached. Prepare public libraries for offline PDF and image tools.":"Offline mode · previously cached tools only.");
  }).catch(()=>{report("Offline setup is unavailable in this browser or deployment.");prepare.disabled=true;});
}else{prepare.disabled=true;report("Offline mode requires a secure, supported browser.");}
window.addEventListener("beforeinstallprompt",event=>{event.preventDefault();installEvent=event;install.classList.remove("hidden");});
window.addEventListener("appinstalled",()=>{installEvent=null;install.classList.add("hidden");report("DocMint installed.");});
install.addEventListener("click",async()=>{
  if(!installEvent)return;try{await installEvent.prompt();await installEvent.userChoice;}catch{}finally{installEvent=null;install.classList.add("hidden");}
});
prepare.addEventListener("click",async()=>{
  if(busy)return;if(!navigator.onLine){report("Connect to the internet once to prepare offline libraries.");return;}
  busy=true;prepare.disabled=true;report("Preparing offline libraries…");
  let timer,channel;
  function finish(message){clearTimeout(timer);channel?.port1.close();busy=false;prepare.disabled=false;report(message);}
  try{
    const reg=registration||await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error("Offline worker is not ready. Reload and try again.")),12000))]),worker=reg.active||navigator.serviceWorker.controller;
    if(!worker)throw Error("Offline worker is not ready. Reload and try again.");
    channel=new MessageChannel();timer=setTimeout(()=>finish("Offline setup timed out. Try again while connected."),90000);
    channel.port1.onmessage=event=>{
      const m=event.data;
      if(m.type==="progress")report("Cached "+m.ready+" / "+m.total+" public libraries…");
      if(m.type==="complete")finish(m.ready===m.total?"Offline libraries prepared. OCR language downloads still require internet; verify offline before relying on it.":"Cached "+m.ready+" / "+m.total+" libraries. Retry online for full offline preparation.");
    };
    worker.postMessage({type:"PREPARE_OFFLINE"},[channel.port2]);
  }catch(error){finish(error.message||"Could not prepare offline mode.");}
});
window.addEventListener("offline",()=>{if(!busy)report("Offline · available features depend on previously cached libraries.");});
window.addEventListener("online",()=>{if(!busy)report("Online · prepare offline libraries if needed.");});

// A newly installed application version becomes available on the next reload.
let controlled=Boolean(navigator.serviceWorker?.controller);
navigator.serviceWorker?.addEventListener("controllerchange",()=>{if(controlled&&!busy)report("A new DocMint version is ready. Reload when your current work is saved.");controlled=true;});
