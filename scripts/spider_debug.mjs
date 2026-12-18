// Shader debug shots: what the suit material actually receives.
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
for(const [tag,url] of [
  ['dye','http://localhost:8123/?cam=z&bare=1&debug=dye'],
  ['normal','http://localhost:8123/?cam=z&bare=1&debug=normal'],
  ['uv','http://localhost:8123/?cam=z&bare=1&debug=uv']]){
  await page.goto(url,{waitUntil:'load'})
  await page.waitForFunction('window.__ready&&window.__ready.clips',null,{timeout:45000})
  await page.waitForTimeout(700)
  await page.screenshot({path:`out/shots/spider-debug-${tag}.png`})
  console.log('shot',tag)
}
await browser.close()
