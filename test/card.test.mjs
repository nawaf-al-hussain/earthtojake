// The link out of a frame to the full site: only framed, and a real link.
import assert from 'node:assert/strict'
import test from 'node:test'
import {framed,fullGame,plainClick,tabKey,newTab,guardLink,words} from '../src/card.js'

test('a page is framed when its top window is another one',()=>{
  const page={}
  page.top=page.self=page
  assert.equal(framed(page),false)
  assert.equal(framed({top:{},self:{}}),true)
  // A parent on another origin that refuses to be compared is still a parent.
  assert.equal(framed({get top(){throw Error('cross-origin')},self:{}}),true)
  // Node has no frames.
  assert.equal(framed(),false)
})

test('the link opens the main page in a new tab',()=>{
  const html=fullGame('https://swing.example')
  const attribute=name=>html.match(new RegExp(' '+name+'="([^"]*)"'))?.[1]
  assert.match(html,/^<a [^>]*>.*<\/a>$/)
  assert.equal(attribute('href'),'https://swing.example/')
  assert.equal(attribute('target'),'_blank')
  assert.equal(attribute('rel'),'noopener')
  assert.equal(attribute('aria-label'),'Open full game')
  assert.match(html,/<span class="label">Open full game<\/span>/)
  assert.doesNotMatch(html,/<script|on\w+=/)
  // An origin with a trailing slash or a path still leads to the main page.
  assert.match(fullGame('https://swing.example/x'),/ href="https:\/\/swing\.example\/"/)
  assert.match(fullGame('https://a.example/?"<'),/ href="https:\/\/a\.example\/"/)
})

// The page's first lines of script carry these functions as their text.
const carried=fn=>(0,eval)('('+fn+')')

test('a plain mouse click opens the panel; the new-tab keys, a middle click and a tap open the tab',()=>{
  for(const decide of [plainClick,carried(plainClick)]){
    const click=(props,fine=true)=>decide({button:0,ctrlKey:false,metaKey:false,shiftKey:false,pointerType:'mouse',...props},fine)
    assert.equal(click({}),true)
    // A key on the focused link, on a computer.
    assert.equal(click({pointerType:''}),true)
    assert.equal(click({pointerType:undefined}),true)
    for(const key of ['ctrlKey','metaKey','shiftKey'])assert.equal(click({[key]:true}),false,key)
    assert.equal(click({button:1}),false)
    // Touch looks around without a lock: the tab opens as before.
    assert.equal(click({pointerType:'touch'}),false)
    assert.equal(click({pointerType:'pen'}),false)
    assert.equal(click({pointerType:''},false),false,'No fine pointer')
    assert.equal(click({pointerType:'mouse'},false),false,'No fine pointer')
  }
})

test('the panel names the new-tab key of the platform',()=>{
  for(const key of [tabKey,carried(tabKey)]){
    assert.equal(key({userAgentData:{platform:'macOS'},platform:'MacIntel'}),'⌘')
    assert.equal(key({platform:'MacIntel'}),'⌘')
    assert.equal(key({userAgentData:{platform:'Windows'},platform:'Win32'}),'Ctrl')
    assert.equal(key({userAgentData:{platform:''},platform:'Linux x86_64'}),'Ctrl')
    assert.equal(key(undefined),'Ctrl')
  }
  assert.match(words.how('⌘'),/^Hold <kbd>⌘<\/kbd> and click Open game to play in a new tab\.$/)
})

test('the panel offers a real link to the main page and the link to copy',()=>{
  const html=newTab('https://swing.example/x')
  const go=html.match(/<a [^>]*class="go"[^>]*>/)?.[0]
  assert(go,'No Open game link')
  assert.match(go,/ href="https:\/\/swing\.example\/"/)
  assert.match(go,/ target="_blank"/)
  assert.match(go,/ rel="noopener"/)
  assert.match(html,/<input readonly value="https:\/\/swing\.example\/"/)
  assert.match(html,/<button type="button" data-copied="Copied">Copy link<\/button>/)
  assert.match(html,/<button type="button" class="close" aria-label="Close">/)
  assert.match(html,/role="dialog" aria-modal="true" aria-labelledby="new-tab-title"/)
  assert.match(html,/<h2 id="new-tab-title">Open in a new tab<\/h2>/)
  for(const text of [words.why,words.open,words.copy])assert(html.includes(text),text)
  assert.match(html,/<kbd>Ctrl<\/kbd>/)
  assert.doesNotMatch(html,/<script|on\w+=/)
  assert.match(newTab('https://a.example/?"<'),/ value="https:\/\/a\.example\/"/)
  // Its behaviour stands alone, as the page carries it.
  assert.equal(typeof carried(guardLink),'function')
})
