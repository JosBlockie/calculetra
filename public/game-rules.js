/**
 * Reglas puras y compartidas de Calculetra (Fase 1 · Robustez):
 * - Mazo oficial de Cifras y validación centralizada para En directo
 * - Aritmética válida de Cifras (divisiones exactas, resultados > 0) y borrado en cascada
 * - Reloj basado en plazo real (deadline) con conservación de fracciones y cierre único
 */

export const SMALL_TILE_VALUES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
export const LARGE_TILE_VALUES = [25, 50, 75, 100];
export const OFFICIAL_DECK_LIMITS = Object.freeze({
  1: 2,
  2: 2,
  3: 2,
  4: 2,
  5: 2,
  6: 2,
  7: 2,
  8: 2,
  9: 2,
  10: 2,
  25: 1,
  50: 1,
  75: 1,
  100: 1,
});

export const MIN_TARGET = 101;
export const MAX_TARGET = 999;

export function isOfficialTileValue(value) {
  return Number.isInteger(value) && Object.prototype.hasOwnProperty.call(OFFICIAL_DECK_LIMITS, value);
}

export function isValidTargetValue(value) {
  return Number.isInteger(value) && value >= MIN_TARGET && value <= MAX_TARGET;
}

/**
 * Devuelve true si el objetivo es un número capicúa entero de al menos 2 dígitos
 * (ej. 101, 121, 999) y false para 123, 100, etc.
 */
export function isCapicuaNumber(value) {
  if (!Number.isInteger(value) || value < 10) return false;
  const s = String(value);
  return s === s.split('').reverse().join('');
}

const INTERACTIVE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A', 'SUMMARY']);
const INTERACTIVE_ROLES = new Set([
  'button',
  'tab',
  'link',
  'switch',
  'checkbox',
  'radio',
  'menuitem',
]);

/**
 * Determina si el destino de un evento de teclado es un control interactivo
 * que debe recibir Espacio/Enter de forma nativa (sin ser secuestrado por atajos globales).
 */
export function isInteractiveKeyTarget({ targetTag = '', targetRole = '', isContentEditable = false } = {}) {
  if (isContentEditable) return true;
  if (INTERACTIVE_TAGS.has(String(targetTag).toUpperCase())) return true;
  if (INTERACTIVE_ROLES.has(String(targetRole).toLowerCase())) return true;
  return false;
}

/**
 * En fase 'paused', solo Espacio sin diálogo abierto ni control interactivo enfocado
 * debe reanudar la partida. Si el foco está en un botón (Reanudar, Ajustes, Sonido, etc.),
 * el botón se activa una sola vez de forma nativa.
 */
export function shouldGlobalPauseResumeKey({
  key = '',
  targetTag = '',
  targetRole = '',
  isContentEditable = false,
  hasOpenDialog = false,
} = {}) {
  if (hasOpenDialog) return false;
  if (isInteractiveKeyTarget({ targetTag, targetRole, isContentEditable })) return false;
  return key === ' ';
}

/**
 * Helpers puros para el borrador de Letras y Deshacer vaciado por ID de ficha
 * (conserva orden, tildes y fichas exactas, incluidas letras repetidas como dos O).
 */
export function clearLettersDraftState(letterTiles, wordSlots) {
  if (!Array.isArray(wordSlots) || wordSlots.length === 0) {
    return {
      letterTiles: letterTiles.map((t) => ({ ...t })),
      wordSlots: [],
      undoDraft: null,
    };
  }
  const undoDraft = wordSlots.map((s) => ({ tileId: s.tileId, char: s.char }));
  const freedIds = new Set(undoDraft.map((s) => s.tileId));
  const nextTiles = letterTiles.map((t) =>
    freedIds.has(t.id) ? { ...t, used: false } : { ...t }
  );
  return {
    letterTiles: nextTiles,
    wordSlots: [],
    undoDraft,
  };
}

export function undoLettersDraftState(letterTiles, undoDraft) {
  if (!Array.isArray(undoDraft) || undoDraft.length === 0) {
    return {
      letterTiles: letterTiles.map((t) => ({ ...t })),
      wordSlots: [],
      undoDraft: null,
    };
  }
  const restoredSlots = undoDraft.map((s) => ({ tileId: s.tileId, char: s.char }));
  const usedIds = new Set(restoredSlots.map((s) => s.tileId));
  const nextTiles = letterTiles.map((t) =>
    usedIds.has(t.id) ? { ...t, used: true } : { ...t }
  );
  return {
    letterTiles: nextTiles,
    wordSlots: restoredSlots,
    undoDraft: null,
  };
}

/**
 * Centraliza cuándo Letras está en modo resumen final (sustituye #letters-board
 * por veredicto de Letras con soluciones + 10 letras de solo lectura + Reiniciar · Nueva/Editar).
 * Distingue final real, validación pendiente, pausa, reparto y celebraciones en ronda abierta.
 */
export function isLettersResultMode({
  discipline = 'numbers',
  phase = 'welcome',
  timerEnabled = true,
  timeLeft = 0,
  lettersRevealed = false,
  lettersChecking = false,
  lettersCloseReason = null,
} = {}) {
  if (discipline !== 'letters') return false;
  if (phase !== 'playing') return false;
  if (lettersChecking) return false;
  if (lettersRevealed || lettersCloseReason) return true;
  return Boolean(timerEnabled && timeLeft === 0);
}

/**
 * Criterio único de resultado definitivo compartido por la barra inferior (#bottom-actions),
 * los atajos de teclado (S, R, N) y openSolverModal().
 */
export function isRoundDefinitivelyFinished({
  discipline = 'numbers',
  phase = 'welcome',
  timerEnabled = true,
  timeLeft = 0,
  exactReached = false,
  numbersCloseReason = null,
  numbersAbandoned = false,
  numbersFinishedManually = false,
  lettersRevealed = false,
  lettersChecking = false,
  lettersCloseReason = null,
} = {}) {
  if (phase !== 'playing') return false;
  if (discipline === 'letters') {
    if (lettersChecking) return false;
    return Boolean(
      lettersRevealed || lettersCloseReason || (timerEnabled && timeLeft === 0)
    );
  }
  if (discipline === 'numbers') {
    return Boolean(
      exactReached ||
        numbersCloseReason ||
        numbersAbandoned ||
        numbersFinishedManually ||
        (timerEnabled && timeLeft === 0)
    );
  }
  return false;
}

/**
 * Determina si el reloj de la ronda actual puede arrancar.
 * Nunca bloquea Letras por banderas residuales de cierre de Cifras (ni viceversa).
 */
export function canStartRoundTimer({
  timerEnabled = true,
  phase = 'welcome',
  isFinished = false,
} = {}) {
  return Boolean(timerEnabled && phase === 'playing' && !isFinished);
}

/**
 * Cuenta las letras reales de una palabra evaluada (tildes y Ñ cuentan como 1 letra).
 */
export function countWordLetters(word) {
  if (!word || typeof word !== 'string') return 0;
  return [...word.trim().normalize('NFC')].length;
}

/**
 * Etiqueta de longitud en singular/plural ("1 letra" / "5 letras").
 */
export function formatLetterCountLabel(count) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  return n === 1 ? '1 letra' : `${n} letras`;
}

const ACUTE_VOWELS = new Set(['á', 'é', 'í', 'ó', 'ú']);

/**
 * Compara carácter a carácter (tras normalizar a NFC) la palabra introducida
 * y la sugerencia real del diccionario, distinguiendo tilde aguda y diéresis.
 */
