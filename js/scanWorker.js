import {warp,enhance} from "./scanMath.js";
self.onmessage=event=>{
  const {id,data,width,height,quad,maxEdge,settings}=event.data;
  try{
    const result=enhance(warp(new Uint8ClampedArray(data),width,height,quad,maxEdge),settings);
    self.postMessage({id,width:result.width,height:result.height,data:result.data.buffer},[result.data.buffer]);
  }catch(error){self.postMessage({id,error:error.message||"Scan processing failed."});}
};
