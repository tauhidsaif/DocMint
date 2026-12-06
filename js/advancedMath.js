export function integer(value,min,max,label){
  const n=Number(value);
  if(!String(value).trim()||!Number.isSafeInteger(n)||n<min||n>max)throw Error(label+" must be a whole number between "+min+" and "+max+".");
  return n;
}
export function resizeDimensions(w,h,maxW,maxH){
  if(![w,h,maxW,maxH].every(Number.isFinite)||w<=0||h<=0||maxW<0||maxH<0)throw Error("Invalid image dimensions.");
  const scale=Math.min(1,maxW?maxW/w:1,maxH?maxH/h:1,8000/Math.max(w,h),Math.sqrt(16000000/(w*h)));
  return [Math.max(1,Math.floor(w*scale)),Math.max(1,Math.floor(h*scale))];
}
export function uniqueName(stem,ext,used){
  const safe=String(stem).replace(/\.[^./\\]+$/,"").replace(/[<>:"/\\|?*\x00-\x1f]/g,"_").slice(0,110)||"image";
  let name=safe+"."+ext,i=2;
  while(used.has(name.toLowerCase()))name=safe+"_"+i+++"."+ext;
  used.add(name.toLowerCase());return name;
}
// Map display coordinates (origin bottom-left) onto a rotated PDF crop box.
export function pageGeometry(box,angle){
  const r=((angle%360)+360)%360;
  if(![0,90,180,270].includes(r))throw Error("Unsupported page rotation.");
  const {x,y,width:w,height:h}=box;
  const map=(u,v)=>r===90?{x:x+w-v,y:y+u}:r===180?{x:x+w-u,y:y+h-v}:r===270?{x:x+v,y:y+h-u}:{x:x+u,y:y+v};
  return {width:r%180?h:w,height:r%180?w:h,rotation:r,map};
}
export function centeredText(cx,cy,width,height,angle){
  const r=angle*Math.PI/180,c=Math.cos(r),s=Math.sin(r);
  return {x:cx-width*c/2+height*s/2,y:cy-width*s/2-height*c/2};
}
