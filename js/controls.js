// APEX CLASH — Flexible Cross-Platform Controls Manager (PC Keyboard + Android Touch)
// Zero-DB volatile config with presets, click-to-rebind, dual-key fallbacks, and touch sizing.

(() => {
const PRESETS = {
  classic: {
    label: 'WASD + F/G/H',
    p1: {
      left: ['KeyA'],
      right: ['KeyD'],
      jump: ['KeyW', 'Space'],
      block: ['KeyS'],
      light: ['KeyF'],
      heavy: ['KeyG'],
      special: ['KeyH'],
      dash: ['ShiftLeft', 'KeyE'],
    },
    p2: {
      left: ['ArrowLeft'],
      right: ['ArrowRight'],
      jump: ['ArrowUp'],
      block: ['ArrowDown'],
      light: ['KeyJ'],
      heavy: ['KeyK'],
      special: ['KeyL'],
      dash: ['Slash', 'ShiftRight'],
    },
  },
  arrows: {
    label: 'ARROWS + Z/X/C',
    p1: {
      left: ['ArrowLeft'],
      right: ['ArrowRight'],
      jump: ['ArrowUp', 'Space'],
      block: ['ArrowDown'],
      light: ['KeyZ'],
      heavy: ['KeyX'],
      special: ['KeyC'],
      dash: ['KeyV', 'ShiftLeft'],
    },
    p2: {
      left: ['KeyA'],
      right: ['KeyD'],
      jump: ['KeyW'],
      block: ['KeyS'],
      light: ['KeyJ'],
      heavy: ['KeyK'],
      special: ['KeyL'],
      dash: ['KeyE', 'ShiftRight'],
    },
  },
  arcade: {
    label: 'WASD + J/K/L',
    p1: {
      left: ['KeyA'],
      right: ['KeyD'],
      jump: ['KeyW', 'Space'],
      block: ['KeyS'],
      light: ['KeyJ'],
      heavy: ['KeyK'],
      special: ['KeyL'],
      dash: ['KeyU', 'ShiftLeft'],
    },
    p2: {
      left: ['ArrowLeft'],
      right: ['ArrowRight'],
      jump: ['ArrowUp'],
      block: ['ArrowDown'],
      light: ['Numpad1', 'KeyZ'],
      heavy: ['Numpad2', 'KeyX'],
      special: ['Numpad3', 'KeyC'],
      dash: ['Numpad0', 'ShiftRight'],
    },
  },
};

// Extra universal solo fallbacks so in AI/Invite mode keys ALWAYS respond regardless of habit!
const SOLO_FALLBACKS = {
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['KeyW', 'ArrowUp', 'Space'],
  block: ['KeyS', 'ArrowDown'],
  light: ['KeyF', 'KeyJ', 'KeyZ', 'Numpad1'],
  heavy: ['KeyG', 'KeyK', 'KeyX', 'Numpad2'],
  special: ['KeyH', 'KeyL', 'KeyC', 'Numpad3'],
  dash: ['ShiftLeft', 'ShiftRight', 'KeyE', 'KeyV', 'Slash', 'Numpad0'],
};

const ACTIONS = [
  { id: 'left', label: 'LEFT' },
  { id: 'right', label: 'RIGHT' },
  { id: 'jump', label: 'JUMP' },
  { id: 'block', label: 'BLOCK / PARRY' },
  { id: 'light', label: 'LIGHT ATK' },
  { id: 'heavy', label: 'HEAVY ATK' },
  { id: 'special', label: 'SPECIAL' },
  { id: 'dash', label: 'DASH' },
];

function formatKeyCode(code) {
  if (!code) return '—';
  return code
    .replace(/^Key/, '')
    .replace(/^Digit/, '')
    .replace(/^Numpad/, 'NUM ')
    .replace('ArrowLeft', '←')
    .replace('ArrowRight', '→')
    .replace('ArrowUp', '↑')
    .replace('ArrowDown', '↓')
    .replace('ShiftLeft', 'L-SHIFT')
    .replace('ShiftRight', 'R-SHIFT')
    .replace('Space', 'SPACE')
    .replace('Slash', '/');
}

function normalizeEventCode(e) {
  if (e.code) return e.code;
  const k = (e.key || '').toLowerCase();
  if (k === ' ') return 'Space';
  if (k === 'arrowleft') return 'ArrowLeft';
  if (k === 'arrowright') return 'ArrowRight';
  if (k === 'arrowup') return 'ArrowUp';
  if (k === 'arrowdown') return 'ArrowDown';
  if (k === 'shift') return 'ShiftLeft';
  if (k === '/') return 'Slash';
  if (k.length === 1 && k >= 'a' && k <= 'z') return `Key${k.toUpperCase()}`;
  return e.key;
}

class ControlsManager {
  constructor() {
    this.preset = 'classic';
    this.bindings = JSON.parse(JSON.stringify({ p1: PRESETS.classic.p1, p2: PRESETS.classic.p2 }));
    this.touchMode = this._detectDefaultTouchMode(); // 'auto' | 'on' | 'off'
    this.touchScale = 'md'; // 'sm' | 'md' | 'lg'
    this.haptics = true;
  }

  isMobileDevice() {
    const mobileUA = /android|iphone|ipad|ipod|mobile|tablet/i.test(navigator.userAgent || '');
    const coarseOnly = window.matchMedia &&
      window.matchMedia('(pointer: coarse)').matches &&
      !window.matchMedia('(pointer: fine)').matches;
    return mobileUA || coarseOnly;
  }

  _detectDefaultTouchMode() {
    return this.isMobileDevice() ? 'on' : 'off';
  }

  shouldShowTouch() {
    if (!this.isMobileDevice()) return false;
    if (this.touchMode === 'off') return false;
    return true;
  }

  applyPreset(name) {
    const p = PRESETS[name];
    if (!p) return;
    this.preset = name;
    this.bindings = JSON.parse(JSON.stringify({ p1: p.p1, p2: p.p2 }));
  }

  rebind(slot, action, code) {
    if (!this.bindings[slot] || !this.bindings[slot][action]) return;
    // Remove code from other actions of the same player so there are no conflicts
    for (const act of ACTIONS) {
      this.bindings[slot][act.id] = this.bindings[slot][act.id].filter((c) => c !== code);
    }
    this.bindings[slot][action] = [code];
    this.preset = 'custom';
  }

  getActionCodes(slot, action, soloMode) {
    const list = this.bindings[slot]?.[action] || [];
    if (slot === 'p1' && soloMode && this.preset !== 'custom') {
      return [...new Set([...list, ...(SOLO_FALLBACKS[action] || [])])];
    }
    return list;
  }

  matchesAction(slot, action, code, soloMode) {
    return this.getActionCodes(slot, action, soloMode).includes(code);
  }

  isAnyHeld(slot, action, heldCodes, soloMode) {
    const codes = this.getActionCodes(slot, action, soloMode);
    for (const c of codes) {
      if (heldCodes.has(c)) return true;
    }
    return false;
  }

  vibrate(pattern) {
    if (!this.haptics || !navigator.vibrate) return;
    try { navigator.vibrate(pattern); } catch {}
  }

  primaryLabel(slot, action) {
    const arr = this.bindings[slot]?.[action] || [];
    return arr.map(formatKeyCode).slice(0, 2).join(' / ') || '—';
  }
}

window.ApexModules = window.ApexModules || {};
window.ApexModules.CONTROL_PRESETS = PRESETS;
window.ApexModules.CONTROL_ACTIONS = ACTIONS;
window.ApexModules.formatKeyCode = formatKeyCode;
window.ApexModules.normalizeEventCode = normalizeEventCode;
window.ApexModules.ControlsManager = ControlsManager;
})();
