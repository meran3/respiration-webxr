import * as THREE from 'three';
import { CONFIG } from './config.js';
import { SHOTS, DEFAULT_SHOT, PART_NAMES } from './shots.js';
import { findErrorsFraction } from './scoring.js';
import { LAYOUT } from './lab.js';
import { makeLabel } from './textPanel.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و'];

class Narration {
  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'auto';
  }
  play(id) {
    this.stop();
    return new Promise((resolve) => {
      const a = this.audio;
      const done = () => {
        a.onended = a.onerror = null;
        this.onEnd?.();
        resolve();
      };
      a.onended = done;
      a.onerror = done;
      a.src = CONFIG.AUDIO_DIR + id + '.mp3';
      this.onStart?.();
      a.play().catch(done);
    });
  }
  stop() {
    if (!this.audio.paused) this.audio.pause();
    this.onEnd?.();
  }
}

export class Flow {
  constructor({ pkg, scorer, panel, lab, model, human, input, panelHandler, loco }) {
    Object.assign(this, { pkg, scorer, panel, lab, model, human, input, panelHandler, loco });
    this.cards = new Map(pkg.knowledge_cards.map((c) => [c.id, c]));
    this.rulesScenes = new Map(pkg.scoring.scenes.map((s) => [s.id, s]));
    this.items = new Map(pkg.scoring.scenes.flatMap((s) => s.items.map((i) => [i.id, i])));
    this.memory = {};
    this.narration = new Narration();
    this.narration.onStart = () => {
      this.lab.talking = this.currentSpeakerIsTeacher;
      this.lab.narrating = true;
    };
    this.narration.onEnd = () => {
      this.lab.talking = false;
      this.lab.narrating = false;
    };
    this.extraHandlers = [];
  }

  // ---------- أدوات عامة ----------
  setHandlers(...extra) {
    this.extraHandlers = extra;
    this.input.setHandlers([this.panelHandler, ...extra]);
  }

  /** يعرض محتوى ويعيد معرف أول زر يُضغط من قائمة المعرفات المقبولة */
  ask(content, accept = null) {
    this.panel.set(content);
    return new Promise((resolve) => {
      this.panel.onButton = (id) => {
        if (accept && !accept.includes(id)) return this.onOtherButton?.(id);
        resolve(id);
      };
    });
  }

  header(scene, shot) {
    const total = this.pkg.scenes.length;
    return `المشهد ${scene.index} من ${total} · ${scene.title}` + (shot ? `  —  ${shot.title}` : '');
  }

  speaker(shot) {
    return shot.speaker?.kind === 'character' ? 'معلم العلوم' : 'الراوي';
  }

  orb(where) {
    const t = this.lab.orbTarget;
    if (where === 'model') t.copy(this.model.worldAnchor('balloons')).add(new THREE.Vector3(0, 0.35, 0.05));
    else if (where === 'human') t.copy(LAYOUT.human).add(new THREE.Vector3(0.25, 0.85, 0.1));
    else if (where === 'teacher') t.copy(LAYOUT.teacher).add(new THREE.Vector3(0.35, 2.0, 0.2));
    else if (where === 'table') t.set(-0.4, 1.8, -1.55); // فوق الطاولة البعيدة، لا أمام وجه المتعلم
    else t.copy(LAYOUT.screen).add(new THREE.Vector3(1.4, 0.6, 0.3));
  }

  prepareShot(scene, shot, cfg) {
    this.currentSpeakerIsTeacher = shot.speaker?.kind === 'character';
    this.lab.screen.set(scene.title, shot.on_screen_text || shot.title);
    this.orb(cfg.orb);
    this.human.group.visible = !!cfg.human;
    this.lab.humanStand.visible = !!cfg.human;
    this.human.setMode(cfg.human === 'breathe' ? 'breathe' : 'still');
    this.human.showPartLabels(cfg.human === 'still');
    this.model.clearHighlights();
    this.model.clearLabels();
    this.model.resetFlags();
    this.model.yank = false;
    this.lab.setErrorMode(false);
    this.setHandlers();
    this.panel.onButton = null;
    this.narration.play(shot.id);
  }