export function diagnoseDiacriticMismatch(rawWord, suggestion) {
  const raw = String(rawWord ?? '').normalize('NFC').trim().toLowerCase();
  const sug = String(suggestion ?? '').normalize('NFC').trim().toLowerCase();
  const sugUp = sug.toUpperCase();

  let missingAcute = 0;
  let extraAcute = 0;
  let missingDia = 0;
  let extraDia = 0;
  let acuteInsteadOfDia = 0;

  const len = Math.min(raw.length, sug.length);
  for (let i = 0; i < len; i++) {
    const r = raw[i];
    const s = sug[i];
    if (r === s) continue;
    const rAcute = ACUTE_VOWELS.has(r);
    const sAcute = ACUTE_VOWELS.has(s);
    const rDia = r === 'ü';
    const sDia = s === 'ü';

    if (r === 'ú' && s === 'ü') {
      acuteInsteadOfDia++;
      extraAcute++;
      missingDia++;
      continue;
    }
    if (sAcute && !rAcute) missingAcute++;
    if (rAcute && !sAcute) extraAcute++;
    if (sDia && !rDia) missingDia++;
    if (rDia && !sDia) extraDia++;
  }

  // Caso 1: faltaban diéresis y tilde (ej. ARGUIA -> ARGÜÍA)
  if (missingDia > 0 && missingAcute > 0 && extraDia === 0 && extraAcute === 0) {
    return {
      kind: 'both',
      headline: '¡Ay, faltaban la diéresis y la tilde!',
      correction: `Se escribe «${sugUp}».`,
      liveHint: '⚠ Revisa la diéresis y la tilde.',
      srPrefix: 'Error de diéresis y acentuación: ',
    };
  }

  // Caso 2: tilde aguda en lugar de diéresis (ej. PINGÚINO -> PINGÜINO)
  if (acuteInsteadOfDia > 0 && missingAcute === 0 && extraDia === 0 && extraAcute === acuteInsteadOfDia && missingDia === acuteInsteadOfDia) {
    return {
      kind: 'diaeresis',
      headline: '¡Ay, ahí iba una diéresis!',
      correction: `Se escribe «${sugUp}».`,
      liveHint: '⚠ Revisa la diéresis.',
      srPrefix: 'Error de diéresis: ',
    };
  }

  // Caso 3: diferencia exclusiva de diéresis
  if (missingAcute === 0 && extraAcute === 0 && (missingDia > 0 || extraDia > 0)) {
    if (missingDia > 0 && extraDia === 0) {
      return {
        kind: 'diaeresis',
        headline: '¡Ay, faltaba la diéresis!',
        correction: `Se escribe «${sugUp}».`,
        liveHint: '⚠ Revisa la diéresis.',
        srPrefix: 'Error de diéresis: ',
      };
    }
    if (extraDia > 0 && missingDia === 0) {
      return {
        kind: 'diaeresis',
        headline: '¡Ay, sobraba la diéresis!',
        correction: `«${sugUp}» se escribe sin diéresis.`,
        liveHint: '⚠ Revisa la diéresis.',
        srPrefix: 'Error de diéresis: ',
      };
    }
    return {
      kind: 'diaeresis',
      headline: '¡Ay, la diéresis iba en otra letra!',
      correction: `Se escribe «${sugUp}».`,
      liveHint: '⚠ Revisa la diéresis.',
      srPrefix: 'Error de diéresis: ',
    };
  }

  // Caso 4: diferencia exclusiva de tilde aguda (conservar verbatim las 3 frases)
  if (missingDia === 0 && extraDia === 0 && (missingAcute > 0 || extraAcute > 0)) {
    if (extraAcute > 0 && missingAcute === 0) {
      return {
        kind: 'accent',
        headline: '¡Ay, sobraba la tilde!',
        correction: /[ÁÉÍÓÚ]/.test(sugUp) ? `Se escribe «${sugUp}».` : `«${sugUp}» se escribe sin tilde.`,
        liveHint: '⚠ Revisa la tilde.',
        srPrefix: 'Error de acentuación: ',
      };
    }
    if (missingAcute > 0 && extraAcute === 0) {
      return {
        kind: 'accent',
        headline: '¡Ay, faltaba la tilde!',
        correction: `Se escribe «${sugUp}».`,
        liveHint: '⚠ Revisa la tilde.',
        srPrefix: 'Error de acentuación: ',
      };
    }
    return {
      kind: 'accent',
      headline: '¡Ay, la tilde iba en otra letra!',
      correction: `Se escribe «${sugUp}».`,
      liveHint: '⚠ Revisa la tilde.',
      srPrefix: 'Error de acentuación: ',
    };
  }

  // Caso 5: combinación ambigua o poco habitual -> frase neutra con sugerencia real
  return {
    kind: 'diacritic',
    headline: '¡Ay, revisa las tildes o la diéresis!',
    correction: `Se escribe «${sugUp}».`,
    liveHint: '⚠ Revisa las tildes o la diéresis.',
    srPrefix: 'Error ortográfico: ',
  };
}

/**
 * Invitación contextual del pie de tarjeta para abrir el solucionador.
 * Nunca anuncia alternativas no comprobadas ni revela palabras/pasos antes de pulsar.
 */
export function getLettersSolverInvitation({
  maxLength = 0,
  maxWordsCount = 0,
  otherMaxWordsCount = 0,
  playerMatchedMax = false,
  dictionaryLoaded = true,
} = {}) {
  if (!dictionaryLoaded) {
    return { show: true, label: 'Ver soluciones', compactLabel: 'Ver soluciones', excludePlayerWord: false };
  }
  if (maxLength < 5 || maxWordsCount <= 0) {
    return { show: false, label: '', compactLabel: '', excludePlayerWord: false };
  }
  if (playerMatchedMax) {
    if (otherMaxWordsCount > 0) {
      return {
        show: true,
        label: `Ver otras de ${maxLength} letras`,
        compactLabel: 'Ver las más largas',
        excludePlayerWord: true,
      };
    }
    return {
      show: true,
      label: 'Ver soluciones',
      compactLabel: 'Ver soluciones',
      excludePlayerWord: false,
    };
  }
  if (maxWordsCount === 1) {
    return {
      show: true,
      label: `Ver la palabra de ${maxLength} letras`,
      compactLabel: 'Ver la más larga',
      excludePlayerWord: false,
    };
  }
  return {
    show: true,
    label: `Ver palabras de ${maxLength} letras`,
    compactLabel: 'Ver las más largas',
    excludePlayerWord: false,
  };
}

/**
 * Invitación contextual del pie de la tarjeta de Cifras.
 */
export function getNumbersSolverInvitation({
  target = 0,
  playerExact = false,
  solverExact = false,
  solverExhaustive = true,
} = {}) {
  if (playerExact) {
    return { show: true, label: 'Ver solución paso a paso', compactLabel: 'Ver solución' };
  }
  if (solverExact) {
    return { show: true, label: `Ver cómo llegar al ${target}`, compactLabel: 'Ver solución' };
  }
  if (solverExhaustive) {
    return { show: true, label: 'Ver la mejor aproximación', compactLabel: 'Ver solución' };
  }
  return { show: true, label: 'Ver el cálculo encontrado', compactLabel: 'Ver solución' };
}

/**
 * Envoltorio seguro sobre localStorage con respaldo en memoria (A6).
 * Protege tanto la obtención de la referencia (p. ej. getter que lanza SecurityError)
 * como getItem/setItem fallidos, conservando las elecciones durante la sesión.
 */
export function createSafeStorage(getStorage = () => globalThis?.localStorage) {
  const memory = new Map();
  const unsaved = new Set();
  const resolveStorage = () => {
    try {
      return typeof getStorage === 'function' ? getStorage() : null;
    } catch {
      return null;
    }
  };
  return {
    getItem(key) {
      const k = String(key);
      if (unsaved.has(k)) return memory.get(k);
      const st = resolveStorage();
      if (st && typeof st.getItem === 'function') {
        try {
          const val = st.getItem(k);
          if (val !== null && val !== undefined) return val;
        } catch {
          // Fallback a memoria
        }
      }
      return memory.has(k) ? memory.get(k) : null;
    },
    setItem(key, value) {
      const k = String(key);
      const v = String(value);
      memory.set(k, v);
      unsaved.add(k);
      const st = resolveStorage();
      if (st && typeof st.setItem === 'function') {
        try {
          st.setItem(k, v);
          unsaved.delete(k);
          return true;
        } catch {
          return false;
        }
      }
      return false;
    },
  };
}

/**
 * Resuelve las reglas efectivas para una ronda nueva a partir de las preferencias
 * guardadas y el modo ('solo' | 'live'). En Directo el reloj de TV siempre está activo.
 */
export function resolveEffectiveRoundRules(prefs = {}, mode = 'solo') {
  const infiniteTime = Boolean(prefs.infiniteTime);
  return {
    timerEnabled: !(infiniteTime && mode === 'solo'),
    infiniteTime,
    largeCount: prefs.largeCount ?? 'auto',
    vowelCount: prefs.vowelCount ?? 'auto',
    askVowelsEachRound:
      typeof prefs.askVowelsEachRound === 'boolean' ? prefs.askVowelsEachRound : true,
    requireAccents:
      typeof prefs.requireAccents === 'boolean' ? prefs.requireAccents : true,
    liveValidateWords: Boolean(prefs.liveValidateWords),
  };
}

