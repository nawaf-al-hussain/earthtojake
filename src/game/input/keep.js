// The pieces of the page that stay as they are while paused: the city's
// name, the count of who is playing, the corner's buttons and the credit.
// The modal dialog leaves the rest of the page inert under its backdrop, so
// keep(node, back, {home, pad}) holds a piece in the dialog while that is
// open, above the backdrop and after the card in the focus order, and in
// `home` (the page, unless given) while it is shut; place(), called as the
// dialog opens and closes, puts each where it belongs. Each piece is fixed
// to the screen, so it shows in the same place in either. back() closes
// what a piece has open, if anything, and says whether one did; buttons()
// are those of the pieces kept with `pad` (the default) while they are in
// the dialog, for the gamepad's way round the card, less any marked
// data-nopad. Whether a piece shows is its own affair.
export function keeper(dialog, page) {
  let kept = []
  // A move between the two closes what the piece had open: it opens
  // again where it is used.
  function place() {
    for (const piece of kept) {
      const host = dialog.open ? dialog : piece.home
      if (piece.node.parentNode === host) continue
      piece.back()
      host.append(piece.node)
    }
  }
  return {place,
    // keep(null) lets every piece go.
    keep(node, back = () => false, {home = page, pad = true} = {}) {
      if (!node) { kept = []; return }
      kept = kept.filter(piece => piece.node !== node).concat({node, back, home, pad})
      place()
    },
    back: () => !!dialog.open && kept.reduce((done, piece) => piece.back() || done, false),
    buttons: () => kept.filter(piece => piece.pad && dialog.contains(piece.node))
      .flatMap(piece => [...piece.node.matches?.('button') ? [piece.node] : [], ...piece.node.querySelectorAll('button')])
      .filter(button => !button.closest?.('[data-nopad]'))}
}
