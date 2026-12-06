// محاكاة طالب يمر على كل اللقطات العشرين بدون رسوميات.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { Flow } from '../js/flow.js';
import { createScorer } from '../js/scoring.js';

const pkg = JSON.parse(readFileSync(new URL('../data/experience.json', import.meta.url)));
const correctOf = new Map(pkg.scenes.flatMap((s) => s.shots.flatMap((sh) => sh.options.map((o) => [o.id, o.value === 1]))));

function makeEnv() {
  const obj = () => ({ getWorldPosition: (v) => v.set(0, 1, 0), visible: true });
  const parts = Object.fromEntries(
    ['bottle', 'air', 'stopper', 'ytube', 'balloons', 'string', 'glassTube', 'membrane', 'rubberBand', 'sides'].map((k) => [
      k,
      [{ ...obj(), userData: { drag: k === 'membrane' ? 'pull' : k === 'sides' ? 'squeeze' : undefined } }],
    ])
  );
  const panel = { content: null, onButton: null, set(c) { this.content = c; }, update() {} };
  const model = {
    parts, flags: {}, yank: false, group: { position: new Vector3() },
    resetFlags() { this.flags = { pulled: false, pushed: false, squeezed: false, released: false }; },
    clearHighlights() {}, clearLabels() {}, highlight() {}, attachLabel() {}, animate() {}, beginDrag: () => () => {}, endDrag() {},
    worldAnchor: () => new Vector3(),
  };
  const lab = {
    screen: { set() {} }, orbTarget: new Vector3(), humanStand: { visible: false }, setErrorMode() {},
    errorTargets: { tube: [obj()], string: [obj()], band: [obj()] }, yankHand: obj(), root: { add() {}, remove() {} },
  };
  const human = { group: { visible: false }, setMode() {}, showPartLabels() {} };
  const input = { handlers: [], setHandlers(l) { this.handlers = l; }, renderer: { xr: { isPresenting: false } } };
  return { panel, model, lab, human, input };
}

async function simulate({ wrongFirst, label }) {
  const env = makeEnv();
  const scorer = createScorer(pkg.scoring);
  const flow = new Flow({ pkg, scorer, ...env, panelHandler: { objects: [] } });
  let done = false;
  const run = flow.run(1).then(() => (done = true));
  const tried = new Set();
  let steps = 0;
  const visitedShots = new Set();
  while (!done && steps++ < 2000) {
    await new Promise((r) => setTimeout(r, 5));
    const c = env.panel.content;
    if (!c) continue;
    // اكتشف خطأين: معالجات النموذج والأنبوب
    if (!env.panel.onButton && env.input.handlers.length === 5 && env.input.handlers[1].objects.includes(env.lab.yankHand)) {
      if (wrongFirst) env.input.handlers[3].click({ object: env.lab.errorTargets.string[0] });
      env.input.handlers[1].click({ object: env.model.parts.membrane[0] });
      env.input.handlers[2].click({ object: env.lab.errorTargets.tube[0] });
      continue;
    }
    if (!env.panel.onButton) continue;
    const btns = c.buttons || [];
    const ids = btns.filter((b) => b.state !== 'disabled').map((b) => b.id);
    if (c.header) visitedShots.add(c.header);
    if (c.header === 'النتيجة') break;
    if (process.env.TRACE) console.log(steps, c.header, ids.join(',').slice(0,120));
    const press = (id) => env.panel.onButton(id);
    // إجراءات المتابعة أولاً
    const action = ['start', 'go', 'next', 'show'].find((a) => ids.includes(a));
    if (action) { press(action); continue; }
    if (ids.includes('r1')) { press(wrongFirst ? 'r2' : 'r1'); continue; }
    const pBtn = btns.find((b) => b.id.startsWith('p:') && b.state !== 'correct')?.id;
    if (pBtn) { press(pBtn); continue; }
    const sBtns = ids.filter((i) => i.startsWith('s:')).map((i) => Number(i.slice(2)));
    if (sBtns.length) {
      const picked = btns.filter((b) => b.state === 'selected').length;
      if (wrongFirst && !tried.has('order')) { tried.add('order'); press('s:' + (picked + 1)); continue; }
      press('s:' + picked);
      continue;
    }
    if (ids.some((i) => i.startsWith('t:') || ['pull', 'push', 'squeeze'].includes(i))) {
      Object.keys(env.model.flags).forEach((k) => (env.model.flags[k] = true));
      await new Promise((r) => setTimeout(r, 200));
      continue;
    }
    const cBtn = ids.find((i) => i.startsWith('c:') && btns.find((b) => b.id === i).state !== 'correct');
    if (cBtn) {
      const k = cBtn.slice(2);
      press(cBtn);
      const h = env.input.handlers.find((h) => h.objects === env.model.parts[k]);
      if (wrongFirst && !tried.has('match')) {
        tried.add('match');
        env.input.handlers.find((h) => h.objects !== env.model.parts[k] && h.objects !== undefined && h.click)?.click();
        continue;
      }
      h.click();
      continue;
    }
    const opts = ids.filter((i) => correctOf.has(i));
    if (opts.length) {
      const wrong = opts.find((i) => !correctOf.get(i) && !tried.has(i));
      if (wrongFirst && wrong && !tried.has('q:' + c.voice)) { tried.add(wrong); tried.add('q:' + c.voice); press(wrong); continue; }
      press(opts.find((i) => correctOf.get(i)) || opts[0]);
      continue;
    }
    if (ids.includes('hint')) { press('hint'); continue; }
    throw new Error('عالق في: ' + JSON.stringify(c).slice(0, 300));
  }
  const s = scorer.summary();
  console.log(label, {
    steps, perf: s.performance, quiz: s.quiz, composite: s.composite.toFixed(3), passed: s.passed,
    criticalOpen: s.openCritical, recorded: scorer.results.size, prePost: s.prePost.map((p) => p.correct),
  });
  void run;
  return { s, scorer };
}

const perfect = await simulate({ wrongFirst: false, label: 'طالب متقن' });
assert.equal(perfect.s.passed, true);
assert.equal(perfect.s.performance.ratio, 1);
assert.equal(perfect.s.quiz.ratio, 1);
assert.equal(perfect.scorer.results.size, 17);
const weak = await simulate({ wrongFirst: true, label: 'طالب يخطئ أولاً' });
assert.ok(weak.s.performance.ratio < 1);
console.log('flow simulation passed');
process.exit(0);
