// Wire chat round-trip check
import { encodeChatUp, encodeChats, readDown } from '../src/crowd/wire.js'
const up = encodeChatUp('HI!')
console.log('chat up bytes:', new Uint8Array(up).length, 'type byte:', new Uint8Array(up)[0])
const down = encodeChats([[42, 'HI!'], [7, null]])
const got = []
const type = readDown(down.buffer, { onChat: (id, line) => got.push([id, line]) })
console.log('chats down:', JSON.stringify(got), 'type:', type)
console.log('reject long line:', encodeChatUp('x'.repeat(65)) === null, 'reject control chars:', encodeChatUp('a\u0001b') === null)
