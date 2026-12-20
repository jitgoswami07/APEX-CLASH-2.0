// APEX CLASH — Android-Only Auto-Rotate Popup & Gyro Rotation Controller
// Strictly activates ONLY on Android devices. Keeps the game 100% playable in portrait mode
// while prompting to auto-rotate and using the device's gyro (DeviceOrientationEvent) to
// seamlessly rotate the game into landscape when tilted sideways (even if OS auto-rotate is off).

(() => {
  const IS_ANDROID = /android/i.test(navigator.userAgent || '');
  if (!IS_ANDROID) return;

  const body = document.body;
  const popup = document.getElementById('androidRotatePopup');
  const enableBtn = document.getElementById('androidRotateEnableBtn');
  const dismissBtn = document.getElementById('androidRotateDismissBtn');
  const topPillBtn = document.getElementById('androidRotateBtn');
  const topPillLabel = document.getElementById('androidRotateLabel');
  const statusEl = document.getElementById('androidRotateStatus');

  if (!popup || !enableBtn || !dismissBtn) return;

  // Expose platform class for targeted CSS tweaks
  body.classList.add('is-android');
  if (topPillBtn) topPillBtn.classList.remove('hidden');

  // State
  let gyroEnabled = true;          // Listen passively on Android so tilting works smoothly
  let dismissedInPortrait = false; // Don't nag again if user explicitly dismissed popup
  let gyroMode = 'none';           // 'none' | 'cw' (+90deg) | 'ccw' (-90deg)
  let pendingMode = 'none';
  let pendingSince = 0;
  let gyroSensorSeen = false;
  let orientationListenerAttached = false;

  // Tuning thresholds (degrees & ms) for jitter-free gyro rotation
  const ENTER_GAMMA = 42;    // Tilt sideways past 42° to enter landscape
  const EXIT_GAMMA = 25;     // Return below 25° to go back to portrait
  const MAX_ENTER_BETA = 68; // Ignore near-vertical phone tilt extremes
  const MIN_EXIT_BETA = 32;  // Require upright angle before snapping back to portrait
  const ENTER_DWELL_MS = 220;
  const EXIT_DWELL_MS = 260;

  function isNativeLandscape() {
    if (window.matchMedia && window.matchMedia('(orientation: landscape)').matches) {
      return true;
    }
    return window.innerWidth > window.innerHeight;
  }

  function dispatchResizeSoon() {
    requestAnimationFrame(() => {
      window.dispatchEvent(new Event('resize'));
      setTimeout(() => window.dispatchEvent(new Event('resize')), 140);
    });
  }

  function applyGyroMode(nextMode) {
    if (gyroMode === nextMode) return;
    gyroMode = nextMode;
    body.classList.remove('android-gyro-rot-cw', 'android-gyro-rot-ccw', 'android-gyro-rotated');

    if (nextMode === 'cw') {
      body.classList.add('android-gyro-rot-cw', 'android-gyro-rotated');
    } else if (nextMode === 'ccw') {
      body.classList.add('android-gyro-rot-ccw', 'android-gyro-rotated');
    }

    syncUI();
    dispatchResizeSoon();
  }

  function syncUI() {
    const nativeLand = isNativeLandscape();
    const isLandscapeActive = nativeLand || gyroMode !== 'none';

    if (topPillBtn) {
      topPillBtn.classList.toggle('active', gyroEnabled);
      if (topPillLabel) {
        if (isLandscapeActive) {
          topPillLabel.textContent = 'LANDSCAPE';
        } else {
          topPillLabel.textContent = gyroEnabled ? 'AUTO-ROTATE' : 'PORTRAIT';
        }
      }
    }

    if (isLandscapeActive || dismissedInPortrait) {
      popup.classList.add('hidden');
    } else {
      popup.classList.remove('hidden');
    }

    if (statusEl) {
      if (gyroEnabled && gyroSensorSeen) {
        statusEl.textContent = 'Gyro is live — tap Auto-Rotate & Play or simply tilt your phone sideways into landscape.';
      } else if (gyroEnabled) {
        statusEl.textContent = 'Tap below to auto-rotate into landscape, or tilt your phone sideways. You can also play right away in portrait.';
      } else {
        statusEl.textContent = 'Portrait mode active. Tap Auto-Rotate anytime to switch to landscape.';
      }
    }
  }

  function handleDeviceOrientation(e) {
    if (!gyroEnabled) return;
    if (typeof e.gamma !== 'number' || typeof e.beta !== 'number') return;

    if (!gyroSensorSeen) {
      gyroSensorSeen = true;
      syncUI();
    }

    // Never double-rotate if Android OS already rotated the browser viewport natively
    if (isNativeLandscape()) {
      pendingMode = 'none';
      pendingSince = 0;
      applyGyroMode('none');
      return;
    }

    const gamma = e.gamma; // -90 (left edge down) to +90 (right edge down)
    const beta = e.beta;   // -180 to +180 (upright portrait ≈ 45..90)

    // Ignore when phone lies flat on a table or upside down
    const absGamma = Math.abs(gamma);
    const absBeta = Math.abs(beta);
    if (absBeta < 16 && absGamma < 18) return;
    if (absBeta > 120) return;

    let desired = gyroMode;

    if (gyroMode === 'none') {
      if (absGamma >= ENTER_GAMMA && absBeta <= MAX_ENTER_BETA) {
        // Left edge tilted down (gamma < 0) → rotate content +90° CW
        // Right edge tilted down (gamma > 0) → rotate content -90° CCW
        desired = gamma < 0 ? 'cw' : 'ccw';
      }
    } else {
      if (absGamma <= EXIT_GAMMA && absBeta >= MIN_EXIT_BETA) {
        desired = 'none';
      } else if (gyroMode === 'cw' && gamma >= ENTER_GAMMA && absBeta <= MAX_ENTER_BETA) {
        desired = 'ccw';
      } else if (gyroMode === 'ccw' && gamma <= -ENTER_GAMMA && absBeta <= MAX_ENTER_BETA) {
        desired = 'cw';
      }
    }

    const now = performance.now();
    if (desired !== gyroMode) {
      if (pendingMode !== desired) {
        pendingMode = desired;
        pendingSince = now;
      } else {
        const dwell = desired === 'none' ? EXIT_DWELL_MS : ENTER_DWELL_MS;
        if (now - pendingSince >= dwell) {
          pendingMode = 'none';
          pendingSince = 0;
          applyGyroMode(desired);
        }
      }
    } else {
      pendingMode = gyroMode;
      pendingSince = 0;
    }
  }

  function attachGyroListener() {
    if (orientationListenerAttached) return;
    if (typeof window.DeviceOrientationEvent !== 'function') return;
    window.addEventListener('deviceorientation', handleDeviceOrientation, true);
    orientationListenerAttached = true;
  }

  function detachGyroListener() {
    if (!orientationListenerAttached) return;
    window.removeEventListener('deviceorientation', handleDeviceOrientation, true);
    orientationListenerAttached = false;
  }

  async function tryLockNativeLandscape() {
    // Request fullscreen first (Android Chrome requires fullscreen for screen.orientation.lock)
    const root = document.documentElement;
    if (!document.fullscreenElement && root.requestFullscreen) {
      try {
        await root.requestFullscreen({ navigationUI: 'hide' });
      } catch {
        // Fullscreen may be declined or unsupported in WebView — continue to lock/gyro fallback
      }
    }
    if (screen.orientation && typeof screen.orientation.lock === 'function') {
      try {
        await screen.orientation.lock('landscape');
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }

  async function activateAutoRotate() {
    gyroEnabled = true;
    dismissedInPortrait = false;
    attachGyroListener();

    // Try native Android landscape lock; if unavailable/rejected, gyro CSS rotation takes over smoothly
    const locked = await tryLockNativeLandscape();
    if (locked && isNativeLandscape()) {
      applyGyroMode('none');
    } else if (!isNativeLandscape()) {
      // If user clicked the button explicitly while in portrait & OS lock wasn't granted,
      // give clear feedback and rotate immediately into landscape using the CSS fallback so the click feels responsive!
      if (!locked && gyroMode === 'none') {
        applyGyroMode('cw');
      }
    }
    syncUI();
  }

  function dismissPopup() {
    dismissedInPortrait = true;
    syncUI();
  }

  enableBtn.addEventListener('click', () => {
    activateAutoRotate();
  });

  dismissBtn.addEventListener('click', () => {
    dismissPopup();
  });

  if (topPillBtn) {
    topPillBtn.addEventListener('click', () => {
      if (gyroMode !== 'none') {
        // Manual tap while CSS-rotated returns cleanly to portrait
        applyGyroMode('none');
        if (screen.orientation && typeof screen.orientation.unlock === 'function') {
          try { screen.orientation.unlock(); } catch {}
        }
        dismissedInPortrait = true;
        syncUI();
      } else if (isNativeLandscape()) {
        // Native landscape — toggle gyro tracking or exit lock
        if (screen.orientation && typeof screen.orientation.unlock === 'function') {
          try { screen.orientation.unlock(); } catch {}
        }
        if (document.fullscreenElement && document.exitFullscreen) {
          try { document.exitFullscreen(); } catch {}
        }
      } else {
        // In portrait — reopen popup & enable gyro auto-rotate
        dismissedInPortrait = false;
        gyroEnabled = true;
        attachGyroListener();
        syncUI();
      }
    });
  }

  function handleViewportChange() {
    if (isNativeLandscape()) {
      // Browser rotated natively — remove CSS rotation immediately to avoid double-rotation
      if (gyroMode !== 'none') {
        applyGyroMode('none');
      }
      syncUI();
    } else {
      // Returned to native portrait
      syncUI();
    }
  }

  window.addEventListener('orientationchange', () => {
    setTimeout(handleViewportChange, 80);
  });
  window.addEventListener('resize', handleViewportChange);

  // Start passive gyro listening immediately on Android (no permission prompt on Android Chrome)
  // while keeping the game 100% playable in portrait mode and showing the non-blocking popup!
  if (gyroEnabled) {
    attachGyroListener();
  }
  syncUI();
})();
