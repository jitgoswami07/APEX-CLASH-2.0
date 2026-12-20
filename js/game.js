// APEX CLASH — The 60-Second Chaos Engine
// Team Kuchu Puchu | Hack Sangram Kernel 1.0 (2026)

(() => {
const {
  ROSTER, getCharacter, sound, ArenaRenderer, WORLD_W, WORLD_H, GROUND_Y,
  FighterAI, TransientRoomClient, generateRoomCode,
  CONTROL_ACTIONS, formatKeyCode, normalizeEventCode, ControlsManager,
} = window.ApexModules;

const MATCH_DURATION = 60.0;
const OVERDRIVE_AT = 15.0; // Last 15 seconds = 45s elapsed mark!
const GRAVITY = 1750;
const ROOM_TTL_WIPE_SEC = 12;

const emptyInput = () => ({
  left: false,
  right: false,
  jump: false,
  light: false,
  heavy: false,
  special: false,
  block: false,
  dash: false,
});

class ApexClashGame {
  constructor() {
    this.canvas = document.getElementById('gameCanvas');
    this.renderer = new ArenaRenderer(this.canvas);
    this.ai = new FighterAI('assassin');
    this.controls = new ControlsManager();
    this.activeBindSlot = 'p1';
    this.listeningAction = null;
    this.settingsTab = 'general';
    this.chatEnabled = true;
    this.graphicsQuality = 'high'; // 'ultra' | 'high' | 'mid' | 'low'
    this.showRamMonitor = false;
    this.joystickState = { active: false, pointerId: null, dx: 0, dy: 0, jumpFired: false };
    this.net = new TransientRoomClient({
      onStatus: (s) => this._onNetStatus(s),
      onPeerJoin: (m) => this._onPeerJoin(m),
      onPeerLeave: () => this._onPeerLeave(),
      onMessage: (p) => this._onNetMessage(p),
      onMemoryWipe: (m) => this._onExternalWipe(m),
    });

    this.mode = 'ai'; // 'ai' | 'random' | 'invite'
    this.difficulty = 'assassin';
    this.p1Id = 'kaze';
    this.p2Id = 'ignis';
    this.aiPickPhase = 'p1'; // 'p1' | 'ai'
    this.playerName = '';
    this.rivalName = '';
    this.pendingOnlineMode = null;
    this.isHost = true;
    this.remoteInput = emptyInput();
    this.touchInput = emptyInput();
    this.keys = new Set();
    this.edgeBufferP1 = {};
    this.touchEnabled = false;
    this.netSendAccum = 0;
    this.guestInputAccum = 0;
    this.lastGuestInputKey = '';

    this.wipeTimer = null;
    this.wipeCountdown = ROOM_TTL_WIPE_SEC;
    this.waitTimer = null;
    this.waitSeconds = 0;
    this.matchmakingStarted = false;
    this.myReady = false;
    this.peerReady = false;
    this.myRematchReady = false;
    this.peerRematchReady = false;
    this.roomWiped = false;
    this.bannerTimer = null;

    this.world = this._createEmptyWorld();
    this._bindDOM();
    this._buildRosterCards();
    this._detectTouchDevice();
    this._syncSelectionUI();
    this._checkInviteQueryParam();

    // Start ambient idle showcase battle behind title screen!
    this._spawnDemoFighters();
    sound.playBgm();
    this._lastFrame = performance.now();
    requestAnimationFrame((t) => this._loop(t));
  }

  _createEmptyWorld() {
    return {
      phase: 'title', // 'title' | 'select' | 'intro' | 'fighting' | 'ko' | 'result'
      timer: MATCH_DURATION,
      elapsed: 0,
      introTimer: 0,
      koTimer: 0,
      overdrive: false,
      hazardLeft: 0,
      hazardRight: WORLD_W,
      hazardTickAccum: 0,
      hitstop: 0,
      shake: 0,
      camZoom: 1,
      camFocusX: WORLD_W / 2,
      camFocusY: GROUND_Y - 70,
      flashAlpha: 0,
      flashColor: '#ffffff',
      lastBeepSec: 61,
      fighters: [],
      projectiles: [],
      particles: [],
      slashes: [],
      rings: [],
      afterimages: [],
      floatingTexts: [],
      netEvents: [],
      winner: null,
      endReason: '',
    };
  }

  _makeFighter(slot, charId, x, facing) {
    const def = getCharacter(charId);
    return {
      id: slot,
      slot,
      def,
      x,
      y: GROUND_Y,
      vx: 0,
      vy: 0,
      facing,
      onGround: true,
      jumpsLeft: 2,
      hp: def.physics.maxHp,
      maxHp: def.physics.maxHp,
      ghostHp: def.physics.maxHp,
      energy: 35,
      state: 'idle',
      stateTimer: 0,
      stateDuration: 0.2,
      attackHitDone: false,
      attackCooldown: 0,
      dashCooldown: 0,
      specialCooldown: 0,
      comboStep: 0,
      comboResetTimer: 0,
      comboCount: 0,
      comboDecay: 0,
      parryWindow: 0,
      wasBlocking: false,
      invuln: 0,
      hitFlash: 0,
      scaleX: 1,
      scaleY: 1,
      trail: [],
      damageDealt: 0,
      maxCombo: 0,
      parries: 0,
    };
  }

  _spawnDemoFighters() {
    this.world.fighters = [
      this._makeFighter('p1', this.p1Id, 440, 1),
      this._makeFighter('p2', this.p2Id, WORLD_W - 440, -1),
    ];
  }

  _bindDOM() {
    this.el = {
      titleScreen: document.getElementById('titleScreen'),
      selectScreen: document.getElementById('selectScreen'),
      hudLayer: document.getElementById('hudLayer'),
      resultScreen: document.getElementById('resultScreen'),
      overdriveVignette: document.getElementById('overdriveVignette'),
      ramBadgeBtn: document.getElementById('ramBadgeBtn'),
      ramBadgeText: document.getElementById('ramBadgeText'),
      ramInspector: document.getElementById('ramInspector'),
      closeInspectorBtn: document.getElementById('closeInspectorBtn'),
      manualWipeBtn: document.getElementById('manualWipeBtn'),
      insStorage: document.getElementById('insStorage'),
      insRoom: document.getElementById('insRoom'),
      insBytes: document.getElementById('insBytes'),
      insTtl: document.getElementById('insTtl'),
      insMode: document.getElementById('insMode'),
      touchToggleBtn: document.getElementById('touchToggleBtn'),
      touchControls: document.getElementById('touchControls'),
      joystickZone: document.getElementById('joystickZone'),
      joystickBase: document.getElementById('joystickBase'),
      joystickKnob: document.getElementById('joystickKnob'),
      controlsBtn: document.getElementById('controlsBtn'),
      homeSettingsBtn: document.getElementById('homeSettingsBtn'),
      openControlsFromLobbyBtn: document.getElementById('openControlsFromLobbyBtn'),
      controlsModal: document.getElementById('controlsModal'),
      closeControlsBtn: document.getElementById('closeControlsBtn'),
      doneControlsBtn: document.getElementById('doneControlsBtn'),
      resetControlsBtn: document.getElementById('resetControlsBtn'),
      settingsPaneGeneral: document.getElementById('settingsPaneGeneral'),
      settingsPaneControls: document.getElementById('settingsPaneControls'),
      settingsPaneRam: document.getElementById('settingsPaneRam'),
      settingsPaneAbout: document.getElementById('settingsPaneAbout'),
      setSoundBtn: document.getElementById('setSoundBtn'),
      setVoiceBtn: document.getElementById('setVoiceBtn'),
      setChatBtn: document.getElementById('setChatBtn'),
      setRamPaneBtn: document.getElementById('setRamPaneBtn'),
      setManualWipeBtn: document.getElementById('setManualWipeBtn'),
      setInsStorage: document.getElementById('setInsStorage'),
      setInsRoom: document.getElementById('setInsRoom'),
      setInsBytes: document.getElementById('setInsBytes'),
      setInsTtl: document.getElementById('setInsTtl'),
      setInsMode: document.getElementById('setInsMode'),
      refMoveKeys: document.getElementById('refMoveKeys'),
      refLightKeys: document.getElementById('refLightKeys'),
      refHeavyKeys: document.getElementById('refHeavyKeys'),
      refSpecialKeys: document.getElementById('refSpecialKeys'),
      refDashKeys: document.getElementById('refDashKeys'),
      bindGrid: document.getElementById('bindGrid'),
      liveKeyBadge: document.getElementById('liveKeyBadge'),
      hapticsToggleBtn: document.getElementById('hapticsToggleBtn'),
      p1LegendBlock: document.getElementById('p1LegendBlock'),
      voiceBtn: document.getElementById('voiceBtn'),
      voiceLabel: document.getElementById('voiceLabel'),
      muteBtn: document.getElementById('muteBtn'),
      muteLabel: document.getElementById('muteLabel'),
      lobbyModeTag: document.getElementById('lobbyModeTag'),
      difficultyWrap: document.getElementById('difficultyWrap'),
      invitePanel: document.getElementById('invitePanel'),
      inviteShareControls: document.getElementById('inviteShareControls'),
      randomPanel: document.getElementById('randomPanel'),
      randomStatusDot: document.getElementById('randomStatusDot'),
      randomStatusTitle: document.getElementById('randomStatusTitle'),
      randomStatusSub: document.getElementById('randomStatusSub'),
      requeueBtn: document.getElementById('requeueBtn'),
      roomCodeBadge: document.getElementById('roomCodeBadge'),
      copyCodeBtn: document.getElementById('copyCodeBtn'),
      inviteUrlInput: document.getElementById('inviteUrlInput'),
      copyInviteBtn: document.getElementById('copyInviteBtn'),
      peerStatusDot: document.getElementById('peerStatusDot'),
      peerStatusTitle: document.getElementById('peerStatusTitle'),
      transportModeNote: document.getElementById('transportModeNote'),
      roomCodeText: document.getElementById('roomCodeText'),
      rosterGrid: document.getElementById('rosterGrid'),
      p1Summary: document.getElementById('p1Summary'),
      p1PreviewImg: document.getElementById('p1PreviewImg'),
      p1PreviewName: document.getElementById('p1PreviewName'),
      p1PreviewSpec: document.getElementById('p1PreviewSpec'),
      p2Summary: document.getElementById('p2Summary'),
      p2PreviewImg: document.getElementById('p2PreviewImg'),
      p2PreviewName: document.getElementById('p2PreviewName'),
      p2PreviewSpec: document.getElementById('p2PreviewSpec'),
      matchLoadScreen: document.getElementById('matchLoadScreen'),
      loadP1Img: document.getElementById('loadP1Img'),
      loadP1Player: document.getElementById('loadP1Player'),
      loadP1Fighter: document.getElementById('loadP1Fighter'),
      loadP1Spec: document.getElementById('loadP1Spec'),
      loadP2Img: document.getElementById('loadP2Img'),
      loadP2Player: document.getElementById('loadP2Player'),
      loadP2Fighter: document.getElementById('loadP2Fighter'),
      loadP2Spec: document.getElementById('loadP2Spec'),
      loadStatusText: document.getElementById('loadStatusText'),
      loadProgressFill: document.getElementById('loadProgressFill'),
      p1SlotLabel: document.getElementById('p1SlotLabel'),
      p2SlotLabel: document.getElementById('p2SlotLabel'),
      nameModal: document.getElementById('nameModal'),
      playerNameInput: document.getElementById('playerNameInput'),
      nameCharCount: document.getElementById('nameCharCount'),
      confirmNameBtn: document.getElementById('confirmNameBtn'),
      cancelNameBtn: document.getElementById('cancelNameBtn'),
      roomChoiceModal: document.getElementById('roomChoiceModal'),
      closeRoomChoiceBtn: document.getElementById('closeRoomChoiceBtn'),
      createRoomChoiceBtn: document.getElementById('createRoomChoiceBtn'),
      codeLoginChoiceBtn: document.getElementById('codeLoginChoiceBtn'),
      codeLoginModal: document.getElementById('codeLoginModal'),
      codeLoginCloseBtn: document.getElementById('codeLoginCloseBtn'),
      codeLoginBackBtn: document.getElementById('codeLoginBackBtn'),
      codeLoginInput: document.getElementById('codeLoginInput'),
      codeLoginError: document.getElementById('codeLoginError'),
      codeLoginSubmitBtn: document.getElementById('codeLoginSubmitBtn'),
      fightBtn: document.getElementById('fightBtn'),
      cancelMatchmakingBtn: document.getElementById('cancelMatchmakingBtn'),
      selectHint: document.getElementById('selectHint'),
      // HUD
      hudP1Img: document.getElementById('hudP1Img'),
      hudP1Name: document.getElementById('hudP1Name'),
      hudP1Role: document.getElementById('hudP1Role'),
      hudP1Hp: document.getElementById('hudP1Hp'),
      hudP1HpGhost: document.getElementById('hudP1HpGhost'),
      hudP1HpNum: document.getElementById('hudP1HpNum'),
      hudP1Energy: document.getElementById('hudP1Energy'),
      hudP1SpecLabel: document.getElementById('hudP1SpecLabel'),
      hudP2Img: document.getElementById('hudP2Img'),
      hudP2Name: document.getElementById('hudP2Name'),
      hudP2Role: document.getElementById('hudP2Role'),
      hudP2Hp: document.getElementById('hudP2Hp'),
      hudP2HpGhost: document.getElementById('hudP2HpGhost'),
      hudP2HpNum: document.getElementById('hudP2HpNum'),
      hudP2Energy: document.getElementById('hudP2Energy'),
      hudP2SpecLabel: document.getElementById('hudP2SpecLabel'),
      hudClockWrap: document.getElementById('hudClockWrap'),
      clockPhase: document.getElementById('clockPhase'),
      clockDigits: document.getElementById('clockDigits'),
      clockSub: document.getElementById('clockSub'),
      centerBanner: document.getElementById('centerBanner'),
      bannerTitle: document.getElementById('bannerTitle'),
      bannerSub: document.getElementById('bannerSub'),
      p1ComboBadge: document.getElementById('p1ComboBadge'),
      p2ComboBadge: document.getElementById('p2ComboBadge'),
      // Result
      resultReason: document.getElementById('resultReason'),
      winnerImg: document.getElementById('winnerImg'),
      winnerName: document.getElementById('winnerName'),
      winnerQuote: document.getElementById('winnerQuote'),
      statTime: document.getElementById('statTime'),
      statOverdrive: document.getElementById('statOverdrive'),
      statP1: document.getElementById('statP1'),
      statP2: document.getElementById('statP2'),
      ttlWipeBox: document.getElementById('ttlWipeBox'),
      wipeStatusText: document.getElementById('wipeStatusText'),
      wipeBarFill: document.getElementById('wipeBarFill'),
      wipeSubText: document.getElementById('wipeSubText'),
      rematchBtn: document.getElementById('rematchBtn'),
      changeFighterBtn: document.getElementById('changeFighterBtn'),
      exitHomeBtn: document.getElementById('exitHomeBtn'),
      quitMatchBtn: document.getElementById('quitMatchBtn'),
      backToTitleBtn: document.getElementById('backToTitleBtn'),
    };

    // Audio unlock on user interaction (retries until BGM/AudioContext is active)
    const unlock = () => { sound.unlock(); };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('click', unlock);
    window.addEventListener('keydown', unlock);

    // Mode select buttons
    document.querySelectorAll('.mode-card[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.unlock();
        sound.select();
        this._requestModeEntry(btn.dataset.mode);
      });
    });

    // Multiplayer Name Prompt Modal
    this.el.playerNameInput?.addEventListener('input', () => {
      const len = (this.el.playerNameInput.value || '').length;
      if (this.el.nameCharCount) this.el.nameCharCount.textContent = `${len} / 16`;
    });
    const submitPlayerName = () => {
      sound.unlock();
      const clean = (this.el.playerNameInput?.value || '').trim().slice(0, 16);
      if (!clean) {
        if (this.el.playerNameInput) {
          this.el.playerNameInput.value = '';
          this.el.playerNameInput.placeholder = 'PLEASE ENTER NAME';
          this.el.playerNameInput.focus();
        }
        return;
      }
      sound.select();
      this.playerName = clean;
      this.net.setPlayerName(clean);
      this.el.nameModal?.classList.add('hidden');
      const pending = this.pendingOnlineMode;
      this.pendingOnlineMode = null;
      if (pending) {
        this._requestModeEntry(pending.mode, pending.existingRoom, pending.asHost);
      }
    };
    this.el.confirmNameBtn?.addEventListener('click', submitPlayerName);
    this.el.playerNameInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitPlayerName();
      }
    });
    this.el.cancelNameBtn?.addEventListener('click', () => {
      sound.click();
      this.pendingOnlineMode = null;
      this.el.nameModal?.classList.add('hidden');
    });

    // 1v1 Room Choice (Create Room vs Code Login) & Code Login Modal
    this.el.closeRoomChoiceBtn?.addEventListener('click', () => {
      sound.click();
      this.el.roomChoiceModal?.classList.add('hidden');
    });
    this.el.createRoomChoiceBtn?.addEventListener('click', () => {
      sound.select();
      this.el.roomChoiceModal?.classList.add('hidden');
      this.openMode('invite', null, true);
    });
    let codeLoginAttemptId = 0;
    const resetCodeLoginUI = ({ abortNet = false } = {}) => {
      codeLoginAttemptId += 1;
      if (abortNet) this.net.disconnect(false);
      if (this.el.codeLoginSubmitBtn) {
        this.el.codeLoginSubmitBtn.disabled = false;
        this.el.codeLoginSubmitBtn.textContent = 'JOIN ROOM';
      }
      if (this.el.codeLoginError) {
        this.el.codeLoginError.textContent = '';
        this.el.codeLoginError.classList.add('hidden');
      }
    };
    this.el.codeLoginChoiceBtn?.addEventListener('click', () => {
      sound.click();
      this.el.roomChoiceModal?.classList.add('hidden');
      resetCodeLoginUI();
      if (this.el.codeLoginInput) {
        this.el.codeLoginInput.value = '';
        this.el.codeLoginInput.placeholder = 'ENTER ROOM CODE';
      }
      this.el.codeLoginModal?.classList.remove('hidden');
      setTimeout(() => this.el.codeLoginInput?.focus(), 40);
    });
    const closeCodeLogin = () => {
      sound.click();
      resetCodeLoginUI({ abortNet: true });
      this.el.codeLoginModal?.classList.add('hidden');
    };
    this.el.codeLoginCloseBtn?.addEventListener('click', closeCodeLogin);
    this.el.codeLoginBackBtn?.addEventListener('click', () => {
      sound.click();
      resetCodeLoginUI({ abortNet: true });
      this.el.codeLoginModal?.classList.add('hidden');
      this.el.roomChoiceModal?.classList.remove('hidden');
    });
    const showCodeError = (msg) => {
      if (this.el.codeLoginError) {
        this.el.codeLoginError.textContent = msg;
        this.el.codeLoginError.classList.remove('hidden');
      }
    };
    const submitCodeLogin = async () => {
      if (this.el.codeLoginSubmitBtn?.disabled) return;
      sound.unlock();
      let raw = (this.el.codeLoginInput?.value || '').trim();
      const urlMatch = raw.match(/[?&]room=([A-Za-z0-9_-]+)/i);
      if (urlMatch) raw = urlMatch[1];
      const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
      if (code.length < 3) {
        showCodeError('ENTER A VALID ROOM CODE (MIN 3 CHARS)');
        this.el.codeLoginInput?.focus();
        return;
      }
      if (this.el.codeLoginError) this.el.codeLoginError.classList.add('hidden');
      const attemptId = ++codeLoginAttemptId;
      if (this.el.codeLoginSubmitBtn) {
        this.el.codeLoginSubmitBtn.disabled = true;
        this.el.codeLoginSubmitBtn.textContent = 'CHECKING…';
      }
      const res = await this.net.validateAndJoin(code);
      if (attemptId !== codeLoginAttemptId) return;
      if (this.el.codeLoginSubmitBtn) {
        this.el.codeLoginSubmitBtn.disabled = false;
        this.el.codeLoginSubmitBtn.textContent = 'JOIN ROOM';
      }
      if (!res.ok) {
        showCodeError(res.reason || 'INVALID OR EXPIRED ROOM CODE');
        this.el.codeLoginInput?.focus();
        return;
      }
      sound.select();
      this.el.codeLoginModal?.classList.add('hidden');
      this.openMode('invite', code, false, { alreadyConnected: true });
    };
    this.el.codeLoginSubmitBtn?.addEventListener('click', submitCodeLogin);
    this.el.codeLoginInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitCodeLogin();
      }
    });

    // Difficulty toggles
    document.querySelectorAll('.diff-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.click();
        this.difficulty = btn.dataset.diff;
        this.ai.setDifficulty(this.difficulty);
        document.querySelectorAll('.diff-btn').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    // Navigation buttons
    this.el.backToTitleBtn.addEventListener('click', () => {
      sound.click();
      this.matchmakingStarted = false;
      this._stopWaitTimer();
      this.net.disconnect();
      this._showScreen('title');
    });
    this.el.fightBtn.addEventListener('click', async () => {
      sound.unlock();
      if (this.mode === 'invite' && !this.net.peerConnected) {
        sound.click();
        this.el.selectHint.textContent = 'P2 must join with the room code/link before starting!';
        return;
      }
      if (this.mode === 'random' && !this.net.peerConnected) {
        sound.select();
        if (!this.matchmakingStarted) {
          this.matchmakingStarted = true;
          this._startWaitTimer();
          this.el.selectHint.textContent = 'Matchmaking… waiting for a real human opponent';
          await this.net.findRandomMatch();
          this._syncFightButtonState();
          this._updateRamHUD();
        }
        return;
      }
      sound.select();
      if (this.mode === 'ai' && this.aiPickPhase === 'p1') {
        this.aiPickPhase = 'ai';
        this.el.selectHint.textContent = 'Now choose the AI rival fighter, then press START';
        this._syncFightButtonState();
        this._syncSelectionUI();
        return;
      }
      if (this._isOnline() && this.net.peerConnected) {
        this.myReady = !this.myReady;
        this.net.send({ type: 'ready_state', ready: this.myReady });
        this._syncFightButtonState();
        this._checkBothReadyStart();
      } else {
        this.startMatch();
      }
    });
    this.el.cancelMatchmakingBtn?.addEventListener('click', () => {
      sound.click();
      this.matchmakingStarted = false;
      this._stopWaitTimer();
      if (this.mode === 'random') {
        this.net.disconnect();
        if (this.el.randomStatusDot) this.el.randomStatusDot.className = 'status-dot waiting';
        if (this.el.randomStatusTitle) this.el.randomStatusTitle.textContent = 'READY TO MATCHMAKE';
        if (this.el.randomStatusSub) this.el.randomStatusSub.textContent = 'Matchmaking cancelled. Pick your fighter and press START.';
        this.el.selectHint.textContent = 'Matchmaking cancelled — press START when ready';
      } else {
        if (this.el.peerStatusTitle) this.el.peerStatusTitle.textContent = 'WAITING FOR RIVAL…';
        this.el.selectHint.textContent = 'Waiting cancelled — press START when ready';
      }
      this._syncFightButtonState();
      this._updateRamHUD();
    });
    this.el.quitMatchBtn.addEventListener('click', () => {
      sound.click();
      this._clearWipeTimer();
      if (this._isOnline() && this.net.peerConnected) {
        this.net.send({ type: 'return_select' });
      }
      this._showScreen('select');
    });
    this.el.rematchBtn.addEventListener('click', async () => {
      sound.unlock();
      if (this._isOnline()) {
        if (!this.net.peerConnected) {
          sound.click();
          this._showScreen('select');
          return;
        }
        sound.select();
        this.myRematchReady = !this.myRematchReady;
        this.net.send({ type: 'rematch_ready', ready: this.myRematchReady });
        this._syncRematchButtonState();
        this._checkBothRematchStart();
        return;
      }
      sound.select();
      this._clearWipeTimer();
      this.startMatch();
    });
    this.el.changeFighterBtn.addEventListener('click', () => {
      sound.click();
      this._clearWipeTimer();
      if (this._isOnline() && this.net.peerConnected) {
        this.net.send({ type: 'return_select' });
      }
      this._showScreen('select');
    });
    this.el.exitHomeBtn.addEventListener('click', () => {
      sound.click();
      this.matchmakingStarted = false;
      this._clearWipeTimer();
      this._stopWaitTimer();
      this.net.disconnect();
      this._showScreen('title');
    });

    // Invite Link & Room Code controls
    this.el.copyCodeBtn.addEventListener('click', () => {
      sound.click();
      const code = this.net.roomId || '';
      if (code) navigator.clipboard?.writeText(code).catch(() => {});
      this.el.copyCodeBtn.textContent = 'COPIED!';
      setTimeout(() => { this.el.copyCodeBtn.textContent = 'COPY CODE'; }, 1400);
    });
    this.el.copyInviteBtn.addEventListener('click', () => {
      sound.click();
      const url = this.el.inviteUrlInput.value;
      navigator.clipboard?.writeText(url).catch(() => {});
      this.el.copyInviteBtn.textContent = 'COPIED!';
      setTimeout(() => { this.el.copyInviteBtn.textContent = 'COPY LINK'; }, 1400);
    });
    this.el.requeueBtn?.addEventListener('click', () => {
      sound.click();
      this.openMode('random');
    });

    // Top bar pills
    this.el.muteBtn.addEventListener('click', () => {
      sound.unlock();
      const muted = sound.toggleMute();
      this.el.muteLabel.textContent = muted ? 'SFX OFF' : 'SFX ON';
      this.el.muteBtn.classList.toggle('active', !muted);
      this._syncSettingsPills();
    });
    this.el.voiceBtn.addEventListener('click', () => {
      sound.unlock();
      const on = sound.toggleVoice();
      this.el.voiceLabel.textContent = on ? 'DESI VOICE' : 'VOICE OFF';
      this.el.voiceBtn.classList.toggle('active', on);
      if (on) sound.speakDesi('Namaste! Taiyaar ho jaao!', { interrupt: true });
      this._syncSettingsPills();
    });
    this.el.touchToggleBtn.addEventListener('click', () => {
      sound.click();
      this.controls.touchMode = this.controls.shouldShowTouch() ? 'off' : 'on';
      this.touchEnabled = this.controls.shouldShowTouch();
      this._syncControlsModalUI();
      this._updateTouchVisibility();
    });
    // Settings / Controls modal open, tabs, toggles & presets
    const openSettings = (tab = 'general') => {
      sound.unlock();
      sound.click();
      this.listeningAction = null;
      this.settingsTab = tab;
      this._syncControlsModalUI();
      this.el.controlsModal.classList.remove('hidden');
    };
    const closeControls = () => {
      sound.click();
      this.listeningAction = null;
      this.el.controlsModal.classList.add('hidden');
      this._renderLegend();
      this._updateTouchVisibility();
    };
    this.el.controlsBtn.addEventListener('click', () => openSettings('general'));
    this.el.homeSettingsBtn?.addEventListener('click', () => openSettings('general'));
    this.el.openControlsFromLobbyBtn?.addEventListener('click', () => openSettings('controls'));
    this.el.closeControlsBtn.addEventListener('click', closeControls);
    this.el.doneControlsBtn.addEventListener('click', closeControls);

    document.querySelectorAll('.settings-tab[data-settings-tab]').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        sound.click();
        this.settingsTab = tabBtn.dataset.settingsTab;
        this.listeningAction = null;
        this._syncControlsModalUI();
      });
    });

    this.el.setSoundBtn?.addEventListener('click', () => {
      sound.unlock();
      const muted = sound.toggleMute();
      this.el.muteLabel.textContent = muted ? 'SFX OFF' : 'SFX ON';
      this.el.muteBtn.classList.toggle('active', !muted);
      if (!muted) sound.click();
      this._syncSettingsPills();
    });
    this.el.setVoiceBtn?.addEventListener('click', () => {
      sound.unlock();
      const on = sound.toggleVoice();
      this.el.voiceLabel.textContent = on ? 'DESI VOICE' : 'VOICE OFF';
      this.el.voiceBtn.classList.toggle('active', on);
      sound.click();
      if (on) sound.speakDesi('Namaste! Taiyaar ho jaao!', { interrupt: true });
      this._syncSettingsPills();
    });
    const toggleRamMonitor = () => {
      sound.click();
      this.showRamMonitor = !this.showRamMonitor;
      this.el.ramBadgeBtn?.classList.toggle('hidden', !this.showRamMonitor);
      if (!this.showRamMonitor) this.el.ramInspector?.classList.add('hidden');
      this._syncSettingsPills();
    };
    this.el.setRamPaneBtn?.addEventListener('click', toggleRamMonitor);
    this.el.setManualWipeBtn?.addEventListener('click', () => {
      sound.wipe();
      this._performMemoryWipe('MANUAL OVERRIDE — ZERO TRACE');
    });
    this.el.resetControlsBtn.addEventListener('click', () => {
      sound.click();
      this.controls.applyPreset('classic');
      this.controls.touchScale = 'md';
      this.controls.haptics = true;
      this.listeningAction = null;
      this._syncControlsModalUI();
      this._renderLegend();
    });
    document.querySelectorAll('#presetBtnRow .cm-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.click();
        this.controls.applyPreset(btn.dataset.preset);
        this.listeningAction = null;
        this._syncControlsModalUI();
        this._renderLegend();
      });
    });
    document.querySelectorAll('.cm-tab[data-bind-slot]').forEach((tab) => {
      tab.addEventListener('click', () => {
        sound.click();
        this.activeBindSlot = tab.dataset.bindSlot;
        this.listeningAction = null;
        this._syncControlsModalUI();
      });
    });
    document.querySelectorAll('#touchModeRow .cm-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.click();
        this.controls.touchMode = btn.dataset.tmode;
        this.touchEnabled = this.controls.shouldShowTouch();
        this._syncControlsModalUI();
        this._updateTouchVisibility();
      });
    });
    document.querySelectorAll('#touchScaleRow .cm-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.click();
        this.controls.touchScale = btn.dataset.tscale;
        this._syncControlsModalUI();
      });
    });
    this.el.hapticsToggleBtn.addEventListener('click', () => {
      sound.click();
      this.controls.haptics = !this.controls.haptics;
      if (this.controls.haptics) this.controls.vibrate(30);
      this._syncControlsModalUI();
    });
    this.el.ramBadgeBtn.addEventListener('click', () => {
      sound.click();
      this.el.ramInspector.classList.toggle('hidden');
      this._updateRamHUD();
    });
    this.el.closeInspectorBtn.addEventListener('click', () => {
      this.el.ramInspector.classList.add('hidden');
    });
    this.el.manualWipeBtn.addEventListener('click', () => {
      sound.wipe();
      this._performMemoryWipe('MANUAL OVERRIDE — ZERO TRACE');
    });

    // Universal Flexible PC Keyboard Controls (fixes focus/layout/repeat issues!)
    window.addEventListener('keydown', (e) => {
      if (
        document.activeElement === this.el.playerNameInput ||
        document.activeElement === this.el.codeLoginInput
      ) return;
      const code = normalizeEventCode(e);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        e.preventDefault();
      }

      // If Controls Modal is open, support live key testing & click-to-rebind!
      if (!this.el.controlsModal.classList.contains('hidden')) {
        if (this.listeningAction) {
          e.preventDefault();
          if (code === 'Escape') {
            this.listeningAction = null;
          } else {
            this.controls.rebind(this.activeBindSlot, this.listeningAction, code);
            this.listeningAction = null;
            sound.select();
          }
          this._syncControlsModalUI();
          this._renderLegend();
        }
        if (this.el.liveKeyBadge) {
          this.el.liveKeyBadge.textContent = `KEY DETECTED: ${formatKeyCode(code)}`;
        }
        return;
      }

      if (code === 'Escape' && (this.world.phase === 'fighting' || this.world.phase === 'intro')) {
        this._clearWipeTimer();
        this._showScreen('select');
        return;
      }

      // Prevent focused UI buttons from stealing Space/Enter during gameplay!
      if ((this.world.phase === 'fighting' || this.world.phase === 'intro') &&
          document.activeElement && document.activeElement.tagName === 'BUTTON') {
        document.activeElement.blur();
      }

      if (!this.keys.has(code)) {
        // Trigger edge actions cleanly via ControlsManager
        if (this.controls.matchesAction('p1', 'jump', code, true)) this.edgeBufferP1.jump = true;
        if (this.controls.matchesAction('p1', 'light', code, true)) this.edgeBufferP1.light = true;
        if (this.controls.matchesAction('p1', 'heavy', code, true)) this.edgeBufferP1.heavy = true;
        if (this.controls.matchesAction('p1', 'special', code, true)) this.edgeBufferP1.special = true;
        if (this.controls.matchesAction('p1', 'dash', code, true)) this.edgeBufferP1.dash = true;
      }
      this.keys.add(code);
    }, { passive: false });

    window.addEventListener('keyup', (e) => {
      const code = normalizeEventCode(e);
      this.keys.delete(code);
    });
    window.addEventListener('blur', () => this.keys.clear());

    // Android Multi-Touch Virtual Joystick (left thumb — drag left/right, slide up to jump!)
    this._bindJoystick();

    // Android Arc Action Buttons (right thumb — multi-touch + haptic feedback!)
    document.querySelectorAll('.t-btn').forEach((btn) => {
      const ctrl = btn.dataset.ctrl;
      const press = (ev) => {
        ev.preventDefault();
        sound.unlock();
        btn.classList.add('pressed');
        this.touchInput[ctrl] = true;
        if (['jump', 'light', 'heavy', 'special', 'dash'].includes(ctrl)) {
          this.edgeBufferP1[ctrl] = true;
        }
        this.controls.vibrate(ctrl === 'special' ? [18, 12, 24] : 14);
      };
      const release = (ev) => {
        ev.preventDefault();
        btn.classList.remove('pressed');
        this.touchInput[ctrl] = false;
      };
      btn.addEventListener('pointerdown', press);
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('pointerleave', release);
    });

    this._renderLegend();
  }

  _bindJoystick() {
    const zone = this.el.joystickZone;
    const base = this.el.joystickBase;
    const knob = this.el.joystickKnob;
    if (!zone || !base || !knob) return;

    const resetJoy = () => {
      this.joystickState.active = false;
      this.joystickState.pointerId = null;
      this.joystickState.dx = 0;
      this.joystickState.dy = 0;
      this.joystickState.jumpFired = false;
      this.touchInput.left = false;
      this.touchInput.right = false;
      zone.classList.remove('active');
      knob.style.transform = 'translate(0px, 0px)';
    };

    const updateJoy = (clientX, clientY) => {
      const rect = base.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const maxR = rect.width * 0.36;
      let dx = clientX - cx;
      let dy = clientY - cy;
      // Map screen-space delta into rotated local coordinates when Android gyro rotation is active
      if (document.body.classList.contains('android-gyro-rot-cw')) {
        const tmp = dx;
        dx = dy;
        dy = -tmp;
      } else if (document.body.classList.contains('android-gyro-rot-ccw')) {
        const tmp = dx;
        dx = -dy;
        dy = tmp;
      }
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.touchInput.left = dx < -16;
      this.touchInput.right = dx > 16;
      if (dy < -28 && !this.joystickState.jumpFired) {
        this.joystickState.jumpFired = true;
        this.edgeBufferP1.jump = true;
        this.controls.vibrate(12);
      } else if (dy > -12) {
        this.joystickState.jumpFired = false;
      }
    };

    zone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      sound.unlock();
      this.joystickState.active = true;
      this.joystickState.pointerId = e.pointerId;
      zone.classList.add('active');
      try { zone.setPointerCapture(e.pointerId); } catch {}
      updateJoy(e.clientX, e.clientY);
    });

    zone.addEventListener('pointermove', (e) => {
      if (!this.joystickState.active || e.pointerId !== this.joystickState.pointerId) return;
      e.preventDefault();
      updateJoy(e.clientX, e.clientY);
    });

    zone.addEventListener('pointerup', (e) => {
      if (e.pointerId === this.joystickState.pointerId) resetJoy();
    });
    zone.addEventListener('pointercancel', (e) => {
      if (e.pointerId === this.joystickState.pointerId) resetJoy();
    });
  }

  _syncSettingsPills() {
    if (this.el.setSoundBtn) {
      const on = !sound.muted;
      this.el.setSoundBtn.textContent = on ? 'ON' : 'OFF';
      this.el.setSoundBtn.className = `setting-pill ${on ? 'on' : 'off'}`;
    }
    if (this.el.setRamPaneBtn) {
      this.el.setRamPaneBtn.textContent = this.showRamMonitor ? 'ON' : 'OFF';
      this.el.setRamPaneBtn.className = `setting-pill ${this.showRamMonitor ? 'on' : 'off'}`;
    }
  }

  _syncControlsModalUI() {
    document.querySelectorAll('.settings-tab[data-settings-tab]').forEach((t) => {
      t.classList.toggle('active', t.dataset.settingsTab === this.settingsTab);
    });
    this.el.settingsPaneGeneral?.classList.toggle('hidden', this.settingsTab !== 'general');
    this.el.settingsPaneControls?.classList.toggle('hidden', this.settingsTab !== 'controls');
    this.el.settingsPaneAbout?.classList.toggle('hidden', this.settingsTab !== 'about');
    this._syncSettingsPills();

    if (this.el.refMoveKeys) {
      const p = this.controls.primaryLabel.bind(this.controls);
      this.el.refMoveKeys.textContent = `${p('p1', 'left')} ${p('p1', 'right')} · ${p('p1', 'jump')} · ${p('p1', 'block')}`;
      this.el.refLightKeys.textContent = p('p1', 'light');
      this.el.refHeavyKeys.textContent = p('p1', 'heavy');
      this.el.refSpecialKeys.textContent = p('p1', 'special');
      this.el.refDashKeys.textContent = p('p1', 'dash');
    }

    const isMobile = this.controls.isMobileDevice();
    document.querySelector('.cm-android-row')?.classList.toggle('hidden', !isMobile);
    document.querySelector('.controls-mobile-note')?.classList.toggle('hidden', !isMobile);

    document.querySelectorAll('#presetBtnRow .cm-chip').forEach((b) => {
      b.classList.toggle('active', b.dataset.preset === this.controls.preset);
    });
    document.querySelectorAll('.cm-tab[data-bind-slot]').forEach((t) => {
      t.classList.toggle('active', t.dataset.bindSlot === this.activeBindSlot);
    });
    document.querySelectorAll('#touchModeRow .cm-chip').forEach((b) => {
      b.classList.toggle('active', b.dataset.tmode === this.controls.touchMode);
    });
    document.querySelectorAll('#touchScaleRow .cm-chip').forEach((b) => {
      b.classList.toggle('active', b.dataset.tscale === this.controls.touchScale);
    });
    this.el.hapticsToggleBtn.classList.toggle('active', this.controls.haptics);
    this.el.hapticsToggleBtn.textContent = this.controls.haptics ? 'VIBRATE ON' : 'VIBRATE OFF';
    this.el.touchToggleBtn.classList.toggle('active', this.controls.shouldShowTouch());
    this.el.touchControls.classList.remove('size-sm', 'size-md', 'size-lg');
    this.el.touchControls.classList.add(`size-${this.controls.touchScale}`);

    this.el.bindGrid.innerHTML = '';
    for (const act of CONTROL_ACTIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isListen = this.listeningAction === act.id;
      btn.className = `bind-item ${isListen ? 'listening' : ''}`;
      btn.innerHTML = `<span>${act.label}</span><strong>${isListen ? 'PRESS KEY…' : this.controls.primaryLabel(this.activeBindSlot, act.id)}</strong>`;
      btn.addEventListener('click', () => {
        sound.click();
        this.listeningAction = act.id;
        this._syncControlsModalUI();
      });
      this.el.bindGrid.appendChild(btn);
    }
  }

  _renderLegend() {
    if (!this.el.p1LegendBlock) return;
    const p1Lbl = (a) => `<kbd>${this.controls.primaryLabel('p1', a)}</kbd>`;
    this.el.p1LegendBlock.innerHTML =
      `<span class="p1-tag">P1</span> ` +
      `${p1Lbl('left')}${p1Lbl('right')} Move &nbsp;` +
      `${p1Lbl('jump')} Jump &nbsp;` +
      `${p1Lbl('light')} Light &nbsp;` +
      `${p1Lbl('heavy')} Heavy &nbsp;` +
      `${p1Lbl('special')} Special &nbsp;` +
      `${p1Lbl('block')} Parry &nbsp;` +
      `${p1Lbl('dash')} Dash` +
      ' &nbsp;<em style="opacity:.65">(Arrows + J/K/L also work!)</em>';
  }

  _detectTouchDevice() {
    this.touchEnabled = this.controls.shouldShowTouch();
    this.el.touchToggleBtn.classList.toggle('active', this.touchEnabled);
  }

  _updateTouchVisibility() {
    const show = this.controls.shouldShowTouch() && (this.world.phase === 'fighting' || this.world.phase === 'intro');
    this.el.touchControls.classList.toggle('hidden', !show);
  }

  _checkInviteQueryParam() {
    const params = new URLSearchParams(window.location.search);
    const room = params.get('room');
    if (room && room.trim().length >= 3) {
      this._requestModeEntry('invite', room.trim().toUpperCase(), false);
    }
  }

  _requestModeEntry(mode, existingRoom = null, asHost = true) {
    if ((mode === 'random' || mode === 'invite') && !this.playerName) {
      this.pendingOnlineMode = { mode, existingRoom, asHost };
      if (this.el.playerNameInput) {
        this.el.playerNameInput.value = '';
        this.el.playerNameInput.placeholder = 'YOUR NAME (MAX 16)';
      }
      if (this.el.nameCharCount) this.el.nameCharCount.textContent = '0 / 16';
      this.el.nameModal?.classList.remove('hidden');
      setTimeout(() => this.el.playerNameInput?.focus(), 40);
      return;
    }
    if (mode === 'invite' && !existingRoom) {
      this.el.roomChoiceModal?.classList.remove('hidden');
      return;
    }
    this.openMode(mode, existingRoom, asHost);
  }

  _isOnline() {
    return this.mode === 'invite' || this.mode === 'random';
  }

  async openMode(mode, existingRoom = null, asHost = true, opts = {}) {
    this.mode = mode === 'local' ? 'ai' : mode;
    this.isHost = asHost;
    this.matchmakingStarted = false;
    this.myReady = false;
    this.peerReady = false;
    this.myRematchReady = false;
    this.peerRematchReady = false;
    this.roomWiped = false;
    this._stopWaitTimer();
    this.el.difficultyWrap.classList.toggle('hidden', this.mode !== 'ai');
    this.el.invitePanel.classList.toggle('hidden', this.mode !== 'invite');
    this.el.randomPanel?.classList.toggle('hidden', this.mode !== 'random');

    this.rivalName = '';
    if (this.mode === 'ai') {
      this.aiPickPhase = 'p1';
      this.el.lobbyModeTag.textContent = 'VS AI DUEL';
      if (this.el.p1SlotLabel) this.el.p1SlotLabel.textContent = 'PLAYER 1';
      this.el.p2SlotLabel.textContent = 'AI RIVAL';
      this.el.selectHint.textContent = 'Choose your fighter, then press READY';
      this.net.disconnect();
      this._syncFightButtonState();
    } else if (this.mode === 'random') {
      this.el.lobbyModeTag.textContent = 'RANDOM MATCH • ONLINE 1V1';
      this._updateOnlineSlotLabels();
      this.net.disconnect();
      if (this.el.randomStatusDot) this.el.randomStatusDot.className = 'status-dot waiting';
      if (this.el.randomStatusTitle) this.el.randomStatusTitle.textContent = 'READY TO MATCHMAKE';
      if (this.el.randomStatusSub) this.el.randomStatusSub.textContent = 'Pick your fighter, then press START to find a real player.';
      this.el.selectHint.textContent = 'Pick your fighter and press START to begin matchmaking';
      this._syncFightButtonState();
      this._updateRamHUD();
    } else {
      const roomCode = existingRoom || generateRoomCode();
      this.el.lobbyModeTag.textContent = asHost ? 'EPHEMERAL ROOM • HOST (P1)' : 'EPHEMERAL ROOM • GUEST (P2)';
      this.el.inviteShareControls?.classList.toggle('hidden', !asHost);
      this._updateOnlineSlotLabels();
      this.el.roomCodeText.textContent = asHost ? roomCode : 'JOINED';
      if (this.el.roomCodeBadge) this.el.roomCodeBadge.textContent = roomCode;
      this.el.selectHint.textContent = asHost ? 'Share room code/link & wait for P2 to join' : 'Connected to room — pick your fighter and press READY';
      if (!opts.alreadyConnected) {
        if (!asHost && existingRoom) {
          const res = await this.net.validateAndJoin(roomCode);
          if (!res.ok) {
            if (this.el.codeLoginInput) this.el.codeLoginInput.value = roomCode;
            if (this.el.codeLoginError) {
              this.el.codeLoginError.textContent = res.reason || 'INVALID OR EXPIRED ROOM CODE';
              this.el.codeLoginError.classList.remove('hidden');
            }
            this.el.codeLoginModal?.classList.remove('hidden');
            return;
          }
        } else {
          await this.net.createOrJoin(roomCode, asHost ? 'p1' : 'p2');
        }
      }
      this.el.inviteUrlInput.value = this.net.getShareUrl();
      this._syncFightButtonState();
      this._updateRamHUD();
    }

    this._syncSelectionUI();
    this._renderLegend();
    this._showScreen('select');
  }

  _formatWaitTime(sec) {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  _startWaitTimer() {
    this._stopWaitTimer();
    this.waitSeconds = 0;
    this._syncFightButtonState();
    this.waitTimer = setInterval(() => {
      if (this.net.peerConnected || !this._isOnline()) {
        this._stopWaitTimer();
        this._syncFightButtonState();
        return;
      }
      this.waitSeconds += 1;
      const clock = this._formatWaitTime(this.waitSeconds);
      this._syncFightButtonState();
      if (this.mode === 'random' && this.el.randomStatusTitle) {
        this.el.randomStatusTitle.textContent = `MATCHMAKING • ${clock}`;
      } else if (this.mode === 'invite' && this.el.peerStatusTitle) {
        this.el.peerStatusTitle.textContent = `WAITING FOR RIVAL • ${clock}`;
      }
    }, 1000);
  }

  _stopWaitTimer() {
    if (this.waitTimer) {
      clearInterval(this.waitTimer);
      this.waitTimer = null;
    }
  }

  _syncFightButtonState() {
    if (!this.el.fightBtn) return;
    if (!this._isOnline()) {
      this.el.fightBtn.disabled = false;
      this.el.fightBtn.textContent = (this.mode === 'ai' && this.aiPickPhase === 'p1') ? 'READY' : 'START';
      this.el.cancelMatchmakingBtn?.classList.add('hidden');
      return;
    }
    if (this.net.peerConnected) {
      this.el.fightBtn.disabled = false;
      this.el.cancelMatchmakingBtn?.classList.add('hidden');
      if (this.myReady && !this.peerReady) {
        this.el.fightBtn.textContent = 'READY ✓ (WAITING RIVAL)';
      } else if (!this.myReady && this.peerReady) {
        this.el.fightBtn.textContent = 'READY (RIVAL IS READY!)';
      } else if (this.myReady && this.peerReady) {
        this.el.fightBtn.textContent = 'STARTING…';
      } else {
        this.el.fightBtn.textContent = 'READY';
      }
    } else if (this.mode === 'invite') {
      this.el.fightBtn.disabled = true;
      this.el.fightBtn.textContent = 'WAITING FOR P2…';
      this.el.cancelMatchmakingBtn?.classList.add('hidden');
    } else if (this.matchmakingStarted) {
      this.el.fightBtn.disabled = true;
      this.el.fightBtn.textContent = `WAITING ${this._formatWaitTime(this.waitSeconds)}`;
      this.el.cancelMatchmakingBtn?.classList.remove('hidden');
    } else {
      this.el.fightBtn.disabled = false;
      this.el.fightBtn.textContent = 'START';
      this.el.cancelMatchmakingBtn?.classList.add('hidden');
    }
  }

  _checkBothReadyStart() {
    if (!this._isOnline() || !this.net.peerConnected) return;
    if (this.myReady && this.peerReady) {
      this.el.selectHint.textContent = 'Both players READY! Launching match…';
      if (this.isHost && this.world.phase === 'select') {
        this.myReady = false;
        this.peerReady = false;
        this.net.send({ type: 'start_match', p1Id: this.p1Id, p2Id: this.p2Id });
        this._showMatchLoadingScreen(() => this.startMatch());
      }
    } else if (this.myReady && !this.peerReady) {
      this.el.selectHint.textContent = 'You are READY! Waiting for opponent to press READY…';
    } else if (!this.myReady && this.peerReady) {
      this.el.selectHint.textContent = 'Opponent is READY! Pick your fighter and press READY!';
    }
  }

  _updateOnlineSlotLabels() {
    if (!this._isOnline()) return;
    const p1Text = this.isHost ? (this.playerName || 'YOU (P1)') : (this.rivalName || 'RIVAL (P1)');
    const p2Text = this.isHost ? (this.rivalName || (this.mode === 'random' ? 'RANDOM RIVAL' : 'RIVAL (P2)')) : (this.playerName || 'YOU (P2)');
    if (this.el.p1SlotLabel) this.el.p1SlotLabel.textContent = p1Text.toUpperCase();
    if (this.el.p2SlotLabel) this.el.p2SlotLabel.textContent = p2Text.toUpperCase();
  }

  _onNetStatus(s) {
    this.isHost = s.role === 'p1';
    this.el.inviteShareControls?.classList.toggle('hidden', !this.isHost);
    this._updateOnlineSlotLabels();
    this._syncFightButtonState();
    this.el.roomCodeText.textContent = this.isHost ? (s.roomId || '—') : 'CONNECTED';
    if (this.el.roomCodeBadge) this.el.roomCodeBadge.textContent = s.roomId || '------';
    this.el.inviteUrlInput.value = s.shareUrl || '';
    const clock = this._formatWaitTime(this.waitSeconds);
    this.el.peerStatusDot.className = `status-dot ${s.peerConnected ? 'connected' : 'waiting'}`;
    this.el.peerStatusTitle.textContent = s.peerConnected
      ? 'RIVAL CONNECTED • READY!'
      : (this.matchmakingStarted ? `WAITING FOR RIVAL • ${clock}` : 'WAITING FOR RIVAL…');
    const modeLabel = s.transport === 'ws'
      ? 'Live WebSocket Session'
      : 'Dual-Tab Session Sync (run server.js for cross-device)';
    this.el.transportModeNote.innerHTML = this.isHost
      ? `Room <b>${s.roomId || '—'}</b> • ${modeLabel}`
      : `Connected as P2 • ${modeLabel}`;

    if (this.el.randomStatusDot) {
      this.el.randomStatusDot.className = `status-dot ${s.peerConnected ? 'connected' : 'waiting'}`;
      if (!this.matchmakingStarted && !s.peerConnected) {
        this.el.randomStatusTitle.textContent = 'READY TO MATCHMAKE';
        this.el.randomStatusSub.textContent = 'Pick your fighter, then press START to find a real player.';
      } else if (s.searching || !s.peerConnected) {
        this.el.randomStatusTitle.textContent = `MATCHMAKING • ${clock}`;
        this.el.randomStatusSub.textContent = `${modeLabel} • Waiting for real human opponent`;
      } else {
        this.el.randomStatusTitle.textContent = `RIVAL FOUND! (${s.role === 'p1' ? 'YOU ARE P1' : 'YOU ARE P2'})`;
        this.el.randomStatusSub.textContent = `Ephemeral Room ${s.roomId || '—'} • ${modeLabel}`;
      }
    }
    this._updateRamHUD();
  }

  _onPeerJoin() {
    sound.select();
    this.myReady = false;
    this.peerReady = false;
    this._stopWaitTimer();
    this._syncFightButtonState();
    this._syncSelectionUI();
    this.el.peerStatusDot.className = 'status-dot connected';
    this.el.peerStatusTitle.textContent = 'RIVAL CONNECTED • READY!';
    if (this.el.randomStatusDot) {
      this.el.randomStatusDot.className = 'status-dot connected';
      this.el.randomStatusTitle.textContent = `RIVAL FOUND! (${this.isHost ? 'YOU ARE P1' : 'YOU ARE P2'})`;
      if (this.mode === 'random') {
        this.el.selectHint.textContent = 'Real opponent matched! Starting match…';
      }
    }
    if (this.mode === 'invite') {
      this.el.selectHint.textContent = 'Real opponent joined! Pick your fighter and press READY!';
    }
    // Exchange selected characters + player name
    this.net.send({
      type: 'pick_char',
      slot: this.isHost ? 'p1' : 'p2',
      charId: this.isHost ? this.p1Id : this.p2Id,
      playerName: this.playerName,
    });
    if (this.matchmakingStarted && this.isHost) {
      this.matchmakingStarted = false;
      setTimeout(() => {
        if (this.net.peerConnected && this.world.phase === 'select') {
          this.net.send({ type: 'start_match', p1Id: this.p1Id, p2Id: this.p2Id });
          this._showMatchLoadingScreen(() => this.startMatch());
        }
      }, 260);
    }
  }

  _onPeerLeave() {
    this.rivalName = '';
    this.myReady = false;
    this.peerReady = false;
    this._updateOnlineSlotLabels();
    if (this._isOnline()) {
      this._startWaitTimer();
      this._syncFightButtonState();
      if (this.world.phase === 'fighting' || this.world.phase === 'intro') {
        this._showBanner('RIVAL LEFT', 'MULTIPLAYER REQUIRES A REAL OPPONENT', 'ko', 1500);
        this._showScreen('select');
      }
    }
    this.el.peerStatusDot.className = 'status-dot waiting';
    this.el.peerStatusTitle.textContent = `RIVAL DISCONNECTED • ${this._formatWaitTime(this.waitSeconds)}`;
    if (this.el.randomStatusDot) {
      this.el.randomStatusDot.className = 'status-dot waiting';
      this.el.randomStatusTitle.textContent = `RIVAL DISCONNECTED • ${this._formatWaitTime(this.waitSeconds)}`;
    }
  }

  _onNetMessage(p) {
    if (!p) return;
    if (p.type === 'pick_char') {
      if (p.slot === 'p1') this.p1Id = p.charId;
      else this.p2Id = p.charId;
      if (p.playerName) {
        this.rivalName = String(p.playerName).trim().slice(0, 16);
        this._updateOnlineSlotLabels();
      }
      this._syncSelectionUI();
    } else if (p.type === 'ready_state') {
      this.peerReady = !!p.ready;
      this._syncFightButtonState();
      this._checkBothReadyStart();
    } else if (p.type === 'rematch_ready') {
      this.peerRematchReady = !!p.ready;
      this._syncRematchButtonState();
      this._checkBothRematchStart();
    } else if (p.type === 'start_match') {
      this.myReady = false;
      this.peerReady = false;
      this.myRematchReady = false;
      this.peerRematchReady = false;
      this.p1Id = p.p1Id;
      this.p2Id = p.p2Id;
      this._clearWipeTimer();
      this._syncSelectionUI();
      this._showMatchLoadingScreen(() => this.startMatch());
    } else if (p.type === 'return_select') {
      this._clearWipeTimer();
      this._showScreen('select');
    } else if (p.type === 'match_end' && !this.isHost) {
      if (this.world.phase === 'fighting' || this.world.phase === 'intro') {
        this.world.elapsed = p.elapsed ?? this.world.elapsed;
        const [p1, p2] = this.world.fighters;
        if (p1 && p.p1Stats) Object.assign(p1, p.p1Stats);
        if (p2 && p.p2Stats) Object.assign(p2, p.p2Stats);
        const winner = p.winnerSlot ? this.world.fighters.find((f) => f.slot === p.winnerSlot) || null : null;
        this._finishMatch(winner, p.reason || 'K.O. FINISH');
      }
    } else if (p.type === 'input') {
      const incoming = p.input || {};
      this.remoteInput = {
        left: !!incoming.left,
        right: !!incoming.right,
        block: !!incoming.block,
        jump: this.remoteInput.jump || !!incoming.jump,
        light: this.remoteInput.light || !!incoming.light,
        heavy: this.remoteInput.heavy || !!incoming.heavy,
        special: this.remoteInput.special || !!incoming.special,
        dash: this.remoteInput.dash || !!incoming.dash,
      };
    } else if (p.type === 'snapshot' && !this.isHost) {
      this._applySnapshot(p);
    }
  }

  _onExternalWipe(m) {
    this.roomWiped = true;
    this.el.ttlWipeBox.classList.add('wiped');
    this.el.wipeStatusText.textContent = 'MEMORY WIPED — 0 B TRACE LEFT';
    this.el.wipeSubText.textContent = m?.reason || 'Room state purged from volatile memory.';
    this._updateRamHUD();
  }

  _buildRosterCards() {
    this.el.rosterGrid.innerHTML = '';
    for (const c of ROSTER) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'char-card';
      card.dataset.charId = c.id;
      card.innerHTML = `
        <div class="char-img-wrap">
          <img src="${c.portrait}" alt="${c.name}" />
          <div class="char-tags"></div>
        </div>
        <div class="char-meta">
          <div class="char-meta-top">
            <strong style="color:${c.secondaryColor}">${c.name}</strong>
            <span class="role">${c.archetype}</span>
          </div>
          <div class="char-bars">
            <div class="stat-line"><span>SPD</span><div class="stat-bar"><i style="width:${c.stats.speed}%;background:${c.primaryColor}"></i></div></div>
            <div class="stat-line"><span>PWR</span><div class="stat-bar"><i style="width:${c.stats.power}%;background:${c.primaryColor}"></i></div></div>
            <div class="stat-line"><span>RNG</span><div class="stat-bar"><i style="width:${c.stats.range}%;background:${c.primaryColor}"></i></div></div>
          </div>
          <div class="char-spec-pill" style="color:${c.trimColor}">★ ${c.specialName}</div>
        </div>
      `;
      card.addEventListener('click', () => {
        sound.unlock();
        sound.select();
        this._pickFighter(c.id);
      });
      this.el.rosterGrid.appendChild(card);
    }
  }

  _pickFighter(id) {
    if (this.mode === 'ai') {
      if (this.aiPickPhase === 'p1') {
        this.p1Id = id;
      } else {
        this.p2Id = id;
      }
    } else {
      if (this.isHost) {
        this.p1Id = id;
        this.net.send({ type: 'pick_char', slot: 'p1', charId: id });
      } else {
        this.p2Id = id;
        this.net.send({ type: 'pick_char', slot: 'p2', charId: id });
      }
    }
    this._syncSelectionUI();
    this._spawnDemoFighters();
  }

  _syncSelectionUI() {
    const p1 = getCharacter(this.p1Id);
    const p2 = getCharacter(this.p2Id);
    const hideRival = this._isOnline() && !this.net.peerConnected;
    const hideAiPick = this.mode === 'ai' && this.aiPickPhase === 'p1';
    const hideP1 = hideRival && !this.isHost;
    const hideP2 = (hideRival && this.isHost) || hideAiPick;

    this.el.p1Summary?.classList.toggle('mystery', hideP1);
    this.el.p1PreviewImg.src = p1.portrait;
    this.el.p1PreviewName.textContent = hideP1 ? '???' : p1.name;
    this.el.p1PreviewSpec.textContent = hideP1 ? 'Revealed when opponent connects' : `${p1.specialName} — ${p1.specialDesc}`;

    this.el.p2Summary?.classList.toggle('mystery', hideP2);
    this.el.p2PreviewImg.src = p2.portrait;
    this.el.p2PreviewName.textContent = hideP2 ? '???' : p2.name;
    this.el.p2PreviewSpec.textContent = hideP2
      ? (hideAiPick ? 'Press READY to choose AI fighter' : 'Revealed when opponent connects')
      : `${p2.specialName} — ${p2.specialDesc}`;

    this.el.rosterGrid.querySelectorAll('.char-card').forEach((card) => {
      const id = card.dataset.charId;
      const isP1 = !hideP1 && id === this.p1Id;
      const isP2 = !hideP2 && id === this.p2Id;
      card.classList.toggle('sel-p1', isP1 && !isP2);
      card.classList.toggle('sel-p2', isP2 && !isP1);
      card.classList.toggle('sel-both', isP1 && isP2);
      const tags = card.querySelector('.char-tags');
      tags.innerHTML = '';
      if (isP1) tags.innerHTML += '<span class="sel-chip p1">P1</span>';
      if (isP2) tags.innerHTML += `<span class="sel-chip p2">${this.mode === 'ai' ? 'AI' : 'P2'}</span>`;
    });
  }

  _showMatchLoadingScreen(onDone) {
    const p1 = getCharacter(this.p1Id);
    const p2 = getCharacter(this.p2Id);
    const p1Name = this.isHost ? (this.playerName || 'PLAYER 1') : (this.rivalName || 'RIVAL (P1)');
    const p2Name = this.isHost ? (this.rivalName || 'RIVAL (P2)') : (this.playerName || 'PLAYER 2');

    if (this.el.loadP1Img) this.el.loadP1Img.src = p1.portrait;
    if (this.el.loadP1Player) this.el.loadP1Player.textContent = p1Name.toUpperCase();
    if (this.el.loadP1Fighter) this.el.loadP1Fighter.textContent = p1.name;
    if (this.el.loadP1Spec) this.el.loadP1Spec.textContent = p1.specialName;

    if (this.el.loadP2Img) this.el.loadP2Img.src = p2.portrait;
    if (this.el.loadP2Player) this.el.loadP2Player.textContent = p2Name.toUpperCase();
    if (this.el.loadP2Fighter) this.el.loadP2Fighter.textContent = p2.name;
    if (this.el.loadP2Spec) this.el.loadP2Spec.textContent = p2.specialName;

    if (this.el.loadStatusText) this.el.loadStatusText.textContent = 'CONNECTING TO RIVAL…';
    if (this.el.loadProgressFill) {
      this.el.loadProgressFill.style.transition = 'none';
      this.el.loadProgressFill.style.width = '0%';
      void this.el.loadProgressFill.offsetWidth;
      this.el.loadProgressFill.style.transition = 'width 1.45s ease-out';
      this.el.loadProgressFill.style.width = '100%';
    }
    this._showScreen('load');
    setTimeout(() => {
      if (this.world.phase === 'load') onDone?.();
    }, 1550);
  }

  _showScreen(name) {
    this.world.phase = name === 'hud' ? 'intro' : name;
    this.el.titleScreen.classList.toggle('hidden', name !== 'title');
    this.el.selectScreen.classList.toggle('hidden', name !== 'select');
    this.el.matchLoadScreen?.classList.toggle('hidden', name !== 'load');
    this.el.hudLayer.classList.toggle('hidden', name !== 'hud');
    this.el.resultScreen.classList.toggle('hidden', name !== 'result');
    if (name === 'select' && this.mode === 'ai') {
      this.aiPickPhase = 'p1';
      this.el.selectHint.textContent = 'Choose your fighter, then press READY';
      this._syncFightButtonState();
      this._syncSelectionUI();
    } else if (name === 'select' && this._isOnline()) {
      this.myReady = false;
      this.peerReady = false;
      this._syncFightButtonState();
      this._syncSelectionUI();
    }
    if (name !== 'hud') {
      this.el.overdriveVignette.classList.remove('active');
      sound.playBgm();
    } else {
      sound.stopBgm();
    }
    this._updateTouchVisibility();
    this._updateRamHUD();
  }

  startMatch() {
    sound.stopBgm();
    // Blur any focused button so Space/Enter immediately controls the fighter!
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    this.keys.clear();
    this.edgeBufferP1 = {};

    const p1 = getCharacter(this.p1Id);
    const p2 = getCharacter(this.p2Id);
    this.roomWiped = false;
    this.world = this._createEmptyWorld();
    this.world.phase = 'intro';
    this.world.introTimer = 1.9;
    this.world.fighters = [
      this._makeFighter('p1', this.p1Id, 420, 1),
      this._makeFighter('p2', this.p2Id, WORLD_W - 420, -1),
    ];

    // Hydrate HUD portraits & names
    this.el.hudP1Img.src = p1.portrait;
    this.el.hudP1Name.textContent = p1.name;
    this.el.hudP1Role.textContent = this._isOnline()
      ? (this.isHost ? (this.playerName || 'P1') : (this.rivalName || 'RIVAL'))
      : 'P1';
    this.el.hudP1SpecLabel.textContent = p1.specialName;

    this.el.hudP2Img.src = p2.portrait;
    this.el.hudP2Name.textContent = p2.name;
    this.el.hudP2Role.textContent = this.mode === 'ai'
      ? 'AI'
      : (this._isOnline() ? (this.isHost ? (this.rivalName || 'RIVAL') : (this.playerName || 'YOU')) : 'P2');
    this.el.hudP2SpecLabel.textContent = p2.specialName;

    this.el.hudClockWrap.classList.remove('overdrive');
    this.el.clockPhase.textContent = '60S MUQABLA';
    this.el.clockSub.textContent = 'MAHA-OD AT 15s';
    this.el.clockDigits.textContent = '60';
    this.el.overdriveVignette.classList.remove('active');
    this.el.p1ComboBadge.classList.add('hidden');
    this.el.p2ComboBadge.classList.add('hidden');

    this._showScreen('hud');
    this._showBanner('TAIYAAR!', '60-SECOND DESI CHAOS', '', 1050);
    sound.countdown(false);
    sound.speakDesi('Taiyaar ho jaao!', { interrupt: true, rate: 1.1 });
    this._updateHUD();
  }

  _showBanner(title, sub, style = '', duration = 1200) {
    this.el.bannerTitle.textContent = title;
    this.el.bannerSub.textContent = sub;
    this.el.centerBanner.className = `center-banner ${style}`.trim();
    if (this.bannerTimer) clearTimeout(this.bannerTimer);
    if (duration > 0) {
      this.bannerTimer = setTimeout(() => {
        this.el.centerBanner.classList.add('hidden');
      }, duration);
    }
  }

  _readLocalP1Input() {
    const inp = {
      left: this.controls.isAnyHeld('p1', 'left', this.keys, true) || this.touchInput.left,
      right: this.controls.isAnyHeld('p1', 'right', this.keys, true) || this.touchInput.right,
      block: this.controls.isAnyHeld('p1', 'block', this.keys, true) || this.touchInput.block,
      jump: !!this.edgeBufferP1.jump,
      light: !!this.edgeBufferP1.light,
      heavy: !!this.edgeBufferP1.heavy,
      special: !!this.edgeBufferP1.special,
      dash: !!this.edgeBufferP1.dash,
    };
    this.edgeBufferP1 = {};
    return inp;
  }

  _loop(now) {
    const rawDt = (now - this._lastFrame) / 1000;
    this._lastFrame = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    this._update(dt, now);
    this.renderer.render(this.world, now);
    requestAnimationFrame((t) => this._loop(t));
  }

  _update(dt) {
    const w = this.world;

    // Visual decay (shake, flash, zoom) & dynamic Shadow Fight midpoint camera!
    w.shake = Math.max(0, w.shake - dt * 36);
    w.flashAlpha = Math.max(0, w.flashAlpha - dt * 2.8);
    if (w.phase === 'fighting' && w.fighters.length === 2) {
      const midX = (w.fighters[0].x + w.fighters[1].x) * 0.5;
      const dist = Math.abs(w.fighters[0].x - w.fighters[1].x);
      const targetZoom = Math.max(1.0, Math.min(1.14, 1.24 - dist / 2400));
      w.camFocusX += (midX - w.camFocusX) * Math.min(1, dt * 6);
      w.camFocusY += ((WORLD_H * 0.56) - w.camFocusY) * Math.min(1, dt * 6);
      w.camZoom += (targetZoom - w.camZoom) * Math.min(1, dt * 5);
    } else if (w.phase === 'title' || w.phase === 'select') {
      w.camFocusX = WORLD_W * 0.5;
      w.camFocusY = WORLD_H * 0.55;
      w.camZoom = 1.02;
    }

    // Hitstop freeze frame for juicy fighting game impacts!
    if (w.hitstop > 0) {
      w.hitstop = Math.max(0, w.hitstop - dt);
      return;
    }

    if (w.phase === 'title' || w.phase === 'select') {
      // Gentle living idle breathing & scarf sway behind menus
      for (const f of w.fighters) {
        this._updateTrail(f, dt);
      }
      return;
    }

    if (w.phase === 'intro') {
      w.introTimer -= dt;
      for (const f of w.fighters) this._updateTrail(f, dt);
      if (w.introTimer <= 0.75 && w.introTimer + dt > 0.75) {
        this._showBanner('BHID JAO!', 'CHALO • CLICK. CLASH. VANISH.', 'overdrive', 750);
        sound.countdown(true);
        sound.speakDesi('Chalo! Bhid jaao!', { rate: 1.18 });
      }
      if (w.introTimer <= 0) {
        w.phase = 'fighting';
      }
      return;
    }

    if (w.phase === 'ko') {
      w.koTimer -= dt;
      const slowDt = dt * 0.35; // dramatic KO slow motion
      this._updateEffects(slowDt);
      for (const f of w.fighters) {
        f.y = Math.min(GROUND_Y, f.y + f.vy * slowDt);
        if (f.y < GROUND_Y) f.vy += GRAVITY * slowDt;
        this._updateTrail(f, slowDt);
      }
      w.camZoom += (1.14 - w.camZoom) * Math.min(1, dt * 3.5);
      if (w.koTimer <= 0) {
        this._openResultScreen();
      }
      return;
    }

    if (w.phase !== 'fighting') return;

    // If online guest, relay inputs & apply host snapshots
    if (this._isOnline() && !this.isHost) {
      const myInp = this._readLocalP1Input();
      const hasEdge = myInp.jump || myInp.light || myInp.heavy || myInp.special || myInp.dash;
      const inpKey = `${myInp.left ? 1 : 0}${myInp.right ? 1 : 0}${myInp.block ? 1 : 0}`;
      this.guestInputAccum += dt;
      if (hasEdge || inpKey !== this.lastGuestInputKey || this.guestInputAccum >= 0.05) {
        this.lastGuestInputKey = inpKey;
        this.guestInputAccum = 0;
        this.net.send({ type: 'input', input: myInp });
      }
      this._updateEffects(dt);
      for (const f of w.fighters) {
        f.x = Math.max(150, Math.min(WORLD_W - 150, f.x + f.vx * dt));
        f.y = Math.min(GROUND_Y, f.y + f.vy * dt);
        if (f.y < GROUND_Y) f.vy += GRAVITY * dt;
        f.ghostHp += (f.hp - f.ghostHp) * Math.min(1, dt * 4.5);
        this._updateTrail(f, dt);
      }
      this._updateHUD();
      return;
    }

    // ---- STRICT 60-SECOND CLOCK ----
    w.timer = Math.max(0, w.timer - dt);
    w.elapsed = MATCH_DURATION - w.timer;

    // Trigger Last-15s "NINJA OVERDRIVE" at 45s mark!
    if (!w.overdrive && w.timer <= OVERDRIVE_AT) {
      this._triggerOverdrive();
    }

    // Shrink arena hazard boundaries smoothly during Overdrive
    if (w.overdrive) {
      const odProgress = 1 - Math.max(0, w.timer) / OVERDRIVE_AT; // 0 → 1
      const maxInset = 310;
      w.hazardLeft = odProgress * maxInset;
      w.hazardRight = WORLD_W - odProgress * maxInset;
      w.hazardTickAccum += dt;
      if (w.hazardTickAccum >= 0.45) {
        w.hazardTickAccum = 0;
        for (const f of w.fighters) {
          if (f.x - 20 < w.hazardLeft || f.x + 20 > w.hazardRight) {
            this._applyHazardDamage(f);
          }
        }
      }
    }

    // Heartbeat countdown ticks for last 5 seconds
    const ceilSec = Math.ceil(w.timer);
    if (ceilSec <= 5 && ceilSec >= 1 && ceilSec !== w.lastBeepSec) {
      w.lastBeepSec = ceilSec;
      sound.countdown(false);
    }

    // Gather inputs
    const p1 = w.fighters[0];
    const p2 = w.fighters[1];
    const p1Input = this._readLocalP1Input();
    let p2Input;
    if (this._isOnline()) {
      if (!this.net.peerConnected) {
        p2Input = emptyInput();
      } else {
        p2Input = this.remoteInput;
        // Consume edge flags after one tick
        this.remoteInput = {
          ...this.remoteInput,
          jump: false,
          light: false,
          heavy: false,
          special: false,
          dash: false,
        };
      }
    } else {
      p2Input = this.ai.computeInput(p2, p1, w, dt);
    }

    // Update both fighters
    this._updateFighter(p1, p2, p1Input, dt);
    this._updateFighter(p2, p1, p2Input, dt);

    // Soft pushbox separation matched to large Shadow Fight silhouettes
    const dx = p2.x - p1.x;
    const minSep = 112;
    if (Math.abs(dx) < minSep && Math.abs(p1.y - p2.y) < 190) {
      const push = (minSep - Math.abs(dx)) * 0.5;
      const dir = dx >= 0 ? 1 : -1;
      p1.x -= dir * push;
      p2.x += dir * push;
    }

    // Update projectiles & VFX
    this._updateProjectiles(dt);
    this._updateEffects(dt);

    // Check KO / Time Out
    if (p1.hp <= 0 || p2.hp <= 0) {
      const winner = p1.hp > p2.hp ? p1 : (p2.hp > p1.hp ? p2 : null);
      this._finishMatch(winner, 'K.O. FINISH');
    } else if (w.timer <= 0) {
      const winner = p1.hp > p2.hp ? p1 : (p2.hp > p1.hp ? p2 : null);
      this._finishMatch(winner, winner ? 'TIME OVER • DECISION' : 'DOUBLE DRAW');
    }

    // Broadcast authoritative snapshot to guest (~20 Hz)
    if (this._isOnline() && this.isHost && this.net.peerConnected) {
      this.netSendAccum += dt;
      if (this.netSendAccum >= 0.05) {
        this.netSendAccum = 0;
        this.net.send(this._buildSnapshot());
      }
    }

    this._updateHUD();
  }

  _triggerOverdrive() {
    const w = this.world;
    w.overdrive = true;
    w.shake = 22;
    w.flashAlpha = 0.55;
    w.flashColor = '#ff1f4f';
    w.camZoom = 1.08;
    w.camFocusX = WORLD_W / 2;
    w.camFocusY = GROUND_Y - 120;
    this.el.overdriveVignette.classList.add('active');
    this.el.hudClockWrap.classList.add('overdrive');
    this.el.clockPhase.textContent = 'MAHA-OD!';
    this.el.clockSub.textContent = '2× SPD • 2× DHAMAKA';
    this._showBanner('MAHA-OVERDRIVE', '2× SPEED • 2× DHAMAKA • ARENA SHRINKING', 'overdrive', 1650);
    sound.overdrive();
    this.controls.vibrate([40, 25, 60]);
    for (const f of w.fighters) {
      f.energy = Math.min(100, f.energy + 35);
      this._spawnBurst(f.x, f.y - 148, '#ff2f55', 26, 460);
    }
  }

  _applyHazardDamage(f) {
    const dmg = 5;
    f.hp = Math.max(0, f.hp - dmg);
    f.hitFlash = 0.14;
    const centerDir = f.x < WORLD_W / 2 ? 1 : -1;
    f.vx = centerDir * 320;
    this.world.shake = Math.max(this.world.shake, 7);
    this._addFloatingText(f.x, f.y - 245, `HAZARD -${dmg}`, '#ff5a70', 26);
    this._spawnBurst(f.x, f.y - 140, '#ff2a55', 12, 320);
    sound.hazardTick();
  }

  _updateFighter(f, foe, inp, dt) {
    const w = this.world;
    const p = f.def.physics;
    const speedMult = w.overdrive ? 1.55 : 1.0; // Dramatic but controllable Overdrive blitz feel!
    const energyGainRate = w.overdrive ? 18 : 7.5;

    // Cooldowns & timers
    f.attackCooldown = Math.max(0, f.attackCooldown - dt);
    f.dashCooldown = Math.max(0, f.dashCooldown - dt);
    f.specialCooldown = Math.max(0, f.specialCooldown - dt);
    f.invuln = Math.max(0, f.invuln - dt);
    f.hitFlash = Math.max(0, f.hitFlash - dt);
    f.parryWindow = Math.max(0, f.parryWindow - dt);
    f.energy = Math.min(100, f.energy + energyGainRate * dt);
    f.ghostHp += (f.hp - f.ghostHp) * Math.min(1, dt * 4.5);

    if (f.comboResetTimer > 0) {
      f.comboResetTimer -= dt;
      if (f.comboResetTimer <= 0) f.comboStep = 0;
    }
    if (f.comboDecay > 0) {
      f.comboDecay -= dt;
      if (f.comboDecay <= 0) f.comboCount = 0;
    }

    // Recover squash/stretch
    f.scaleX += (1 - f.scaleX) * Math.min(1, dt * 14);
    f.scaleY += (1 - f.scaleY) * Math.min(1, dt * 14);

    // Always face opponent when idle/moving/blocking
    if (['idle', 'move', 'block'].includes(f.state)) {
      if (Math.abs(foe.x - f.x) > 8) {
        f.facing = foe.x >= f.x ? 1 : -1;
      }
    }

    // Manage active state timer
    const inLockedState = ['hurt', 'stun', 'dash', 'attack_light', 'attack_heavy', 'special'].includes(f.state);
    if (inLockedState) {
      f.stateTimer -= dt;
      // Trigger dash afterimages
      if (f.state === 'dash' || (f.state === 'special' && f.def.id === 'ignis')) {
        if (Math.random() < 0.72) {
          w.afterimages.push({
            x: f.x,
            y: f.y,
            facing: f.facing,
            color: w.overdrive ? '#ff3864' : f.def.primaryColor,
            life: 0.22,
            maxLife: 0.22,
          });
        }
      }

      // Check active attack hit frame
      if ((f.state === 'attack_light' || f.state === 'attack_heavy') && !f.attackHitDone) {
        const elapsed = f.stateDuration - f.stateTimer;
        const startup = f.state === 'attack_heavy' ? p.heavyStartup : p.lightStartup;
        if (elapsed >= startup) {
          f.attackHitDone = true;
          this._resolveMeleeHit(f, foe, f.state === 'attack_heavy');
        }
      }

      // Ignis Solar Fang continuous charge hitbox
      if (f.state === 'special' && f.def.id === 'ignis' && !f.attackHitDone) {
        this._spawnBurst(f.x, f.y - 148, '#ff6a2b', 3, 240);
        if (Math.abs(f.x - foe.x) < 155 && Math.abs(f.y - foe.y) < 190) {
          f.attackHitDone = true;
          this._applyDamage(f, foe, 16, true, 640, -340, 'SOLAR FANG!');
        }
      }

      if (f.stateTimer <= 0) {
        f.state = 'idle';
      }
    }

    // Actions allowed when not locked
    if (!inLockedState) {
      // Fresh block press grants 0.16s PERFECT PARRY window!
      if (inp.block) {
        if (!f.wasBlocking) {
          f.parryWindow = 0.16;
        }
        f.state = 'block';
        f.vx *= Math.pow(0.08, dt);
      } else if (inp.special && f.energy >= p.specialCost && f.specialCooldown <= 0) {
        this._triggerSpecial(f, foe);
      } else if (inp.dash && f.dashCooldown <= 0) {
        const dir = inp.right ? 1 : (inp.left ? -1 : f.facing);
        f.facing = foe.x >= f.x ? 1 : -1;
        f.state = 'dash';
        f.stateDuration = 0.18;
        f.stateTimer = 0.18;
        f.dashCooldown = w.overdrive ? 0.36 : 0.62;
        f.invuln = 0.17;
        f.vx = dir * p.dashSpeed * (w.overdrive ? 1.25 : 1);
        f.scaleX = 1.28;
        f.scaleY = 0.82;
        this._spawnBurst(f.x, f.y - 60, f.def.primaryColor, 10, 280);
        sound.dash();
      } else if (inp.heavy && f.attackCooldown <= 0) {
        this._startAttack(f, true);
      } else if (inp.light && f.attackCooldown <= 0) {
        this._startAttack(f, false);
      } else {
        // Horizontal movement
        const moveDir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        const targetVx = moveDir * p.moveSpeed * speedMult;
        f.vx += (targetVx - f.vx) * Math.min(1, dt * (f.onGround ? 18 : 10));
        f.state = Math.abs(f.vx) > 25 && f.onGround ? 'move' : 'idle';
      }

      // Jump / Double Jump
      if (inp.jump && f.jumpsLeft > 0) {
        f.vy = p.jumpVel * (w.overdrive ? 1.07 : 1);
        f.onGround = false;
        f.jumpsLeft -= 1;
        f.scaleX = 0.8;
        f.scaleY = 1.22;
        this._spawnBurst(f.x, f.y - 4, '#d9d2e8', 7, 150);
        sound.whoosh(false);
      }
    } else if (f.state === 'hurt' || f.state === 'stun') {
      f.vx *= Math.pow(0.06, dt);
    } else if (f.state === 'attack_light' || f.state === 'attack_heavy') {
      f.vx *= Math.pow(0.03, dt);
    }

    f.wasBlocking = inp.block;

    // Physics integration
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    if (!f.onGround) {
      f.vy += GRAVITY * dt;
    }

    // Ground collision
    if (f.y >= GROUND_Y) {
      if (!f.onGround && f.vy > 260) {
        f.scaleX = 1.18;
        f.scaleY = 0.84;
        this._spawnBurst(f.x, GROUND_Y, '#b5a8c4', 5, 110);
      }
      f.y = GROUND_Y;
      f.vy = 0;
      f.onGround = true;
      f.jumpsLeft = 2;
    }

    // Keep fighters inside safe camera stage bounds so neither is ever clipped at the corner!
    f.x = Math.max(150, Math.min(WORLD_W - 150, f.x));

    // Update flowing scarf trail
    this._updateTrail(f, dt);
  }

  _updateTrail(f, dt) {
    const anchorX = f.x - f.facing * (f.def.id === 'nyx' ? 14 : 10);
    const anchorY = f.y - (f.def.id === 'nyx' ? 236 : 210);
    f.trail.unshift({ x: anchorX, y: anchorY });
    for (let i = 1; i < f.trail.length; i++) {
      f.trail[i].x -= f.facing * 125 * dt;
      f.trail[i].y += Math.sin(performance.now() * 0.011 + i * 0.85) * 44 * dt;
    }
    if (f.trail.length > 10) f.trail.pop();
  }

  _startAttack(f, heavy) {
    const p = f.def.physics;
    const dur = heavy ? 0.34 : 0.19;
    f.state = heavy ? 'attack_heavy' : 'attack_light';
    f.stateDuration = dur;
    f.stateTimer = dur;
    f.attackHitDone = false;
    f.attackCooldown = (heavy ? p.heavyCooldown : p.lightCooldown) * (this.world.overdrive ? 0.72 : 1);
    f.comboStep = heavy ? 0 : ((f.comboStep + 1) % 3);
    f.comboResetTimer = 0.7;
    f.vx = f.facing * (heavy ? 310 : 185);

    this.world.slashes.push({
      x: f.x + f.facing * (heavy ? 64 : 52),
      y: f.y - (heavy ? 168 : 158),
      facing: f.facing,
      radius: heavy ? p.heavyRange * 0.72 : p.lightRange * 0.66,
      startAngle: heavy ? -1.55 : -1.05,
      endAngle: heavy ? 1.15 : 0.82,
      color: this.world.overdrive ? '#ff3b5c' : f.def.primaryColor,
      heavy,
      life: heavy ? 0.22 : 0.14,
      maxLife: heavy ? 0.22 : 0.14,
    });
    sound.whoosh(heavy);
  }

  _resolveMeleeHit(att, def, heavy) {
    const p = att.def.physics;
    const reach = heavy ? p.heavyRange : p.lightRange;
    const dx = def.x - att.x;
    const dy = Math.abs(def.y - att.y);
    const inFront = dx * att.facing >= -38;
    if (inFront && Math.abs(dx) <= reach + 34 && dy <= 195) {
      const baseDmg = heavy ? p.heavyDmg : p.lightDmg;
      this._applyDamage(att, def, baseDmg, heavy, heavy ? 480 : 240, heavy ? -240 : -70);
    }
  }

  _triggerSpecial(f, foe) {
    const p = f.def.physics;
    f.energy = Math.max(0, f.energy - p.specialCost);
    f.specialCooldown = p.specialCooldown * (this.world.overdrive ? 0.65 : 1);
    f.state = 'special';
    f.attackHitDone = false;
    sound.special(f.def.id);

    if (f.def.id === 'kaze') {
      // SHADOW STEP: Blink behind rival with a massive void cross-slash!
      const startX = f.x;
      this.world.afterimages.push({ x: startX, y: f.y, facing: f.facing, color: f.def.primaryColor, life: 0.35, maxLife: 0.35 });
      this._spawnBurst(startX, f.y - 145, f.def.primaryColor, 20, 360);
      const behindDir = foe.x >= f.x ? 1 : -1;
      const minX = Math.max(150, this.world.hazardLeft + 30);
      const maxX = Math.min(WORLD_W - 150, this.world.hazardRight - 30);
      f.x = Math.max(minX, Math.min(maxX, foe.x + behindDir * 135));
      f.facing = foe.x >= f.x ? 1 : -1;
      f.stateDuration = 0.28;
      f.stateTimer = 0.28;
      f.invuln = 0.25;
      this.world.slashes.push({
        x: foe.x,
        y: foe.y - 155,
        facing: f.facing,
        radius: 155,
        startAngle: -1.75,
        endAngle: 1.55,
        color: '#c98aff',
        heavy: true,
        life: 0.28,
        maxLife: 0.28,
      });
      this._applyDamage(f, foe, 15, true, 420, -240, 'SHADOW STEP!');
    } else if (f.def.id === 'ignis') {
      // SOLAR FANG: Blazing dash punch
      f.stateDuration = 0.34;
      f.stateTimer = 0.34;
      f.vx = f.facing * 980;
      f.invuln = 0.2;
      this._addFloatingText(f.x, f.y - 270, 'SOLAR FANG!', '#ff9b42', 26);
      this._spawnBurst(f.x, f.y - 150, '#ff5e2b', 18, 340);
    } else if (f.def.id === 'raijin') {
      // VOLT SURGE: Fast lightning glaive wave projectile
      f.stateDuration = 0.28;
      f.stateTimer = 0.28;
      this.world.projectiles.push({
        ownerId: f.id,
        kind: 'bolt',
        x: f.x + f.facing * 88,
        y: f.y - 156,
        vx: f.facing * 880,
        vy: 0,
        dmg: 12,
        color: f.def.primaryColor,
        life: 1.5,
      });
      this._spawnBurst(f.x + f.facing * 88, f.y - 156, '#35e0ff', 16, 280);
    } else if (f.def.id === 'nyx') {
      // PETAL REAP: Backflip releasing 3 spread razor lotus fans
      f.stateDuration = 0.26;
      f.stateTimer = 0.26;
      f.vx = -f.facing * 360;
      f.vy = -490;
      f.onGround = false;
      [-135, 0, 135].forEach((vy) => {
        this.world.projectiles.push({
          ownerId: f.id,
          kind: 'fan',
          x: f.x + f.facing * 68,
          y: f.y - 165,
          vx: f.facing * 760,
          vy,
          dmg: 7,
          color: f.def.primaryColor,
          life: 1.25,
        });
      });
      this._spawnBurst(f.x, f.y - 165, '#ff3b8e', 16, 280);
    }
  }

  _applyDamage(att, def, baseDmg, heavy, knockX, knockY, callout = '') {
    const w = this.world;
    if (def.invuln > 0) return;

    // PERFECT PARRY!
    if (def.state === 'block' && def.parryWindow > 0) {
      def.parries += 1;
      def.energy = Math.min(100, def.energy + 28);
      att.state = 'stun';
      att.stateDuration = 0.65;
      att.stateTimer = 0.65;
      att.vx = -att.facing * 220;
      w.hitstop = 0.11;
      w.shake = 14;
      w.flashAlpha = 0.28;
      w.flashColor = '#ffd15c';
      w.rings.push({ x: def.x + def.facing * 52, y: def.y - 165, radius: 22, maxRadius: 165, color: '#ffd15c', width: 9, life: 0.3, maxLife: 0.3 });
      this._addFloatingText(def.x, def.y - 285, 'KYA BAAT! PARRY!', '#ffd15c', 30);
      this._spawnBurst(def.x + def.facing * 52, def.y - 165, '#ffd15c', 26, 440);
      this.controls.vibrate([20, 15, 35]);
      sound.parry();
      if (this._isOnline() && this.isHost && this.net.peerConnected) {
        w.netEvents.push({ kind: 'parry', x: def.x, y: def.y, facing: def.facing });
      }
      return;
    }

    // Standard Block (75% damage reduction)
    const blocked = def.state === 'block';
    const mult = w.overdrive ? 2.0 : 1.0; // Slide 5: 2X Attack Damage in Overdrive!
    let finalDmg = Math.round(baseDmg * mult * (blocked ? 0.25 : 1));
    def.hp = Math.max(0, def.hp - finalDmg);
    att.damageDealt += finalDmg;
    att.energy = Math.min(100, att.energy + (blocked ? 6 : 12));
    def.energy = Math.min(100, def.energy + (blocked ? 8 : 7));

    if (blocked) {
      def.vx = att.facing * (heavy ? 290 : 150);
      this._spawnBurst(def.x - def.facing * 34, def.y - 155, '#d6e5ff', 12, 280);
      this._addFloatingText(def.x, def.y - 260, `GUARD -${finalDmg}`, '#d6e5ff', 22);
      w.hitstop = 0.035;
      w.shake = 6;
      sound.block();
      if (this._isOnline() && this.isHost && this.net.peerConnected) {
        w.netEvents.push({ kind: 'block', x: def.x, y: def.y, facing: def.facing, dmg: finalDmg });
      }
      return;
    }

    // Clean Hit!
    att.comboCount += 1;
    att.comboDecay = 1.9;
    if (att.comboCount > att.maxCombo) att.maxCombo = att.comboCount;

    def.state = 'hurt';
    def.stateDuration = heavy ? 0.32 : 0.18;
    def.stateTimer = def.stateDuration;
    def.hitFlash = 0.13;
    def.vx = att.facing * knockX;
    if (knockY < -100) {
      def.vy = knockY;
      def.onGround = false;
    }
    def.scaleX = 0.9;
    def.scaleY = 1.1;

    w.hitstop = heavy ? 0.068 : 0.034;
    w.shake = Math.max(w.shake, heavy ? 17 : 8);
    w.rings.push({
      x: (att.x + def.x) * 0.5,
      y: def.y - 158,
      radius: 16,
      maxRadius: heavy ? 145 : 88,
      color: w.overdrive ? '#ff3b5c' : '#f2ecff',
      width: heavy ? 8 : 5,
      life: 0.22,
      maxLife: 0.22,
    });
    this._spawnBurst((att.x + def.x) * 0.5, def.y - 158, w.overdrive ? '#ff3a58' : '#ffd8b0', heavy ? 22 : 14, heavy ? 490 : 340);

    const dmgColor = w.overdrive ? '#ff596e' : (heavy ? '#ffd97a' : '#f5f0ff');
    const txt = callout
      ? `${callout} -${finalDmg}`
      : (w.overdrive ? `DHAMAKA 2× -${finalDmg}` : (heavy ? `DHISHUM! -${finalDmg}` : `-${finalDmg}`));
    this._addFloatingText(def.x, def.y - 268, txt, dmgColor, heavy || w.overdrive ? 30 : 24);
    this.controls.vibrate(heavy ? 24 : 10);
    if (att.comboCount === 4) {
      sound.speakDesi('Dhamaka! Shabaash!', { rate: 1.15 });
    }
    sound.hit(heavy, att.comboCount);
    if (this._isOnline() && this.isHost && this.net.peerConnected) {
      w.netEvents.push({
        kind: 'hit',
        x: (att.x + def.x) * 0.5,
        defX: def.x,
        defY: def.y,
        heavy,
        combo: att.comboCount,
        txt,
        color: dmgColor,
      });
    }
  }

  _updateProjectiles(dt) {
    const w = this.world;
    for (let i = w.projectiles.length - 1; i >= 0; i--) {
      const pr = w.projectiles[i];
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      pr.life -= dt;
      if (Math.random() < 0.6) {
        w.particles.push({
          x: pr.x,
          y: pr.y,
          vx: -pr.vx * 0.1 + (Math.random() - 0.5) * 40,
          vy: (Math.random() - 0.5) * 60,
          size: 3.5,
          color: pr.color,
          life: 0.22,
          maxLife: 0.22,
          streak: false,
        });
      }

      const owner = w.fighters.find((f) => f.id === pr.ownerId);
      const foe = w.fighters.find((f) => f.id !== pr.ownerId);
      if (owner && foe && Math.abs(pr.x - foe.x) < 68 && Math.abs(pr.y - (foe.y - 148)) < 138) {
        this._applyDamage(owner, foe, pr.dmg, pr.kind === 'bolt', 360, -180, pr.kind === 'bolt' ? 'VOLT SURGE!' : 'LOTUS!');
        w.projectiles.splice(i, 1);
        continue;
      }

      if (pr.life <= 0 || pr.x < -60 || pr.x > WORLD_W + 60 || pr.y > GROUND_Y + 30) {
        w.projectiles.splice(i, 1);
      }
    }
  }

  _updateEffects(dt) {
    const w = this.world;
    for (let i = w.particles.length - 1; i >= 0; i--) {
      const p = w.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 420 * dt;
      p.life -= dt;
      if (p.life <= 0) w.particles.splice(i, 1);
    }
    for (let i = w.slashes.length - 1; i >= 0; i--) {
      w.slashes[i].life -= dt;
      if (w.slashes[i].life <= 0) w.slashes.splice(i, 1);
    }
    for (let i = w.rings.length - 1; i >= 0; i--) {
      const r = w.rings[i];
      r.life -= dt;
      r.radius = r.maxRadius * (1 - r.life / r.maxLife);
      if (r.life <= 0) w.rings.splice(i, 1);
    }
    for (let i = w.afterimages.length - 1; i >= 0; i--) {
      w.afterimages[i].life -= dt;
      if (w.afterimages[i].life <= 0) w.afterimages.splice(i, 1);
    }
    for (let i = w.floatingTexts.length - 1; i >= 0; i--) {
      const ft = w.floatingTexts[i];
      ft.y += ft.vy * dt;
      ft.life -= dt;
      if (ft.life <= 0) w.floatingTexts.splice(i, 1);
    }
  }

  _spawnBurst(x, y, color, count, speed) {
    const mult = this.graphicsQuality === 'low' ? 0.45 : (this.graphicsQuality === 'mid' ? 0.7 : 1);
    const total = Math.max(2, Math.round(count * mult));
    for (let i = 0; i < total; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.75) * speed;
      this.world.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 60,
        size: 2.2 + Math.random() * 3.2,
        color,
        life: 0.22 + Math.random() * 0.28,
        maxLife: 0.5,
        streak: true,
      });
    }
  }

  _addFloatingText(x, y, text, color, size = 22) {
    // Stagger vertically when another callout is nearby so labels never stack on top of each other
    let adjustedY = y;
    for (const ft of this.world.floatingTexts) {
      if (Math.abs(ft.x - x) < 160 && Math.abs(ft.y - adjustedY) < 34) {
        adjustedY = ft.y - 36;
      }
    }
    this.world.floatingTexts.push({
      x,
      y: adjustedY,
      vy: -68,
      text,
      color,
      size,
      life: 0.85,
      maxLife: 0.85,
    });
  }

  _finishMatch(winner, reason) {
    const w = this.world;
    if (w.phase === 'ko' || w.phase === 'result') return;
    w.phase = 'ko';
    w.koTimer = 1.65;
    w.winner = winner;
    w.endReason = reason;
    w.flashAlpha = 0.75;
    w.flashColor = '#ffd15c';
    w.shake = 26;
    if (winner) {
      w.camFocusX = winner.x;
      w.camFocusY = winner.y - 150;
      const loser = w.fighters.find((f) => f !== winner);
      if (loser) loser.state = 'ko';
    }
    if (this._isOnline() && this.isHost && this.net.peerConnected) {
      const [p1, p2] = w.fighters;
      this.net.send({
        type: 'match_end',
        winnerSlot: winner ? winner.slot : null,
        reason,
        elapsed: w.elapsed,
        p1Stats: p1 ? { hp: p1.hp, damageDealt: p1.damageDealt, maxCombo: p1.maxCombo } : null,
        p2Stats: p2 ? { hp: p2.hp, damageDealt: p2.damageDealt, maxCombo: p2.maxCombo } : null,
      });
    }
    this._showBanner(
      reason.includes('K.O.') ? 'KHATAM! K.O.!' : (reason.includes('DRAW') ? 'BARABARI!' : 'SAMAY SAMAAPT!'),
      winner ? `SHABAASH ${winner.def.name}!` : 'EK AUR MUQABLA!',
      'ko',
      1650
    );
    this.controls.vibrate([50, 30, 80]);
    sound.ko();
    sound.speakDesi(winner ? `Khatam! ${winner.def.name} jeet gaya! Shabaash!` : 'Barabari! Ek aur muqabla!', { interrupt: true, rate: 1.08 });
  }

  _syncRematchButtonState() {
    if (!this.el.rematchBtn) return;
    if (!this._isOnline() || !this.net.peerConnected) {
      this.el.rematchBtn.textContent = 'REMATCH';
      return;
    }
    if (this.myRematchReady && !this.peerRematchReady) {
      this.el.rematchBtn.textContent = 'REMATCH ✓ (WAITING RIVAL)';
    } else if (!this.myRematchReady && this.peerRematchReady) {
      this.el.rematchBtn.textContent = 'REMATCH (RIVAL READY!)';
    } else if (this.myRematchReady && this.peerRematchReady) {
      this.el.rematchBtn.textContent = 'STARTING REMATCH…';
    } else {
      this.el.rematchBtn.textContent = 'REMATCH';
    }
  }

  async _checkBothRematchStart() {
    if (!this._isOnline() || !this.net.peerConnected) return;
    if (this.myRematchReady && this.peerRematchReady) {
      this._clearWipeTimer();
      if (this.isHost) {
        this.myRematchReady = false;
        this.peerRematchReady = false;
        if (this.roomWiped && this.net.roomId) {
          await this.net.createOrJoin(this.net.roomId, 'p1');
        }
        this.net.send({ type: 'start_match', p1Id: this.p1Id, p2Id: this.p2Id });
        this._showMatchLoadingScreen(() => this.startMatch());
      }
    }
  }

  _openResultScreen() {
    const w = this.world;
    const p1 = w.fighters[0];
    const p2 = w.fighters[1];
    const win = w.winner || p1;

    this.myRematchReady = false;
    this.peerRematchReady = false;
    this._syncRematchButtonState();

    this.el.resultReason.textContent = w.endReason;
    this.el.winnerImg.src = win.def.portrait;
    if (w.winner && this._isOnline()) {
      const winnerPlayer = win.slot === 'p1'
        ? (this.isHost ? (this.playerName || 'P1') : (this.rivalName || 'P1'))
        : (this.isHost ? (this.rivalName || 'P2') : (this.playerName || 'P2'));
      this.el.winnerName.textContent = `${winnerPlayer.toUpperCase()} (${win.def.name})`;
    } else {
      this.el.winnerName.textContent = w.winner ? `${win.def.name} (${win.slot.toUpperCase()})` : 'DRAW';
    }
    this.el.winnerQuote.textContent = `"${win.def.quote}"`;
    this.el.statTime.textContent = `${w.elapsed.toFixed(1)}s`;
    this.el.statOverdrive.textContent = w.overdrive ? 'YES (2×)' : 'NO';
    this.el.statP1.textContent = `${p1.damageDealt} / ${p1.maxCombo}×`;
    this.el.statP2.textContent = `${p2.damageDealt} / ${p2.maxCombo}×`;

    this._showScreen('result');
    this._startTTLWipeCountdown();
  }

  _startTTLWipeCountdown() {
    this._clearWipeTimer();
    this.wipeCountdown = ROOM_TTL_WIPE_SEC;
    this.el.ttlWipeBox.classList.remove('wiped');
    this.el.wipeBarFill.style.width = '100%';
    this.el.wipeStatusText.textContent = `VOLATILE ROOM SELF-DESTRUCTING IN ${this.wipeCountdown}s…`;
    this.el.wipeSubText.textContent = 'Zero database • No cookies • Room bytes purge to 0 B automatically.';

    this.wipeTimer = setInterval(() => {
      this.wipeCountdown -= 1;
      if (this.wipeCountdown <= 0) {
        this._clearWipeTimer();
        sound.wipe();
        this._performMemoryWipe('TTL EXPIRED — ROOM VANISHED');
      } else {
        this.el.wipeStatusText.textContent = `VOLATILE ROOM SELF-DESTRUCTING IN ${this.wipeCountdown}s…`;
        this.el.wipeBarFill.style.width = `${(this.wipeCountdown / ROOM_TTL_WIPE_SEC) * 100}%`;
        this._updateRamHUD();
      }
    }, 1000);
  }

  _clearWipeTimer() {
    if (this.wipeTimer) {
      clearInterval(this.wipeTimer);
      this.wipeTimer = null;
    }
  }

  _performMemoryWipe(reason) {
    this.roomWiped = true;
    this.net.wipeRoom(reason);
    // Zero volatile world arrays
    this.world.projectiles = [];
    this.world.particles = [];
    this.world.afterimages = [];
    this.world.slashes = [];
    this.world.floatingTexts = [];
    this.el.ttlWipeBox.classList.add('wiped');
    this.el.wipeStatusText.textContent = 'ROOM WIPED — 0 B TRACE REMAINING';
    this.el.wipeSubText.textContent = `${reason} • No database rows ever created.`;
    this._updateRamHUD();
  }

  _buildSnapshot() {
    const w = this.world;
    const events = w.netEvents.splice(0, w.netEvents.length);
    return {
      type: 'snapshot',
      timer: w.timer,
      elapsed: w.elapsed,
      overdrive: w.overdrive,
      hazardLeft: w.hazardLeft,
      hazardRight: w.hazardRight,
      fighters: w.fighters.map((f) => ({
        x: f.x, y: f.y, vx: f.vx, vy: f.vy, facing: f.facing,
        hp: f.hp, energy: f.energy, state: f.state, stateTimer: f.stateTimer,
        stateDuration: f.stateDuration, hitFlash: f.hitFlash, comboCount: f.comboCount,
        damageDealt: f.damageDealt, maxCombo: f.maxCombo, onGround: f.onGround,
      })),
      projectiles: w.projectiles,
      events,
    };
  }

  _applySnapshot(snap) {
    const w = this.world;
    w.timer = snap.timer;
    if (typeof snap.elapsed === 'number') w.elapsed = snap.elapsed;
    if (snap.overdrive && !w.overdrive) this._triggerOverdrive();
    w.hazardLeft = snap.hazardLeft;
    w.hazardRight = snap.hazardRight;
    snap.fighters.forEach((sf, i) => {
      const f = w.fighters[i];
      if (!f) return;
      const curX = f.x;
      const curY = f.y;
      Object.assign(f, sf);
      if (Math.abs(sf.x - curX) < 90) f.x = curX + (sf.x - curX) * 0.65;
      if (Math.abs(sf.y - curY) < 90) f.y = curY + (sf.y - curY) * 0.65;
      f.ghostHp += (f.hp - f.ghostHp) * 0.25;
    });
    w.projectiles = snap.projectiles || [];
    if (Array.isArray(snap.events)) {
      for (const ev of snap.events) {
        if (ev.kind === 'hit') {
          w.hitstop = ev.heavy ? 0.068 : 0.034;
          w.shake = Math.max(w.shake, ev.heavy ? 17 : 8);
          this._spawnBurst(ev.x, ev.defY - 158, w.overdrive ? '#ff3a58' : '#ffd8b0', ev.heavy ? 22 : 14, ev.heavy ? 490 : 340);
          this._addFloatingText(ev.defX, ev.defY - 268, ev.txt, ev.color, ev.heavy || w.overdrive ? 30 : 24);
          sound.hit(ev.heavy, ev.combo);
        } else if (ev.kind === 'block') {
          w.hitstop = 0.035;
          w.shake = 6;
          this._spawnBurst(ev.x - ev.facing * 34, ev.y - 155, '#d6e5ff', 12, 280);
          this._addFloatingText(ev.x, ev.y - 260, `GUARD -${ev.dmg}`, '#d6e5ff', 22);
          sound.block();
        } else if (ev.kind === 'parry') {
          w.hitstop = 0.11;
          w.shake = 14;
          w.flashAlpha = 0.28;
          w.flashColor = '#ffd15c';
          w.rings.push({ x: ev.x + ev.facing * 52, y: ev.y - 165, radius: 22, maxRadius: 165, color: '#ffd15c', width: 9, life: 0.3, maxLife: 0.3 });
          this._addFloatingText(ev.x, ev.y - 285, 'KYA BAAT! PARRY!', '#ffd15c', 30);
          this._spawnBurst(ev.x + ev.facing * 52, ev.y - 165, '#ffd15c', 26, 440);
          sound.parry();
        }
      }
    }
  }

  _updateHUD() {
    const w = this.world;
    const p1 = w.fighters[0];
    const p2 = w.fighters[1];
    if (!p1 || !p2) return;

    const p1HpPct = `${((p1.hp / p1.maxHp) * 100).toFixed(2)}%`;
    const p1GhostPct = `${((p1.ghostHp / p1.maxHp) * 100).toFixed(2)}%`;
    const p1HpTxt = String(Math.ceil(p1.hp));
    const p1EnPct = `${p1.energy.toFixed(1)}%`;
    const p1Ready = p1.energy >= p1.def.physics.specialCost;

    const p2HpPct = `${((p2.hp / p2.maxHp) * 100).toFixed(2)}%`;
    const p2GhostPct = `${((p2.ghostHp / p2.maxHp) * 100).toFixed(2)}%`;
    const p2HpTxt = String(Math.ceil(p2.hp));
    const p2EnPct = `${p2.energy.toFixed(1)}%`;
    const p2Ready = p2.energy >= p2.def.physics.specialCost;

    const clockTxt = w.timer <= 10 ? w.timer.toFixed(1) : String(Math.ceil(w.timer));

    const cache = this._hudCache || (this._hudCache = {});
    if (cache.p1HpPct !== p1HpPct) { cache.p1HpPct = p1HpPct; this.el.hudP1Hp.style.width = p1HpPct; }
    if (cache.p1GhostPct !== p1GhostPct) { cache.p1GhostPct = p1GhostPct; this.el.hudP1HpGhost.style.width = p1GhostPct; }
    if (cache.p1HpTxt !== p1HpTxt) { cache.p1HpTxt = p1HpTxt; this.el.hudP1HpNum.textContent = p1HpTxt; }
    if (cache.p1EnPct !== p1EnPct) { cache.p1EnPct = p1EnPct; this.el.hudP1Energy.style.width = p1EnPct; }
    if (cache.p1Ready !== p1Ready) { cache.p1Ready = p1Ready; this.el.hudP1Energy.classList.toggle('ready', p1Ready); }

    if (cache.p2HpPct !== p2HpPct) { cache.p2HpPct = p2HpPct; this.el.hudP2Hp.style.width = p2HpPct; }
    if (cache.p2GhostPct !== p2GhostPct) { cache.p2GhostPct = p2GhostPct; this.el.hudP2HpGhost.style.width = p2GhostPct; }
    if (cache.p2HpTxt !== p2HpTxt) { cache.p2HpTxt = p2HpTxt; this.el.hudP2HpNum.textContent = p2HpTxt; }
    if (cache.p2EnPct !== p2EnPct) { cache.p2EnPct = p2EnPct; this.el.hudP2Energy.style.width = p2EnPct; }
    if (cache.p2Ready !== p2Ready) { cache.p2Ready = p2Ready; this.el.hudP2Energy.classList.toggle('ready', p2Ready); }

    if (cache.clockTxt !== clockTxt) { cache.clockTxt = clockTxt; this.el.clockDigits.textContent = clockTxt; }

    if (cache.p1Combo !== p1.comboCount) {
      cache.p1Combo = p1.comboCount;
      this.el.p1ComboBadge.classList.toggle('hidden', p1.comboCount < 2);
      this.el.p1ComboBadge.querySelector('strong').textContent = p1.comboCount;
    }
    if (cache.p2Combo !== p2.comboCount) {
      cache.p2Combo = p2.comboCount;
      this.el.p2ComboBadge.classList.toggle('hidden', p2.comboCount < 2);
      this.el.p2ComboBadge.querySelector('strong').textContent = p2.comboCount;
    }

    const now = performance.now();
    if (!this._lastRamHud || now - this._lastRamHud > 350) {
      this._lastRamHud = now;
      this._updateRamHUD();
    }
  }

  _updateRamHUD() {
    const estBytes = this.roomWiped
      ? 0
      : (this.world.phase === 'fighting' || this.world.phase === 'intro'
          ? 248 + this.world.projectiles.length * 64 + this.net.bytesInMemory
          : this.net.bytesInMemory);

    this.el.ramBadgeText.textContent = `RAM: ${estBytes} B • SESSION DB`;
    const storageText = this.net.transport === 'ws'
      ? 'NODE.JS SESSION MAP'
      : (this.net.transport === 'tab' ? 'TAB RELAY (SESSION)' : 'BROWSER RAM ONLY');
    const roomText = this.net.roomId || (this.world.phase === 'fighting' ? 'LOCAL-MEM' : '—');
    const ttlText = this.world.phase === 'fighting'
      ? `${Math.ceil(this.world.timer)}s`
      : (this.world.phase === 'result' && !this.roomWiped ? `${this.wipeCountdown}s` : (this.roomWiped ? 'WIPED' : '60s'));
    const modeText = this.mode.toUpperCase();

    this.el.insBytes.textContent = `${estBytes} B`;
    this.el.insRoom.textContent = roomText;
    this.el.insStorage.textContent = storageText;
    this.el.insTtl.textContent = ttlText;
    this.el.insMode.textContent = modeText;

    if (this.el.setInsBytes) this.el.setInsBytes.textContent = `${estBytes} B`;
    if (this.el.setInsRoom) this.el.setInsRoom.textContent = roomText;
    if (this.el.setInsStorage) this.el.setInsStorage.textContent = storageText;
    if (this.el.setInsTtl) this.el.setInsTtl.textContent = ttlText;
    if (this.el.setInsMode) this.el.setInsMode.textContent = modeText;
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__APEX_CLASH__ = new ApexClashGame();
});
})();
