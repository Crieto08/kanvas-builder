import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import jpeg from 'jpeg-js';
import fs from 'fs';
const B=new URL('../../public/', import.meta.url).pathname; // run on the ORIGINAL (unfixed) exterior: node facade_band.mjs band out.jpg
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'draco3d.decoder': await draco3d.createDecoderModule()});
const doc = await io.read(B+'models/env_exterior.glb');
const img = jpeg.decode(fs.readFileSync(B+'textures/lm_exterior.jpg'), { useTArray: true, maxMemoryUsageInMB: 2048 });
const px=(u,v)=>{const x=Math.min(img.width-1,Math.max(0,Math.floor(u*img.width))),y=Math.min(img.height-1,Math.max(0,Math.floor(v*img.height)));const i=(y*img.width+x)*4;return [img.data[i],img.data[i+1],img.data[i+2]];};
const tris=[];
for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
  const node = doc.getRoot().listNodes().find(n => n.getMesh() === mesh); const M=node.getWorldMatrix();
  const P=prim.getAttribute('POSITION'),UV=prim.getAttribute('TEXCOORD_0'),I=prim.getIndices();
  const W=(i)=>{const p=P.getElement(i,[]);return [0,1,2].map(r=>M[r]*p[0]+M[4+r]*p[1]+M[8+r]*p[2]+M[12+r]);};
  for(let t=0;t<I.getCount()/3;t++){const ids=[0,1,2].map(k=>I.getScalar(t*3+k));const w=ids.map(W);
    const e1=w[1].map((x,i)=>x-w[0][i]),e2=w[2].map((x,i)=>x-w[0][i]);const nz=e1[0]*e2[1]-e1[1]*e2[0];const a=Math.hypot(e1[1]*e2[2]-e1[2]*e2[1],e1[2]*e2[0]-e1[0]*e2[2],nz);
    const cz=(w[0][2]+w[1][2]+w[2][2])/3;
    if(a>0 && nz/a<-0.9 && Math.abs(cz+6.766)<0.004) tris.push({w,uv:ids.map(i=>UV.getElement(i,[]))});}
}
export function sample(x,y){
  for(const T of tris){const [a,b,c]=T.w;const d=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);
    const l1=((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(y-c[1]))/d,l2=((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(y-c[1]))/d,l3=1-l1-l2;
    if(l1>=-1e-4&&l2>=-1e-4&&l3>=-1e-4){const u=l1*T.uv[0][0]+l2*T.uv[1][0]+l3*T.uv[2][0],v=l1*T.uv[0][1]+l2*T.uv[1][1]+l3*T.uv[2][1];return px(u,v);}}
  return null;
}
if (process.argv[2]==='grid'){
  const xs=[];for(let x=-6.25;x<=5.95;x+=0.1)xs.push(x);
  for(let y=7.75;y>=0;y-=0.2){let s=y.toFixed(1).padStart(4)+' ';for(const x of xs){const p=sample(x,y);s+=p?' .:-=+*#%@'[Math.min(9,Math.floor((p[0]*0.3+p[1]*0.59+p[2]*0.11)/25.6))]:' ';}console.log(s);}
}
export function sampleTri(T,x,y){const [a,b,c]=T.w;const d=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);
 const l1=((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(y-c[1]))/d,l2=((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(y-c[1]))/d,l3=1-l1-l2;
 if(l1<-1e-4||l2<-1e-4||l3<-1e-4) return null;
 return px(l1*T.uv[0][0]+l2*T.uv[1][0]+l3*T.uv[2][0], l1*T.uv[0][1]+l2*T.uv[1][1]+l3*T.uv[2][1]);}
if (process.argv[2]==='over'){
  for (const [x,y] of [[5.4,1],[5.4,2.3],[5.5,3.5],[5.6,5.0],[5.6,6.5],[-6.1,2],[-6.1,6],[-6.0,6.6]]){
    console.log(x,y, tris.map((T,i)=>[i,sampleTri(T,x,y)]).filter(r=>r[1]).map(r=>r[0]+':'+r[1].join(',')).join('  '));
  }
}
if (process.argv[2]==='band'){
  const N=256, x0=-6.25, x1=5.95, row=[];
  for(let i=0;i<N;i++){const x=x0+(x1-x0)*(i+0.5)/N; let acc=null,c=0; for(const y of [6.55,6.6,6.65]){const p=sample(x,y); if(p&&p[0]>120){acc=acc?acc.map((v,k)=>v+p[k]):p.slice();c++;}} row.push(acc?acc.map(v=>v/c):null);}
  // fill gaps by linear interpolation
  for(let i=0;i<N;i++) if(!row[i]){let a=i-1;while(a>=0&&!row[a])a--;let b=i+1;while(b<N&&!row[b])b++;
    const A=a>=0?row[a]:row[b],B=b<N?row[b]:row[a];const t=(b<N&&a>=0)?(i-a)/(b-a):0; row[i]=A.map((v,k)=>v+(B[k]-v)*t);}
  // smooth
  const sm=row.map((_,i)=>{let s=[0,0,0],n=0;for(let d=-6;d<=6;d++){const r=row[Math.min(N-1,Math.max(0,i+d))];s=s.map((v,k)=>v+r[k]);n++;}return s.map(v=>v/n);});
  const H=32,data=Buffer.alloc(N*H*4);
  // texture u=0 at x0 (three -x). row 0 = top
  for(let y=0;y<H;y++)for(let i=0;i<N;i++){const o=(y*N+i)*4;const f=0.86+0.13*(y/(H-1));data[o]=sm[i][0]*f;data[o+1]=sm[i][1]*f;data[o+2]=sm[i][2]*f;data[o+3]=255;}
  fs.writeFileSync(process.argv[3], jpeg.encode({data,width:N,height:H},95).data);
  console.log(sm.filter((_,i)=>i%32==0).map(v=>v.map(x=>x|0).join(',')).join(' '));
}