/**
 * Calcula el estado habilitado y los textos descriptivos de los ajustes que
 * dependen de otras opciones (vocales por defecto y sonido al tocar fichas).
 */
export function getDependentSettingsState({
  askVowelsEachRound = true,
  soundEnabled = true,
} = {}) {
  const vowelsDisabled = Boolean(askVowelsEachRound);
  const uiSoundsDisabled = !soundEnabled;
  return {
    vowelsDisabled,
    vowelsDescription: vowelsDisabled
      ? 'Para cambiar este valor, desactiva “Ofrecer número de vocales”'
      : 'Se usará en las nuevas rondas de Letras en Práctica',
    uiSoundsDisabled,
    uiSoundsDescription: uiSoundsDisabled
      ? 'Activa el sonido en la barra superior para usar esta opción'
      : 'Toque sutil al pulsar cifras, letras y operadores',
  };
}

const PLAIN_VOWELS = new Set(['A', 'E', 'I', 'O', 'U']);
const ACUTE_NON_U_MAP = { Á: 'A', É: 'E', Í: 'I', Ó: 'O' };

/**
 * Deriva los cinco estados exactos del botón contextual de acentuación en Letras
 * a partir de la última letra del borrador y de si la selección de vocal está activa.
 */
export function getLettersAccentButtonState({ lastChar = '', accentArmed = false } = {}) {
  if (accentArmed) {
    return {
      mode: 'cancel',
      glyph: '×',
      glyphType: 'cancel',
      label: 'Cancelar',
      ariaLabel: 'Cancelar selección de vocal',
      title: 'Cancelar selección de vocal (Esc)',
    };
  }

  const ch = String(lastChar ?? '').normalize('NFC').toUpperCase();

  if (PLAIN_VOWELS.has(ch)) {
    return {
      mode: 'acute',
      glyph: '´',
      glyphType: 'acute',
      label: 'Tilde',
      ariaLabel: `Tilde, acentuar ${ch}`,
      title: `Tilde, acentuar ${ch} (´)`,
    };
  }

  if (ACUTE_NON_U_MAP[ch]) {
    const plain = ACUTE_NON_U_MAP[ch];
    return {
      mode: 'remove-acute',
      glyph: '',
      glyphType: 'none',
      label: 'Quitar tilde',
      ariaLabel: `Quitar tilde, dejar ${plain}`,
      title: `Quitar tilde, dejar ${plain} (´)`,
    };
  }

  if (ch === 'Ú') {
    return {
      mode: 'diaeresis',
      glyph: '¨',
      glyphType: 'diaeresis',
      label: 'Diéresis',
      ariaLabel: 'Diéresis, cambiar Ú por Ü',
      title: 'Diéresis, cambiar Ú por Ü (´)',
    };
  }

  if (ch === 'Ü') {
    return {
      mode: 'remove-diaeresis',
      glyph: '',
      glyphType: 'none',
      label: 'Quitar diéresis',
      ariaLabel: 'Quitar diéresis, dejar U',
      title: 'Quitar diéresis, dejar U (´)',
    };
  }

  return {
    mode: 'select',
    glyph: '´',
    glyphType: 'acute',
    label: 'Tilde',
    ariaLabel: 'Tilde, elegir una vocal',
    title: 'Tilde, elegir una vocal (´)',
  };
}

/**
 * Durante la selección de vocal (accentArmed), cualquier consonante debe quedar
 * protegida frente a borrado, inserción o arrastre accidental.
 */
export function shouldBlockConsonantDuringAccentSelect({ accentArmed = false, char = '' } = {}) {
  if (!accentArmed) return false;
  const ch = String(char ?? '').normalize('NFC');
  return !/^[AEIOUÁÉÍÓÚÜ]$/i.test(ch);
}

/**
 * Caché por tirada para el solucionador de Cifras (Bloque 3):
 * reutiliza el resultado exacto/aproximado entre el cierre de ronda y la apertura
 * del modal de solución mientras coincidan fichas originales, objetivo y opciones.
 */
export function createNumbersSolutionCache(solverFn) {
  let cachedKey = '';
  let cachedResult = null;
  const buildKey = (baseNumbers, target, options = {}) => {
    const sorted = Array.isArray(baseNumbers) ? baseNumbers.map(Number).sort((a, b) => a - b) : [];
    const maxNodes = options && typeof options.maxNodes === 'number' ? options.maxNodes : 'default';
    return `${sorted.join(',')}|${Number(target)}|${maxNodes}`;
  };
  return {
    getOrSolve(baseNumbers, target, options) {
      const key = buildKey(baseNumbers, target, options);
      if (cachedResult && cachedKey === key) {
        return { ...cachedResult, fromCache: true };
      }
      const res = options ? solverFn(baseNumbers, target, options) : solverFn(baseNumbers, target);
      cachedKey = key;
      cachedResult = res;
      return { ...res, fromCache: false };
    },
    clear() {
      cachedKey = '';
      cachedResult = null;
    },
  };
}

/**
 * Decide si tras una comprobación asíncrona de palabra se debe limpiar el borrador (A5).
 * Solo se limpia si seguimos en la misma ronda, misma disciplina, fase activa y
 * el jugador no ha modificado el borrador desde el instante del envío.
 */
export function shouldClearLettersDraftAfterAsyncSubmit({
  submitRoundToken,
  currentRoundToken,
  submitDraftRev,
  currentDraftRev,
  discipline = 'letters',
  phase = 'playing',
  roundClosed = false,
} = {}) {
  return (
    submitRoundToken === currentRoundToken &&
    submitDraftRev === currentDraftRev &&
    discipline === 'letters' &&
    phase === 'playing' &&
    !roundClosed
  );
}

/**
 * Función pura única para calcular la mejor aproximación del jugador en Cifras.
 * - Solo considera resultados derivados presentes (incluidos intermedios ya usados).
 * - Nunca elige fichas originales ni operaciones deshechas.
 * - Respeta el primer resultado en caso de empate.
 */
export function getBestDerivedNumbersResult(tiles, target) {
  if (!Array.isArray(tiles) || typeof target !== 'number') return null;
  let best = null;
  for (const t of tiles) {
    if (!t || !t.isDerived) continue;
    const diff = Math.abs(t.value - target);
    if (!best || diff < best.diff) {
      best = {
        value: t.value,
        diff,
        exact: diff === 0,
        tileId: t.id ?? null,
      };
    }
  }
  return best;
}

/**
 * Determina si debe mostrarse el cierre rápido de Cifras ("Plantarme con N"):
 * - Activo en Práctica y Directo, con y sin reloj.
 * - Solo con al menos una operación completa y sin exacto.
 */
export function canShowNumbersQuickFinish({
  discipline = 'numbers',
  phase = 'welcome',
  isFinished = false,
  exactReached = false,
  bestDerived = null,
} = {}) {
  return Boolean(
    discipline === 'numbers' &&
      phase === 'playing' &&
      !isFinished &&
      !exactReached &&
      bestDerived &&
      !bestDerived.exact
  );
}

/**
 * Cabecera del menú único de ronda (Pausa con reloj / Opciones sin reloj).
 */
export function formatRoundMenuHeader({ timerEnabled = true, timeLeft = 0 } = {}) {
  if (!timerEnabled) {
    return { title: 'Opciones', subtitle: 'Sin límite de tiempo' };
  }
  const sec = Math.max(0, Math.floor(Number(timeLeft) || 0));
  return {
    title: 'En pausa',
    subtitle: sec === 1 ? '1 segundo restante' : `${sec} segundos restantes`,
  };
}

/**
 * Acciones del menú único de ronda en orden y posición relativa fijos.
 */
export function getRoundMenuActions({
  discipline = 'numbers',
  mode = 'solo',
  timerEnabled = true,
} = {}) {
  const isLive = mode === 'live';
  return [
    {
      id: 'resume',
      label: timerEnabled ? 'Reanudar' : 'Continuar',
      icon: 'play',
    },
    {
      id: 'restart',
      label: 'Reiniciar ronda',
      icon: 'restart',
    },
    {
      id: 'next',
      label: isLive
        ? discipline === 'letters'
          ? 'Editar letras'
          : 'Editar fichas'
        : 'Nueva ronda',
      icon: isLive ? 'pencil' : 'next',
    },
    {
      id: 'finish',
      label: 'Finalizar ronda',
      icon: 'flag',
    },
  ];
}

