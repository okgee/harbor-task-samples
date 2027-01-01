// game.js — STARTER. Implement every "TODO" below. Only this file may be changed.
//
// What is already done for you:
//   - three.js scene, materials, HUD, render loop
//   - level parsing (tiles + entities + player mesh) from window.__LEVELS
//   - keyboard listeners (held keys + KeyR -> restart())
//   - run/level state bookkeeping (freshRun / enterLevel / syncEntities / restart)
//   - the verifier hooks __game_state, __step and the __AUTOPILOT switch
// What you must implement (search for TODO):
//   - collision helpers, update(dt) with timer, movement, pickups, hazards, exit, win/lose.
(function () {
  'use strict';

  var DATA = window.__LEVELS;
  var T = DATA.tileSize;
  var R = DATA.playerRadius;
  var SPEED = 3.2;             // tiles per second (you may tune, must be >= 2)
  var COIN_SCORE = 10;
  var TIME_BONUS_PER_SEC = 2;
  var TIME_CRYSTAL_BONUS = 5;  // seconds

  // ----- scene -----
  var scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0f1117);
  scene.fog = new THREE.Fog(0x0f1117, 14, 26);
  var camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(0, 16, 7);
  camera.lookAt(0, 0, 0);
  var renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('app'), antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  scene.add(new THREE.HemisphereLight(0xdde6ff, 0x222233, 0.9));
  var dir = new THREE.DirectionalLight(0xffffff, 0.9); dir.position.set(4, 12, 6); scene.add(dir);

  var MAT = {
    wall: new THREE.MeshStandardMaterial({ color: 0x4a5068, roughness: 0.8 }),
    floor: new THREE.MeshStandardMaterial({ color: 0x2a2f3d, roughness: 1.0 }),
    player: new THREE.MeshStandardMaterial({ color: 0x5ec8ff, roughness: 0.4, emissive: 0x1a4a66 }),
    coin: new THREE.MeshStandardMaterial({ color: 0xffc93c, roughness: 0.3, metalness: 0.6, emissive: 0x5a4200 }),
    key: new THREE.MeshStandardMaterial({ color: 0xff6fb5, roughness: 0.3, emissive: 0x5a1040 }),
    door: new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.7 }),
    exit: new THREE.MeshStandardMaterial({ color: 0x3ddc84, roughness: 0.3, emissive: 0x0a4a2a }),
    spike: new THREE.MeshStandardMaterial({ color: 0xd7263d, roughness: 0.4, emissive: 0x4a0008 }),
    crystal: new THREE.MeshStandardMaterial({ color: 0x9b5de5, roughness: 0.2, emissive: 0x2a0a4a })
  };
  var levelGroup = new THREE.Group(); scene.add(levelGroup);

  // ----- input -----
  var held = Object.create(null);
  var MOVE_KEYS = { KeyW: 1, KeyA: 1, KeyS: 1, KeyD: 1, ArrowUp: 1, ArrowLeft: 1, ArrowDown: 1, ArrowRight: 1 };
  window.addEventListener('keydown', function (e) {
    if (MOVE_KEYS[e.code] || e.code === 'KeyR') e.preventDefault();
    held[e.code] = true;
    if (e.code === 'KeyR') restart();
  });
  window.addEventListener('keyup', function (e) { held[e.code] = false; });
  window.addEventListener('blur', function () { held = Object.create(null); });

  // ----- level -----
  var levelIndex = 0, grid = [], rows = 0, cols = 0, start = { x: 0, z: 0 };
  var tiles = [], entities = [], player = null, doorMeshes = {};
  var levelCoins = 0;

  function parseLevel(idx) {
    levelIndex = idx;
    var lv = DATA.levels[idx];
    grid = lv.grid; rows = grid.length; cols = grid[0].length;
    tiles = []; entities = []; doorMeshes = {};
    while (levelGroup.children.length) levelGroup.remove(levelGroup.children[0]);
    var idc = 0;
    for (var r = 0; r < rows; r++) {
      var row = [];
      for (var c = 0; c < cols; c++) {
        var ch = grid[r].charAt(c), solid = ch === '#';
        row.push({ solid: solid, kind: ch });
        var cx = (c + 0.5) * T, cz = (r + 0.5) * T;
        if (solid) { var wm = new THREE.Mesh(new THREE.BoxGeometry(T, 1.2, T), MAT.wall); wm.position.set(cx, 0.6, cz); levelGroup.add(wm); }
        else { var fm = new THREE.Mesh(new THREE.BoxGeometry(T, 0.05, T), MAT.floor); fm.position.set(cx, -0.025, cz); levelGroup.add(fm); }
        if (ch === 'P') start = { x: cx, z: cz };
        if ('CKDET^'.indexOf(ch) >= 0) {
          var mesh;
          if (ch === 'C') { mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.08, 16), MAT.coin); mesh.rotation.x = Math.PI / 2; }
          else if (ch === 'K') mesh = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.05, 8, 16), MAT.key);
          else if (ch === 'D') mesh = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.0, 0.2), MAT.door);
          else if (ch === 'E') mesh = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.08, 0.8), MAT.exit);
          else if (ch === '^') mesh = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.5, 4), MAT.spike);
          else mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.22), MAT.crystal);
          mesh.position.set(cx, ch === 'E' ? 0.04 : 0.35, cz);
          levelGroup.add(mesh);
          var ent = { id: 'e' + (idc++), kind: ch, x: cx, z: cz, mesh: mesh, taken: false };
          entities.push(ent);
          if (ch === 'D') doorMeshes[ent.id] = mesh;
        }
      }
      tiles.push(row);
    }
    levelCoins = entities.filter(function (e) { return e.kind === 'C'; }).length;
    player = new THREE.Mesh(new THREE.CapsuleGeometry(R, 0.5, 4, 10), MAT.player);
    player.position.set(start.x, 0.55, start.z);
    levelGroup.add(player);
    var cx0 = cols * T / 2, cz0 = rows * T / 2;
    camera.position.set(cx0, Math.max(cols, rows) * 1.55, cz0 + 3);
    camera.lookAt(cx0, 0, cz0);
  }

  // ----- game state -----
  var state = null;
  function freshRun() {
    return { level: 1, status: 'playing', reason: null, timeLeft: DATA.levels[0].timeLimit, score: 0, coins: 0,
             coinsTotal: 0, keys: 0, doorsOpen: 0, timeBonus: 0, runs: state ? state.runs + 1 : 0,
             player: { x: 0, z: 0, insideWall: false }, entities: [] };
  }
  function enterLevel(idx) {
    parseLevel(idx);
    state.level = idx + 1;
    state.timeLeft = DATA.levels[idx].timeLimit;
    state.coinsTotal += levelCoins;
    state.player.x = start.x; state.player.z = start.z;
    syncEntities();
  }
  function syncEntities() {
    state.entities = entities.map(function (e) { return { id: e.id, kind: e.kind, x: e.x, z: e.z, taken: e.taken }; });
  }
  function restart() {
    var runs = state ? state.runs + 1 : 0;
    state = freshRun(); state.runs = runs;
    enterLevel(0);
  }

  // ----- collision helpers (TODO 1) -----
  // Player is a circle of radius R (use an axis-aligned square of half-size R). It may never overlap a
  // solid tile or a CLOSED door. Doors are solid until opened.
  function isSolidTile(r, c) {
    // TODO: out-of-range or tiles[r][c].solid
    return false;
  }
  function boxHitsWall(minX, minZ, maxX, maxZ) {
    // TODO: every tile overlapping the box [minX,maxX]x[minZ,maxZ] must be non-solid,
    //       and the box must not overlap any closed door entity (door half-extents: x 0.45, z 0.5)
    return false;
  }
  function overlapsEntity(px, pz, e) {
    // TODO: interaction test between the player (centre px,pz, radius R) and entity e.
    // HINT: the door trigger must reach a player who is blocked by the door's solid box
    //       (so trigger half-extent + R >= 0.75 on x / 0.8 on z) but must stay < 1.0 so it never
    //       reaches an adjacent tile's centre. Coins/keys/crystals/spikes/exit: half-extent 0.3-0.45.
    return false;
  }

  // ----- simulation (TODO 2) -----
  function moveAxis(dx, dz) {
    // TODO: move player.position by (dx,dz) if the new player box does not hit a wall; return true/false
    return false;
  }
  function update(dt) {
    if (!state || state.status !== 'playing') return;
    // TODO (in this order):
    //   1. timer: state.timeLeft -= dt; if <= 0 -> timeLeft = 0, lose('time_up'), return
    //   2. direction from `held` (KeyA/ArrowLeft = -x, KeyD/ArrowRight = +x, KeyW/ArrowUp = -z, KeyS/ArrowDown = +z),
    //      normalised, times SPEED*dt; move x and z separately so the player slides along walls
    //   3. state.player.x/z = player.position.x/z; state.player.insideWall = boxHitsWall(player box)
    //   4. pickups over entities (skip taken and 'E'): within overlapsEntity ->
    //        'C' coin: taken, coins++, score += COIN_SCORE
    //        'K' key : taken, keys++
    //        'T' crystal: taken, timeLeft += TIME_CRYSTAL_BONUS, timeBonus += TIME_CRYSTAL_BONUS
    //        'D' door: if keys > 0 -> taken, keys--, doorsOpen++
    //        '^' spike: lose('spike'), return
    //   5. exit 'E' within overlapsEntity -> score += round(timeLeft * TIME_BONUS_PER_SEC);
    //        if more levels: enterLevel(levelIndex + 1) else win(); return
    //   6. syncEntities()
  }
  function lose(reason) { state.status = 'lost'; state.reason = reason; }
  function win() { state.status = 'won'; state.reason = 'complete'; }

  window.__game_state = function () {
    if (!state) return { level: 1, status: 'playing', reason: null, timeLeft: 0, score: 0, coins: 0, coinsTotal: 0, keys: 0,
                         doorsOpen: 0, timeBonus: 0, runs: 0, player: { x: 0, z: 0, insideWall: false }, entities: [] };
    state.player.x = player.position.x; state.player.z = player.position.z;
    return JSON.parse(JSON.stringify(state));
  };
  // deterministic stepping hook for the verifier: advances the simulation by dt seconds (split into
  // 1/60 s sub-steps) with exactly `keys` held, regardless of the real-time loop. Do not change it.
  window.__step = function (dt, keys) {
    var saved = held; held = Object.create(null);
    for (var i = 0; i < (keys || []).length; i++) held[keys[i]] = true;
    var steps = Math.max(1, Math.round(dt / (1 / 60)));
    for (var s = 0; s < steps; s++) update(dt / steps);
    held = saved;
    return window.__game_state();
  };

  var hud = document.getElementById('hud'), msg = document.getElementById('msg');
  function renderHud() {
    var s = window.__game_state();
    hud.textContent = 'Level ' + s.level + '/' + DATA.levels.length + '  ' + (DATA.levels[levelIndex].name || '') + '\n' +
      'Time  ' + s.timeLeft.toFixed(1) + '\nScore ' + s.score + '\nCoins ' + s.coins + '/' + s.coinsTotal + '  Keys ' + s.keys;
    msg.textContent = s.status === 'won' ? 'YOU WIN\nScore ' + s.score + '\nPress R to play again'
      : s.status === 'lost' ? 'GAME OVER\nPress R to retry' : '';
  }
  var last = performance.now();
  function frame(now) {
    var dt = Math.min((now - last) / 1000, 0.05); last = now;
    // Autopilot: when the verifier drives the game through __step it sets window.__AUTOPILOT, and then the
    // real-time loop must NOT advance the simulation (it may keep rendering). Do not change this.
    if (!window.__AUTOPILOT) update(dt);
    renderHud(); renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  window.addEventListener('resize', function () { camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix(); renderer.setSize(window.innerWidth, window.innerHeight); });

  restart();
  requestAnimationFrame(frame);
})();
