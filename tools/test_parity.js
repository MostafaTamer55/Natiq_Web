// node web/tools/test_parity.js  ->  يقارن الموقع (natiq-core.js) بـ sklearn على parity_cases.json
const fs = require('fs'), path = require('path'), vm = require('vm');
const core = require('../js/natiq-core.js');
function loadModel(file) {
  const ctx = { window: {} }; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../models', file), 'utf8'), ctx);
  return Object.values(ctx.window)[0];
}
const sign = loadModel('sign_model.js'), ctrl = loadModel('control_model.js');
const cases = JSON.parse(fs.readFileSync(path.join(__dirname, 'parity_cases.json'), 'utf8'));
const argmax = a => a.indexOf(Math.max(...a));
let worstF = 0, worstP = 0, argDiff = 0, n = 0;
for (const c of cases.letters) {
  if (c.pts) { const f = core.handFeats(c.pts, c.w, c.h); f.forEach((v, i) => worstF = Math.max(worstF, Math.abs(v - c.feats[i]))); }
  const p = core.mlpProba(sign, c.feats); n++;
  p.forEach((v, i) => worstP = Math.max(worstP, Math.abs(v - c.proba[i])));
  if (argmax(p) !== argmax(c.proba)) argDiff++;
}
console.log(`letters: ${n} cases | max feature diff ${worstF.toExponential(2)} | max proba diff ${worstP.toExponential(2)} | argmax mismatches ${argDiff}`);
let cF = 0, cP = 0, cArg = 0;
for (const c of cases.controls) {
  const f = core.twoHandFeats(c.hands); f.forEach((v, i) => cF = Math.max(cF, Math.abs(v - c.feats[i])));
  const p = core.rfProba(ctrl, c.feats);
  p.forEach((v, i) => cP = Math.max(cP, Math.abs(v - c.proba[i])));
  if (argmax(p) !== argmax(c.proba)) cArg++;
}
console.log(`controls: ${cases.controls.length} cases | max feature diff ${cF.toExponential(2)} | max proba diff ${cP.toExponential(2)} | argmax mismatches ${cArg}`);
const ok = worstF < 1e-6 && worstP < 1e-4 && argDiff === 0 && cF < 1e-6 && cP < 1e-4 && cArg === 0;
console.log(ok ? 'PARITY OK' : 'PARITY FAILED'); process.exit(ok ? 0 : 1);