/**
 * Permisos de atajos de ronda (S, R, N):
 * - S solo abre solución en resultados definitivos.
 * - R solo reinicia en pausa o resultados.
 * - N solo lanza nueva ronda en Práctica (nunca en Directo) y solo en pausa o resultados.
 * - En Letras jugando, S/R/N nunca interceptan la escritura de letras.
 */
export function canExecuteRoundShortcut({
  key = '',
  discipline = 'numbers',
  mode = 'solo',
  phase = 'welcome',
  isFinished = false,
  hasOpenDialog = false,
  interactiveTarget = false,
  allowResultButtonFocus = false,
  canSolve = true,
  canRestart = true,
} = {}) {
  if (hasOpenDialog) return { allow: false, action: null };
  if (interactiveTarget && !allowResultButtonFocus) return { allow: false, action: null };
  const lower = String(key).toLowerCase();
  if (discipline === 'letters' && phase === 'playing' && !isFinished) {
    return { allow: false, action: null };
  }
  if (lower === 's') {
    return isFinished && canSolve ? { allow: true, action: 'solve' } : { allow: false, action: null };
  }
  if (lower === 'r') {
    return (phase === 'paused' || isFinished) && canRestart
      ? { allow: true, action: 'restart' }
      : { allow: false, action: null };
  }
  if (lower === 'n') {
    return mode === 'solo' && (phase === 'paused' || isFinished)
      ? { allow: true, action: 'next' }
      : { allow: false, action: null };
  }
  return { allow: false, action: null };
}

/**
 * Fuente única de verdad para la acción principal de Letras (#btn-letter-submit).
 * Compartida por renderizado, clic/puntero y teclado. Nunca deduce por texto del botón.
 */
export function computeLettersPrimaryAction({
  discipline = 'numbers',
  phase = 'welcome',
  timerEnabled = true,
  timeLeft = 0,
  liveValidateWords = false,
  lockedWord = '',
  foundWordsCount = 0,
  draftLen = 0,
  lettersRevealed = false,
  lettersChecking = false,
  lettersCloseReason = null,
  accentArmed = false,
  isDragging = false,
  hasOpenDialog = false,
  minLength = 5,
} = {}) {
  const idle = {
    kind: 'none',
    enabled: false,
    label: 'Registrar palabra',
    ariaLabel: 'Registrar palabra',
    icon: 'bookmark',
    isShorterReplace: false,
  };

  if (
    discipline !== 'letters' ||
    phase !== 'playing' ||
    lettersRevealed ||
    lettersChecking ||
    Boolean(lettersCloseReason) ||
    hasOpenDialog ||
    (timerEnabled && timeLeft === 0)
  ) {
    return idle;
  }

  // Tiempo infinito: flujo existente intacto
  if (!timerEnabled) {
    return {
      kind: 'register',
      enabled: draftLen >= minLength,
      label: 'Registrar palabra',
      ariaLabel: 'Registrar palabra',
      icon: 'bookmark',
      isShorterReplace: false,
    };
  }

  // Modo validación inmediata con reloj
  if (liveValidateWords) {
    if (draftLen === 0 && foundWordsCount > 0) {
      return {
        kind: 'finish',
        enabled: !isDragging && !accentArmed,
        label: 'Finalizar ronda',
        ariaLabel: 'Finalizar ronda',
        icon: 'flag',
        isShorterReplace: false,
      };
    }
    return {
      kind: 'register',
      enabled: draftLen >= minLength,
      label: 'Registrar palabra',
      ariaLabel: 'Registrar palabra',
      icon: 'bookmark',
      isShorterReplace: false,
    };
  }

  // Modo validación diferida con reloj
  if (lockedWord) {
    if (draftLen === 0) {
      return {
        kind: 'finish',
        enabled: !isDragging && !accentArmed,
        label: 'Finalizar ronda',
        ariaLabel: 'Finalizar ronda',
        icon: 'flag',
        isShorterReplace: false,
      };
    }
    if (draftLen < minLength) {
      return {
        kind: 'register',
        enabled: false,
        label: 'Registrar palabra',
        ariaLabel: 'Registrar palabra',
        icon: 'bookmark',
        isShorterReplace: false,
      };
    }
    const oldLen = lockedWord.length;
    const isShorterReplace = draftLen < oldLen;
    const label = `Sustituir ${oldLen} por ${draftLen} letras`;
    return {
      kind: 'substitute',
      enabled: true,
      label,
      ariaLabel: isShorterReplace
        ? `${label} (palabra más corta que la registrada)`
        : label,
      icon: 'swap',
      isShorterReplace,
    };
  }

  return {
    kind: 'register',
    enabled: draftLen >= minLength,
    label: 'Registrar palabra',
    ariaLabel: 'Registrar palabra',
    icon: 'bookmark',
    isShorterReplace: false,
  };
}

/**
 * Guardia monotónica de 450 ms y captura de intención por pulsación para #btn-letter-submit.
 * - Solo arma la ventana al transicionar hacia 'finish' (nunca en repintados del reloj).
 * - Descarta activaciones iniciadas dentro de la ventana aunque se suelten después.
 * - Descarta si cambia la intención o el roundToken entre pointerdown y click.
 */
export function createLettersFinishGuard(windowMs = 450) {
  let lastKind = 'none';
  let guardUntil = 0;
  let pendingPress = null;

  return {
    reset() {
      lastKind = 'none';
      guardUntil = 0;
      pendingPress = null;
    },
    syncActionKind(nextKind, now = performance.now()) {
      if (nextKind === 'finish' && lastKind !== 'finish') {
        guardUntil = now + windowMs;
      } else if (nextKind !== 'finish') {
        guardUntil = 0;
      }
      lastKind = nextKind;
      return guardUntil;
    },
    beginPress(actionKind, roundToken, now = performance.now()) {
      pendingPress = { actionKind, roundToken, startedAt: now };
    },
    clearPress() {
      pendingPress = null;
    },
    canExecute({ currentKind, enabled = true, roundToken, now = performance.now(), fromPointer = false } = {}) {
      const press = pendingPress;
      pendingPress = null;

      if (!enabled || currentKind === 'none') {
        return { allow: false, reason: 'disabled' };
      }

      if (fromPointer && press) {
        if (press.roundToken !== roundToken) {
          return { allow: false, reason: 'round-changed' };
        }
        if (press.actionKind !== currentKind) {
          return { allow: false, reason: 'intent-changed' };
        }
        if (currentKind === 'finish' && press.startedAt < guardUntil) {
          return { allow: false, reason: 'guard-window' };
        }
        return { allow: true, actionKind: currentKind };
      }

      if (currentKind === 'finish' && now < guardUntil) {
        return { allow: false, reason: 'guard-window' };
      }

      return { allow: true, actionKind: currentKind };
    },
    getState() {
      return { lastKind, guardUntil, pendingPress: pendingPress ? { ...pendingPress } : null };
    },
  };
}

/**
 * Calcula el índice de inserción (0..centersX.length) sobre la secuencia virtual
 * de centros de letras (sin la ficha arrastrada si ya procedía del borrador),
 * con histéresis horizontal para evitar saltos en los límites.
 */
export function computeLettersInsertIndex(
  centersX,
  pointerX,
  { prevIndex = -1, hysteresisPx = 4 } = {}
) {
  if (!Array.isArray(centersX) || centersX.length === 0) return 0;
  const n = centersX.length;

  let idx = 0;
  for (let i = 0; i < n; i++) {
    if (centersX[i] < pointerX) idx++;
    else break;
  }

  if (prevIndex >= 0 && prevIndex <= n && idx !== prevIndex && hysteresisPx > 0) {
    if (idx < prevIndex) {
      const boundary = centersX[prevIndex - 1];
      if (pointerX >= boundary - hysteresisPx) return prevIndex;
    } else {
      const boundary = centersX[prevIndex];
      if (pointerX <= boundary + hysteresisPx) return prevIndex;
    }
  }

  return idx;
}

/**
 * Inserta una ficha libre del atril en una posición concreta del borrador (0..wordSlots.length).
 * Conserva IDs exactos y el orden del atril.
 */
