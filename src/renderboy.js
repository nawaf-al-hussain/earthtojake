// RenderBoy: Blender files rendered on cloud GPUs. The game says "Made with
// RenderBoy" in three kinds of place, the same way in each: its logo, then
// the words, one link; in the stub the name alone shows, the words read out.
// Under the loading screen's percentage and in the lower right corner through
// play on a keyboard or gamepad (index.html, screen.css), and in the stub at
// the foot of every card that waits for the player (input/ink.js,
// input/stub.js). It opens in
// a tab of its own and is never part of play: the game's pointer and touch
// handlers sit on the canvas and the thumb pads, never on it, so a click or a
// tap on it neither looks, captures the mouse, pauses nor resumes. `data-pad`
// puts it in a gamepad's reach on a card.
export const RENDERBOY = 'https://renderboy.dev/?ref=swingverse'

// RenderBoy's own logo, as its site draws it: pixel art, 36 by 33.
export const LOGO = '<svg class="logo" aria-hidden="true" viewBox="0 0 36 33" shape-rendering="crispEdges">'+
  '<path fill="#0b0a0a" d="M19 1h12v1h-12zM10 2h9v1h-9zM31 2h2v1h-2zM8 3h2v1h-2zM33 3h1v1h-1zM7 4h1v1h-1zM31 4h2v1h-2zM8 5h2v1h-2zM20 5h11v1h-11zM10 6h12v1h-12zM19 7h1v1h-1zM22 7h1v1h-1zM14 8h14v1h-14zM12 9h2v1h-2zM28 9h2v1h-2zM11 10h1v1h-1zM30 10h1v1h-1zM10 11h1v1h-1zM31 11h1v1h-1zM9 12h1v1h-1zM32 12h1v1h-1zM8 13h1v1h-1zM33 13h1v1h-1zM8 14h1v1h-1zM33 14h1v1h-1zM8 15h1v1h-1zM33 15h1v1h-1zM7 16h1v1h-1zM34 16h1v1h-1zM7 17h1v1h-1zM34 17h1v1h-1zM7 18h1v1h-1zM34 18h1v1h-1zM7 19h1v1h-1zM34 19h1v1h-1zM7 20h1v1h-1zM34 20h1v1h-1zM7 21h3v1h-3zM34 21h1v1h-1zM7 22h1v1h-1zM10 22h21v1h-21zM33 22h2v1h-2zM6 23h1v1h-1zM30 23h3v1h-3zM5 24h1v1h-1zM29 24h1v1h-1zM4 25h1v1h-1zM28 25h1v1h-1zM3 26h1v1h-1zM27 26h1v1h-1zM2 27h1v1h-1zM5 27h6v1h-6zM26 27h1v1h-1zM1 28h1v1h-1zM3 28h2v1h-2zM11 28h2v1h-2zM25 28h1v1h-1zM1 29h2v1h-2zM13 29h2v1h-2zM23 29h2v1h-2zM15 30h2v1h-2zM22 30h1v1h-1zM17 31h5v1h-5z"/><path fill="#5896e8" d="M19 2h12v1h-12zM22 3h11v1h-11z"/><path fill="#ffcd40" d="M10 3h10v1h-10zM8 4h12v1h-12z"/><path fill="#ff7e86" d="M20 3h1v1h-1zM14 9h3v1h-3zM12 10h2v1h-2zM11 11h1v1h-1zM10 12h1v1h-1zM9 13h1v1h-1zM9 14h1v1h-1zM9 15h1v1h-1zM8 16h1v1h-1zM8 17h1v1h-1zM8 18h1v1h-1zM8 19h1v1h-1zM8 20h1v1h-1zM8 22h1v1h-1zM7 23h1v1h-1zM6 24h1v1h-1zM5 25h1v1h-1zM4 26h4v1h-4zM3 27h2v1h-2zM2 28h1v1h-1z"/><path fill="#ee4053" d="M21 3h1v1h-1zM20 4h2v1h-2zM20 7h2v1h-2zM17 9h7v1h-7zM14 10h10v1h-10zM12 11h12v1h-12zM11 12h14v1h-14zM10 13h15v1h-15zM10 14h15v1h-15zM10 15h15v1h-15zM9 16h17v1h-17zM9 17h17v1h-17zM9 18h17v1h-17zM9 19h17v1h-17zM9 20h17v1h-17zM10 21h16v1h-16zM9 22h1v1h-1zM8 23h17v1h-17zM7 24h17v1h-17zM6 25h17v1h-17zM8 26h14v1h-14zM11 27h10v1h-10zM13 28h6v1h-6zM15 29h3v1h-3zM17 30h1v1h-1z"/><path fill="#3060b0" d="M22 4h9v1h-9z"/><path fill="#d69624" d="M10 5h10v1h-10z"/><path fill="#8a1a2e" d="M24 9h1v1h-1zM25 10h1v1h-1zM26 11h1v1h-1zM27 12h1v1h-1zM28 13h1v1h-1zM28 14h1v1h-1zM29 15h1v1h-1zM29 16h1v1h-1zM29 17h1v1h-1zM30 18h1v1h-1zM30 19h1v1h-1zM31 20h1v1h-1zM31 21h1v1h-1zM33 21h1v1h-1zM31 22h2v1h-2z"/><path fill="#b8263c" d="M25 9h3v1h-3zM24 10h1v1h-1zM26 10h4v1h-4zM24 11h2v1h-2zM27 11h4v1h-4zM25 12h2v1h-2zM28 12h4v1h-4zM25 13h3v1h-3zM29 13h4v1h-4zM25 14h3v1h-3zM29 14h4v1h-4zM25 15h4v1h-4zM30 15h3v1h-3zM26 16h3v1h-3zM30 16h4v1h-4zM26 17h3v1h-3zM30 17h4v1h-4zM26 18h4v1h-4zM31 18h3v1h-3zM26 19h4v1h-4zM31 19h3v1h-3zM26 20h5v1h-5zM32 20h2v1h-2zM26 21h5v1h-5zM32 21h1v1h-1zM25 23h5v1h-5zM24 24h5v1h-5zM23 25h5v1h-5zM22 26h5v1h-5zM21 27h5v1h-5zM19 28h6v1h-6zM18 29h5v1h-5zM18 30h4v1h-4z"/></svg>'

// The link's markup: the logo, then "Made with RenderBoy". `cls` names the
// place it shows. `short` leaves the name alone on show, for the cards'
// foot, and the whole line for a screen reader.
export const renderboy = (cls, short=false) => `<a class="renderboy ${cls}" href="${RENDERBOY}" target="_blank" rel="noopener"`+
  `${short ? ' aria-label="Made with RenderBoy"' : ''} data-pad>`+
  `${LOGO}<span>${short ? 'RenderBoy' : 'Made with <b>RenderBoy</b>'}</span></a>`
