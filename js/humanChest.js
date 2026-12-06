import * as THREE from 'three';
import { makeLabel } from './textPanel.js';

/**
 * صدر إنسان شفاف مبسط: رئتان، حجاب حاجز، أضلاع، قصبة هوائية، وسهم لاتجاه الهواء.
 * phase: 0 = نهاية الزفير، 1 = نهاية الشهيق. mode: 'still' | 'breathe'
 */
export class HumanChest {
  constructor() {
    this.group = new THREE.Group();
    this.phase = 0;
    this.mode = 'still';
    this.t = 0;
    this.labels = [];
    this.build();
  }

  build() {
    const g = this.group;
    const skin = new THREE.MeshStandardMaterial({
      color: 0xf2c9a8, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, roughness: 0.6,
    });
    const prof = [
      [0.0, 0.0], [0.15, 0.0], [0.17, 0.08], [0.18, 0.22], [0.19, 0.36], [0.17, 0.46], [0.09, 0.52], [0.06, 0.6], [0.0, 0.6],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    this.torso = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), skin);
    this.torso.scale.z = 0.62;
    this.torso.renderOrder = 4;
    g.add(this.torso);

    const lungMat = new THREE.MeshStandardMaterial({ color: 0xff8fa3, roughness: 0.55, emissive: 0x3a0a14 });
    this.lungs = [];
    for (const sx of [-1, 1]) {
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.075, 28, 20), lungMat);
      l.scale.set(0.85, 1.45, 0.75);
      l.position.set(sx * 0.07, 0.33, 0);
      g.add(l);
      this.lungs.push(l);
    }
    const trachea = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.014, 0.16, 12),
      new THREE.MeshStandardMaterial({ color: 0xe9d6c9, roughness: 0.4 })
    );
    trachea.position.y = 0.5;
    g.add(trachea);

    // الحجاب الحاجز: قبة
    this.diaphragm = new THREE.Mesh(
      new THREE.SphereGeometry(0.17, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2.6),
      new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.6, side: THREE.DoubleSide, emissive: 0x330000 })
    );
    this.diaphragm.scale.z = 0.62;
    g.add(this.diaphragm);

    // الأضلاع
    const ribMat = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.5 });
    this.ribs = [];
    for (let i = 0; i < 6; i++) {
      const y = 0.43 - i * 0.045;
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.165 + i * 0.004, 0.0055, 6, 40, Math.PI * 1.5), ribMat);
      rib.rotation.x = Math.PI / 2;
      rib.rotation.z = Math.PI * 0.75 + Math.PI; // الفتحة للخلف
      const pivot = new THREE.Group();
      pivot.position.set(0, y, -0.1);
      pivot.scale.z = 0.62;
      rib.position.set(0, 0, 0.1 / 0.62);
      pivot.add(rib);
      g.add(pivot);
      this.ribs.push(pivot);
    }

    // سهم الهواء
    const arrowMat = new THREE.MeshBasicMaterial({ color: 0x4fc3ff });
    this.arrow = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.08, 10), arrowMat);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.04, 14), arrowMat);
    head.position.y = -0.06;
    head.rotation.x = Math.PI;
    this.arrow.add(shaft, head);
    this.arrow.position.set(0, 0.66, 0.0);
    g.add(this.arrow);
    this.applyPhase(0);
  }

  applyPhase(p) {
    this.phase = p;
    this.diaphragm.position.y = 0.2 - 0.06 * p; // ينقبض وينزل في الشهيق
    this.diaphragm.scale.y = 1 - 0.45 * p;
    const ls = 1 + 0.16 * p;
    for (const l of this.lungs) l.scale.set(0.85 * ls, 1.45 * (1 + 0.12 * p), 0.75 * ls);
    for (const r of this.ribs) r.rotation.x = -0.16 * p; // الأضلاع لأعلى وللخارج
    this.torso.scale.set(1 + 0.05 * p, 1, 0.62 * (1 + 0.07 * p));
  }

  update(dt) {
    this.t += dt;
    if (this.mode === 'breathe') {
      const s = (Math.sin(this.t * 1.4) + 1) / 2;
      const prev = this.phase;
      this.applyPhase(s);
      const inhaling = s > prev;
      this.arrow.visible = true;
      this.arrow.rotation.z = inhaling ? 0 : Math.PI; // لأسفل = داخل
      this.arrow.position.y = inhaling ? 0.66 : 0.62;
      if (this.stateLabel) this.stateLabel.material.opacity = 1;
      if (inhaling !== this.inhaling) {
        this.inhaling = inhaling;
        this.setStateLabel(inhaling ? 'شهيق: الحجاب الحاجز ينقبض وينزل' : 'زفير: الحجاب الحاجز ينبسط ويرتفع');
      }
    } else {
      this.arrow.visible = false;
    }
  }

  setStateLabel(text) {
    if (this.stateLabel) {
      this.group.remove(this.stateLabel);
      this.stateLabel.material.map.dispose();
    }
    this.stateLabel = makeLabel(text, { size: 0.045 });
    this.stateLabel.position.set(0, 0.78, 0);
    this.group.add(this.stateLabel);
  }

  setMode(mode) {
    this.mode = mode;
    if (mode !== 'breathe') {
      this.applyPhase(0);
      if (this.stateLabel) {
        this.group.remove(this.stateLabel);
        this.stateLabel = null;
      }
      this.inhaling = undefined;
    }
  }

  showPartLabels(on) {
    for (const l of this.labels) this.group.remove(l);
    this.labels = [];
    if (!on) return;
    const add = (t, x, y) => {
      const s = makeLabel(t, { size: 0.035 });
      s.position.set(x, y, 0.15);
      this.group.add(s);
      this.labels.push(s);
    };
    add('الرئتان', 0.25, 0.36);
    add('الحجاب الحاجز', -0.25, 0.16);
    add('القصبة الهوائية', 0.18, 0.55);
    add('الأضلاع', -0.25, 0.42);
  }
}
