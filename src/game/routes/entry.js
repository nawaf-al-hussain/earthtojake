// The field a leaderboard name is typed in, wherever the game asks for
// one: the results card, the leaderboard and the menu's Username. What a
// name may be is in names.js; here is how the field is set up, what is said
// of a name the board did not take, and the letter wheel a gamepad turns.
import { tidy, longest, reasons } from './names.js'

// The attributes of every such field.
export const typing = `type="text" maxlength="${longest}" autocomplete="off" autocapitalize="words" `+
  'autocorrect="off" spellcheck="false" enterkeyhint="done"'

// Tidy the name as it is typed. `after`, if given, is told of each change.
export function tidied(input,after) {
  input.addEventListener('input',()=>{
    const clean = tidy(input.value)
    if (clean !== input.value) input.value = clean
    after?.()
  })
}

export const unreachable = 'Couldn’t reach the leaderboard. Try again'
// What to say when the board did not take a name (board.js rename): its
// reason for refusing it, a short wait, or that it is out of reach.
export const refusal = reply=>reply.error === 'name' ? reasons[reply.reason] || reasons.blocked :
  reply.error === 'busy' ? 'Just a moment. Try again in a few seconds.' : unreachable+'.'

// What the letter wheel on a gamepad turns through. The last is "no letter".
export const wheel = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 _-'
// The field's text after the wheel turns the letter at `caret` by `step`.
// `fresh`: nothing has been typed yet, so the turn replaces the name the
// field came with, not just its first letter.
export function spun(value,caret,step,fresh = false) {
  const text = value.padEnd(caret+1,' ').split('')
  const at = Math.max(0,wheel.indexOf(text[caret].toUpperCase()))
  text[caret] = wheel[(at+step+wheel.length)%wheel.length]
  if (fresh) for (let i=caret+1;i<text.length;i++) text[i] = ''
  return tidy(text.join('')).replace(/^ +/,'') || 'A'
}
