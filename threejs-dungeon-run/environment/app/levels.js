// Level data (read-only; do not modify this file).
// Grid legend: "#" wall, "." floor, "P" player start, "C" coin, "K" key, "D" locked door,
//              "E" exit, "^" spike (hazard), "T" time crystal (+5s).
// Each level string is rectangular; row 0 is the north edge (z = 0), column 0 is west (x = 0).
window.__LEVELS = {
  "tileSize": 1.0,
  "playerRadius": 0.3,
  "levels": [
    {
      "id": "l1",
      "name": "Cellar",
      "timeLimit": 20.0,
      "grid": [
      "###########",
      "#P#...#...#",
      "#.###.#.#.#",
      "#....^.C#.#",
      "#T#.#####.#",
      "#.#.......#",
      "#.#...###D#",
      "#.#.#...#.#",
      "#...###.#C#",
      "#.C....K#E#",
      "###########"
    ]
    },
    {
      "id": "l2",
      "name": "Crypt",
      "timeLimit": 25.0,
      "grid": [
      "#############",
      "#P..#.....#.#",
      "##.^#.###.#.#",
      "#...#.C.....#",
      "#.#.###.###.#",
      "#.#..D......#",
      "#.#.#####.###",
      "#..K#C..T.#.#",
      "#####.###.#.#",
      "#C....#..C#.#",
      "#...###^###.#",
      "#..........E#",
      "#############"
    ]
    }
  ]
};
