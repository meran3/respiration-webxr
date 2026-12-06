import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CONFIG } from './config.js';
import { ScreenText, makeLabel } from './textPanel.js';
import { buildEnvironment } from './environment.js';
import { loadLabModels, AmadGuide } from './amadAssets.js';

const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });

// المواضع داخل مختبر «الإحلال المزدوج»: طاولة الجزيرة سطحها على 0.9 م وحافتها الأمامية z≈−0.28
// كل ما يهم المتعلم داخل مجال نظره من نقطة الوقوف عند الطاولة (العين 0.05، 1.6، −0.15، والنظر مائل للأسفل نحو 20°):
// السبورة والمعلم في الأعلى، والنموذج في الوسط يساراً، واللوحة يميناً، وصدر الإنسان أقصى اليسار.
// الأدوات على الطاولة على بعد ~0.75 م من العين حتى لا تخرج من أسفل مجال النظر (تحقق بالإسقاط: كلها داخل 92% من الشاشة بعرض 16:9).
export const LAYOUT = {
  tableTop: 0.9,
  model: new THREE.Vector3(-0.2, 0.9 + CONFIG.MODEL_RAISE, -0.9),
  human: new THREE.Vector3(-0.62, 0.94, -1.05),
  screen: new THREE.Vector3(0, 2.05, -4.367),
  teacher: new THREE.Vector3(-1.7, 0, -3.6), // بجانب السبورة كما يقف المعلم في الصف
  eye: new THREE.Vector3(0.05, 1.6, -0.15),
  // مشهد «خطآن في المحطة»: النموذج والأنبوب ينتقلان إلى الجهة البعيدة من الطاولة حيث يقف الطالبان
  // كلهم يسار اللوحة حتى لا تغطيهم، والنموذج بجانب الطالب الأول لا أمامه
  modelError: new THREE.Vector3(-0.92, 0.9 + CONFIG.MODEL_RAISE, -1.4),
  errorTube: new THREE.Vector3(-0.3, 0.9, -1.38),
  yanker: new THREE.Vector3(-0.62, 0, -1.86),
  shaker: new THREE.Vector3(-0.12, 0, -1.86),
};

function checkerTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, 128, 128);
  x.fillStyle = '#c62828';
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) if ((i + j) % 2 === 0) x.fillRect(i * 16 + 4, j * 16 + 4, 8, 8);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 3);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** شخصية مؤقتة لمعلم العلوم (CHR-011): ثوب أبيض وشماغ وعقال. تُستبدل تلقائياً بـ assets/teacher.glb */
function buildTeacher() {
  const g = new THREE.Group();
  const thobe = std(0xf7f7f2, { roughness: 0.9 });
  const skin = std(0xc89a74);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.27, 1.38, 24), thobe);
  body.position.y = 0.69;
  g.add(body);
  const shoulders = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 12), thobe);
  shoulders.scale.set(1.15, 0.45, 0.75);
  shoulders.position.y = 1.36;
  g.add(shoulders);
  for (const sx of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.52, 4, 10), thobe);
    arm.position.set(sx * 0.22, 1.08, 0.02);
    arm.rotation.z = sx * 0.08;
    g.add(arm);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 10), skin);
    hand.position.set(sx * 0.24, 0.78, 0.03);
    g.add(hand);
  }
  const head = new THREE.Group();
  head.position.y = 1.56;
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.105, 24, 18), skin);
  face.scale.set(0.92, 1.1, 1);
  head.add(face);
  const beard = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2.4), std(0x2b2016));
  beard.position.set(0, -0.02, 0.035);
  head.add(beard);
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8), std(0x1a1a1a));
    eye.position.set(sx * 0.035, 0.025, 0.095);
    head.add(eye);
  }
  const shemaghMat = new THREE.MeshStandardMaterial({ map: checkerTexture(), roughness: 0.9, side: THREE.DoubleSide });
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.122, 24, 14, 0, Math.PI * 2, 0, Math.PI / 1.9), shemaghMat);
  cap.position.y = 0.012;
  head.add(cap);
  const drape = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.2, 0.3, 24, 1, true, Math.PI * 0.62, Math.PI * 1.76), shemaghMat);
  drape.position.y = -0.13;
  head.add(drape);
  for (const y of [0.075, 0.095]) {
    const egal = new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.011, 8, 28), std(0x111111));
    egal.rotation.x = Math.PI / 2;
    egal.position.y = y;
    head.add(egal);
  }
  g.add(head);
  g.userData.head = head;
  const tag = makeLabel('معلم العلوم', { size: 0.07 });
  tag.position.y = 1.9;
  g.add(tag);
  return g;
}

