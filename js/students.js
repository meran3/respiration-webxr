// الطالبان في مشهد «خطآن في المحطة» (اللقطة 1-2):
// طالب يشد الغشاء المطاطي بعنف، وطالب آخر يهز الأنبوب الزجاجي فوق حافة الطاولة.
// يقفان خلف طاولة الجزيرة مقابل المتعلم، ويده اليمنى تمسك الأداة بمعكوس حركي لذراعين (two-bone IK)
// لأن المجسم لا يملك مقطعاً لهذه الحركة. المجسم: "Saudi boy in a thobe" — allamo2018 — CC BY 4.0 (نفس طالب تجربة تركيب الذرة).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

const FILE = 'assets/characters/student_boy_thobe.glb';
const HEIGHT = 1.55; // طالب في المرحلة المتوسطة

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _u = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qw = new THREE.Quaternion();
const _qp = new THREE.Quaternion();

function aimBone(bone, from, to) {
  const pivot = bone.getWorldPosition(_p);
  _q.setFromUnitVectors(_u.subVectors(from, pivot).normalize(), _d.subVectors(to, pivot).normalize());
  bone.getWorldQuaternion(_qw).premultiply(_q);
  bone.parent.getWorldQuaternion(_qp).invert();
  bone.quaternion.copy(_qp.multiply(_qw));
  bone.updateMatrixWorld(true);
}

function solveArm(upper, lower, hand, target, pole) {
  upper.getWorldPosition(_a);
  lower.getWorldPosition(_b);
  hand.getWorldPosition(_c);
  const l1 = _a.distanceTo(_b);
  const l2 = _b.distanceTo(_c);
  const dir = new THREE.Vector3().subVectors(target, _a);
  const dist = THREE.MathUtils.clamp(dir.length(), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
  dir.normalize();
  const bend = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  const along = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(l1 * l1 - along * along, 0));
  const elbow = _a.clone().addScaledVector(dir, along).addScaledVector(bend, h);
  const goal = _a.clone().addScaledVector(dir, dist);
  aimBone(upper, _b.clone(), elbow);
  hand.getWorldPosition(_c);
  aimBone(lower, _c.clone(), goal);
}

class Student {
  constructor(src, clip, position, getTarget) {
    this.root = cloneSkinned(src);
    this.root.traverse((o) => {
      if (o.isSkinnedMesh) o.frustumCulled = false;
    });
    this.wrap = new THREE.Group();
    this.wrap.add(this.root);
    this.wrap.position.copy(position);
    this.wrap.lookAt(position.x, 0, position.z + 1); // يواجه المتعلم عبر الطاولة
    this.getTarget = getTarget;
    // وقفة ثابتة من أول إطار في مقطع المجسم (وإلا تظهر وضعية T)
    this.mixer = new THREE.AnimationMixer(this.root);
    if (clip) {
      this.action = this.mixer.clipAction(clip);
      this.action.play();
    }
    const bone = (n) => this.root.getObjectByName(n);
    this.upper = bone('mixamorigRightArm');
    this.lower = bone('mixamorigRightForeArm');
    this.hand = bone('mixamorigRightHand');
    this.pole = new THREE.Vector3(0.6, -0.8, -0.3); // المرفق للخارج ولأسفل
  }

  update() {
    if (!this.wrap.visible) return;
    if (this.action) {
      this.action.time = 0;
      this.mixer.update(0);
    }
    if (!this.upper || !this.lower || !this.hand) return;
    this.wrap.updateMatrixWorld(true);
    const pole = this.pole.clone().applyQuaternion(this.wrap.getWorldQuaternion(new THREE.Quaternion()));
    solveArm(this.upper, this.lower, this.hand, this.getTarget(), pole);
  }
}

export class ErrorStudents {
  constructor(scene, { yankerAt, shakerAt, yankTarget, shakeTarget, onReady }) {
    this.list = [];
    this.visible = false;
    new GLTFLoader().load(
      FILE,
      (gltf) => {
        const src = gltf.scene;
        const size = new THREE.Box3().setFromObject(src).getSize(new THREE.Vector3());
        src.scale.setScalar(HEIGHT / size.y);
        const clip = gltf.animations[0];
        for (const [pos, target] of [[yankerAt, yankTarget], [shakerAt, shakeTarget]]) {
          const s = new Student(src, clip, pos, target);
          s.wrap.visible = this.visible;
          scene.add(s.wrap);
          this.list.push(s);
        }
        onReady?.();
      },
      undefined,
      (e) => console.warn('[students]', e)
    );
  }

  get ready() {
    return this.list.length > 0;
  }

  setVisible(on) {
    this.visible = on;
    for (const s of this.list) s.wrap.visible = on;
  }

  update() {
    for (const s of this.list) s.update();
  }
}