export function insertLetterTileIntoDraft(letterTiles, wordSlots, tileId, char, insertIndex) {
  const tile = letterTiles.find((t) => t.id === tileId);
  if (!tile || tile.used || wordSlots.length >= 10) {
    return { ok: false, changed: false, letterTiles, wordSlots, appliedIndex: -1 };
  }
  const appliedIndex = Math.max(0, Math.min(insertIndex, wordSlots.length));
  const nextTiles = letterTiles.map((t) => (t.id === tileId ? { ...t, used: true } : { ...t }));
  const nextSlots = wordSlots.map((s) => ({ ...s }));
  nextSlots.splice(appliedIndex, 0, { tileId, char });
  return {
    ok: true,
    changed: true,
    letterTiles: nextTiles,
    wordSlots: nextSlots,
    appliedIndex,
  };
}

/**
 * Mueve una letra del borrador a otra posición (índice sobre la secuencia virtual sin la ficha).
 * Desplaza las letras intermedias (no intercambia) y conserva tileId y char (tildes/diéresis/Ñ).
 */
export function moveLetterSlotInDraft(wordSlots, fromIndex, targetVirtualIndex) {
  if (
    !Array.isArray(wordSlots) ||
    fromIndex < 0 ||
    fromIndex >= wordSlots.length
  ) {
    return { ok: false, changed: false, wordSlots, appliedIndex: -1 };
  }
  const maxVirtual = wordSlots.length - 1;
  const appliedIndex = Math.max(0, Math.min(targetVirtualIndex, maxVirtual));
  if (appliedIndex === fromIndex) {
    return { ok: true, changed: false, wordSlots, appliedIndex };
  }
  const nextSlots = wordSlots.map((s) => ({ ...s }));
  const [moved] = nextSlots.splice(fromIndex, 1);
  nextSlots.splice(appliedIndex, 0, moved);
  return {
    ok: true,
    changed: true,
    wordSlots: nextSlots,
    appliedIndex,
  };
}

/**
 * Devuelve una letra del borrador a su casilla exacta del atril por tileId.
 */
export function returnLetterSlotToRack(letterTiles, wordSlots, slotIndex) {
  if (!Array.isArray(wordSlots) || slotIndex < 0 || slotIndex >= wordSlots.length) {
    return { ok: false, changed: false, letterTiles, wordSlots, removed: null };
  }
  const nextSlots = wordSlots.map((s) => ({ ...s }));
  const [removed] = nextSlots.splice(slotIndex, 1);
  const nextTiles = letterTiles.map((t) =>
    t.id === removed.tileId ? { ...t, used: false } : { ...t }
  );
  return {
    ok: true,
    changed: true,
    letterTiles: nextTiles,
    wordSlots: nextSlots,
    removed,
  };
}

/**
 * Calcula cuántas copias quedan disponibles de cada valor oficial dado un array
 * de 6 entradas crudas (strings o números), opcionalmente excluyendo un índice.
 */
export function getRemainingDeckCounts(rawTiles, excludeIndex = -1) {
  const remaining = { ...OFFICIAL_DECK_LIMITS };
  for (let i = 0; i < rawTiles.length; i++) {
    if (i === excludeIndex) continue;
    const raw = String(rawTiles[i] ?? '').trim();
    if (!raw || !/^\d+$/.test(raw)) continue;
    const v = Number(raw);
    if (isOfficialTileValue(v) && remaining[v] > 0) {
      remaining[v]--;
    }
  }
  return remaining;
}

/**
 * Validación centralizada para Cifras en directo (botones, teclado y pegado).
 * Exige 6 fichas del mazo oficial (máx. 2 de 1–10, máx. 1 de 25/50/75/100)
 * y un objetivo entero entre 101 y 999.
 * Señala las posiciones erróneas concretas y conserva las válidas.
 */
export function validateLiveNumbersInput(rawTiles, rawTarget) {
  const list = Array.isArray(rawTiles) ? rawTiles : [];
  const nums = [];
  const invalidSlots = [];
  const usedCounts = {};
  let firstTileError = '';

  for (let i = 0; i < 6; i++) {
    const raw = String(list[i] ?? '').trim();
    if (!raw || !/^\d+$/.test(raw)) {
      invalidSlots.push(i);
      if (!firstTileError) firstTileError = `Falta una ficha válida en la posición ${i + 1}.`;
      continue;
    }
    const v = Number(raw);
    if (!isOfficialTileValue(v)) {
      invalidSlots.push(i);
      if (!firstTileError) {
        firstTileError = `La ficha ${v} (posición ${i + 1}) no pertenece al mazo oficial (1–10, 25, 50, 75, 100).`;
      }
      continue;
    }
    const nextCount = (usedCounts[v] || 0) + 1;
    if (nextCount > OFFICIAL_DECK_LIMITS[v]) {
      invalidSlots.push(i);
      if (!firstTileError) {
        const maxCopy = OFFICIAL_DECK_LIMITS[v];
        firstTileError =
          maxCopy === 1
            ? `Solo puede haber un ${v} en el mazo (posición ${i + 1}).`
            : `Como máximo puede haber ${maxCopy} fichas de ${v} (posición ${i + 1}).`;
      }
      continue;
    }
    usedCounts[v] = nextCount;
    nums.push(v);
  }

  const targetStr = String(rawTarget ?? '').trim();
  const targetNum = /^\d+$/.test(targetStr) ? Number(targetStr) : NaN;
  const targetValid = isValidTargetValue(targetNum);

  let errorMessage = '';
  if (invalidSlots.length > 0 && !targetValid) {
    errorMessage = `${firstTileError} El objetivo debe estar entre ${MIN_TARGET} y ${MAX_TARGET}.`;
  } else if (invalidSlots.length > 0) {
    errorMessage = firstTileError;
  } else if (!targetValid) {
    errorMessage = `El objetivo debe ser un número entero entre ${MIN_TARGET} y ${MAX_TARGET}.`;
  }

  return {
    valid: invalidSlots.length === 0 && targetValid && nums.length === 6,
    nums,
    target: targetValid ? targetNum : null,
    invalidSlots,
    targetValid,
    errorMessage,
  };
}

/**
 * Evalúa una operación aritmética de Cifras según las reglas oficiales.
 */
export function computeNumbersOp(a, op, b) {
  switch (op) {
    case '+':
      return { ok: true, result: a + b };
    case '−':
    case '-':
      if (a - b <= 0) {
        return { ok: false, reason: 'El resultado debe ser mayor que 0' };
      }
      return { ok: true, result: a - b };
    case '×':
    case '*':
      return { ok: true, result: a * b };
    case '÷':
    case '/':
      if (b === 0 || a % b !== 0) {
        return { ok: false, reason: 'Solo divisiones exactas' };
      }
      return { ok: true, result: a / b };
    default:
      return { ok: false, reason: 'Operación no válida' };
  }
}

/**
 * Borra una operación y en cascada todas las posteriores que consuman su resultado,
 * devolviendo los nuevos arrays de fichas y pasos con las fichas liberadas.
 */
export function removeStepWithCascade(tiles, steps, stepId) {
  if (!steps.some((s) => s.id === stepId)) {
    return { tiles, steps, removedStepIds: new Set(), removedTileIds: new Set() };
  }

  const removedStepIds = new Set([stepId]);
  const removedTileIds = new Set();
  for (const st of steps) {
    if (removedStepIds.has(st.id) || removedTileIds.has(st.aId) || removedTileIds.has(st.bId)) {
      removedStepIds.add(st.id);
      removedTileIds.add(st.resultTileId);
    }
  }

  const removedSteps = steps.filter((s) => removedStepIds.has(s.id));
  const nextSteps = steps.filter((s) => !removedStepIds.has(s.id));
  const nextTiles = tiles
    .filter((t) => !removedTileIds.has(t.id))
    .map((t) => ({ ...t }));

  const byId = new Map(nextTiles.map((t) => [t.id, t]));
  for (let i = removedSteps.length - 1; i >= 0; i--) {
    const st = removedSteps[i];
    if (!removedTileIds.has(st.aId) && byId.has(st.aId)) {
      byId.get(st.aId).used = false;
    }
    if (!removedTileIds.has(st.bId) && byId.has(st.bId)) {
      byId.get(st.bId).used = false;
    }
  }

  return { tiles: nextTiles, steps: nextSteps, removedStepIds, removedTileIds };
}

/**
 * Reloj puro basado en plazo real (deadline):
 * - Conserva milisegundos fraccionales al pausar
 * - Sincroniza sin ráfagas al volver de segundo plano
 * - Permite comprobar vencimiento antes de aceptar entradas
 * - Garantiza finalización única
 */
