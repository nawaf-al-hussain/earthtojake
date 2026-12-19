// The board keys never change. Each city's course keeps its key for good,
// whatever happens to the movement or to the course itself, so its
// leaderboard and every best time kept in a browser stay where they are.
// A new key would start an empty board and lose the stored bests.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as loop from '../src/game/routes/course.js'
import * as island from '../src/game/routes/manhattan.js'

const source = path => readFileSync(new URL('../'+path,import.meta.url),'utf8')

test('the cities\' courses keep their board keys for good',()=>{
  assert.equal(loop.version,'loop-15-p2.5')
  assert.equal(island.version,'manhattan-4-p2.6')
})

test('best times in the browser stay under the same names',()=>{
  // The best time of a course, and the player's own place on its board.
  assert.match(source('src/game/routes.js'),/const keyOf = course => 'rook-race-'\+course\.version\n/)
  assert.match(source('src/game/routes/board.js'),/const mineKey = 'swing-race-'\+version\n/)
})
