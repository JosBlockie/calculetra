import { solveNumbers } from './solver.js';
import {
  applyLiveTileBackspace,
  applyLiveTilePick,
  applyLiveTilesClear,
  applyLiveTilesUndoClear,
  applyTargetBackspace,
  applyTargetDigit,
  canExecuteRoundShortcut,
  canShowNumbersQuickFinish,
  canStartRoundTimer,
  clearLettersDraftState,
  cloneLiveNumbersDraft,
  computeLettersInsertIndex,
  computeLettersPrimaryAction,
  computeNumbersOp,
  countWordLetters,
  createGameAudioController,
  createLettersFinishGuard,
  createLiveNumbersDraft,
  createNumbersSolutionCache,
  createRoundClock,
  createSafeStorage,
  createVisibilityLifecycleController,
  decideLiveEntryAction,
  diagnoseDiacriticMismatch,
  formatLetterCountLabel,
  formatRoundMenuHeader,
  getBestDerivedNumbersResult,
  getDependentSettingsState,
  getLettersAccentButtonState,
  getLettersSolverInvitation,
  getLiveDraftActiveSlot,
  getLiveDraftFilledCount,
  getLiveDraftRemainingDeck,
  getLiveTargetStatus,
  getNumbersSolverInvitation,
  getRemainingDeckCounts,
  getRoundMenuActions,
  goToEditLiveTiles,
  insertLetterTileIntoDraft,
  isCapicuaNumber,
  isInteractiveKeyTarget,
  isLettersResultMode,
  isLiveRoundClosed,
  isRoundDefinitivelyFinished,
  moveLetterSlotInDraft,
  removeStepWithCascade,
  resolveEffectiveRoundRules,
  returnLetterSlotToRack,
  shouldBlockConsonantDuringAccentSelect,
  shouldClearLettersDraftAfterAsyncSubmit,
  shouldGlobalPauseResumeKey,
  toggleLiveSlotEdit,
  undoLettersDraftState,
  validateLiveNumbersInput,
} from './game-rules.js';
import {
  drawTenLetters,
  isAccentableVowel,
  isDictionaryLoaded,
  loadDictionary,
  solveLetters,
  stripAccents,
  toggleVowelAccent,
  validateWord,
} from './letters-engine.js';

/* ==========================================================================
   Feature detection & Modern Web Animation Helpers
   ========================================================================== */

let supportsDisplayTransition;
function canTransitionDisplay() {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (!window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  supportsDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return supportsDisplayTransition;
}

function supportsTopLayerExit() {
  return Boolean(window.CSS?.supports?.('overlay', 'auto') && canTransitionDisplay());
}

async function waitForAnimations(el, timeoutMs = 450) {
  const animations = el.getAnimations?.({ subtree: true }) ?? [];
  if (animations.length === 0) return;
  await Promise.race([
    Promise.allSettled(animations.map((a) => a.finished)),
    new Promise((r) => setTimeout(r, timeoutMs)),
  ]);
}

async function hideElement(el) {
  if (el.hidden) return;
  if (canTransitionDisplay()) {
    el.hidden = true;
    return;
  }
  el.setAttribute('data-closing', '');
  await waitForAnimations(el);
  if (el.hasAttribute('data-closing')) {
    el.removeAttribute('data-closing');
    el.hidden = true;
  }
}

function showElement(el) {
  el.removeAttribute('data-closing');
  el.hidden = false;
}

async function removeAnimated(el) {
  if (!el || !el.isConnected) return;
  el.setAttribute('data-closing', '');
  await waitForAnimations(el, 350);
  el.remove();
}

async function closeTopLayer(dialog) {
  if (!dialog.open) return;
  if (!supportsTopLayerExit()) {
    dialog.setAttribute('data-closing', '');
    await waitForAnimations(dialog, 360);
    if (!dialog.hasAttribute('data-closing')) return;
    dialog.removeAttribute('data-closing');
  }
  dialog.close();
}

/* ==========================================================================
   Official 24-Tile Deck & State
   ========================================================================== */

const APP_VERSION = '1.5.50';
// Versión independiente del léxico: actualizar SOLO cuando cambie public/words-es.txt
// para evitar redescargas innecesarias en cambios puramente de UI o lógica.
const DICTIONARY_VERSION = '2026-04-rae';
const DICTIONARY_URL = `/words-es.txt?v=${DICTIONARY_VERSION}`;
const AVATAR_IMG_VERSION = '1.5.1';
const AVATAR_URLS = {
  host: `/img/A.png?v=${AVATAR_IMG_VERSION}`,
  numbers: `/img/D.png?v=${AVATAR_IMG_VERSION}`,
  letters: `/img/H.png?v=${AVATAR_IMG_VERSION}`,
};

function preloadPresenterAvatars() {
  for (const url of Object.values(AVATAR_URLS)) {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    if (typeof img.decode === 'function') {
      img.decode().catch(() => {});
    }
  }
}
const SMALL_DECK = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10];
const LARGE_DECK = [25, 50, 75, 100];
const FULL_DECK = [...SMALL_DECK, ...LARGE_DECK]; // 24 fichas oficiales
const NUMBERS_SECONDS = 45;
const LETTERS_SECONDS = 30;

function getRoundSeconds() {
  return state.discipline === 'letters' ? LETTERS_SECONDS : NUMBERS_SECONDS;
}

const state = {
  discipline: 'numbers', // 'numbers' | 'letters'
  mode: 'solo', // 'solo' (Practicar) | 'live' (En directo)
  phase: 'welcome', // 'welcome' | 'countdown' | 'playing' | 'paused' | 'live-setup'
  // Preferencias guardadas (para próximas rondas; nunca mutan una ronda ya en curso)
  prefs: {
    largeCount: 'auto', // 'auto' | '0' | '1' | '2' | '3' | '4'
    vowelCount: 'auto', // 'auto' | '3' | '4' | '5' | '6'
    askVowelsEachRound: true,
    infiniteTime: false,
    requireAccents: true,
    liveValidateWords: false, // false = programa real (valida al terminar), true = sobre la marcha
  },
  // Reglas efectivas congeladas para la ronda actual
  largeCount: 'auto',
  vowelCount: 'auto',
  askVowelsEachRound: true,
  infiniteTime: false,
  soundProfile: 'arcade', // Retro 8-bit fijo acorde con pixel-art
  requireAccents: true,
  liveValidateWords: false,
  target: 0,
  tiles: [], // { id, value, isDerived, used, stepId }
  steps: [], // { id, aId, bId, aVal, bVal, op, result, resultTileId }
  selectedA: null,
  selectedOp: null,
  nextTileId: 1,
  nextStepId: 1,
  exactReached: false,
  numbersAbandoned: false,
  numbersFinishedManually: false,
  numbersCloseReason: null, // null | 'manual' | 'timeout' | 'exact'
  // Letters state
  letterTiles: [], // { id, char, used }
  wordSlots: [], // { tileId, char }
  letterUndoDraft: null, // copia del borrador tras pulsar Vaciar (null si no hay deshacer)
  wordFeedbackActive: false, // true si hay un aviso temporal/error activo en #word-feedback
  foundWords: [], // { word, length }
  lockedWord: '', // palabra registrada pendiente de veredicto en modo programa real
  rejectedWord: null, // { word, reason } cuando la palabra registrada es rechazada
  lettersRevealed: false,
  lettersChecking: false,
  lettersCloseReason: null, // null | 'manual' | 'timeout'
  lettersDraftRev: 0,
  wordSubmitSeq: 0,
  pendingWordSubmissions: [],
  unverifiedWords: new Set(), // Texto recuperable, independiente de las promesas de esta vista.
  lastVerdict: null,
  lettersResultGuardUntil: 0,
  wasLettersResultMode: false,
  accentArmed: false,
  hasActiveLiveLetters: false,
  // Timer & UI state
  timerEnabled: true,
  soundEnabled: true,
  uiSoundsEnabled: true,
  timerRunning: false,
  timeLeft: NUMBERS_SECONDS,
  remainingMs: NUMBERS_SECONDS * 1000,
  clock: createRoundClock(NUMBERS_SECONDS),
  roundToken: 0,
  solverRequestToken: 0,
  timerInterval: null,
  subTickTimeouts: [],
  countdownTimer: null,
  kbdBuffer: '',
  kbdTimeout: null,
  toastTimeout: null,
  feedbackTimeout: null,
  wordFeedbackTimeout: null,
  liveDraft: createLiveNumbersDraft(),
  liveKeyBuffer: '',
  liveKeyTimeout: null,
  hasActiveLiveRound: false,
};

const sessions = {
  'numbers:solo': null,
  'numbers:live': null,
  'letters:solo': null,
  'letters:live': null,
};

/* ==========================================================================
   DOM References
   ========================================================================== */

const dom = {
  btnHome: document.getElementById('btn-home'),
  btnModeToggle: document.getElementById('btn-mode-toggle'),
  modePillLabel: document.getElementById('mode-pill-label'),
  btnSound: document.getElementById('btn-sound'),
  btnSettings: document.getElementById('btn-settings'),
  btnHelp: document.getElementById('btn-help'),
  confettiCanvas: document.getElementById('confetti-canvas'),
  exactCelebration: document.getElementById('exact-celebration'),
  exactCelebrationCard: document.getElementById('exact-celebration-card'),
  exactCelebrationTitle: document.getElementById('exact-celebration-title'),
  exactCelebrationSub: document.getElementById('exact-celebration-sub'),

  welcomeOverlay: document.getElementById('welcome-overlay'),
  welcomeCard: document.getElementById('welcome-card'),
  welcomeText: document.getElementById('welcome-text'),
  btnWelcomeNumbers: document.getElementById('btn-welcome-numbers'),
  btnWelcomeLetters: document.getElementById('btn-welcome-letters'),
  btnWelcomeLive: document.getElementById('btn-welcome-live'),
  gameStage: document.getElementById('game-stage'),

  verdictWrapper: document.getElementById('verdict-wrapper'),
  verdictCard: document.getElementById('verdict-card'),
  verdictAvatar: document.getElementById('verdict-avatar'),
  verdictAvatarImg: document.getElementById('verdict-avatar-img'),
  verdictTitle: document.getElementById('verdict-title'),
  verdictBody: document.getElementById('verdict-body'),
  verdictActions: document.getElementById('verdict-actions'),
  vowelPromptWrapper: document.getElementById('vowel-prompt-wrapper'),
  roundVowelBtns: Array.from(document.querySelectorAll('[data-pick-vowels]')),
  capicuaPeek: document.getElementById('capicua-peek'),

  dockPill: document.getElementById('discipline-dock-pill'),
  dockNumbers: document.getElementById('dock-numbers'),
  dockLetters: document.getElementById('dock-letters'),

  liveWrapper: document.getElementById('live-setup-wrapper'),
  liveForm: document.getElementById('live-form'),
  liveStep1: document.getElementById('live-step-1'),
  liveStep2: document.getElementById('live-step-2'),
  liveTilesCount: document.getElementById('live-tiles-count'),
  liveSlotBtns: Array.from(document.querySelectorAll('.live-slot-btn')),
  liveEditHint: document.getElementById('live-edit-hint'),
  btnLiveReturnTarget: document.getElementById('btn-live-return-target'),
  btnLiveBackspaceTile: document.getElementById('btn-live-backspace-tile'),
  btnLiveClear: document.getElementById('btn-live-clear'),
  btnLiveUndoClear: document.getElementById('btn-live-undo-clear'),
  btnLiveEditTiles: document.getElementById('btn-live-edit-tiles'),
  liveTilesSummary: document.getElementById('live-tiles-summary'),
  liveTargetDisplay: document.getElementById('live-target-display'),
  liveTargetDigitEls: Array.from(document.querySelectorAll('[data-digit-pos]')),
  btnLiveStart: document.getElementById('btn-live-start'),
  liveError: document.getElementById('live-error'),
  quickChips: document.getElementById('quick-chips'),
  liveNumpad: document.getElementById('live-numpad'),

  lettersLiveWrapper: document.getElementById('letters-live-wrapper'),
  lettersLiveForm: document.getElementById('letters-live-form'),
  lettersLiveInput: document.getElementById('letters-live-input'),
  lettersLiveCount: document.getElementById('letters-live-count'),
  lettersLivePreview: document.getElementById('letters-live-preview'),
  lettersLiveError: document.getElementById('letters-live-error'),
  btnLettersLiveClear: document.getElementById('btn-letters-live-clear'),

  numbersBoard: document.getElementById('numbers-board'),
  lettersBoard: document.getElementById('letters-board'),
  lettersCheckingStatus: document.getElementById('letters-checking-status'),
  lettersResultRack: document.getElementById('letters-result-rack'),
  lettersDraftCount: document.getElementById('letters-draft-count'),
  lettersDraftCountSr: document.getElementById('letters-draft-count-sr'),
  lettersSavedBadge: document.getElementById('letters-saved-badge'),
  lettersSavedMeta: document.getElementById('letters-saved-meta'),
  lettersSavedWord: document.getElementById('letters-saved-word'),
  lettersClearIcon: document.getElementById('letters-clear-icon'),
  lettersClearIconPath: document.getElementById('letters-clear-icon-path'),
  lettersClearLabel: document.getElementById('letters-clear-label'),
  lettersAccentLabel: document.getElementById('letters-accent-label'),
  lettersSubmitIconPath: document.getElementById('letters-submit-icon-path'),
  lettersSubmitLabel: document.getElementById('letters-submit-label'),
  wordBar: document.getElementById('word-bar'),
  wordSlots: document.getElementById('word-slots'),
  wordDropCaret: document.getElementById('word-drop-caret'),
  letterDragGhost: document.getElementById('letter-drag-ghost'),
  lettersSrAnnounce: document.getElementById('letters-sr-announce'),
  wordFeedback: document.getElementById('word-feedback'),
  letterTiles: document.getElementById('letter-tiles'),
  btnLetterAccent: document.getElementById('btn-letter-accent'),
  lettersAccentGlyph: document.getElementById('letters-accent-glyph'),
  btnLetterBackspace: document.getElementById('btn-letter-backspace'),
  btnLetterClear: document.getElementById('btn-letter-clear'),
  btnLetterSubmit: document.getElementById('btn-letter-submit'),
  wordsHistoryWrapper: document.getElementById('words-history-wrapper'),
  wordsHistoryList: document.getElementById('words-history-list'),

  numbersHero: document.getElementById('numbers-hero'),
  numbersTargetStage: document.getElementById('numbers-target-stage'),
  numbersTimerLabel: document.getElementById('numbers-timer-label'),
  numbersTimerTrack: document.getElementById('numbers-timer-track'),
  numbersTimerFill: document.getElementById('numbers-timer-fill'),
  btnNumbersPause: document.getElementById('btn-numbers-pause'),
  btnPauseIconPause: document.getElementById('btn-pause-icon-pause'),
  btnPauseIconOptions: document.getElementById('btn-pause-icon-options'),
  numbersTargetCapsule: document.getElementById('numbers-target-capsule'),
  numbersBestLeft: document.getElementById('numbers-best-left'),
  numbersBestLeftVal: document.getElementById('numbers-best-left-val'),
  numbersBestRight: document.getElementById('numbers-best-right'),
  numbersBestRightVal: document.getElementById('numbers-best-right-val'),
  numbersTargetVal: document.getElementById('numbers-target-val'),
  numbersPauseOverlay: document.getElementById('numbers-pause-overlay'),
  numbersPauseTitle: document.getElementById('numbers-pause-title'),
  numbersPauseTime: document.getElementById('numbers-pause-time'),
  btnPauseResume: document.getElementById('btn-pause-resume'),
  btnPauseResumeLabel: document.getElementById('btn-pause-resume-label'),
  btnPauseRestart: document.getElementById('btn-pause-restart'),
  btnPauseNext: document.getElementById('btn-pause-next'),
  btnPauseNextIconPath: document.getElementById('btn-pause-next-icon-path'),
  btnPauseNextLabel: document.getElementById('btn-pause-next-label'),
  btnPauseFinish: document.getElementById('btn-pause-finish'),
  numbersFinishWrap: document.getElementById('numbers-finish-wrap'),
  btnNumbersFinish: document.getElementById('btn-numbers-finish'),
  btnNumbersFinishLabel: document.getElementById('btn-numbers-finish-label'),

  playArea: document.getElementById('play-area'),
  numbersOpsList: document.getElementById('numbers-ops-list'),
  numbersActiveRow: document.getElementById('numbers-active-row'),
  btnActiveCancel: document.getElementById('btn-active-cancel'),
  clearOpsWrap: document.getElementById('clear-ops-wrap'),
  slotA: document.getElementById('slot-a'),
  slotOp: document.getElementById('slot-op'),
  slotB: document.getElementById('slot-b'),
  kbdBuffer: document.getElementById('kbd-buffer'),
  exprFeedback: document.getElementById('expr-feedback'),

  baseTiles: document.getElementById('base-tiles'),
  opBtns: Array.from(document.querySelectorAll('.op-btn')),
  btnClearOps: document.getElementById('btn-clear-ops'),

  bottomActions: document.getElementById('bottom-actions'),
  btnRoundReset: document.getElementById('btn-round-reset'),
  btnPrimaryRound: document.getElementById('btn-primary-round'),
  btnPrimaryRoundIconPath: document.getElementById('btn-primary-round-icon-path'),
  btnPrimaryRoundLabel: document.getElementById('btn-primary-round-label'),

  toast: document.getElementById('toast'),
  updateBanner: document.getElementById('update-banner'),
  updateBannerText: document.getElementById('update-banner-text'),
  btnVersionReload: document.getElementById('btn-version-reload'),
  btnSettingsReload: document.getElementById('btn-settings-reload'),
  settingsDialog: document.getElementById('settings-dialog'),
  themeBtns: Array.from(document.querySelectorAll('[data-theme-choice]')),
  settingInfiniteTime: document.getElementById('setting-infinite-time'),
  settingUiSounds: document.getElementById('setting-ui-sounds'),
  settingUiSoundsDesc: document.getElementById('desc-setting-ui-sounds'),
  settingAskVowels: document.getElementById('setting-ask-vowels'),
  settingVowelsDesc: document.getElementById('desc-setting-vowels'),
  settingLiveValidate: document.getElementById('setting-live-validate'),
  settingAccents: document.getElementById('setting-accents'),
  settingsNotice: document.getElementById('settings-notice'),
  largePills: Array.from(document.querySelectorAll('#setting-large-pills .large-pill')),
  vowelPills: Array.from(document.querySelectorAll('#setting-vowel-pills .large-pill')),

  solverDialog: document.getElementById('solver-dialog'),
  solverSummary: document.getElementById('solver-summary'),
  solverSteps: document.getElementById('solver-steps'),
  solverWords: document.getElementById('solver-words'),
  solverMeta: document.getElementById('solver-meta'),
  helpDialog: document.getElementById('help-dialog'),
  btnRevealContact: document.getElementById('btn-reveal-contact'),
  contactRevealed: document.getElementById('contact-revealed'),
  contactAddress: document.getElementById('contact-address'),
  btnOpenMail: document.getElementById('btn-open-mail'),
  btnCopyMail: document.getElementById('btn-copy-mail'),
};

/* ==========================================================================
   Zero-Latency Web Audio SFX Engine (AudioContext + Pre-built AudioBuffers)
   ========================================================================== */

const gameAudio = createGameAudioController({
  createContext: () => {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    return AudioCtx ? new AudioCtx() : null;
  },
  getAudioSession: () =>
    typeof navigator !== 'undefined' ? navigator.audioSession || null : null,
  isSoundEnabled: () => Boolean(state.soundEnabled),
  isPageVisible: () => isPageCurrentlyVisible(),
  isRoundActive: () =>
    state.phase === 'dealing' ||
    (state.phase === 'playing' &&
      !isRoundDefinitivelyFinishedNow() &&
      state.timerEnabled &&
      state.timerRunning),
});

function getAudioSampleRate() {
  return gameAudio.getSampleRate();
}

function ensureAudio() {
  return gameAudio.unlockFromGesture();
}

function synthTone({ duration, freqStart, freqEnd = freqStart, wave = 'sine', volume = 0.35, attack = 0.005 }) {
  const sr = getAudioSampleRate();
  const count = Math.max(1, Math.floor(sr * duration));
  const out = new Float32Array(count);
  let phase = 0;

  for (let i = 0; i < count; i++) {
    const t = i / sr;
    const progress = i / count;
    const freq = freqStart * Math.pow(freqEnd / freqStart, progress);
    phase += (2 * Math.PI * freq) / sr;

    let sample = 0;
    if (wave === 'square') {
      sample = Math.sin(phase) >= 0 ? 1 : -1;
    } else if (wave === 'triangle') {
      sample = (2 / Math.PI) * Math.asin(Math.sin(phase));
    } else {
      sample = Math.sin(phase);
    }

    const envIn = Math.min(1, t / Math.max(0.001, attack));
    const envOut = Math.pow(1 - progress, 2.2);
    out[i] = sample * envIn * envOut * volume;
  }
  return out;
}

function mixSegments(totalDuration, segments) {
  const sr = getAudioSampleRate();
  const total = Math.max(1, Math.floor(sr * totalDuration));
  const out = new Float32Array(total);
  for (const seg of segments) {
    const startIdx = Math.floor((seg.delay || 0) * sr);
    const data = synthTone(seg);
    for (let i = 0; i < data.length && startIdx + i < total; i++) {
      out[startIdx + i] += data[i];
    }
  }
  return out;
}

function playSfx(
  key,
  builder,
  { delaySec = 0, tag = 'round', fromUserGesture = false } = {}
) {
  return gameAudio.play(key, () => builder(), {
    delaySec,
    tag,
    roundToken: state.roundToken,
    fromUserGesture,
  });
}

function buildTickSegments(profile, isTic, baseDelay = 0) {
  if (profile === 'clock') {
    return [
      {
        delay: baseDelay,
        duration: 0.04,
        freqStart: isTic ? 1900 : 1350,
        freqEnd: isTic ? 900 : 650,
        wave: 'triangle',
        volume: 0.44,
        attack: 0.002,
      },
    ];
  }
  if (profile === 'minimal') {
    return [
      {
        delay: baseDelay,
        duration: 0.085,
        freqStart: isTic ? 740 : 620,
        wave: 'sine',
        volume: 0.32,
        attack: 0.006,
      },
    ];
  }
  if (profile === 'arcade') {
    return [
      {
        delay: baseDelay,
        duration: 0.075,
        freqStart: isTic ? 880 : 659.25,
        wave: 'square',
        volume: 0.09,
        attack: 0.003,
      },
    ];
  }
  // Default: 'bomb'
  return [
    {
      delay: baseDelay,
      duration: 0.065,
      freqStart: isTic ? 1180 : 880,
      freqEnd: 260,
      wave: 'sine',
      volume: 0.4,
      attack: 0.004,
    },
  ];
}

function buildTimeUpSegment(baseDelay = 0) {
  return {
    delay: baseDelay,
    duration: 0.42,
    freqStart: 440,
    freqEnd: 190,
    wave: 'triangle',
    volume: 0.28,
    attack: 0.008,
  };
}

function buildExactSamples() {
  return mixSegments(0.48, [
    { delay: 0, duration: 0.26, freqStart: 523.25, wave: 'sine', volume: 0.24 },
    { delay: 0.075, duration: 0.28, freqStart: 659.25, wave: 'sine', volume: 0.24 },
    { delay: 0.15, duration: 0.32, freqStart: 783.99, wave: 'sine', volume: 0.26 },
  ]);
}

function buildFanfareSamples() {
  // Joyful 8-bit NES/Game Boy chiptune victory fanfare (square lead + triangle bass)
  return mixSegments(0.92, [
    { delay: 0.0, duration: 0.085, freqStart: 523.25, wave: 'square', volume: 0.1, attack: 0.003 },
    { delay: 0.085, duration: 0.085, freqStart: 659.25, wave: 'square', volume: 0.1, attack: 0.003 },
    { delay: 0.17, duration: 0.085, freqStart: 783.99, wave: 'square', volume: 0.11, attack: 0.003 },
    { delay: 0.255, duration: 0.14, freqStart: 1046.5, wave: 'square', volume: 0.12, attack: 0.003 },
    { delay: 0.405, duration: 0.085, freqStart: 783.99, wave: 'square', volume: 0.1, attack: 0.003 },
    { delay: 0.495, duration: 0.38, freqStart: 1046.5, wave: 'square', volume: 0.12, attack: 0.004 },
    { delay: 0.495, duration: 0.36, freqStart: 659.25, wave: 'square', volume: 0.06, attack: 0.004 },
    { delay: 0.0, duration: 0.24, freqStart: 261.63, wave: 'triangle', volume: 0.14, attack: 0.004 },
    { delay: 0.255, duration: 0.14, freqStart: 329.63, wave: 'triangle', volume: 0.14, attack: 0.004 },
    { delay: 0.495, duration: 0.38, freqStart: 261.63, wave: 'triangle', volume: 0.16, attack: 0.005 },
  ]);
}

function preloadAudioAssets() {
  // AudioBuffers are created on demand in < 1ms once AudioContext is unlocked on first user gesture
}

function stopTrack() {
  gameAudio.cancelRoundSounds({ keepResult: false });
}

function playDealPop(index, total) {
  const popFreqs = [523.25, 554.37, 587.33, 622.25, 659.25, 698.46];
  const f = total === 6 ? popFreqs[index % popFreqs.length] : index % 2 === 0 ? 587.33 : 659.25;
  playSfx(`pop:${total}:${index % 6}`, () =>
    synthTone({
      duration: 0.075,
      freqStart: f,
      freqEnd: f * 1.1,
      wave: 'triangle',
      volume: 0.3,
      attack: 0.003,
    })
  );
}

function playRouletteTick(step) {
  const bucket = Math.min(10, step);
  playSfx(`roul:${bucket}`, () =>
    synthTone({
      duration: 0.032,
      freqStart: 820 + bucket * 24,
      freqEnd: 620,
      wave: 'sine',
      volume: 0.18,
      attack: 0.002,
    })
  );
}

function playGoChime() {
  playSfx('go', () =>
    synthTone({
      duration: 0.26,
      freqStart: 987.77,
      wave: 'sine',
      volume: 0.24,
      attack: 0.005,
    })
  );
}

function playUiTap(kind = 'tile') {
  if (!state.soundEnabled || !state.uiSoundsEnabled) return;
  if (kind === 'op') {
    playSfx(
      'ui:op',
      () =>
        synthTone({
          duration: 0.03,
          freqStart: 880,
          freqEnd: 700,
          wave: 'sine',
          volume: 0.18,
          attack: 0.002,
        }),
      { tag: 'ui', fromUserGesture: true }
    );
    return;
  }
  if (kind === 'back') {
    playSfx(
      'ui:back',
      () =>
        synthTone({
          duration: 0.028,
          freqStart: 440,
          freqEnd: 330,
          wave: 'triangle',
          volume: 0.16,
          attack: 0.002,
        }),
      { tag: 'ui', fromUserGesture: true }
    );
    return;
  }
  playSfx(
    'ui:tile',
    () =>
      synthTone({
        duration: 0.032,
        freqStart: 620,
        freqEnd: 460,
        wave: 'triangle',
        volume: 0.2,
        attack: 0.002,
      }),
    { tag: 'ui', fromUserGesture: true }
  );
}

function playTick(secondsLeft, profileOverride = null, _force = false, ticOverride = null) {
  if (!state.soundEnabled) return;
  const profile = profileOverride || state.soundProfile;
  const isTic = ticOverride !== null ? ticOverride : secondsLeft % 2 === 0;
  const key = `tick:${profile}:${isTic ? 1 : 0}`;
  playSfx(key, () => mixSegments(0.095, buildTickSegments(profile, isTic, 0)), {
    tag: 'round',
  });
}

function stopSoundPreview() {
  gameAudio.stopPreviewSounds();
}

function previewSoundProfile(profile) {
  stopSoundPreview();
  if (!state.soundEnabled) return;
  // 3-stage ramp demo: normal (1000ms) -> double (500ms) -> quadruple (250ms) -> FIN
  const events = [
    { delay: 0.0, isTic: true },
    { delay: 1.0, isTic: false },
    { delay: 2.0, isTic: true },
    { delay: 2.5, isTic: false },
    { delay: 3.0, isTic: true },
    { delay: 3.5, isTic: false },
    { delay: 4.0, isTic: true },
    { delay: 4.25, isTic: false },
    { delay: 4.5, isTic: true },
    { delay: 4.75, isTic: false },
    { delay: 5.0, timeup: true },
  ];
  for (const ev of events) {
    if (ev.timeup) {
      playSfx('timeup', () => synthTone(buildTimeUpSegment(0)), {
        delaySec: ev.delay,
        tag: 'preview',
        fromUserGesture: true,
      });
    } else {
      playSfx(
        `tick:${profile}:${ev.isTic ? 1 : 0}`,
        () => mixSegments(0.095, buildTickSegments(profile, ev.isTic, 0)),
        {
          delaySec: ev.delay,
          tag: 'preview',
          fromUserGesture: true,
        }
      );
    }
  }
}