export function createRoundClock(durationSec = 45) {
  let remainingMs = Math.max(0, durationSec * 1000);
  let deadlineMs = null;
  let running = false;
  let ended = false;

  return {
    reset(sec) {
      remainingMs = Math.max(0, sec * 1000);
      deadlineMs = null;
      running = false;
      ended = false;
    },
    setRemainingMs(ms) {
      remainingMs = Math.max(0, ms);
      deadlineMs = null;
      running = false;
      ended = remainingMs === 0;
    },
    start(now = performance.now()) {
      if (ended || remainingMs <= 0) return false;
      deadlineMs = now + remainingMs;
      running = true;
      return true;
    },
    pause(now = performance.now()) {
      if (running && deadlineMs !== null) {
        remainingMs = Math.max(0, deadlineMs - now);
      }
      deadlineMs = null;
      running = false;
      return remainingMs;
    },
    sync(now = performance.now()) {
      if (running && deadlineMs !== null) {
        remainingMs = Math.max(0, deadlineMs - now);
      }
      const expired = remainingMs <= 0;
      if (expired) {
        running = false;
        deadlineMs = null;
      }
      const displaySeconds = expired ? 0 : Math.ceil(remainingMs / 1000);
      const msToNextTick = expired ? 0 : remainingMs % 1000 || 1000;
      return { remainingMs, displaySeconds, expired, msToNextTick, running };
    },
    isExpired(now = performance.now()) {
      const rem = running && deadlineMs !== null ? Math.max(0, deadlineMs - now) : remainingMs;
      return rem <= 0;
    },
    consumeEndOnce() {
      if (ended) return false;
      ended = true;
      running = false;
      deadlineMs = null;
      remainingMs = 0;
      return true;
    },
    consumeEndManually(now = performance.now()) {
      if (ended) {
        return { ok: false, expired: false, remainingMs };
      }
      const rem = running && deadlineMs !== null ? Math.max(0, deadlineMs - now) : remainingMs;
      if (rem <= 0) {
        return { ok: false, expired: true, remainingMs: 0 };
      }
      ended = true;
      running = false;
      deadlineMs = null;
      remainingMs = rem;
      return { ok: true, expired: false, remainingMs: rem };
    },
    getState() {
      return { remainingMs, deadlineMs, running, ended };
    },
  };
}

/**
 * Determina si una sesión en modo Directo se considera cerrada (terminada).
 * Nunca deduce cierre solo porque el reloj esté parado (pausa o borrador live-setup).
 */
export function isLiveRoundClosed(snap) {
  if (!snap || snap.phase === 'live-setup' || snap.phase === 'welcome') {
    return false;
  }
  const timeUp =
    (typeof snap.remainingMs === 'number' && snap.remainingMs <= 0) ||
    (typeof snap.timeLeft === 'number' && snap.timeLeft <= 0);

  if (snap.discipline === 'numbers') {
    return Boolean(
      snap.exactReached ||
        snap.numbersCloseReason ||
        snap.numbersAbandoned ||
        snap.numbersFinishedManually ||
        timeUp
    );
  }
  if (snap.discipline === 'letters') {
    return Boolean(snap.lettersRevealed || snap.lettersCloseReason || timeUp);
  }
  return false;
}

/**
 * Decide la acción al entrar en una disciplina en modo Directo:
 * - 'restore-round': hay una ronda activa o pausada (no cerrada)
 * - 'restore-draft': hay un formulario a medias sin enviar (live-setup)
 * - 'fresh-setup': no hay sesión o la anterior ya terminó -> limpiar y abrir vacío
 */
export function decideLiveEntryAction(savedSnap) {
  if (!savedSnap) return 'fresh-setup';
  if (savedSnap.phase === 'live-setup') return 'restore-draft';
  if (isLiveRoundClosed(savedSnap)) return 'fresh-setup';
  const hasActive =
    savedSnap.discipline === 'letters'
      ? Boolean(savedSnap.hasActiveLiveLetters)
      : Boolean(savedSnap.hasActiveLiveRound);
  return hasActive ? 'restore-round' : 'fresh-setup';
}

/* ==========================================================================
   Estado puro del flujo en 2 pasos de Cifras en directo (10 toques)
   ========================================================================== */

export function createLiveNumbersDraft() {
  return {
    step: 1, // 1: Elige las fichas | 2: Escribe el objetivo
    tiles: [null, null, null, null, null, null],
    editingSlot: null, // índice 0..5 cuando se sustituye una ficha concreta
    returnToStep2OnReplace: false, // true al venir de "Editar fichas"
    targetDigits: '',
    clearedTilesBackup: null, // permite "Deshacer vaciado" con 1 toque sin tocar el objetivo
  };
}

export function cloneLiveNumbersDraft(draft) {
  return {
    step: draft.step,
    tiles: draft.tiles.slice(),
    editingSlot: draft.editingSlot,
    returnToStep2OnReplace: Boolean(draft.returnToStep2OnReplace),
    targetDigits: draft.targetDigits,
    clearedTilesBackup: draft.clearedTilesBackup ? draft.clearedTilesBackup.slice() : null,
  };
}

export function getLiveDraftFilledCount(draft) {
  return draft.tiles.filter((v) => v !== null).length;
}

export function getLiveDraftActiveSlot(draft) {
  if (draft.editingSlot !== null) return draft.editingSlot;
  const firstEmpty = draft.tiles.indexOf(null);
  return firstEmpty; // -1 si las 6 están llenas
}

export function getLiveDraftRemainingDeck(draft) {
  const excludeIdx = draft.editingSlot !== null ? draft.editingSlot : -1;
  return getRemainingDeckCounts(
    draft.tiles.map((v) => (v === null ? '' : String(v))),
    excludeIdx
  );
}

/**
 * Selecciona una ficha del mazo oficial en el paso 1.
 * Devuelve { ok, autoAdvanced, replacedSlot, draft }.
 */
export function applyLiveTilePick(draft, rawVal) {
  const v = Number(rawVal);
  if (!isOfficialTileValue(v)) return { ok: false, autoAdvanced: false, draft };

  const targetIdx = getLiveDraftActiveSlot(draft);
  if (targetIdx < 0 || targetIdx >= 6) return { ok: false, autoAdvanced: false, draft };

  const remaining = getLiveDraftRemainingDeck(draft);
  if ((remaining[v] ?? 0) <= 0) return { ok: false, autoAdvanced: false, draft };

  const next = cloneLiveNumbersDraft(draft);
  const wasEditing = next.editingSlot !== null;
  next.tiles[targetIdx] = v;
  next.clearedTilesBackup = null;

  let autoAdvanced = false;
  if (wasEditing) {
    next.editingSlot = null;
    if (next.returnToStep2OnReplace && getLiveDraftFilledCount(next) === 6) {
      next.step = 2;
      next.returnToStep2OnReplace = false;
      autoAdvanced = true;
    }
  } else if (getLiveDraftFilledCount(next) === 6) {
    next.step = 2;
    next.returnToStep2OnReplace = false;
    autoAdvanced = true;
  }

  return { ok: true, autoAdvanced, replacedSlot: targetIdx, draft: next };
}

/**
 * Toca una casilla ocupada para sustituirla (o cancela si ya estaba activa).
 */
export function toggleLiveSlotEdit(draft, idx) {
  if (idx < 0 || idx >= 6) return draft;
  const next = cloneLiveNumbersDraft(draft);
  if (next.editingSlot === idx) {
    next.editingSlot = null;
    return next;
  }
  if (next.tiles[idx] !== null) {
    next.editingSlot = idx;
  } else {
    next.editingSlot = null;
  }
  return next;
}

/**
 * Borra la última ficha introducida (o la editada) sin tocar el objetivo.
 */
export function applyLiveTileBackspace(draft) {
  const next = cloneLiveNumbersDraft(draft);
  next.clearedTilesBackup = null;
  if (next.editingSlot !== null) {
    next.tiles[next.editingSlot] = null;
    next.editingSlot = null;
    next.returnToStep2OnReplace = false;
    return next;
  }
  for (let i = 5; i >= 0; i--) {
    if (next.tiles[i] !== null) {
      next.tiles[i] = null;
      next.returnToStep2OnReplace = false;
      return next;
    }
  }
  return next;
}

/**
 * Vacía las 6 fichas conservando el objetivo y guardando copia para "Deshacer vaciado".
 */
