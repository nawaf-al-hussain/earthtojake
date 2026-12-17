// Two raw node peers in the same room: both send states, both should receive frames.
import { WebSocket } from 'ws'
import { encodeUp, blank, GROUND, AGES } from '../src/crowd/wire.js'
const WELCOME = 16, FRAME = 18, UP_STATE = 2

function makePeer(tag) {
  return new Promise(done => {
    const ws = new WebSocket('ws://127.0.0.1:4173/crowd?city=manhattan', { headers: { Origin: 'http://127.0.0.1:4173' } })
    const s = { tag, ws, id: 0, frames: 0, others: new Set(), closed: null, refused: 0 }
    ws.on('open', () => {
      let t = 0
      s.timer = setInterval(() => {
        if (ws.readyState !== 1) return
        t++
        const st = blank()
        st.time = (t * 200) & 65535
        st.x = 40 * 64; st.y = 120 * 64; st.z = 40 * 64
        st.vx = 3; st.vz = 2
        st.yaw = (t / 5) % 1
        st.age = (t % 60) / AGES
        st.touchdown = Infinity; st.impact = 0; st.clearance = 0; st.move = 0; st.mode = GROUND; st.hand = 0
        ws.send(Buffer.from(encodeUp(st)))
      }, 200)
    })
    ws.on('message', d => {
      const b = Buffer.from(d instanceof ArrayBuffer ? new Uint8Array(d) : d)
      if (b[0] === WELCOME) { s.id = b[1] | (b[2] << 8); done(s) }
      else if (b[0] === FRAME) { s.frames++; const n = b[3]; for (let i = 0, at = 5; i < n; i++) { s.others.add(b[at] | (b[at + 1] << 8)); at += 2 + 21 } }
      else if (b.length === 2) s.refused++
    })
    ws.on('close', (code, reason) => { s.closed = code + ':' + (reason || '') })
    ws.on('error', e => { s.closed = 'ERR ' + e.message })
  })
}
const [a, b] = await Promise.all([makePeer('A'), makePeer('B')])
console.log('A id=', a.id, 'B id=', b.id)
await new Promise(r => setTimeout(r, 6000))
for (const p of [a, b]) {
  console.log(`${p.tag}: frames=${p.frames} others=[${[...p.others].join(',')}] closed=${p.closed} refusedBytes=${p.refused}`)
  clearInterval(p.timer); p.ws.close()
}
process.exit(0)