function playTimeUp() {
  playSfx('timeup', () => synthTone(buildTimeUpSegment(0)), { tag: 'result' });
}

function playExactChime() {
  playSfx('exact', buildExactSamples, { tag: 'result' });
}

function playFanfare() {
  playSfx('fanfare', buildFanfareSamples, { tag: 'result' });
}

function syncSoundUI() {
  dom.btnSound.classList.toggle('is-muted', !state.soundEnabled);
  dom.btnSound.setAttribute('aria-pressed', String(state.soundEnabled));
  dom.btnSound.setAttribute('aria-label', state.soundEnabled ? 'Silenciar sonido' : 'Activar sonido');
  dom.btnSound.title = state.soundEnabled ? 'Sonido activado' : 'Sonido silenciado';
}

const safeStorage = createSafeStorage(() => window.localStorage);

function toggleSound() {
  state.soundEnabled = !state.soundEnabled;
  safeStorage.setItem('calc-cifras-sound', String(state.soundEnabled));
  syncSoundUI();
  syncSettingsUI();
  if (!state.soundEnabled) {
    clearSubTickTimeouts();
    gameAudio.stopAllAndSuspend();
    return;
  }
  // Volver a activar solo desbloquea y habilita sonidos futuros sin reproducir ruido inmediato
  ensureAudio();
}

/* ==========================================================================
   Settings & Persistence
   ========================================================================== */

function applyPrefsToNewRound({ mode = state.mode } = {}) {
  const effective = resolveEffectiveRoundRules(state.prefs, mode);
  state.timerEnabled = effective.timerEnabled;
  state.infiniteTime = effective.infiniteTime;
  state.largeCount = effective.largeCount;
  state.vowelCount = effective.vowelCount;
  state.askVowelsEachRound = effective.askVowelsEachRound;
  state.requireAccents = effective.requireAccents;
  state.liveValidateWords = effective.liveValidateWords;
}

function isRoundInFlight() {
  return (
    (state.phase === 'playing' && !isRoundDefinitivelyFinishedNow()) ||
    state.phase === 'paused' ||
    state.phase === 'dealing'
  );
}

function loadPreferences() {
  const savedTheme = safeStorage.getItem('calc-cifras-theme');
  applyTheme(savedTheme || 'dark', false);

  const savedInfinite = safeStorage.getItem('calc-cifras-infinite-time');
  if (savedInfinite !== null) {
    state.prefs.infiniteTime = savedInfinite === 'true';
  }

  const savedSound = safeStorage.getItem('calc-cifras-sound');
  if (savedSound !== null) {
    state.soundEnabled = savedSound === 'true';
  }
  const savedUiSounds = safeStorage.getItem('calc-cifras-ui-sounds');
  if (savedUiSounds !== null) {
    state.uiSoundsEnabled = savedUiSounds === 'true';
  }
  syncSoundUI();
  state.soundProfile = 'arcade';

  const savedLarge = safeStorage.getItem('calc-cifras-large');
  if (savedLarge && ['auto', '0', '1', '2', '3', '4'].includes(savedLarge)) {
    state.prefs.largeCount = savedLarge;
  }

  const savedAskVowels = safeStorage.getItem('calc-cifras-ask-vowels');
  if (savedAskVowels !== null) {
    state.prefs.askVowelsEachRound = savedAskVowels === 'true';
  }

  const savedVowels = safeStorage.getItem('calc-cifras-vowels');
  if (savedVowels && ['auto', '3', '4', '5', '6'].includes(savedVowels)) {
    state.prefs.vowelCount = savedVowels;
  }

  const savedAccents = safeStorage.getItem('calc-cifras-accents');
  if (savedAccents !== null) {
    state.prefs.requireAccents = savedAccents === 'true';
  }

  const savedLiveVal = safeStorage.getItem('calc-cifras-live-validate');
  if (savedLiveVal !== null) {
    state.prefs.liveValidateWords = savedLiveVal === 'true';
  }

  applyPrefsToNewRound({ mode: state.mode });
  document.documentElement.dataset.discipline = state.discipline;
  syncSettingsUI();
}

function applyTheme(theme, persist = true) {
  document.documentElement.dataset.theme = theme;
  if (persist) safeStorage.setItem('calc-cifras-theme', theme);
  for (const btn of dom.themeBtns) {
    const active = btn.dataset.themeChoice === theme;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
}

let settingsNoticeTimeout = null;

function clearSettingsNotice() {
  clearTimeout(settingsNoticeTimeout);
  settingsNoticeTimeout = null;
  if (dom.settingsNotice) {
    dom.settingsNotice.textContent = '';
    dom.settingsNotice.hidden = true;
  }
}

function showSettingsNotice(msg) {
  if (dom.settingsDialog?.open && dom.settingsNotice) {
    clearTimeout(settingsNoticeTimeout);
    dom.settingsNotice.textContent = msg;
    dom.settingsNotice.hidden = false;
    settingsNoticeTimeout = setTimeout(clearSettingsNotice, 3400);
    return;
  }
  showToast(msg);
}

function syncSettingsUI() {
  const dep = getDependentSettingsState({
    askVowelsEachRound: state.prefs.askVowelsEachRound,
    soundEnabled: state.soundEnabled,
  });

  dom.settingInfiniteTime.checked = state.prefs.infiniteTime;
  if (dom.settingUiSounds) {
    dom.settingUiSounds.checked = state.uiSoundsEnabled;
    dom.settingUiSounds.disabled = dep.uiSoundsDisabled;
  }
  if (dom.settingUiSoundsDesc) {
    dom.settingUiSoundsDesc.textContent = dep.uiSoundsDescription;
  }
  dom.settingAskVowels.checked = state.prefs.askVowelsEachRound;
  if (dom.settingVowelsDesc) {
    dom.settingVowelsDesc.textContent = dep.vowelsDescription;
  }
  dom.settingLiveValidate.checked = state.prefs.liveValidateWords;
  dom.settingAccents.checked = state.prefs.requireAccents;
  for (const pill of dom.largePills) {
    const active = pill.dataset.large === state.prefs.largeCount;
    pill.classList.toggle('is-active', active);
    pill.setAttribute('aria-pressed', String(active));
  }
  for (const pill of dom.vowelPills) {
    const active = pill.dataset.vowels === state.prefs.vowelCount;
    pill.disabled = dep.vowelsDisabled;
    pill.classList.toggle('is-active', active);
    pill.setAttribute('aria-pressed', String(active));
  }
}

/* ==========================================================================
   Official Deck Draw & Round Setup
   ========================================================================== */

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function drawSixTiles() {
  if (state.largeCount === 'auto') {
    // Sorteo oficial puro: 6 fichas al azar de las 24 del bombo
    return shuffle(FULL_DECK).slice(0, 6).sort((a, b) => b - a);
  }
  const largeQty = Math.max(0, Math.min(4, Number(state.largeCount)));
  const smallQty = 6 - largeQty;
  const pickedLarge = shuffle(LARGE_DECK).slice(0, largeQty);
  const pickedSmall = shuffle(SMALL_DECK).slice(0, smallQty);
  return [...pickedLarge, ...pickedSmall].sort((a, b) => b - a);
}

function generateTarget() {
  return Math.floor(Math.random() * 899) + 101; // 101..999
}

function prepareWelcomeBoard() {
  // Muestra un tablero de ejemplo desenfocado sin arrancar el reloj
  const sampleNums = [75, 50, 25, 8, 4, 2];
  loadBoard(489, sampleNums, { phase: 'welcome', startTimer: false });
}

function cancelCountdown({ stopAudio = true } = {}) {
  clearTimeout(state.countdownTimer);
  cancelAnimationFrame(state.countdownTimer);
  state.countdownTimer = null;
  if (stopAudio) {
    stopTrack('countdown');
  }
}

/* ==========================================================================
   Paper-light Confetti Cannon & Centered Exact Celebration
   ========================================================================== */

let confettiAnimId = null;
let exactCelebrationTimeout = null;
let optimalRevealTimeout = null;

function showExactCelebration(target, usedSec, title = '¡Cifra exacta!', customSub = null) {
  clearTimeout(exactCelebrationTimeout);
  dom.exactCelebrationTitle.textContent = title;
  if (customSub !== null) {
    dom.exactCelebrationSub.textContent = customSub;
  } else {
    const timePart = state.timerEnabled ? ` · en ${usedSec}s` : '';
    dom.exactCelebrationSub.textContent = `${target}${timePart}`;
  }
  showElement(dom.exactCelebration);
  exactCelebrationTimeout = setTimeout(() => {
    hideElement(dom.exactCelebration);
  }, 3800);
}

function hidePresenterVerdict({ clearSnapshot = true } = {}) {
  if (clearSnapshot) state.lastVerdict = null;
  if (!dom.verdictWrapper) return;
  dom.verdictWrapper.classList.remove('is-open');
}

const UI_ICON_PATHS = {
  trash: 'M3 6H21M9 6V3H15V6M5 6L6 21H18L19 6M10 10V17M14 10V17',
  undo: 'M9 14L4 9L9 4M4 9H15A5 5 0 0 1 15 19H12',
  bookmark: 'M6 3H18V21L12 17L6 21Z',
  swap: 'M3 7H21L17 3M21 17H3L7 21',
  flag: 'M5 21V4M5 4H18L15.5 9L18 14H5',
  next: 'M3 12H21M14 5L21 12L14 19',
  pencil: 'M16.5 3.5L20.5 7.5L8 20H4V16L16.5 3.5Z',
  yes: 'M3 12L9 18L21 5',
  no: 'M5 5L19 19M19 5L5 19',
};

const lettersFinishGuard = createLettersFinishGuard(450);
const visibilityLifecycle = createVisibilityLifecycleController();
const numbersSolutionCache = createNumbersSolutionCache(solveNumbers);
let submitPressFromPointer = false;
let roundMenuGuardUntil = 0;
let roundMenuOpener = null;
let numbersQuickFinishCapture = null;
let preDealContext = null;
let lastDialogCloseAt = -1000;

function isPageCurrentlyVisible() {
  return (
    !visibilityLifecycle.isHidden() &&
    (typeof document === 'undefined' || document.visibilityState !== 'hidden')
  );
}

function isRoundDefinitivelyFinishedNow() {
  return isRoundDefinitivelyFinished({
    discipline: state.discipline,
    phase: state.phase,
    timerEnabled: state.timerEnabled,
    timeLeft: state.timeLeft,
    exactReached: state.exactReached,
    numbersCloseReason: state.numbersCloseReason,
    numbersAbandoned: state.numbersAbandoned,
    numbersFinishedManually: state.numbersFinishedManually,
    lettersRevealed: state.lettersRevealed,
    lettersChecking: state.lettersChecking,
    lettersCloseReason: state.lettersCloseReason,
  });
}

function isAnyModalDialogOpen() {
  return Boolean(
    dom.settingsDialog?.open || dom.helpDialog?.open || dom.solverDialog?.open
  );
}

function isLetterDragActiveNow() {
  return Boolean(
    letterGesture?.active &&
      (letterGesture.active.mode === 'dragging' || letterGesture.active.mode === 'lifted')
  );
}

function isLettersRoundClosedNow() {
  return (
    state.discipline === 'letters' &&
    (Boolean(state.lettersCloseReason) ||
      state.lettersRevealed ||
      (state.timerEnabled && state.timeLeft === 0))
  );
}

function getLettersPrimaryAction() {
  return computeLettersPrimaryAction({
    discipline: state.discipline,
    phase: state.phase,
    timerEnabled: state.timerEnabled,
    timeLeft: state.timeLeft,
    liveValidateWords: state.liveValidateWords,
    lockedWord: state.lockedWord,
    foundWordsCount: state.foundWords.length,
    draftLen: state.wordSlots.length,
    lettersRevealed: state.lettersRevealed,
    lettersChecking: state.lettersChecking,
    lettersCloseReason: state.lettersCloseReason,
    accentArmed: state.accentArmed,
    isDragging: isLetterDragActiveNow(),
    hasOpenDialog: isAnyModalDialogOpen(),
    minLength: 5,
  });
}

function createVerdictStatusSvg(isValid) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.1');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('verdict-status-icon', isValid ? 'is-valid' : 'is-invalid');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', isValid ? UI_ICON_PATHS.yes : UI_ICON_PATHS.no);
  svg.appendChild(path);
  return svg;
}

function createVerdictChevronSvg() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('verdict-footer-chevron');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M9 6L15 12L9 18');
  svg.appendChild(path);
  return svg;
}

function showPresenterVerdict({
  presenter,
  variant = 'info',
  title = '',
  body = '',
  verdictWord = '',
  verdictNumber = null,
  verdictMeta = '',
  wordStatus = '',
  wordStatusSr = '',
  accentHeadline = '',
  accentCorrection = '',
  showSolveBtn = false,
  solveLabel = 'Ver solución',
  solveCompactLabel = '',
  raeWord = '',
  retryLabel = '',
  retryAction = null,
  onRetry = null,
}) {
  if (!dom.verdictWrapper) return;
  state.lastVerdict = {
    presenter,
    variant,
    title,
    body,
    verdictWord,
    verdictNumber,
    verdictMeta,
    wordStatus,
    wordStatusSr,
    accentHeadline,
    accentCorrection,
    showSolveBtn,
    solveLabel,
    solveCompactLabel,
    raeWord,
    retryLabel,
    retryAction: retryAction ? { ...retryAction } : null,
  };
  const isLettersPresenter = presenter === 'letters';
  dom.verdictAvatar.className = `presenter-avatar is-md ${isLettersPresenter ? 'is-letters-guide' : 'is-numbers-guide'}`;
  const targetAvatarUrl = isLettersPresenter ? AVATAR_URLS.letters : AVATAR_URLS.numbers;
  if (dom.verdictAvatarImg.getAttribute('src') !== targetAvatarUrl) {
    dom.verdictAvatarImg.src = targetAvatarUrl;
  }
  dom.verdictCard.className = `verdict-card is-${variant}${isLettersPresenter ? ' is-letters-verdict' : ' is-numbers-verdict'}`;

  dom.verdictTitle.innerHTML = '';
  if (isLettersPresenter && verdictWord && wordStatus) {
    const row = document.createElement('span');
    row.className = 'verdict-head-row';
    const isValid = wordStatus === 'valid';
    row.appendChild(createVerdictStatusSvg(isValid));

    const sr = document.createElement('span');
    sr.className = 'sr-only';
    sr.textContent =
      wordStatusSr ||
      (isValid
        ? 'Válida: '
        : wordStatus === 'diaeresis'
          ? 'Error de diéresis: '
          : wordStatus === 'accent'
            ? 'Error de acentuación: '
            : 'No encontrada en el diccionario: ');
    row.appendChild(sr);

    const letterCount = countWordLetters(verdictWord);
    const shouldStackMeta = letterCount >= 8 || !isValid;

    const main = document.createElement('span');
    main.className = `verdict-head-main${shouldStackMeta ? ' is-stacked-meta' : ''}`;

    const wordSpan = document.createElement('span');
    wordSpan.className = 'verdict-word-text';
    wordSpan.textContent = verdictWord.toUpperCase();
    main.appendChild(wordSpan);

    if (letterCount > 0) {
      const metaSpan = document.createElement('span');
      metaSpan.className = 'verdict-meta';
      const dot = document.createElement('span');
      dot.className = 'verdict-meta-dot';
      dot.setAttribute('aria-hidden', 'true');
      dot.textContent = '· ';
      metaSpan.appendChild(dot);
      metaSpan.appendChild(document.createTextNode(formatLetterCountLabel(letterCount)));
      main.appendChild(metaSpan);
    }

    row.appendChild(main);
    dom.verdictTitle.appendChild(row);
  } else if (!isLettersPresenter && verdictNumber !== null && verdictNumber !== undefined) {
    const row = document.createElement('span');
    row.className = 'verdict-head-row';
    if (wordStatus === 'valid') {
      row.appendChild(createVerdictStatusSvg(true));
      const sr = document.createElement('span');
      sr.className = 'sr-only';
      sr.textContent = 'Exacto: ';
      row.appendChild(sr);
    }

    const main = document.createElement('span');
    main.className = 'verdict-head-main';

    const numSpan = document.createElement('span');
    numSpan.className = 'verdict-word-text';
    numSpan.textContent = String(verdictNumber);
    main.appendChild(numSpan);

    if (verdictMeta) {
      const metaSpan = document.createElement('span');
      metaSpan.className = 'verdict-meta';
      const dot = document.createElement('span');
      dot.className = 'verdict-meta-dot';
      dot.setAttribute('aria-hidden', 'true');
      dot.textContent = '· ';
      metaSpan.appendChild(dot);
      metaSpan.appendChild(document.createTextNode(verdictMeta));
      main.appendChild(metaSpan);
    }

    row.appendChild(main);
    dom.verdictTitle.appendChild(row);
  } else {
    const plain = document.createElement('span');
    plain.className = 'verdict-title-plain';
    plain.textContent = title;
    dom.verdictTitle.appendChild(plain);
  }

  dom.verdictBody.innerHTML = '';
  if (accentHeadline) {
    const strong = document.createElement('strong');
    strong.textContent = accentHeadline;
    dom.verdictBody.appendChild(strong);
    if (accentCorrection) {
      dom.verdictBody.appendChild(document.createElement('br'));
      dom.verdictBody.appendChild(document.createTextNode(accentCorrection));
    }
    dom.verdictBody.hidden = false;
  } else if (body) {
    dom.verdictBody.textContent = body;
    dom.verdictBody.hidden = false;
  } else {
    dom.verdictBody.hidden = true;
  }

  dom.verdictActions.innerHTML = '';
  if (retryLabel && typeof onRetry === 'function') {
    const retryBtn = document.createElement('button');
    retryBtn.type = 'button';
    retryBtn.className = 'verdict-footer-solve';
    retryBtn.textContent = retryLabel;
    retryBtn.appendChild(createVerdictChevronSvg());
    retryBtn.addEventListener('click', onRetry);
    dom.verdictActions.appendChild(retryBtn);
  } else if (showSolveBtn && solveLabel) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'verdict-solve-btn';
    btn.className = 'verdict-footer-solve';
    btn.title = 'Ver solución (S)';
    const fullSpan = document.createElement('span');
    fullSpan.className = 'verdict-solve-full';
    fullSpan.textContent = solveLabel;
    btn.appendChild(fullSpan);
    if (solveCompactLabel && solveCompactLabel !== solveLabel) {
      const compactSpan = document.createElement('span');
      compactSpan.className = 'verdict-solve-compact';
      compactSpan.textContent = solveCompactLabel;
      btn.appendChild(compactSpan);
    } else {
      fullSpan.className = '';
    }
    btn.appendChild(createVerdictChevronSvg());
    btn.addEventListener('click', () => {
      if (performance.now() < state.lettersResultGuardUntil) return;
      openSolverModal();
    });
    dom.verdictActions.appendChild(btn);
  }

  if (isLettersPresenter && wordStatus === 'valid' && raeWord) {
    if (dom.verdictActions.children.length > 0) {
      const sep = document.createElement('span');
      sep.className = 'verdict-footer-sep';
      sep.setAttribute('aria-hidden', 'true');
      dom.verdictActions.appendChild(sep);
    }
    const a = document.createElement('a');
    a.className = 'verdict-footer-rae';
    a.href = `https://dle.rae.es/${encodeURIComponent(raeWord.toLowerCase())}`;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.setAttribute(
      'aria-label',
      `Consultar ${raeWord.toUpperCase()} en el diccionario de la RAE`
    );
    a.textContent = 'RAE ↗';
    dom.verdictActions.appendChild(a);
  }

  dom.verdictActions.hidden = dom.verdictActions.children.length === 0;
  dom.verdictWrapper.classList.add('is-open');
}

let capicuaTimeout = null;

function hideCapicuaPeek() {
  clearTimeout(capicuaTimeout);
  capicuaTimeout = null;
  if (dom.capicuaPeek) hideElement(dom.capicuaPeek);
}

function triggerCapicuaPeek(target) {
  if (!dom.capicuaPeek || !isCapicuaNumber(target)) {
    hideCapicuaPeek();
    return;
  }
  clearTimeout(capicuaTimeout);
  capicuaTimeout = null;
  showElement(dom.capicuaPeek);
  playSfx('capicua', () =>
    mixSegments(0.24, [
      { delay: 0.0, duration: 0.08, freqStart: 783.99, wave: 'square', volume: 0.14, attack: 0.003 },
      { delay: 0.085, duration: 0.14, freqStart: 1046.5, wave: 'square', volume: 0.16, attack: 0.003 },
    ])
  );
  capicuaTimeout = setTimeout(() => {
    capicuaTimeout = null;
    hideElement(dom.capicuaPeek);
  }, 2500);
}

function hideExactCelebration() {
  clearTimeout(exactCelebrationTimeout);
  clearTimeout(optimalRevealTimeout);
  hideElement(dom.exactCelebration);
  hidePresenterVerdict();
  hideCapicuaPeek();
}

function launchConfetti() {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = dom.confettiCanvas;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const colors = ['#4a90d9', '#b994ff', '#52d18a', '#eb5e28', '#fffcf2', '#f2c94c'];
  const particles = [];
  let originX = w / 2;
  let originY = h * 0.35;
  const cardEl = dom.verdictWrapper?.classList.contains('is-open') ? dom.verdictCard : null;
  if (cardEl) {
    const rect = cardEl.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      originX = rect.left + rect.width / 2;
      originY = rect.top + rect.height / 2;
    }
  }

  for (let i = 0; i < 110; i++) {
    // Upward burst originating right behind the centered celebration card
    const spread = (Math.random() - 0.5) * 2.1;
    const angle = -Math.PI / 2 + spread;
    const speed = 9 + Math.random() * 14;
    particles.push({
      x: originX + (Math.random() - 0.5) * 40,
      y: originY + (Math.random() - 0.5) * 24,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 3,
      w: 7 + Math.random() * 6,
      h: 4 + Math.random() * 4,
      color: colors[i % colors.length],
      rotation: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.14,
      tilt: Math.random() * Math.PI * 2,
      tiltSpeed: 0.08 + Math.random() * 0.12,
      sway: Math.random() * Math.PI * 2,
      swaySpeed: 0.04 + Math.random() * 0.05,
      swayAmp: 0.85 + Math.random() * 1.4,
      terminalVy: 1.5 + Math.random() * 1.3,
      life: 0,
      alpha: 1,
    });
  }

  if (confettiAnimId) cancelAnimationFrame(confettiAnimId);

  const step = () => {
    ctx.clearRect(0, 0, w, h);
    let alive = 0;

    for (const p of particles) {
      p.life++;
      // Strong air drag slows the cannon burst quickly into gentle paper flutter
      p.vx *= 0.945;
      if (p.vy < 0) {
        p.vy = p.vy * 0.94 + 0.12;
      } else {
        p.vy = Math.min(p.vy + 0.065, p.terminalVy);
      }

      p.sway += p.swaySpeed;
      p.tilt += p.tiltSpeed;
      p.rotation += p.vr;

      // Gentle horizontal leaf-like flutter once falling
      const flutter = p.vy > 0 ? Math.sin(p.sway) * p.swayAmp : 0;
      p.x += p.vx + flutter;
      p.y += p.vy;

      if (p.life > 150 || (p.y > h * 0.78 && p.vy > 0)) {
        p.alpha = Math.max(0, p.alpha - 0.016);
      }

      if (p.alpha > 0.02 && p.y < h + 30) {
        alive++;
        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        const scaleY = Math.cos(p.tilt);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, (-p.h * scaleY) / 2, p.w, p.h * scaleY);
        ctx.restore();
      }
    }

    if (alive > 0) {
      confettiAnimId = requestAnimationFrame(step);
    } else {
      ctx.clearRect(0, 0, w, h);
      confettiAnimId = null;
    }
  };

  confettiAnimId = requestAnimationFrame(step);
}

function scrollToTopSmooth() {
  try {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch {
    window.scrollTo(0, 0);
  }
  requestAnimationFrame(() => {
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      window.scrollTo(0, 0);
    }
  });
}

function openVowelPrompt() {
  hideExactCelebration();
  cancelCountdown();
  stopTimer();
  ensureLettersDictionary();
  scrollToTopSmooth();
  state.phase = 'vowel-pick';
  syncPhaseUI();
}

function startReadyCountdown(forcedVowelChoice = null) {
  if (state.phase === 'dealing') return;
  const originPhase = state.phase;
  const prevFinishedSnap =
    originPhase === 'playing' && isRoundDefinitivelyFinishedNow()
      ? captureSession(state.discipline, state.mode)
      : null;
  hideExactCelebration();
  cancelCountdown();
  stopTimer();
  scrollToTopSmooth();
  // Elegir vocales completa la preparación de la misma tirada.
  if (originPhase !== 'vowel-pick' || forcedVowelChoice === null) {
    applyPrefsToNewRound();
  }

  if (
    state.discipline === 'letters' &&
    state.mode === 'solo' &&
    state.askVowelsEachRound &&
    forcedVowelChoice === null
  ) {
    preDealContext = null;
    openVowelPrompt();
    return;
  }

  preDealContext = {
    fromPhase: originPhase,
    forcedVowelChoice,
    prevFinishedSnap,
  };

  if (dom.vowelPromptWrapper) {
    dom.vowelPromptWrapper.classList.remove('is-open');
  }

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reducedMotion) {
    preDealContext = null;
    if (state.discipline === 'letters') {
      startSoloLettersRound(forcedVowelChoice);
    } else {
      startSoloRound();
    }
    return;
  }

  if (state.discipline === 'letters') {
    startSoloLettersDeal(forcedVowelChoice);
  } else {
    startSoloNumbersDeal();
  }
}

function restoreFromAbortedDeal() {
  const ctx = preDealContext;
  preDealContext = null;
  cancelCountdown({ stopAudio: true });
  stopTimer();
  state.roundToken++;

  if (
    state.discipline === 'letters' &&
    state.mode === 'solo' &&
    (ctx?.fromPhase === 'vowel-pick' || (state.askVowelsEachRound && ctx?.forcedVowelChoice !== null))
  ) {
    state.phase = 'vowel-pick';
    syncPhaseUI();
    if (ctx?.forcedVowelChoice !== null && !isAnyModalDialogOpen()) {
      const targetBtn = dom.roundVowelBtns?.find(
        (b) => b.dataset.pickVowels === String(ctx.forcedVowelChoice)
      );
      requestAnimationFrame(() => targetBtn?.focus({ preventScroll: true }));
    }
    return;
  }

  if (ctx?.prevFinishedSnap) {
    restoreSession(ctx.prevFinishedSnap);
    return;
  }

  state.phase = 'welcome';
  syncPhaseUI();
}

function startSoloNumbersDeal() {
  ensureAudio();
  const numbers = drawSixTiles();
  const target = generateTarget();
  loadBoard(target, numbers, { phase: 'dealing', startTimer: false });
  dom.numbersTargetVal.textContent = '---';
  dom.numbersTargetVal.classList.remove('is-roulette', 'is-roulette-lock');
  dom.numbersTargetCapsule.classList.remove('is-target-locked');

  const tileBtns = Array.from(dom.baseTiles.querySelectorAll('.tile-btn'));
  for (const btn of tileBtns) {
    btn.classList.add('is-deal-hidden');
    btn.classList.remove('is-deal-pop');
  }

  const INITIAL_DELAY_MS = 1000;
  const STEP_MS = 280;
  const ROULETTE_START_MS = INITIAL_DELAY_MS + 6 * STEP_MS + 180;
  const ROULETTE_DURATION_MS = 950;
  const LOCK_AT_MS = ROULETTE_START_MS + ROULETTE_DURATION_MS;

  const t0 = performance.now();
  let revealedCount = 0;
  let rouletteStep = 0;
  let lastRouletteAt = 0;

  const tickDeal = () => {
    if (state.phase !== 'dealing' || state.discipline !== 'numbers') return;
    const elapsed = performance.now() - t0;

    // Reveal each tile AND fire its zero-latency Web Audio pop on the exact same frame
    while (
      revealedCount < tileBtns.length &&
      elapsed >= INITIAL_DELAY_MS + revealedCount * STEP_MS
    ) {
      const btn = tileBtns[revealedCount];
      btn.classList.remove('is-deal-hidden');
      btn.classList.add('is-deal-pop');
      playDealPop(revealedCount, 6);
      revealedCount++;
    }

    // Target roulette with ease-out deceleration + exact per-tick sound
    if (elapsed >= ROULETTE_START_MS && elapsed < LOCK_AT_MS) {
      dom.numbersTargetVal.classList.add('is-roulette');
      const progress = (elapsed - ROULETTE_START_MS) / ROULETTE_DURATION_MS;
      const stepInterval = 40 + progress * progress * 115;
      if (elapsed - lastRouletteAt >= stepInterval) {
        lastRouletteAt = elapsed;
        dom.numbersTargetVal.textContent = String(Math.floor(Math.random() * 899) + 101);
        playRouletteTick(rouletteStep++);
      }
    }

    // Lock target with bounce + expanding shockwave ring, play GO chime, and start 45s timer
    if (elapsed >= LOCK_AT_MS) {
      for (const btn of tileBtns) btn.classList.remove('is-deal-hidden');
      dom.numbersTargetVal.classList.remove('is-roulette');
      dom.numbersTargetVal.textContent = String(target);
      dom.numbersTargetVal.classList.remove('is-roulette-lock');
      dom.numbersTargetCapsule.classList.remove('is-target-locked');
      void dom.numbersTargetVal.offsetWidth;
      dom.numbersTargetVal.classList.add('is-roulette-lock');
      dom.numbersTargetCapsule.classList.add('is-target-locked');
      playGoChime();
      triggerCapicuaPeek(target);
      preDealContext = null;
      cancelCountdown({ stopAudio: false });
      state.phase = 'playing';
      syncPhaseUI();
      syncUI();
      if (state.timerEnabled) {
        startTimer();
      }
      return;
    }

    state.countdownTimer = requestAnimationFrame(tickDeal);
  };

  state.countdownTimer = requestAnimationFrame(tickDeal);
}

