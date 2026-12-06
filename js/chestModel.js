import * as THREE from 'three';
import { CONFIG } from './config.js';
import { makeLabel } from './textPanel.js';

const R = 0.085; // نصف قطر القارورة
const NECK_Y = 0.165; // مستوى أعناق البالونات
const WATER_BASE = 0.31;

function mat(color, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.0, ...extra });
}

function cylinderBetween(a, b, radius, material) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 12), material);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return m;
}

/**
 * نموذج صدر الإنسان من كراسة التجارب: قارورة بلاستيكية مقطوعة القاع، سدادة بثقبين،
 * أنبوب Y ينتهي ببالونين، غشاء مطاطي في القاع مثبت برباط، وأنبوب زجاجي فيه ماء ملون.
 * pull: +1 الغشاء مسحوب لأسفل، −1 مدفوع لأعلى. squeeze: 0..1 ضغط جوانب القارورة.
 */
export class ChestModel {
  constructor() {
    this.group = new THREE.Group();
    this.group.scale.setScalar(CONFIG.MODEL_SCALE);
    this.parts = {}; // key -> [meshes]
    this.anchors = {}; // key -> Vector3 محلي لوضع البطاقات
    this.pull = 0;
    this.squeeze = 0;
    this.inflate = 0.5;
    this.dragging = null; // 'pull' | 'squeeze' | null
    this.scripted = null; // {prop, value, until}
    this.yank = false;
    this.time = 0;
    this.flags = { pulled: false, pushed: false, squeezed: false, released: false };
    this.labels = [];
    this.build();
  }

  add(key, mesh, anchor) {
    mesh.userData.part = key;
    (this.parts[key] ||= []).push(mesh);
    if (anchor && !this.anchors[key]) this.anchors[key] = anchor;
    return mesh;
  }

  build() {
    const g = this.group;

    // القارورة
    const prof = [
      [R, 0], [R, 0.2], [R * 0.95, 0.23], [0.06, 0.265], [0.032, 0.295], [0.026, 0.31], [0.026, 0.335],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    this.bottle = new THREE.Mesh(
      new THREE.LatheGeometry(prof, 48),
      mat(0xcfe9ff, { transparent: true, opacity: 0.22, roughness: 0.1, side: THREE.DoubleSide, depthWrite: false })
    );
    this.bottle.renderOrder = 2;
    this.bottle.userData.lowPriority = true;
    g.add(this.add('bottle', this.bottle, new THREE.Vector3(-R - 0.02, 0.24, 0)));

    // الهواء داخل القارورة (يمثل التجويف الصدري)
    this.air = new THREE.Mesh(
      new THREE.CylinderGeometry(R * 0.82, R * 0.82, 0.17, 32),
      mat(0x7fd8ff, { transparent: true, opacity: 0.07, depthWrite: false })
    );
    this.air.position.y = 0.1;
    this.air.userData.lowPriority = true;
    g.add(this.add('air', this.air, new THREE.Vector3(-0.03, 0.06, R)));

    // السدادة
    const stopper = new THREE.Mesh(new THREE.CylinderGeometry(0.031, 0.027, 0.032, 24), mat(0x3a3a3a, { roughness: 0.9 }));
    stopper.position.y = 0.348;
    g.add(this.add('stopper', stopper, new THREE.Vector3(-0.05, 0.36, 0)));

    // أنبوب Y
    const glass = mat(0xe8f6ff, { transparent: true, opacity: 0.55, roughness: 0.05 });
    const yMat = mat(0xd8d8d8, { roughness: 0.3 });
    const top = new THREE.Vector3(-0.006, 0.39, 0);
    const fork = new THREE.Vector3(-0.006, 0.215, 0);
    g.add(this.add('ytube', cylinderBetween(top, fork, 0.0065, yMat), new THREE.Vector3(-0.07, 0.25, 0)));
    this.balloons = [];
    this.ties = [];
    for (const sx of [-1, 1]) {
      const neck = new THREE.Vector3(sx * 0.036, NECK_Y + 0.008, 0);
      g.add(this.add('ytube', cylinderBetween(fork, neck, 0.006, yMat)));
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.028, 24, 18), mat(0xff6f8f, { roughness: 0.35, transparent: true, opacity: 0.92 }));
      b.position.set(sx * 0.036, NECK_Y - 0.03, 0);
      g.add(this.add('balloons', b, new THREE.Vector3(0.0, 0.11, 0.05)));
      this.balloons.push(b);
      const tie = new THREE.Mesh(new THREE.TorusGeometry(0.0075, 0.0022, 8, 20), mat(0xfff2c2));
      tie.rotation.x = Math.PI / 2;
      tie.position.set(sx * 0.036, NECK_Y, 0);
      g.add(this.add('string', tie, new THREE.Vector3(0.07, NECK_Y + 0.01, 0)));
      this.ties.push(tie);
    }

