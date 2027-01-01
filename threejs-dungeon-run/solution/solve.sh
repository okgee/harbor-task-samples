#!/bin/bash
# Oracle for threejs-dungeon-run: full gameplay loop (timer, axis-separated AABB collision,
# pickups, locked door, hazards, exit, level transitions, restart) written into game.js.
set -e
cat > /workspace/app/game.js <<'JS_DUNGEON_ORACLE'
// game.js — ORACLE reference implementation (written by solve.sh). Do not ship in environment/.
(function () {
  'use strict';

  var DATA = window.__LEVELS;
  var T = DATA.tileSize;
  var R = DATA.playerRadius;
  var SPEED = 3.2;             // tiles per second
  var COIN_SCORE = 10;
  var TIME_BONUS_PER_SEC = 2;

  // ----- scene (unchanged from starter) -----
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

  // ----- collision helpers -----
  function isSolidTile(r, c) { return r < 0 || c < 0 || r >= rows || c >= cols || tiles[r][c].solid; }
  function tileAt(x, z) { return { r: Math.floor(z / T), c: Math.floor(x / T) }; }
  function boxHitsWall(minX, minZ, maxX, maxZ) {
    var r0 = Math.floor(minZ / T), r1 = Math.floor((maxZ - 1e-9) / T);
    var c0 = Math.floor(minX / T), c1 = Math.floor((maxX - 1e-9) / T);
    for (var r = r0; r <= r1; r++) for (var c = c0; c <= c1; c++) if (isSolidTile(r, c)) return true;
    // closed doors are solid too
    for (var i = 0; i < entities.length; i++) {
      var e = entities[i];
      if (e.kind === 'D' && !e.taken) {
        if (maxX > e.x - 0.45 && minX < e.x + 0.45 && maxZ > e.z - 0.5 && minZ < e.z + 0.5) return true;
      }
    }
    return false;
  }
  function overlapsEntity(px, pz, e, pad) {
    // Interaction radii per kind (half-extent of the trigger box + player radius).
    // The door's box must be >= its solid footprint + player radius (so a player blocked by the
    // closed door still triggers it) but < 1.0 (so it never reaches an adjacent tile's centre).
    var hx, hz;
    if (e.kind === 'D') { hx = 0.45 + 0.05; hz = 0.5 + 0.05; }
    else if (e.kind === 'E') { hx = hz = 0.45; }
    else { hx = hz = 0.3; }
    return Math.abs(px - e.x) < hx + R - (pad || 0) && Math.abs(pz - e.z) < hz + R - (pad || 0);
  }

  function moveAxis(dx, dz) {
    var p = player.position;
    var nx = p.x + dx, nz = p.z + dz;
    if (!boxHitsWall(nx - R, nz - R, nx + R, nz + R)) { p.x = nx; p.z = nz; return true; }
    return false;
  }

  function update(dt) {
    if (!state) return;
    if (state.status !== 'playing') return;
    // timer
    state.timeLeft -= dt;
    if (state.timeLeft <= 0) { state.timeLeft = 0; lose('time_up'); return; }
    // input -> direction
    var ix = 0, iz = 0;
    if (held.KeyA || held.ArrowLeft) ix -= 1;
    if (held.KeyD || held.ArrowRight) ix += 1;
    if (held.KeyW || held.ArrowUp) iz -= 1;
    if (held.KeyS || held.ArrowDown) iz += 1;
    if (ix || iz) {
      var len = Math.sqrt(ix * ix + iz * iz);
      var dx = ix / len * SPEED * dt, dz = iz / len * SPEED * dt;
      // axis-separated so the player slides along walls
      if (!moveAxis(dx, 0)) moveAxis(0, 0);
      if (!moveAxis(0, dz)) moveAxis(0, 0);
    }
    var px = player.position.x, pz = player.position.z;
    state.player.x = px; state.player.z = pz;
    state.player.insideWall = boxHitsWall(px - R + 1e-6, pz - R + 1e-6, px + R - 1e-6, pz + R - 1e-6);
    // pickups
    for (var i = 0; i < entities.length; i++) {
      var e = entities[i];
      if (e.taken || e.kind === 'E') continue;
      if (!overlapsEntity(px, pz, e)) continue;
      if (e.kind === 'C') { e.taken = true; e.mesh.visible = false; state.coins++; state.score += COIN_SCORE; }
      else if (e.kind === 'K') { e.taken = true; e.mesh.visible = false; state.keys++; }
      else if (e.kind === 'T') { e.taken = true; e.mesh.visible = false; state.timeLeft += 5; state.timeBonus += 5; }
      else if (e.kind === 'D') {
        if (state.keys > 0) { e.taken = true; e.mesh.visible = false; state.keys--; state.doorsOpen++; }
      } else if (e.kind === '^') { lose('spike'); return; }
    }
    // exit: reaching E means the door on the only path was opened
    for (var j = 0; j < entities.length; j++) {
      var x = entities[j];
      if (x.kind === 'E' && overlapsEntity(px, pz, x)) {
        if (levelIndex + 1 < DATA.levels.length) {
          state.score += Math.round(state.timeLeft * TIME_BONUS_PER_SEC);
          enterLevel(levelIndex + 1);
        } else {
          state.score += Math.round(state.timeLeft * TIME_BONUS_PER_SEC);
          win();
        }
        return;
      }
    }
    syncEntities();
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
  // 1/60 s sub-steps) with exactly `keys` held, regardless of the real-time loop.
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
    // Autopilot: when the verifier drives the game through __step it sets window.__AUTOPILOT so the
    // real-time loop must NOT advance the simulation (it may keep rendering).
    if (!window.__AUTOPILOT) update(dt);
    renderHud(); renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  window.addEventListener('resize', function () { camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix(); renderer.setSize(window.innerWidth, window.innerHeight); });

  restart();
  requestAnimationFrame(frame);
})();
JS_DUNGEON_ORACLE
echo "dungeon-run oracle installed"
