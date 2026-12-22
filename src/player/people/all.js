// Every person's look at once, for the worker that cuts their figures
// (player/cut-worker.js): a worker is built as one file. The page itself
// fetches each only when chosen (index.js).
import { look as tam } from './tam.js'
import { look as nia } from './nia.js'
import { look as kai } from './kai.js'

// The native spider characters (docs/NATIVE-MODELS.md) ride their whole
// packs at runtime, as Rook rides the scene: entries here say only that
// they can play, with no look module of their own to cut.
export const looks = {rook:{}, tam, nia, kai, gwen:{}, miles:{}, 'miles-fn':{},
  spider:{}, ghost:{}, alexross:{}, iron:{}}