export class Lab {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.talking = false;
    this.t = 0;
    this.build();
  }

  build() {
    const r = this.root;
    this.env = buildEnvironment(this.scene, this.renderer);
    const B = this.env.BOARD;

    // السبورة تعرض محتوى اللقطة (شاشة العرض ELM-006 عبر جهاز العرض في السقف)
    this.screen = new ScreenText(B.w, B.h, 1536, 'board');
    this.screen.mesh.position.set(B.x, B.y, B.z);
    r.add(this.screen.mesh);

    // قاعدة صغيرة لصدر الإنسان على طاولة الجزيرة
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, LAYOUT.human.y - LAYOUT.tableTop, 24), std(0x46515A, { metalness: 0.4, roughness: 0.4 }));
    stand.position.set(LAYOUT.human.x, (LAYOUT.human.y + LAYOUT.tableTop) / 2, LAYOUT.human.z);
    this.humanStand = stand;
    r.add(stand);

    // المعلم
    this.teacher = buildTeacher();
    this.teacher.position.copy(LAYOUT.teacher);
    this.teacher.lookAt(LAYOUT.eye.x, 0, LAYOUT.eye.z);
    r.add(this.teacher);

    // كرة الأمد المرشدة (ELM-0531)
    this.guide = new AmadGuide(this.scene);
    this.orbTarget = this.guide.target;

    this.buildErrorProps();
    this.tryLoadModels();
    loadLabModels(this.scene, this.env);
  }

  /** أدوات مشهد "خطآن في المحطة": الأنبوب الزجاجي عند حافة الطاولة + المشتتات */
  buildErrorProps() {
    const g = new THREE.Group();
    const y = LAYOUT.tableTop;
    const glassMat = new THREE.MeshStandardMaterial({ color: 0xe8f6ff, transparent: true, opacity: 0.6, roughness: 0.05 });
    const tubeGroup = new THREE.Group();
    const curve = new THREE.CatmullRomCurve3(
      [[-0.03, 0.16], [-0.03, 0.03], [0, 0], [0.03, 0.03], [0.03, 0.16]].map(([x, yy]) => new THREE.Vector3(x, yy, 0))
    );
    tubeGroup.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.007, 8), glassMat));
    const water = new THREE.Mesh(new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3([[-0.03, 0.08], [-0.03, 0.03], [0, 0], [0.03, 0.03], [0.03, 0.08]].map(([x, yy]) => new THREE.Vector3(x, yy, 0))),
      30, 0.005, 8
    ), new THREE.MeshStandardMaterial({ color: 0x2f6bff, emissive: 0x0b2a88 }));
    tubeGroup.add(water);
    // يد تهز الأنبوب
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.035, 14, 10), std(0xc89a74));
    hand.scale.set(1.2, 0.8, 1);
    hand.position.set(0, 0.17, 0);
    tubeGroup.add(hand);
    this.tubeHand = hand; // تُخفى حين يُحمَّل الطالب الحقيقي
    tubeGroup.position.set(LAYOUT.errorTube.x, y + 0.01, LAYOUT.errorTube.z);
    const hit = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 0.1), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 0.1;
    tubeGroup.add(hit);
    g.add(tubeGroup);
    this.shakeTube = tubeGroup;

    // المشتت 1: خيط
    const string = new THREE.Mesh(new THREE.TorusKnotGeometry(0.025, 0.003, 60, 6, 2, 5), std(0xfff2c2));
    string.position.set(-0.05, y + 0.01, -1.05);
    string.rotation.x = Math.PI / 2;
    g.add(string);
    // المشتت 2: رباط مطاطي احتياطي
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.004, 8, 30), std(0x2d6a3e));
    band.rotation.x = Math.PI / 2;
    band.position.set(-0.55, y + 0.005, -1.0);
    g.add(band);
    // يد تشد الغشاء بعنف (تظهر تحت النموذج)
    const yankHand = new THREE.Mesh(new THREE.SphereGeometry(0.04, 14, 10), std(0xc89a74));
    yankHand.scale.set(1.2, 0.7, 1);
    this.yankHand = yankHand;
    g.add(yankHand);

    this.errorProps = { group: g, tube: hit, tubeGroup, string, band };
    this.errorTargets = { tube: [hit, ...tubeGroup.children], string: [string], band: [band] };
    g.visible = false;
    this.root.add(g);
  }

  /** المعلم CHR-0116 بحركتي الوقوف والكلام؛ يبقى المعلم المؤقت فقط إن تعذر تحميل الملف */
  tryLoadModels() {
    new GLTFLoader().load(
      CONFIG.TEACHER_GLB,
      (gltf) => {
        const m = gltf.scene;
        m.position.copy(this.teacher.position);
        m.quaternion.copy(this.teacher.quaternion);
        m.traverse((o) => {
          if (o.isSkinnedMesh) o.frustumCulled = false; // حدود الشخصية المتحركة لا تُحسب مع العظام فتختفي أحياناً عند الحواف
        });
        const tag = this.teacher.children.find((c) => c.isSprite);
        this.root.remove(this.teacher);
        this.teacher = m;
        if (tag) m.add(tag);
        this.root.add(m);
        this.mixer = new THREE.AnimationMixer(m);
        this.clips = gltf.animations;
        this.playClip(CONFIG.TEACHER_IDLE);
      },
      undefined,
      (e) => console.warn('[teacher]', e)
    );
  }

  playClip(name) {
    const clip = this.clips?.find((c) => c.name === name);
    if (!clip || this.currentClip === name) return;
    const action = this.mixer.clipAction(clip);
    action.reset().fadeIn(0.3).play();
    this.currentAction?.fadeOut(0.3);
    this.currentAction = action;
    this.currentClip = name;
  }

  setErrorMode(on) {
    this.errorProps.group.visible = on;
    this.students?.setVisible(on);
  }

  update(dt, modelYankPos, eye) {
    this.t += dt;
    const head = this.teacher.userData.head;
    if (head) head.rotation.x = this.talking ? Math.sin(this.t * 9) * 0.04 : 0;
    if (this.mixer) {
      this.playClip(this.talking ? CONFIG.TEACHER_TALK : CONFIG.TEACHER_IDLE);
      this.mixer.update(dt);
    }
    this.guide.talking = this.narrating;
    this.guide.update(dt, this.t, eye);
    if (this.errorProps.group.visible) {
      this.shakeTube.rotation.z = Math.sin(this.t * 18) * 0.25;
      this.shakeTube.position.x = LAYOUT.errorTube.x + Math.sin(this.t * 9) * 0.02;
      if (modelYankPos) this.yankHand.position.copy(modelYankPos);
    }
  }
}
