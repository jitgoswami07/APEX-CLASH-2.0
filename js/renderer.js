// APEX CLASH — Shadow Fight-Scale Articulated 2D Martial Arts Renderer
// Full 2-bone articulated anatomy (~285px tall fighters), tapered ink-painted silhouettes,
// dynamic fighting-game camera, layered moonlight/lantern rim lighting, and steel-brush slash arcs.

(() => {
const WORLD_W = 1280;
const WORLD_H = 720;
const GROUND_Y = 638;

const lerp = (a, b, t) => a + (b - a) * t;
const easeOutCubic = (t) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);

// 2-bone helper: returns knee/elbow + end coordinates in local space
function solveLimb(x, y, upperLen, lowerLen, angle1, bendAngle) {
  const jx = x + Math.sin(angle1) * upperLen;
  const jy = y + Math.cos(angle1) * upperLen;
  const a2 = angle1 + bendAngle;
  const ex = jx + Math.sin(a2) * lowerLen;
  const ey = jy + Math.cos(a2) * lowerLen;
  return { jx, jy, ex, ey, a2 };
}

// Tapered organic bone/cloth segment (far more lifelike than raw rects or sticks!)
function drawTaperedSegment(ctx, x1, y1, x2, y2, w1, w2, fill, highlightColor, shadowColor) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const mx = (x1 + x2) * 0.5;
  const my = (y1 + y2) * 0.5;
  const bulge = Math.max(w1, w2) * 0.16;

  ctx.beginPath();
  ctx.moveTo(x1 + nx * w1, y1 + ny * w1);
  ctx.quadraticCurveTo(mx + nx * ((w1 + w2) * 0.5 + bulge), my + ny * ((w1 + w2) * 0.5 + bulge), x2 + nx * w2, y2 + ny * w2);
  ctx.lineTo(x2 - nx * w2, y2 - ny * w2);
  ctx.quadraticCurveTo(mx - nx * ((w1 + w2) * 0.5 + bulge * 0.4), my - ny * ((w1 + w2) * 0.5 + bulge * 0.4), x1 - nx * w1, y1 - ny * w1);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();

  // Subtle moonlight rim highlight along leading edge (Shadow Fight look!)
  if (highlightColor) {
    ctx.beginPath();
    ctx.moveTo(x1 + nx * w1 * 0.9, y1 + ny * w1 * 0.9);
    ctx.quadraticCurveTo(mx + nx * ((w1 + w2) * 0.5 + bulge * 0.8), my + ny * ((w1 + w2) * 0.5 + bulge * 0.8), x2 + nx * w2 * 0.85, y2 + ny * w2 * 0.85);
    ctx.strokeStyle = highlightColor;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
  if (shadowColor) {
    ctx.beginPath();
    ctx.moveTo(x1 - nx * w1 * 0.85, y1 - ny * w1 * 0.85);
    ctx.lineTo(x2 - nx * w2 * 0.85, y2 - ny * w2 * 0.85);
    ctx.strokeStyle = shadowColor;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
}

class ArenaRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.arenaImg = new Image();
    this.arenaLoaded = false;
    this.arenaImg.onload = () => { this.arenaLoaded = true; };
    this.arenaImg.src = 'assets/arena.jpg';

    this.ambientParticles = [];
    for (let i = 0; i < 36; i++) {
      this.ambientParticles.push({
        x: Math.random() * WORLD_W,
        y: Math.random() * GROUND_Y,
        vx: -14 + Math.random() * 28,
        vy: -14 - Math.random() * 22,
        size: 1.2 + Math.random() * 2.2,
        alpha: 0.18 + Math.random() * 0.42,
        warm: Math.random() < 0.68,
      });
    }
    this.quality = 'high'; // 'ultra' | 'high' | 'mid' | 'low'
    this.maxDpr = 1.25;
    this.particleRatio = 0.65;
    this.enableAtmosphere = true;
    this.enableAfterimages = true;
    this.lastTime = performance.now();
  }

  setQuality(q) {
    const map = {
      ultra: { maxDpr: 1.6, particleRatio: 1.0, enableAtmosphere: true, enableAfterimages: true },
      high: { maxDpr: 1.25, particleRatio: 0.65, enableAtmosphere: true, enableAfterimages: true },
      mid: { maxDpr: 1.0, particleRatio: 0.35, enableAtmosphere: true, enableAfterimages: true },
      low: { maxDpr: 0.75, particleRatio: 0, enableAtmosphere: false, enableAfterimages: false },
    };
    const cfg = map[q] || map.high;
    this.quality = q in map ? q : 'high';
    this.maxDpr = cfg.maxDpr;
    this.particleRatio = cfg.particleRatio;
    this.enableAtmosphere = cfg.enableAtmosphere;
    this.enableAfterimages = cfg.enableAfterimages;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const targetW = Math.floor(w * dpr);
    const targetH = Math.floor(h * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
  }

  render(world, now) {
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.resize();

    const ctx = this.ctx;
    const cw = this.canvas.width;
    const ch = this.canvas.height;

    ctx.save();
    ctx.fillStyle = '#07040a';
    ctx.fillRect(0, 0, cw, ch);

    // Keep fighters inside generous visible world bounds so narrow screens NEVER clip them off-screen!
    const aspect = cw / ch;
    const fitScale = Math.min(cw / WORLD_W, ch / WORLD_H);
    const coverScale = Math.max(cw / WORLD_W, ch / WORLD_H);
    // On narrower screens, blend heavily toward fitScale so the full combat floor stays visible
    const baseScale = aspect < 1.5 ? fitScale * 0.92 + coverScale * 0.08 : coverScale;

    // Smooth camera focus tracking fighters, clamped safely inside visible margins
    const camZoom = world.camZoom || 1;
    const totalScale = baseScale * camZoom;
    const halfVisW = (cw * 0.5) / totalScale;
    const minFX = Math.max(WORLD_W * 0.28, halfVisW - 60);
    const maxFX = Math.min(WORLD_W * 0.72, WORLD_W - halfVisW + 60);
    const rawFX = world.camFocusX || WORLD_W * 0.5;
    const focusX = minFX <= maxFX ? Math.max(minFX, Math.min(maxFX, rawFX)) : WORLD_W * 0.5;
    const focusY = WORLD_H * 0.56;

    const shakeX = world.shake > 0 ? (Math.random() - 0.5) * 2 * world.shake : 0;
    const shakeY = world.shake > 0 ? (Math.random() - 0.5) * 2 * world.shake : 0;

    ctx.translate(cw * 0.5, ch * 0.5);
    ctx.scale(baseScale * camZoom, baseScale * camZoom);
    ctx.translate(-focusX + shakeX, -focusY + shakeY);

    // 1. Background Stage (slightly wider clamp so camera shake never reveals black bars)
    this._drawBackground(ctx, world, now);

    // 2. Ambient embers / ash drift
    if (this.particleRatio > 0) {
      this._drawAmbientParticles(ctx, world, dt);
    }

    // 3. Soft lantern floor reflection + Overdrive safe-zone line
    if (this.enableAtmosphere) {
      this._drawFloorAtmosphere(ctx, world, now);
    }

    // 4. Ink Afterimages (for dashes & Shadow Step)
    if (this.enableAfterimages) {
      for (const img of world.afterimages) {
        this._drawAfterimage(ctx, img);
      }
    }

    // 5. Large Grounded Martial Arts Fighters
    const sorted = [...world.fighters].sort((a, b) => {
      const aa = a.state.startsWith('attack') || a.state === 'special' ? 1 : 0;
      const bb = b.state.startsWith('attack') || b.state === 'special' ? 1 : 0;
      return aa - bb;
    });
    for (const f of sorted) {
      this._drawContactShadow(ctx, f);
      this._drawFighter(ctx, f, world, now);
    }

    // 6. Projectiles (Volt Surge lightning wave / Nyx razor lotus fans)
    for (const pr of world.projectiles) {
      this._drawProjectile(ctx, pr, now);
    }

    // 7. Steel-Brush Slash Smears & Impact Rings
    for (const s of world.slashes) {
      this._drawSlash(ctx, s);
    }
    for (const r of world.rings) {
      ctx.save();
      const ratio = Math.max(0, r.life / r.maxLife);
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = ratio * 0.85;
      ctx.lineWidth = r.width * ratio + 1;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 8. Realistic Impact Sparks, Steel Shards & Ink Droplets (batched without per-particle save/restore)
    if (world.particles.length > 0) {
      ctx.save();
      ctx.lineCap = 'round';
      for (const p of world.particles) {
        const a = Math.max(0, p.life / p.maxLife);
        ctx.globalAlpha = a;
        if (p.streak) {
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.size * a + 0.8;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 0.042, p.y - p.vy * 0.042);
          ctx.stroke();
        } else {
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (0.5 + a * 0.5), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // 9. Shrinking Overdrive Hazard Barriers (tall crimson flame/laser walls)
    if (world.hazardLeft > 4 || world.hazardRight < WORLD_W - 4) {
      this._drawHazardWalls(ctx, world, now);
    }

    // 10. Crisp Combat Callouts & Damage Numbers
    for (const ft of world.floatingTexts) {
      const a = Math.max(0, Math.min(1, (ft.life / ft.maxLife) * 1.55));
      ctx.save();
      ctx.globalAlpha = a;
      ctx.font = `900 ${ft.size}px "Georgia", "Times New Roman", serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(0,0,0,0.92)';
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }

    // 11. Subtle cinematic vignette over whole world
    if (world.flashAlpha > 0.01) {
      ctx.save();
      ctx.globalAlpha = world.flashAlpha;
      ctx.fillStyle = world.flashColor || '#ffffff';
      ctx.fillRect(-160, -160, WORLD_W + 320, WORLD_H + 320);
      ctx.restore();
    }

    ctx.restore();
  }

  _drawBackground(ctx, world, now) {
    // Seamless sky/floor extension behind arena art so tall/portrait/ultrawide viewports never show hard black bars
    const bleed = ctx.createLinearGradient(0, -600, 0, WORLD_H + 600);
    bleed.addColorStop(0, '#07040e');
    bleed.addColorStop(0.32, '#14081a');
    bleed.addColorStop(0.66, '#0d0912');
    bleed.addColorStop(1, '#050308');
    ctx.fillStyle = bleed;
    ctx.fillRect(-900, -700, WORLD_W + 1800, WORLD_H + 1400);

    if (this.arenaLoaded) {
      ctx.drawImage(this.arenaImg, -80, -45, WORLD_W + 160, WORLD_H + 90);
    } else {
      const g = ctx.createLinearGradient(0, 0, 0, WORLD_H);
      g.addColorStop(0, '#0a040f');
      g.addColorStop(0.55, '#210a1a');
      g.addColorStop(1, '#09060b');
      ctx.fillStyle = g;
      ctx.fillRect(-80, -45, WORLD_W + 160, WORLD_H + 90);
    }

    // Subtle depth mist separating busy pagoda silhouettes from huge foreground fighters (Shadow Fight secret sauce!)
    const mist = ctx.createLinearGradient(0, 120, 0, GROUND_Y);
    if (world.overdrive) {
      const p = 0.24 + Math.sin(now * 0.008) * 0.08;
      mist.addColorStop(0, `rgba(110, 10, 32, ${p * 0.65})`);
      mist.addColorStop(0.65, `rgba(145, 18, 42, ${p})`);
      mist.addColorStop(1, 'rgba(30, 5, 14, 0.28)');
    } else {
      mist.addColorStop(0, 'rgba(12, 8, 22, 0.14)');
      mist.addColorStop(0.62, 'rgba(42, 26, 48, 0.18)');
      mist.addColorStop(1, 'rgba(18, 12, 22, 0.22)');
    }
    ctx.fillStyle = mist;
    ctx.fillRect(-80, -45, WORLD_W + 160, WORLD_H + 90);

    // Occasional distant lightning flash during Overdrive
    if (world.overdrive && Math.sin(now * 0.029) > 0.94) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 210, 215, 0.72)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      let lx = 260 + Math.random() * 760;
      let ly = -30;
      ctx.moveTo(lx, ly);
      for (let i = 0; i < 6; i++) {
        lx += (Math.random() - 0.5) * 70;
        ly += 60 + Math.random() * 28;
        ctx.lineTo(lx, ly);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawAmbientParticles(ctx, world, dt) {
    const mult = world.overdrive ? 2.4 : 1;
    for (const p of this.ambientParticles) {
      p.x += p.vx * dt * mult;
      p.y += p.vy * dt * mult;
      if (p.y < -20) {
        p.y = GROUND_Y + 30;
        p.x = Math.random() * WORLD_W;
      }
      if (p.x < -20) p.x = WORLD_W + 20;
      if (p.x > WORLD_W + 20) p.x = -20;
      ctx.globalAlpha = world.overdrive ? Math.min(0.85, p.alpha * 1.6) : p.alpha;
      ctx.fillStyle = world.overdrive ? '#ff595e' : (p.warm ? '#ffb26b' : '#c8c8dc');
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  _drawFloorAtmosphere(ctx, world, now) {
    // Low creeping rooftop mist hugging the stone tiles
    const fog = ctx.createLinearGradient(0, GROUND_Y - 58, 0, GROUND_Y + 12);
    fog.addColorStop(0, 'rgba(200, 185, 210, 0)');
    fog.addColorStop(0.7, world.overdrive ? 'rgba(220, 42, 65, 0.14)' : 'rgba(175, 160, 195, 0.08)');
    fog.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = fog;
    ctx.fillRect(-80, GROUND_Y - 58, WORLD_W + 160, 70);

    if (world.overdrive) {
      ctx.save();
      ctx.strokeStyle = `rgba(255, 72, 92, ${0.42 + Math.sin(now * 0.014) * 0.25})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(world.hazardLeft, GROUND_Y + 2);
      ctx.lineTo(world.hazardRight, GROUND_Y + 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawHazardWalls(ctx, world, now) {
    const pulse = 0.72 + Math.sin(now * 0.022) * 0.25;
    const drawWall = (x0, width, isLeft) => {
      if (width <= 2) return;
      ctx.save();
      const grad = ctx.createLinearGradient(isLeft ? x0 : x0 + width, 0, isLeft ? x0 + width : x0, 0);
      grad.addColorStop(0, 'rgba(58, 0, 12, 0.85)');
      grad.addColorStop(0.78, 'rgba(180, 16, 44, 0.42)');
      grad.addColorStop(1, 'rgba(255, 65, 82, 0.72)');
      ctx.fillStyle = grad;
      ctx.fillRect(x0, -60, width, WORLD_H + 120);

      // Fiery vertical barrier streaks
      const edgeX = isLeft ? x0 + width : x0;
      if (this.quality === 'ultra') {
        ctx.shadowColor = '#ff2244';
        ctx.shadowBlur = 18;
      }
      ctx.strokeStyle = `rgba(255, 190, 170, ${pulse})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(edgeX, -60);
      ctx.lineTo(edgeX, WORLD_H + 60);
      ctx.stroke();
      ctx.restore();
    };
    drawWall(-80, world.hazardLeft + 80, true);
    drawWall(world.hazardRight, WORLD_W - world.hazardRight + 80, false);
  }

  _drawContactShadow(ctx, f) {
    const height = Math.max(0, GROUND_Y - f.y);
    const scale = Math.max(0.35, 1 - height / 420);
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.62)';
    ctx.beginPath();
    ctx.ellipse(f.x, GROUND_Y + 6, 86 * scale, 16 * scale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Subtle colored ground reflection under glowing weapons/auras
    ctx.fillStyle = f.def.primaryColor;
    ctx.globalAlpha = 0.08 * scale;
    ctx.beginPath();
    ctx.ellipse(f.x, GROUND_Y + 4, 68 * scale, 11 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawAfterimage(ctx, img) {
    const a = Math.max(0, (img.life / img.maxLife) * 0.34);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.translate(img.x, img.y);
    ctx.scale(img.facing, 1);
    ctx.fillStyle = img.color || '#0e0b14';
    // Proper tall human ink silhouette (not a box!)
    ctx.beginPath();
    ctx.arc(0, -252, 24, 0, Math.PI * 2); // head
    ctx.moveTo(-26, -214);
    ctx.quadraticCurveTo(0, -226, 30, -214);
    ctx.lineTo(20, -138);
    ctx.lineTo(42, 0);
    ctx.lineTo(14, 0);
    ctx.lineTo(0, -112);
    ctx.lineTo(-22, 0);
    ctx.lineTo(-50, 0);
    ctx.lineTo(-24, -138);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // ===================== MAIN ARTICULATED FIGHTER =====================
  _drawFighter(ctx, f, world, now) {
    const d = f.def;
    const t = now * 0.001;
    const hitFlash = f.hitFlash > 0;
    const isOverdrive = world.overdrive;

    // Authentic Shadow Fight palette: deep obsidian-ink body with crisp character-tinted rim!
    const bodyDark = hitFlash ? '#f5f0ff' : '#09070e';
    const bodyMid = hitFlash ? '#ffffff' : (d.garbColor || '#120e1a');
    const clothCol = hitFlash ? '#ffffff' : (d.accentDark || '#1b1426');
    const rimLight = hitFlash
      ? '#ffffff'
      : (isOverdrive ? 'rgba(255, 110, 120, 0.58)' : d.trimColor || 'rgba(215, 224, 248, 0.34)');
    const trimCol = hitFlash ? '#ffffff' : d.primaryColor;
    const backShade = null;

    // 1. Flowing dynamic scarf / ponytail / waist ribbons in world space
    this._drawDynamicTrail(ctx, f, now, hitFlash, isOverdrive);

    // 2. Restrained aura glow behind fighter only in Overdrive or full special meter
    if (isOverdrive || f.energy >= 100) {
      ctx.save();
      const grad = ctx.createRadialGradient(f.x, f.y - 140, 20, f.x, f.y - 140, 145);
      grad.addColorStop(0, isOverdrive ? 'rgba(220, 28, 52, 0.24)' : 'rgba(210, 195, 255, 0.14)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(f.x, f.y - 140, 145, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 3. Compute authentic martial arts joint angles with smooth pose blending
    const rawPose = this._computePose(f, t, now);
    const pose = this._blendPose(f, rawPose);

    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.scale(f.facing * (f.scaleX || 1), f.scaleY || 1);

    if (f.state === 'ko') {
      ctx.translate(-30, 0);
      ctx.rotate(-1.42);
      ctx.translate(0, 62);
    }

    // Hip anchor (~126px off ground in crouched stance!)
    const hipX = pose.hipX;
    const hipY = pose.hipY;

    // Solve legs (2-bone IK style: thigh 68, shin 66)
    const backLeg = solveLimb(hipX - 10, hipY, 68, 66, pose.bThigh, pose.bKnee);
    const frontLeg = solveLimb(hipX + 12, hipY, 68, 66, pose.fThigh, pose.fKnee);

    // Solve spine/shoulders
    const shX = hipX + Math.sin(pose.torsoLean) * 86;
    const shY = hipY - Math.cos(pose.torsoLean) * 86;

    // Solve arms (upper 56, forearm 54)
    const backArm = solveLimb(shX - 12, shY + 6, 54, 52, pose.bShoulder, pose.bElbow);
    const frontArm = solveLimb(shX + 14, shY + 8, 56, 54, pose.fShoulder, pose.fElbow);

    // --- LAYER 1: Back Haori / Cape / Waist Hakama ---
    if (d.id === 'raijin' || d.id === 'kaze') {
      ctx.save();
      const sway = Math.sin(t * 4.5 + (f.slot === 'p1' ? 0 : 1.9)) * 12;
      ctx.beginPath();
      ctx.moveTo(shX - 24, shY - 4);
      ctx.quadraticCurveTo(shX - 68, shY + 75, hipX - 88 - sway, hipY + 94);
      ctx.quadraticCurveTo(hipX - 38, hipY + 66, hipX - 6, hipY + 46);
      ctx.lineTo(shX + 8, shY + 24);
      ctx.closePath();
      ctx.fillStyle = d.id === 'raijin' ? '#111824' : '#0f0c16';
      ctx.fill();
      ctx.strokeStyle = rimLight;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();
    }

    // --- LAYER 2: Back Leg (slightly darker for 3D depth) ---
    drawTaperedSegment(ctx, hipX - 10, hipY, backLeg.jx, backLeg.jy, 22, 15, '#09070d', null, backShade);
    drawTaperedSegment(ctx, backLeg.jx, backLeg.jy, backLeg.ex, backLeg.ey, 14, 9.5, bodyDark, null, null);
    this._drawBoot(ctx, backLeg.ex, backLeg.ey, backLeg.a2, '#08060c', trimCol, false);

    // --- LAYER 3: Back Arm ---
    drawTaperedSegment(ctx, shX - 12, shY + 6, backArm.jx, backArm.jy, 15, 11.5, '#09070d', null, null);
    drawTaperedSegment(ctx, backArm.jx, backArm.jy, backArm.ex, backArm.ey, 11.5, 8.5, bodyDark, null, null);
    this._drawHand(ctx, backArm.ex, backArm.ey, backArm.a2, d, true, hitFlash, now);

    // --- LAYER 4: Loose Hakama / Fighter Trousers Waist Flap ---
    ctx.beginPath();
    ctx.moveTo(hipX - 28, hipY - 12);
    ctx.lineTo(hipX + 26, hipY - 12);
    ctx.lineTo(hipX + 34, hipY + 34);
    ctx.lineTo(hipX + 2, hipY + 26);
    ctx.lineTo(hipX - 36, hipY + 36);
    ctx.closePath();
    ctx.fillStyle = bodyDark;
    ctx.fill();

    // --- LAYER 5: Front Leg ---
    drawTaperedSegment(ctx, hipX + 12, hipY, frontLeg.jx, frontLeg.jy, 23, 15.5, bodyMid, rimLight, backShade);
    drawTaperedSegment(ctx, frontLeg.jx, frontLeg.jy, frontLeg.ex, frontLeg.ey, 15, 10, clothCol, rimLight, null);
    // Shin-guard wrappings (subtle painted bands)
    this._drawShinWraps(ctx, frontLeg.jx, frontLeg.jy, frontLeg.ex, frontLeg.ey, hitFlash ? '#fff' : d.trimColor);
    this._drawBoot(ctx, frontLeg.ex, frontLeg.ey, frontLeg.a2, bodyMid, trimCol, true);

    // --- LAYER 6: Tapered V-Shaped Armored Torso ---
    ctx.save();
    ctx.translate(hipX, hipY);
    ctx.rotate(pose.torsoLean);

    // Torso shape (muscular narrow waist → wide shoulders)
    ctx.beginPath();
    ctx.moveTo(-22, 6);
    ctx.quadraticCurveTo(-28, -42, -32, -88);
    ctx.quadraticCurveTo(0, -98, 32, -88);
    ctx.quadraticCurveTo(28, -42, 22, 6);
    ctx.closePath();
    ctx.fillStyle = bodyMid;
    ctx.fill();
    ctx.strokeStyle = rimLight;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Layered kimono/armor lapel cross-folds
    ctx.fillStyle = clothCol;
    ctx.beginPath();
    ctx.moveTo(-26, -84);
    ctx.lineTo(24, -18);
    ctx.lineTo(8, 2);
    ctx.lineTo(-24, -36);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = hitFlash ? '#fff' : d.primaryColor;
    ctx.lineWidth = 2.4;
    ctx.globalAlpha = hitFlash ? 1 : 0.62;
    ctx.beginPath();
    ctx.moveTo(-18, -82);
    ctx.lineTo(22, -24);
    ctx.moveTo(22, -80);
    ctx.lineTo(-8, -32);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Draped ninja sash obi (organic folded cloth, NO rectangle!)
    ctx.fillStyle = hitFlash ? '#fff' : d.scarfColor;
    ctx.beginPath();
    ctx.moveTo(-24, -12);
    ctx.quadraticCurveTo(0, -18, 24, -10);
    ctx.lineTo(22, 6);
    ctx.quadraticCurveTo(0, 12, -23, 5);
    ctx.closePath();
    ctx.fill();
    // Hanging front sash knot tail
    ctx.beginPath();
    ctx.moveTo(4, 2);
    ctx.quadraticCurveTo(10, 26, 2, 52);
    ctx.lineTo(-8, 46);
    ctx.quadraticCurveTo(-2, 22, -4, 4);
    ctx.closePath();
    ctx.fill();

    // Chest/shoulder armor plates (pauldron silhouette)
    ctx.fillStyle = bodyDark;
    ctx.beginPath();
    ctx.moveTo(-36, -82);
    ctx.quadraticCurveTo(-18, -104, 10, -94);
    ctx.lineTo(-10, -70);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = rimLight;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(6, -92);
    ctx.quadraticCurveTo(28, -104, 42, -80);
    ctx.lineTo(18, -68);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Sculpted Neck & Distinct Character Head
    this._drawHead(ctx, 2, -118, pose.headTilt, d, hitFlash, isOverdrive, now, f.state.startsWith('attack') || f.state === 'special');

    ctx.restore(); // end torso

    // --- LAYER 7: Front Arm + Signature Martial Arts Weapon ---
    drawTaperedSegment(ctx, shX + 14, shY + 8, frontArm.jx, frontArm.jy, 16, 12, bodyMid, rimLight, null);
    drawTaperedSegment(ctx, frontArm.jx, frontArm.jy, frontArm.ex, frontArm.ey, 12.5, 9, clothCol, rimLight, null);
    this._drawHand(ctx, frontArm.ex, frontArm.ey, frontArm.a2, d, false, hitFlash, now);
    this._drawWeapon(ctx, frontArm.ex, frontArm.ey, frontArm.a2 + pose.weaponOffset, d, f.state.startsWith('attack') || f.state === 'special', hitFlash, now);

    // --- LAYER 8: Guard Energy Arc / Parry Ring ---
    if (f.state === 'block') {
      ctx.save();
      const parry = f.parryWindow > 0;
      ctx.strokeStyle = parry ? '#ffd97a' : 'rgba(210, 220, 245, 0.55)';
      ctx.lineWidth = parry ? 4.5 : 2.5;
      ctx.beginPath();
      ctx.arc(shX + 54, shY + 18, 72, -Math.PI * 0.44, Math.PI * 0.44);
      ctx.stroke();
      ctx.restore();
    }

    // Stun indicator (clean subtle orbiting shards, no cartoon stars!)
    if (f.state === 'stun') {
      ctx.save();
      for (let i = 0; i < 3; i++) {
        const ang = now * 0.008 + (i * Math.PI * 2) / 3;
        ctx.fillStyle = '#ffd97a';
        ctx.beginPath();
        ctx.moveTo(shX + Math.cos(ang) * 34, shY - 78 + Math.sin(ang) * 10);
        ctx.lineTo(shX + Math.cos(ang) * 34 + 6, shY - 72 + Math.sin(ang) * 10);
        ctx.lineTo(shX + Math.cos(ang) * 34, shY - 66 + Math.sin(ang) * 10);
        ctx.lineTo(shX + Math.cos(ang) * 34 - 6, shY - 72 + Math.sin(ang) * 10);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.restore();

    // Small minimal triangular marker above active fighters
    if (world.phase === 'fighting') {
      ctx.save();
      ctx.fillStyle = f.slot === 'p1' ? '#d7bfff' : '#ff6b7c';
      ctx.globalAlpha = 0.85;
      const my = f.y - 306 + Math.sin(t * 5) * 3;
      ctx.beginPath();
      ctx.moveTo(f.x, my + 10);
      ctx.lineTo(f.x - 7, my);
      ctx.lineTo(f.x + 7, my);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  _blendPose(f, target) {
    if (!f._poseCache || f.state === 'hurt' || f.state === 'ko') {
      f._poseCache = { ...target };
      return f._poseCache;
    }
    const isAttack = f.state === 'attack_light' || f.state === 'attack_heavy' || f.state === 'special' || f.state === 'dash';
    const alpha = isAttack ? 0.58 : 0.36;
    const prev = f._poseCache;
    for (const k of Object.keys(target)) {
      prev[k] = lerp(prev[k] ?? target[k], target[k], alpha);
    }
    return prev;
  }

  _computePose(f, t, now) {
    const breathe = Math.sin(t * 3.8 + (f.slot === 'p1' ? 0 : 1.7)) * 4;
    const moving = Math.abs(f.vx) > 35 && f.onGround;
    const run = moving ? Math.sin(t * 14) : 0;

    // Default wide Shadow Fight ready crouch!
    const p = {
      hipX: 0,
      hipY: -128 + breathe,
      torsoLean: 0.14,
      headTilt: -0.1,
      bThigh: -0.44,
      bKnee: 0.56,
      fThigh: 0.42,
      fKnee: 0.36,
      bShoulder: -0.82,
      bElbow: -1.15,
      fShoulder: 0.58,
      fElbow: -1.05,
      weaponOffset: -0.65,
    };

    if (moving) {
      p.hipY = -124 + Math.abs(run) * -10;
      p.torsoLean = 0.32;
      p.headTilt = -0.22;
      p.bThigh = -run * 0.72 - 0.1;
      p.bKnee = Math.max(0.18, 0.55 - run * 0.4);
      p.fThigh = run * 0.72 + 0.08;
      p.fKnee = Math.max(0.18, 0.55 + run * 0.4);
      p.bShoulder = run * 0.55 - 0.3;
      p.bElbow = -0.9;
      p.fShoulder = -run * 0.42 + 0.42;
      p.fElbow = -1.1;
      p.weaponOffset = -0.8;
    }

    if (!f.onGround) {
      p.hipY = -132;
      p.torsoLean = f.vy < 0 ? 0.22 : -0.06;
      p.fThigh = 0.95;
      p.fKnee = 1.05;
      p.bThigh = -0.58;
      p.bKnee = 0.85;
      p.fShoulder = 0.92;
      p.fElbow = -0.7;
      p.bShoulder = -0.95;
      p.bElbow = -0.8;
      p.weaponOffset = -0.3;
    }

    if (f.state === 'block') {
      p.hipY = -122;
      p.torsoLean = -0.06;
      p.bThigh = -0.52;
      p.bKnee = 0.62;
      p.fThigh = 0.48;
      p.fKnee = 0.46;
      p.fShoulder = 1.25;
      p.fElbow = -1.45;
      p.bShoulder = 0.95;
      p.bElbow = -1.55;
      p.weaponOffset = -0.25;
    } else if (f.state === 'dash') {
      p.hipY = -114;
      p.torsoLean = 0.58;
      p.headTilt = -0.45;
      p.fThigh = 0.92;
      p.fKnee = 0.72;
      p.bThigh = -0.95;
      p.bKnee = 0.35;
      p.fShoulder = -0.92;
      p.fElbow = -0.4;
      p.bShoulder = -1.15;
      p.bElbow = -0.25;
      p.weaponOffset = -1.2;
    } else if (f.state === 'hurt') {
      p.hipY = -122;
      p.torsoLean = -0.36;
      p.headTilt = -0.35;
      p.fThigh = 0.25;
      p.bThigh = -0.55;
      p.fShoulder = 1.45;
      p.fElbow = -0.5;
      p.bShoulder = 1.1;
      p.bElbow = -0.7;
      p.weaponOffset = 0.45;
    } else if (f.state === 'stun') {
      p.hipY = -118;
      p.torsoLean = -0.18 + Math.sin(now * 0.03) * 0.06;
      p.headTilt = 0.28;
      p.fShoulder = -0.35;
      p.fElbow = -0.4;
      p.bShoulder = 0.2;
      p.bElbow = -0.5;
    } else if (f.state === 'attack_light') {
      const k = 1 - Math.max(0, f.stateTimer / f.stateDuration);
      const wind = k < 0.28 ? k / 0.28 : 1;
      const strike = k >= 0.28 ? easeOutCubic((k - 0.28) / 0.52) : 0;
      p.torsoLean = lerp(-0.14, 0.42, strike);
      p.fThigh = lerp(0.45, 0.72, strike);
      p.fKnee = lerp(0.5, 0.36, strike);
      p.bThigh = lerp(-0.45, -0.72, strike);
      p.bKnee = 0.32;
      if (f.comboStep === 0) {
        // Hit 1: Crisp horizontal slash / jab
        p.fShoulder = lerp(-1.25 * wind, 1.56, strike);
        p.fElbow = lerp(-1.15, -0.14, strike);
        p.weaponOffset = lerp(-0.75, -0.04, strike);
      } else if (f.comboStep === 1) {
        // Hit 2: Rising diagonal uppercut / up-slash
        p.fShoulder = lerp(0.1, 1.98, strike);
        p.fElbow = lerp(-1.35, -0.18, strike);
        p.weaponOffset = lerp(0.25, -0.15, strike);
      } else {
        // Hit 3: Lunging combo finisher
        p.torsoLean = lerp(-0.1, 0.54, strike);
        p.fShoulder = lerp(-1.55, 1.42, strike);
        p.fElbow = lerp(-0.9, -0.05, strike);
        p.weaponOffset = lerp(-0.95, 0.08, strike);
      }
      p.bShoulder = -0.88;
      p.bElbow = -1.18;
    } else if (f.state === 'attack_heavy') {
      const k = 1 - Math.max(0, f.stateTimer / f.stateDuration);
      const strike = k >= 0.34 ? easeOutCubic((k - 0.34) / 0.5) : 0;
      if (f.def.id === 'ignis') {
        // Explosive spinning high kick for Ignis!
        p.hipY = lerp(-128, -142, strike);
        p.torsoLean = lerp(0.1, -0.32, strike);
        p.fThigh = lerp(1.05, 2.22, strike);
        p.fKnee = lerp(1.42, 0.1, strike);
        p.bThigh = -0.25;
        p.bKnee = 0.25;
        p.fShoulder = -0.58;
        p.bShoulder = 0.88;
      } else {
        // Massive two-handed style heavy cleave!
        p.hipY = lerp(-128, -118, strike);
        p.torsoLean = lerp(-0.36, 0.52, strike);
        p.fThigh = lerp(0.45, 0.82, strike);
        p.fKnee = 0.48;
        p.bThigh = lerp(-0.45, -0.85, strike);
        p.bKnee = 0.24;
        p.fShoulder = lerp(2.55, 1.15, strike);
        p.fElbow = lerp(-0.85, -0.06, strike);
        p.bShoulder = lerp(2.2, 0.72, strike);
        p.bElbow = -0.45;
        p.weaponOffset = lerp(-0.95, 0.18, strike);
      }
    } else if (f.state === 'special') {
      const k = 1 - Math.max(0, f.stateTimer / f.stateDuration);
      const surge = easeOutCubic(Math.min(1, k * 1.4));
      if (f.def.id === 'ignis') {
        // Blazing meteor dash punch
        p.hipY = -124;
        p.torsoLean = lerp(0.2, 0.64, surge);
        p.fThigh = 0.96;
        p.fKnee = 0.58;
        p.bThigh = -1.05;
        p.bKnee = 0.22;
        p.fShoulder = 1.62;
        p.fElbow = -0.04;
        p.bShoulder = -1.1;
        p.bElbow = -0.35;
      } else if (f.def.id === 'nyx') {
        // Acrobatic backflip fan throw
        p.hipY = -142;
        p.torsoLean = -0.42;
        p.headTilt = 0.25;
        p.fThigh = 1.05;
        p.fKnee = 0.95;
        p.bThigh = -0.45;
        p.bKnee = 0.75;
        p.fShoulder = 1.45;
        p.fElbow = -0.15;
        p.bShoulder = -0.95;
        p.bElbow = -0.2;
      } else {
        // Kaze Void Cross-Slash / Raijin Storm Thrust
        p.hipY = -118;
        p.torsoLean = lerp(0.1, 0.48, surge);
        p.fThigh = 0.88;
        p.fKnee = 0.44;
        p.bThigh = -0.88;
        p.bKnee = 0.22;
        p.fShoulder = 1.56;
        p.fElbow = -0.08;
        p.bShoulder = -0.88;
        p.bElbow = -0.38;
        p.weaponOffset = lerp(-0.4, 0.08, surge);
      }
    }

    return p;
  }

  _drawShinWraps(ctx, x1, y1, x2, y2, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 3;
    for (let i = 1; i <= 3; i++) {
      const t = 0.25 + i * 0.18;
      const px = x1 + (x2 - x1) * t;
      const py = y1 + (y2 - y1) * t;
      ctx.beginPath();
      ctx.moveTo(px - 10, py - 2);
      ctx.lineTo(px + 10, py + 4);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawBoot(ctx, x, y, angle, fill, trim, front) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle * 0.15);
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(-10, -4);
    ctx.lineTo(10, -4);
    ctx.lineTo(26, 8);
    ctx.lineTo(24, 13);
    ctx.lineTo(-14, 12);
    ctx.closePath();
    ctx.fill();
    if (front) {
      ctx.strokeStyle = trim;
      ctx.globalAlpha = 0.4;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-8, 11);
      ctx.lineTo(24, 11);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawHand(ctx, x, y, angle, d, isBack, hitFlash, now) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = hitFlash ? '#fff' : (isBack ? '#0d0a12' : '#1e1925');
    ctx.beginPath();
    ctx.arc(0, 0, isBack ? 9 : 10.5, 0, Math.PI * 2);
    ctx.fill();

    // Ignis ember-wrapped fists (subtle realistic glow, not giant circles!)
    if (d.id === 'ignis' && !isBack) {
      const flicker = 0.72 + Math.sin(now * 0.025) * 0.25;
      ctx.save();
      ctx.globalAlpha = flicker;
      ctx.strokeStyle = '#ff6a2b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 12, -1, 1.8);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  _drawHead(ctx, x, y, tilt, d, hitFlash, isOverdrive, now, isAttacking) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);

    const base = hitFlash ? '#ffffff' : '#0f0c14';
    const rim = hitFlash ? '#fff' : (isOverdrive ? '#ff7d8e' : 'rgba(220,226,250,0.5)');
    const eyeCol = isAttacking ? '#ffffff' : d.eyeColor;

    // Neck
    ctx.fillStyle = base;
    ctx.fillRect(-10, 14, 20, 20);

    // Sculpted head base
    ctx.beginPath();
    ctx.ellipse(0, 0, 22, 26, 0.05, 0, Math.PI * 2);
    ctx.fillStyle = base;
    ctx.fill();
    ctx.strokeStyle = rim;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    if (d.id === 'kaze') {
      // Sleek organic Shadow Fight hooded ninja profile
      ctx.beginPath();
      ctx.moveTo(-22, 20);
      ctx.bezierCurveTo(-28, -4, -22, -32, -2, -36);
      ctx.bezierCurveTo(14, -36, 24, -18, 24, 2);
      ctx.bezierCurveTo(24, 14, 18, 24, 8, 26);
      ctx.quadraticCurveTo(-8, 28, -22, 20);
      ctx.closePath();
      ctx.fillStyle = base;
      ctx.fill();
      ctx.strokeStyle = rim;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      // Sharp narrow glowing eyes (no bright cartoon outline!)
      ctx.save();
      ctx.fillStyle = eyeCol;
      ctx.shadowColor = d.primaryColor;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(6, -6);
      ctx.lineTo(19, -8);
      ctx.lineTo(17, -3);
      ctx.lineTo(7, -2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (d.id === 'ignis') {
      // Swept ponytail warrior silhouette with sculpted half-mask (no orange box outline!)
      ctx.fillStyle = base;
      ctx.beginPath();
      ctx.ellipse(0, 0, 21, 25, 0.08, 0, Math.PI * 2);
      ctx.fill();
      // Flowing spiky top-knot / hair silhouette
      ctx.beginPath();
      ctx.moveTo(-10, -14);
      ctx.quadraticCurveTo(-28, -28, -42, -16);
      ctx.quadraticCurveTo(-24, -14, -16, -2);
      ctx.quadraticCurveTo(-22, -24, -4, -32);
      ctx.quadraticCurveTo(14, -30, 18, -14);
      ctx.closePath();
      ctx.fill();
      // Subtle sculpted crimson-iron lower mask (blended ink shadow, not neon stroke!)
      ctx.fillStyle = hitFlash ? '#fff' : '#3a1410';
      ctx.beginPath();
      ctx.moveTo(-4, 0);
      ctx.quadraticCurveTo(12, -2, 23, 2);
      ctx.quadraticCurveTo(21, 18, 8, 23);
      ctx.quadraticCurveTo(-6, 22, -8, 12);
      ctx.closePath();
      ctx.fill();
      // Fierce glowing amber slit eye
      ctx.save();
      ctx.fillStyle = eyeCol;
      ctx.shadowColor = d.primaryColor;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(5, -7);
      ctx.lineTo(18, -9);
      ctx.lineTo(16, -4);
      ctx.lineTo(6, -3);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (d.id === 'raijin') {
      // Wide dramatic conical kasa bamboo-steel hat!
      ctx.beginPath();
      ctx.moveTo(-64, -2);
      ctx.quadraticCurveTo(-24, -22, 0, -44);
      ctx.quadraticCurveTo(24, -22, 64, -2);
      ctx.quadraticCurveTo(0, 6, -64, -2);
      ctx.closePath();
      ctx.fillStyle = hitFlash ? '#fff' : '#141b24';
      ctx.fill();
      ctx.strokeStyle = rim;
      ctx.lineWidth = 2;
      ctx.stroke();
      // Subtle cyan rib lines
      ctx.strokeStyle = 'rgba(53, 224, 255, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, -42); ctx.lineTo(-32, -2);
      ctx.moveTo(0, -42); ctx.lineTo(32, -2);
      ctx.stroke();
      // Fierce glowing eyes peeking from shadow
      ctx.fillStyle = eyeCol;
      ctx.shadowColor = d.primaryColor;
      ctx.shadowBlur = 14;
      ctx.fillRect(4, 2, 13, 4);
    } else if (d.id === 'nyx') {
      // High silver kunoichi mask & neon-rose eye visor
      ctx.fillStyle = hitFlash ? '#fff' : '#2a1626';
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.fill();
      // Silver hair crown
      ctx.fillStyle = hitFlash ? '#fff' : '#d2d8e8';
      ctx.beginPath();
      ctx.moveTo(-22, -6);
      ctx.quadraticCurveTo(-4, -32, 22, -14);
      ctx.quadraticCurveTo(4, -18, -16, -2);
      ctx.closePath();
      ctx.fill();
      // Sleek sharp visor
      ctx.save();
      ctx.fillStyle = d.primaryColor;
      ctx.shadowColor = d.primaryColor;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(0, -7);
      ctx.lineTo(22, -10);
      ctx.lineTo(19, -1);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  _drawWeapon(ctx, x, y, angle, d, isAttacking, hitFlash, now) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    if (d.weapon === 'kodachi') {
      // Authentic Shadow Fight katana: wrapped tsuka hilt, ornate tsuba, gleaming curved steel blade!
      ctx.fillStyle = '#18141c';
      ctx.fillRect(-34, -4, 34, 8);
      // Tsuba guard
      ctx.fillStyle = hitFlash ? '#fff' : '#b78cff';
      ctx.fillRect(-2, -14, 7, 28);
      // Curved steel blade
      ctx.beginPath();
      ctx.moveTo(5, -5);
      ctx.quadraticCurveTo(78, -9, 138, -22);
      ctx.lineTo(126, -6);
      ctx.quadraticCurveTo(70, 2, 5, 4);
      ctx.closePath();
      const grad = ctx.createLinearGradient(5, -18, 138, 4);
      grad.addColorStop(0, '#a8a2b8');
      grad.addColorStop(0.55, '#f2efff');
      grad.addColorStop(1, '#ffffff');
      ctx.fillStyle = hitFlash ? '#fff' : grad;
      ctx.fill();
      if (isAttacking) {
        ctx.shadowColor = d.primaryColor;
        ctx.shadowBlur = 14;
        ctx.strokeStyle = d.primaryColor;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    } else if (d.weapon === 'gauntlets') {
      // Wrapped dark iron-ember gauntlet (sleek Shadow Fight silhouette!)
      ctx.fillStyle = hitFlash ? '#fff' : '#1e1210';
      ctx.beginPath();
      ctx.moveTo(-26, -9);
      ctx.lineTo(8, -11);
      ctx.lineTo(14, 0);
      ctx.lineTo(8, 11);
      ctx.lineTo(-26, 9);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = isAttacking ? '#ff6a2b' : 'rgba(255, 100, 40, 0.55)';
      ctx.fillRect(-10, -8, 4, 16);
      ctx.fillRect(0, -8, 4, 16);
      if (isAttacking) {
        ctx.shadowColor = '#ff5e2b';
        ctx.shadowBlur = 24;
        ctx.fillStyle = 'rgba(255, 120, 48, 0.72)';
        ctx.beginPath();
        ctx.arc(10, 0, 14 + Math.sin(now * 0.05) * 4, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (d.weapon === 'glaive') {
      // Full-length steel naginata polearm!
      ctx.fillStyle = '#202b36';
      ctx.fillRect(-74, -4, 178, 8);
      // Collar wrap
      ctx.fillStyle = '#35e0ff';
      ctx.fillRect(96, -7, 10, 14);
      // Sweeping curved glaive blade
      ctx.beginPath();
      ctx.moveTo(104, -6);
      ctx.quadraticCurveTo(148, -12, 186, -24);
      ctx.lineTo(166, 2);
      ctx.quadraticCurveTo(132, 8, 104, 5);
      ctx.closePath();
      ctx.fillStyle = hitFlash ? '#fff' : '#d6f8ff';
      ctx.fill();
      ctx.strokeStyle = '#35e0ff';
      ctx.lineWidth = isAttacking ? 3 : 1.5;
      ctx.stroke();
    } else if (d.weapon === 'fans') {
      // Ornate razor-edged pleated lotus war fan
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, isAttacking ? 68 : 54, -0.82, 0.42);
      ctx.closePath();
      const fg = ctx.createRadialGradient(0, 0, 6, 0, 0, 68);
      fg.addColorStop(0, '#2a0e20');
      fg.addColorStop(0.65, '#8c1f50');
      fg.addColorStop(1, '#ff7bb0');
      ctx.fillStyle = hitFlash ? '#fff' : fg;
      ctx.fill();
      ctx.strokeStyle = '#ffd4e8';
      ctx.lineWidth = 2;
      ctx.stroke();
      // Fan ribs
      ctx.strokeStyle = 'rgba(255, 212, 232, 0.45)';
      ctx.lineWidth = 1.1;
      for (let i = -3; i <= 2; i++) {
        const ra = i * 0.2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(ra) * (isAttacking ? 66 : 52), Math.sin(ra) * (isAttacking ? 66 : 52));
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();
  }

  _drawDynamicTrail(ctx, f, now, hitFlash, isOverdrive) {
    if (!f.trail || f.trail.length < 2) return;
    ctx.save();
    const color = hitFlash
      ? '#ffffff'
      : (isOverdrive ? '#ff3a58' : (f.def.id === 'nyx' ? '#d4dae8' : f.def.scarfColor));
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 1; i < f.trail.length; i++) {
      const a = f.trail[i - 1];
      const b = f.trail[i];
      const ratio = 1 - i / f.trail.length;
      ctx.globalAlpha = ratio * 0.88;
      ctx.lineWidth = Math.max(3, (f.def.id === 'nyx' ? 22 : 18) * ratio);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Sharp steel-ink brush slash arcs (replaces chunky neon pipes!)
  _drawSlash(ctx, s) {
    const ratio = Math.max(0, s.life / s.maxLife);
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.scale(s.facing, 1);
    ctx.globalAlpha = ratio;

    // Tapered crescent blade smear
    const outerR = s.radius;
    const innerR = s.radius - (s.heavy ? 38 : 24) * ratio;
    ctx.beginPath();
    ctx.arc(0, 0, outerR, s.startAngle, s.endAngle);
    ctx.arc(0, 0, Math.max(8, innerR), s.endAngle, s.startAngle, true);
    ctx.closePath();

    const grad = ctx.createLinearGradient(-outerR * 0.3, -outerR, outerR, outerR * 0.5);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.5, s.color);
    grad.addColorStop(1, '#ffffff');
    ctx.fillStyle = grad;
    ctx.fill();

    // Razor steel glint along outer edge
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = s.heavy ? 3.5 * ratio : 2.2 * ratio;
    ctx.beginPath();
    ctx.arc(0, 0, outerR, s.startAngle + 0.14, s.endAngle - 0.04);
    ctx.stroke();
    ctx.restore();
  }

  _drawProjectile(ctx, pr, now) {
    ctx.save();
    ctx.translate(pr.x, pr.y);
    ctx.shadowColor = pr.color;
    ctx.shadowBlur = 18;

    if (pr.kind === 'bolt') {
      const dir = pr.vx >= 0 ? 1 : -1;
      ctx.scale(dir, 1);
      ctx.beginPath();
      ctx.arc(-14, 0, 56, -1.02, 1.02);
      ctx.arc(-28, 0, 48, 1.02, -1.02, true);
      ctx.closePath();
      ctx.fillStyle = '#d9fbff';
      ctx.fill();
      ctx.strokeStyle = pr.color;
      ctx.lineWidth = 4;
      ctx.stroke();
    } else {
      ctx.rotate(now * 0.024 * (pr.vx >= 0 ? 1 : -1));
      ctx.fillStyle = '#ff6aa5';
      for (let i = 0; i < 4; i++) {
        ctx.rotate(Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(30, -9);
        ctx.lineTo(14, 9);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

window.ApexModules = window.ApexModules || {};
window.ApexModules.WORLD_W = WORLD_W;
window.ApexModules.WORLD_H = WORLD_H;
window.ApexModules.GROUND_Y = GROUND_Y;
window.ApexModules.ArenaRenderer = ArenaRenderer;
})();
