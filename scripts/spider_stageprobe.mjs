// Stage probe: hook the renderer to reach the live scene, then sample the
// shadow rig's motion, the uniforms clock and the transferred pose.
const {readdirSync}=await import('node:fs')
const cache2=process.env.HOME+'/.cache/ms-playwright'
const found=readdirSync(cache2).find(d=>d.startsWith('chromium-'))
const {chromium}=await import('playwright-core')
const browser=await chromium.launch({executablePath:cache2+'/'+found+'/chrome-linux64/chrome',
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']})
const page=await browser.newPage({viewport:{width:720,height:520}})
page.on('pageerror',e=>console.log('PAGEERROR:',e.message.slice(0,300)))
await page.goto('http://localhost:8123/',{waitUntil:'load'})
await page.waitForFunction('window.__ready&&!window.__ready.error&&window.__renderer',null,{timeout:45000})
await page.evaluate(()=>{
  const r=window.__renderer
  const orig=r.render.bind(r)
  r.render=(s,c)=>{window.__scene=s;orig(s,c)}
})
await page.waitForFunction('window.__scene',null,{timeout:10000})
await page.evaluate('window.__state("walk")')
const samples=await page.evaluate(async()=>{
  const wait=ms=>new Promise(r=>setTimeout(r,ms))
  const scene=window.__scene
  const shadow=scene.getObjectByName('swing shadow')
  const spiderRoot=scene.children.find(o=>o.name==='Spider-Man')||
    scene.getObjectByProperty('name','Spider-Man')
  const out=[]
  for(let i=0;i<8;i++){
    await wait(150)
    const s={i}
    if(shadow){
      const hip=shadow.getObjectByName('hip')
      const upleg=shadow.getObjectByName('upperleg_l')
      s.shadowHip=hip?hip.getWorldPosition(new (hip.position.constructor)()).toArray().map(v=>+v.toFixed(3)):null
      s.shadowThighQ=upleg?[+upleg.quaternion.x.toFixed(3),+upleg.quaternion.y.toFixed(3),
        +upleg.quaternion.z.toFixed(3),+upleg.quaternion.w.toFixed(3)]:null
    }else s.shadow='MISSING'
    const pelvis=spiderRoot&&spiderRoot.getObjectByName('Bip001_Pelvis')
    s.pelvisQ=pelvis?[+pelvis.quaternion.x.toFixed(3),+pelvis.quaternion.y.toFixed(3),
      +pelvis.quaternion.z.toFixed(3),+pelvis.quaternion.w.toFixed(3)]:null
    out.push(s)
  }
  return out
})
for(const s of samples)console.log(JSON.stringify(s))
// The uniforms: find the movement rig's time uniform through the bridge's
// materials on the spider mesh.
console.log('time uniform:',await page.evaluate(()=>{
  const scene=window.__scene
  let found=null
  scene.traverse(o=>{
    const m=o.material
    for(const u of [m&&(m.uniforms||{} )].flat()){
      if(u&&u.time&&typeof u.time.value==='number')found=u.time.value
    }
  })
  return found
}))
await browser.close()