  base(scene, shot, extra = {}) {
    return { header: this.header(scene, shot), speaker: this.speaker(shot), voice: shot.voice, ...extra };
  }

  // ---------- التشغيل ----------
  async run(startScene = 1) {
    this.lab.screen.set('المختبر العلمي التطبيقي الغامر', this.pkg.project.title);
    const start = await this.ask(
      {
        header: 'تحدي الأمد · مختبر العلوم الغامر',
        title: this.pkg.project.title,
        body: [
          'العلوم · الصف الثاني المتوسط',
          'ستبني فهمك لعملية التنفس بنموذج صدر الإنسان: تسحب الغشاء وتضغط القارورة وتلاحظ ما يحدث للبالونات.',
          'المدة قرابة 11 دقيقة. استعمل الشعاع والزناد في النظارة، أو الفأرة في المتصفح.',
        ],
        note: 'حقوق النماذج: أسطوانة الغاز — Alexander Troianovskyi، والمجهر — VeeRuby Technologies (CC BY 4.0، بتعديل الخامات). بقية النماذج CC0 أو من مكتبة الأمد.',
        buttons: [{ id: 'start', label: 'ابدأ التجربة', kind: 'action' }],
      },
      ['start']
    );
    void start;
    await this.loco?.goTo('bench'); // يمشي المتعلم من الباب إلى طاولة العمل
    for (const scene of this.pkg.scenes) {
      if (scene.index < startScene) continue;
      await this.sceneIntro(scene);
      for (const shot of scene.shots) await this.playShot(scene, shot);
    }
    this.narration.stop();
    await this.results();
  }

  async sceneIntro(scene) {
    this.lab.screen.set('المشهد ' + scene.index, scene.title);
    this.human.group.visible = false;
    this.lab.humanStand.visible = false;
    this.setHandlers();
    const rules = this.rulesScenes.get(scene.id);
    const body = [scene.environment?.delta].filter(Boolean);
    if (rules?.purpose === 'summative') body.push('في هذا المشهد إجابة واحدة لكل سؤال، بدون تلميحات.');
    await this.ask(
      {
        header: `المشهد ${scene.index} من ${this.pkg.scenes.length}`,
        title: scene.title,
        body,
        buttons: [{ id: 'go', label: 'متابعة', kind: 'action' }],
      },
      ['go']
    );
  }

  async playShot(scene, shot) {
    const cfg = { ...DEFAULT_SHOT, ...(SHOTS[shot.id] || {}) };
    this.prepareShot(scene, shot, cfg);
    const track = shot.track?.[0];
    const item = track ? this.items.get(track.item_id) : null;
    const rules = this.rulesScenes.get(scene.id);
    const pattern = cfg.kind || shot.interaction_pattern;

    if (cfg.kind === 'findErrors') await this.findErrors(scene, shot, cfg, item, rules);
    else if (cfg.kind === 'inspect') await this.inspect(scene, shot, cfg);
    else if (cfg.kind === 'order') await this.order(scene, shot, cfg, item, rules);
    else if (cfg.kind === 'interact') {
      await this.interact(scene, shot, cfg);
      await this.mcq(scene, shot, item, rules, cfg);
    } else if (cfg.kind === 'match') {
      await this.match(scene, shot, cfg);
      await this.mcq(scene, shot, item, rules, cfg);
    } else if (cfg.kind === 'selfExplain') await this.selfExplain(scene, shot, cfg, item);
    else if (shot.options?.length) await this.mcq(scene, shot, item, rules, cfg);
    else await this.ask(this.base(scene, shot, { buttons: [{ id: 'next', label: 'متابعة', kind: 'action' }] }), ['next']);
    void pattern;
    this.narration.stop();
  }

