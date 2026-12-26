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
        snap.numbersAbandoned ||
        snap.numbersFinishedManually ||
        timeUp
    );
  }
  if (snap.discipline === 'letters') {
    return Boolean(snap.lettersRevealed || timeUp);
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
