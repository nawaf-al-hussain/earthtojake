// Whether Manhattan starts its workers with the page and asks them for the
// first jobs before its own stages (on), or makes them after the materials
// and asks once the landmarks are done (off). Android phones start early:
// of some 1,100 of their pages each way, as many or more came to play,
// and of those that did 48% rather than 56% waited over 40 s. Elsewhere the
// comparison goes on: half at random each way, counted (drawn, at once) and
// compared (vitals.js, worker/vitals.js). ?early=on|off asks for one,
// uncounted; a capture build takes off unless asked. To end the comparison,
// return the arm that won here and drop the tally.
export const arms = ['on','off']
export function earlyMode(asked,android,proof = false,chance = Math.random()) {
  if (arms.includes(asked)) return {on:asked === 'on',drawn:false}
  if (proof) return {on:false,drawn:false}
  if (android) return {on:true,drawn:false}
  return {on:chance < .5,drawn:true}
}
// A phone, by the same measure as the counts (vitals.js), that runs Android.
export function androidPhone({agent,coarse,width,height}) {
  return coarse && Math.min(width,height) < 600 && /\bAndroid\b/.test(agent ?? '')
}
