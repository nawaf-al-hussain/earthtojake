// Facing check: the game's characters face +Z. The camera is put on each
// axis; the face shows on whichever side the model looks toward.
//   node scripts/spider_facing.mjs
import {readdirSync,existsSync,mkdirSync} from 'node:fs'
import {chromium} from 'playwright-core'

const cache2=process.env.HOME+'/.cache/ms-playwright'
const found=existsSync(cache2)?readdirSync(cache2).find(d=>d.startsWith('chromium-')):null
const executablePath=process.env.CHROME??(found?cache2+'/'+found+'/chrome-linux64/chrome':null)
mkdirSync('out/shots',{recursive:true})
const browser=await chromium.launch({executablePath,
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']})
const page=await browser.newPage({viewport:{width:640,height:520}})
page.on('pageerror',e=>console.log('PAGE ERROR:',e.message))
for(const cam of ['z','-z']){
  await page.goto('http://localhost:8123/?cam='+cam+'&bare=1',{waitUntil:'load'})
  await page.waitForFunction('window.__ready&&window.__ready.clips',null,{timeout:45000})
  await page.waitForTimeout(800)
  await page.screenshot({path:`out/shots/spider-facing-${cam==='z'?'plusZ':'minusZ'}.png`})
  console.log('shot from',cam)
}
await browser.close()
