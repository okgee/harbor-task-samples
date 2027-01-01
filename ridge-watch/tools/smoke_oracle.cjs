const E = require('../solution/engine.oracle.js');
const g = E.createGame({});
console.log('place', E.placeTower(g, 1, 1, 'gun'));
E.startWave(g); let t = 0; while (g.wavePhase === 'spawning' && t < 120) { E.step(g, E.STEP); t += E.STEP; }
console.log('oracle via UMD ok; wave-1 kills (expect >=5: one L1 gun is marginal by design)', g.towers[0].kills, 'lives', g.lives, 'phase', g.wavePhase);
if (g.towers[0].kills < 5) { console.error('ORACLE BROKEN'); process.exit(1); }
