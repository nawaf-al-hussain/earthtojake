// "Made with RenderBoy": one address, a tab of its own, the same words and
// logo in the corner and on the cards, where the name alone shows.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { renderboy, RENDERBOY, LOGO } from '../src/renderboy.js'
import { credit } from '../src/game/input/ink.js'

const text = html => html.replace(/<[^>]+>/g,'')
const read = path => readFileSync(new URL('../'+path,import.meta.url),'utf8')

test('the link leaves for RenderBoy in a tab of its own',()=>{
  assert.equal(RENDERBOY,'https://renderboy.dev/?ref=swingverse')
  const html = renderboy('here')
  assert.equal(html.match(/<a\b/g).length,1)
  assert.match(html,/^<a class="renderboy here" href="https:\/\/renderboy\.dev\/\?ref=swingverse" target="_blank" rel="noopener" data-pad>/)
  assert.equal(text(html),'Made with RenderBoy')
})

test('RenderBoy\'s logo comes first, drawn in whole cells and not read out',()=>{
  assert(renderboy('here').includes('data-pad>'+LOGO+'<span>'))
  assert.match(LOGO,/^<svg class="logo" aria-hidden="true" viewBox="0 0 36 33" shape-rendering="crispEdges">/)
  for (const [,d] of LOGO.matchAll(/ d="([^"]+)"/g)) assert.match(d,/^(M\d+ \d+h\d+v1h-\d+z)+$/)
})

test('loading shows the link under the percentage, and play in the corner',()=>{
  const page = read('index.html')
  const corner = page.match(/<a id="made-with"[^]*?<\/a>/)[0]
  assert(corner.includes(`href="${RENDERBOY}" target="_blank" rel="noopener"`))
  assert(corner.includes(LOGO))
  assert.equal(text(corner),'Made with RenderBoy')
  const dawn = page.match(/<a id="dawn-made"[^]*?<\/a>/)[0]
  assert.equal(dawn,corner.replace('id="made-with"','id="dawn-made"'))
  // Under the percentage, in the page itself: no script stands before it.
  assert(page.indexOf('id="dawn-percent"') < page.indexOf('id="dawn-made"'))
  // The stage of the loading sits between them, above the link.
  assert(page.indexOf('id="dawn-percent"') < page.indexOf('id="dawn-stage"'))
  assert(page.indexOf('id="dawn-stage"') < page.indexOf('id="dawn-made"'))
  assert(page.indexOf('id="dawn-made"') < page.indexOf('src="/src/main.js"'))
  const css = read('src/screen.css')
  const live = read('src/game/live.js')
  assert.match(css,/#dawn:not\(\.ready,\[hidden\]\)~#made-with\{visibility:hidden\}/)
  // It stays put while paused, as the rest of the HUD does.
  assert.doesNotMatch(css,/dialog\[open\]\) #made-with/)
  // On a desktop it makes room for Discord's pill to its right.
  assert.match(css,/:has\(\.ink-controls:not\(\.touch\) \.corner:not\(\[hidden\]\)\) #made-with\{right:calc\(env\(safe-area-inset-right,0px\) \+ 54px\)\}/)
  assert.match(live,/\.ink-controls:not\(\.touch\) \.corner \.discord \{\s*position:fixed;[^}]*right:calc\(var\(--right\) \+ 14px\);\s*bottom:calc\(env\(safe-area-inset-bottom,0px\) \+ 12px\);\s*width:34px;\s*height:34px;/)
  assert.match(css,/body:has\(\.ink-controls\.touch\):has\(#dawn:is\(\.ready,\[hidden\]\)\) #made-with\{display:none\}/)
  // The city switcher's chip: same type, colours and backing.
  for (const rule of ["font:italic 800 17px/1 'Barlow Condensed',sans-serif",'background:rgba(21,19,42,.72)','box-shadow:0 2px 10px rgba(0,0,0,.25)']) {
    assert(live.includes(rule),rule)
    assert(css.includes(rule),rule)
  }
})

test('the cards say Contribute, Discord, RenderBoy and the author\'s name, the last two read out in full',()=>{
  assert.equal(text(credit),'ContributeDiscordRenderBoyearthtojake')
  assert(credit.includes(renderboy('made',true)))
  assert.match(renderboy('made',true),/^<a class="renderboy made" href="[^"]+" target="_blank" rel="noopener" aria-label="Made with RenderBoy" data-pad>/)
  assert(renderboy('made',true).includes('data-pad>'+LOGO+'<span>RenderBoy</span></a>'))
  assert.match(credit,/^<small class="credit"><a class="source" href="https:\/\/github\.com\/earthtojake\/swingverse" target="_blank" rel="noopener" data-pad><svg class="github" aria-hidden="true"/)
  assert.match(credit,/<a class="server" href="https:\/\/discord\.gg\/WaTgK5aXce" target="_blank" rel="noopener" data-pad><svg aria-hidden="true"/)
  assert.match(credit,/<a class="author" href="https:\/\/x\.com\/earthtojake" target="_blank" rel="noopener" aria-label="Made by @earthtojake" data-pad><svg class="x" aria-hidden="true"[^]*<span>earthtojake<\/span><\/a><\/small>$/)
})

test('the corner folds to the logo as the count of players does',()=>{
  const main = read('src/main.js')
  assert.match(main,/import \{[^}]*\bhold\b[^}]*\} from '\.\/game\/live\.js'/)
  assert.match(main,/setTimeout\(\(\)=>document\.getElementById\('made-with'\)\?\.classList\.add\('folded'\),hold\)/)
  const css = read('src/screen.css')
  assert.match(css,/#made-with\.folded span\{max-width:0;margin-left:0;opacity:0\}/)
})