export function applyLiveTilesClear(draft) {
  if (getLiveDraftFilledCount(draft) === 0) return draft;
  const next = cloneLiveNumbersDraft(draft);
  next.clearedTilesBackup = next.tiles.slice();
  next.tiles = [null, null, null, null, null, null];
  next.editingSlot = null;
  next.returnToStep2OnReplace = false;
  return next;
}

export function applyLiveTilesUndoClear(draft) {
  if (!draft.clearedTilesBackup) return draft;
  const next = cloneLiveNumbersDraft(draft);
  next.tiles = next.clearedTilesBackup.slice();
  next.clearedTilesBackup = null;
  next.editingSlot = null;
  return next;
}

export function goToEditLiveTiles(draft) {
  const next = cloneLiveNumbersDraft(draft);
  next.step = 1;
  next.editingSlot = null;
  next.returnToStep2OnReplace = getLiveDraftFilledCount(next) === 6;
  return next;
}

export function applyTargetDigit(draft, digitChar) {
  if (!/^[0-9]$/.test(String(digitChar))) return draft;
  if (draft.targetDigits.length >= 3) return draft;
  const next = cloneLiveNumbersDraft(draft);
  next.targetDigits += String(digitChar);
  return next;
}

export function applyTargetBackspace(draft) {
  if (draft.targetDigits.length === 0) return draft;
  const next = cloneLiveNumbersDraft(draft);
  next.targetDigits = next.targetDigits.slice(0, -1);
  return next;
}

export function getLiveTargetStatus(draft) {
  const d = draft.targetDigits;
  if (d.length < 3) {
    return { ready: false, invalid: false, value: null, error: '' };
  }
  const num = Number(d);
  if (isValidTargetValue(num)) {
    return { ready: true, invalid: false, value: num, error: '' };
  }
  return {
    ready: false,
    invalid: true,
    value: null,
    error: `El objetivo debe estar entre ${MIN_TARGET} y ${MAX_TARGET}.`,
  };
}

/* ==========================================================================
   Ciclo de vida idempotente de visibilidad (Práctica vs En directo en iOS)
   ========================================================================== */

/**
 * Controlador puro e idempotente de entrada/salida de segundo plano:
 * - Evita doble procesamiento cuando llegan juntos visibilitychange + pagehide/pageshow.
 * - En Práctica con reloj corriendo: congela milisegundos exactos y pasa a pausa.
 * - En Directo con reloj corriendo: congela callbacks mientras está oculto y al volver
 *   descuenta una sola vez el tiempo real transcurrido (pared/monotónico), cerrando en
 *   silencio si venció o reanudando sin ráfagas de tics atrasados.
 * - Respeta pausa manual previa (también en Directo), modo sin tiempo, inicio, preparación,
 *   resultados y detiene cuentas previas (dealing) sin abrir pausa ni perder selección.
 */
export function createVisibilityLifecycleController() {
  let hidden = false;
  let snapshot = null;

  return {
    isHidden() {
      return hidden;
    },
    getSnapshot() {
      return snapshot ? { ...snapshot } : null;
    },
    reset() {
      hidden = false;
      snapshot = null;
    },
    onHide({
      mode = 'solo',
      discipline = 'numbers',
      phase = 'welcome',
      timerEnabled = true,
      isRoundFinished = false,
      roundToken = 0,
      clock = null,
      monoNowMs = 0,
      wallNowMs = 0,
    } = {}) {
      if (hidden) {
        return {
          handled: false,
          action: 'already-hidden',
          cutAudio: false,
          cancelDrag: false,
        };
      }
      hidden = true;

      if (phase === 'dealing') {
        snapshot = {
          kind: 'dealing',
          mode,
          discipline,
          roundToken,
          wallHiddenAtMs: wallNowMs,
          monoHiddenAtMs: monoNowMs,
        };
        return {
          handled: true,
          action: 'abort-dealing',
          cutAudio: true,
          cancelDrag: true,
        };
      }

      if (phase !== 'playing' || !timerEnabled || isRoundFinished || !clock) {
        const rem = clock ? clock.getState().remainingMs : 0;
        snapshot = {
          kind: 'preserve',
          mode,
          discipline,
          phase,
          roundToken,
          remainingMs: rem,
        };
        return {
          handled: true,
          action: 'preserve',
          remainingMs: rem,
          cutAudio: true,
          cancelDrag: true,
        };
      }

      // Jugando con reloj activo: obtener ms reales exactos sin redondear a segundos
      const remMs = clock.pause(monoNowMs);
      if (remMs <= 0) {
        snapshot = {
          kind: 'expired-on-hide',
          mode,
          discipline,
          roundToken,
          remainingMs: 0,
        };
        return {
          handled: true,
          action: 'expire-silently',
          remainingMs: 0,
          cutAudio: true,
          cancelDrag: true,
        };
      }

      if (mode === 'solo') {
        snapshot = {
          kind: 'solo-paused',
          mode,
          discipline,
          roundToken,
          remainingMs: remMs,
        };
        return {
          handled: true,
          action: 'pause-solo',
          remainingMs: remMs,
          cutAudio: true,
          cancelDrag: true,
        };
      }

      // Directo con reloj corriendo: guardar única referencia de pared y ms restantes
      snapshot = {
        kind: 'live-running',
        mode,
        discipline,
        roundToken,
        remainingMsAtHide: remMs,
        wallHiddenAtMs: wallNowMs,
        monoHiddenAtMs: monoNowMs,
      };
      return {
        handled: true,
        action: 'suspend-live',
        remainingMs: remMs,
        cutAudio: true,
        cancelDrag: true,
      };
    },
    onShow({
      mode = 'solo',
      discipline = 'numbers',
      phase = 'welcome',
      timerEnabled = true,
      isRoundFinished = false,
      roundToken = 0,
      clock = null,
      monoNowMs = 0,
      wallNowMs = 0,
    } = {}) {
      if (!hidden) {
        return { handled: false, action: 'already-visible' };
      }
      hidden = false;
      const snap = snapshot;
      snapshot = null;

      if (!snap || snap.roundToken !== roundToken || isRoundFinished) {
        return { handled: true, action: 'preserve' };
      }

      if (
        snap.kind === 'live-running' &&
        mode === 'live' &&
        phase === 'playing' &&
        timerEnabled &&
        clock
      ) {
        const wallDelta = Math.max(0, wallNowMs - snap.wallHiddenAtMs);
        const monoDelta = Math.max(0, monoNowMs - snap.monoHiddenAtMs);
        // Contempla congelación del reloj monotónico con pantalla bloqueada en iOS
        const elapsedMs = Math.min(
          snap.remainingMsAtHide,
          Math.max(wallDelta, monoDelta)
        );
        const nextRemMs = snap.remainingMsAtHide - elapsedMs;

        if (nextRemMs <= 0) {
          return {
            handled: true,
            action: 'expire-silently',
            remainingMs: 0,
          };
        }

        clock.setRemainingMs(nextRemMs);
        clock.start(monoNowMs);
        const syncSnap = clock.sync(monoNowMs);
        return {
          handled: true,
          action: 'resume-live',
          remainingMs: syncSnap.remainingMs,
          displaySeconds: syncSnap.displaySeconds,
          msToNextTick: syncSnap.msToNextTick,
        };
      }

      return {
        handled: true,
        action: 'preserve',
        remainingMs: clock ? clock.getState().remainingMs : 0,
      };
    },
  };
}

/* ==========================================================================
   Controlador de Audio Web compatible con otras apps (iOS / Spotify)
   ========================================================================== */

/**
 * Controlador determinista e inyectable de Web Audio + AudioSession:
 * - Usa un único AudioContext reutilizable, sin buffers silenciosos de mantenimiento.
 * - Configura navigator.audioSession.type = 'ambient' una sola vez antes de abrir audio,
 *   solo si hay soporte, la app está visible y el sonido general está activo.
 * - Con sonido silenciado (isSoundEnabled() === false), cero aperturas/reanudaciones
 *   y cero emisiones (incluso si se pasa force: true).
 * - Registra todas las fuentes activas y programadas para cortarlas al instante al
 *   ocultar, silenciar, pausar, reiniciar, cambiar de juego o recibir interrupción iOS.
 * - Evita carreras entre suspend() por inactividad, resume() y cambios de ronda.
 */