function startSoloLettersDeal(vowelOverride = null) {
  ensureAudio();
  ensureLettersDictionary();
  const letters = drawTenLetters(vowelOverride ?? state.vowelCount);
  loadLettersBoard(letters, { phase: 'dealing', startTimer: false });

  const tileBtns = Array.from(dom.letterTiles.querySelectorAll('.letter-tile'));
  for (const btn of tileBtns) {
    btn.classList.add('is-deal-hidden');
    btn.classList.remove('is-deal-pop');
  }

  const INITIAL_DELAY_MS = 1000;
  const STEP_MS = 800;
  const START_AT_MS = INITIAL_DELAY_MS + 9 * STEP_MS + 650;
  const t0 = performance.now();
  let revealedCount = 0;

  const tickDeal = () => {
    if (state.phase !== 'dealing' || state.discipline !== 'letters') return;
    const elapsed = performance.now() - t0;

    // Reveal each letter AND fire its zero-latency Web Audio pop on the exact same frame
    while (
      revealedCount < tileBtns.length &&
      elapsed >= INITIAL_DELAY_MS + revealedCount * STEP_MS
    ) {
      const btn = tileBtns[revealedCount];
      btn.classList.remove('is-deal-hidden');
      btn.classList.add('is-deal-pop');
      playDealPop(revealedCount, 10);
      revealedCount++;
    }

    // Play GO chime and start 30s timer
    if (elapsed >= START_AT_MS) {
      for (const btn of tileBtns) btn.classList.remove('is-deal-hidden');
      playGoChime();
      preDealContext = null;
      cancelCountdown({ stopAudio: false });
      state.phase = 'playing';
      syncPhaseUI();
      syncLettersUI();
      if (state.timerEnabled) {
        startTimer();
      }
      checkViableLettersRack();
      return;
    }

    state.countdownTimer = requestAnimationFrame(tickDeal);
  };

  state.countdownTimer = requestAnimationFrame(tickDeal);
}

function prepareWelcomeLettersBoard() {
  const sampleLetters = ['A', 'E', 'R', 'T', 'S', 'O', 'N', 'I', 'C', 'L'];
  loadLettersBoard(sampleLetters, { phase: 'welcome', startTimer: false });
}

function startSoloLettersRound(vowelOverride = null) {
  ensureAudio();
  cancelCountdown({ stopAudio: false });
  ensureLettersDictionary();
  const letters = drawTenLetters(vowelOverride ?? state.vowelCount);
  loadLettersBoard(letters, { phase: 'playing', startTimer: state.timerEnabled });
  checkViableLettersRack();
}

async function checkViableLettersRack() {
  if (state.discipline !== 'letters' || state.phase !== 'playing') return;
  const rack = state.letterTiles.map((t) => t.char);
  if (rack.length === 0) return;
  const token = state.roundToken;

  if (!isDictionaryLoaded()) {
    try {
      await loadDictionary(DICTIONARY_URL);
    } catch {
      return;
    }
  }

  // Asegurar que seguimos en la misma ronda vigente tras cargar el diccionario
  if (token !== state.roundToken || state.discipline !== 'letters' || state.phase !== 'playing') {
    return;
  }

  const res = solveLetters(rack, 1, 5);
  if (res.bestLength < 5) {
    if (state.mode === 'live') {
      // En modo Directo no detenemos el reloj de la televisión; avisamos sin bloquear la ronda
      showWordFeedback(
        '⚠ Sin palabras de 5+ letras en nuestro diccionario; sigue la ronda de la tele.',
        'warn',
        { persist: true }
      );
      return;
    }
    stopTimer();
    state.clock.consumeEndOnce();
    state.lettersRevealed = true;
    state.lettersCloseReason = 'dead-rack';
    clearWordFeedback();
    showPresenterVerdict({
      presenter: 'letters',
      variant: 'warn',
      title: 'Sin palabras de 5 o más letras',
      body: 'No encontramos palabras de 5 o más letras en nuestro diccionario con estas 10 letras. Hemos parado el tiempo para que puedas hacer una tirada nueva.',
      showSolveBtn: false,
    });
    syncPhaseUI();
    syncLettersUI();
  }
}

function ensureLettersDictionary() {
  if (isDictionaryLoaded()) return;
  loadDictionary(DICTIONARY_URL).catch(() => {
    showToast('No se pudo cargar el diccionario');
  });
}

function loadLettersBoard(letters, { phase = 'playing', startTimer = true } = {}) {
  state.roundToken++;
  if (phase !== 'welcome') {
    gameAudio.cancelRoundSounds({ keepResult: false });
  }
  hidePresenterVerdict();
  clearWordFeedback();
  state.phase = phase;
  state.letterTiles = letters.map((ch, idx) => ({
    id: idx + 1,
    char: ch.toUpperCase(),
    used: false,
  }));
  state.wordSlots = [];
  state.letterUndoDraft = null;
  state.foundWords = [];
  state.lockedWord = '';
  cancelLetterGesture({ suppressClick: false });
  state.lettersDraftRev++;
  state.pendingWordSubmissions = [];
  state.unverifiedWords.clear();
  state.rejectedWord = null;
  state.lettersRevealed = false;
  state.lettersChecking = false;
  state.lettersCloseReason = null;
  lettersFinishGuard.reset();
  submitPressFromPointer = false;
  state.lettersResultGuardUntil = 0;
  state.wasLettersResultMode = false;
  state.accentArmed = false;
  state.exactReached = false;
  state.numbersAbandoned = false;
  state.numbersFinishedManually = false;
  state.numbersCloseReason = null;
  numbersQuickFinishCapture = null;

  renderLetterTiles();
  renderWordSlots();
  dom.wordsHistoryList.innerHTML = '';
  dom.wordsHistoryWrapper.classList.remove('is-open');

  resetTimer(startTimer);
  syncPhaseUI();
  syncLettersUI();
}

/* ==========================================================================
   Unified Pointer Events Interpreter (Tap, 350ms Vowel Accent, & Drag)
   ========================================================================== */

// Un solo canal por contacto. El tacto conserva su Touch.identifier aunque
// Safari cancele el flujo Pointer o el dedo salga del botón.
const useLetterTouches = 'ontouchstart' in window;
function bindLetterTouchInput() {
  const board = dom.lettersBoard;
  if (!board || !useLetterTouches) return;
  const opts = {capture: true, passive: false};
  let contact = null;
  const point = t => ({
    pointerId: 'finger:' + t.identifier, pointerType: 'touch',
    clientX: t.clientX, clientY: t.clientY
  });
  const consume = e => { if (e.cancelable) e.preventDefault(); };
  function abort() {
    if (contact !== null && letterGesture.active?.pointerId === 'finger:' + contact)
      cancelLetterGesture({suppressClick:true});
    contact = null;
  }
  window.addEventListener('touchstart', e => {
    if (e.touches.length > 1) abort();
  }, {capture:true, passive:true});
  board.addEventListener('touchstart', e => {
    if (e.touches.length !== 1 || contact !== null || !e.changedTouches.length) return;
    const t = e.changedTouches[0];
    const btn = t.target.closest?.('button.letter-tile, button.word-char-btn');
    if (!btn || btn.disabled || !board.contains(btn)) return;
    const draft = dom.wordSlots.contains(btn);
    const idx = draft ? Array.from(dom.wordSlots.querySelectorAll('.word-char-btn')).indexOf(btn) : -1;
    const item = draft ? state.wordSlots[idx] :
      state.letterTiles.find(x=>String(x.id) === btn.dataset.letterId);
    if (!item) return;
    const p = point(t);
    startLetterPointerGesture(p, {origin:draft?'draft':'rack', slotIndex:idx,
      tileId:draft?item.tileId:item.id, char:item.char, sourceEl:btn});
    if (letterGesture.active?.pointerId !== p.pointerId) return;
    contact = t.identifier;
    consume(e); // Solo fichas válidas. Procesamos el toque corto en touchend.
  }, opts);
  function track(e) {
    if (contact === null) return;
    const t = Array.from(e.changedTouches).find(x=>x.identifier === contact);
    if (!t) return;
    consume(e);
    const p = point(t);
    if (e.type === 'touchend') contact = null;
    if (letterGesture.active?.pointerId !== p.pointerId) return;
    if (e.type === 'touchend') handleGlobalLetterPointerUp(p);
    else handleGlobalLetterPointerMove(p);
  }
  window.addEventListener('touchmove', track, opts);
  window.addEventListener('touchend', track, opts);
  for (const name of ['touchcancel','blur','orientationchange','pagehide'])
    window.addEventListener(name, abort, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) abort(); });
}

const letterGesture = {
  active: null,
  suppressClick: { active: false, fromTimeUp: false, pointerId: null },
};

function announceLettersAction(msg) {
  if (!dom.lettersSrAnnounce || !msg) return;
  if (dom.lettersSrAnnounce.textContent === msg) {
    dom.lettersSrAnnounce.textContent = `${msg}\u00A0`;
  } else {
    dom.lettersSrAnnounce.textContent = msg;
  }
}

function cleanupLetterDragVisuals(g) {
  if (dom.letterDragGhost) {
    dom.letterDragGhost.hidden = true;
    dom.letterDragGhost.textContent = '';
    dom.letterDragGhost.style.transform = '';
    dom.letterDragGhost.classList.remove('is-floating');
  }
  if (dom.wordDropCaret) {
    dom.wordDropCaret.hidden = true;
    dom.wordDropCaret.style.transform = '';
  }
  dom.wordBar?.classList.remove('is-drop-active');
  dom.letterTiles?.querySelectorAll('.is-drag-source, .is-return-target, .is-pressing').forEach((el) => {
    el.classList.remove('is-drag-source', 'is-return-target', 'is-pressing');
  });
  dom.wordSlots?.querySelectorAll('.word-char-btn').forEach((el) => {
    el.classList.remove('is-drag-source', 'is-pressing');
    el.style.transform = '';
  });
  if (g?.captured && dom.lettersBoard) {
    try {
      if (dom.lettersBoard.hasPointerCapture(g.pointerId)) {
        dom.lettersBoard.releasePointerCapture(g.pointerId);
      }
    } catch {
      // ignore
    }
    g.captured = false;
  }
}

function cancelLetterGesture({ suppressClick = true, fromTimeUp = false } = {}) {
  const g = letterGesture.active;
  if (!g) return;
  clearTimeout(g.liftTimer);
  if (g.rafId) cancelAnimationFrame(g.rafId);
  g.liftTimer = null;
  g.rafId = 0;

  const wasDraggingOrLong = g.mode !== 'pending' || g.pointerType === 'touch';
  const pid = g.pointerId;
  cleanupLetterDragVisuals(g);
  letterGesture.active = null;

  if (fromTimeUp) {
    // Escudo hasta el pointerup real de ese dedo para evitar clics tardíos en Solución/Reiniciar/Nueva
    letterGesture.suppressClick = { active: true, fromTimeUp: true, pointerId: pid };
  } else if (suppressClick && wasDraggingOrLong) {
    letterGesture.suppressClick = { active: true, fromTimeUp: false, pointerId: pid };
  }
}

function captureDragGeometry(g) {
  const wordBarRect = dom.wordBar.getBoundingClientRect();
  const rackRect = dom.letterTiles.getBoundingClientRect();
  const slotBtns = Array.from(dom.wordSlots.querySelectorAll('.word-char-btn'));
  const slotRects = slotBtns.map(b => b.getBoundingClientRect());

  const virtualBtns = [];
  const virtualRects = [];
  const virtualCentersX = [];

  slotBtns.forEach((btn, idx) => {
    if (g.origin === 'draft' && idx === g.slotIndex) return;
    const r = slotRects[idx];
    virtualBtns.push({ btn, origIndex: idx, rect: r });
    virtualRects.push(r);
    virtualCentersX.push(r.left + r.width / 2);
  });

  const sampleW = slotRects[0]?.width || Math.min(40, Math.max(28, wordBarRect.width / 11));
  const gapPx = slotRects.length >= 2 ? Math.max(2, slotRects[1].left - slotRects[0].right) : 4;

  return {
    wordBarRect,
    rackRect,
    slotBtns,
    slotRects,
    virtualBtns,
    virtualRects,
    virtualCentersX,
    sampleW,
    gapPx,
  };
}

function computeDropTarget(g) {
  const { wordBarRect, rackRect } = g.geom;
  const px = g.lastX;
  const py = g.lastY;
  const isTouch = g.pointerType === 'touch';
  const ghostLift = isTouch ? 40 : 0;
  const ghostCenterY = py - ghostLift;

  const inDraftX = px >= wordBarRect.left - 24 && px <= wordBarRect.right + 24;
  const fingerInDraftY = py >= wordBarRect.top - 18 && py <= Math.min(wordBarRect.bottom + 14, rackRect.top - 1);
  const ghostInDraftY =
    g.origin === 'rack' &&
    py < rackRect.top &&
    ghostCenterY >= wordBarRect.top - 12 &&
    ghostCenterY <= wordBarRect.bottom + 12;

  if (inDraftX && (fingerInDraftY || ghostInDraftY)) {
    const idx = computeLettersInsertIndex(g.geom.virtualCentersX, px, {
      prevIndex: g.insertIndex,
      hysteresisPx: 4,
    });
    return { zone: 'draft', insertIndex: idx };
  }

  // Devolver al atril (solo desde el borrador; nunca se extiende a Tilde, Borrar, Vaciar ni Registrar)
  if (g.origin === 'draft') {
    const inRackX = px >= rackRect.left - 16 && px <= rackRect.right + 16;
    const inRackY = py >= rackRect.top - 4 && py <= rackRect.bottom + 4;
    if (inRackX && inRackY) {
      return { zone: 'rack', insertIndex: -1 };
    }
  }

  return { zone: 'none', insertIndex: -1 };
}

function updateDragVisual(g) {
  g.rafId = 0;
  if (!letterGesture.active || letterGesture.active !== g || (g.mode !== 'dragging' && g.mode !== 'lifted')) return;

  const isTouch = g.pointerType === 'touch';
  const ghostLift = isTouch ? 40 : 0;
  const gx = g.lastX - g.ghostW / 2;
  const gy = g.lastY - g.ghostH / 2 - ghostLift;

  if (dom.letterDragGhost) {
    dom.letterDragGhost.style.transform = `translate3d(${gx.toFixed(1)}px, ${gy.toFixed(1)}px, 0) scale(1.12)`;
  }

  if (g.mode === 'lifted') return;
  const target = computeDropTarget(g);
  if (target.zone === g.dropZone && target.insertIndex === g.insertIndex) return;
  g.dropZone = target.zone;
  g.insertIndex = target.insertIndex;

  // Limpiar marcas previas de atril
  dom.letterTiles?.querySelectorAll('.is-return-target').forEach((el) => {
    el.classList.remove('is-return-target');
  });

  if (target.zone === 'draft') {
    dom.wordBar.classList.add('is-drop-active');
    const { wordBarRect, virtualBtns, virtualRects, sampleW, gapPx } = g.geom;
    const n = virtualRects.length;
    const idx = target.insertIndex;

    // Calcular posición X de la marca violeta (relativa a wordBarRect.left)
    let caretAbsX;
    if (n === 0) {
      caretAbsX = wordBarRect.left + wordBarRect.width / 2;
    } else if (idx <= 0) {
      caretAbsX = virtualRects[0].left - Math.max(4, gapPx / 2 + 2);
    } else if (idx >= n) {
      caretAbsX = virtualRects[n - 1].right + Math.max(4, gapPx / 2 + 2);
    } else {
      caretAbsX = (virtualRects[idx - 1].right + virtualRects[idx].left) / 2;
    }

    const caretRelX = Math.max(8, Math.min(wordBarRect.width - 12, caretAbsX - wordBarRect.left - 1.75));
    dom.wordDropCaret.hidden = false;
    dom.wordDropCaret.style.transform = `translate3d(${caretRelX.toFixed(1)}px, 0, 0)`;

    // Desplazar letras vecinas suavemente (sin cambiar altura ni crear 11.ª casilla)
    const shiftPx = g.origin === 'draft' && state.wordSlots.length >= 10
      ? Math.min(6, sampleW * 0.16)
      : Math.min(10, sampleW * 0.24);

    for (let i = 0; i < virtualBtns.length; i++) {
      const { btn } = virtualBtns[i];
      if (i < idx) {
        btn.style.transform = `translateX(${-shiftPx}px)`;
      } else {
        btn.style.transform = `translateX(${shiftPx}px)`;
      }
    }
  } else {
    dom.wordBar.classList.remove('is-drop-active');
    dom.wordDropCaret.hidden = true;
    for (const { btn } of g.geom.virtualBtns) {
      btn.style.transform = '';
    }

    if (target.zone === 'rack') {
      const origTileBtn = dom.letterTiles?.querySelector(`.letter-tile[data-letter-id="${g.tileId}"]`);
      if (origTileBtn) origTileBtn.classList.add('is-return-target');
    }
  }
}

function engageLetterLift(g, nextMode = 'dragging') {
  if (!g.geom) {
    g.geom = captureDragGeometry(g);
  }
  g.sourceEl?.classList.remove('is-pressing');
  g.mode = nextMode;

  // Captura en el contenedor estable solo para ratón/lápiz (en iOS Safari touch,
  // setPointerCapture en pointermove sobre un ancestro puede disparar pointercancel/lostpointercapture;
  // los listeners globales en window + touchmove non-passive garantizan el seguimiento táctil)
  if (g.pointerType !== 'touch' && !g.captured && dom.lettersBoard) {
    try {
      dom.lettersBoard.setPointerCapture(g.pointerId);
      g.captured = true;
    } catch {
      // ignore
    }
  }

  if (dom.letterDragGhost) {
    dom.letterDragGhost.textContent = g.char;
    dom.letterDragGhost.style.width = `${g.ghostW}px`;
    dom.letterDragGhost.style.height = `${g.ghostH}px`;
    dom.letterDragGhost.style.fontSize = `${Math.round(g.ghostH * 0.48)}px`;
    dom.letterDragGhost.hidden = false;
    dom.letterDragGhost.classList.add('is-floating');
  }

  if (g.origin === 'rack') {
    const tileEl = dom.letterTiles?.querySelector(`.letter-tile[data-letter-id="${g.tileId}"]`);
    if (tileEl) tileEl.classList.add('is-drag-source');
  } else if (g.origin === 'draft' && g.geom.slotBtns[g.slotIndex]) {
    g.geom.slotBtns[g.slotIndex].classList.add('is-drag-source');
  }

  updateDragVisual(g);
}

function startLetterPointerGesture(e, { origin, tileId, slotIndex = -1, char, sourceEl }) {
  if (useLetterTouches && e.pointerType === 'touch' && typeof e.pointerId === 'number') return;
  if (e.isPrimary === false || (e.pointerType === 'mouse' && e.button !== 0)) return;

  // Segundo dedo cancela el movimiento activo sin editar
  if (letterGesture.active) {
    cancelLetterGesture({ suppressClick: true });
    return;
  }

  if (
    state.discipline !== 'letters' ||
    state.phase !== 'playing' ||
    getLettersResultModeNow() ||
    isClockExpiredNow()
  ) {
    return;
  }

  // En selección de vocal, proteger consonantes contra arrastre o borrado accidental
  if (shouldBlockConsonantDuringAccentSelect({ accentArmed: state.accentArmed, char })) {
    return;
  }

  if (origin === 'rack') {
    const tile = state.letterTiles.find((t) => t.id === tileId);
    if (!tile || tile.used || state.wordSlots.length >= 10) return;
  } else if (origin === 'draft') {
    if (!state.wordSlots[slotIndex] || state.wordSlots[slotIndex].tileId !== tileId) return;
  }

  // Nuevo gesto legítimo limpia cualquier supresión de clic previa
  letterGesture.suppressClick = { active: false, fromTimeUp: false, pointerId: null };

  const rect = sourceEl.getBoundingClientRect();
  sourceEl.classList.add('is-pressing');

  const g = {
    pointerId: e.pointerId,
    pointerType: e.pointerType || 'mouse',
    origin,
    tileId,
    slotIndex,
    char,
    sourceEl,
    startX: e.clientX,
    startY: e.clientY,
    lastX: e.clientX,
    lastY: e.clientY,
    roundToken: state.roundToken,
    draftRev: state.lettersDraftRev,
    mode: 'pending',
    liftTimer: null,
    startedAt: performance.now(),
    rafId: 0,
    captured: false,
    geom: null,
    dropZone: 'none',
    insertIndex: -1,
    ghostW: Math.max(38, Math.min(50, rect.width || 42)),
    ghostH: Math.max(46, Math.min(60, rect.height || 52)),
  };

  letterGesture.active = g;

  // Al mantener pulsado 160 ms, la ficha despega suavemente sobre el dedo para indicar que se puede arrastrar
  g.liftTimer = setTimeout(() => {
    g.liftTimer = null;
    if (
      letterGesture.active !== g ||
      g.mode !== 'pending' ||
      g.roundToken !== state.roundToken ||
      g.draftRev !== state.lettersDraftRev ||
      state.discipline !== 'letters' ||
      state.phase !== 'playing' ||
      getLettersResultModeNow() ||
      isClockExpiredNow()
    ) {
      return;
    }
    engageLetterLift(g, 'lifted');
  }, 160);

  // Pulsación larga de 350 ms para vocales del borrador (si sigue quieta, acentúa una vez y baja)
}

function validLetterContact(g) {
  return g.roundToken === state.roundToken && g.draftRev === state.lettersDraftRev &&
    state.discipline === 'letters' && state.phase === 'playing' &&
    !getLettersResultModeNow() && !isClockExpiredNow();
}

function handleGlobalLetterPointerMove(e) {
  const g = letterGesture.active;
  if (!g || e.pointerId !== g.pointerId) return;
  if (!validLetterContact(g)) { cancelLetterGesture(); return; }

  g.lastX = e.clientX;
  g.lastY = e.clientY;

  if (g.mode === 'pending' || g.mode === 'lifted') {
    const threshold = g.pointerType === 'touch' ? (g.mode === 'lifted' ? 5 : 8) : 4;
    const dist = Math.hypot(g.lastX - g.startX, g.lastY - g.startY);
    if (dist < threshold) return;

    // Cruza el umbral: cancela temporizadores de levitación/tilde y pasa a arrastre irreversible
    clearTimeout(g.liftTimer);
    g.liftTimer = null;
    if (g.mode === 'lifted') {
      g.mode = 'dragging';
      updateDragVisual(g);
    } else engageLetterLift(g, 'dragging');
    return;
  }

  if (g.mode === 'dragging' && !g.rafId) {
    g.rafId = requestAnimationFrame(() => updateDragVisual(g));
  }
}

function handleGlobalLetterPointerUp(e) {
  // Si el reloj venció durante el gesto, suprimir el clic residual de este pointerup tardío
  const g = letterGesture.active;
  if (!g || e.pointerId !== g.pointerId) return;

  clearTimeout(g.liftTimer);
  g.liftTimer = null;
  if (g.rafId) {
    cancelAnimationFrame(g.rafId);
    g.rafId = 0;
  }
  g.sourceEl?.classList.remove('is-pressing');

  if (!validLetterContact(g)) { cancelLetterGesture(); return; }
  // Puede faltar el último move. Decidir con el punto de suelta.
  if (g.mode !== 'dragging') handleGlobalLetterPointerMove(e);
  if (letterGesture.active !== g) return;
  if (g.mode !== 'dragging') {
    const held = performance.now() - g.startedAt >= 350;
    const manualTap = typeof g.pointerId === 'string';
    const accent = held && g.origin === 'draft' && isAccentableVowel(g.char);
    letterGesture.active = null;
    cleanupLetterDragVisuals(g);
    if (manualTap || held) {
      letterGesture.suppressClick = {active:true,fromTimeUp:false,pointerId:g.pointerId};
      if (accent && state.wordSlots[g.slotIndex]?.tileId === g.tileId)
        toggleWordSlotAccent(g.slotIndex);
      else if (!held && manualTap) {
        if (g.origin === 'rack') handleLetterTileClick(g.tileId);
        else handleWordSlotClick(g.slotIndex);
      }
    }
    return;
  }

  // Modo dragging: procesar coordenadas finales antes de confirmar
  g.lastX = e.clientX;
  g.lastY = e.clientY;
  updateDragVisual(g);

  const finalZone = g.dropZone;
  const finalIndex = g.insertIndex;
  const pid = g.pointerId;

  cleanupLetterDragVisuals(g);
  letterGesture.active = null;
  letterGesture.suppressClick = { active: true, fromTimeUp: false, pointerId: pid };

  // Comprobar vigencia real antes de confirmar una sola operación
  if (
    g.roundToken !== state.roundToken ||
    g.draftRev !== state.lettersDraftRev ||
    state.discipline !== 'letters' ||
    state.phase !== 'playing' ||
    getLettersResultModeNow() ||
    isClockExpiredNow()
  ) {
    return;
  }

  if (finalZone === 'draft') {
    if (g.origin === 'rack') {
      let charToInsert = g.char;
      if (state.accentArmed) {
        if (isAccentableVowel(charToInsert)) {
          charToInsert = toggleVowelAccent(charToInsert);
        }
        state.accentArmed = false;
      }
      const res = insertLetterTileIntoDraft(
        state.letterTiles,
        state.wordSlots,
        g.tileId,
        charToInsert,
        finalIndex
      );
      if (res.ok && res.changed) {
        clearWordFeedback();
        playUiTap('tile');
        state.letterTiles = res.letterTiles;
        state.wordSlots = res.wordSlots;
        state.letterUndoDraft = null;
        state.lettersDraftRev++;
        renderWordSlots();
        syncLettersUI();
        const placedBtn = dom.wordSlots.querySelectorAll('.word-char-btn')[res.appliedIndex];
        placedBtn?.focus({ preventScroll: true });
        announceLettersAction(`${charToInsert} insertada en la posición ${res.appliedIndex + 1}`);
      }
      return;
    }

    if (g.origin === 'draft') {
      const res = moveLetterSlotInDraft(state.wordSlots, g.slotIndex, finalIndex);
      if (res.ok && res.changed) {
        clearWordFeedback();
        playUiTap('tile');
        state.wordSlots = res.wordSlots;
        state.lettersDraftRev++;
        renderWordSlots();
        syncLettersUI();
        const movedBtn = dom.wordSlots.querySelectorAll('.word-char-btn')[res.appliedIndex];
        movedBtn?.focus({ preventScroll: true });
        announceLettersAction(`${g.char} movida a la posición ${res.appliedIndex + 1}`);
      }
      return;
    }
  }

  if (finalZone === 'rack' && g.origin === 'draft') {
    const res = returnLetterSlotToRack(state.letterTiles, state.wordSlots, g.slotIndex);
    if (res.ok && res.changed) {
      clearWordFeedback();
      playUiTap('back');
      state.accentArmed = false;
      state.letterTiles = res.letterTiles;
      state.wordSlots = res.wordSlots;
      state.lettersDraftRev++;
      renderWordSlots();
      syncLettersUI();
      const rackBtn = dom.letterTiles?.querySelector(`.letter-tile[data-letter-id="${g.tileId}"]`);
      rackBtn?.focus({ preventScroll: true });
      announceLettersAction(`${g.char} devuelta al atril`);
    }
  }
}

