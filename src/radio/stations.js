// The radio's dial: New York public stations, by frequency, each played
// straight from its own servers as its own player would play it. The game
// never relays or records a stream; it starts and stops it, sets its
// loudness and gives it the radio's colour (grain.js). Every stream here is
// served over HTTPS to any page (CORS), which lets the game route it
// through the audio graph: an iPhone sets an <audio> element's loudness
// only that way. Every station here plays in Safari. Streams are tried in
// order, the lightest first, for phones, then the station's MP3.
//
// Only stations whose own terms let their stream be played in a player like
// this one are here: WFUV lists its streams for use in players. Another is
// one more entry, and the dial and tuner show it.
// `home`: the station the radio starts on.
export const stations = [
  {id:'wfuv', name:'WFUV', mhz:90.7, kind:'Music', site:'wfuv.org', listen:'https://wfuv.org/',
    home:true, streams:[
      {url:'https://onair.wfuv.org/onair-aacplus', type:'audio/aac', kbps:64},
      {url:'https://onair.wfuv.org/onair-hi', type:'audio/mpeg', kbps:128}]}
]

// The FM band the dial shows, in MHz.
export const band = {low:87.5, high:108}

// The stations on the dial, by frequency.
export const dial = (list = stations) => [...list].sort((a,b) => a.mhz-b.mhz)

// The station on `list` nearest a frequency, and how far off it is.
export function nearest(mhz, list) {
  let station = null, off = Infinity
  for (const s of list) {
    const d = Math.abs(s.mhz - mhz)
    if (d < off) { station = s; off = d }
  }
  return {station, off}
}

// How clearly a station comes in with the needle `off` MHz from it: fully
// on it, not at all from `width` away.
export const signal = (off, width = .3) => Math.max(0, 1 - off / width) ** 1.5

// The streams this browser can play, lightest first.
export function playable(entry, can = type => document.createElement('audio').canPlayType(type)) {
  return entry.streams.filter(s => s.type === 'audio/mpeg' || can(s.type) || can('audio/mp4; codecs="mp4a.40.5"'))
}

// Megabytes an hour at a stream's bitrate.
export const perHour = kbps => Math.round(kbps * 3600 / 8 / 1000)

// The radio stays off in the United Kingdom, the European Union and the
// rest of the EEA, where playing a station's stream to listeners there can
// need the music's rights in that country too. The Worker names the page's
// country in its Server-Timing header (worker/index.js); without one, in an
// older browser, a clock set to a European zone counts as Europe.
const europe = new Set(('AT BE BG CY CZ DE DK EE ES FI FR GB GR HR HU IE IS IT LI LT LU LV MT NL NO PL PT RO SE SK SI '+
  'GG JE IM GI AX').split(' '))
export function country(entries = globalThis.performance?.getEntriesByType?.('navigation') ?? []) {
  const said = entries[0]?.serverTiming?.find(t => t.name === 'country')?.description?.toUpperCase()
  return /^[A-Z0-9]{2}$/.test(said ?? '') ? said : null
}
export function allowed(code, zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '') {
  // T1 is a Tor exit, which could be anywhere; XX, a country unknown.
  if (code === 'T1') return false
  if (code && code !== 'XX') return !europe.has(code)
  return !/^(Europe\/|Atlantic\/(Canary|Madeira|Azores|Reykjavik|Faroe))/.test(zone)
}
