// Headless verification of the Spider-Man animation preview: the model,
// texture, skeleton and the state machine itself, driven in Chromium through
// the page's own probes (window.__ready, __probe, __state).
//   node scripts/spider_shot.mjs            # every state, screenshots + facts
//   CHROME=/path/to/chromium node ...       # a browser of one's own
import {readdirSync,existsSync,mkdirSync} from 'node:fs'
import {chromium} from 'playwright-core'

const cache=new URL('../node_modules/playwright-core/.local-browsers',import.meta.url).pathname
const cache2=process.env.HOME+'/.cache/ms-playwright'
const found=existsSync(cache2)?readdirSync(cache2).find(d=>d.startsWith('chromium-')):null
const executablePath=process.env.CHROME
  ??(found?cache2+'/'+found+'/chrome-linux64/chrome':null)
  ??(existsSync(cache)?cache+'/'+readdirSync(cache).find(d=>d.startsWith('chromium-'))+'/chrome-linux/chrome':null)
if(!executablePath)throw Error('No Chromium: npx playwright install chromium, or set CHROME')

mkdirSync('out/shots',{recursive:true})
const browser=await chromium.launch({executablePath,
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']})
const page=await browser.newPage({viewport:{width:900,height:640}})
page.on('pageerror',e=>console.log('PAGE ERROR:',e.message))
page.on('console',m=>{if(m.type()==='error')console.log('CONSOLE:',m.text())})
page.on('requestfailed',r=>console.log('FAILED:',r.url()))
page.on('response',r=>{if(r.status()>=400)console.log('HTTP',r.status(),r.url())})

await page.goto('http://localhost:8123/',{waitUntil:'load'})
try{
  await page.waitForFunction('window.__ready&&window.__ready.clips',null,{timeout:45000})
}catch{
  const ready=await page.evaluate('window.__ready')
  throw Error('preview never became ready: '+JSON.stringify(ready))
}
const ready=await page.evaluate('window.__ready')
console.log('ready:',ready.clips.length,'clips, texture',ready.texture,', joints',ready.bones)

// Every state: feed the machine, let the pose settle, read what it plays.
const states=['idle','walk','run','stop','crouch','jump','crest','fall','dive',
  'landSmall','landBig','vault','swing','swingOut','wall','wallRun','wallDown','zip']
const results={}
for(const name of states){
  await page.evaluate(`window.__state('${name}')`)
  await page.waitForTimeout(name==='idle'?700:1200)
  const probe=await page.evaluate('window.__probe')
  results[name]={state:probe.state,clip:probe.clip,playing:probe.playing,drift:probe.drift}
  console.log(name.padEnd(10),'state',String(probe.state).padEnd(10),
    'clip',String(probe.playing).padEnd(22),'drift',probe.drift.toFixed(3)+'m')
  await page.screenshot({path:`out/shots/spider-${name}.png`})
}
// The manual clip path: a one-shot held, a loop restarted by hand.
await page.evaluate(`window.__state('swing_quit')`)
await page.waitForTimeout(1900)
const held=await page.evaluate('window.__probe')
console.log('one-shot swing_quit after its end: playing',held.playing,'(held clamp expected)')
await page.screenshot({path:'out/shots/spider-oneshot-end.png'})
await page.evaluate(`window.__state('run')`)
await page.waitForTimeout(400)
const drifting=Math.max(...states.map(s=>results[s].drift))
console.log('max root drift across states:',drifting.toFixed(3),'m',drifting>.35?'— FAIL':'— ok')
console.log('screenshots in out/shots/spider-*.png')
await browser.close()