function renderLetterTiles() {
  dom.letterTiles.innerHTML = '';
  for (const tile of state.letterTiles) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tile-btn letter-tile ${isAccentableVowel(tile.char) ? 'is-vowel' : 'is-consonant'}`;
    btn.dataset.letterId = String(tile.id);
    btn.textContent = tile.char;
    btn.setAttribute('aria-label', `Letra ${tile.char}`);
    btn.addEventListener('pointerdown', (e) => {
      startLetterPointerGesture(e, {
        origin: 'rack',
        tileId: tile.id,
        char: tile.char,
        sourceEl: btn,
      });
    });
    btn.addEventListener('dragstart', (e) => e.preventDefault());
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
    btn.addEventListener('click', () => handleLetterTileClick(tile.id));
    dom.letterTiles.appendChild(btn);
  }
}

function handleLetterTileClick(tileId, forcedChar = null) {
  if (state.phase !== 'playing' || state.discipline !== 'letters') return;
  if (isClockExpiredNow()) return;
  cancelLetterGesture({ suppressClick: false });
  clearWordFeedback();

  const tile = state.letterTiles.find((t) => t.id === tileId);
  if (!tile || tile.used) return;

  // En selección de vocal, tocar una consonante del atril no la añade ni cancela la selección
  if (!forcedChar && shouldBlockConsonantDuringAccentSelect({ accentArmed: state.accentArmed, char: tile.char })) {
    return;
  }

  tile.used = true;
  state.letterUndoDraft = null;
  let charToAdd = forcedChar ? forcedChar.toUpperCase() : tile.char;

  if (!forcedChar && state.accentArmed) {
    if (isAccentableVowel(charToAdd)) {
      charToAdd = toggleVowelAccent(charToAdd);
    }
    state.accentArmed = false;
  }

  state.wordSlots.push({ tileId: tile.id, char: charToAdd });
  state.lettersDraftRev++;
  playUiTap('tile');
  renderWordSlots();
  syncLettersUI();
}

function handleWordSlotClick(slotIndex) {
  if (state.phase !== 'playing' || state.discipline !== 'letters') return;
  cancelLetterGesture({ suppressClick: false });
  const slot = state.wordSlots[slotIndex];
  if (!slot) return;
  clearWordFeedback();

  // Durante la selección de vocal: acentuar si es vocal, ignorar si es consonante (sin borrar)
  if (state.accentArmed) {
    if (isAccentableVowel(slot.char)) {
      slot.char = toggleVowelAccent(slot.char);
      state.accentArmed = false;
      state.lettersDraftRev++;
      playUiTap('op');
      renderWordSlots();
      syncLettersUI();
    }
    return;
  }

  // Default consistent rule: tapping any placed letter removes it and returns it to the rack
  state.accentArmed = false;
  const [removed] = state.wordSlots.splice(slotIndex, 1);
  if (removed) {
    const tile = state.letterTiles.find((t) => t.id === removed.tileId);
    if (tile) tile.used = false;
  }
  state.lettersDraftRev++;
  playUiTap('back');
  renderWordSlots();
  syncLettersUI();
}

function toggleWordSlotAccent(slotIndex) {
  if (state.phase !== 'playing' || state.discipline !== 'letters') return;
  const slot = state.wordSlots[slotIndex];
  if (!slot || !isAccentableVowel(slot.char)) return;
  clearWordFeedback();
  slot.char = toggleVowelAccent(slot.char);
  state.accentArmed = false;
  state.lettersDraftRev++;
  playUiTap('op');
  renderWordSlots();
  syncLettersUI();
}

function handleAccentButton() {
  if (state.phase !== 'playing' || state.discipline !== 'letters') return;
  cancelLetterGesture({ suppressClick: false });
  clearWordFeedback();
  playUiTap('op');

  const last = state.wordSlots[state.wordSlots.length - 1];
  if (last && isAccentableVowel(last.char) && !state.accentArmed) {
    last.char = toggleVowelAccent(last.char);
    state.lettersDraftRev++;
    renderWordSlots();
    syncLettersUI();
    return;
  }

  state.accentArmed = !state.accentArmed;
  syncLettersUI();
}

function removeLastLetter() {
  if (state.phase !== 'playing' || state.discipline !== 'letters') return;
  cancelLetterGesture({ suppressClick: false });
  clearWordFeedback();
  state.accentArmed = false;
  if (state.wordSlots.length === 0) return;

  const popped = state.wordSlots.pop();
  const tile = state.letterTiles.find((t) => t.id === popped.tileId);
  if (tile) tile.used = false;
  state.lettersDraftRev++;
  playUiTap('back');
  renderWordSlots();
  syncLettersUI();
}

function clearCurrentWord({ fromEscape = false } = {}) {
  if (state.phase !== 'playing' || state.discipline !== 'letters') return;
  if (state.timerEnabled && state.timeLeft === 0) return;
  cancelLetterGesture({ suppressClick: false });
  clearWordFeedback();
  state.accentArmed = false;

  if (!fromEscape && state.wordSlots.length === 0 && state.letterUndoDraft) {
    const restored = undoLettersDraftState(state.letterTiles, state.letterUndoDraft);
    state.letterTiles = restored.letterTiles;
    state.wordSlots = restored.wordSlots;
    state.letterUndoDraft = null;
    state.lettersDraftRev++;
    renderWordSlots();
    syncLettersUI();
    return;
  }

  if (state.wordSlots.length === 0) return;

  const cleared = clearLettersDraftState(state.letterTiles, state.wordSlots);
  state.letterTiles = cleared.letterTiles;
  state.wordSlots = cleared.wordSlots;
  state.letterUndoDraft = cleared.undoDraft;
  state.lettersDraftRev++;
  renderWordSlots();
  syncLettersUI();
}

function renderLettersResultRack() {
  if (!dom.lettersResultRack) return;
  dom.lettersResultRack.innerHTML = '';
  const chars = state.letterTiles.map((t) => t.char);
  dom.lettersResultRack.setAttribute(
    'aria-label',
    chars.length > 0 ? `Letras de la ronda: ${chars.join(', ')}` : ''
  );
  for (const ch of chars) {
    const span = document.createElement('span');
    span.className = 'letters-result-tile';
    span.setAttribute('aria-hidden', 'true');
    span.textContent = ch;
    dom.lettersResultRack.appendChild(span);
  }
}

function getLettersResultModeNow() {
  return isLettersResultMode({
    discipline: state.discipline,
    phase: state.phase,
    timerEnabled: state.timerEnabled,
    timeLeft: state.timeLeft,
    lettersRevealed: state.lettersRevealed,
    lettersChecking: state.lettersChecking,
    lettersCloseReason: state.lettersCloseReason,
  });
}

function resetLettersRound() {
  if (state.phase !== 'playing' || state.discipline !== 'letters') return;
  if (state.lettersCloseReason === 'dead-rack') return;
  state.pendingWordSubmissions = [];
  state.unverifiedWords.clear();
  ensureAudio();
  cancelLetterGesture({ suppressClick: false });
  state.roundToken++;
  gameAudio.cancelRoundSounds({ keepResult: false });
  state.lettersDraftRev++;
  hideExactCelebration();
  hidePresenterVerdict();
  clearWordFeedback();
  state.accentArmed = false;
  for (const tile of state.letterTiles) {
    tile.used = false;
  }
  state.wordSlots = [];
  state.letterUndoDraft = null;
  state.foundWords = [];
  state.lockedWord = '';
  state.rejectedWord = null;
  state.lettersRevealed = false;
  state.lettersChecking = false;
  state.lettersCloseReason = null;
  lettersFinishGuard.reset();
  submitPressFromPointer = false;
  state.lettersResultGuardUntil = 0;
  state.wasLettersResultMode = false;
  state.exactReached = false;
  state.numbersAbandoned = false;
  state.numbersFinishedManually = false;
  state.numbersCloseReason = null;
  numbersQuickFinishCapture = null;
  renderWordSlots();
  renderFoundWords();
  if (state.timerEnabled) {
    resetTimer(true);
  }
  syncPhaseUI();
  syncLettersUI();
}

function renderWordSlots() {
  dom.wordSlots.innerHTML = '';
  if (state.wordSlots.length === 0) {
    const ph = document.createElement('span');
    ph.className = 'word-placeholder';
    ph.textContent = state.accentArmed ? 'Elige una vocal para acentuar' : 'Elige una letra';
    dom.wordSlots.appendChild(ph);
    return;
  }

  state.wordSlots.forEach((slot, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'word-char-btn';
    const vowel = isAccentableVowel(slot.char);
    btn.classList.add(vowel ? 'is-vowel' : 'is-consonant');
    if (/[ÁÉÍÓÚÜ]/.test(slot.char)) btn.classList.add('has-accent');
    btn.textContent = slot.char;
    btn.setAttribute('aria-label', `Quitar ${slot.char}`);
    btn.title = vowel ? 'Toca para quitar · arrastra para mover · mantén pulsado para tilde' : 'Toca para quitar · arrastra para mover';

    btn.addEventListener('pointerdown', (e) => {
      startLetterPointerGesture(e, {
        origin: 'draft',
        tileId: slot.tileId,
        slotIndex: idx,
        char: slot.char,
        sourceEl: btn,
      });
    });
    btn.addEventListener('dragstart', (e) => e.preventDefault());
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
    btn.addEventListener('click', () => handleWordSlotClick(idx));
    dom.wordSlots.appendChild(btn);
  });
}

function syncLettersHintLine() {
  if (state.wordFeedbackActive) return;
  dom.wordFeedback.textContent = '';
  dom.wordFeedback.hidden = true;
  dom.wordFeedback.classList.remove('is-ok', 'is-pending', 'is-warn', 'is-error');
}

function showWordFeedback(msg, tone = 'error', { persist = false } = {}) {
  // Backward-compatible: boolean true -> 'valid', false -> 'error'
  const resolvedTone =
    tone === true ? 'valid' : tone === false ? 'error' : tone;
  state.wordFeedbackActive = true;
  dom.wordFeedback.textContent = msg;
  dom.wordFeedback.hidden = !msg;
  dom.wordFeedback.classList.toggle('is-ok', resolvedTone === 'valid');
  dom.wordFeedback.classList.toggle('is-pending', resolvedTone === 'pending');
  dom.wordFeedback.classList.toggle('is-warn', resolvedTone === 'warn');
  dom.wordFeedback.classList.toggle('is-error', resolvedTone === 'error');
  dom.wordBar.classList.remove('is-error', 'is-valid', 'is-pending', 'is-warn');
  void dom.wordBar.offsetWidth;
  if (resolvedTone === 'valid') dom.wordBar.classList.add('is-valid');
  else if (resolvedTone === 'pending') dom.wordBar.classList.add('is-pending');
  else if (resolvedTone === 'warn') dom.wordBar.classList.add('is-warn');
  else dom.wordBar.classList.add('is-error');
  clearTimeout(state.wordFeedbackTimeout);
  if (!persist) {
    state.wordFeedbackTimeout = setTimeout(clearWordFeedback, 2400);
  }
}

function clearWordFeedback() {
  clearTimeout(state.wordFeedbackTimeout);
  state.wordFeedbackActive = false;
  dom.wordBar.classList.remove('is-error', 'is-valid', 'is-pending', 'is-warn');
  syncLettersHintLine();
}

function getLettersTopSolutions(limit = 3) {
  const rack = state.letterTiles.map((t) => t.char);
  if (rack.length === 0 || !isDictionaryLoaded()) return { bestLength: 0, words: [] };
  return solveLetters(rack, limit, 5);
}

function getLettersSolverSummaryForVerdict(playerWord = '') {
  const dictionaryLoaded = isDictionaryLoaded();
  if (!dictionaryLoaded) {
    return {
      maxLength: 0,
      invitation: getLettersSolverInvitation({ dictionaryLoaded: false }),
    };
  }
  const top = getLettersTopSolutions(30);
  const maxLength = top.bestLength || 0;
  const maxWords = maxLength >= 5 ? top.words.filter((w) => w.length === maxLength) : [];
  const playerLower = (playerWord || '').trim().toLowerCase();
  const playerMatchedMax =
    Boolean(playerLower) && maxLength >= 5 && countWordLetters(playerLower) >= maxLength;
  const otherMaxWordsCount = playerMatchedMax
    ? maxWords.filter((w) => w.toLowerCase() !== playerLower).length
    : maxWords.length;
  return {
    maxLength,
    invitation: getLettersSolverInvitation({
      maxLength,
      maxWordsCount: maxWords.length,
      otherMaxWordsCount,
      playerMatchedMax,
      dictionaryLoaded: true,
    }),
  };
}

function formatLettersDistanceCopy(len, maxLen) {
  if (maxLen > 0) {
    const diff = maxLen - len;
    if (diff <= 0) {
      return '¡Has dado con la más larga!';
    }
    if (diff === 1) return '¡A una letra del máximo!';
    if (diff === 2) return '¡A dos letras del máximo!';
    return `¡A ${diff} letras del máximo!`;
  }
  return 'Palabra válida en el diccionario.';
}

function celebrateIfMaxLetters(canonical, { isFinalResult = false, playAudio = true } = {}) {
  const summary = getLettersSolverSummaryForVerdict(canonical);
  const maxLen = summary.maxLength;
  if (maxLen > 0 && countWordLetters(canonical) >= maxLen) {
    showPresenterVerdict({
      presenter: 'letters',
      variant: 'celebrate',
      verdictWord: canonical,
      wordStatus: 'valid',
      body: '¡Has dado con la más larga!',
      raeWord: canonical,
      showSolveBtn: isFinalResult && summary.invitation.show,
      solveLabel: summary.invitation.label,
      solveCompactLabel: summary.invitation.compactLabel,
    });
    if (playAudio && isPageCurrentlyVisible()) {
      playFanfare();
    }
    if (playAudio) {
      launchConfetti();
    }
    return true;
  }
  return false;
}

// Solo admite palabras enviadas antes del cierre. Nunca valida el borrador posterior
// ni repite sonidos o celebraciones al restaurar la sesión o reintentar la descarga.
function recoverSubmittedWords(words) {
  if (!state.liveValidateWords || !isDictionaryLoaded()) return;
  let changed = false;
  for (const raw of words) {
    if (!state.unverifiedWords.delete(raw)) continue;
    const check = validateWord(raw, { requireAccents: state.requireAccents });
    if (!check.valid || state.foundWords.some((w) => w.word === check.canonical)) continue;
    state.foundWords.unshift({ word: check.canonical, length: check.canonical.length });
    changed = true;
  }
  if (changed) {
    renderFoundWords();
    syncLettersUI();
  }
}

async function resumeSubmittedWords() {
  const token = state.roundToken;
  const words = [...state.unverifiedWords];
  if (!words.length || !state.liveValidateWords) return;
  if (!isDictionaryLoaded()) {
    try {
      await loadDictionary(DICTIONARY_URL);
    } catch {
      return; // Conserva los envíos hasta el reintento o el cierre.
    }
  }
  if (token !== state.roundToken || state.discipline !== 'letters' || isLettersRoundClosedNow()) return;
  recoverSubmittedWords(words);
}

async function announceLettersMaxOnTimeUp({ playAudio = true, playFailAudio = null, reason = 'timeout' } = {}) {
  const requestedAudio = playFailAudio !== null ? Boolean(playFailAudio) : Boolean(playAudio);
  const audioGeneration = gameAudio.getGeneration();
  if (state.discipline !== 'letters') return;
  const token = state.roundToken;
  if (!isDictionaryLoaded()) {
    state.lettersChecking = true;
    syncPhaseUI();
    try {
      await loadDictionary(DICTIONARY_URL);
    } catch {
      if (token !== state.roundToken) return;
      state.lettersChecking = false;
      state.lettersRevealed = true;
      showPresenterVerdict({
        presenter: 'letters',
        variant: 'neutral',
        title: 'No he podido comprobarla.',
        body: 'Comprueba tu conexión y vuelve a intentarlo.',
        retryLabel: 'Reintentar',
        retryAction: { kind: 'timeup', reason },
        onRetry: () => announceLettersMaxOnTimeUp({ playAudio: false, reason }),
      });
      syncPhaseUI();
      syncLettersUI();
      return;
    }
  }
  if (token !== state.roundToken || state.discipline !== 'letters') return;
  const allowAudio = requestedAudio && audioGeneration === gameAudio.getGeneration() &&
    isPageCurrentlyVisible();
  state.lettersChecking = false;
  state.lettersRevealed = true;

  clearWordFeedback();
  recoverSubmittedWords(state.unverifiedWords);

  if (state.foundWords.length > 0) {
    const best = state.foundWords.reduce(
      (acc, cur) => (cur.length > acc.length ? cur : acc),
      state.foundWords[0]
    );
    const summary = getLettersSolverSummaryForVerdict(best.word);
    const reachedMax =
      summary.maxLength > 0 && countWordLetters(best.word) >= summary.maxLength;
    showPresenterVerdict({
      presenter: 'letters',
      variant: reachedMax ? 'celebrate' : 'info',
      verdictWord: best.word,
      wordStatus: 'valid',
      body: formatLettersDistanceCopy(countWordLetters(best.word), summary.maxLength),
      raeWord: best.word,
      showSolveBtn: summary.invitation.show,
      solveLabel: summary.invitation.label,
      solveCompactLabel: summary.invitation.compactLabel,
    });
  } else {
    if (allowAudio && isPageCurrentlyVisible()) {
      playTimeUp();
    }
    const summary = getLettersSolverSummaryForVerdict('');
    showPresenterVerdict({
      presenter: 'letters',
      variant: 'neutral',
      title: 'Sin palabra registrada',
      body: reason === 'manual' ? 'Ronda finalizada.' : 'Se acabó el tiempo.',
      showSolveBtn: summary.invitation.show,
      solveLabel: summary.invitation.label,
      solveCompactLabel: summary.invitation.compactLabel,
    });
  }
  syncPhaseUI();
  syncLettersUI();
}

async function evaluateDeferredWord(wordToCheck, { playAudio = true, playFailAudio = null } = {}) {
  const requestedAudio = playFailAudio !== null ? Boolean(playFailAudio) : Boolean(playAudio);
  const audioGeneration = gameAudio.getGeneration();
  const rawWord = String(wordToCheck ?? '').normalize('NFC').trim();
  if (countWordLetters(rawWord) < 5) return;
  const token = state.roundToken;

  if (!isDictionaryLoaded()) {
    // Conserva también el borrador elegido al finalizar desde Pausa.
    state.lockedWord = rawWord;
    if (!state.timerEnabled) state.lettersCloseReason = 'manual';
    state.lettersChecking = true;
    syncPhaseUI();
    try {
      await loadDictionary(DICTIONARY_URL);
    } catch {
      if (token !== state.roundToken) return;
      // Conservamos la palabra y permitimos reintentar sin penalizar al jugador
      state.lettersChecking = false;
      state.lockedWord = rawWord;
      state.rejectedWord = null;
      state.lettersRevealed = true;
      clearWordFeedback();
      showPresenterVerdict({
        presenter: 'letters',
        variant: 'neutral',
        title: 'No he podido comprobarla.',
        body: `Conservamos «${rawWord.toUpperCase()}». Comprueba tu conexión y vuelve a intentarlo.`,
        retryLabel: 'Reintentar',
        retryAction: { kind: 'deferred', word: rawWord },
        onRetry: () => evaluateDeferredWord(rawWord, { playAudio: false }),
      });
      syncPhaseUI();
      syncLettersUI();
      return;
    }
  }

  if (token !== state.roundToken || state.discipline !== 'letters') return;

  const allowAudio = requestedAudio && audioGeneration === gameAudio.getGeneration() &&
    isPageCurrentlyVisible();
  state.lettersChecking = false;
  state.lettersRevealed = true;
  stopTimer();
  clearWordFeedback();

  const check = validateWord(rawWord, { requireAccents: state.requireAccents });

  if (!check.valid) {
    if (allowAudio && isPageCurrentlyVisible()) {
      playTimeUp();
    }
    const summary = getLettersSolverSummaryForVerdict('');
    state.rejectedWord = { word: rawWord.toUpperCase(), reason: check.reason };
    if (check.reason === 'accent') {
      const diag = diagnoseDiacriticMismatch(rawWord, check.suggestion);
      showPresenterVerdict({
        presenter: 'letters',
        variant: 'warn',
        verdictWord: rawWord,
        wordStatus: diag.kind === 'diaeresis' ? 'diaeresis' : 'accent',
        wordStatusSr: diag.srPrefix,
        accentHeadline: diag.headline,
        accentCorrection: diag.correction,
        showSolveBtn: summary.invitation.show,
        solveLabel: summary.invitation.label,
        solveCompactLabel: summary.invitation.compactLabel,
      });
    } else {
      showPresenterVerdict({
        presenter: 'letters',
        variant: 'warn',
        verdictWord: rawWord,
        wordStatus: 'invalid',
        body: 'No la encuentro en el diccionario.',
        showSolveBtn: summary.invitation.show,
        solveLabel: summary.invitation.label,
        solveCompactLabel: summary.invitation.compactLabel,
      });
    }
    syncPhaseUI();
    syncLettersUI();
    return;
  }

  state.rejectedWord = null;
  const canonical = check.canonical;
  state.foundWords = [{ word: canonical, length: canonical.length }];
  renderFoundWords();

  const isMax = celebrateIfMaxLetters(canonical, { isFinalResult: true, playAudio: allowAudio });
  if (!isMax) {
    if (allowAudio && isPageCurrentlyVisible()) {
      playExactChime();
    }
    const summary = getLettersSolverSummaryForVerdict(canonical);
    showPresenterVerdict({
      presenter: 'letters',
      variant: 'info',
      verdictWord: canonical,
      wordStatus: 'valid',
      body: formatLettersDistanceCopy(countWordLetters(canonical), summary.maxLength),
      raeWord: canonical,
      showSolveBtn: summary.invitation.show,
      solveLabel: summary.invitation.label,
      solveCompactLabel: summary.invitation.compactLabel,
    });
  }
  syncPhaseUI();
  syncLettersUI();
}

async function evaluateClosedLettersRound({ reason, playAudio = true, fromPause = false } = {}) {
  if (state.discipline !== 'letters') return;
  const token = state.roundToken;
  if (state.pendingWordSubmissions.length > 0) {
    const generation = gameAudio.getGeneration();
    state.lettersChecking = true;
    syncPhaseUI();
    await Promise.allSettled(state.pendingWordSubmissions.slice());
    if (token !== state.roundToken || state.discipline !== 'letters') return;
    if (generation !== gameAudio.getGeneration()) playAudio = false;
    state.lettersChecking = false;
  }
  if (!state.liveValidateWords && !state.lettersRevealed) {
    const currentRaw = state.wordSlots.map((s) => s.char).join('');
    // En cierre desde el tablero (borrador vacío) solo cuenta lockedWord;
    // en cierre desde pausa/opciones o vencimiento normal, prevalece lockedWord y si no hay, borrador >= 5
    const candidate =
      reason === 'manual' && !fromPause
        ? state.lockedWord
        : state.lockedWord || (currentRaw.length >= 5 ? currentRaw : '');
    if (candidate) {
      evaluateDeferredWord(candidate, { playAudio });
    } else {
      announceLettersMaxOnTimeUp({ playAudio, reason });
    }
  } else {
    announceLettersMaxOnTimeUp({ playAudio, reason });
  }
}

function finishLettersRoundManually({ fromPause = false } = {}) {
  if (state.discipline !== 'letters') return;
  if (!fromPause && state.phase !== 'playing') return;
  if (fromPause && state.phase !== 'paused') return;
  if (!fromPause && !state.timerEnabled) return;
  if (state.lettersCloseReason || state.lettersRevealed || state.lettersChecking) return;
  if (isAnyModalDialogOpen()) return;
  if (!fromPause && (isLetterDragActiveNow() || state.accentArmed)) return;

  if (!fromPause) {
    // En juego activo: comprobar primero el vencimiento real (si el plazo ya pasó, gana el cierre natural)
    if (isClockExpiredNow()) return;
    const action = getLettersPrimaryAction();
    if (action.kind !== 'finish' || !action.enabled) return;
    const res = state.clock.consumeEndManually(performance.now());
    if (res.expired) {
      finalizeRoundOnTimeUp({ playAudio: true });
      return;
    }
    if (!res.ok) return;
    state.remainingMs = res.remainingMs;
    state.timeLeft = res.remainingMs <= 0 ? 0 : Math.ceil(res.remainingMs / 1000);
  } else {
    // Desde pausa / Opciones: usar el tiempo ya congelado sin reactivar ni comparar con un plazo suspendido
    if (state.timerEnabled) {
      state.clock.consumeEndManually(performance.now());
    }
    state.phase = 'playing';
  }

  // Bloquear nuevas entradas y marcar cierre único antes del primer await
  clearTimeout(state.timerInterval);
  clearInterval(state.timerInterval);
  clearSubTickTimeouts();
  gameAudio.cancelRoundSounds({ keepResult: false });
  state.timerInterval = null;
  state.timerRunning = false;
  state.lettersCloseReason = 'manual';
  lettersFinishGuard.reset();
  submitPressFromPointer = false;

  cancelLetterGesture({ suppressClick: true, fromTimeUp: true });
  state.letterUndoDraft = null;
  state.accentArmed = false;
  state.lettersResultGuardUntil = performance.now() + 360;

  syncPhaseUI();
  syncLettersUI();
  evaluateClosedLettersRound({ reason: 'manual', playAudio: !fromPause, fromPause });
}

function handleLettersSubmitActivation({ fromPointer = false } = {}) {
  const action = getLettersPrimaryAction();
  const verdict = lettersFinishGuard.canExecute({
    currentKind: action.kind,
    enabled: action.enabled,
    roundToken: state.roundToken,
    now: performance.now(),
    fromPointer,
  });
  if (!verdict.allow) return;

  if (verdict.actionKind === 'finish') {
    finishLettersRoundManually();
  } else if (verdict.actionKind === 'register' || verdict.actionKind === 'substitute') {
    submitCurrentWord();
  }
}

async function submitCurrentWord({ fromKeyboardEnter = false } = {}) {
  if (state.phase !== 'playing' || state.discipline !== 'letters') return;
  if (state.lettersCloseReason || state.lettersRevealed || state.lettersChecking) return;
  if (isClockExpiredNow()) return;
  cancelLetterGesture({ suppressClick: false });

  const currentRaw = state.wordSlots.map((s) => s.char).join('');

  // Modo programa real (sin validar sobre la marcha)
  if (!state.liveValidateWords) {
    // Si el temporizador está desactivado (∞), evaluar directamente al registrar
    if (!state.timerEnabled) {
      if (currentRaw.length >= 5) {
        await evaluateDeferredWord(currentRaw);
      } else if (currentRaw.length > 0) {
        showWordFeedback('⚠ Mínimo 5 letras', 'warn');
      }
      return;
    }

    // Si el reloj ya terminó (0s), la ronda ha acabado (no se puede comprobar a posteriori)
    if (state.timeLeft === 0) return;

    // Registrar palabra durante los 30s sin revelar validez hasta que acabe el tiempo
    if (currentRaw.length >= 5) {
      state.lockedWord = currentRaw;
      state.rejectedWord = null;
      state.lettersRevealed = false;
      state.letterUndoDraft = null;
      // Limpiar casillas para que puedas seguir pensando otra más larga si quieres
      for (const slot of state.wordSlots) {
        const tile = state.letterTiles.find((t) => t.id === slot.tileId);
        if (tile) tile.used = false;
      }
      state.wordSlots = [];
      state.accentArmed = false;
      renderWordSlots();
      clearWordFeedback();
      syncLettersUI();
      if (document.activeElement === dom.btnLetterSubmit) {
        dom.btnLetterSubmit.blur();
      }
    } else if (currentRaw.length > 0) {
      showWordFeedback('⚠ Mínimo 5 letras', 'warn');
    }
    return;
  }

  // Modo entrenar (validar sobre la marcha)
  if (currentRaw.length < 5) {
    if (currentRaw.length > 0) showWordFeedback('⚠ Mínimo 5 letras', 'warn');
    return;
  }
  const token = state.roundToken;
  const draftRevAtSubmit = state.lettersDraftRev;
  const reqId = ++state.wordSubmitSeq;
  const audioGeneration = gameAudio.getGeneration();
  state.unverifiedWords.add(currentRaw);

  const pendingTask = (async () => {
    if (!isDictionaryLoaded()) {
      showWordFeedback('Cargando diccionario…', 'pending', { persist: true });
      try {
        await loadDictionary(DICTIONARY_URL);
      } catch {
        if (token !== state.roundToken || state.discipline !== 'letters') return;
        if (state.phase === 'playing' && !state.lettersCloseReason && !state.lettersRevealed) {
          showWordFeedback('✕ No hemos podido comprobar tu palabra. Inténtalo de nuevo', 'error');
        }
        return;
      }
    }

    // Descartar si ya cambió de ronda o disciplina (nunca escribir en otra ronda)
    if (token !== state.roundToken || state.discipline !== 'letters') return;

    state.unverifiedWords.delete(currentRaw);
    const roundClosedDuringWait = Boolean(state.lettersCloseReason || state.lettersRevealed);
    const check = validateWord(currentRaw, { requireAccents: state.requireAccents });

    if (!check.valid) {
      if (!roundClosedDuringWait && state.phase === 'playing' && state.wordSubmitSeq === reqId) {
        if (check.reason === 'accent') {
          const diag = diagnoseDiacriticMismatch(currentRaw, check.suggestion);
          showWordFeedback(diag.liveHint, 'warn');
        } else if (check.reason === 'short') {
          showWordFeedback('⚠ Mínimo 5 letras', 'warn');
        } else {
          showWordFeedback('✕ No encontramos esta palabra en nuestro diccionario', 'error');
        }
      }
      return;
    }

    const canonical = check.canonical;
    const alreadyFound = state.foundWords.some((w) => w.word === canonical);
    if (alreadyFound) {
      if (!roundClosedDuringWait && state.phase === 'playing' && state.wordSubmitSeq === reqId) {
        showWordFeedback(`⚠ Ya encontraste «${canonical}»`, 'warn');
      }
      return;
    }

    const prevBest = state.foundWords.reduce((m, w) => Math.max(m, w.length), 0);
    state.foundWords.unshift({ word: canonical, length: canonical.length });
    renderFoundWords();

    if (!roundClosedDuringWait && state.phase === 'playing') {
      const fresh = audioGeneration === gameAudio.getGeneration() && isPageCurrentlyVisible();
      const isMax = celebrateIfMaxLetters(canonical, { playAudio: fresh });
      if (fresh && !isMax && canonical.length > prevBest) {
        playExactChime();
      }
      showWordFeedback(`✓ Válida: ${canonical.toUpperCase()} · ${canonical.length} letras`, 'valid');
    }

    // Limpiar el borrador SOLO si sigue siendo exactamente el que se envió (A5)
    if (
      shouldClearLettersDraftAfterAsyncSubmit({
        submitRoundToken: token,
        currentRoundToken: state.roundToken,
        submitDraftRev: draftRevAtSubmit,
        currentDraftRev: state.lettersDraftRev,
        discipline: state.discipline,
        phase: state.phase,
        roundClosed: roundClosedDuringWait,
      })
    ) {
      for (const slot of state.wordSlots) {
        const tile = state.letterTiles.find((t) => t.id === slot.tileId);
        if (tile) tile.used = false;
      }
      state.wordSlots = [];
      state.letterUndoDraft = null;
      state.accentArmed = false;
      state.lettersDraftRev++;
      renderWordSlots();
      if (document.activeElement === dom.btnLetterSubmit) {
        dom.btnLetterSubmit.blur();
      }
    }
    // El distintivo de la mejor palabra también debe actualizarse si ya se está editando otra.
    syncLettersUI();
  })();

  state.pendingWordSubmissions.push(pendingTask);
  try {
    await pendingTask;
  } finally {
    const idx = state.pendingWordSubmissions.indexOf(pendingTask);
    if (idx !== -1) state.pendingWordSubmissions.splice(idx, 1);
  }
}

function renderFoundWords() {
  dom.wordsHistoryList.innerHTML = '';
  const bestLen = state.foundWords.reduce((m, w) => Math.max(m, w.length), 0);
  for (const item of state.foundWords) {
    const li = document.createElement('li');
    li.className = 'word-chip';
    if (item.length === bestLen) li.classList.add('is-best');
    li.innerHTML = `
      <span>${item.word.toUpperCase()}</span>
      <span class="word-chip-len">${item.length}</span>
      <a class="rae-link" href="https://dle.rae.es/${encodeURIComponent(item.word)}" target="_blank" rel="noopener noreferrer" title="Ver en la RAE">RAE ↗</a>
    `;
    dom.wordsHistoryList.appendChild(li);
  }
  dom.wordsHistoryWrapper.classList.toggle(
    'is-open',
    state.liveValidateWords && state.foundWords.length > 0
  );
}

function syncLettersUI() {
  const roundEnded = isLettersRoundClosedNow();
  const btns = dom.letterTiles.querySelectorAll('.letter-tile[data-letter-id]');
  for (const btn of btns) {
    const id = Number(btn.dataset.letterId);
    const tile = state.letterTiles.find((t) => t.id === id);
    if (!tile) continue;
    btn.classList.toggle('is-used', tile.used);
    btn.disabled = tile.used || roundEnded || state.phase === 'dealing';
  }

  const draftLen = state.wordSlots.length;
  dom.lettersDraftCount.textContent = `Tu palabra · ${draftLen}/10`;
  if (dom.lettersDraftCountSr) {
    dom.lettersDraftCountSr.textContent = `Tu palabra · ${draftLen} de 10 letras`;
  }

  // Cabecera estable del tablero: alterna entre contador y chapa de palabra registrada / mejor válida (0 px de salto)
  let badgeLabel = '';
  let badgeWord = '';
  let badgeLen = 0;
  if (!state.liveValidateWords && state.lockedWord) {
    badgeLabel = 'Registrada';
    badgeWord = state.lockedWord.toUpperCase();
    badgeLen = state.lockedWord.length;
  } else if (state.liveValidateWords && state.foundWords.length > 0) {
    const best = state.foundWords.reduce(
      (acc, cur) => (cur.length > acc.length ? cur : acc),
      state.foundWords[0]
    );
    badgeLabel = 'Mejor válida';
    badgeWord = best.word.toUpperCase();
    badgeLen = best.length;
  }

  if (badgeWord) {
    dom.lettersDraftCount.hidden = true;
    dom.lettersSavedBadge.hidden = false;
    dom.lettersSavedMeta.innerHTML = `${badgeLabel} · <span class="letters-saved-len-full">${badgeLen} letras</span><span class="letters-saved-len-compact" aria-hidden="true">${badgeLen}</span>`;
    dom.lettersSavedWord.textContent = badgeWord;
  } else {
    dom.lettersDraftCount.hidden = false;
    dom.lettersSavedBadge.hidden = true;
  }

  const canUndo =
    !roundEnded &&
    state.phase === 'playing' &&
    draftLen === 0 &&
    Boolean(state.letterUndoDraft && state.letterUndoDraft.length > 0);
  dom.btnLetterClear.disabled =
    roundEnded || state.phase === 'dealing' || (draftLen === 0 && !canUndo);
  dom.btnLetterClear.classList.toggle('is-undo', canUndo);
  if (dom.lettersClearIconPath) {
    dom.lettersClearIconPath.setAttribute(
      'd',
      canUndo ? UI_ICON_PATHS.undo : UI_ICON_PATHS.trash
    );
  }
  dom.lettersClearLabel.textContent = canUndo ? 'Deshacer' : 'Borrar todo';
  dom.btnLetterClear.setAttribute(
    'aria-label',
    canUndo ? 'Deshacer borrado del borrador' : 'Borrar todo el borrador'
  );
  dom.btnLetterClear.title = canUndo ? 'Deshacer borrado del borrador' : 'Borrar todo el borrador (Esc)';

  const lastChar = draftLen > 0 ? state.wordSlots[draftLen - 1].char : '';
  const accentState = getLettersAccentButtonState({
    lastChar,
    accentArmed: state.accentArmed,
  });
  dom.lettersBoard.classList.toggle('is-accent-selecting', state.accentArmed);
  dom.btnLetterAccent.classList.toggle('is-armed', state.accentArmed);
  dom.btnLetterAccent.disabled = roundEnded || state.phase === 'dealing';
  dom.btnLetterAccent.setAttribute('aria-label', accentState.ariaLabel);
  dom.btnLetterAccent.title = accentState.title;
  if (dom.lettersAccentLabel) {
    dom.lettersAccentLabel.textContent = accentState.label;
  }
  if (dom.lettersAccentGlyph) {
    const hasGlyph = accentState.glyphType !== 'none';
    dom.lettersAccentGlyph.hidden = !hasGlyph;
    dom.lettersAccentGlyph.className = `accent-glyph${hasGlyph ? ` is-${accentState.glyphType}` : ''}`;
    dom.lettersAccentGlyph.querySelectorAll('.accent-glyph-svg').forEach((svg) => {
      svg.toggleAttribute('hidden', svg.dataset.glyph !== accentState.glyphType);
    });
  }
  if (draftLen === 0) {
    const ph = dom.wordSlots.querySelector('.word-placeholder');
    if (ph) {
      ph.textContent = state.accentArmed ? 'Elige una vocal para acentuar' : 'Elige una letra';
    }
  }
  dom.btnLetterBackspace.disabled = roundEnded || state.phase === 'dealing' || draftLen === 0;

  const action = getLettersPrimaryAction();
  lettersFinishGuard.syncActionKind(action.kind, performance.now());

  dom.btnLetterSubmit.disabled = !action.enabled;
  if (dom.lettersSubmitLabel) {
    dom.lettersSubmitLabel.textContent = action.label;
  }
  if (dom.lettersSubmitIconPath) {
    dom.lettersSubmitIconPath.setAttribute(
      'd',
      UI_ICON_PATHS[action.icon] || UI_ICON_PATHS.bookmark
    );
  }
  dom.btnLetterSubmit.classList.toggle('is-warn-submit', action.isShorterReplace);
  dom.btnLetterSubmit.classList.toggle('is-finish-submit', action.kind === 'finish');
  dom.btnLetterSubmit.setAttribute('aria-label', action.ariaLabel);
  dom.btnLetterSubmit.title =
    action.kind === 'finish' ? 'Finalizar ronda' : 'Registrar palabra (Enter)';

  if (!state.wordFeedbackActive) {
    syncLettersHintLine();
  }

  if (state.discipline === 'letters') {
    const hasLetterActivity =
      state.wordSlots.length > 0 ||
      state.foundWords.length > 0 ||
      Boolean(state.lockedWord) ||
      Boolean(state.rejectedWord) ||
      Boolean(state.lettersCloseReason) ||
      (state.timerEnabled && state.timeLeft < getRoundSeconds());
    dom.btnRoundReset.disabled =
      state.phase === 'dealing' || state.lettersCloseReason === 'dead-rack' || !hasLetterActivity;
  }

  updateBestStatus();
  updateTimerVisual();
}

function startSoloRound() {
  ensureAudio();
  cancelCountdown({ stopAudio: false });
  const numbers = drawSixTiles();
  const target = generateTarget();
  loadBoard(target, numbers, { phase: 'playing', startTimer: state.timerEnabled });
  triggerCapicuaPeek(target);
}

function isNumbersRoundFinished() {
  return (
    state.discipline === 'numbers' &&
    (state.exactReached ||
      Boolean(state.numbersCloseReason) ||
      state.numbersAbandoned ||
      state.numbersFinishedManually ||
      (state.phase === 'playing' && state.timerEnabled && state.timeLeft === 0))
  );
}

function loadBoard(target, numbers, { phase = 'playing', startTimer = true } = {}) {
  state.roundToken++;
  numbersSolutionCache.clear();
  clearTimeout(optimalRevealTimeout);
  if (phase !== 'welcome') {
    gameAudio.cancelRoundSounds({ keepResult: false });
  }
  hidePresenterVerdict();
  clearKbdBuffer();
  clearFeedback();

  state.target = target;
  state.phase = phase;
  state.nextTileId = 1;
  state.nextStepId = 1;
  state.steps = [];
  state.selectedA = null;
  state.selectedOp = null;
  state.exactReached = false;
  state.numbersAbandoned = false;
  state.numbersFinishedManually = false;
  state.numbersCloseReason = null;
  numbersQuickFinishCapture = null;
  state.lettersRevealed = false;
  state.lettersChecking = false;
  state.lettersCloseReason = null;
  state.tiles = numbers.map((val) => ({
    id: state.nextTileId++,
    value: val,
    isDerived: false,
    used: false,
    stepId: null,
  }));

  dom.numbersTargetVal.textContent = String(target);
  if (phase === 'playing') {
    dom.numbersTargetVal.classList.remove('is-pop');
    void dom.numbersTargetVal.offsetWidth;
    dom.numbersTargetVal.classList.add('is-pop');
  }

  // Render 6 base tiles in 1 row
  dom.baseTiles.innerHTML = '';
  for (const tile of state.tiles) {
    dom.baseTiles.appendChild(createTileButton(tile));
  }

  renderNumbersOps();
  resetTimer(startTimer);
  syncPhaseUI();
  syncUI();
}

function createTileButton(tile) {
  const btn = document.createElement('button');
  btn.type = 'button';
  const valStr = String(tile.value);
  btn.className = tile.isDerived ? 'tile-btn op-result-tile' : 'tile-btn';
  if (!tile.isDerived && valStr.length >= 3) {
    btn.classList.add('is-three-digits');
  } else if (tile.isDerived && valStr.length >= 4) {
    btn.classList.add('is-wide-num');
  }
  btn.dataset.tileId = String(tile.id);
  btn.textContent = valStr;
  btn.setAttribute('aria-label', `Ficha ${tile.value}`);
  btn.addEventListener('click', () => handleTileClick(tile.id));
  return btn;
}

function renderNumbersOps() {
  dom.numbersOpsList.innerHTML = '';
  const finished = isNumbersRoundFinished();

  for (const step of state.steps) {
    const resultTile = getTile(step.resultTileId);
    if (!resultTile) continue;

    const row = document.createElement('div');
    row.className = 'op-row-capsule';
    if (step.result === state.target) row.classList.add('is-exact-step');
    row.dataset.stepId = String(step.id);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'op-row-delete';
    delBtn.setAttribute('aria-label', `Borrar operación ${step.aVal} ${step.op} ${step.bVal}`);
    delBtn.title = 'Borrar esta operación';
    delBtn.hidden = finished;
    delBtn.innerHTML = `
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true">
        <line x1="18" y1="6" x2="6" y2="18"/>
        <line x1="6" y1="6" x2="18" y2="18"/>
      </svg>
    `;
    delBtn.addEventListener('click', () => removeStepCascade(step.id));

    const expr = document.createElement('div');
    expr.className = 'op-row-expr';
    expr.innerHTML = `
      <span class="op-row-num">${step.aVal}</span>
      <span class="op-row-sym" data-op="${step.op}">${step.op}</span>
      <span class="op-row-num">${step.bVal}</span>
      <span class="op-row-eq">=</span>
    `;

    const resBtn = createTileButton(resultTile);
    if (step.result === state.target) {
      resBtn.classList.add('is-exact-tile');
    }

    row.append(delBtn, expr, resBtn);
    dom.numbersOpsList.appendChild(row);
  }
}

/* ==========================================================================
   Phase & Circle Visual State (Welcome / Playing / Paused / Live Setup)
   ========================================================================== */

function syncModeToggleUI() {
  const isLive = state.mode === 'live';
  dom.btnModeToggle.classList.toggle('is-live', isLive);
  dom.btnModeToggle.setAttribute('aria-pressed', String(isLive));
  dom.modePillLabel.textContent = isLive ? 'En directo' : 'Directo';
  dom.btnModeToggle.title = isLive
    ? 'Volver a modo Práctica'
    : 'Cambiar a modo En directo con la tele';
}

function syncPhaseUI() {
  const isLetters = state.discipline === 'letters';
  const isWelcome = state.phase === 'welcome';
  const isVowelPick = state.phase === 'vowel-pick';
  const isPaused = state.phase === 'paused';
  const isLiveSetup = state.phase === 'live-setup';
  const numbersFinished = isNumbersRoundFinished();
  const lettersResultMode = getLettersResultModeNow();

  document.documentElement.dataset.scene = isWelcome ? 'home' : 'game';
  syncModeToggleUI();

  if (dom.vowelPromptWrapper) {
    dom.vowelPromptWrapper.classList.toggle('is-open', isVowelPick);
  }

  const isFinished = isRoundDefinitivelyFinishedNow();
  const numbersResultMode = !isLetters && isFinished;

  // Cabecera de tiempo unificada para Cifras y Letras: se oculta en resultados definitivos
  dom.numbersHero.hidden = isFinished;
  dom.numbersTargetStage.hidden = isLetters;
  dom.numbersBoard.hidden = isLetters;
  dom.lettersBoard.hidden = !isLetters || lettersResultMode;
  dom.lettersCheckingStatus.hidden = !(isLetters && state.lettersChecking);
  dom.lettersResultRack.hidden = !lettersResultMode;
  dom.gameStage.classList.toggle('is-letters-result', lettersResultMode);
  dom.gameStage.classList.toggle('is-numbers-result', numbersResultMode);

  if (lettersResultMode) {
    renderLettersResultRack();
    if (!state.wasLettersResultMode) {
      // Evita que un dedo levantándose de una ficha a 0s dispare Nueva o Reiniciar
      state.lettersResultGuardUntil = performance.now() + 360;
      if (dom.lettersBoard.contains(document.activeElement)) {
        dom.verdictCard?.focus({ preventScroll: true });
      }
    }
  }
  state.wasLettersResultMode = lettersResultMode;
  if (isLetters) {
    dom.wordsHistoryWrapper.classList.toggle(
      'is-open',
      state.liveValidateWords && state.foundWords.length > 0
    );
  } else {
    dom.wordsHistoryWrapper.classList.remove('is-open');
  }

  // Standalone Welcome Home view (no blur, no dummy board behind it, full footer visible)
  if (isWelcome) {
    hidePresenterVerdict();
    showElement(dom.welcomeOverlay);
    showElement(dom.welcomeCard);
  } else {
    hideElement(dom.welcomeOverlay);
  }

  // Collapse game stage cleanly on Welcome, Vowel Picker, or Live Setup
  const hideStage = isLiveSetup || isWelcome || isVowelPick;
  dom.gameStage.classList.toggle('is-hidden-stage', hideStage);
  dom.gameStage.toggleAttribute('inert', hideStage);

  dom.playArea.classList.toggle('is-blurred', isPaused);
  dom.playArea.toggleAttribute('inert', isPaused);
  dom.playArea.parentElement?.classList.toggle('is-round-menu-open', isPaused);
  document.body.classList.toggle('is-scroll-locked', isPaused);

  // Menú único de ronda (Pausa con reloj / Opciones sin reloj), acotado al tablero
  if (isPaused) {
    const header = formatRoundMenuHeader({
      timerEnabled: state.timerEnabled,
      timeLeft: state.timeLeft,
    });
    const actions = getRoundMenuActions({
      discipline: state.discipline,
      mode: state.mode,
      timerEnabled: state.timerEnabled,
    });
    if (dom.numbersPauseTitle) dom.numbersPauseTitle.textContent = header.title;
    dom.numbersPauseTime.textContent = header.subtitle;
    if (dom.btnPauseResumeLabel) dom.btnPauseResumeLabel.textContent = actions[0].label;
    if (dom.btnPauseNextLabel) dom.btnPauseNextLabel.textContent = actions[2].label;
    if (dom.btnPauseNextIconPath) {
      dom.btnPauseNextIconPath.setAttribute(
        'd',
        UI_ICON_PATHS[actions[2].icon] || UI_ICON_PATHS.next
      );
    }
    showElement(dom.numbersPauseOverlay);
  } else {
    hideElement(dom.numbersPauseOverlay);
  }

  // Cierre rápido en Cifras ("Plantarme con N") y barra inferior (#bottom-actions solo en resultados definitivos)
  const isDealing = state.phase === 'dealing';
  const bestDerived = !isLetters ? getBestDerivedNumbersResult(state.tiles, state.target) : null;
  const showNumbersQuickFinish = canShowNumbersQuickFinish({
    discipline: state.discipline,
    phase: state.phase,
    isFinished,
    exactReached: state.exactReached,
    bestDerived,
  });
  dom.numbersFinishWrap.hidden = !showNumbersQuickFinish;
  if (showNumbersQuickFinish && dom.btnNumbersFinishLabel) {
    dom.btnNumbersFinishLabel.textContent = `Plantarme con ${bestDerived.value}`;
  }

  dom.bottomActions.hidden = !isFinished;
  dom.bottomActions.toggleAttribute('inert', !isFinished);
  dom.btnPrimaryRound.disabled = isDealing || !isFinished;
  dom.btnRoundReset.disabled =
    isDealing || !isFinished || (isLetters && state.lettersCloseReason === 'dead-rack');

  // Bottom right button label & primary CTA emphasis when a Solo round finishes
  const roundOverSolo = state.mode === 'solo' && isFinished;
  dom.btnPrimaryRound.classList.toggle('is-round-cta', roundOverSolo);
  dom.btnPrimaryRound.classList.toggle('is-icon-right', state.mode !== 'live');

  if (state.mode === 'live') {
    if (dom.btnPrimaryRoundLabel) dom.btnPrimaryRoundLabel.textContent = 'Editar';
    if (dom.btnPrimaryRoundIconPath) dom.btnPrimaryRoundIconPath.setAttribute('d', UI_ICON_PATHS.pencil);
    dom.btnPrimaryRound.title = isLetters ? 'Editar letras del programa' : 'Editar cifras del programa';
  } else {
    if (dom.btnPrimaryRoundLabel) {
      dom.btnPrimaryRoundLabel.textContent = 'Nueva ronda';
    }
    if (dom.btnPrimaryRoundIconPath) dom.btnPrimaryRoundIconPath.setAttribute('d', UI_ICON_PATHS.next);
    dom.btnPrimaryRound.title = isLetters ? 'Nuevas letras (N)' : 'Nueva cifra (N)';
  }

  updateTimerVisual();
}

function handleCircleClick() {
  if (state.phase === 'welcome') {
    startReadyCountdown();
    return;
  }

  if (state.phase === 'live-setup') {
    return;
  }

  if (
    state.phase === 'dealing' ||
    state.phase === 'vowel-pick' ||
    (state.discipline === 'letters' && state.lettersChecking) ||
    isRoundDefinitivelyFinishedNow()
  ) {
    return;
  }

  if (state.phase === 'paused') {
    ensureAudio();
    state.phase = 'playing';
    if (state.timerEnabled && state.timeLeft > 0) {
      startTimer();
    }
    gameAudio.notifyRoundStateChanged();
    syncPhaseUI();
    if (state.discipline === 'letters') syncLettersUI();
    else syncUI();
    const targetFocus =
      roundMenuOpener && document.contains(roundMenuOpener)
        ? roundMenuOpener
        : dom.btnNumbersPause;
    roundMenuOpener = null;
    if (targetFocus && typeof targetFocus.focus === 'function' && !targetFocus.hidden && !targetFocus.disabled) {
      targetFocus.focus({ preventScroll: true });
    }
    return;
  }

  // Currently playing -> consultar plazo real antes de pausar (B3)
  if (state.timerEnabled && state.clock.isExpired(performance.now())) {
    finalizeRoundOnTimeUp({ playAudio: true });
    return;
  }
  if (state.timerEnabled && state.timeLeft === 0) {
    return;
  }

  roundMenuOpener = document.activeElement instanceof HTMLElement ? document.activeElement : dom.btnNumbersPause;
  roundMenuGuardUntil = performance.now() + 280;
  clearTimeout(optimalRevealTimeout);
  stopTimer();
  gameAudio.cancelRoundSounds({ keepResult: false });
  cancelLetterGesture({ suppressClick: true });
  hideCapicuaPeek();
  state.phase = 'paused';
  syncPhaseUI();
  requestAnimationFrame(() => {
    if (state.phase === 'paused') {
      dom.btnPauseResume?.focus({ preventScroll: true });
    }
  });
}

function finishNumbersRoundManually({ fromPause = false } = {}) {
  if (state.discipline !== 'numbers') return;
  if (!fromPause && state.phase !== 'playing') return;
  if (fromPause && state.phase !== 'paused') return;
  if (isNumbersRoundFinished()) return;

  if (!fromPause) {
    // En juego activo: comprobar primero el vencimiento real (si ya pasó el plazo, gana el cierre natural)
    if (isClockExpiredNow()) return;
    if (state.timerEnabled) {
      const res = state.clock.consumeEndManually(performance.now());
      if (res.expired) {
        finalizeRoundOnTimeUp({ playAudio: true });
        return;
      }
      if (!res.ok) return;
      state.remainingMs = res.remainingMs;
      state.timeLeft = res.remainingMs <= 0 ? 0 : Math.ceil(res.remainingMs / 1000);
    }
  } else {
    // Desde pausa / Opciones: conservar tiempo congelado sin reactivar reloj
    if (state.timerEnabled) {
      state.clock.consumeEndManually(performance.now());
    }
    state.phase = 'playing';
  }

  clearTimeout(state.timerInterval);
  clearInterval(state.timerInterval);
  clearSubTickTimeouts();
  gameAudio.cancelRoundSounds({ keepResult: false });
  state.timerInterval = null;
  state.timerRunning = false;
  hideCapicuaPeek();
  state.numbersFinishedManually = true;
  state.numbersCloseReason = 'manual';
  state.selectedA = null;
  state.selectedOp = null;
  numbersQuickFinishCapture = null;
  state.lettersResultGuardUntil = performance.now() + 360;
  clearFeedback();
  renderNumbersOps();
  celebrateOptimalApproximationOnTimeUp({ reason: 'manual' });
  syncPhaseUI();
  syncUI();
}

/* ==========================================================================
   Calculator Core Logic
   ========================================================================== */

function getTile(id) {
  return state.tiles.find((t) => t.id === id) || null;
}

function handleTileClick(tileId) {
  if (state.phase !== 'playing' || isNumbersRoundFinished()) return;
  if (isClockExpiredNow()) return;
  hideCapicuaPeek();
  clearKbdBuffer();
  clearFeedback();

  const tile = getTile(tileId);
  if (!tile || tile.used) return;

  if (state.selectedA === tileId && !state.selectedOp) {
    state.selectedA = null;
    playUiTap('back');
    syncUI();
    return;
  }

  if (state.selectedA === tileId && state.selectedOp) {
    state.selectedOp = null;
    playUiTap('back');
    syncUI();
    return;
  }

  if (state.selectedA === null || state.selectedOp === null) {
    state.selectedA = tileId;
    playUiTap('tile');
    syncUI();
    return;
  }

  playUiTap('tile');
  executeOperation(state.selectedA, state.selectedOp, tileId);
}

function handleOperatorClick(op) {
  if (state.phase !== 'playing' || isNumbersRoundFinished()) return;
  if (isClockExpiredNow()) return;
  if (state.kbdBuffer) {
    commitKbdBuffer();
  }
  clearFeedback();

  if (state.selectedA === null) {
    const latestDerived = [...state.tiles]
      .reverse()
      .find((t) => t.isDerived && !t.used);
    if (latestDerived) {
      state.selectedA = latestDerived.id;
    } else {
      showFeedback('Elige primero una ficha');
      return;
    }
  }

  state.selectedOp = state.selectedOp === op ? null : op;
  playUiTap('op');
  syncUI();
}

function compute(a, op, b) {
  return computeNumbersOp(a, op, b);
}

function executeOperation(aId, op, bId) {
  const tileA = getTile(aId);
  const tileB = getTile(bId);
  if (!tileA || !tileB || tileA.used || tileB.used || aId === bId) return;

  const outcome = compute(tileA.value, op, tileB.value);
  if (!outcome.ok) {
    showFeedback(outcome.reason);
    return;
  }

  tileA.used = true;
  tileB.used = true;

  const stepId = state.nextStepId++;
  const resultTile = {
    id: state.nextTileId++,
    value: outcome.result,
    isDerived: true,
    used: false,
    stepId,
  };

  state.tiles.push(resultTile);

  const step = {
    id: stepId,
    aId,
    bId,
    aVal: tileA.value,
    bVal: tileB.value,
    op,
    result: outcome.result,
    resultTileId: resultTile.id,
  };
  state.steps.push(step);

  state.selectedA = null;
  state.selectedOp = null;

  if (outcome.result === state.target && !state.exactReached) {
    state.exactReached = true;
    state.numbersCloseReason = 'exact';
    state.lettersResultGuardUntil = performance.now() + 360;
    stopTimer();
    gameAudio.cancelRoundSounds({ keepResult: false });
    const usedSec = getRoundSeconds() - state.timeLeft;
    const inv = getNumbersSolverInvitation({
      target: state.target,
      playerExact: true,
      solverExact: true,
      solverExhaustive: true,
    });
    showPresenterVerdict({
      presenter: 'numbers',
      variant: 'celebrate',
      verdictNumber: state.target,
      wordStatus: 'valid',
      body: state.timerEnabled
        ? `¡Lo has clavado en ${usedSec} segundos!`
        : '¡Lo has clavado!',
      showSolveBtn: inv.show,
      solveLabel: inv.label,
      solveCompactLabel: inv.compactLabel,
    });
    if (isPageCurrentlyVisible()) {
      playFanfare();
    }
    launchConfetti();
  }

  renderNumbersOps();
  syncPhaseUI();
  syncUI();
  updateTimerVisual();
}

function undoLast() {
  if (state.phase !== 'playing' || isNumbersRoundFinished()) return;
  clearKbdBuffer();
  clearFeedback();

  if (state.selectedOp !== null) {
    state.selectedOp = null;
    syncUI();
    return;
  }
  if (state.selectedA !== null) {
    state.selectedA = null;
    syncUI();
    return;
  }

  if (state.steps.length === 0) return;
  const lastStep = state.steps[state.steps.length - 1];
  removeStepCascade(lastStep.id);
}

function removeStepCascade(stepId) {
  clearKbdBuffer();
  clearFeedback();

  const { tiles, steps, removedTileIds } = removeStepWithCascade(state.tiles, state.steps, stepId);
  if (removedTileIds.size === 0) return;

  state.tiles = tiles;
  state.steps = steps;

  if (removedTileIds.has(state.selectedA)) {
    state.selectedA = null;
    state.selectedOp = null;
  }

  const stillHasExact = state.tiles.some((t) => t.isDerived && t.value === state.target);
  if (!stillHasExact && state.exactReached) {
    state.exactReached = false;
    updateTimerVisual();
  }

  renderNumbersOps();
  syncUI();
}

function clearCalculationsOnly() {
  if (state.phase !== 'playing' || isNumbersRoundFinished()) return;
  clearKbdBuffer();
  clearFeedback();
  state.steps = [];
  state.tiles = state.tiles.filter((t) => !t.isDerived);
  for (const t of state.tiles) t.used = false;
  state.selectedA = null;
  state.selectedOp = null;
  renderNumbersOps();
  syncUI();
}

function resetCalculations() {
  ensureAudio();
  state.roundToken++;
  clearTimeout(optimalRevealTimeout);
  gameAudio.cancelRoundSounds({ keepResult: false });
  hideExactCelebration();
  hidePresenterVerdict();
  clearKbdBuffer();
  clearFeedback();
  state.numbersAbandoned = false;
  state.numbersFinishedManually = false;
  state.numbersCloseReason = null;
  numbersQuickFinishCapture = null;
  state.exactReached = false;
  state.lettersRevealed = false;
  state.lettersChecking = false;
  state.lettersCloseReason = null;
  state.phase = 'playing';
  state.steps = [];
  state.tiles = state.tiles.filter((t) => !t.isDerived);
  for (const t of state.tiles) t.used = false;
  state.selectedA = null;
  state.selectedOp = null;

  renderNumbersOps();
  // Reiniciar el temporizador automáticamente al reintentar
  if (state.timerEnabled) {
    resetTimer(true);
  }
  syncPhaseUI();
  syncUI();
}

function resetCurrentRound() {
  if (state.discipline === 'letters') {
    resetLettersRound();
  } else {
    resetCalculations();
  }
}

/* ==========================================================================
   UI Synchronization
   ========================================================================== */

function syncUI() {
  const finished = isNumbersRoundFinished();
  const allButtons = document.querySelectorAll('.tile-btn[data-tile-id]');
  for (const btn of allButtons) {
    const id = Number(btn.dataset.tileId);
    const tile = getTile(id);
    if (!tile) continue;
    btn.classList.toggle('is-used', tile.used);
    btn.classList.toggle('is-selected', state.selectedA === id);
    btn.disabled = tile.used || finished;
    btn.setAttribute('aria-pressed', state.selectedA === id ? 'true' : 'false');
  }

  for (const btn of dom.opBtns) {
    const active = btn.dataset.op === state.selectedOp;
    btn.classList.toggle('is-active', active);
    btn.disabled = finished || state.phase === 'dealing';
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  }

  const tileA = state.selectedA !== null ? getTile(state.selectedA) : null;
  const hasSelection = tileA !== null || state.selectedOp !== null;
  const availableCount = state.tiles.filter((t) => !t.used).length;
  const showActiveRow = !finished && state.phase !== 'dealing' && availableCount >= 2;

  dom.numbersActiveRow.hidden = !showActiveRow;
  dom.numbersActiveRow.classList.toggle('has-selection', hasSelection);
  dom.btnActiveCancel.hidden = !hasSelection;

  dom.slotA.textContent = tileA ? String(tileA.value) : (state.steps.length === 0 ? 'Toca una ficha' : '—');
  dom.slotA.classList.toggle('is-empty', !tileA);
  dom.slotA.classList.toggle('is-filled', Boolean(tileA));
  dom.slotA.classList.toggle('is-hint', !tileA && state.steps.length === 0);

  dom.slotOp.textContent = state.selectedOp || '·';
  dom.slotOp.classList.toggle('is-empty', !state.selectedOp);
  dom.slotOp.classList.toggle('is-filled', Boolean(state.selectedOp));
  dom.slotOp.hidden = !tileA && state.steps.length === 0;
  if (state.selectedOp) {
    dom.slotOp.dataset.op = state.selectedOp;
  } else {
    delete dom.slotOp.dataset.op;
  }

  dom.slotB.textContent = '?';
  dom.slotB.classList.add('is-empty');
  dom.slotB.classList.remove('is-filled');
  dom.slotB.hidden = !tileA && state.steps.length === 0;

  dom.clearOpsWrap.hidden = finished || state.phase === 'dealing' || state.steps.length === 0;

  updateBestStatus();
}

function updateBestStatus() {
  if (state.phase === 'welcome' || state.phase === 'live-setup') {
    return;
  }

  if (state.discipline === 'letters') {
    return;
  }

  const bestRes = getBestDerivedNumbersResult(state.tiles, state.target);
  const isFinished = isRoundDefinitivelyFinishedNow();
  const showQuickFinish = canShowNumbersQuickFinish({
    discipline: state.discipline,
    phase: state.phase,
    isFinished,
    exactReached: state.exactReached,
    bestDerived: bestRes,
  });
  dom.numbersFinishWrap.hidden = !showQuickFinish;

  if (!bestRes) {
    dom.numbersBestLeft.classList.remove('is-visible');
    dom.numbersBestRight.classList.remove('is-visible');
    dom.numbersBestLeftVal.textContent = '';
    dom.numbersBestRightVal.textContent = '';
    dom.numbersTargetCapsule.classList.remove('is-exact', 'is-close');
    return;
  }

  const { value: best, diff: bestDiff } = bestRes;
  if (showQuickFinish && dom.btnNumbersFinishLabel) {
    dom.btnNumbersFinishLabel.textContent = `Plantarme con ${best}`;
  }

  dom.numbersTargetCapsule.classList.toggle('is-exact', bestDiff === 0);
  dom.numbersTargetCapsule.classList.toggle('is-close', bestDiff > 0 && bestDiff <= 10);

  if (best < state.target) {
    dom.numbersBestLeftVal.textContent = String(best);
    dom.numbersBestLeft.classList.add('is-visible');
    dom.numbersBestRight.classList.remove('is-visible');
    dom.numbersBestRightVal.textContent = '';
  } else if (best > state.target) {
    dom.numbersBestRightVal.textContent = String(best);
    dom.numbersBestRight.classList.add('is-visible');
    dom.numbersBestLeft.classList.remove('is-visible');
    dom.numbersBestLeftVal.textContent = '';
  } else {
    dom.numbersBestLeft.classList.remove('is-visible');
    dom.numbersBestRight.classList.remove('is-visible');
    dom.numbersBestLeftVal.textContent = '';
    dom.numbersBestRightVal.textContent = '';
  }
}

function showFeedback(msg) {
  dom.exprFeedback.textContent = msg;
  dom.numbersActiveRow.classList.remove('is-error');
  void dom.numbersActiveRow.offsetWidth;
  dom.numbersActiveRow.classList.add('is-error');
  clearTimeout(state.feedbackTimeout);
  state.feedbackTimeout = setTimeout(clearFeedback, 2200);
}

function clearFeedback() {
  dom.exprFeedback.textContent = '';
  dom.numbersActiveRow.classList.remove('is-error');
}

function showToast(msg, variant = 'default') {
  clearTimeout(state.toastTimeout);
  dom.toast.textContent = msg;
  dom.toast.classList.toggle('is-success', variant === 'success');
  showElement(dom.toast);
  state.toastTimeout = setTimeout(() => hideElement(dom.toast), 2800);
}

/* ==========================================================================
   Timer (Unified Linear Bar + Pause Button for Cifras & Letras)
   ========================================================================== */

function updateTimerVisual() {
  const totalSec = getRoundSeconds();
  const isLetters = state.discipline === 'letters';
  const ratio = state.timerEnabled ? Math.max(0, state.timeLeft / totalSec) : 1;

  const lettersResultMode = getLettersResultModeNow();
  const lettersClosedManually = isLetters && state.lettersCloseReason === 'manual';
  const numbersClosedManually = !isLetters && state.numbersCloseReason === 'manual';
  const isFinished = isRoundDefinitivelyFinishedNow();
  const isDealing = state.phase === 'dealing';

  dom.numbersHero.hidden = isFinished;
  dom.numbersTimerFill.style.transform = `scaleX(${ratio})`;
  dom.numbersTimerFill.classList.remove('is-warning', 'is-urgent', 'is-exact', 'is-paused');
  dom.numbersTimerTrack.hidden = !state.timerEnabled || lettersClosedManually || numbersClosedManually;
  dom.btnNumbersPause.hidden = isFinished || lettersResultMode || lettersClosedManually;

  if (dom.btnPauseIconPause) dom.btnPauseIconPause.toggleAttribute('hidden', !state.timerEnabled);
  if (dom.btnPauseIconOptions) dom.btnPauseIconOptions.toggleAttribute('hidden', state.timerEnabled);

  dom.btnNumbersPause.disabled = isFinished || isDealing || (isLetters && state.lettersChecking);
  if (!state.timerEnabled) {
    dom.btnNumbersPause.setAttribute('aria-label', 'Opciones de ronda');
    dom.btnNumbersPause.title = 'Opciones de ronda (Espacio)';
  } else {
    dom.btnNumbersPause.setAttribute(
      'aria-label',
      state.phase === 'paused' ? 'Reanudar partida' : 'Pausar partida'
    );
    dom.btnNumbersPause.title = state.phase === 'paused' ? 'Reanudar (Espacio)' : 'Pausar (Espacio)';
  }

  if (!isLetters && state.exactReached) {
    dom.numbersTimerLabel.textContent = '¡Exacto!';
    dom.numbersTimerFill.style.transform = 'scaleX(1)';
    dom.numbersTimerFill.classList.add('is-exact');
  } else if (!isLetters && (state.numbersCloseReason === 'manual' || state.numbersFinishedManually || state.numbersAbandoned)) {
    dom.numbersTimerLabel.textContent = 'Ronda finalizada';
    dom.numbersTimerFill.classList.add('is-paused');
  } else if (!state.timerEnabled) {
    dom.numbersTimerLabel.textContent = 'Sin tiempo';
  } else if (state.phase === 'paused') {
    dom.numbersTimerLabel.textContent = `Pausa · ${state.timeLeft}s`;
    dom.numbersTimerFill.classList.add('is-paused');
  } else {
    dom.numbersTimerLabel.textContent = `${state.timeLeft}s`;
    const urgentAt = isLetters ? 5 : 10;
    const warningAt = isLetters ? 10 : 18;
    if (state.timeLeft <= urgentAt && state.timeLeft > 0) {
      dom.numbersTimerFill.classList.add('is-urgent');
    } else if (state.timeLeft <= warningAt && state.timeLeft > urgentAt) {
      dom.numbersTimerFill.classList.add('is-warning');
    } else if (state.timeLeft === 0) {
      dom.numbersTimerFill.classList.add('is-paused');
    }
  }
}

function celebrateOptimalApproximationOnTimeUp({ reason = 'timeout', playAudio = true } = {}) {
  if (state.discipline !== 'numbers' || state.exactReached) return;
  const baseNumbers = state.tiles.filter((t) => !t.isDerived).map((t) => t.value);
  if (baseNumbers.length === 0) return;

  const sol = numbersSolutionCache.getOrSolve(baseNumbers, state.target);
  const userBestRes = getBestDerivedNumbersResult(state.tiles, state.target);
  const inv = getNumbersSolverInvitation({
    target: state.target,
    playerExact: false,
    solverExact: sol.exact,
    solverExhaustive: sol.exhaustive,
  });

  if (!userBestRes) {
    showPresenterVerdict({
      presenter: 'numbers',
      variant: 'info',
      title: `Objetivo ${state.target}`,
      body:
        reason === 'manual'
          ? 'Ronda finalizada sin operaciones.'
          : 'Se acabó el tiempo sin operaciones.',
      showSolveBtn: inv.show,
      solveLabel: inv.label,
      solveCompactLabel: inv.compactLabel,
    });
    return;
  }

  const { value: userBest, diff: userBestDiff } = userBestRes;

  if (!sol.exact && sol.exhaustive && userBestDiff === sol.diff) {
    // El resultado y el acceso a la solución no dependen del retardo de la celebración.
    showPresenterVerdict({
      presenter: 'numbers',
      variant: 'celebrate',
      verdictNumber: userBest,
      verdictMeta: `Objetivo ${state.target}`,
      body: `¡Aproximación óptima! Te has quedado a ${userBestDiff}.`,
      showSolveBtn: inv.show,
      solveLabel: inv.label,
      solveCompactLabel: inv.compactLabel,
    });
    clearTimeout(optimalRevealTimeout);
    if (!playAudio) return;
    const token = state.roundToken;
    optimalRevealTimeout = setTimeout(() => {
      if (token !== state.roundToken || state.phase !== 'playing' || !isPageCurrentlyVisible()) return;
      playFanfare();
      launchConfetti();
    }, 450);
    return;
  }

  showPresenterVerdict({
    presenter: 'numbers',
    variant: 'info',
    verdictNumber: userBest,
    verdictMeta: `Objetivo ${state.target}`,
    body: `¡Te has quedado a ${userBestDiff}!`,
    showSolveBtn: inv.show,
    solveLabel: inv.label,
    solveCompactLabel: inv.compactLabel,
  });
}

function clearSubTickTimeouts() {
  for (const id of state.subTickTimeouts) clearTimeout(id);
  state.subTickTimeouts = [];
}

function stopTimer() {
  clearTimeout(state.timerInterval);
  clearInterval(state.timerInterval);
  clearSubTickTimeouts();
  state.timerInterval = null;
  state.remainingMs = state.clock.pause(performance.now());
  state.timeLeft = state.remainingMs <= 0 ? 0 : Math.ceil(state.remainingMs / 1000);
  state.timerRunning = false;
  updateTimerVisual();
}

function finalizeRoundOnTimeUp({ playAudio = true } = {}) {
  if (!state.clock.consumeEndOnce()) return;
  clearTimeout(state.timerInterval);
  clearInterval(state.timerInterval);
  clearSubTickTimeouts();
  gameAudio.cancelRoundSounds({ keepResult: false });
  state.timerInterval = null;
  state.timerRunning = false;
  state.remainingMs = 0;
  state.timeLeft = 0;
  updateTimerVisual();

  const shouldEmitAudio = playAudio && isPageCurrentlyVisible();

  if (shouldEmitAudio && state.discipline !== 'letters') {
    playTimeUp();
  }

  if (state.discipline === 'letters') {
    // Descartar cualquier previsualización en curso antes de evaluar y blindar pointerup tardío
    state.lettersCloseReason = 'timeout';
    lettersFinishGuard.reset();
    submitPressFromPointer = false;
    cancelLetterGesture({ suppressClick: true, fromTimeUp: true });
    state.letterUndoDraft = null;
    syncPhaseUI();
    syncLettersUI();
    evaluateClosedLettersRound({ reason: 'timeout', playAudio: shouldEmitAudio });
  } else if (state.discipline === 'numbers' && !state.exactReached) {
    state.numbersCloseReason = 'timeout';
    state.lettersResultGuardUntil = performance.now() + 360;
    renderNumbersOps();
    celebrateOptimalApproximationOnTimeUp({ reason: 'timeout', playAudio: shouldEmitAudio });
    syncPhaseUI();
    syncUI();
  }
}

function isClockExpiredNow() {
  if (!state.timerEnabled || state.phase !== 'playing') return false;
  if (!state.clock.isExpired(performance.now())) return false;
  finalizeRoundOnTimeUp({ playAudio: false });
  return true;
}

function scheduleCountdownTicksForSecond(sec) {
  clearSubTickTimeouts();
  if (sec <= 2) {
    playTick(sec, null, false, true);
    [
      { ms: 250, tic: false },
      { ms: 500, tic: true },
      { ms: 750, tic: false },
    ].forEach(({ ms, tic }) => {
      const id = setTimeout(() => {
        if (!state.timerRunning) return;
        playTick(sec, null, false, tic);
      }, ms);
      state.subTickTimeouts.push(id);
    });
  } else if (sec <= 6) {
    playTick(sec, null, false, true);
    const id = setTimeout(() => {
      if (!state.timerRunning) return;
      playTick(sec, null, false, false);
    }, 500);
    state.subTickTimeouts.push(id);
  } else {
    playTick(sec);
  }
}

function syncClockAndSchedule({ allowTickAudio = true } = {}) {
  if (!state.timerRunning) return;
  const prevSec = state.timeLeft;
  const snap = state.clock.sync(performance.now());
  state.remainingMs = snap.remainingMs;
  state.timeLeft = snap.displaySeconds;
  updateTimerVisual();

  if (snap.expired) {
    finalizeRoundOnTimeUp({ playAudio: allowTickAudio });
    return;
  }

  if (state.discipline === 'letters') {
    syncLettersUI();
  } else {
    syncUI();
  }

  if (allowTickAudio && state.timeLeft !== prevSec && state.timeLeft <= 10 && state.timeLeft > 0) {
    scheduleCountdownTicksForSecond(state.timeLeft);
  }

  clearTimeout(state.timerInterval);
  state.timerInterval = setTimeout(() => {
    syncClockAndSchedule({ allowTickAudio: true });
  }, snap.msToNextTick);
}

function startTimer() {
  if (
    !canStartRoundTimer({
      timerEnabled: state.timerEnabled,
      phase: state.phase,
      isFinished: isRoundDefinitivelyFinishedNow(),
    })
  ) {
    return;
  }
  if (
    typeof document !== 'undefined' &&
    document.visibilityState === 'visible' &&
    visibilityLifecycle.isHidden()
  ) {
    visibilityLifecycle.reset();
  }
  if (!state.clock.start(performance.now())) return;
  clearTimeout(state.timerInterval);
  clearInterval(state.timerInterval);
  clearSubTickTimeouts();
  state.timerRunning = true;
  gameAudio.notifyRoundStateChanged();
  const snap = state.clock.sync(performance.now());
  state.remainingMs = snap.remainingMs;
  state.timeLeft = snap.displaySeconds;
  updateTimerVisual();

  state.timerInterval = setTimeout(() => {
    syncClockAndSchedule({ allowTickAudio: true });
  }, snap.msToNextTick);
}

function resetTimer(autoStart) {
  clearTimeout(state.timerInterval);
  clearInterval(state.timerInterval);
  clearSubTickTimeouts();
  state.timerInterval = null;
  state.timerRunning = false;
  const sec = getRoundSeconds();
  state.clock.reset(sec);
  state.remainingMs = sec * 1000;
  state.timeLeft = sec;
  updateTimerVisual();
  if (autoStart && state.timerEnabled && state.phase === 'playing') {
    startTimer();
  }
}

/* ==========================================================================
   Session Switching (Discipline: Cifras/Letras × Mode: Practicar/En directo)
   ========================================================================== */

function sessionKey(discipline = state.discipline, mode = state.mode) {
  return `${discipline}:${mode}`;
}

function captureSession(discipline, mode) {
  let savedPhase = state.phase;
  const totalSec = discipline === 'letters' ? LETTERS_SECONDS : NUMBERS_SECONDS;
  if (mode === 'solo') {
    if (savedPhase === 'countdown') {
      const hasProgress =
        discipline === 'letters'
          ? state.foundWords.length > 0 || state.timeLeft < totalSec
          : state.steps.length > 0 || state.timeLeft < totalSec;
      savedPhase = hasProgress ? 'paused' : 'welcome';
    } else if (
      savedPhase === 'playing' &&
      !state.exactReached &&
      !state.numbersCloseReason &&
      !state.numbersFinishedManually &&
      !state.numbersAbandoned &&
      !state.lettersCloseReason &&
      !state.lettersRevealed &&
      state.timeLeft > 0
    ) {
      savedPhase = 'paused';
    }
  }
  return {
    discipline,
    phase: savedPhase,
    target: state.target,
    tiles: state.tiles.map((t) => ({ ...t })),
    steps: state.steps.map((s) => ({ ...s })),
    selectedA: state.selectedA,
    selectedOp: state.selectedOp,
    nextTileId: state.nextTileId,
    nextStepId: state.nextStepId,
    exactReached: state.exactReached,
    numbersAbandoned: state.numbersAbandoned,
    numbersFinishedManually: state.numbersFinishedManually,
    numbersCloseReason: state.numbersCloseReason,
    letterTiles: state.letterTiles.map((t) => ({ ...t })),
    wordSlots: state.wordSlots.map((s) => ({ ...s })),
    foundWords: state.foundWords.map((w) => ({ ...w })),
    lockedWord: state.lockedWord,
    unverifiedWords: discipline === 'letters' ? [...state.unverifiedWords] : [],
    rejectedWord: state.rejectedWord ? { ...state.rejectedWord } : null,
    lettersRevealed: state.lettersRevealed,
    lettersCloseReason: state.lettersCloseReason,
    lettersChecking: state.lettersChecking,
    lastVerdict: state.lastVerdict
      ? {
          ...state.lastVerdict,
          retryAction: state.lastVerdict.retryAction
            ? { ...state.lastVerdict.retryAction }
            : null,
        }
      : null,
    accentArmed: false,
    timeLeft: state.timeLeft,
    remainingMs: state.remainingMs,
    timerEnabled: state.timerEnabled,
    liveValidateWords: state.liveValidateWords,
    requireAccents: state.requireAccents,
    largeCount: state.largeCount,
    vowelCount: state.vowelCount,
    infiniteTime: state.infiniteTime,
    askVowelsEachRound: state.askVowelsEachRound,
    capturedAtWallMs:
      mode === 'live' && savedPhase === 'playing' ? Date.now() : null,
    hasActiveLiveRound: state.hasActiveLiveRound,
    hasActiveLiveLetters: state.hasActiveLiveLetters,
    liveDraft: cloneLiveNumbersDraft(state.liveDraft),
  };
}

function restoreSession(snap) {
  clearKbdBuffer();
  clearFeedback();
  clearWordFeedback();
  stopTimer();

  state.phase = snap.phase;
  state.target = snap.target;
  state.tiles = snap.tiles.map((t) => ({ ...t }));
  state.steps = snap.steps.map((s) => ({ ...s }));
  state.selectedA = snap.selectedA;
  state.selectedOp = snap.selectedOp;
  state.nextTileId = snap.nextTileId;
  state.nextStepId = snap.nextStepId;
  state.exactReached = snap.exactReached;
  state.numbersAbandoned = Boolean(snap.numbersAbandoned);
  state.numbersFinishedManually = Boolean(snap.numbersFinishedManually);
  state.numbersCloseReason = snap.numbersCloseReason || null;
  numbersQuickFinishCapture = null;
  state.letterTiles = (snap.letterTiles || []).map((t) => ({ ...t }));
  state.wordSlots = (snap.wordSlots || []).map((s) => ({ ...s }));
  state.letterUndoDraft = null;
  state.foundWords = (snap.foundWords || []).map((w) => ({ ...w }));
  state.lockedWord = snap.lockedWord || '';
  state.unverifiedWords = new Set(snap.unverifiedWords || []);
  state.rejectedWord = snap.rejectedWord ? { ...snap.rejectedWord } : null;
  state.lettersRevealed = Boolean(snap.lettersRevealed);
  state.lettersCloseReason = snap.lettersCloseReason || null;
  state.lettersChecking = false;
  state.pendingWordSubmissions = [];
  lettersFinishGuard.reset();
  submitPressFromPointer = false;
  state.wasLettersResultMode = false;
  state.lettersResultGuardUntil = 0;
  state.accentArmed = false;
  state.roundToken++;
  const fallbackRules = resolveEffectiveRoundRules(state.prefs, state.mode);
  state.timerEnabled =
    typeof snap.timerEnabled === 'boolean' ? snap.timerEnabled : fallbackRules.timerEnabled;
  state.liveValidateWords =
    typeof snap.liveValidateWords === 'boolean'
      ? snap.liveValidateWords
      : fallbackRules.liveValidateWords;
  state.requireAccents =
    typeof snap.requireAccents === 'boolean' ? snap.requireAccents : fallbackRules.requireAccents;
  state.largeCount = snap.largeCount ?? fallbackRules.largeCount;
  state.vowelCount = snap.vowelCount ?? fallbackRules.vowelCount;
  state.infiniteTime = snap.infiniteTime ?? fallbackRules.infiniteTime;
  state.askVowelsEachRound = snap.askVowelsEachRound ?? fallbackRules.askVowelsEachRound;
  state.timeLeft = snap.timeLeft;
  state.remainingMs =
    typeof snap.remainingMs === 'number' ? snap.remainingMs : snap.timeLeft * 1000;
  state.clock.setRemainingMs(state.remainingMs);
  state.hasActiveLiveRound = snap.hasActiveLiveRound;
  state.hasActiveLiveLetters = snap.hasActiveLiveLetters;
  if (snap.liveDraft) {
    state.liveDraft = cloneLiveNumbersDraft(snap.liveDraft);
  }

  if (state.discipline === 'letters') {
    renderLetterTiles();
    renderWordSlots();
    renderFoundWords();
    syncPhaseUI();
    syncLettersUI();
  } else {
    dom.numbersTargetVal.textContent = state.target ? String(state.target) : '---';

    dom.baseTiles.innerHTML = '';
    for (const tile of state.tiles.filter((t) => !t.isDerived)) {
      dom.baseTiles.appendChild(createTileButton(tile));
    }

    renderNumbersOps();
    syncPhaseUI();
    syncUI();
  }
  updateTimerVisual();

  // A3: Reconstruir tarjeta de veredicto sin efectos secundarios (sin confeti, sonido ni recálculo)
  if (snap.lastVerdict && !snap.lettersChecking) {
    const v = snap.lastVerdict;
    let onRetry = null;
    if (v.retryAction?.kind === 'deferred' && v.retryAction.word) {
      const retryWord = v.retryAction.word;
      onRetry = () => evaluateDeferredWord(retryWord, { playAudio: false });
    } else if (v.retryAction?.kind === 'timeup') {
      const retryReason = v.retryAction.reason || 'timeout';
      onRetry = () => announceLettersMaxOnTimeUp({ playFailAudio: false, reason: retryReason });
    }
    showPresenterVerdict({
      ...v,
      onRetry,
    });
  } else if (
    state.discipline === 'letters' &&
    snap.lettersChecking &&
    (state.lettersCloseReason || state.timeLeft === 0)
  ) {
    // Si salió mientras comprobaba el diccionario al cierre, reanudar en silencio
    if (!state.liveValidateWords && state.lockedWord) {
      evaluateDeferredWord(state.lockedWord, { playAudio: false });
    } else {
      evaluateClosedLettersRound({ reason: state.lettersCloseReason || 'timeout', playAudio: false });
    }
  } else {
    hidePresenterVerdict();
  }

  if (state.discipline === 'letters' && !isLettersRoundClosedNow()) {
    resumeSubmittedWords();
  }

  // En Directo, una ronda activa ('playing' no cerrada) debe descontar el tiempo fuera y seguir corriendo
  if (
    state.mode === 'live' &&
    state.phase === 'playing' &&
    state.timerEnabled &&
    !isRoundDefinitivelyFinishedNow()
  ) {
    const elapsedWallMs =
      typeof snap.capturedAtWallMs === 'number'
        ? Math.max(0, Date.now() - snap.capturedAtWallMs)
        : 0;
    const nextRemMs = Math.max(0, state.remainingMs - elapsedWallMs);
    if (nextRemMs <= 0) {
      state.clock.reset(1);
      finalizeRoundOnTimeUp({ playAudio: false });
    } else {
      state.remainingMs = nextRemMs;
      state.timeLeft = Math.ceil(nextRemMs / 1000);
      state.clock.setRemainingMs(nextRemMs);
      startTimer();
    }
  }
}

function goHome() {
  if (state.phase === 'welcome') return;
  cancelLetterGesture({ suppressClick: false });
  state.roundToken++;
  preDealContext = null;
  clearTimeout(optimalRevealTimeout);
  cancelCountdown();
  stopTimer();
  hideCapicuaPeek();
  if (dom.vowelPromptWrapper) dom.vowelPromptWrapper.classList.remove('is-open');
  // captureSession decide si corresponde pausar. Un cierre en comprobación sigue cerrado.
  if (state.phase !== 'vowel-pick') {
    sessions[sessionKey(state.discipline, state.mode)] = captureSession(state.discipline, state.mode);
  }
  hidePresenterVerdict();
  dom.liveWrapper.classList.remove('is-open');
  dom.lettersLiveWrapper.classList.remove('is-open');
  state.phase = 'welcome';
  syncPhaseUI();
}

function switchContext(nextDiscipline, nextMode, { autoStartIfFresh = false } = {}) {
  const wasWelcome = state.phase === 'welcome';
  if (state.discipline === nextDiscipline && state.mode === nextMode && !wasWelcome) return;

  cancelLetterGesture({ suppressClick: false });
  state.roundToken++;
  preDealContext = null;
  clearTimeout(optimalRevealTimeout);
  cancelCountdown();
  stopTimer();
  hideCapicuaPeek();
  if (dom.vowelPromptWrapper) dom.vowelPromptWrapper.classList.remove('is-open');
  if (!wasWelcome && state.phase !== 'vowel-pick') {
    const prevKey = sessionKey(state.discipline, state.mode);
    const prevSnap = captureSession(state.discipline, state.mode);
    if (state.mode === 'live' && isLiveRoundClosed(prevSnap)) {
      // Ronda cerrada en Directo: no conservarla para evitar rellenar formularios viejos al volver
      sessions[prevKey] = null;
      if (state.discipline === 'letters') state.hasActiveLiveLetters = false;
      else state.hasActiveLiveRound = false;
    } else {
      sessions[prevKey] = prevSnap;
    }
  }
  hidePresenterVerdict();

  state.discipline = nextDiscipline;
  state.mode = nextMode;
  applyPrefsToNewRound({ mode: nextMode });
  document.documentElement.dataset.discipline = nextDiscipline;
  syncModeToggleUI();

  // Update top discipline segmented control
  dom.dockPill.dataset.discipline = nextDiscipline;
  dom.dockNumbers.classList.toggle('is-active', nextDiscipline === 'numbers');
  dom.dockNumbers.setAttribute('aria-selected', String(nextDiscipline === 'numbers'));
  dom.dockLetters.classList.toggle('is-active', nextDiscipline === 'letters');
  dom.dockLetters.setAttribute('aria-selected', String(nextDiscipline === 'letters'));
  if (nextDiscipline === 'letters') {
    ensureLettersDictionary();
  }

  // Close both live setup panels before deciding which one opens
  dom.liveWrapper.classList.remove('is-open');
  dom.lettersLiveWrapper.classList.remove('is-open');

  const nextKey = sessionKey(nextDiscipline, nextMode);
  const saved = sessions[nextKey];

  if (nextMode === 'live') {
    const action = decideLiveEntryAction(saved);
    if (action === 'restore-round') {
      restoreSession(saved);
    } else if (action === 'restore-draft') {
      openLiveSetup(true, { clearForm: false });
    } else {
      sessions[nextKey] = null;
      if (nextDiscipline === 'letters') state.hasActiveLiveLetters = false;
      else state.hasActiveLiveRound = false;
      openLiveSetup(true, { clearForm: true });
    }
  } else {
    if (saved && saved.phase !== 'welcome' && saved.phase !== 'dealing' && saved.phase !== 'vowel-pick') {
      restoreSession(saved);
    } else if (autoStartIfFresh) {
      if (state.phase === 'dealing') state.phase = 'welcome';
      startReadyCountdown();
    } else if (nextDiscipline === 'letters') {
      prepareWelcomeLettersBoard();
    } else {
      prepareWelcomeBoard();
    }
  }
}

function setMode(mode) {
  switchContext(state.discipline, mode, { autoStartIfFresh: mode === 'solo' });
}

function setDiscipline(discipline) {
  switchContext(discipline, state.mode, { autoStartIfFresh: state.mode === 'solo' });
}

function resetLettersLiveForm() {
  lettersLiveComposing = false;
  dom.lettersLiveInput.value = '';
  dom.lettersLiveInput.classList.remove('is-invalid');
  dom.lettersLiveError.textContent = '';
  renderLettersLivePreview();
}

function resetNumbersLiveForm() {
  clearLiveKeyBuffer();
  state.liveDraft = createLiveNumbersDraft();
  renderLiveNumbersWizard();
}

function hydrateLiveDraftFromActiveBoard() {
  const baseTiles = state.tiles.filter((t) => !t.isDerived).map((t) => t.value);
  if (baseTiles.length === 6 && state.target >= 101 && state.target <= 999) {
    state.liveDraft = {
      step: 1,
      tiles: baseTiles.slice(0, 6),
      editingSlot: null,
      returnToStep2OnReplace: true,
      targetDigits: String(state.target),
      clearedTilesBackup: null,
    };
  }
}

function openLiveSetup(open, { clearForm = false, fromActiveEdit = false } = {}) {
  const isLetters = state.discipline === 'letters';
  const wrapper = isLetters ? dom.lettersLiveWrapper : dom.liveWrapper;
  dom.liveWrapper.classList.toggle('is-open', !isLetters && open);
  dom.lettersLiveWrapper.classList.toggle('is-open', isLetters && open);

  if (open) {
    state.roundToken++;
    stopTimer();
    hidePresenterVerdict();
    hideCapicuaPeek();
    clearFeedback();
    clearWordFeedback();
    clearLiveKeyBuffer();
    state.phase = 'live-setup';

    if (isLetters) {
      if (clearForm) {
        resetLettersLiveForm();
      } else {
        dom.lettersLiveError.textContent = '';
        dom.lettersLiveInput.classList.remove('is-invalid');
        renderLettersLivePreview();
      }
    } else {
      if (clearForm) {
        resetNumbersLiveForm();
      } else {
        if (fromActiveEdit) {
          hydrateLiveDraftFromActiveBoard();
        }
        renderLiveNumbersWizard();
      }
    }

    syncPhaseUI();
    if (isLetters) {
      syncLettersUI();
      // Foco síncrono dentro del gesto de cambio para abrir teclado en iOS Safari y capturar la 1.ª letra
      dom.lettersLiveInput.focus({ preventScroll: true });
    } else {
      syncUI();
      // En Cifras en directo NO enfocamos ningún <input> de texto para evitar la píldora «Autorrellenar» en iOS.
      // Si el foco previo estaba en un input, soltamos foco limpiamente.
      if (document.activeElement && document.activeElement.tagName === 'INPUT') {
        document.activeElement.blur();
      }
    }
  } else if (state.mode === 'live') {
    wrapper.classList.remove('is-open');
    state.phase = 'playing';
    syncPhaseUI();
  }
}

function sanitizeLiveLetters(raw) {
  return stripAccents(String(raw ?? '').normalize('NFC'))
    .toUpperCase()
    .replace(/[^A-ZÑ]/g, '')
    .slice(0, 10);
}

function renderLettersLivePreview() {
  const clean = sanitizeLiveLetters(dom.lettersLiveInput.value);
  dom.lettersLiveCount.textContent = `${clean.length} / 10`;
  dom.lettersLivePreview.innerHTML = '';
  for (let i = 0; i < 10; i++) {
    const span = document.createElement('span');
    span.className = 'letters-live-slot' + (clean[i] ? ' is-filled' : '');
    span.textContent = clean[i] || '·';
    dom.lettersLivePreview.appendChild(span);
  }
}

let lettersLiveComposing = false;

function isLiveLettersSetupActive() {
  return state.discipline === 'letters' && state.mode === 'live' && state.phase === 'live-setup';
}

function launchLiveLettersFromClean(clean) {
  if (!isLiveLettersSetupActive()) return;
  dom.lettersLiveInput.classList.remove('is-invalid');
  dom.lettersLiveError.textContent = '';
  applyPrefsToNewRound({ mode: 'live' });
  state.hasActiveLiveLetters = true;
  ensureAudio();
  ensureLettersDictionary();
  dom.lettersLiveWrapper.classList.remove('is-open');
  scrollToTopSmooth();
  loadLettersBoard(clean.split(''), { phase: 'playing', startTimer: state.timerEnabled });
  checkViableLettersRack();
}

function handleLettersLiveSubmit(e) {
  e.preventDefault();
  if (!isLiveLettersSetupActive() || lettersLiveComposing) return;
  dom.lettersLiveError.textContent = '';
  const clean = sanitizeLiveLetters(dom.lettersLiveInput.value).slice(0, 10);
  if (clean.length !== 10) {
    dom.lettersLiveError.textContent = 'Introduce exactamente 10 letras (A–Z o Ñ).';
    dom.lettersLiveInput.classList.add('is-invalid');
    return;
  }
  dom.lettersLiveInput.blur();
  launchLiveLettersFromClean(clean);
}

function clearLiveKeyBuffer() {
  clearTimeout(state.liveKeyTimeout);
  state.liveKeyTimeout = null;
  state.liveKeyBuffer = '';
}

function renderLiveNumbersWizard() {
  const d = state.liveDraft;
  const isStep1 = d.step === 1;
  dom.liveStep1.hidden = !isStep1;
  dom.liveStep1.toggleAttribute('inert', !isStep1);
  dom.liveStep2.hidden = isStep1;
  dom.liveStep2.toggleAttribute('inert', isStep1);

  const filled = getLiveDraftFilledCount(d);
  const activeSlot = getLiveDraftActiveSlot(d);
  dom.liveTilesCount.textContent = `${filled} de 6`;

  // Botón «Volver al objetivo ›» solo visible cuando ya hay 6 fichas válidas en el paso 1
  dom.btnLiveReturnTarget.hidden = !(isStep1 && filled === 6);

  // 6 casillas-botón en orden de dictado
  dom.liveSlotBtns.forEach((btn, idx) => {
    const val = d.tiles[idx];
    const isFilled = val !== null;
    const isEditing = d.editingSlot === idx;
    const isNext = !isFilled && d.editingSlot === null && activeSlot === idx;
    btn.textContent = isFilled ? String(val) : '·';
    btn.classList.toggle('is-filled', isFilled);
    btn.classList.toggle('is-next', isNext);
    btn.classList.toggle('is-editing', isEditing);
    btn.setAttribute('aria-pressed', String(isEditing));
    btn.setAttribute(
      'aria-label',
      isEditing
        ? `Sustituyendo ficha ${idx + 1} (${val}). Toca de nuevo para cancelar`
        : isFilled
          ? `Ficha ${idx + 1}: ${val}. Toca para corregir`
          : `Ficha ${idx + 1} vacía`
    );
  });

  // Aviso discreto al sustituir una ficha concreta
  if (d.editingSlot !== null) {
    const curVal = d.tiles[d.editingSlot];
    dom.liveEditHint.textContent = `Cambiando ficha ${d.editingSlot + 1} (${curVal}) — elige valor o tócala para cancelar`;
    dom.liveEditHint.classList.add('is-active');
  } else {
    dom.liveEditHint.textContent = '';
    dom.liveEditHint.classList.remove('is-active');
  }

  // Disponibilidad del mazo en los 14 botones (descontando provisionalmente la ficha editada)
  const remaining = getLiveDraftRemainingDeck(d);
  const canPickAny = activeSlot !== -1;
  for (const chip of dom.quickChips.querySelectorAll('.quick-chip')) {
    const val = Number(chip.dataset.val);
    const exhausted = (remaining[val] ?? 0) <= 0;
    chip.disabled = exhausted || !canPickAny;
    chip.classList.toggle('is-exhausted', exhausted);
  }

  // Controles de borrado y vaciado
  dom.btnLiveBackspaceTile.disabled = filled === 0;
  dom.btnLiveClear.disabled = filled === 0;
  dom.btnLiveClear.hidden = Boolean(d.clearedTilesBackup && filled === 0);
  dom.btnLiveUndoClear.hidden = !(d.clearedTilesBackup && filled === 0);

  // Paso 2: resumen de fichas, 3 dígitos del objetivo, error y Empezar
  dom.liveTilesSummary.textContent = d.tiles.filter((v) => v !== null).join(' · ');

  const targetStatus = getLiveTargetStatus(d);
  dom.liveTargetDigitEls.forEach((el, idx) => {
    const ch = d.targetDigits[idx];
    el.textContent = ch ?? '·';
    el.classList.toggle('is-empty', ch === undefined);
    el.classList.toggle('is-filled', ch !== undefined);
    el.classList.toggle('is-invalid', targetStatus.invalid);
  });
  dom.liveTargetDisplay.classList.toggle('is-invalid', targetStatus.invalid);
  dom.liveError.textContent = targetStatus.error;

  const backBtn = dom.liveNumpad.querySelector('[data-action="back"]');
  if (backBtn) backBtn.disabled = d.targetDigits.length === 0;

  dom.btnLiveStart.disabled = !(filled === 6 && targetStatus.ready);
}

function handleQuickChip(value) {
  clearLiveKeyBuffer();
  const res = applyLiveTilePick(state.liveDraft, value);
  if (!res.ok) return;
  state.liveDraft = res.draft;
  renderLiveNumbersWizard();
}

function handleLiveTileBackspace() {
  clearLiveKeyBuffer();
  state.liveDraft = applyLiveTileBackspace(state.liveDraft);
  renderLiveNumbersWizard();
}

function handleLiveTilesClear() {
  clearLiveKeyBuffer();
  state.liveDraft = applyLiveTilesClear(state.liveDraft);
  renderLiveNumbersWizard();
}

function handleLiveTilesUndoClear() {
  clearLiveKeyBuffer();
  state.liveDraft = applyLiveTilesUndoClear(state.liveDraft);
  renderLiveNumbersWizard();
}

function handleLiveSlotClick(idx) {
  clearLiveKeyBuffer();
  state.liveDraft = toggleLiveSlotEdit(state.liveDraft, idx);
  renderLiveNumbersWizard();
}

function handleLiveEditTiles() {
  clearLiveKeyBuffer();
  state.liveDraft = goToEditLiveTiles(state.liveDraft);
  renderLiveNumbersWizard();
}

function handleLiveReturnToTarget() {
  if (getLiveDraftFilledCount(state.liveDraft) !== 6) return;
  clearLiveKeyBuffer();
  state.liveDraft = {
    ...cloneLiveNumbersDraft(state.liveDraft),
    step: 2,
    editingSlot: null,
    returnToStep2OnReplace: false,
  };
  renderLiveNumbersWizard();
}

function handleLiveTargetDigit(digit) {
  state.liveDraft = applyTargetDigit(state.liveDraft, digit);
  renderLiveNumbersWizard();
}

function handleLiveTargetBackspace() {
  state.liveDraft = applyTargetBackspace(state.liveDraft);
  renderLiveNumbersWizard();
}

function handleLiveStart() {
  if (state.phase !== 'live-setup' || state.discipline !== 'numbers') return;
  const d = state.liveDraft;
  const validation = validateLiveNumbersInput(
    d.tiles.map((v) => (v === null ? '' : String(v))),
    d.targetDigits
  );
  if (!validation.valid) {
    dom.liveError.textContent = validation.errorMessage;
    return;
  }

  clearLiveKeyBuffer();
  applyPrefsToNewRound({ mode: 'live' });
  state.hasActiveLiveRound = true;
  ensureAudio();
  dom.liveWrapper.classList.remove('is-open');
  loadBoard(validation.target, validation.nums, { phase: 'playing', startTimer: state.timerEnabled });
  triggerCapicuaPeek(validation.target);
}

function commitLiveKeyBuffer() {
  const buf = state.liveKeyBuffer;
  clearLiveKeyBuffer();
  if (!buf) return;
  const val = Number(buf);
  const res = applyLiveTilePick(state.liveDraft, val);
  if (res.ok) {
    state.liveDraft = res.draft;
    renderLiveNumbersWizard();
  }
}

function handleLiveSetupKeydown(e) {
  if (state.discipline !== 'numbers' || state.mode !== 'live' || state.phase !== 'live-setup') {
    return false;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return false;

  const key = e.key;
  if (state.liveDraft.step === 1) {
    if (/^[0-9]$/.test(key)) {
      e.preventDefault();
      const nextBuf = state.liveKeyBuffer + key;
      const officialStrs = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '25', '50', '75', '100'];
      const isPrefixOfLonger = (s) => officialStrs.some((o) => o.length > s.length && o.startsWith(s));
      const isExact = (s) => officialStrs.includes(s);

      if (isExact(nextBuf) || isPrefixOfLonger(nextBuf)) {
        state.liveKeyBuffer = nextBuf;
        clearTimeout(state.liveKeyTimeout);
        if (isExact(nextBuf) && !isPrefixOfLonger(nextBuf)) {
          commitLiveKeyBuffer();
        } else {
          state.liveKeyTimeout = setTimeout(commitLiveKeyBuffer, 550);
        }
      } else {
        // El nuevo dígito no extiende el buffer previo -> confirmar el previo y procesar el nuevo
        commitLiveKeyBuffer();
        if (state.liveDraft.step === 1) {
          if (isExact(key) && !isPrefixOfLonger(key)) {
            const res = applyLiveTilePick(state.liveDraft, Number(key));
            if (res.ok) {
              state.liveDraft = res.draft;
              renderLiveNumbersWizard();
            }
          } else if (isPrefixOfLonger(key)) {
            state.liveKeyBuffer = key;
            state.liveKeyTimeout = setTimeout(commitLiveKeyBuffer, 550);
          }
        } else if (state.liveDraft.step === 2) {
          // B1: Confirmar la sexta ficha avanzó al objetivo -> reenviar este dígito una sola vez
          handleLiveTargetDigit(key);
        }
      }
      return true;
    }
    if (key === 'Enter' || key === ' ' || key === ',') {
      if (state.liveKeyBuffer) {
        e.preventDefault();
        commitLiveKeyBuffer();
        return true;
      }
      return false;
    }
    if (key === 'Backspace') {
      e.preventDefault();
      if (state.liveKeyBuffer) {
        state.liveKeyBuffer = state.liveKeyBuffer.slice(0, -1);
        if (!state.liveKeyBuffer) clearLiveKeyBuffer();
      } else {
        handleLiveTileBackspace();
      }
      return true;
    }
    if (key === 'Escape' && state.liveDraft.editingSlot !== null) {
      e.preventDefault();
      state.liveDraft = toggleLiveSlotEdit(state.liveDraft, state.liveDraft.editingSlot);
      renderLiveNumbersWizard();
      return true;
    }
    return false;
  }

  // Paso 2 (objetivo)
  if (/^[0-9]$/.test(key)) {
    e.preventDefault();
    handleLiveTargetDigit(key);
    return true;
  }
  if (key === 'Backspace') {
    e.preventDefault();
    handleLiveTargetBackspace();
    return true;
  }
  if (key === 'Enter') {
    e.preventDefault();
    handleLiveStart();
    return true;
  }
  return false;
}

function handleLiveSetupPaste(e) {
  if (state.discipline !== 'numbers' || state.mode !== 'live' || state.phase !== 'live-setup') return;
  if (document.querySelector('dialog[open]')) return;
  const text = e.clipboardData?.getData('text') || '';
  if (!text) return;
  e.preventDefault();

  if (state.liveDraft.step === 1) {
    const tokens = text.match(/\d+/g) || [];
    for (const tok of tokens) {
      if (state.liveDraft.step !== 1) break;
      const res = applyLiveTilePick(state.liveDraft, Number(tok));
      if (res.ok) state.liveDraft = res.draft;
    }
    renderLiveNumbersWizard();
  } else {
    const digits = text.replace(/\D/g, '').slice(0, 3);
    for (const ch of digits) {
      state.liveDraft = applyTargetDigit(state.liveDraft, ch);
    }
    renderLiveNumbersWizard();
  }
}

/* ==========================================================================
   Solver Modal
   ========================================================================== */

async function openSolverModal() {
  if (!isRoundDefinitivelyFinishedNow()) return;

  if (state.discipline === 'letters') {
    const rack = state.letterTiles.map((t) => t.char);
    if (rack.length === 0) return;
    const token = state.roundToken;
    const reqToken = ++state.solverRequestToken;

    if (!isDictionaryLoaded()) {
      showToast('Cargando diccionario…');
      try {
        await loadDictionary(DICTIONARY_URL);
      } catch {
        if (token !== state.roundToken || reqToken !== state.solverRequestToken) return;
        showToast('No hemos podido cargar el diccionario. Inténtalo de nuevo');
        return;
      }
    }

    if (
      token !== state.roundToken ||
      reqToken !== state.solverRequestToken ||
      state.discipline !== 'letters' ||
      !isRoundDefinitivelyFinishedNow()
    ) {
      return;
    }

    const res = solveLetters(rack, 28, 5);
    dom.solverSummary.classList.toggle('is-approx', res.bestLength < 5);
    dom.solverSummary.textContent =
      res.words.length > 0
        ? `Mejor palabra en nuestro diccionario: ${res.bestLength} letras (solo de 5 o más · toca cualquiera para consultarla en el DLE).`
        : 'No encontramos palabras de 5 o más letras en nuestro diccionario con estas letras.';

    dom.solverSteps.innerHTML = '';
    dom.solverSteps.hidden = true;
    dom.solverWords.innerHTML = '';
    dom.solverWords.hidden = false;
    const playerBestWord =
      state.foundWords.length > 0
        ? state.foundWords
            .reduce((acc, cur) => (cur.length > acc.length ? cur : acc), state.foundWords[0])
            .word.toLowerCase()
        : '';
    const maxWords = res.words.filter((w) => w.length === res.bestLength);
    const otherMaxWords = playerBestWord
      ? maxWords.filter((w) => w.toLowerCase() !== playerBestWord)
      : maxWords;
    const playerMatchedMax =
      Boolean(playerBestWord) &&
      res.bestLength >= 5 &&
      countWordLetters(playerBestWord) >= res.bestLength;
    const topGroupWords =
      playerMatchedMax && otherMaxWords.length > 0 ? otherMaxWords : maxWords;
    const restWords = res.words.filter((w) => w.length < res.bestLength);

    const renderWordGroup = (headingText, words, isTop) => {
      if (words.length === 0) return;
      const section = document.createElement('section');
      section.className = 'solver-words-group';
      if (headingText) {
        const h = document.createElement('h3');
        h.className = 'solver-group-heading';
        h.textContent = headingText;
        section.appendChild(h);
      }
      const list = document.createElement('ul');
      list.className = 'solver-word-grid';
      for (const w of words) {
        const li = document.createElement('li');
        const a = document.createElement('a');
        a.className = 'solver-word-link' + (isTop ? ' is-top' : '');
        a.href = `https://dle.rae.es/${encodeURIComponent(w)}`;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.innerHTML = `<span>${w.toUpperCase()}</span><span class="word-chip-len">${w.length}</span>`;
        li.appendChild(a);
        list.appendChild(li);
      }
      section.appendChild(list);
      dom.solverWords.appendChild(section);
    };

    if (topGroupWords.length > 0) {
      const topHeading =
        playerMatchedMax && otherMaxWords.length > 0
          ? `Otras palabras de ${res.bestLength} letras`
          : topGroupWords.length === 1
            ? `Palabra más larga (${res.bestLength} letras)`
            : `Palabras de ${res.bestLength} letras (máximo)`;
      renderWordGroup(topHeading, topGroupWords, true);
    }
    if (restWords.length > 0) {
      renderWordGroup('Otras palabras válidas', restWords, false);
    }

    dom.solverMeta.textContent = `Letras: ${rack.join(' · ')} — ${res.elapsedMs} ms`;
    const solverOpener = document.getElementById('verdict-solve-btn') || document.activeElement;
    openModalDialog(dom.solverDialog, solverOpener);
    return;
  }

  const baseNums = state.tiles.filter((t) => !t.isDerived).map((t) => t.value);
  if (baseNums.length === 0 || !state.target) return;

  const result = numbersSolutionCache.getOrSolve(baseNums, state.target);

  dom.solverSummary.classList.toggle('is-approx', !result.exact);
  if (result.exact) {
    const stepWord = result.steps.length === 1 ? 'paso' : 'pasos';
    const note = result.exhaustive ? '' : ' (búsqueda acotada)';
    dom.solverSummary.textContent =
      result.steps.length === 0
        ? `El objetivo ${state.target} ya está entre las fichas iniciales.`
        : `Solución exacta para ${state.target} en ${result.steps.length} ${stepWord}${note}.`;
  } else {
    dom.solverSummary.textContent = result.exhaustive
      ? `Sin solución exacta. Mejor aproximación: ${result.bestValue} (a ${result.diff} de ${state.target}).`
      : `Búsqueda acotada sin exacto confirmado. Mejor aproximación encontrada: ${result.bestValue} (a ${result.diff} de ${state.target}).`;
  }

  dom.solverWords.innerHTML = '';
  dom.solverWords.hidden = true;
  dom.solverSteps.hidden = false;
  dom.solverSteps.innerHTML = '';
  result.steps.forEach((st, idx) => {
    const li = document.createElement('li');
    li.className = 'solver-step-row';
    li.innerHTML = `
      <span class="history-index">${idx + 1}.</span>
      <span>${st.a}</span>
      <span class="history-op" data-op="${st.op}">${st.op}</span>
      <span>${st.b}</span>
      <span class="history-eq">=</span>
      <span class="history-res">${st.res}</span>
    `;
    dom.solverSteps.appendChild(li);
  });

  dom.solverMeta.textContent = `Fichas: ${baseNums.join(' · ')} — ${result.elapsedMs} ms`;
  const solverOpener = document.getElementById('verdict-solve-btn') || document.activeElement;
  openModalDialog(dom.solverDialog, solverOpener);
}

