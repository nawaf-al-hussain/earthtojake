// The player's name, set from the pause menu: the same field, the same
// rules and the same words as on the leaderboard, and a change that
// reaches whoever follows the player.
import test from 'node:test'
import assert from 'node:assert/strict'
import {register} from 'node:module'
import {race} from '../worker/race.js'
import {check,reasons,longest,tidy} from '../src/game/routes/names.js'
import {typing,refusal,spun,wheel,tidied} from '../src/game/routes/entry.js'
import {leaderboard,player,follow,named} from '../src/game/routes/board.js'
import {database} from './d1.mjs'

// The panel imports its own style sheet, which Node does not read.
register('data:text/javascript,export async function load(u,c,n){return u.endsWith(".css")?{format:"module",source:"",shortCircuit:true}:n(u,c)}')
const {markup,said,usernameSection}=await import('../src/game/routes/username.js')

// A browser's storage, and the Worker's own handler behind fetch: with a
// database, or as a site with no board.
function site(board=true){
  const stored=new Map()
  globalThis.localStorage={getItem:k=>stored.get(k)??null,setItem:(k,v)=>stored.set(k,String(v))}
  const {db,sql}=database()
  const env=board?{PLAY:db}:{}
  const net={now:Date.UTC(2026,11,12,12),down:false,calls:[]}
  globalThis.fetch=async(path,init={})=>{
    net.calls.push(path)
    if(net.down)throw new TypeError('Failed to fetch')
    net.now+=30000
    const headers={...init.headers}
    if(init.body)Object.assign(headers,{Origin:'https://example.com','Content-Length':String(Buffer.byteLength(init.body))})
    return race(new Request('https://example.com'+path,{...init,headers}),env,net.now)
  }
  return {net,sql,stored}
}

test('the name field is one field wherever a name is asked for',()=>{
  assert.match(typing,new RegExp('maxlength="'+longest+'"'))
  // The Character panel's name field is that field.
  assert.ok(markup().includes('<input name="name" '+typing+' '))
  // Tidied as it is typed, by the board's own rule.
  const heard=[]
  const input={value:'',addEventListener:(type,f)=>heard.push([type,f])}
  let told=0
  tidied(input,()=>told++)
  input.value='  Zoë  <b>'
  heard[0][1]()
  assert.equal(heard[0][0],'input')
  assert.equal(input.value,tidy('  Zoë  <b>'))
  assert.equal(told,1)
})

test('a name the board did not take is refused in the board\'s words',()=>{
  for(const reason of Object.keys(reasons))assert.equal(refusal({error:'name',reason}),reasons[reason])
  assert.equal(refusal({error:'name'}),reasons.blocked)
  assert.equal(refusal({error:'name',reason:'unheard of'}),reasons.blocked)
  assert.match(refusal({error:'busy'}),/moment/)
  assert.match(refusal({error:'offline'}),/reach the leaderboard/)
  // The name's section says the same, and names the player when it is taken.
  assert.equal(said({error:'name',reason:'short'}),reasons.short)
  assert.equal(said({error:'offline'}),refusal({error:'offline'}))
  assert.equal(said({name:'Swift Heron'}),'Saved. You are Swift Heron.')
})

test('a gamepad turns the letter under the caret through the wheel',()=>{
  assert.equal(spun('Rook',0,1),'Sook')
  assert.equal(spun('Rook',0,-1),'Qook')
  assert.equal(spun('Aook',0,-1),'-ook')
  // Past the end of the name the wheel starts from no letter.
  assert.equal(spun('Rook',4,1),'Rook_')
  assert.equal(spun('Rook',4,-1),'Rook9')
  // A name the field came with gives way to the first turn.
  assert.equal(spun('Swift Heron',0,1,true),'T')
  // Never an empty name, and nothing the board's tidying would remove.
  assert.equal(spun('A',0,wheel.indexOf(' ')),'A')
  for(let step=-wheel.length;step<=wheel.length;step++){
    const text=spun('Rook',2,step)
    assert.equal(text,tidy(text))
  }
})

