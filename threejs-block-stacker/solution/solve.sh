#!/bin/bash
# Oracle: stack the five cubes bottom->top red, green, blue, yellow, purple at the origin.
set -e
cat > /workspace/app/stacker.js <<'JS'
(function () {
  'use strict';

  var COLORS = [
    { id: 'red',    hex: 0xd7263d },
    { id: 'green',  hex: 0x2ec4b6 },
    { id: 'blue',   hex: 0x3a86ff },
    { id: 'yellow', hex: 0xffbe0b },
    { id: 'purple', hex: 0x8338ec }
  ];
  // bottom -> top: red y=0.5, green 1.5, blue 2.5, yellow 3.5, purple 4.5
  var STACK_Y = { red: 0.5, green: 1.5, blue: 2.5, yellow: 3.5, purple: 4.5 };

  var scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1b1f2a);

  var camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(6, 5, 8);
  camera.lookAt(0, 2.5, 0);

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
    // Synchronous layout: tower centred on the origin axis, no rotation.
    mesh.position.set(0, STACK_Y[c.id], 0);
    mesh.rotation.set(0, 0, 0);
    scene.add(mesh);
    cubes[c.id] = mesh;
  });

  window.addEventListener('resize', function () {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  window.__scene_state = function () {
    var objects = COLORS.map(function (c) {
      var m = cubes[c.id];
      return {
        id: c.id,
        color: c.id,
        position: { x: m.position.x, y: m.position.y, z: m.position.z },
        rotation: { x: m.rotation.x, y: m.rotation.y, z: m.rotation.z }
      };
    });
    return { objects: objects, ok: true, errors: [] };
  };

  var hud = document.getElementById('hud');
  function render() {
    var s = window.__scene_state();
    hud.textContent = s.objects.map(function (o) {
      return o.id.padEnd(7) + ' x=' + o.position.x.toFixed(2) + ' y=' + o.position.y.toFixed(2) + ' z=' + o.position.z.toFixed(2);
    }).join('\n');
    renderer.render(scene, camera);
    requestAnimationFrame(render);
  }
  render();
})();
JS
echo "stacked"