  // ---------- سؤال اختيار من متعدد ----------
  async mcq(scene, shot, item, rules, cfg) {
    const opts = shot.options;
    const correctId = opts.find((o) => o.value === 1)?.id;
    const recordOnly = item?.recorded_only;
    const prediction = !recordOnly && opts.filter((o) => o.value !== 1).every((o) => o.feedback.startsWith('ستختبر'));
    const summative = rules?.purpose === 'summative';
    const factors = rules?.attempt_factors || [1];
    const maxAttempts = recordOnly || prediction || summative ? 1 : Math.max(1, factors.findIndex((f) => f === 0) === -1 ? factors.length : factors.findIndex((f) => f === 0));
    const hintsAllowed = rules?.hints_allowed && !recordOnly && !prediction;

    let attempt = 1;
    let hintsUsed = 0;
    let note = null;
    const states = {};
    const body = [];
    if (cfg.recall && this.memory[cfg.recall]) body.push('فرضيتك كانت: «' + this.memory[cfg.recall] + '»');
    const draw = (finished) => {
      const buttons = opts.map((o, i) => ({
        id: o.id,
        label: o.text,
        badge: LETTERS[i] + ')',
        state: states[o.id] || (finished ? 'disabled' : undefined),
      }));
      if (!finished && hintsAllowed && hintsUsed < 2) buttons.push({ id: 'hint', label: hintsUsed ? 'تلميح آخر' : 'تلميح', kind: 'action' });
      if (finished) buttons.push({ id: 'next', label: 'متابعة', kind: 'action' });
      this.panel.set(this.base(scene, shot, { body, note: note?.text, noteColor: note?.color, buttons }));
    };
    draw(false);

    return new Promise((resolve) => {
      let finished = false;
      this.panel.onButton = (id) => {
        if (id === 'next' && finished) return resolve();
        if (finished) return;
        if (id === 'hint') {
          hintsUsed++;
          if (hintsUsed === 1) {
            const kc = shot.knowledge_card_ids?.map((k) => this.cards.get(k)).find(Boolean);
            note = { text: kc ? 'تلميح: ' + kc.text : cfg.hint || 'تلميح: راجع ما لاحظته في النموذج.' };
          } else {
            const wrong = opts.find((o) => o.id !== correctId && !states[o.id]);
            if (wrong) states[wrong.id] = 'disabled';
            note = { text: 'تلميح: استبعدنا خياراً غير صحيح.' };
          }
          return draw(false);
        }
        const opt = opts.find((o) => o.id === id);
        if (!opt) return;
        const ok = opt.value === 1;
        if (recordOnly || prediction) {
          states[id] = 'selected';
          note = { text: opt.feedback };
          if (item) this.scorer.record(item.id, { fraction: ok ? 1 : 0, attempt, hintsUsed, response: opt.text, correct: ok });
          if (cfg.remember) this.memory[cfg.remember] = opt.text;
          finished = true;
          return draw(true);
        }
        this.input.haptic?.(ok || recordOnly || prediction ? 'ok' : 'no');
        if (ok) {
          states[id] = 'correct';
          note = { text: opt.feedback, color: 'rgba(31, 143, 90, 0.25)' };
          if (item) this.scorer.record(item.id, { fraction: 1, attempt, hintsUsed, response: opt.text, correct: true });
          finished = true;
          return draw(true);
        }
        states[id] = 'wrong';
        if (attempt >= maxAttempts) {
          states[correctId] = 'correct';
          note = { text: opt.feedback + (summative ? '' : ' الإجابة الصحيحة مظللة بالأخضر.'), color: 'rgba(168, 58, 58, 0.25)' };
          if (item) this.scorer.record(item.id, { fraction: 0, attempt, hintsUsed, response: opt.text, correct: false });
          finished = true;
          return draw(true);
        }
        attempt++;
        note = { text: opt.feedback + ' حاول مرة أخرى.', color: 'rgba(168, 58, 58, 0.25)' };
        draw(false);
      };
    });
  }

