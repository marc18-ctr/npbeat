importScripts('dsp.js');
const D = GrilleDSP();
onmessage = e => { const { op, args } = e.data; try { const r = D[op](...args, p => postMessage({ p })); postMessage({ r }); } catch (x) { postMessage({ x: x.message }); } };
