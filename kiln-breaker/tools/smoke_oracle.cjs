const E = require('../solution/engine.oracle.js');
const g = E.createGame({ seed: 5 }); E.setAutopilot(g, true);
let t = 0; while (t < 110 && g.status !== 'clear' && g.status !== 'over') { E.step(g, E.STEP); t += E.STEP; }
console.log('oracle via UMD: t', t.toFixed(1), 'broken', g.bricksBroken + '/' + g.bricksTotal, 'status', g.status);
if (g.status !== 'clear') { console.error('ORACLE BROKEN'); process.exit(1); }