  // ---------- اكتشف خطأين (IP-03) ----------
  async findErrors(scene, shot, cfg, item) {
    this.model.group.position.copy(LAYOUT.modelError); // النموذج عند الطالب الذي يشد الغشاء
    this.lab.setErrorMode(true);
    this.model.yank = true;
    const st = this.lab.students?.list || [];
    const groups = {
      membrane: [...this.model.parts.membrane, this.lab.yankHand, ...(st[0] ? [st[0].wrap] : [])],
      tube: [...this.lab.errorTargets.tube, ...(st[1] ? [st[1].wrap] : [])],
      string: this.lab.errorTargets.string,
      band: this.lab.errorTargets.band,
    };
    const found = new Set();
    let falseAlarms = 0;
    let note = null;
    const shown = cfg.targets.length + cfg.distractors.length;
    const marks = [];
    const draw = (done) =>
      this.panel.set(
        this.base(scene, shot, {
          body: [`اكتشفت ${found.size} من ${cfg.targets.length}`],
          note,
          buttons: done ? [{ id: 'next', label: 'متابعة', kind: 'action' }] : [],
        })
      );
    draw(false);
    const hintTimer = setTimeout(() => {
      if (found.size < cfg.targets.length) {
        note = cfg.hint;
        draw(false);
      }
    }, CONFIG.FIND_ERRORS_HINT_SECONDS * 1000);
    const markAt = (obj, text, color) => {
      const s = makeLabel(text, { size: 0.04, border: color });
      const p = new THREE.Vector3();
      obj.getWorldPosition(p);
      s.position.copy(p).add(new THREE.Vector3(0, 0.12, 0.05));
      this.lab.root.add(s);
      marks.push(s);
      return s;
    };

    await new Promise((resolve) => {
      const handlers = Object.entries(groups).map(([key, objects]) => ({
        objects,
        click: (hit) => {
          const target = cfg.targets.find((t) => t.key === key);
          if (target) {
            if (found.has(key)) return;
            found.add(key);
            this.input.haptic?.('ok');
            markAt(hit.object, '✓ ' + target.found, '#3ddc84');
            if (key === 'membrane') this.model.yank = false;
            if (found.size === cfg.targets.length) {
              clearTimeout(hintTimer);
              const kc = this.cards.get(shot.knowledge_card_ids?.[0]);
              note = kc ? kc.text : null;
              draw(true);
              this.panel.onButton = (id) => id === 'next' && resolve();
            } else draw(false);
          } else {
            falseAlarms++;
            this.input.haptic?.('no');
            const s = markAt(hit.object, 'ليس خطأ سلامة', '#ff6b6b');
            setTimeout(() => {
              this.lab.root.remove(s);
            }, 1500);
          }
        },
      }));
      this.setHandlers(...handlers);
    });
    clearTimeout(hintTimer);
    const fraction = findErrorsFraction(this.pkg.scoring.config, { found: found.size, targets: cfg.targets.length, falseAlarms, shown });
    if (item) this.scorer.record(item.id, { fraction, response: { found: [...found], falseAlarms }, correct: fraction > 0 });
    for (const m of marks) this.lab.root.remove(m);
    this.lab.setErrorMode(false);
    this.model.yank = false;
    this.model.group.position.copy(LAYOUT.model);
  }

