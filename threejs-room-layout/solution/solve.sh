#!/bin/bash
# Oracle: process the 5 instructions in order, place when no AABB overlap, skip otherwise.
set -e
cat > /workspace/app/layout.js <<'JS'
(function () {
  'use strict';

  var request = window.__LAYOUT_REQUEST;
  var W = request.room.width, D = request.room.depth, H = request.room.height;

  var scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf4f1ea);
  var camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(9, 9, 11);
  camera.lookAt(0, 0.5, 0);
  var renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('app'), antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x6b6b6b, 0.95));
  var dir = new THREE.DirectionalLight(0xffffff, 0.7); dir.position.set(6, 12, 8); scene.add(dir);

  var objects = {};   // id -> { mesh, kind, size }
  var order = [];
  var skipped = [];
  var FACE_ROT = { south: 0, north: Math.PI, east: Math.PI / 2, west: -Math.PI / 2 };

  function box(w, h, d, color) {
    return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: color, roughness: 0.85 }));
  }

  // ---- room + fixed furniture ---------------------------------------------
  var floor = box(W, 0.1, D, 0xe6dfd2); floor.position.set(0, -0.05, 0); floor.name = 'floor'; scene.add(floor);
  var wallN = box(W, H, 0.1, 0xcfc6b8); wallN.position.set(0, H / 2, -D / 2 - 0.05); wallN.name = 'wall_north'; scene.add(wallN);
  var wallW = box(0.1, H, D, 0xcfc6b8); wallW.position.set(-W / 2 - 0.05, H / 2, 0); wallW.name = 'wall_west'; scene.add(wallW);
  var wallS = box(W, 0.3, 0.1, 0xcfc6b8); wallS.position.set(0, 0.15, D / 2 + 0.05); wallS.name = 'wall_south'; scene.add(wallS);
  var wallE = box(0.1, 0.3, D, 0xcfc6b8); wallE.position.set(W / 2 + 0.05, 0.15, 0); wallE.name = 'wall_east'; scene.add(wallE);

  (request.fixed || []).forEach(function (f) {
    var m = box(f.size.w, f.size.h, f.size.d, 0x8a8a8a);
    m.position.set(f.position.x, f.size.h / 2, f.position.z);
    m.name = f.id; scene.add(m);
    objects[f.id] = { mesh: m, kind: 'fixed', size: f.size };
    order.push(f.id);
  });

  // ---- placement -----------------------------------------------------------
  function footprint(id) {
    var o = objects[id], m = o.mesh;
    return { minX: m.position.x - o.size.w / 2, maxX: m.position.x + o.size.w / 2,
             minZ: m.position.z - o.size.d / 2, maxZ: m.position.z + o.size.d / 2 };
  }
  function overlaps(a, b) {
    var eps = 1e-6;
    return (Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX)) > eps &&
           (Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ)) > eps;
  }
  function outOfRoom(fp) {
    return fp.minX < -W / 2 - 1e-6 || fp.maxX > W / 2 + 1e-6 || fp.minZ < -D / 2 - 1e-6 || fp.maxZ > D / 2 + 1e-6;
  }

  (request.instructions || []).forEach(function (ins) {
    var size = ins.size;
    var x = null, z = null, rotY = FACE_ROT[ins.face];
    if (ins.against === 'north') { z = -D / 2 + size.d / 2 + ins.offset; x = ins.x; }
    else if (ins.against === 'south') { z = D / 2 - size.d / 2 - ins.offset; x = ins.x; }
    else if (ins.against === 'west') { x = -W / 2 + size.w / 2 + ins.offset; z = ins.z; }
    else if (ins.against === 'east') { x = W / 2 - size.w / 2 - ins.offset; z = ins.z; }
    else if (ins.near) {
      var ref = objects[ins.near];
      if (!ref) { skipped.push(ins.id); return; }
      var rm = ref.mesh;
      if (ins.face === 'north') { z = rm.position.z + ref.size.d / 2 + ins.distance + size.d / 2; x = rm.position.x; }
      else if (ins.face === 'south') { z = rm.position.z - ref.size.d / 2 - ins.distance - size.d / 2; x = rm.position.x; }
      else if (ins.face === 'east') { x = rm.position.x - ref.size.w / 2 - ins.distance - size.w / 2; z = rm.position.z; }
      else if (ins.face === 'west') { x = rm.position.x + ref.size.w / 2 + ins.distance + size.w / 2; z = rm.position.z; }
    }
    if (x === null || z === null || rotY === undefined) { skipped.push(ins.id); return; }

    var fp = { minX: x - size.w / 2, maxX: x + size.w / 2, minZ: z - size.d / 2, maxZ: z + size.d / 2 };
    var conflict = outOfRoom(fp);
    if (!conflict) {
      for (var i = 0; i < order.length; i++) {
        if (overlaps(fp, footprint(order[i]))) { conflict = true; break; }
      }
    }
    if (conflict) { skipped.push(ins.id); return; }

    var m = box(size.w, size.h, size.d, 0x4a7bd0);
    m.position.set(x, size.h / 2, z);
    m.rotation.set(0, rotY, 0);
    m.name = ins.object; scene.add(m);
    objects[ins.object] = { mesh: m, kind: 'placed', size: size };
    order.push(ins.object);
  });

  // ---- state ---------------------------------------------------------------
  window.__scene_state = function () {
    var list = order.map(function (id) {
      var o = objects[id], m = o.mesh;
      return { id: id, kind: o.kind,
               position: { x: m.position.x, y: m.position.y, z: m.position.z },
               rotation: { x: m.rotation.x, y: m.rotation.y, z: m.rotation.z },
               size: { w: o.size.w, h: o.size.h, d: o.size.d } };
    });
    return { objects: list, skipped: skipped.slice(), ok: true, errors: [] };
  };

  var hud = document.getElementById('hud');
  function render() {
    var s = window.__scene_state();
    hud.textContent = 'fixed: ' + s.objects.filter(function (o) { return o.kind === 'fixed'; }).length +
      '  placed: ' + s.objects.filter(function (o) { return o.kind === 'placed'; }).length +
      '  skipped: ' + JSON.stringify(s.skipped);
    renderer.render(scene, camera);
    requestAnimationFrame(render);
  }
  render();
})();
JS
echo "layout applied"
