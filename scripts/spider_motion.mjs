// Motion capture: per state, a frame sequence + probe numbers, so the
// motion itself is judged, not a settled still.
//   node scripts/spider_motion.mjs
import {mkdirSync,writeFileSync,readdirSync,existsSync} from 'node:fs'
import {chromium} from 'playwright-core'
import {execSync} from 'node:child_process'

const cache2=process.env.HOME+'/.cache/ms-playwright'
const found=existsSync(cache2)?readdirSync(cache2).find(d=>d.startsWith('chromium-')):null
const executablePath=process.env.CHROME??(found?cache2+'/'+found+'/chrome-linux64/chrome':null)
mkdirSync('out/motion',{recursive:true})
const browser=await chromium.launch({executablePath,
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']})
const page=await browser.newPage({viewport:{width:720,height:520}})
page.on('pageerror',e=>console.log('PAGE ERROR:',e.message))
await page.goto('http://localhost:8123/',{waitUntil:'load'})
await page.waitForFunction('window.__ready&&window.__ready.clips',null,{timeout:45000})
const ready=await page.evaluate('window.__ready')
console.log('ready:',ready.clips.length,'clips, joints',ready.bones)

// Zoom on the player: a close camera through the page's own cam control.
await page.evaluate(`window.__cam&&window.__cam('close')`)
await page.waitForTimeout(400)

const states=['idle','walk','run','stop','jump','swing','wall','landBig','vault','wallRun']
const frames=12, gap=120
const report={}
for(const name of states){
  await page.evaluate(`window.__state('${name}')`)
  const shots=[]
  for(let i=0;i<frames;i++){
    await page.waitForTimeout(gap)
    const probe=await page.evaluate(`window.__probe`)
    const path=`out/motion/${name}-${String(i).padStart(2,'0')}.png`
    await page.screenshot({path})
    shots.push({t:(i+1)*gap,clip:probe.clip,playing:probe.playing,drift:+probe.drift?.toFixed(3)})
  }
  report[name]=shots
  console.log(name.padEnd(8),shots.map(s=>(s.playing||s.clip||'?').slice(0,10)+'@'+s.t).join(' '))
  console.log('   drift:',shots.map(s=>s.drift).join(' '))
}
writeFileSync('out/motion/report.json',JSON.stringify(report,null,1))
// Contact sheets: 12 frames per state in one image, so a whole state is
// one look. 6 cols x 2 rows, each frame 210px wide.
execSync(`python3 - <<'EOF'
from PIL import Image
import os
for name in ['idle','walk','run','stop','jump','swing','wall','landBig','vault','wallRun']:
    tiles=[]
    for i in range(12):
        p=f'out/motion/{name}-{i:02d}.png'
        im=Image.open(p); w=210
        im=im.resize((w,int(im.height*w/im.width)))
        tiles.append(im)
    tw,th=tiles[0].size
    sheet=Image.new('RGB',(tw*6,th*2),(20,20,20))
    for i,im in enumerate(tiles):
        sheet.paste(im,((i%6)*tw,(i//6)*th))
    sheet.save(f'out/motion/sheet-{name}.png')
    print(name,'sheet',sheet.size)
EOF`,{stdio:'inherit'})
await browser.close()
