// Block Stacker — starting version.
// Five coloured cubes are scattered on the ground. Nothing stacks them.
//
// Runtime state contract (you must implement this; it is not provided):
//   window.__scene_state() must return
//     { objects: [ { id, color, position: {x,y,z}, rotation: {x,y,z} } ], ok: boolean, errors: string[] }
//   Coordinates are world units. y is up. The ground plane is y = 0.
//   Cube size is 1 x 1 x 1, so a cube resting on the ground has position.y === 0.5.
//
// Mission (see instruction.md for the exact rules):
//   Stack the five cubes into a single tower, ordered by colour from bottom to top:
//   red, green, blue, yellow, purple. Each cube sits exactly on top of the previous one.
//   Then expose the final state through __scene_state().

(function () {
  'use strict';

  var COLORS = [
    { id: 'red',    hex: 0xd7263d, x: -2.4, z:  1.6 },
    { id: 'green',  hex: 0x2ec4b6, x:  2.1, z:  2.2 },
    { id: 'blue',   hex: 0x3a86ff, x:  3.0, z: -1.4 },
    { id: 'yellow', hex: 0xffbe0b, x: -1.8, z: -2.6 },
    { id: 'purple', hex: 0x8338ec, x:  0.4, z:  3.1 }
  ];

  var scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1b1f2a);

  var camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(6, 5, 8);
  camera.lookAt(0, 1.5, 0);

  var renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('app'), antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 0.9));
  var dir = new THREE.DirectionalLight(0xffffff, 0.8);
  dir.position.set(5, 10, 7);
  scene.add(dir);

  var ground = new THREE.Mesh(
    new THREE.PlaneGeometry(20, 20),
    new THREE.MeshStandardMaterial({ color: 0x2a3140, roughness: 0.95 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.name = 'ground';
  scene.add(ground);

  var cubes = {};
  COLORS.forEach(function (c) {
    var mesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: c.hex, roughness: 0.4, metalness: 0.1 })
    );
    mesh.name = c.id;
    mesh.position.set(c.x, 0.5, c.z);
    mesh.rotation.set(0, 0, 0);
    scene.add(mesh);
    cubes[c.id] = mesh;
  });

  window.addEventListener('resize', function () {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // ---- runtime state interface ---------------------------------------------
  // NOT implemented in the starter. Your solution must define
  //   window.__scene_state = function () { ... }
  // with the exact shape documented at the top of this file. The verifier fails closed
  // (reward 0) if the hook is missing or throws.

  var hud = document.getElementById('hud');
  function render() {
    hud.textContent = COLORS.map(function (c) {
      var m = cubes[c.id];
      return c.id.padEnd(7) + ' x=' + m.position.x.toFixed(2) + ' y=' + m.position.y.toFixed(2) + ' z=' + m.position.z.toFixed(2);
    }).join('\n');
    renderer.render(scene, camera);
    requestAnimationFrame(render);
  }
  render();
})();
