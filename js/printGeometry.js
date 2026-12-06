// Physical dimensions are expressed in millimetres, not CSS pixels.
export const PAPERS={a4:[210,297],"4x6":[101.6,152.4],letter:[215.9,279.4]};
export function bounded(value,min,max,label,integer=false) {
  const n=Number(value);
  if(!String(value).trim()||!Number.isFinite(n)||n<min||n>max||(integer&&!Number.isInteger(n)))throw new Error(label+" must be "+(integer?"a whole number ":"")+"between "+min+" and "+max+".");
  return n;
}
export function layoutSheet({paper,width,height,margin,gap,copies,sides=1,arrangement="auto"}) {
  const dimensions=PAPERS[paper];if(!dimensions)throw new Error("Select a supported paper size.");
  const [pw,ph]=dimensions;
  if(![width,height,margin,gap,copies,sides].every(Number.isFinite)||width<=0||height<=0||margin<0||gap<0||copies<0||!Number.isInteger(copies)||![1,2].includes(sides))throw new Error("Invalid sheet dimensions.");
  const availW=pw-2*margin,availH=ph-2*margin;
  if(!["auto","left-right","right-left","top-bottom","bottom-top"].includes(arrangement))throw Error("Invalid arrangement.");
  let candidates=sides===1?[{w:width,h:height,vertical:false}]:[{w:2*width+gap,h:height,vertical:false},{w:width,h:2*height+gap,vertical:true}];
  if(sides===2&&arrangement!=="auto")candidates=candidates.filter(c=>c.vertical===(arrangement==="top-bottom"||arrangement==="bottom-top"));
  const reversed=sides===2&&(arrangement==="right-left"||arrangement==="bottom-top");
  for(const c of candidates){
    c.cols=Math.max(0,Math.floor((availW+gap+1e-8)/(c.w+gap)));
    c.rows=Math.max(0,Math.floor((availH+gap+1e-8)/(c.h+gap)));
    c.capacity=c.cols*c.rows;
  }
  const best=candidates.sort((a,b)=>b.capacity-a.capacity)[0];
  if(!best.capacity)throw new Error("This arrangement does not fit. Choose Auto, a larger paper, or smaller margins.");
  const count=copies===0?Math.min(best.capacity,100):copies;
  if(count>100)throw new Error("Limit one export to 100 copies.");
  const pages=[];
  for(let offset=0;offset<count;offset+=best.capacity){
    const cells=[];
    const n=Math.min(best.capacity,count-offset);
    const cols=Math.min(best.cols,n);
    const rows=Math.ceil(n/best.cols);
    const left=(pw-(cols*best.w+(cols-1)*gap))/2;
    const top=(ph-(rows*best.h+(rows-1)*gap))/2;
    for(let k=0;k<n;k++){
      const x=left+(k%best.cols)*(best.w+gap),y=top+Math.floor(k/best.cols)*(best.h+gap);
      cells.push({x,y,w:width,h:height,side:reversed?1:0});
      if(sides===2)cells.push({x:x+(best.vertical?0:width+gap),y:y+(best.vertical?height+gap:0),w:width,h:height,side:reversed?0:1});
    }
    pages.push(cells);
  }
  return {pw,ph,pages,count,capacity:best.capacity,vertical:best.vertical,reversed};
}
export function fitImage(sw,sh,dw,dh,fit="cover",zoom=1,x=0,y=0) {
  if(![sw,sh,dw,dh,zoom,x,y].every(Number.isFinite)||Math.min(sw,sh,dw,dh,zoom)<=0)throw new Error("Invalid image dimensions.");
  if(fit==="stretch")return {x:0,y:0,w:dw,h:dh};
  const scale=(fit==="contain"?Math.min(dw/sw,dh/sh):Math.max(dw/sw,dh/sh))*zoom;
  const w=sw*scale,h=sh*scale;
  return {x:(dw-w)/2+Math.max(0,w-dw)/2*x,y:(dh-h)/2+Math.max(0,h-dh)/2*y,w,h};
}
export const mmPixels=(mm,dpi)=>Math.max(1,Math.round(mm*dpi/25.4));
export const mmPoints=mm=>mm*72/25.4;

// Four free corners and four axis-locked edge handles share normalized image coordinates.
export function cropHandles(q) {
  const handles=q.map((p,i)=>({x:p.x,y:p.y,kind:"corner",index:i}));
  for(let i=0;i<4;i++){const a=q[i],b=q[(i+1)%4];handles.push({x:(a.x+b.x)/2,y:(a.y+b.y)/2,kind:"edge",index:i,axis:i%2===0?"y":"x"});}
  return handles;
}
export function moveCropHandle(q,handle,start,current) {
  const result=q.map(p=>({...p})),clamp=v=>Math.max(0,Math.min(1,v));
  if(handle.kind==="corner"){
    result[handle.index]={x:clamp(q[handle.index].x+current.x-start.x),y:clamp(q[handle.index].y+current.y-start.y)};
  }else{
    const a=handle.index,b=(a+1)%4,axis=handle.axis;
    const low=Math.min(q[a][axis],q[b][axis]),high=Math.max(q[a][axis],q[b][axis]);
    const delta=Math.max(-low,Math.min(1-high,current[axis]-start[axis]));
    result[a][axis]+=delta;result[b][axis]+=delta;
  }
  return result;
}

// Rotate the selected region with the image, retaining clockwise corner order.
export function rotateCropQuad(q, direction=1) {
  if(direction===1)return [q[3],q[0],q[1],q[2]].map(p=>({x:1-p.y,y:p.x}));
  if(direction===-1)return [q[1],q[2],q[3],q[0]].map(p=>({x:p.y,y:1-p.x}));
  throw Error("Choose a quarter-turn direction.");
}