  // ---------- افحص الأدوات (IP-04) ----------
  async inspect(scene, shot, cfg) {
    const seen = new Set();
    const draw = () => {
      const done = seen.size === cfg.parts.length;
      this.panel.set(
        this.base(scene, shot, {
          body: [`المس كل جزء من النموذج لتعرف اسمه (${seen.size} من ${cfg.parts.length}).`],
          buttons: [
            ...cfg.parts.map((k) => ({ id: 'p:' + k, label: PART_NAMES[k], badge: seen.has(k) ? '✓' : '○', state: seen.has(k) ? 'correct' : undefined })),
            ...(done ? [{ id: 'next', label: 'متابعة', kind: 'action' }] : []),
          ],
        })
      );
    };
    const reveal = (k) => {
      if (seen.has(k)) {
        this.model.highlight(k, 0x225577);
        return;
      }
      seen.add(k);
      this.model.highlight(k, 0x225577);
      this.model.attachLabel(k, PART_NAMES[k]);
      draw();
    };
    draw();
    await new Promise((resolve) => {
      this.panel.onButton = (id) => {
        if (id === 'next' && seen.size === cfg.parts.length) return resolve();
        if (id.startsWith('p:')) reveal(id.slice(2));
      };
      this.setHandlers(
        ...cfg.parts.map((k) => ({
          objects: this.model.parts[k],
          hover: (hit) => this.model.highlight(k, hit ? 0x335577 : seen.has(k) ? 0x225577 : null),
          click: () => reveal(k),
        }))
      );
    });
  }

  // ---------- رتب الخطوات (IP-06) ----------
  async order(scene, shot, cfg, item, rules) {
    const factors = rules.attempt_factors;
    let attempt = 1;
    let picked = [];
    let note = null;
    let finished = false;
    const draw = () =>
      this.panel.set(
        this.base(scene, shot, {
          body: ['اختر البطاقات بالترتيب: الأولى ثم الثانية ثم...'],
          note,
          buttons: [
            ...cfg.shuffle.map((i) => {
              const pos = picked.indexOf(i);
              return {
                id: 's:' + i,
                label: cfg.steps[i],
                badge: pos >= 0 ? `(${pos + 1})` : '•',
                state: finished ? (pos >= 0 ? 'correct' : 'disabled') : pos >= 0 ? 'selected' : undefined,
              };
            }),
            ...(finished ? [{ id: 'next', label: 'متابعة', kind: 'action' }] : []),
          ],
        })
      );
    draw();
    await new Promise((resolve) => {
      this.panel.onButton = (id) => {
        if (finished) return id === 'next' && resolve();
        if (!id.startsWith('s:')) return;
        const i = Number(id.slice(2));
        if (picked.includes(i)) return;
        if (i !== picked.length) {
          this.input.haptic?.('no');
          // خطأ واحد يعيد البطاقات مع تلميح
          if (factors[Math.min(attempt, factors.length - 1)] === 0) {
            picked = cfg.steps.map((_, k) => k);
            finished = true;
            note = 'هذا هو الترتيب الصحيح كما في كراسة التجارب.';
            if (item) this.scorer.record(item.id, { fraction: 0, attempt, correct: false });
            return draw();
          }
          attempt++;
          picked = [];
          note = cfg.retryHint;
          return draw();
        }
        picked.push(i);
        if (picked.length === cfg.steps.length) {
          finished = true;
          note = 'أحسنت، هذا هو الترتيب الصحيح.';
          if (item) this.scorer.record(item.id, { fraction: 1, attempt, correct: true });
        }
        draw();
      };
    });
  }

