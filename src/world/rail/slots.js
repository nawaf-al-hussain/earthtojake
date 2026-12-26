// The trains near a station, each told to the card under a name of its own
// (place, door opening, speed), and the one a vertex belongs to picked by
// its slot in surface.x. A uniform list read at a number the card works out
// is one some phones' compilers give up on, and the trains lost their
// windows and lights there.
export const eachTrain = states => ({
  uniforms:Object.fromEntries(states.map((state,i) => ['train'+i,{value:state}])),
  declare:`uniform vec4 ${states.map((_,i) => 'train'+i).join(', ')};`,
  pick:'vec4 train=train0;'+states.slice(1).map((_,i) => `\n        if(surface.x>${i}.5) train=train${i+1};`).join('')
})
