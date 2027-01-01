// Phaser 4 scaffold scene: a small, self-contained art-direction proof.
// It is NOT the game; it verifies the chosen stack (Phaser Graphics gradients,
// Glow + Vignette filters, ParticleEmitter, built-in TweenManager, Scale.RESIZE)
// in one place before the real renderer is built on top.
import Phaser from "phaser";

function hexPoints(cx, cy, r) {
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 180) * (60 * i - 30);
    pts.push(new Phaser.Math.Vector2(cx + r * Math.cos(a), cy + r * Math.sin(a)));
  }
  return pts;
}

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function drawLanternShape(g, R) {
  // Soft halo (radial gradient, drawn beneath the paper body).
  g.fillRadialGradient(0, 0, R * 0.2, R * 3.4, [
    { color: 0xffc25e, alpha: 0.34 },
    { color: 0xff9d3c, alpha: 0.12 },
    { color: 0xff9d3c, alpha: 0 },
  ]);
  g.fillCircle(0, 0, R * 3.4);
  // Paper body.
  g.fillRadialGradient(-R * 0.28, -R * 0.32, R * 0.08, R * 1.15, [
    { color: 0xfff6d8, offset: 0 },
    { color: 0xffc25a, offset: 0.55 },
    { color: 0xd85a2a, offset: 1 },
  ]);
  g.fillEllipse(0, 0, R * 1.72, R * 2.05);
  // Ribs.
  g.lineStyle(1, 0x8a3517, 0.35);
  g.strokeEllipse(0, 0, R * 1.72, R * 2.05);
  g.lineBetween(-R * 0.86, 0, R * 0.86, 0);
  // Cap and foot.
  g.fillStyle(0x3a2418, 1);
  g.fillRoundedRect(-R * 0.46, -R * 1.24, R * 0.92, R * 0.26, 3);
  g.fillRoundedRect(-R * 0.34, R * 0.98, R * 0.68, R * 0.2, 3);
  // Tassel.
  g.lineStyle(2, 0xe8b34a, 0.95);
  g.lineBetween(0, R * 1.18, 0, R * 1.62);
  g.fillStyle(0xe8b34a, 1);
  g.fillCircle(0, R * 1.66, R * 0.1);
}

function drawPandaToken(g, colour) {
  g.fillStyle(0x141821, 1);
  g.fillCircle(-15, -18, 7);
  g.fillCircle(15, -18, 7);
  g.fillStyle(0xfbf4e4, 1);
  g.fillCircle(0, 0, 22);
  g.fillStyle(0x141821, 1);
  g.fillEllipse(-9, -3, 11, 14);
  g.fillEllipse(9, -3, 11, 14);
  g.fillStyle(0xffffff, 1);
  g.fillCircle(-9, -5, 2.2);
  g.fillCircle(9, -5, 2.2);
  g.fillStyle(0x141821, 1);
  g.fillCircle(0, 6, 3.2);
  g.fillStyle(colour, 1);
  g.fillRoundedRect(-17, 20, 34, 9, 4);
}

export class ScaffoldScene extends Phaser.Scene {
  constructor() {
    super("Scaffold");
  }

