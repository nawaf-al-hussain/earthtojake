// Whether Manhattan starts its workers with the page and asks them for the
// first jobs before its own stages (on), or makes them after the materials
// and asks once the landmarks are done (off). Every page starts them early.
// For five days half did, by lot, and as many of either half came to their
// first frame: of 147,000 iPhone pages each way, 62 in a hundred; of 73,000
// on computers, 80. So the page has one way to start, the one an Android
// phone always had. ?early=on|off asks for one; a capture build takes off
// unless asked.
export const arms = ['on','off']
export const earlyMode = (asked,proof = false) => arms.includes(asked) ? asked === 'on' : !proof
