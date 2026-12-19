// The pause menu's card: Restart, the Leaderboard, a place for the panel
// the game offers and the Course Builder side by side, the settings from one list as
// round switches, and no list of controls.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { markup, SETTINGS, setting, offered } from '../src/game/input/menu.js'

const css = readFileSync(new URL('../src/game/input/controls.css',import.meta.url),'utf8')
const everything = {pulse:true, fullscreen:true}
const html = markup({signup:true, state:{sound:true, night:false, quality:'auto', assist:true, haptics:true}, device:everything, mode:'touch'})
// The buttons in the order they come, which is the order focus takes.
const order = text => [...text.matchAll(/<button\b([^>]*)>/g)].map(([,attrs])=>
  attrs.match(/data-do="([^"]+)"/)?.[1] || attrs.match(/class="([^"]+)"/)?.[1])
const between = (text, from, to) => text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from)))

test('the card reads: Resume, the actions, the settings, then Get Updates',()=>{
  assert.deepEqual(order(html),['resume','reset','board','entry','maker','leaveCourse','ownCourse',...SETTINGS.map(s=>s.do)])
  const at = needle => html.indexOf(needle)
  assert(at('<header>') < at('class="actions"'))
  assert(at('class="actions"') < at('class="settings"'))
  assert(at('class="settings"') < at('class="news"'))
  assert(at('class="news"') < at('class="credit"'))
  // Restart and the Leaderboard are alike, with their keys.
  const actions = between(html,'class="actions"','class="settings"')
  assert.match(actions,/data-do="reset"[^>]*aria-keyshortcuts="R"[\s\S]*<span>Restart<\/span><kbd>R<\/kbd>/)
  assert.match(actions,/data-do="board"[^>]*aria-keyshortcuts="Tab"[\s\S]*<span>Leaderboard<\/span><kbd>Tab<\/kbd>/)
  // The Course Builder stands with them, last, its mark a few bricks.
  const first = between(html,'class="actions"','class="actions make"')
  assert.match(first,/<button class="entry"[\s\S]*data-do="maker" type="button">\s*<svg aria-hidden="true" viewBox="0 0 24 24"><path d="m1\.8 13\.9[^"]*"\/><\/svg><span>Course Builder<\/span>\s*<\/button>\s*<\/div>/)
  // Under them, a row hidden until a linked course gives a way out.
  const make = between(html,'class="actions make"','class="settings"')
  assert(!make.includes('data-do="maker"'))
  assert.match(make,/<button data-do="leaveCourse" type="button" hidden>/)
  assert.match(css,/^\.ink-controls \.actions\.make:not\(:has\(>:not\(\[hidden\]\)\)\) \{display:none\}$/m)
  // On a course they published, its author finds its page here.
  assert.match(make,/<button data-do="ownCourse" type="button" hidden>[\s\S]*<span>Your course<\/span>/)
  // Without SIGNUP=on there is no room for the form.
  assert(!markup({signup:false}).includes('class="news"'))
})

test('each setting is a labelled switch that shows its state',()=>{
  for (const entry of SETTINGS) {
    for (const state of [{sound:true, night:true, quality:'high', assist:true, haptics:true, fullscreen:true},
      {sound:false, night:false, quality:'low', assist:false, haptics:false, fullscreen:false}]) {
      const button = setting(entry,state,everything)
      const look = entry.show(state)
      assert.match(button,new RegExp('^<button data-do="'+entry.do+'" type="button"'),entry.do)
      assert.match(button,/aria-label="[^"]+"/,entry.do+' has no label')
      assert.match(button,new RegExp('<span>'+entry.name+'</span><b>'+look.value+'</b>'),entry.do)
      assert(look.icon && button.includes('<svg'),entry.do+' has no mark')
      if ('on' in look) assert(button.includes('aria-pressed="'+look.on+'"'),entry.do)
      // A switch says On or Off, and a choice what it is set to.
      if (!entry.choice) assert.equal(look.value,look.on?'On':'Off',entry.do)
    }
  }
  const pick = name => SETTINGS.find(s=>s.do === name)
  assert.equal(pick('toggleNight').show({night:true}).value,'Dusk')
  assert.equal(pick('toggleNight').show({night:false}).value,'Sunset')
  assert.deepEqual(['auto','high','low'].map(quality=>pick('quality').show({quality}).value),['Auto','High','Low'])
  assert(!('on' in pick('quality').show({quality:'auto'})),'Graphics is a choice, not a switch')
  assert.match(setting(pick('quality'),{quality:'low'}),/aria-label="Graphics: Low"/)
  assert.match(setting(pick('toggleAssist'),{assist:true}),/aria-pressed="true" aria-label="Auto camera, follows you"/)
})

