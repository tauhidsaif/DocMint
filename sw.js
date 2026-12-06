// Only application code and explicitly approved public library assets are cached.
// Local documents, object URLs and generated files are never stored here.
const CACHE="docmint-shell-v5-20261206-1",LIB="docmint-public-libs-v5";
const SHELL=["./","./index.html","./css/style.css","./icon.svg","./manifest.webmanifest","./js/main.js","./js/pdfToJpg.js","./js/imagesToPdf.js","./js/mergePdf.js","./js/organizePdf.js","./js/imageCompress.js","./js/pdfCompress.js","./js/splitPdf.js","./js/pdfPhaseUtils.js","./js/printGeometry.js","./js/printMaker.js","./js/ocr.js","./js/documentScanner.js","./js/scanMath.js","./js/scanWorker.js","./js/advancedMath.js","./js/advancedTools.js","./js/offline.js"];
const LIBRARIES=[
  ["https://cdn.tailwindcss.com","no-cors"],
  ["https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.min.js","cors"],
  ["https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.worker.min.js","cors"],
  ["https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js","cors"],
  ["https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js","cors"]
];
const shellUrls=new Set(SHELL.map(path=>new URL(path,self.registration.scope).href));
function publicLibrary(url){return LIBRARIES.some(([known])=>url===known);}
self.addEventListener("install",event=>event.waitUntil((async()=>{
  const c=await caches.open(CACHE);await c.addAll(SHELL.map(path=>new Request(new URL(path,self.registration.scope),{cache:"reload"})));await self.skipWaiting();
})()));
self.addEventListener("activate",event=>event.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith("docmint-shell-")&&name!==CACHE)await caches.delete(name);
  await self.clients.claim();
})()));
async function cacheLibrary(url,mode){
  const c=await caches.open(LIB),req=new Request(url,{mode,credentials:"omit"});
  const existing=await c.match(req);if(existing)return;
  const response=await fetch(req);if(!response.ok&&response.type!=="opaque")throw Error("Library download failed.");
  await c.put(req,response);
}
self.addEventListener("message",event=>{
  if(event.data?.type!=="PREPARE_OFFLINE")return;
  const port=event.ports?.[0];
  event.waitUntil((async()=>{
    let ready=0;
    for(const [url,mode] of LIBRARIES){
      try{await cacheLibrary(url,mode);ready++;}catch{}
      port?.postMessage({type:"progress",ready,total:LIBRARIES.length});
    }
    port?.postMessage({type:"complete",ready,total:LIBRARIES.length});
  })());
});
self.addEventListener("fetch",event=>{
  const req=event.request,url=new URL(req.url);
  if(req.method!=="GET"||!["https:","http:"].includes(url.protocol))return;
  if(req.mode==="navigate"&&url.origin===self.location.origin&&[new URL("./",self.registration.scope).pathname,new URL("./index.html",self.registration.scope).pathname].includes(url.pathname)){
    event.respondWith((async()=>{const c=await caches.open(CACHE);try{const response=await fetch(req);return response.ok?response:await c.match(new URL("./",self.registration.scope))||response;}catch{return await c.match(new URL("./",self.registration.scope))||Response.error();}})());return;
  }
  if(shellUrls.has(url.href)){
    event.respondWith((async()=>{const c=await caches.open(CACHE);return await c.match(req)||fetch(req);})());return;
  }
  if(publicLibrary(url.href)){
    event.respondWith((async()=>{
      const c=await caches.open(LIB),saved=await c.match(req);
      if(saved&&(saved.type!=="opaque"||req.mode==="no-cors"))return saved;
      const response=await fetch(req);
      if(response.ok||response.type==="opaque"){try{await c.put(req,response.clone());}catch{}}
      return response;
    })());
  }
});
