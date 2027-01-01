// Room Layout Editor — starting version.
// Reads window.__LAYOUT_REQUEST (defined in layout_request.js, loaded before this file)
// and renders the room plus the fixed furniture. Nothing places the requested objects yet.
//
// Runtime state contract (do not rename):
//   window.__scene_state() must return
//     { objects: [ { id, kind: "fixed"|"placed", position: {x,y,z}, rotation: {x,y,z}, size: {w,h,d} } ],
//       skipped: [ "<instruction id>" ], ok: boolean, errors: string[] }
//   Positions are the object's CENTRE in world units. y is up, floor is y = 0.
//   The room spans x in [-W/2, W/2], z in [-D/2, D/2] with W = D = 10 (see layout_request.json).
//   Rotation is in radians. "face" directions: south = +z (rotation.y = 0), north = -z (PI),
//   east = +x (PI/2), west = -x (-PI/2).

(function () {
  'use strict';

  var request = null;
  var scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf4f1ea);

  var camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(9, 9, 11);
  camera.lookAt(0, 0.5, 0);

  var renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('app'), antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x6b6b6b, 0.95));
  var dir = new THREE.DirectionalLight(0xffffff, 0.7);
  dir.position.set(6, 12, 8);
  scene.add(dir);

  var objects = {};   // id -> { mesh, kind, size }
  var skipped = [];

  function box(w, h, d, color, opacity) {
    var m = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({ color: color, roughness: 0.85, transparent: opacity < 1, opacity: opacity || 1 })
    );
    return m;
  }

  function buildRoom(req) {
    var W = req.room.width, D = req.room.depth, H = req.room.height;
    // floor
    var floor = box(W, 0.1, D, 0xe6dfd2); floor.position.set(0, -0.05, 0); floor.name = 'floor'; scene.add(floor);
    // walls: north (z = -D/2) and west (x = -W/2) are solid; south/east are low so the camera sees inside
    var wallN = box(W, H, 0.1, 0xcfc6b8); wallN.position.set(0, H / 2, -D / 2 - 0.05); wallN.name = 'wall_north'; scene.add(wallN);
    var wallW = box(0.1, H, D, 0xcfc6b8); wallW.position.set(-W / 2 - 0.05, H / 2, 0); wallW.name = 'wall_west'; scene.add(wallW);
    var wallS = box(W, 0.3, 0.1, 0xcfc6b8); wallS.position.set(0, 0.15, D / 2 + 0.05); wallS.name = 'wall_south'; scene.add(wallS);
    var wallE = box(0.1, 0.3, D, 0xcfc6b8); wallE.position.set(W / 2 + 0.05, 0.15, 0); wallE.name = 'wall_east'; scene.add(wallE);

    (req.fixed || []).forEach(function (f) {
      var m = box(f.size.w, f.size.h, f.size.d, 0x8a8a8a);
      m.position.set(f.position.x, f.size.h / 2, f.position.z);
      m.name = f.id;
      scene.add(m);
      objects[f.id] = { mesh: m, kind: 'fixed', size: f.size };
    });
  }

  function state() {
    var list = Object.keys(objects).map(function (id) {
      var o = objects[id], m = o.mesh;
      return {
        id: id, kind: o.kind,
        position: { x: m.position.x, y: m.position.y, z: m.position.z },
        rotation: { x: m.rotation.x, y: m.rotation.y, z: m.rotation.z },
        size: { w: o.size.w, h: o.size.h, d: o.size.d }
      };
    });
    return { objects: list, skipped: skipped.slice(), ok: true, errors: [] };
  }
  window.__scene_state = state;

  var hud = document.getElementById('hud');
  function render() {
    var s = state();
    hud.textContent = 'fixed: ' + s.objects.filter(function (o) { return o.kind === 'fixed'; }).length +
      '  placed: ' + s.objects.filter(function (o) { return o.kind === 'placed'; }).length +
      '  skipped: ' + JSON.stringify(s.skipped);
    renderer.render(scene, camera);
    requestAnimationFrame(render);
  }

  // layout_request.js (loaded before this file) defines window.__LAYOUT_REQUEST.
  request = window.__LAYOUT_REQUEST;
  buildRoom(request);
  render();
})();
