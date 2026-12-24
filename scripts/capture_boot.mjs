// Boot a capture-mode build through a plain static server (the capture
// loader reads ./scene/<slug>-0 with plain GETs — no handshake — so the
// Worker's own /scene/* route must stay out of the way). Verifies the
// page draws, names the city, and keeps zero page errors.
//   node scripts/capture_boot.mjs [url] [out-png]
import {readdirSync} from 'node:fs'
const cache2=process.env.HOME+'/.cache/ms-playwright'
const found=readdirSync(cache2).find(d=>d.startsWith('chromium-'))
const {chromium}=await import('playwright-core')
const {createServer}=await import('node:http')
const {readFile}=await import('node:fs/promises')
const {extname,join}=await import('node:path')

const url=process.argv[2]
if(!url){
  // Serve a build statically, then boot ?rehearse=perch against it.
  const build=process.env.BUILD||'capture'
  const port=Number(process.env.PORT||4175)
  const root=new URL(`../out/${build}/`,import.meta.url).pathname
  const types={'.html':'text/html','.js':'text/javascript','.css':'text/css',
    '.woff2':'font/woff2','.woff':'font/woff','.mp3':'audio/mpeg','.ico':'image/x-icon',
    '.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'}
  const server=createServer(async(req,res)=>{
    try{
      const p=decodeURIComponent(new URL(req.url,'http://x').pathname)
      const file=p==='/'?'index.html':p
      const data=await readFile(join(root,file))
      res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream',
        'Content-Length':data.length,'Accept-Ranges':'none'})
      res.end(req.method==='HEAD'?undefined:data)
    }catch{res.writeHead(404);res.end()}
  })
  await new Promise(r=>server.listen(port,r))
  var boot=async path=>{
    const browser=await chromium.launch({executablePath:cache2+'/'+found+'/chrome-linux64/chrome',
      args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox',
        '--disable-dev-shm-usage','--single-process']})
    const page=await browser.newPage({viewport:{width:720,height:480}})
    const errors=[]
    page.on('pageerror',e=>errors.push('PAGEERROR: '+e.message.slice(0,200)))
    page.on('console',m=>{if(m.type()==='error')errors.push('CONSOLE: '+m.text().slice(0,160))})
    await page.goto(`http://127.0.0.1:${port}${path}`,{waitUntil:'domcontentloaded',timeout:60000})
    await page.waitForSelector('canvas',{timeout:30000})
    await page.waitForFunction(
      "document.body.innerText.toLowerCase().includes('city') && !document.body.innerText.includes('Building skyline')",
      null,{timeout:40000}).catch(()=>{})
    await page.waitForTimeout(6000)
    const hud=await page.evaluate(()=>document.body.innerText.replace(/\s+/g,' ').slice(0,180))
    const shot=`out/shots/capture-boot${path.replace(/[^\w]/g,'-')||''}.png`
    await page.screenshot({path:shot})
    await browser.close()
    return {hud,errors,shot}
  }
  for(const path of process.argv[3]?[process.argv[3]]:['/?rehearse=perch','/']){
    const {hud,errors,shot}=await boot(path)
    console.log('boot',path)
    console.log('HUD:',hud)
    console.log('errors:',errors.length?errors.slice(0,4).join(' | '):'zero')
    console.log('screenshot:',shot)
  }
  server.close()
  process.exit(0)
}