test('a setting is one entry in the list',()=>{
  const entry = {do:'toggleTest', name:'Test', show:s=>s.test?{on:true,value:'On',icon:'sound'}:{on:false,value:'Off',icon:'muted'}}
  SETTINGS.push(entry)
  try {
    const card = markup({state:{test:true}})
    assert.match(between(card,'class="settings"','class="credit"'),/<button data-do="toggleTest" type="button" class="switch" aria-pressed="true" aria-label="Test">/)
    // Shown to one kind of player: one more field.
    entry.only = ['controller']
    assert.match(markup({state:{}, mode:'keys'}),/data-do="toggleTest"[^>]* hidden>/)
    assert.doesNotMatch(markup({state:{}, mode:'controller'}),/data-do="toggleTest"[^>]* hidden>/)
  } finally { SETTINGS.pop() }
})

test('each setting shows only to the players it is for, where the device can do it',()=>{
  const pick = name => SETTINGS.find(s=>s.do === name)
  const assist = pick('toggleAssist'), vibrate = pick('toggleHaptics'), full = pick('fullscreen')
  // The camera assist is for everyone.
  assert.deepEqual(['touch','keys','controller'].map(mode=>offered(assist,mode,everything)),[true,true,true])
  // Vibration: on a phone that can vibrate, or with a pad that can rumble; never for the keyboard.
  assert.equal(offered(vibrate,'touch',{pulse:true}),true)
  assert.equal(offered(vibrate,'touch',{pulse:false, rumble:true}),false,'A phone without navigator.vibrate')
  assert.equal(offered(vibrate,'controller',{rumble:true}),true)
  assert.equal(offered(vibrate,'controller',{pulse:true, rumble:false}),false,'A pad that cannot rumble')
  assert.equal(offered(vibrate,'keys',{pulse:true, rumble:true}),false)
  // Fullscreen for the keyboard and a gamepad where the browser has it;
  // never on a touch screen, which needs none.
  for (const mode of ['keys','controller']) {
    assert.equal(offered(full,mode,{fullscreen:true}),true)
    assert.equal(offered(full,mode,{fullscreen:false}),false)
  }
  assert.equal(offered(full,'touch',{fullscreen:true}),false)
  // Multiplayer is not a switch here: the count of players opens its panel.
  assert(!SETTINGS.some(s=>/multiplayer/i.test(s.do+s.name)))
  // One Sound switch for the effects and the music.
  assert.deepEqual(SETTINGS.filter(s=>/sound|music|effects/i.test(s.do)).map(s=>s.do),['toggleSound'])
  // What each player is offered with everything the device can do. Spider
  // (docs/spidey/) has no only/able: every player sees it.
  const shown = (mode, device) => SETTINGS.filter(s=>offered(s,mode,device)).map(s=>s.name)
  assert.deepEqual(shown('touch',everything),['Sound','Sky','Graphics','Auto cam','Vibrate','Spider'])
  assert.deepEqual(shown('touch',{pulse:false, fullscreen:true}),['Sound','Sky','Graphics','Auto cam','Spider'])
  assert.deepEqual(shown('keys',{...everything, rumble:true}),['Sound','Sky','Graphics','Auto cam','Fullscreen','Spider'])
  assert.deepEqual(shown('controller',{...everything, rumble:true}),['Sound','Sky','Graphics','Auto cam','Vibrate','Fullscreen','Spider'])
  assert.deepEqual(shown('controller',{...everything, rumble:false}),['Sound','Sky','Graphics','Auto cam','Fullscreen','Spider'])
  // The card starts as the first player sees it.
  const hidden = (card, name) => new RegExp('data-do="'+name+'"[^>]* hidden>').test(card)
  const keys = markup({state:{}, device:everything, mode:'keys'})
  assert(!hidden(keys,'toggleAssist') && hidden(keys,'toggleHaptics') && !hidden(keys,'fullscreen'))
  const thumbs = markup({state:{}, device:everything, mode:'touch'})
  assert(!hidden(thumbs,'toggleAssist') && !hidden(thumbs,'toggleHaptics') && hidden(thumbs,'fullscreen'))
  const iphone = markup({state:{}, device:{pulse:false, fullscreen:false}, mode:'touch'})
  assert(!hidden(iphone,'toggleAssist') && hidden(iphone,'toggleHaptics') && hidden(iphone,'fullscreen'))
})

