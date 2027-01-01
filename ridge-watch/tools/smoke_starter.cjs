const E = require('../environment/app/engine.js');
const g = E.createGame({});
console.log('starter loads; canPlace:', JSON.stringify(E.canPlace(g, 1, 1, 'gun')), '| place:', JSON.stringify(E.placeTower(g, 1, 1, 'gun')), '| phase', g.wavePhase, '| gold', g.gold);
E.startWave(g); for (let i = 0; i < 300; i++) E.step(g, E.STEP);
console.log('after 10 s: enemies', g.enemies.length, 'phase', g.wavePhase);
