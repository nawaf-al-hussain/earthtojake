// The names on Sunset City's big map, in the city's own metres (x across,
// z inland from the river). Each row is [name, x, z, kind, rank]; rank 1
// shows on the whole city, 2 and 3 as the map comes closer (plot.js).
//
// Only names the game already gives: the race's legs and the words of the
// README (the summit, the water, the bridge and its far bank, the air tram
// and the mooring masts), the signs painted in the city (the stations, the
// rail yard, the clock and the printing works), and its districts as the
// code that builds them names them. Each stands where that code puts it.
export const places = [
  // The summit tower, where the race starts (course.js, uptown/summit.js),
  // and the bridge, the race's last leg (bridge/crossing.js, its middle).
  ['The Summit',94,294,'sight',1],
  ['The Bridge',101,-354,'sight',1],
  // The tallest towers, the race's Downtown leg, round the summit.
  ['Downtown',150,150,'area',1],
  // Inland: the row houses and the mills (heights.js, mills.js).
  ['The Heights',-275,1441,'area',1],
  ['The Mills',-726,1441,'area',1],
  // The race's West Side leg, up the avenue at x 463 (course.js).
  ['West Side',463,220,'area',2],
  ['Waterfront',-350,-88,'area',2],
  // The bank the bridge comes down on, and the river (river.js, the README).
  ['The Far Bank',12,-979,'area',1],
  ['The River',-640,-420,'water',1],
  // The air tram's cable over the river, and the masts past it (tram/route.js, masts.js).
  ['Air Tram',315,-425,'sight',2],
  ['Mooring Masts',413,-262,'sight',3],
  // The raised park among the inland towers (downtown/park.js).
  ['Raised Park',422,1441,'park',2],
  // The clock over the printing office (landmark.js, its painted signs).
  ['Clock Tower',-67,70,'sight',2],
  ['Lark Building',12,-2,'sight',3],
  // The elevated lines, the waterfront's and the inland one (rail.js, el/plan.js),
  // their stations and the rail yard, as their signs name them.
  ['The El',-250,-42,'line',3],
  ['Inland El',0,1589,'line',3],
  ['Bell Slip',-726,-42,'sight',3],
  ['Kiln Gardens',750,-42,'sight',3],
  ['West Slip',-562,-2,'sight',3]
]

// The bridge's deck, the tram's cable and the elevated lines, from end to
// end as the city builds them: [x0, z0, x1, z1, width, kind].
export const ways = [
  [-383,131,620,-872,37,'deck'],
  [231,-130,400,-720,2,'cable'],
  [-946,-42,1022,-42,9,'rail'],
  [-945,1589,969,1589,9,'rail']
]
