import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { CONFIG } from './config.js';
import { Panel, FONT } from './textPanel.js';
import { Lab, LAYOUT } from './lab.js';
import { ChestModel } from './chestModel.js';
import { HumanChest } from './humanChest.js';
import { Input, panelHandler } from './input.js';
import { createScorer } from './scoring.js';
import { Flow } from './flow.js';

const status = document.getElementById('status');
const setStatus = (t) => status && (status.textContent = t);

async function loadFonts() {
  try {
    await Promise.race([
      Promise.all([document.fonts.load(`400 32px ${FONT}`), document.fonts.load(`700 32px ${FONT}`)]),
      new Promise((r) => setTimeout(r, 3000)),
    ]);
  } catch {}
}

async function main() {
  setStatus('جارٍ التحميل…');
  const [pkg] = await Promise.all([fetch('data/experience.json').then((r) => r.json()), loadFonts()]);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  document.getElementById('app').appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(window.innerWidth < window.innerHeight ? 78 : 60, window.innerWidth / window.innerHeight, 0.02, 50);
  camera.position.set(0.1, 1.58, 0.42);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0.1, 1.08, -0.85);
  controls.enableDamping = true;
  controls.minDistance = 0.2;
  controls.enablePan = false;
  controls.maxDistance = 3.5;
  controls.maxPolarAngle = Math.PI * 0.62;
  controls.update();

  const lab = new Lab(scene, renderer);
  const model = new ChestModel();
  model.group.position.copy(LAYOUT.model);
  scene.add(model.group);
  const human = new HumanChest();
  human.group.position.copy(LAYOUT.human);
  human.group.lookAt(0, LAYOUT.human.y, 0.4);
  human.group.visible = false;
  lab.humanStand.visible = false;
  scene.add(human.group);

  const panel = new Panel({ width: 0.86, height: 1.04 });
  panel.mesh.position.copy(LAYOUT.panel);
  panel.mesh.lookAt(0, 1.45, 0.15);
  scene.add(panel.mesh);

  const input = new Input(renderer, camera, scene, controls);
  const pHandler = panelHandler(panel);
  input.setHandlers([pHandler]);

  const scorer = createScorer(pkg.scoring, { baselineCriticalCounts: CONFIG.BASELINE_CRITICAL_COUNTS });
  const flow = new Flow({ pkg, scorer, panel, lab, model, human, input, panelHandler: pHandler });

  document.body.appendChild(VRButton.createButton(renderer));
  setStatus('');

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.fov = window.innerWidth < window.innerHeight ? 78 : 60;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  const clock = new THREE.Clock();
  const yankPos = new THREE.Vector3();
  const eye = new THREE.Vector3();
  let t = 0;
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    model.update(dt);
    human.update(dt);
    model.knob.getWorldPosition(yankPos);
    yankPos.y -= 0.04;
    t += dt;
    (renderer.xr.isPresenting ? renderer.xr.getCamera() : camera).getWorldPosition(eye);
    lab.update(dt, yankPos, eye);
    input.update();
    if (!renderer.xr.isPresenting) controls.update();
    renderer.render(scene, camera);
  });

  if (CONFIG.DEBUG) Object.assign(window, { THREE, scene, camera, renderer, model, human, lab, flow, scorer, panel, input });
  const startScene = Number(new URLSearchParams(location.search).get('scene')) || 1;
  flow.run(startScene).catch((e) => {
    console.error(e);
    setStatus('خطأ: ' + e.message);
  });
}

main().catch((e) => {
  console.error(e);
  setStatus('تعذر التشغيل: ' + e.message);
});