test('a panel the game offers has one place, hidden until offered',()=>{
  // The third action: its name and swatch come from the game (overlay.js
  // offer). The name is in that panel, with no button of its own.
  const actions = between(html,'class="actions"','class="settings"')
  assert.match(actions,/<button class="entry" type="button" hidden><i class="swatch"><\/i><span><\/span><\/button>/)
  assert(!html.includes('class="named"'))
})

test('four actions sit in two rows of two, and in one row on a short wide screen',()=>{
  const rule = (text, selector) => text.match(new RegExp(selector.replace(/[.[\]="()]/g,'\\$&')+' \\{([^}]+)\\}'))?.[1]
  assert.match(rule(css,'.ink-controls .actions[data-n="4"]'),/flex-wrap:wrap/)
  // Half the row each, less the gap between them.
  assert.match(rule(css,'.ink-controls .actions[data-n="4"] button'),/flex:1 1 calc\(50% - \d+px\)/)
  // A phone on its side has no height for a second row.
  const short = css.slice(css.indexOf('@media (max-height:575px) and (min-width:540px)'))
  assert.match(rule(short,'.ink-controls .actions[data-n="4"]'),/flex-wrap:nowrap/)
})

test('the settings are round: a disc as wide as it is tall, at least 44 pixels',()=>{
  const disc = css.match(/\.ink-controls \.settings svg \{([^}]+)\}/)[1]
  const size = name => Number(disc.match(new RegExp('(?:^|;|\\s)'+name+':(\\d+)px'))?.[1])
  assert.equal(size('width'),size('height'))
  assert(size('width') >= 44)
  assert.match(disc,/border-radius:50%/)
  // Nothing narrower or shorter overrides it at any size.
  assert.equal([...css.matchAll(/\.settings[^{]*svg \{[^}]*(?:width|height):/g)].length,1)
})

test('the menu lists no controls: they are on the strip at the start',()=>{
  for (const gone of ['class="guide"','class="more"','More controls','<dl','Move into walls'])
    assert(!html.includes(gone),gone)
  assert.doesNotMatch(css,/\.ink-controls \.(guide|extra|more)\b/)
})

test('the credit ends the card: four quiet links, two to a row, each a mark and a short name',()=>{
  const line = html.slice(html.indexOf('class="credit"'))
  const links = [...line.matchAll(/<a ([^>]*)>(.*?)<\/a>/g)].map(([,attrs,inner])=>
    [attrs.match(/href="([^"]+)"/)[1],inner.replace(/<[^>]+>/g,''),attrs,inner])
  // Read in rows: Contribute and Discord, then RenderBoy and the author.
  assert.deepEqual(links.map(([href,text])=>[href,text]),
    [['https://github.com/earthtojake/swingverse','Contribute'],['https://discord.gg/WaTgK5aXce','Discord'],
      ['https://renderboy.dev/?ref=swingverse','RenderBoy'],['https://x.com/earthtojake','earthtojake']])
  // The last two read out in full.
  assert.deepEqual(links.map(([,,attrs])=>attrs.match(/aria-label="([^"]+)"/)?.[1]),
    [undefined,undefined,'Made with RenderBoy','Made by @earthtojake'])
  // Each opens apart from the game, without a hold on it, and a gamepad
  // reaches each. The words name it; its mark is hidden from a screen reader.
  for (const [,,attrs,inner] of links) {
    assert.match(attrs,/target="_blank" rel="noopener"/)
    assert.match(attrs,/\bdata-pad\b/)
    assert.match(inner,/^<svg class="[^"]+" aria-hidden="true"|^<svg aria-hidden="true"/)
    assert.match(inner,/<span>.+<\/span>$/)
  }
  // Only the corner's Discord link is the .discord one.
  assert(!line.includes('class="discord"'))
  // Two to a row, and on a phone on its side one row of four, so the card
  // keeps to the screen. Quieter than the card's buttons: a soft ink, no
  // fill and no box, but large enough to read and a thumb's height on a
  // touch screen.
  const grid = css.match(/\.ink-controls \.credit \{[^}]*\}/)[0]
  assert.match(grid,/display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/)
  const each = css.match(/\.ink-controls \.credit a \{[^}]*\}/)[0]
  assert.match(each,/color:#55303d;/)
  assert.match(each,/font-weight:700;/)
  assert.match(grid,/font-size:14px;/)
  assert.match(grid,/border-top:1\.5px solid #73444b33;/)
  assert.match(each,/background:none;/)
  assert.match(each,/border:0;/)
  assert.match(css,/^\.ink-controls\.touch \.credit a \{height:44px\}$/m)
  const side = css.slice(css.indexOf('@media (max-height:575px) and (min-width:540px) {'))
  assert.match(side.slice(0,side.indexOf('\n}\n')),/\.ink-controls \.credit \{[^}]*grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/)
})

test('Course Builder reads in full: a long name takes two lines, and the desktop card two by two has room for one',()=>{
  assert.match(css,/^\.ink-controls \.actions span \{overflow:hidden;text-overflow:ellipsis;white-space:normal;text-wrap:balance\}$/m)
  const desk = css.slice(css.indexOf('@media (min-width:540px) and (min-height:576px) {'))
  assert.match(desk.slice(0,desk.indexOf('\n}\n')),/\.ink-controls\.keys \.actions\[data-n="4"\] button \{padding-inline:8px\}/)
})

test('the leaderboard keeps the pause card\'s place; only a run\'s results stand in the middle',()=>{
  const race = readFileSync(new URL('../src/game/routes/race.css',import.meta.url),'utf8')
  const board = '.ink-controls dialog:has(.race:not([hidden]) .board:not([hidden]))'
  const rules = race.split(board+' {').slice(1).map(r=>r.slice(0,r.indexOf('}')))
  // On a wide screen the card's own right margin, on a narrow one the
  // middle, as the card, and on a short wide one the card's right edge.
  assert.match(css,/margin:auto clamp\(10px,5vw,96px\) auto auto;/)
  assert.deepEqual(rules,['margin:auto clamp(10px,5vw,96px) auto auto','margin:auto',
    'margin:auto calc((100% - var(--left) - var(--right) - min(600px,100% - var(--left) - var(--right) - 20px))/2) auto auto'])
  assert.match(css,/@media \(max-width:720px\) \{\n  \.ink-controls dialog \{margin:auto\}/)
  assert.match(css,/@media \(max-height:575px\) and \(min-width:540px\) \{\n  \.ink-controls dialog \{width:600px;margin:auto\}/)
  // The results, in the middle.
  assert.match(race,/\.ink-controls dialog:has\(\.race:not\(\[hidden\]\)\) \{width:404px;margin:auto\}/)
})

test('the results keep their height and the card scrolls, so the credit never covers their buttons',()=>{
  const race = readFileSync(new URL('../src/game/routes/race.css',import.meta.url),'utf8')
  assert.match(race,/^\.ink-controls \.race \.results:not\(\[hidden\]\) \{flex-shrink:0\}$/m)
  assert.match(race,/^\.ink-controls \.race \.credit \{flex:none\}$/m)
  assert.match(race,/article\.race:not\(\[hidden\]\) \{[^}]*overflow-y:auto/)
})