test('a first name from the menu is checked by the board and kept under a new key',async()=>{
  const {sql}=site()
  const board=leaderboard()
  let told=0
  const stop=follow(()=>told++)
  assert.equal(player(),null)
  // Refused as any name is: by the rules, and by the owner's list.
  sql.exec("INSERT INTO race_bans (entry) VALUES ('mallory')")
  assert.deepEqual(await board.rename('M4llory'),{error:'name',reason:'blocked'})
  assert.deepEqual(await board.rename('Admin'),{error:'name',reason:'blocked'})
  assert.equal((await board.rename('ab')).error,'name')
  assert.equal(player(),null)
  assert.equal(told,0)
  // Taken: kept on this device with a key, and whoever follows is told.
  assert.deepEqual(await board.rename('  swift   heron '),{name:'swift heron'})
  const first=player()
  assert.equal(first.name,'swift heron')
  assert.match(first.id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.equal(board.name,'swift heron')
  assert.equal(told,1)
  // A change keeps the key.
  assert.deepEqual(await board.rename('Rook'),{name:'Rook'})
  assert.deepEqual(player(),{id:first.id,name:'Rook'})
  assert.equal(told,2)
  // Another board on the page reads the same player.
  assert.equal(leaderboard().name,'Rook')
  // Out of reach: nothing changes, and no one is told.
  globalThis.fetch=async()=>{throw new TypeError('Failed to fetch')}
  assert.equal((await board.rename('Wren')).error,'offline')
  assert.equal(player().name,'Rook')
  assert.equal(told,2)
  // No longer following.
  stop()
  site()
  named('Heron')
  assert.equal(told,2)
})

test('on a site with no board a name is kept on the device, by the rules checked here',async()=>{
  site(false)
  const board=leaderboard()
  let told=0
  const stop=follow(()=>told++)
  assert.equal((await board.rename('ab')).error,'name')
  // A reserved name is the board's to grant: with no board, no one has it.
  assert.deepEqual(await board.rename('Admin'),{error:'name',reason:'blocked'})
  assert.equal(player(),null)
  assert.deepEqual(await board.rename(' Sky  Heron'),{name:'Sky Heron'})
  assert.deepEqual(check(player().name),{name:'Sky Heron'})
  assert.equal(told,1)
  stop()
})

// As much of a page as the panel touches.
function page(){
  const element=(more={})=>{
    const heard={},classes=new Set()
    return Object.assign({value:'',textContent:'',heard,classes,
      addEventListener:(type,f)=>{heard[type]=f},
      classList:{toggle:(c,on)=>on?classes.add(c):classes.delete(c),add:c=>classes.add(c),remove:c=>classes.delete(c)},
      focus(){document.activeElement=this},select(){},setSelectionRange(a,b){this.range=[a,b]},scrollIntoView(){},
      click(){this.heard.click?.({target:this})},closest:()=>null,setAttribute(){},contains:e=>parts.includes(e)},more)
  }
  const form=element(),field=element(),keep=element(),say=element(),elsewhere=element()
  const parts=[form,field,keep,say]
  const node=element({querySelector:s=>({form,input:field,'.keep':keep,'.say':say})[s]})
  node.click=()=>{}
  keep.click=()=>form.heard.submit({preventDefault(){}})
  const document=globalThis.document={activeElement:null,createElement:()=>node}
  return {node,form,field,keep,say,elsewhere,document}
}
const answered=async()=>{for(let i=0;i<12;i++)await new Promise(resolve=>setTimeout(resolve,2))}

test('the name\'s section of the Character panel saves the name through the board, and says what the board says',async()=>{
  const {field,say,form,keep,node,elsewhere,document}=page()
  const asked=[]
  let answers=[]
  const board={name:'',rename:async name=>{
    asked.push(name)
    const reply=answers.shift()
    if(reply.name)board.name=reply.name
    return reply
  }}
  const panel=usernameSection({board,wait:0})
  assert.equal(panel.node,node)
  // With no name yet, one to start from, ready to type over; the panel
  // keeps the focus where it puts it, so no keyboard rises by itself.
  elsewhere.focus()
  panel.fill()
  assert.deepEqual(check(field.value),{name:field.value})
  assert.equal(document.activeElement,elsewhere)
  const submit=()=>form.heard.submit({preventDefault(){}})
  // A name the rules refuse never reaches the board.
  field.value='ab'
  submit()
  assert.equal(say.textContent,reasons.short)
  assert.ok(say.classes.has('bad'))
  assert.deepEqual(asked,[])
  // One the board refuses: its reason, and the field again.
  field.value='Mallory'
  answers=[{error:'name',reason:'blocked'}]
  submit()
  assert.equal(say.textContent,'Saving…')
  assert.ok(node.classes.has('busy'))
  // A second press while it saves asks nothing more.
  submit()
  await answered()
  assert.deepEqual(asked,['Mallory'])
  assert.equal(say.textContent,reasons.blocked)
  assert.equal(node.classes.has('busy'),false)
  assert.equal(document.activeElement,field)
  // The board asks for a moment: asked again, then taken as the board spells it.
  field.value='  swift   heron '
  answers=[{error:'busy'},{error:'busy'},{name:'Swift Heron'}]
  submit()
  await answered()
  assert.deepEqual(asked.slice(1),['swift heron','swift heron','swift heron'])
  assert.equal(say.textContent,'Saved. You are Swift Heron.')
  assert.equal(say.classes.has('bad'),false)
  assert.equal(field.value,'Swift Heron')
  assert.equal(document.activeElement,keep)
  // The same name again is not sent again.
  submit()
  await answered()
  assert.equal(asked.length,4)
  // It gives up asking a board that keeps asking for a moment.
  field.value='Rook'
  answers=[{error:'busy'},{error:'busy'},{error:'busy'},{error:'busy'}]
  submit()
  await answered()
  assert.equal(asked.length,8)
  assert.match(say.textContent,/moment/)
  // Out of reach.
  answers=[{error:'offline'}]
  submit()
  await answered()
  assert.match(say.textContent,/reach the leaderboard/)
  // Opened again: the name it holds, and nothing said.
  panel.fill()
  assert.equal(field.value,'Swift Heron')
  assert.equal(say.textContent,'')
  // A gamepad: into the field on its first letter; up turns the letter,
  // right moves on, a press goes to Save, and a press there saves.
  panel.fill()
  panel.enter()
  assert.equal(document.activeElement,field)
  assert.deepEqual(field.range,[0,1])
  panel.navigate(-2)
  assert.equal(field.value,'T')
  panel.navigate(1)
  assert.equal(field.value,'TA')
  assert.deepEqual(field.range,[1,2])
  panel.navigate(2)
  assert.equal(field.value,'T-')
  panel.navigate(-2)
  panel.navigate(-2)
  assert.equal(field.value,'TB')
  panel.navigate(1)
  panel.navigate(-2)
  assert.equal(field.value,'TBB')
  panel.navigate(0)
  assert.equal(document.activeElement,keep)
  answers=[{name:'TBB'}]
  panel.navigate(0)
  await answered()
  assert.equal(asked.at(-1),'TBB')
  assert.equal(board.name,'TBB')
  // Saved, the focus stays on Save. Left from Save is the field, on its
  // first letter; any other way out of the section is the panel's (false).
  assert.equal(document.activeElement,keep)
  assert.equal(panel.navigate(-2),false)
  assert.equal(panel.navigate(2),false)
  assert.equal(panel.navigate(1),false)
  panel.navigate(-1)
  assert.equal(document.activeElement,field)
  assert.deepEqual(field.range,[0,1])
  assert.equal(panel.navigate(-1),false)
  elsewhere.focus()
  assert.equal(panel.navigate(0),false)
})
