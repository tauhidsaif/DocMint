// Perspective geometry and raster operations are independent of the UI.
export function fullQuad(){return [{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}];}
export function validateQuad(q){
  if(!Array.isArray(q)||q.length!==4||q.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<0||p.x>1||p.y<0||p.y>1))throw Error("Choose four valid image corners.");
  for(let i=0;i<4;i++){
    const a=q[i],b=q[(i+1)%4],c=q[(i+2)%4];
    const cross=(b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x);
    if(cross<.00005)throw Error("Corners must form a clockwise convex rectangle-like shape.");
  }
  return q;
}
export function homography(q){
  validateQuad(q);
  const [a,b,c,d]=q,dx1=b.x-c.x,dx2=d.x-c.x,dx3=a.x-b.x+c.x-d.x,dy1=b.y-c.y,dy2=d.y-c.y,dy3=a.y-b.y+c.y-d.y;
  const det=dx1*dy2-dx2*dy1;
  if(Math.abs(det)<1e-12)throw Error("Corner geometry is too narrow.");
  const g=(dx3*dy2-dx2*dy3)/det,h=(dx1*dy3-dx3*dy1)/det;
  return [b.x-a.x+g*b.x,d.x-a.x+h*d.x,a.x,b.y-a.y+g*b.y,d.y-a.y+h*d.y,a.y,g,h];
}
export function mapPoint(t,u,v){const den=t[6]*u+t[7]*v+1;return {x:(t[0]*u+t[1]*v+t[2])/den,y:(t[3]*u+t[4]*v+t[5])/den};}
export function outputSize(q,w,h,maxEdge,maxPixels=4000000){
  validateQuad(q);const dist=(a,b)=>Math.hypot((a.x-b.x)*w,(a.y-b.y)*h);
  const width=(dist(q[0],q[1])+dist(q[3],q[2]))/2,height=(dist(q[0],q[3])+dist(q[1],q[2]))/2;
  const scale=Math.min(1,maxEdge/Math.max(width,height),Math.sqrt(maxPixels/(width*height)));
  return [Math.max(2,Math.round(width*scale)),Math.max(2,Math.round(height*scale))];
}
export function warp(src,sw,sh,q,maxEdge){
  const [w,h]=outputSize(q,sw,sh,maxEdge),t=homography(q),out=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const p=mapPoint(t,x/(w-1),y/(h-1)),sx=Math.max(0,Math.min(sw-1,p.x*(sw-1))),sy=Math.max(0,Math.min(sh-1,p.y*(sh-1)));
    const ix=Math.floor(sx),iy=Math.floor(sy),nx=Math.min(sw-1,ix+1),ny=Math.min(sh-1,iy+1),fx=sx-ix,fy=sy-iy;
    const a=(iy*sw+ix)*4,b=(iy*sw+nx)*4,c=(ny*sw+ix)*4,d=(ny*sw+nx)*4,i=(y*w+x)*4;
    for(let k=0;k<3;k++)out[i+k]=(src[a+k]*(1-fx)+src[b+k]*fx)*(1-fy)+(src[c+k]*(1-fx)+src[d+k]*fx)*fy;
    out[i+3]=255;
  }
  return {data:out,width:w,height:h};
}
const lum=(r,g,b)=>.299*r+.587*g+.114*b;
export function enhance(image,{filter="color",bright=100,contrast=110,shadow=true}={}){
  const {data:p,width:w,height:h}=image;
  const step=64,cols=Math.ceil(w/step),rows=Math.ceil(h/step),grid=new Float32Array(cols*rows);
  // Estimate local illumination from bright pixels in coarse tiles.
  if(shadow||filter==="bw"){
    for(let ty=0;ty<rows;ty++)for(let tx=0;tx<cols;tx++){
      const hist=new Uint32Array(256);let n=0;
      for(let y=ty*step;y<Math.min(h,(ty+1)*step);y+=2)for(let x=tx*step;x<Math.min(w,(tx+1)*step);x+=2){const i=(y*w+x)*4;hist[Math.round(lum(p[i],p[i+1],p[i+2]))]++;n++;}
      let sum=0,k=255;for(;k>0;k--){sum+=hist[k];if(sum>=n*.2)break;}
      grid[ty*cols+tx]=Math.max(80,k);
    }
  }
  const tile=(x,y)=>{
    const gx=Math.max(0,Math.min(cols-1,x/step-.5)),gy=Math.max(0,Math.min(rows-1,y/step-.5));
    const ix=Math.floor(gx),iy=Math.floor(gy),nx=Math.min(cols-1,ix+1),ny=Math.min(rows-1,iy+1),a=gx-ix,b=gy-iy;
    return (grid[iy*cols+ix]*(1-a)+grid[iy*cols+nx]*a)*(1-b)+(grid[ny*cols+ix]*(1-a)+grid[ny*cols+nx]*a)*b;
  };
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4,local=shadow||filter==="bw"?tile(x,y):255, gain=(shadow?Math.min(2.2,Math.max(.8,245/local)):1)*bright/100;
    const adjust=v=>(v*gain-128)*contrast/100+128;
    if(filter==="color"){p[i]=adjust(p[i]);p[i+1]=adjust(p[i+1]);p[i+2]=adjust(p[i+2]);}
    else{let v=adjust(lum(p[i],p[i+1],p[i+2]));if(filter==="bw")v=v<(shadow?185:local*.72)?0:255;p[i]=p[i+1]=p[i+2]=v;}
  }
  return image;
}
// Conservative bright-document heuristic. Manual correction is always available.
export function suggestQuad(p,w,h){
  if(w<20||h<20)return null;
  const edge=[];for(let x=0;x<w;x+=3){for(const y of [0,h-1]){const i=(y*w+x)*4;edge.push(lum(p[i],p[i+1],p[i+2]));}}
  for(let y=0;y<h;y+=3){for(const x of [0,w-1]){const i=(y*w+x)*4;edge.push(lum(p[i],p[i+1],p[i+2]));}}
  edge.sort((a,b)=>a-b);const bg=edge[Math.floor(edge.length/2)];
  if(bg>190)return null;
  const threshold=Math.max(120,bg+38),extreme=[null,null,null,null],scores=[Infinity,-Infinity,-Infinity,Infinity];let n=0;
  for(let y=2;y<h-2;y+=2)for(let x=2;x<w-2;x+=2){
    const i=(y*w+x)*4;if(lum(p[i],p[i+1],p[i+2])<threshold)continue;n++;
    const candidates=[x+y,x-y,x+y,x-y];for(let k=0;k<4;k++)if((k===0||k===3)?candidates[k]<scores[k]:candidates[k]>scores[k]){scores[k]=candidates[k];extreme[k]={x:x/(w-1),y:y/(h-1)};}
  }
  if(n<w*h*.035||n>w*h*.23||extreme.some(x=>!x))return null;
  try{validateQuad(extreme);const [ow,oh]=outputSize(extreme,w,h,Math.max(w,h));if(ow<w*.25||oh<h*.25)return null;return extreme;}catch{return null;}
}
