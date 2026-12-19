// Game probe: the real edge build, the real spawn, real input. Sample the
// spider's bones and the bridge shadow at idle and while walking.
const {readdirSync}=await import('node:fs')
const cache2=process.env.HOME+'/.cache/ms-playwright'
const found=readdirSync(cache2).find(d=>d.startsWith('chromium-'))
const {chromium}=await import('playwright-core')
const browser=await chromium.launch({executablePath:cache2+'/'+found+'/chrome-linux64/chrome',
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']})
const page=await browser.newPage({viewport:{width:900,height:640}})
page.on('pageerror',e=>console.log('PAGEERROR:',e.message.slice(0,240)))
await page.goto('http://localhost:8124/',{waitUntil:'load'})
await page.waitForFunction('document.querySelector("canvas")&&document.querySelector("canvas").width>100',null,{timeout:60000})
await page.waitForTimeout(9000) // scene build + spider spawn
const hooked=await page.evaluate(()=>{
  const c=document.querySelector('canvas')
  const r=c&&(c.__renderer||null)
  return typeof r
})
console.log('canvas.__renderer:',hooked)
await page.evaluate(()=>{
  const c=document.querySelector('canvas')
  // three.js keeps no backref on the canvas; hook via requestAnimationFrame
  // is not enough — find the renderer through the scene's onBeforeRender…
  // Instead: patch WebGLRenderer globally is too late. Use the debug hook:
  window.__sceneProbe=null
})
// The game exposes nothing, so reach the renderer the honest way: three's
// renderer sets canvas.__three_renderer? Not reliably. Patch via the
// console-visible THREE devtools hook is absent — probe the DOM instead.
console.log('have window.__scene:',await page.evaluate('typeof window.__scene'))
await browser.close()
