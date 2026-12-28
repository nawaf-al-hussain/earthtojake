// Live probe: the menu opens, the Print page shows the hour and the rain
// rows, the Rain switch flips and the kept state lands. No committed file.
const {readdirSync}=await import('node:fs')
const cache2=process.env.HOME+'/.cache/ms-playwright'
const found=readdirSync(cache2).find(d=>d.startsWith('chromium-'))
const {chromium}=await import('playwright-core')
const url=process.argv[2]||'https://swing.ghostcity-mp.workers.dev/'
const browser=await chromium.launch({executablePath:cache2+'/'+found+'/chrome-linux64/chrome',
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--no-sandbox',
    '--disable-dev-shm-usage','--single-process']})
const page=await browser.newPage({viewport:{width:720,height:480}})
let errors=[]
page.on('pageerror',e=>errors.push('PAGEERROR: '+e.message.slice(0,200)))
page.on('console',m=>{if(m.type()==='error')errors.push('CONSOLE: '+m.text.slice(0,150))})
await page.goto(url,{waitUntil:'load',timeout:60000})
await page.waitForSelector('canvas',{timeout:30000})
await page.waitForFunction(`!document.body.innerText.includes('Building skyline')`,null,{timeout:40000}).catch(()=>{})
await page.waitForTimeout(4000)
// focus the game, then open the pause menu, then the Print page
await page.click('canvas')
await page.waitForTimeout(600)
await page.keyboard.press('Escape')
await page.waitForTimeout(1500)
const tiles=await page.evaluate(()=>[...document.querySelectorAll('[data-panel]')].map(b=>({at:b.dataset.panel,hidden:b.hidden})))
console.log('tiles:',JSON.stringify(tiles))
const printTile=await page.$('[data-panel="print"]:not([hidden])')??await page.$('[data-panel="print"]')
if(!printTile){console.log('PRINT TILE: not found on the main page');}else{
  await printTile.click()
  await page.waitForTimeout(1200)
  const rows=await page.evaluate(()=>{
    const acts=[...document.querySelectorAll('[data-act]')].map(b=>b.dataset.act)
    const hourRow=document.querySelector('[data-act="hour"]'),rainRow=document.querySelector('[data-act="rain"]')
    return {acts,hour:hourRow?.textContent,rain:rainRow?.textContent,
      hourPressed:hourRow?.getAttribute('aria-pressed'),rainPressed:rainRow?.getAttribute('aria-pressed'),
      kept:localStorage.getItem('swing-print')}
  })
  console.log('rows:',rows.acts.join(','))
  console.log('hour row:',rows.hour,'pressed:',rows.hourPressed)
  console.log('rain row:',rows.rain,'pressed:',rows.rainPressed)
  // flip the rain on, then the hour on, read the kept state
  await page.click('[data-act="rain"]'); await page.waitForTimeout(300)
  await page.click('[data-act="hour"]'); await page.waitForTimeout(300)
  const kept=await page.evaluate(()=>localStorage.getItem('swing-print'))
  const st=JSON.parse(kept)
  console.log('kept rain:',st.rain,'kept hour:',st.hour,'— all others default?',
    Object.keys(st).length===24)
  // put them back off for a clean rider state, then leave
  await page.click('[data-act="rain"]'); await page.click('[data-act="hour"]')
  await page.waitForTimeout(300)
  const back=await page.evaluate(()=>localStorage.getItem('swing-print'))
  console.log('restored rain/hour:',JSON.parse(back).rain,JSON.parse(back).hour)
}
console.log('errors:',errors.length?errors.join(' | '):'zero')
await browser.close()