/* ==========================================================================
   Keyboard Support
   ========================================================================== */

function clearKbdBuffer() {
  clearTimeout(state.kbdTimeout);
  state.kbdTimeout = null;
  state.kbdBuffer = '';
  dom.kbdBuffer.hidden = true;
}

function getAvailableTiles() {
  return state.tiles.filter((t) => !t.used);
}

function commitKbdBuffer() {
  if (!state.kbdBuffer) return false;
  const val = Number(state.kbdBuffer);
  clearKbdBuffer();

  const available = getAvailableTiles();
  const match =
    available.find((t) => t.value === val && t.id !== state.selectedA) ||
    available.find((t) => t.value === val);

  if (match) {
    handleTileClick(match.id);
    return true;
  }

  showFeedback(`Sin ficha libre con valor ${val}`);
  return false;
}

function handleDigitKey(digit) {
  clearTimeout(state.kbdTimeout);
  state.kbdBuffer += digit;

  const available = getAvailableTiles();
  const exactMatch = available.some((t) => String(t.value) === state.kbdBuffer);
  const longerPrefix = available.some(
    (t) => String(t.value).startsWith(state.kbdBuffer) && String(t.value).length > state.kbdBuffer.length
  );

  if (exactMatch && !longerPrefix) {
    commitKbdBuffer();
    return;
  }

  dom.kbdBuffer.textContent = `Tecleando: ${state.kbdBuffer}`;
  dom.kbdBuffer.hidden = false;

  if (!exactMatch && !longerPrefix && state.kbdBuffer.length > 1) {
    state.kbdBuffer = digit;
    const retryExact = available.some((t) => String(t.value) === digit);
    const retryPrefix = available.some(
      (t) => String(t.value).startsWith(digit) && String(t.value).length > 1
    );
    if (retryExact && !retryPrefix) {
      commitKbdBuffer();
      return;
    }
    dom.kbdBuffer.textContent = `Tecleando: ${state.kbdBuffer}`;
  }

  state.kbdTimeout = setTimeout(() => {
    commitKbdBuffer();
  }, 460);
}