  create() {
    this.build();

    this.onResize = (gameSize) => {
      if (!gameSize.width || !gameSize.height) return;
      if (gameSize.width === this.lastW && gameSize.height === this.lastH) return;
      this.build();
    };
    this.scale.on(Phaser.Scale.Events.RESIZE, this.onResize);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.onResize);
    });
  }

  build() {
    const W = this.scale.width;
    const H = this.scale.height;
    this.lastW = W;
    this.lastH = H;

    this.tweens.killAll();
    if (this.root) this.root.destroy(true);
    this.root = this.add.container(0, 0);

    const rng = makeRng(20261231);
    const compact = W < 640;
    const riverY = Math.round(H * 0.22);
    const riverH = Math.max(78, Math.round(H * 0.13));

    /* ---- sky ---- */
    const sky = this.add.graphics();
    sky.fillLinearGradient(0, 0, 0, H, [
      { color: 0x050b1a, offset: 0 },
      { color: 0x0c1d3a, offset: 0.45 },
      { color: 0x1a3157, offset: 1 },
    ]);
    sky.fillRect(0, 0, W, H);
    this.root.add(sky);

    const stars = this.add.graphics();
    for (let i = 0; i < 90; i++) {
      const x = rng() * W;
      const y = rng() * riverY;
      const r = 0.5 + rng() * 1.3;
      stars.fillStyle(0xfff4d6, 0.2 + rng() * 0.55);
      stars.fillCircle(x, y, r);
    }
    this.root.add(stars);

    /* ---- moon (Glow filter proof) ---- */
    const moonR = Math.max(22, Math.min(W, H) * 0.055);
    const moonX = W * 0.8;
    const moonY = riverY * 0.42;
    const moon = this.add.graphics();
    moon.fillRadialGradient(moonX, moonY, moonR * 0.4, moonR * 4.2, [
      { color: 0xffe3a1, alpha: 0.3 },
      { color: 0xffe3a1, alpha: 0 },
    ]);
    moon.fillCircle(moonX, moonY, moonR * 4.2);
    moon.fillStyle(0xfff1c9, 1);
    moon.fillCircle(moonX, moonY, moonR);
    moon.fillStyle(0xe8d3a0, 0.55);
    moon.fillCircle(moonX - moonR * 0.32, moonY - moonR * 0.18, moonR * 0.2);
    moon.fillCircle(moonX + moonR * 0.28, moonY + moonR * 0.3, moonR * 0.14);
    moon.fillCircle(moonX + moonR * 0.12, moonY - moonR * 0.42, moonR * 0.1);
    if (this.renderer.type === Phaser.WEBGL) {
      moon.enableFilters();
      moon.filters.internal.addGlow(0xffd27d, 3, 0, 1, false, 10, 28).setPaddingOverride(null);
    }
    this.root.add(moon);

    /* ---- distant hills ---- */
    const hills = this.add.graphics();
    hills.fillStyle(0x10233f, 1);
    hills.fillPoints([
      new Phaser.Math.Vector2(0, riverY),
      new Phaser.Math.Vector2(0, riverY - H * 0.07),
      new Phaser.Math.Vector2(W * 0.18, riverY - H * 0.12),
      new Phaser.Math.Vector2(W * 0.36, riverY - H * 0.055),
      new Phaser.Math.Vector2(W * 0.56, riverY - H * 0.14),
      new Phaser.Math.Vector2(W * 0.78, riverY - H * 0.06),
      new Phaser.Math.Vector2(W, riverY - H * 0.1),
      new Phaser.Math.Vector2(W, riverY),
    ], true);
    hills.fillStyle(0x16304e, 1);
    hills.fillPoints([
      new Phaser.Math.Vector2(0, riverY),
      new Phaser.Math.Vector2(0, riverY - H * 0.03),
      new Phaser.Math.Vector2(W * 0.24, riverY - H * 0.065),
      new Phaser.Math.Vector2(W * 0.48, riverY - H * 0.02),
      new Phaser.Math.Vector2(W * 0.7, riverY - H * 0.07),
      new Phaser.Math.Vector2(W, riverY - H * 0.025),
      new Phaser.Math.Vector2(W, riverY),
    ], true);
    this.root.add(hills);

    /* ---- river ---- */
    const river = this.add.graphics();
    river.fillLinearGradient(0, riverY, 0, riverY + riverH, [0x0a2b3f, 0x15516c, 0x0c3147]);
    river.fillRect(0, riverY, W, riverH);
    river.lineStyle(1.5, 0x9fdcf5, 0.25);
    for (let i = 0; i < 5; i++) {
      const base = riverY + riverH * (0.16 + i * 0.17);
      const pts = [];
      for (let x = 0; x <= W; x += 14) {
        pts.push(new Phaser.Math.Vector2(x, base + Math.sin(x * 0.016 + i * 1.9) * (2 + i * 0.6)));
      }
      river.strokePoints(pts, false);
    }
    river.fillStyle(0x040b16, 0.55);
    river.fillRect(0, riverY, W, 4);
    river.fillRect(0, riverY + riverH - 4, W, 4);
    this.root.add(river);

    /* ---- floating lanterns (built-in tweens) ---- */
    const lanternR = compact ? 13 : 17;
    const lanterns = compact ? [0.2, 0.56, 0.84] : [0.14, 0.37, 0.63, 0.88];
    lanterns.forEach((frac, i) => {
      const holder = this.add.container(W * frac, riverY + riverH * (0.42 + (i % 2) * 0.16));
      const g = this.add.graphics();
      drawLanternShape(g, lanternR);
      holder.add(g);
      this.root.add(holder);
      this.tweens.add({
        targets: holder,
        y: holder.y + (6 + i * 2),
        angle: i % 2 ? 4 : -4,
        duration: 1900 + i * 260,
        ease: "Sine.easeInOut",
        yoyo: true,
        repeat: -1,
      });
    });

    /* ---- fireflies / pollen particles ---- */
    if (!this.textures.exists("spark")) {
      const dot = this.make.graphics({}, false);
      dot.fillStyle(0xffffff, 1);
      dot.fillCircle(8, 8, 8);
      dot.generateTexture("spark", 16, 16);
      dot.destroy();
    }
    const fireflies = this.add.particles(0, 0, "spark", {
      x: { min: 0, max: W },
      y: { min: riverY + riverH, max: H * 0.95 },
      lifespan: { min: 2600, max: 5200 },
      speedX: { min: -14, max: 14 },
      speedY: { min: -20, max: 6 },
      scale: { start: 0.32, end: 0 },
      alpha: { start: 0.85, end: 0 },
      tint: 0xffe08a,
      blendMode: "ADD",
      frequency: 190,
      quantity: 1,
    });
    this.root.add(fireflies);

    /* ---- meadow: seven pointy-top hexes ---- */
    const R = Math.max(30, Math.min((W - 24) / 9.2, H / 7.2, 62));
    const hexW = Math.sqrt(3) * R;
    const rowPitch = 1.5 * R;
    const meadowX = W * 0.5;
    const meadowY = riverY + riverH + (H - riverY - riverH) * 0.42;
    const cell = (q, r) => ({ x: meadowX + (q + ((r & 1) ? 0.5 : 0)) * hexW, y: meadowY + r * rowPitch });
    const cells = [
      { q: 0, r: 0 }, { q: -1, r: 0 }, { q: 1, r: 0 },
      { q: 0, r: -1 }, { q: -1, r: -1 }, { q: 0, r: 1 }, { q: -1, r: 1 },
    ].map(c => cell(c.q, c.r));

    const meadow = this.add.graphics();
    meadow.fillLinearGradient(0, meadowY - R * 2, 0, meadowY + R * 2.2, [
      { color: 0x3f8a63, offset: 0 },
      { color: 0x235c46, offset: 0.6 },
      { color: 0x173f36, offset: 1 },
    ]);
    for (const c of cells) meadow.fillPoints(hexPoints(c.x, c.y, R * 0.93), true);
    meadow.lineStyle(2.5, 0xa7e4b6, 0.32);
    for (const c of cells) meadow.strokePoints(hexPoints(c.x, c.y, R * 0.93), true);
    this.root.add(meadow);

    const glowHex = this.add.graphics({ x: cells[0].x, y: cells[0].y });
    glowHex.fillStyle(0xfff1c9, 0.1);
    glowHex.fillPoints(hexPoints(0, 0, R * 0.84), true);
    this.root.add(glowHex);
    this.tweens.add({ targets: glowHex, alpha: 0.35, duration: 1700, ease: "Sine.easeInOut", yoyo: true, repeat: -1 });

    /* ---- panda tokens on three tiles ---- */
    const tokens = [
      { cell: 0, colour: 0xe5432d, delay: 0 },
      { cell: 1, colour: 0x17a7b0, delay: 350 },
      { cell: 5, colour: 0xf7ce3e, delay: 700 },
    ];
    tokens.forEach(({ cell, colour, delay }) => {
      const c = cells[cell];
      const holder = this.add.container(c.x, c.y - 4);
      const g = this.add.graphics();
      g.setScale(Math.min(1, R / 52));
      drawPandaToken(g, colour);
      holder.add(g);
      this.root.add(holder);
      this.tweens.add({
        targets: holder,
        y: holder.y - 5,
        duration: 1300,
        delay,
        ease: "Sine.easeInOut",
        yoyo: true,
        repeat: -1,
      });
    });

    /* ---- vignette overlay (drawn, not a camera filter).
       NOTE: a camera-wide external Filter (addVignette) blanked the whole scene
       under headless SwiftShader in Phaser 4.3.0 - see RECODE_PLAN.md "Risks".
       Object-level Glow filters on the moon work fine. ---- */
    const vignette = this.add.graphics();
    const vr = Math.max(W, H) * 0.72;
    vignette.fillRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.34, vr, [
      { color: 0x02060f, alpha: 0 },
      { color: 0x02060f, alpha: 0.14 },
      { color: 0x02060f, alpha: 0.55 },
    ]);
    vignette.fillRect(0, 0, W, H);
    this.root.add(vignette);

    this.sceneTweens = this.tweens.getTweens().length;
  }
}