    // الأنبوب الزجاجي بالماء الملون (يمر من الثقب الثاني في السدادة)
    const L = 0.13, Rt = 0.18;
    const path = new THREE.CatmullRomCurve3(
      [
        [0.012, 0.3], [0.012, 0.4], [0.03, 0.43], [0.08, 0.435], [0.115, 0.43], [L, 0.4],
        [L, 0.3], [L, 0.245], [0.14, 0.222], [0.155, 0.215], [0.17, 0.222], [Rt, 0.245], [Rt, 0.3], [Rt, 0.4],
      ].map(([x, y]) => new THREE.Vector3(x, y, 0)),
      false,
      'centripetal'
    );
    const tube = new THREE.Mesh(new THREE.TubeGeometry(path, 120, 0.0068, 10, false), glass.clone());
    tube.material.depthWrite = false;
    tube.renderOrder = 3;
    g.add(this.add('glassTube', tube, new THREE.Vector3(0.2, 0.44, 0)));
    const waterMat = mat(0x2f6bff, { emissive: 0x0b2a88, emissiveIntensity: 0.4, roughness: 0.2 });
    const col = () => new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0048, 1, 10), waterMat);
    this.waterL = col();
    this.waterR = col();
    this.waterL.position.x = L;
    this.waterR.position.x = Rt;
    g.add(this.add('glassTube', this.waterL), this.add('glassTube', this.waterR));
    const bottom = cylinderBetween(new THREE.Vector3(L, 0.24, 0), new THREE.Vector3(Rt, 0.24, 0), 0.0048, waterMat);
    bottom.position.y = 0.232;
    g.add(this.add('glassTube', bottom));
    // الحامل: قاعدة على الطاولة، وعمود، وحلقة تمسك القارورة فيبقى الغشاء معلقاً فوق الطاولة
    const RL = CONFIG.MODEL_RAISE / CONFIG.MODEL_SCALE;
    const metal = mat(0x9aa2ab, { metalness: 0.8, roughness: 0.3 });
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.24 + RL, 0.02), mat(0x8a6a4a));
    stand.position.set(0.155, (0.24 - RL) / 2, -0.012);
    g.add(stand);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.012, 0.1), mat(0x2c3036, { roughness: 0.6 }));
    base.position.set(0.03, -RL + 0.006, -0.13);
    g.add(base);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.26 + RL, 12), metal);
    rod.position.set(-0.03, (0.26 - RL) / 2, -0.15);
    g.add(rod);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R + 0.006, 0.004, 8, 40), metal);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.17;
    g.add(ring);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.008, 0.15 - R), metal);
    arm.position.set(-0.03, 0.17, -(0.15 + R) / 2);
    g.add(arm);

    // الغشاء المطاطي (يمثل الحجاب الحاجز)
    const mPts = [];
    for (let i = 0; i <= 14; i++) mPts.push(new THREE.Vector2((R * 1.04 * i) / 14, 0));
    this.membraneGeo = new THREE.LatheGeometry(mPts, 40);
    const pos = this.membraneGeo.attributes.position;
    this.membraneR = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) this.membraneR[i] = Math.hypot(pos.getX(i), pos.getZ(i)) / (R * 1.04);
    this.membrane = new THREE.Mesh(this.membraneGeo, mat(0xe0a060, { side: THREE.DoubleSide, roughness: 0.7 }));
    g.add(this.add('membrane', this.membrane, new THREE.Vector3(-R - 0.03, -0.01, 0.02)));
    this.knob = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.022, 20), mat(0x8a4b1e, { roughness: 0.6 }));
    this.knob.userData.drag = 'pull';
    g.add(this.add('membrane', this.knob));
    // مقبض أكبر غير مرئي يسهل الإمساك بالذراع
    this.knobGrip = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
    this.knobGrip.userData.drag = 'pull';
    g.add(this.add('membrane', this.knobGrip));

    // الرباط المطاطي
    const band = new THREE.Mesh(new THREE.TorusGeometry(R * 1.035, 0.0045, 8, 48), mat(0x2d6a3e));
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.012;
    g.add(this.add('rubberBand', band, new THREE.Vector3(R + 0.04, 0.0, 0.02)));

    // جوانب القارورة: مقبضان للضغط (يمثلان الأضلاع وجدار الصدر)
    this.pads = [];
    for (const sx of [-1, 1]) {
      const pad = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.012, 0.08, 6, 12),
        mat(0xffb347, { transparent: true, opacity: 0.85, emissive: 0x442200 })
      );
      pad.position.set(sx * (R + 0.014), 0.1, 0);
      pad.userData.drag = 'squeeze';
      pad.userData.side = sx;
      g.add(this.add('sides', pad, new THREE.Vector3(R + 0.05, 0.16, 0)));
      this.pads.push(pad);
    }

    this.setMembrane(0);
    this.update(0);
  }

  setMembrane(pull) {
    const pos = this.membraneGeo.attributes.position;
    const depth = 0.05 * pull;
    for (let i = 0; i < pos.count; i++) {
      const r = this.membraneR[i];
      pos.setY(i, -depth * (1 - r * r));
    }
    pos.needsUpdate = true;
    this.membraneGeo.computeVertexNormals();
    this.knob.position.y = -depth - 0.011;
    this.knobGrip.position.y = this.knob.position.y - 0.01;
  }

  /** تحريك آلي (لأزرار المتصفح): يثبت القيمة لمدة ثم يترك النابض يعيدها */
  animate(prop, value, hold = 1.4) {
    this.scripted = { prop, value, until: this.time + hold };
  }

  update(dt) {
    this.time += dt;
    const k = 1 - Math.exp(-dt * 6);
    if (this.scripted && this.time > this.scripted.until) this.scripted = null;
    if (this.yank) {
      // مشهد الخطأ: شد عنيف للغشاء
      this.pull = 1.25 + 0.35 * Math.sin(this.time * 14);
      this.membrane.material.color.setRGB(0.9 + 0.1 * Math.sin(this.time * 14), 0.35, 0.25);
    } else {
      this.membrane.material.color.set(0xe0a060);
      if (this.scripted?.prop === 'pull') this.pull += (this.scripted.value - this.pull) * k;
      else if (this.dragging !== 'pull') this.pull += (0 - this.pull) * k * 0.7;
      if (this.scripted?.prop === 'squeeze') this.squeeze += (this.scripted.value - this.squeeze) * k;
      else if (this.dragging !== 'squeeze') this.squeeze += (0 - this.squeeze) * k * 0.6;
    }
    this.pull = THREE.MathUtils.clamp(this.pull, -1, this.yank ? 1.6 : 1);
    this.squeeze = THREE.MathUtils.clamp(this.squeeze, 0, 1);

    if (this.pull > 0.7) this.flags.pulled = true;
    if (this.pull < -0.7) this.flags.pushed = true;
    if (this.squeeze > 0.7) this.flags.squeezed = true;
    if (this.flags.squeezed && this.squeeze < 0.15) this.flags.released = true;

    this.setMembrane(this.yank ? this.pull : this.pull);

    // تغير الحيز داخل القارورة
    const dV = 0.55 * Math.min(this.pull, 1) - 0.75 * this.squeeze;
    const target = THREE.MathUtils.clamp(0.5 + 0.55 * dV, 0, 1);
    this.inflate += (target - this.inflate) * k;
    const s = 0.55 + 0.8 * this.inflate;
    for (const b of this.balloons) {
      b.scale.set(s, s * 1.2, s);
      b.position.y = NECK_Y - 0.028 * 1.2 * s;
    }
    const sx = 1 - 0.2 * this.squeeze;
    this.bottle.scale.x = sx;
    this.air.scale.x = sx;
    this.pads.forEach((p) => (p.position.x = p.userData.side * (R * sx + 0.014)));

    const h = CONFIG.WATER_DIRECTION * 0.05 * dV;
    this.setWater(this.waterL, WATER_BASE + h);
    this.setWater(this.waterR, WATER_BASE - h);

    for (const l of this.labels) l.sprite.position.copy(this.anchors[l.key]);
  }

  setWater(m, level) {
    const bottom = 0.235;
    const hgt = Math.max(0.005, level - bottom);
    m.scale.y = hgt;
    m.position.y = bottom + hgt / 2;
  }

  /** بدء السحب من مقبض: يرجع دالة تُستدعى بإزاحة العالم */
  beginDrag(mesh) {
    const kind = mesh.userData.drag;
    if (!kind) return null;
    this.dragging = kind;
    this.scripted = null;
    const start = { pull: this.pull, squeeze: this.squeeze };
    const scale = this.group.getWorldScale(new THREE.Vector3()).x;
    if (kind === 'pull') {
      return (delta) => {
        this.pull = THREE.MathUtils.clamp(start.pull - delta.y / scale / 0.05, -1, 1);
      };
    }
    const side = mesh.userData.side;
    return (delta) => {
      // التحريك نحو مركز القارورة = ضغط
      this.squeeze = THREE.MathUtils.clamp(start.squeeze + (-side * delta.x) / scale / (R * 0.2), 0, 1);
    };
  }

  endDrag() {
    this.dragging = null;
  }

  resetFlags() {
    this.flags = { pulled: false, pushed: false, squeezed: false, released: false };
  }

  meshes(keys) {
    return (keys || Object.keys(this.parts)).flatMap((k) => this.parts[k] || []);
  }

  highlight(key, color = null) {
    for (const m of this.parts[key] || []) {
      if (!m.material?.emissive) continue;
      if (m.userData.baseEmissive === undefined) m.userData.baseEmissive = m.material.emissive.getHex();
      m.material.emissive.setHex(color ?? m.userData.baseEmissive);
    }
  }

  clearHighlights() {
    for (const k of Object.keys(this.parts)) this.highlight(k, null);
  }

  attachLabel(key, text, opts) {
    const sprite = makeLabel(text, { size: 0.022, ...opts });
    this.group.add(sprite);
    this.labels.push({ key, sprite });
    sprite.position.copy(this.anchors[key] || new THREE.Vector3());
    return sprite;
  }

  clearLabels() {
    for (const l of this.labels) {
      this.group.remove(l.sprite);
      l.sprite.material.map.dispose();
      l.sprite.material.dispose();
    }
    this.labels = [];
  }

  worldAnchor(key) {
    const v = (this.anchors[key] || new THREE.Vector3(0, 0.2, 0)).clone();
    return this.group.localToWorld(v);
  }
}
