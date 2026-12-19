// The radio's sound: a station's stream as a small radio would give it,
// and soft static between stations. In the game's own audio context, so the
// radio's loudness can be set on every device (an iPhone ignores an audio
// element's volume) and the city's sounds and the radio share one output.
//
//   stream → low cut → high cut → a little warmth → clarity ─┐
//   hiss → band → air ──────────────────────────────────────┴→ level → out
//
// The colour is gentle: a radio's narrower band and the soft round of its
// small amplifier on loud peaks, nothing a listener would take for a fault.
// No clicks or pops: every change is a smooth glide.
// All of it is a few native filter nodes, no per-sample script.

const curve = (k => {
  const c = new Float32Array(257)
  for (let i = 0; i < c.length; i++) {
    const x = i/128-1
    // tanh, as gentle as a small radio's amplifier: unchanged when quiet.
    c[i] = Math.tanh(k*x)/k
  }
  return c
})(1.15)

// A second and a half of white noise, looped: the static's grain.
function hissBuffer(ctx) {
  const b = ctx.createBuffer(1, Math.round(ctx.sampleRate*1.5), ctx.sampleRate)
  const d = b.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random()*2-1
  return b
}
export function grain(ctx, element) {
  const now = () => ctx.currentTime
  const source = ctx.createMediaElementSource(element)
  const low = ctx.createBiquadFilter()
  low.type = 'highpass'
  low.frequency.value = 140
  low.Q.value = .5
  const high = ctx.createBiquadFilter()
  high.type = 'lowpass'
  high.frequency.value = 6200
  high.Q.value = .6
  const warm = ctx.createWaveShaper()
  warm.curve = curve
  const clarity = ctx.createGain()
  clarity.gain.value = 0
  const level = ctx.createGain()
  level.gain.value = 0
  source.connect(low).connect(high).connect(warm).connect(clarity).connect(level)
  level.connect(ctx.destination)
  // The level bars read the station alone, not the static.
  const meter = ctx.createAnalyser()
  meter.fftSize = 32
  meter.smoothingTimeConstant = .5
  clarity.connect(meter)
  const bins = new Uint8Array(meter.frequencyBinCount)

  const band = ctx.createBiquadFilter()
  band.type = 'bandpass'
  band.frequency.value = 2400
  band.Q.value = .4
  const air = ctx.createGain()
  air.gain.value = 0
  band.connect(air).connect(level)
  let hiss = null, hissed = null

  // The static runs only while the radio is on.
  function on() {
    if (hiss) return
    hissed ??= hissBuffer(ctx)
    hiss = ctx.createBufferSource()
    hiss.buffer = hissed
    hiss.loop = true
    hiss.connect(band)
    hiss.start()
  }
  function off() {
    hiss?.stop(now()+.2)
    hiss = null
  }
  // `station`: how clearly the station comes in (0 to 1); `noise`: the
  // static's loudness; `loud`: the radio's own; `time`, how fast they move.
  function set({station, noise, loud}, time = .08) {
    if (station !== undefined) clarity.gain.setTargetAtTime(station, now(), time)
    if (noise !== undefined) air.gain.setTargetAtTime(noise, now(), time)
    if (loud !== undefined) level.gain.setTargetAtTime(loud, now(), .12)
  }
  // Four levels, low to high, 0 to 1.
  function bars() {
    meter.getByteFrequencyData(bins)
    return [1,3,6,10].map(i => bins[i]/255)
  }
  return {on, off, set, bars}
}
