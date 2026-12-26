// How the player looks, in three short ids: who plays, the outfit and the
// rope color. Each race attempt and play session record carries them, and
// nothing else about the character. The Worker accepts only these ids.
import { outfits } from '../player/wardrobe.js'
import { webs } from './fiber/webs.js'

// The people's ids, as a plain list the Worker can read without the people
// themselves (a test keeps it equal to people/index.js).
export const looks = {
  // Appended in order — the list's places ride the room's records, so the
  // native characters only ever join at the end (never shifts a place).
  // Retired 2026-12-26 on the owner's call (docs/NATIVE-MODELS.md §10):
  // alexross, miles and miles-fn left the list; any old room record naming
  // them falls back to the default Spider-Man, as any unknown id does.
  person:['rook','tam','nia','kai','gwen','ghost','iron',
    '1602-spider-man',
    'agent-anti-venom',
    'agent-nine',
    'agent-venom',
    'agent-venom-flash-thompson-unmasked',
    'agony',
    'ai-apaec',
    'alistair-smythe',
    'all-new-agent-venom',
    'all-new-spider-man-2099',
    'ana-soria',
    'anansi-the-spider-god',
    'ancient-venom',
    'annie-parker',
    'anti-venom',
    'arachno-man',
    'ara-a',
    'assassin-spider-man',
    'baal',
    'battle-damaged-spider-man',
    'betty-brant-spider-girl',
    'big-time-spider-man-sonic',
    'big-time-spider-man-stealth',
    'black-cat',
    'black-cat-inkling',
    'black-suit-kraven',
    'black-suit-spider-girl',
    'black-suit-spider-man-2018',
    'black-suit-swiney-girl',
    'black-tarantula',
    'blood-spider',
    'blood-spider-modern',
    'bombshell',
    'bullet-points-spider-man',
    'bulletproof-spider-armor',
    'buzz',
    'captain-spider',
    'carlie-cooper-spider-island',
    'carnage',
    'carnage-venomverse',
    'classic-spider-woman',
    'classic-superior-spider-man',
    'clone-hunter-spider-man',
    'cosmic-spider-man',
    'cyber-scarlet-spider',
    'cyborg-spider-man',
    'dead-aim',
    'deathstorm',
    'devil-spider-ii',
    'dormammuverse-spider-man',
    'dr-aikman-spider-man',
    'dusk',
    'earth-x-spider-man',
    'electro-proof-spider-man',
    'ends-of-the-earth-spider-man',
    'exoskeleton-ara-a',
    'ezekiel',
    'father-spider',
    'fear-itself-spider-man',
    'flipside',
    'future-foundation-spider-man',
    'guardian-spider-clone',
    'gwenom',
    'hammerhead-inkling',
    'helix-rafael-carago',
    'hornet',
    'house-of-m-spider-man',
    'hunter-ara-a-anya-corazon',
    'ichor',
    'iguana',
    'iron-spider',
    'iron-spider-infinity-war',
    'j-jonah-jameson',
    'jessica-drew',
    'knull',
    'kung-fu-spider-man',
    'lady-spider',
    'lasher',
    'lasher-cell-12',
    'last-stand-spider-man',
    'little-venom',
    'lizard-spider',
    'mac-gargan-inkling',
    'mace',
    'madame-web',
    'mangaverse-black-cat',
    'mangaverse-spider-man',
    'mangaverse-spider-woman',
    'mania',
    'maniac-lee-price',
    'mary-jane-spider-island',
    'mary-jane-in-a-regent-power-suit',
    'all-new-spider-man',
    'spidergwen2',
    'spiderham',
    'spidermanhomecoming',
    'spidervenom',
    'spider'],
  outfit:outfits.map(set=>set.id),
  rope:webs.map(r=>r.id),
}
const keys = Object.keys(looks)

// The look of a wardrobe (closet.js), as sent.
export const lookOf = ({person,worn,web}) => ({person:person.id,outfit:worn.id,rope:web.id})

// A record's look: all three ids, each one known, or none at all, from a
// page loaded before looks were sent (stored as nulls). Anything else is
// refused: null.
export function lookIn(record) {
  const sent = keys.filter(k=>k in record)
  if (!sent.length) return {person:null,outfit:null,rope:null}
  if (sent.length !== keys.length || !keys.every(k=>looks[k].includes(record[k]))) return null
  return {person:record.person,outfit:record.outfit,rope:record.rope}
}
