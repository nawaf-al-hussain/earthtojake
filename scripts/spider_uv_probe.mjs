// UV probe: reads the packed suit's TEXCOORD_0 statistics in the browser.
import {readdirSync,existsSync} from 'node:fs'
import {chromium} from 'playwright-core'

const cache2=process.env.HOME+'/.cache/ms-playwright'
const found=existsSync(cache2)?readdirSync(cache2).find(d=>d.startsWith('chromium-')):null
const executablePath=process.env.CHROME??(found?cache2+'/'+found+'/chrome-linux64/chrome':null)
const browser=await chromium.launch({executablePath,
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']})
const page=await browser.newPage()
page.on('pageerror',e=>console.log('PAGE ERROR:',e.message))
await page.goto('http://localhost:8123/?bare=1',{waitUntil:'load'})
await page.waitForFunction('window.__ready&&window.__ready.clips',null,{timeout:45000})
const stats=await page.evaluate(()=>{
  const mesh=asset.scene.getObjectByProperty('isSkinnedMesh',true)
  const g=mesh.geometry
  const uv=g.getAttribute('uv')
  let min=[9,9],max=[-9,-9],zeros=0
  for(let i=0;i<uv.count;i++){
    const x=uv.getX(i),y=uv.getY(i)
    min=[Math.min(min[0],x),Math.min(min[1],y)]
    max=[Math.max(max[0],x),Math.max(max[1],y)]
    if(Math.abs(x)<1e-4&&Math.abs(y)<1e-4)zeros++
  }
  const groups=g.groups.map(gr=>({start:gr.start,count:gr.count}))
  return {count:uv.count,min,max,zeros,groups,
    position:g.getAttribute('position').count,
    first:uv.count?[[uv.getX(0),uv.getY(0)],[uv.getX(1),uv.getY(1)]]:null}
})
console.log(JSON.stringify(stats))
await browser.close()