function handleGlobalKeydown(e) {
  if (e.isComposing) return;
  const target = e.target;
  const targetInfo = {
    targetTag: target?.tagName || '',
    targetRole: target?.getAttribute?.('role') || '',
    isContentEditable: Boolean(target?.isContentEditable),
  };
  const tag = targetInfo.targetTag;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  const hasOpenDialog = Boolean(
    dom.solverDialog.open || dom.helpDialog.open || dom.settingsDialog.open
  );
  if (hasOpenDialog) return;

  const interactiveTarget = isInteractiveKeyTarget(targetInfo);
  const isRoundControlButton =
    target instanceof HTMLButtonElement &&
    Boolean(target.closest('#verdict-card, #bottom-actions, #numbers-pause-overlay'));

  if (state.phase === 'welcome') {
    if (!interactiveTarget && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      startReadyCountdown();
    }
    return;
  }

  if (state.phase === 'vowel-pick') {
    if (['3', '4', '5', '6'].includes(e.key)) {
      e.preventDefault();
      startReadyCountdown(e.key);
    } else if (!interactiveTarget && (e.key === 'Enter' || e.key === ' ' || e.key.toLowerCase() === 'a')) {
      e.preventDefault();
      startReadyCountdown('auto');
    }
    return;
  }

  if (state.phase === 'paused') {
    // Evita que el Escape o Espacio que acaba de cerrar un diálogo reactive una ronda en pausa
    if (performance.now() - lastDialogCloseAt < 140) {
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      handleCircleClick();
      return;
    }
    if (shouldGlobalPauseResumeKey({ key: e.key, ...targetInfo, hasOpenDialog })) {
      e.preventDefault();
      handleCircleClick();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const pausedShortcut = canExecuteRoundShortcut({
      key: e.key,
      discipline: state.discipline,
      mode: state.mode,
      phase: 'paused',
      isFinished: false,
      hasOpenDialog,
      interactiveTarget,
      allowResultButtonFocus: isRoundControlButton,
      canSolve: false,
      canRestart: true,
    });
    if (pausedShortcut.allow) {
      e.preventDefault();
      if (pausedShortcut.action === 'restart') {
        state.phase = 'playing';
        resetCurrentRound();
      } else if (pausedShortcut.action === 'next') {
        state.phase = 'playing';
        startReadyCountdown();
      }
    }
    return;
  }

  if (state.phase === 'live-setup') {
    handleLiveSetupKeydown(e);
    return;
  }

  if (state.phase !== 'playing') return;

  if (interactiveTarget && (e.key === ' ' || e.key === 'Enter')) return;

  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undoLast();
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;

  const key = e.key;

  // Keyboard support for Letters discipline (solo mientras la ronda sigue abierta)
  if (state.discipline === 'letters' && !isRoundDefinitivelyFinishedNow()) {
    if (key === 'Backspace') {
      e.preventDefault();
      if (!e.repeat) removeLastLetter();
      return;
    }
    if (key === 'Enter') {
      e.preventDefault();
      if (!e.repeat && !isAnyModalDialogOpen()) {
        const action = getLettersPrimaryAction();
        // Enter global solo registra o sustituye; con borrador vacío nunca finaliza
        if (action.enabled && (action.kind === 'register' || action.kind === 'substitute')) {
          submitCurrentWord({ fromKeyboardEnter: true });
        }
      }
      return;
    }
    if (key === 'Escape') {
      e.preventDefault();
      if (!e.repeat) {
        if (letterGesture.active?.mode === 'dragging' || letterGesture.active?.mode === 'lifted') {
          cancelLetterGesture({ suppressClick: true });
        } else if (state.accentArmed) {
          state.accentArmed = false;
          syncLettersUI();
        } else {
          clearCurrentWord({ fromEscape: true });
        }
      }
      return;
    }
    if (key === ' ') {
      e.preventDefault();
      if (!e.repeat) handleCircleClick();
      return;
    }
    if (key === 'Dead' || key === '´' || key === "'") {
      e.preventDefault();
      if (!e.repeat) handleAccentButton();
      return;
    }
    if (/^[a-zñáéíóúü]$/i.test(key)) {
      e.preventDefault();
      if (e.repeat) return;
      const base = stripAccents(key).toUpperCase();
      if (shouldBlockConsonantDuringAccentSelect({ accentArmed: state.accentArmed, char: base })) {
        return;
      }
      const match = state.letterTiles.find((t) => !t.used && t.char === base);
      if (match) {
        const hasExplicitAccent = /[áéíóúü]/i.test(key);
        handleLetterTileClick(match.id, hasExplicitAccent ? key.toUpperCase() : null);
      } else {
        showWordFeedback(`No queda ninguna «${base}» libre`);
      }
      return;
    }
    if (key === '?') {
      e.preventDefault();
      openModalDialog(dom.helpDialog, dom.btnHelp);
    }
    return;
  }

  if (/^[0-9]$/.test(key)) {
    e.preventDefault();
    handleDigitKey(key);
    return;
  }

  if (key === '+' || key === '-' || key === '*' || key === 'x' || key === 'X' || key === '/' || key === '÷') {
    e.preventDefault();
    const map = { '+': '+', '-': '−', '*': '×', x: '×', X: '×', '/': '÷', '÷': '÷' };
    handleOperatorClick(map[key]);
    return;
  }

  if (key === 'Enter' && state.kbdBuffer) {
    e.preventDefault();
    commitKbdBuffer();
    return;
  }

  if (key === 'Backspace') {
    e.preventDefault();
    if (state.kbdBuffer) clearKbdBuffer();
    else undoLast();
    return;
  }

  if (key === 'Escape') {
    e.preventDefault();
    clearKbdBuffer();
    state.selectedA = null;
    state.selectedOp = null;
    clearFeedback();
    syncUI();
    return;
  }

  if (key === ' ') {
    e.preventDefault();
    handleCircleClick();
    return;
  }

  const shortcut = canExecuteRoundShortcut({
    key,
    discipline: state.discipline,
    mode: state.mode,
    phase: state.phase,
    isFinished: isRoundDefinitivelyFinishedNow(),
    hasOpenDialog,
    interactiveTarget,
    allowResultButtonFocus: isRoundControlButton,
    canSolve: Boolean(document.getElementById('verdict-solve-btn')),
    canRestart: !(state.discipline === 'letters' && state.lettersCloseReason === 'dead-rack'),
  });
  if (shortcut.allow) {
    e.preventDefault();
    if (shortcut.action === 'solve') {
      openSolverModal();
    } else if (shortcut.action === 'restart') {
      resetCurrentRound();
    } else if (shortcut.action === 'next') {
      startReadyCountdown();
    }
  } else if (key === '?') {
    e.preventDefault();
    openModalDialog(dom.helpDialog, dom.btnHelp);
  }
}

/* ==========================================================================
   Dialog Wiring
   ========================================================================== */

const dialogOpenerMap = new WeakMap();

function openModalDialog(dialog, opener = document.activeElement) {
  if (!dialog || dialog.open) return;
  cancelLetterGesture({ suppressClick: true });
  if (opener instanceof HTMLElement) {
    dialogOpenerMap.set(dialog, opener);
  }
  dialog.showModal();
}

function setupDialogs() {
  const pointerReturn = 'data-pointer-return';
  const resetSolutionFocus = () => {
    document.getElementById('verdict-solve-btn')?.removeAttribute(pointerReturn);
  };
  document.addEventListener(
    'pointerdown',
    (event) => {
      const opener = document.getElementById('verdict-solve-btn');
      if (!opener) return;
      if (dom.solverDialog.open || opener.contains(event.target)) {
        opener.setAttribute(pointerReturn, '');
      } else {
        opener.removeAttribute(pointerReturn);
      }
    },
    true
  );
  document.addEventListener('keydown', resetSolutionFocus, true);
  document.addEventListener(
    'focusout',
    (event) => {
      if (event.target.id === 'verdict-solve-btn' && !dom.solverDialog.open) {
        resetSolutionFocus();
      }
    },
    true
  );

  const dialogs = [dom.settingsDialog, dom.solverDialog, dom.helpDialog];

  for (const dialog of dialogs) {
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      closeTopLayer(dialog);
    });

    dialog.addEventListener('close', () => {
      lastDialogCloseAt = performance.now();
      const opener = dialogOpenerMap.get(dialog);
      dialogOpenerMap.delete(dialog);
      if (opener && opener.isConnected && !opener.disabled && !opener.closest('[inert]')) {
        opener.focus({ preventScroll: true });
      } else if (state.phase === 'paused') {
        dom.btnPauseResume?.focus({ preventScroll: true });
      }
    });

    dialog.querySelectorAll('[data-close-dialog]').forEach((btn) => {
      btn.addEventListener('click', () => closeTopLayer(dialog));
    });
  }

  dom.settingsDialog.addEventListener('close', () => {
    stopSoundPreview();
    clearSettingsNotice();
  });
  dom.helpDialog.addEventListener('close', hideContactBox);

  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const isOutside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    for (const dialog of dialogs) {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = isOutside(e, dialog);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && isOutside(e, dialog)) closeTopLayer(dialog);
      });
    }
  }
}