export function createGameAudioController({
  createContext = null,
  getAudioSession = null,
  isSoundEnabled = () => true,
  isPageVisible = () => true,
  isRoundActive = () => false,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
  idleSuspendMs = 1800,
} = {}) {
  let ctx = null;
  const bufferCache = new Map();
  const activeEntries = new Set();
  let generation = 0;
  let resumeSeq = 0;
  let idleTimerId = null;
  let ambientConfigured = false;
  let stateListenerBound = false;

  function clearIdleTimer() {
    if (idleTimerId !== null) {
      clearTimer(idleTimerId);
      idleTimerId = null;
    }
  }

  function tryConfigureAmbientSession() {
    if (ambientConfigured) return;
    if (!isSoundEnabled() || !isPageVisible()) return;
    const session = typeof getAudioSession === 'function' ? getAudioSession() : null;
    if (!session) return;
    try {
      if (session.type !== 'ambient') {
        session.type = 'ambient';
      }
      ambientConfigured = true;
    } catch {
      // Navegador sin soporte o propiedad de solo lectura: mantener comportamiento por defecto
    }
  }

  function cleanupEntry(entry) {
    if (!activeEntries.has(entry)) return;
    activeEntries.delete(entry);
    try {
      entry.source.onended = null;
    } catch {
      // Ignore
    }
    try {
      entry.source.disconnect();
    } catch {
      // Ignore
    }
    try {
      entry.gain?.disconnect();
    } catch {
      // Ignore
    }
  }

  function stopMatchingEntries(predicate = () => true) {
    for (const entry of Array.from(activeEntries)) {
      if (!predicate(entry)) continue;
      activeEntries.delete(entry);
      try {
        entry.source.onended = null;
      } catch {
        // Ignore
      }
      try {
        entry.source.stop(0);
      } catch {
        // Ignore already stopped
      }
      try {
        entry.source.disconnect();
      } catch {
        // Ignore
      }
      try {
        entry.gain?.disconnect();
      } catch {
        // Ignore
      }
    }
  }

  function scheduleIdleSuspendIfInactive() {
    clearIdleTimer();
    if (!ctx || isRoundActive()) return;
    const scheduledGen = generation;
    idleTimerId = setTimer(() => {
      idleTimerId = null;
      if (scheduledGen !== generation) return;
      if (!ctx || isRoundActive() || activeEntries.size > 0) return;
      if (ctx.state === 'running' && typeof ctx.suspend === 'function') {
        try {
          Promise.resolve(ctx.suspend()).catch(() => {});
        } catch {
          // Ignore synchronous errors
        }
      }
    }, Math.max(400, idleSuspendMs));
  }

  function bindContextStateChange(targetCtx) {
    if (stateListenerBound || !targetCtx) return;
    const handler = () => {
      if (!targetCtx || targetCtx !== ctx) return;
      // Si iOS interrumpe el motor de audio con la página visible, cortar fuentes afectadas sin pausar el juego
      if (targetCtx.state === 'interrupted') {
        generation++;
        clearIdleTimer();
        stopMatchingEntries(() => true);
      }
    };
    if (typeof targetCtx.addEventListener === 'function') {
      targetCtx.addEventListener('statechange', handler);
      stateListenerBound = true;
    } else if ('onstatechange' in targetCtx) {
      targetCtx.onstatechange = handler;
      stateListenerBound = true;
    }
  }

  function ensureContext({ fromUserGesture = false } = {}) {
    if (!isSoundEnabled() || !isPageVisible()) return null;
    clearIdleTimer();
    tryConfigureAmbientSession();

    try {
      if (!ctx || ctx.state === 'closed') {
        if (typeof createContext !== 'function') return null;
        stateListenerBound = false;
        ctx = createContext();
        if (!ctx) return null;
        bindContextStateChange(ctx);
      }

      // Una ronda nueva puede reutilizar un contexto ya activo antes de resolverse
      // el resume() pendiente. También en ese caso invalida la solicitud anterior.
      if (ctx.state === 'running') resumeSeq++;
      if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
        // Solo intentamos reanudar un contexto interrumpido desde un gesto válido o si ya estaba desbloqueado
        if (fromUserGesture || ctx.state === 'suspended') {
          const targetInstance = ctx;
          const reqSeq = ++resumeSeq;
          const resumeGen = generation;
          if (typeof targetInstance.resume === 'function') {
            Promise.resolve(targetInstance.resume())
              .then(() => {
                // B4: Una promesa antigua de resume() nunca debe suspender una activación más reciente
                if (reqSeq !== resumeSeq || targetInstance !== ctx) return;
                if (resumeGen !== generation || !isSoundEnabled() || !isPageVisible()) {
                  if (
                    targetInstance.state === 'running' &&
                    typeof targetInstance.suspend === 'function'
                  ) {
                    Promise.resolve(targetInstance.suspend()).catch(() => {});
                  }
                }
              })
              .catch(() => {});
          }
        }
      }
      return ctx;
    } catch {
      return null;
    }
  }

  function getOrBuildBuffer(targetCtx, key, sampleBuilder) {
    const sr = targetCtx.sampleRate || 44100;
    const fullKey = `${sr}:${key}`;
    if (!bufferCache.has(fullKey)) {
      const samples = sampleBuilder(sr);
      const buf = targetCtx.createBuffer(1, samples.length, sr);
      if (typeof buf.copyToChannel === 'function') {
        buf.copyToChannel(samples, 0);
      } else if (typeof buf.getChannelData === 'function') {
        buf.getChannelData(0).set(samples);
      }
      bufferCache.set(fullKey, buf);
    }
    return bufferCache.get(fullKey);
  }

  return {
    getSampleRate() {
      return ctx?.sampleRate || 44100;
    },
    getContext() {
      return ctx;
    },
    getActiveCount() {
      return activeEntries.size;
    },
    getGeneration() {
      return generation;
    },
    unlockFromGesture() {
      if (!isSoundEnabled() || !isPageVisible()) return false;
      const c = ensureContext({ fromUserGesture: true });
      return Boolean(c);
    },
    play(
      key,
      sampleBuilder,
      {
        delaySec = 0,
        tag = 'round',
        roundToken = 0,
        fromUserGesture = false,
        gainValue = 0.85,
      } = {}
    ) {
      // Con silencio general o página oculta: cero aperturas y cero sonidos (incluso con force)
      if (!isSoundEnabled() || !isPageVisible()) return null;
      const targetCtx = ensureContext({ fromUserGesture });
      if (!targetCtx) return null;
      // Si el contexto sigue interrumpido y no vino de un gesto capaz de reanudarlo, descartar sin encolar sonidos vencidos
      if (targetCtx.state === 'interrupted' && !fromUserGesture) {
        return null;
      }

      try {
        const playGen = generation;
        const buf = getOrBuildBuffer(targetCtx, key, sampleBuilder);
        const src = targetCtx.createBufferSource();
        src.buffer = buf;
        const gain = targetCtx.createGain();
        gain.gain.value = gainValue;
        src.connect(gain);
        gain.connect(targetCtx.destination);

        const entry = {
          source: src,
          gain,
          tag,
          roundToken,
          generation: playGen,
        };
        activeEntries.add(entry);
        src.onended = () => {
          cleanupEntry(entry);
          if (activeEntries.size === 0 && !isRoundActive()) {
            scheduleIdleSuspendIfInactive();
          }
        };

        const startAt = delaySec > 0 ? (targetCtx.currentTime || 0) + delaySec : 0;
        src.start(startAt);

        if (!isRoundActive()) {
          scheduleIdleSuspendIfInactive();
        }
        return src;
      } catch {
        return null;
      }
    },
    cancelRoundSounds({ keepResult = false } = {}) {
      generation++;
      stopMatchingEntries((entry) => {
        if (keepResult && entry.tag === 'result') return false;
        return entry.tag === 'round' || entry.tag === 'preview' || (!keepResult && entry.tag === 'result');
      });
      if (!isRoundActive() && activeEntries.size === 0) {
        scheduleIdleSuspendIfInactive();
      }
    },
    stopPreviewSounds() {
      stopMatchingEntries((entry) => entry.tag === 'preview');
    },
    stopAllAndSuspend() {
      generation++;
      clearIdleTimer();
      stopMatchingEntries(() => true);
      if (ctx && (ctx.state === 'running' || ctx.state === 'suspended') && typeof ctx.suspend === 'function') {
        try {
          Promise.resolve(ctx.suspend()).catch(() => {});
        } catch {
          // Ignore
        }
      }
    },
    notifyRoundStateChanged() {
      if (isRoundActive()) {
        clearIdleTimer();
      } else if (activeEntries.size === 0) {
        scheduleIdleSuspendIfInactive();
      }
    },
  };
}
