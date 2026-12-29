// A small z-buffer rasteriser over the skinned, tailored figure.
import sharp from 'sharp'
import {Vector3} from 'three'
export function snapshot(m,origin){
  const a=m.actor, g=a.geometry, pos=g.attributes.position, col=g.attributes.pigment, out=new Float32Array(pos.count*3), v=new Vector3()
  m.root.updateMatrixWorld(true); a.skeleton.update()
  for(let i=0;i<pos.count;i++){ v.fromBufferAttribute(pos,i); a.applyBoneTransform(i,v); v.applyMatrix4(a.matrixWorld).sub(origin); out.set([v.x,v.y,v.z],i*3) }
  return {p:out,idx:g.index.array,col:col.array,hip:m.bones.find(b=>b.name==='hip').getWorldPosition(new Vector3()).sub(origin)}
}
export async function raster(s,{yaw,ground,W=260,H=300,span=2.1}){
  const t=yaw*Math.PI/180,c=Math.cos(t),sn=Math.sin(t), img=Buffer.alloc(W*H*3,244), z=new Float32Array(W*H).fill(-1e9)
  const scale=H/span, cx=s.hip.x*c-s.hip.z*sn, cy=ground ? (span<1.6 ? .55 : .88) : s.hip.y
  const proj=i=>{const x=s.p[i*3],y=s.p[i*3+1],zz=s.p[i*3+2];return [W/2+(x*c-zz*sn-cx)*scale, H/2-(y-cy)*scale, x*sn+zz*c]}
  if(ground){const gy=Math.round(H/2+cy*scale); if(gy<H-1)for(let x=0;x<W*3;x++)img[gy*W*3+x]=150}
  for(let k=0;k<s.idx.length;k+=3){
    const [i,j,l]=[s.idx[k],s.idx[k+1],s.idx[k+2]], A=proj(i),B=proj(j),C=proj(l)
    const area=(B[0]-A[0])*(C[1]-A[1])-(B[1]-A[1])*(C[0]-A[0]); if(Math.abs(area)<1e-9)continue
    const ux=B[0]-A[0],uy=-(B[1]-A[1]),uz=B[2]-A[2],vx=C[0]-A[0],vy=-(C[1]-A[1]),vz=C[2]-A[2]
    let nx=(uy*vz-uz*vy),ny=(uz*vx-ux*vz),nz=(ux*vy-uy*vx); nx/=scale;ny/=scale
    nz/=scale*scale; const len=Math.hypot(nx,ny,nz)||1; nx/=len;ny/=len;nz/=len
    const light=.55+.45*Math.abs(nx*-.4+ny*.55+nz*.73)
    const colour=[0,1,2].map(n=>Math.min(255,(col4(s,i,n)*.8+.12)*255*light))
    const x0=Math.max(0,Math.floor(Math.min(A[0],B[0],C[0]))),x1=Math.min(W-1,Math.ceil(Math.max(A[0],B[0],C[0])))
    const y0=Math.max(0,Math.floor(Math.min(A[1],B[1],C[1]))),y1=Math.min(H-1,Math.ceil(Math.max(A[1],B[1],C[1])))
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      const w0=((B[0]-x)*(C[1]-y)-(B[1]-y)*(C[0]-x))/area, w1=((C[0]-x)*(A[1]-y)-(C[1]-y)*(A[0]-x))/area, w2=1-w0-w1
      if(w0<0||w1<0||w2<0)continue
      const d=w0*A[2]+w1*B[2]+w2*C[2], q=y*W+x
      if(d>z[q]){z[q]=d;img.set(colour,q*3)}
    }
  }
  return sharp(img,{raw:{width:W,height:H,channels:3}}).png().toBuffer()
}
const col4=(s,i,n)=>s.col[i*4+n]
// cells: [{label, snap, ground}] — two views each
export async function sheet(cells,path,cols=3,W=240,H=280){
  const rows=Math.ceil(cells.length/cols), parts=[]
  for(const [n,cell] of cells.entries()){
    const x=(n%cols)*(W*2+12), y=Math.floor(n/cols)*(H+22)
    for(const [k,yaw] of [30,90].entries())parts.push({input:await raster(cell.snap,{yaw,ground:cell.ground,W,H}),left:x+k*W,top:y+22})
    parts.push({input:Buffer.from(`<svg width="${W*2}" height="22"><text x="6" y="16" font-family="sans-serif" font-size="15" fill="#111">${cell.label}</text></svg>`),left:x,top:y})
  }
  await sharp({create:{width:cols*(W*2+12),height:rows*(H+22),channels:3,background:'#fff'}}).composite(parts).png().toFile(path)
}