  // ---------- تحريك النموذج (IP-04 بتفاعل) ----------
  async interact(scene, shot, cfg) {
    const model = this.model;
    model.resetFlags();
    const partKey = cfg.action;
    const dragMeshes = model.parts[partKey].filter((m) => m.userData.drag);
    const draw = (done) =>
      this.panel.set(
        this.base(scene, shot, {
          body: [cfg.instruction],
          buttons: [
            ...cfg.tasks.map((t) => ({ id: 't:' + t.flag, label: t.text, badge: model.flags[t.flag] ? '✓' : '○', state: model.flags[t.flag] ? 'correct' : 'disabled' })),
            ...(done
              ? [{ id: 'next', label: 'أجب عن السؤال', kind: 'action' }]
              : cfg.buttons.map((b) => ({ id: b.id, label: b.label, kind: 'action' }))),
          ],
        })
      );
    draw(false);
    this.setHandlers({
      objects: dragMeshes,
      hover: (hit) => model.highlight(partKey, hit ? 0x553300 : null),
      dragStart: (hit) => model.beginDrag(hit.object),
      dragEnd: () => model.endDrag(),
    });
    let last = '';
    await new Promise((resolve) => {
      let done = false;
      this.panel.onButton = (id) => {
        if (id === 'next' && done) return resolve();
        const b = cfg.buttons.find((x) => x.id === id);
        if (b) model.animate(b.prop, b.value);
      };
      const poll = setInterval(() => {
        const sig = cfg.tasks.map((t) => model.flags[t.flag]).join();
        if (sig === last) return;
        last = sig;
        done = cfg.tasks.every((t) => model.flags[t.flag]);
        draw(done);
        if (done) clearInterval(poll);
      }, 150);
    });
    // يبقى النموذج قابلاً للتحريك أثناء السؤال
    this.setHandlers(...this.extraHandlers);
  }

  // ---------- طابق الأجزاء (IP-06) ----------
  async match(scene, shot, cfg) {
    const model = this.model;
    const matched = new Set();
    let selCard = null;
    let selPart = null;
    let note = null;
    const shuffled = [3, 1, 4, 0, 2].map((i) => cfg.pairs[i]);
    const draw = () => {
      const done = matched.size === cfg.pairs.length;
      this.panel.set(
        this.base(scene, shot, {
          body: ['اختر جزءاً من صدر الإنسان، ثم المس ما يمثله في النموذج.'],
          note,
          buttons: [
            ...shuffled.map((p) => ({
              id: 'c:' + p.part,
              label: p.label + (matched.has(p.part) ? '  ←  ' + cfg.modelNames[p.part] : ''),
              state: matched.has(p.part) ? 'correct' : selCard === p.part ? 'selected' : undefined,
            })),
            ...(done ? [{ id: 'next', label: 'أجب عن السؤال', kind: 'action' }] : []),
          ],
        })
      );
    };
    const tryMatch = () => {
      if (!selCard || !selPart) return;
      if (selCard === selPart) {
        this.input.haptic?.('ok');
        matched.add(selCard);
        const p = cfg.pairs.find((x) => x.part === selCard);
        model.attachLabel(selCard, p.label, { border: '#3ddc84' });
        model.highlight(selCard, 0x114422);
        note = null;
      } else {
        this.input.haptic?.('no');
        const want = cfg.pairs.find((x) => x.part === selCard).label;
        note = `${cfg.modelNames[selPart]} لا تمثل ${want}. ${cfg.hint}`;
        model.highlight(selPart, null);
      }
      selCard = selPart = null;
      draw();
    };
    draw();
    await new Promise((resolve) => {
      this.panel.onButton = (id) => {
        if (id === 'next' && matched.size === cfg.pairs.length) return resolve();
        if (!id.startsWith('c:')) return;
        const k = id.slice(2);
        if (matched.has(k)) return;
        selCard = k;
        draw();
        tryMatch();
      };
      this.setHandlers(
        ...cfg.pairs.map((p) => ({
          objects: model.parts[p.part],
          hover: (hit) => !matched.has(p.part) && model.highlight(p.part, hit ? 0x335577 : null),
          click: () => {
            if (matched.has(p.part)) return;
            selPart = p.part;
            if (!selCard) {
              note = 'اخترت ' + cfg.modelNames[p.part] + '. الآن اختر ما يمثله من القائمة.';
              draw();
            }
            tryMatch();
          },
        }))
      );
    });
    this.setHandlers();
  }

