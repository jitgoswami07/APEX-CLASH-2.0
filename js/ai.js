// APEX CLASH — Smart Reactive Martial Arts AI
// Powers instant solo play & stage demos with spacing, parrying, hazard awareness, and Overdrive aggression.

(() => {
class FighterAI {
  constructor(difficulty = 'assassin') {
    this.difficulty = difficulty; // 'sparring' | 'assassin' | 'overdrive'
    this.timer = 0;
    this.intent = 'approach';
    this.intentTime = 0.25;
    this.blockTimer = 0;
    this.jumpCooldown = 0;
    this.lastDecision = 0;
  }

  setDifficulty(diff) {
    this.difficulty = diff;
  }

  _profile() {
    if (this.difficulty === 'sparring') {
      // Really easy: slow reactions, no parries, rare blocks/specials, breathing room between attacks
      return { reaction: 0.58, aggression: 0.22, parryChance: 0.0, specialChance: 0.12, blockChance: 0.08, attackRate: 0.22, comboChain: 0.1 };
    }
    if (this.difficulty === 'overdrive') {
      // Brutal: challenging & active, without unfair input-reading
      return { reaction: 0.20, aggression: 0.62, parryChance: 0.14, specialChance: 0.48, blockChance: 0.34, attackRate: 0.72, comboChain: 0.52 };
    }
    // Normal: approachable moderate difficulty
    return { reaction: 0.42, aggression: 0.36, parryChance: 0.03, specialChance: 0.20, blockChance: 0.14, attackRate: 0.38, comboChain: 0.22 };
  }

  computeInput(me, foe, world, dt) {
    const p = this._profile();
    const out = {
      left: false,
      right: false,
      jump: false,
      light: false,
      heavy: false,
      special: false,
      block: false,
      dash: false,
    };

    if (!me || !foe || world.phase !== 'fighting') return out;

    this.timer += dt;
    this.intentTime -= dt;
    this.blockTimer = Math.max(0, this.blockTimer - dt);
    this.jumpCooldown = Math.max(0, this.jumpCooldown - dt);

    const dx = foe.x - me.x;
    const absDx = Math.abs(dx);
    const dirToFoe = dx >= 0 ? 1 : -1;
    const range = me.def.physics.lightRange;
    const heavyRange = me.def.physics.heavyRange;
    const isOverdrive = world.overdrive;

    // 1. Hazard awareness: ALWAYS retreat toward center if near shrinking laser wall
    const safeMargin = 78;
    const leftSafe = world.hazardLeft + safeMargin;
    const rightSafe = world.hazardRight - safeMargin;
    if (me.x < leftSafe) {
      out.right = true;
      if (me.x < world.hazardLeft + 40 && me.dashCooldown <= 0) out.dash = true;
      return out;
    }
    if (me.x > rightSafe) {
      out.left = true;
      if (me.x > world.hazardRight - 40 && me.dashCooldown <= 0) out.dash = true;
      return out;
    }

    // 2. Reactive defense vs incoming attacks or projectiles
    const threatProj = world.projectiles.find(
      (pr) => pr.ownerId !== me.id && Math.abs(pr.x - me.x) < 230 && Math.sign(pr.vx) === -Math.sign(pr.x - me.x)
    );
    if (threatProj && Math.abs(threatProj.y - (me.y - 155)) < 130) {
      if (this.jumpCooldown <= 0 && Math.random() < p.aggression * 0.7) {
        out.jump = true;
        this.jumpCooldown = 0.7;
      } else if (Math.random() < p.blockChance) {
        out.block = true;
        this.blockTimer = 0.28;
      }
      return out;
    }

    const foeAttacking = (foe.state === 'attack_light' || foe.state === 'attack_heavy' || foe.state === 'special');
    if (foeAttacking && absDx < foe.def.physics.heavyRange + 42) {
      if (this.blockTimer <= 0 && Math.random() < p.blockChance * dt * 12) {
        this.blockTimer = p.parryChance > Math.random() ? 0.14 : 0.34;
      }
    }

    if (this.blockTimer > 0) {
      out.block = true;
      return out;
    }

    // 3. Periodic tactical decision
    if (this.intentTime <= 0) {
      this.intentTime = p.reaction * (0.75 + Math.random() * 0.75);
      const r = Math.random();
      if (absDx > heavyRange + 90) {
        this.intent = r < 0.78 ? 'approach' : (r < 0.9 ? 'dash_in' : 'zone');
      } else if (absDx > range + 10) {
        this.intent = r < p.aggression ? 'approach' : (r < 0.85 ? 'poke' : 'retreat');
      } else {
        this.intent = r < p.aggression * 0.95 ? 'brawl' : (r < 0.88 ? 'mix' : 'retreat');
      }
    }

    // 4. Execute intent
    const canSpecial = me.energy >= me.def.physics.specialCost && me.specialCooldown <= 0;

    if (canSpecial && Math.random() < p.specialChance * dt * (isOverdrive ? 3.0 : 1.7)) {
      const goodForSpecial =
        (me.def.id === 'raijin' || me.def.id === 'nyx')
          ? absDx > 130 && absDx < 620
          : absDx > 95 && absDx < 360;
      if (goodForSpecial) {
        out.special = true;
        return out;
      }
    }

    if (this.intent === 'dash_in' && me.dashCooldown <= 0 && absDx > 260) {
      if (dirToFoe > 0) out.right = true; else out.left = true;
      out.dash = true;
      this.intent = 'brawl';
      return out;
    }

    if (this.intent === 'approach') {
      if (dirToFoe > 0) out.right = true; else out.left = true;
      if (this.jumpCooldown <= 0 && Math.random() < 0.015 * (isOverdrive ? 2 : 1)) {
        out.jump = true;
        this.jumpCooldown = 0.85;
      }
      if (absDx < range + 18 && Math.random() < 0.25 * p.attackRate) {
        out.light = true;
      }
    } else if (this.intent === 'retreat') {
      if (dirToFoe > 0) out.left = true; else out.right = true;
      if (me.dashCooldown <= 0 && absDx < 90 && Math.random() < 0.06) {
        out.dash = true;
      }
    } else if (this.intent === 'poke') {
      if (absDx <= heavyRange + 8) {
        if (Math.random() < p.attackRate) {
          if (Math.random() < 0.45) out.heavy = true;
          else out.light = true;
        }
      } else {
        if (dirToFoe > 0) out.right = true; else out.left = true;
      }
    } else if (this.intent === 'zone') {
      if (canSpecial) out.special = true;
      else if (absDx < 200) {
        if (dirToFoe > 0) out.left = true; else out.right = true;
      }
    } else if (this.intent === 'brawl' || this.intent === 'mix') {
      if (absDx > range - 8) {
        if (dirToFoe > 0) out.right = true; else out.left = true;
      }
      if (me.comboStep > 0 && me.attackCooldown <= 0) {
        if (Math.random() < p.comboChain) {
          if (me.comboStep >= 2 && Math.random() < 0.55) out.heavy = true;
          else out.light = true;
        }
      } else if (absDx <= range + 10 && Math.random() < p.attackRate) {
        const atkRoll = Math.random();
        if (atkRoll < (isOverdrive ? 0.45 : 0.34)) out.light = true;
        else if (atkRoll < (isOverdrive ? 0.72 : 0.55)) out.heavy = true;
        else if (this.jumpCooldown <= 0 && atkRoll < 0.62) {
          out.jump = true;
          this.jumpCooldown = 0.9;
        }
      }
    }

    return out;
  }
}
window.ApexModules = window.ApexModules || {};
window.ApexModules.FighterAI = FighterAI;
})();