/* ==========================================================================
   Bot-safe Obfuscated Contact Reveal
   ========================================================================== */

// Encoded char codes (+7 offset) — never stored in plain text in HTML or JS
const CONTACT_CODES = [
  106, 118, 117, 123, 104, 106, 123, 71, 107, 118, 122, 106, 118, 117, 123, 121, 104, 124, 117,
  118, 53, 106, 118, 116,
];

function decodeContactAddress() {
  return String.fromCharCode(...CONTACT_CODES.map((c) => c - 7));
}

function revealContactBox() {
  const addr = decodeContactAddress();
  const subject = encodeURIComponent(`[Calculetra v${APP_VERSION}] Sugerencia`);
  dom.contactAddress.textContent = addr;
  dom.btnOpenMail.href = `mailto:${addr}?subject=${subject}`;
  dom.btnRevealContact.hidden = true;
  showElement(dom.contactRevealed);
}

function hideContactBox() {
  dom.contactAddress.textContent = '';
  dom.btnOpenMail.href = '#';
  dom.btnCopyMail.textContent = 'Copiar';
  dom.btnRevealContact.hidden = false;
  dom.contactRevealed.hidden = true;
}

async function copyContactAddress() {
  const addr = decodeContactAddress();
  try {
    await navigator.clipboard.writeText(addr);
    dom.btnCopyMail.textContent = '¡Copiado!';
    setTimeout(() => {
      dom.btnCopyMail.textContent = 'Copiar';
    }, 2000);
  } catch {
    showToast(addr);
  }
}