  // ---------- اشرح بلسانك (AM-11) ----------
  async selfExplain(scene, shot, cfg, item) {
    await this.ask(
      this.base(scene, shot, {
        voice: cfg.prompt,
        body: ['قلها بصوت مسموع أو في نفسك، ثم اعرض الإجابة النموذجية وقيّم شرحك.'],
        buttons: [{ id: 'show', label: 'اعرض الإجابة النموذجية', kind: 'action' }],
      }),
      ['show']
    );
    const id = await this.ask(
      this.base(scene, shot, {
        voice: cfg.prompt,
        note: cfg.model,
        body: ['كيف كان شرحك مقارنة بالإجابة النموذجية؟'],
        buttons: [
          { id: 'r1', label: 'شرحي ذكر الحيز والضغط وحركة الهواء' },
          { id: 'r2', label: 'شرحي ذكر جزءاً من ذلك' },
          { id: 'r3', label: 'لم أستطع الشرح بعد' },
        ],
      }),
      ['r1', 'r2', 'r3']
    );
    const fraction = { r1: 1, r2: 0.5, r3: 0 }[id];
    if (item) this.scorer.record(item.id, { fraction, response: id, correct: fraction === 1 });
    this.narration.play(shot.id + '-closing'); // «أحسنت...» بعد أن يشرح الطالب، لا قبله
    await this.ask(
      this.base(scene, shot, { voice: cfg.closing, buttons: [{ id: 'next', label: 'عرض النتيجة', kind: 'action' }] }),
      ['next']
    );
  }

  // ---------- النتيجة ----------
  async results() {
    const s = this.scorer.summary();
    const pct = (x) => Math.round(x * 100) + '%';
    const statements = this.scorer.finalStatements();
    const payload = { type: 'nasij-result', project: this.pkg.project, summary: s, statements };
    window.nasijResult = payload;
    try {
      window.parent?.postMessage(payload, '*');
      localStorage.setItem('nasij-result-' + this.pkg.project.id, JSON.stringify(payload));
    } catch {}
    console.log('[nasij] result', payload);
    this.lab.screen.set(this.pkg.project.title, s.passed ? 'اجتزت التجربة' : 'أكمل التدريب وحاول مجدداً');
    this.human.group.visible = false;
    this.lab.humanStand.visible = false;
    const pre = s.prePost.find((p) => p.label.startsWith('القبلي'));
    const post = s.prePost.find((p) => p.label.startsWith('البعدي'));
    const mark = (v) => (v === true ? 'صحيحة' : v === false ? 'غير صحيحة' : '—');
    const body = [
      `الأداء في التجربة: ${pct(s.performance.ratio)}  (${Math.round(s.performance.got)} من ${s.performance.max})`,
      `الاختبار الختامي: ${pct(s.quiz.ratio)}  (${Math.round(s.quiz.got)} من ${s.quiz.max})`,
      `الدرجة المركبة: ${pct(s.composite)}`,
      `سؤال البداية: قبل التجربة ${mark(pre?.correct)}، وبعدها ${mark(post?.correct)}`,
    ];
    const note = s.passed
      ? 'أحسنت! اجتزت التجربة.'
      : s.criticalOpen
        ? 'لم تكتمل بنود أساسية: ' + s.openCritical.join('، ')
        : 'لم تصل إلى حد الاجتياز بعد (70% مركبة، 60% أداء، 50% اختبار).';
    for (;;) {
      const id = await this.ask(
        {
          header: 'النتيجة',
          title: s.passed ? 'اجتزت التجربة' : 'لم تجتز التجربة بعد',
          body,
          note,
          noteColor: s.passed ? 'rgba(31, 143, 90, 0.25)' : 'rgba(168, 58, 58, 0.25)',
          buttons: [
            { id: 'again', label: 'إعادة التجربة', kind: 'action' },
            ...(CONFIG.DEBUG && !this.input.renderer.xr.isPresenting ? [{ id: 'save', label: 'تنزيل النتيجة', kind: 'action' }] : []), // للاختبار فقط: ?debug
          ],
        },
        ['again', 'save']
      );
      if (id === 'again') return location.reload();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'respiration-result.json';
      a.click();
      await sleep(300);
    }
  }
}