/* ==========================================================================
   PWA Reload & Silent Version Check
   ========================================================================== */

function cleanReloadQueryParam() {
  const url = new URL(window.location.href);
  if (url.searchParams.has('r')) {
    url.searchParams.delete('r');
    window.history.replaceState({}, '', url.pathname + url.search + url.hash);
  }
}

function forceReloadApp() {
  // Close any open modal before reloading so iOS standalone PWA never freezes
  for (const dlg of [dom.settingsDialog, dom.solverDialog, dom.helpDialog]) {
    if (dlg?.open) {
      try {
        dlg.close();
      } catch {
        // ignore
      }
    }
  }
  window.location.reload();
}

function cutAudioAndTimersOnHide() {
  clearSubTickTimeouts();
  clearTimeout(optimalRevealTimeout);
  gameAudio.stopAllAndSuspend();
}

function handleAppVisibilityHide() {
  const monoNow = performance.now();
  const wallNow = Date.now();
  const outcome = visibilityLifecycle.onHide({
    mode: state.mode,
    discipline: state.discipline,
    phase: state.phase,
    timerEnabled: state.timerEnabled,
    // El reloj ya ha terminado aunque aún no esté listo el veredicto.
    isRoundFinished: isRoundDefinitivelyFinishedNow() || (state.discipline === 'letters' && state.lettersChecking),
    roundToken: state.roundToken,
    clock: state.clock,
    monoNowMs: monoNow,
    wallNowMs: wallNow,
  });
  if (!outcome.handled) return;

  cutAudioAndTimersOnHide();
  cancelLetterGesture({ suppressClick: true });

  if (outcome.action === 'abort-dealing') {
    restoreFromAbortedDeal();
    return;
  }

  if (outcome.action === 'expire-silently') {
    clearTimeout(state.timerInterval);
    clearInterval(state.timerInterval);
    state.timerInterval = null;
    state.timerRunning = false;
    finalizeRoundOnTimeUp({ playAudio: false });
    return;
  }

  if (outcome.action === 'pause-solo') {
    clearTimeout(state.timerInterval);
    clearInterval(state.timerInterval);
    state.timerInterval = null;
    state.timerRunning = false;
    state.remainingMs = outcome.remainingMs;
    state.timeLeft = outcome.remainingMs <= 0 ? 0 : Math.ceil(outcome.remainingMs / 1000);
    hideCapicuaPeek();
    if (!isAnyModalDialogOpen()) {
      roundMenuOpener = dom.btnNumbersPause;
    }
    roundMenuGuardUntil = monoNow + 320;
    state.phase = 'paused';
    syncPhaseUI();
    return;
  }

  if (outcome.action === 'suspend-live') {
    clearTimeout(state.timerInterval);
    clearInterval(state.timerInterval);
    state.timerInterval = null;
    state.timerRunning = false;
    state.remainingMs = outcome.remainingMs;
    state.timeLeft = outcome.remainingMs <= 0 ? 0 : Math.ceil(outcome.remainingMs / 1000);
  }
}

function handleAppVisibilityShow() {
  checkForUpdates();
  const monoNow = performance.now();
  const wallNow = Date.now();
  const outcome = visibilityLifecycle.onShow({
    mode: state.mode,
    discipline: state.discipline,
    phase: state.phase,
    timerEnabled: state.timerEnabled,
    // El reloj ya ha terminado aunque aún no esté listo el veredicto.
    isRoundFinished: isRoundDefinitivelyFinishedNow() || (state.discipline === 'letters' && state.lettersChecking),
    roundToken: state.roundToken,
    clock: state.clock,
    monoNowMs: monoNow,
    wallNowMs: wallNow,
  });
  if (!outcome.handled) return;

  if (outcome.action === 'expire-silently') {
    clearTimeout(state.timerInterval);
    clearInterval(state.timerInterval);
    state.timerInterval = null;
    state.timerRunning = false;
    finalizeRoundOnTimeUp({ playAudio: false });
    return;
  }

  if (outcome.action === 'resume-live') {
    clearTimeout(state.timerInterval);
    clearInterval(state.timerInterval);
    state.remainingMs = outcome.remainingMs;
    state.timeLeft = outcome.displaySeconds;
    state.timerRunning = true;
    updateTimerVisual();
    if (state.discipline === 'letters') syncLettersUI();
    else syncUI();
    state.timerInterval = setTimeout(() => {
      syncClockAndSchedule({ allowTickAudio: true });
    }, outcome.msToNextTick);
    return;
  }

  if (state.phase === 'paused') {
    roundMenuGuardUntil = monoNow + 320;
    syncPhaseUI();
    if (!isAnyModalDialogOpen()) {
      requestAnimationFrame(() => {
        if (state.phase === 'paused' && !isAnyModalDialogOpen()) {
          dom.btnPauseResume?.focus({ preventScroll: true });
        }
      });
    }
  }
}

async function checkForUpdates() {
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, {
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!res.ok) return;
    const data = await res.json();
    if (data?.version && data.version !== APP_VERSION) {
      dom.updateBannerText.textContent = `v${data.version} disponible`;
      showElement(dom.updateBanner);
    }
  } catch {
    // Offline or network hiccup — stay silent
  }
}

/* ==========================================================================
   Event Listeners & Bootstrap
   ========================================================================== */

function bindEvents() {
  dom.btnHome.addEventListener('click', goHome);
  dom.btnModeToggle.addEventListener('click', () => {
    setMode(state.mode === 'live' ? 'solo' : 'live');
  });
  dom.dockNumbers.addEventListener('click', () => setDiscipline('numbers'));
  dom.dockLetters.addEventListener('click', () => setDiscipline('letters'));
  dom.btnSound.addEventListener('click', toggleSound);
  dom.btnSettings.addEventListener('click', () => {
    checkForUpdates();
    syncSettingsUI();
    clearSettingsNotice();
    openModalDialog(dom.settingsDialog, dom.btnSettings);
  });
  dom.btnHelp.addEventListener('click', () => openModalDialog(dom.helpDialog, dom.btnHelp));
  dom.btnVersionReload.addEventListener('click', forceReloadApp);
  dom.btnRevealContact.addEventListener('click', revealContactBox);
  dom.btnCopyMail.addEventListener('click', copyContactAddress);
  dom.exactCelebrationCard.addEventListener('click', hideExactCelebration);

  // Prevent touch scrolling on iOS while screen is blurred (never block pinch-zoom or dialogs)
  document.addEventListener(
    'touchmove',
    (e) => {
      if (!document.body.classList.contains('is-scroll-locked')) return;
      if (e.touches && e.touches.length > 1) return;
      if (e.target?.closest?.('dialog[open], .topbar, .numbers-pause-card')) return;
      e.preventDefault();
    },
    { passive: false }
  );
  dom.btnSettingsReload.addEventListener('click', forceReloadApp);
  dom.updateBanner.addEventListener('click', forceReloadApp);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      handleAppVisibilityShow();
    } else {
      handleAppVisibilityHide();
    }
  });
  window.addEventListener('pagehide', () => {
    handleAppVisibilityHide();
  });
  window.addEventListener('pageshow', () => {
    handleAppVisibilityShow();
  });
  window.addEventListener('focus', () => {
    if (isPageCurrentlyVisible()) {
      checkForUpdates();
    }
  });

  dom.btnWelcomeNumbers.addEventListener('click', () => {
    switchContext('numbers', 'solo', { autoStartIfFresh: true });
  });

  dom.btnWelcomeLetters.addEventListener('click', () => {
    switchContext('letters', 'solo', { autoStartIfFresh: true });
  });

  dom.btnWelcomeLive.addEventListener('click', () => {
    switchContext(state.discipline, 'live');
  });

  dom.btnRoundReset.addEventListener('click', () => {
    if (performance.now() < state.lettersResultGuardUntil) return;
    resetCurrentRound();
  });
  dom.btnPrimaryRound.addEventListener('click', () => {
    if (performance.now() < state.lettersResultGuardUntil) return;
    scrollToTopSmooth();
    if (state.mode === 'live') {
      openLiveSetup(true, { fromActiveEdit: state.discipline === 'numbers' });
    } else {
      startReadyCountdown();
    }
  });

  for (const btn of dom.roundVowelBtns) {
    btn.addEventListener('click', () => {
      ensureAudio();
      startReadyCountdown(btn.dataset.pickVowels);
    });
  }

  // Settings modal events
  for (const btn of dom.themeBtns) {
    btn.addEventListener('click', () => applyTheme(btn.dataset.themeChoice));
  }

  if (dom.settingUiSounds) {
    dom.settingUiSounds.addEventListener('change', () => {
      if (!state.soundEnabled || dom.settingUiSounds.disabled) {
        syncSettingsUI();
        return;
      }
      state.uiSoundsEnabled = dom.settingUiSounds.checked;
      safeStorage.setItem('calc-cifras-ui-sounds', String(state.uiSoundsEnabled));
      if (state.uiSoundsEnabled && state.soundEnabled) {
        playUiTap('tile');
      }
    });
  }

  dom.settingInfiniteTime.addEventListener('change', () => {
    state.prefs.infiniteTime = dom.settingInfiniteTime.checked;
    safeStorage.setItem('calc-cifras-infinite-time', String(state.prefs.infiniteTime));
    syncSettingsUI();
    if (state.mode === 'live') {
      showSettingsNotice('Se aplicará en la próxima ronda de práctica');
    } else if (isRoundInFlight() || state.phase === 'vowel-pick') {
      showSettingsNotice('Se aplicará en la próxima ronda');
    }
  });

  dom.settingAskVowels.addEventListener('change', () => {
    state.prefs.askVowelsEachRound = dom.settingAskVowels.checked;
    safeStorage.setItem('calc-cifras-ask-vowels', String(state.prefs.askVowelsEachRound));
    syncSettingsUI();
    if (state.discipline === 'letters' && (isRoundInFlight() || state.phase === 'vowel-pick')) {
      showSettingsNotice(
        state.mode === 'live'
          ? 'Se aplicará en la próxima ronda de práctica'
          : 'Se aplicará en la próxima ronda'
      );
    }
  });

  for (const pill of dom.largePills) {
    pill.addEventListener('click', () => {
      state.prefs.largeCount = pill.dataset.large;
      safeStorage.setItem('calc-cifras-large', state.prefs.largeCount);
      syncSettingsUI();
      if (isRoundInFlight()) {
        showSettingsNotice(
          state.mode === 'live' || state.discipline !== 'numbers'
            ? 'Se aplicará en la próxima ronda de práctica'
            : 'Se aplicará en la próxima ronda'
        );
      }
    });
  }

  for (const pill of dom.vowelPills) {
    pill.addEventListener('click', () => {
      if (state.prefs.askVowelsEachRound || pill.disabled) return;
      state.prefs.vowelCount = pill.dataset.vowels;
      safeStorage.setItem('calc-cifras-vowels', state.prefs.vowelCount);
      syncSettingsUI();
      if (isRoundInFlight() || state.phase === 'vowel-pick') {
        showSettingsNotice(
          state.mode === 'live' || state.discipline !== 'letters'
            ? 'Se aplicará en la próxima ronda de práctica'
            : 'Se aplicará en la próxima ronda'
        );
      }
    });
  }

  dom.settingLiveValidate.addEventListener('change', () => {
    state.prefs.liveValidateWords = dom.settingLiveValidate.checked;
    safeStorage.setItem('calc-cifras-live-validate', String(state.prefs.liveValidateWords));
    syncSettingsUI();
    if (state.discipline === 'letters' && (isRoundInFlight() || state.phase === 'vowel-pick')) {
      showSettingsNotice('Se aplicará en la próxima ronda');
    }
  });

  dom.settingAccents.addEventListener('change', () => {
    state.prefs.requireAccents = dom.settingAccents.checked;
    safeStorage.setItem('calc-cifras-accents', String(state.prefs.requireAccents));
    syncSettingsUI();
    if (state.discipline === 'letters' && (isRoundInFlight() || state.phase === 'vowel-pick')) {
      showSettingsNotice('Se aplicará en la próxima ronda');
    }
  });

  // Letters board & live input events
  dom.btnLetterAccent.addEventListener('click', handleAccentButton);
  dom.btnLetterBackspace.addEventListener('click', removeLastLetter);
  dom.btnLetterClear.addEventListener('click', () => clearCurrentWord());
  dom.btnLetterSubmit.addEventListener('pointerdown', () => {
    const action = getLettersPrimaryAction();
    lettersFinishGuard.beginPress(action.kind, state.roundToken, performance.now());
    submitPressFromPointer = true;
  });
  dom.btnLetterSubmit.addEventListener('pointercancel', () => {
    lettersFinishGuard.clearPress();
    submitPressFromPointer = false;
  });
  dom.btnLetterSubmit.addEventListener('click', () => {
    const fromPointer = submitPressFromPointer;
    submitPressFromPointer = false;
    handleLettersSubmitActivation({ fromPointer });
  });

  dom.lettersLiveForm.addEventListener('submit', handleLettersLiveSubmit);
  for (const evName of ['paste', 'copy', 'cut', 'drop', 'contextmenu']) {
    dom.lettersLiveInput.addEventListener(evName, (e) => e.preventDefault());
  }
  dom.lettersLiveInput.addEventListener('beforeinput', (e) => {
    if (e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop' || e.inputType === 'insertReplacementText') {
      e.preventDefault();
    }
  });
  const syncLettersLiveInputValue = () => {
    if (!isLiveLettersSetupActive()) return;
    const clean = sanitizeLiveLetters(dom.lettersLiveInput.value).slice(0, 10);
    if (dom.lettersLiveInput.value !== clean) {
      dom.lettersLiveInput.value = clean;
    }
    dom.lettersLiveInput.classList.remove('is-invalid');
    dom.lettersLiveError.textContent = '';
    renderLettersLivePreview();
    if (clean.length === 10 && state.phase === 'live-setup') {
      dom.lettersLiveInput.blur();
      launchLiveLettersFromClean(clean);
    }
  };
  dom.lettersLiveInput.addEventListener('compositionstart', () => {
    lettersLiveComposing = true;
  });
  dom.lettersLiveInput.addEventListener('compositionend', () => {
    lettersLiveComposing = false;
    syncLettersLiveInputValue();
  });
  dom.lettersLiveInput.addEventListener('input', (e) => {
    if (lettersLiveComposing || e.isComposing) return;
    syncLettersLiveInputValue();
  });
  dom.btnLettersLiveClear.addEventListener('click', () => {
    dom.lettersLiveInput.value = '';
    dom.lettersLiveError.textContent = '';
    dom.lettersLiveInput.classList.remove('is-invalid');
    renderLettersLivePreview();
    dom.lettersLiveInput.focus();
  });

  // Live Cifras 2-step wizard events (botones reales, sin inputs enfocados)
  dom.liveSlotBtns.forEach((btn, idx) => {
    btn.addEventListener('click', () => handleLiveSlotClick(idx));
  });
  dom.quickChips.addEventListener('click', (e) => {
    const chip = e.target.closest('.quick-chip');
    if (!chip || chip.disabled) return;
    handleQuickChip(chip.dataset.val);
  });
  dom.btnLiveBackspaceTile.addEventListener('click', handleLiveTileBackspace);
  dom.btnLiveClear.addEventListener('click', handleLiveTilesClear);
  dom.btnLiveUndoClear.addEventListener('click', handleLiveTilesUndoClear);
  dom.btnLiveEditTiles.addEventListener('click', handleLiveEditTiles);
  dom.btnLiveReturnTarget.addEventListener('click', handleLiveReturnToTarget);
  dom.btnLiveStart.addEventListener('click', handleLiveStart);

  dom.liveNumpad.addEventListener('click', (e) => {
    const key = e.target.closest('.numpad-key');
    if (!key || key.disabled) return;
    if (key.dataset.digit !== undefined) {
      handleLiveTargetDigit(key.dataset.digit);
    } else if (key.dataset.action === 'back') {
      handleLiveTargetBackspace();
    }
  });

  document.addEventListener('paste', handleLiveSetupPaste);

  for (const btn of dom.opBtns) {
    btn.addEventListener('click', () => handleOperatorClick(btn.dataset.op));
  }

  dom.btnNumbersPause.addEventListener('click', () => {
    handleCircleClick();
  });
  dom.btnPauseResume.addEventListener('click', () => {
    if (performance.now() < roundMenuGuardUntil) return;
    handleCircleClick();
  });
  dom.btnPauseRestart.addEventListener('click', () => {
    if (performance.now() < roundMenuGuardUntil) return;
    state.phase = 'playing';
    resetCurrentRound();
  });
  dom.btnPauseNext.addEventListener('click', () => {
    if (performance.now() < roundMenuGuardUntil) return;
    state.phase = 'playing';
    scrollToTopSmooth();
    if (state.mode === 'live') {
      openLiveSetup(true, { fromActiveEdit: state.discipline === 'numbers' });
    } else {
      startReadyCountdown();
    }
  });
  dom.btnPauseFinish.addEventListener('click', () => {
    if (performance.now() < roundMenuGuardUntil) return;
    if (state.discipline === 'letters') {
      finishLettersRoundManually({ fromPause: true });
    } else {
      finishNumbersRoundManually({ fromPause: true });
    }
  });
  dom.btnNumbersFinish.addEventListener('pointerdown', () => {
    const best = getBestDerivedNumbersResult(state.tiles, state.target);
    numbersQuickFinishCapture = best
      ? { value: best.value, roundToken: state.roundToken }
      : null;
  });
  dom.btnNumbersFinish.addEventListener('pointercancel', () => {
    numbersQuickFinishCapture = null;
  });
  dom.btnNumbersFinish.addEventListener('click', () => {
    const cap = numbersQuickFinishCapture;
    numbersQuickFinishCapture = null;
    const currentBest = getBestDerivedNumbersResult(state.tiles, state.target);
    if (!currentBest || currentBest.exact) return;
    if (cap && (cap.roundToken !== state.roundToken || cap.value !== currentBest.value)) {
      return;
    }
    finishNumbersRoundManually({ fromPause: false });
  });
  dom.btnActiveCancel.addEventListener('click', () => {
    state.selectedA = null;
    state.selectedOp = null;
    clearFeedback();
    syncUI();
  });
  dom.btnClearOps.addEventListener('click', clearCalculationsOnly);

  document.addEventListener('keydown', handleGlobalKeydown);

  // Unified Pointer Events drag & click-suppression listeners for Letras
  bindLetterTouchInput();
  // Una pulsación nueva nunca hereda el bloqueo del clic anterior.
  window.addEventListener('pointerdown', e => {
    letterGesture.suppressClick = {active:false,fromTimeUp:false,pointerId:null};
    if (!e.isPrimary && letterGesture.active) cancelLetterGesture();
  }, true);
  window.addEventListener('pointermove', handleGlobalLetterPointerMove, {capture:true,passive:true});
  window.addEventListener('pointerup', handleGlobalLetterPointerUp, {capture:true,passive:true});
  window.addEventListener('pointercancel', e => {
    if (letterGesture.active?.pointerId === e.pointerId) cancelLetterGesture();
  }, true);
  dom.lettersBoard?.addEventListener('lostpointercapture', e => {
    if (e.target === dom.lettersBoard && letterGesture.active?.captured &&
        letterGesture.active.pointerId === e.pointerId) cancelLetterGesture();
  });
  document.addEventListener('click', e => {
    if (!letterGesture.suppressClick.active || !e.detail) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    letterGesture.suppressClick.active = false;
  }, true);
  window.addEventListener('blur', () => cancelLetterGesture({ suppressClick: false }));
  window.addEventListener('orientationchange', () => cancelLetterGesture({ suppressClick: false }));
}

function consumeHashRoute() {
  if (window.location.hash !== '#directo') return;
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  switchContext(state.discipline, 'live');
}

cleanReloadQueryParam();
loadPreferences();
preloadAudioAssets();
preloadPresenterAvatars();
setupDialogs();
bindEvents();
prepareWelcomeBoard();
consumeHashRoute();
window.addEventListener('hashchange', consumeHashRoute);
checkForUpdates();
