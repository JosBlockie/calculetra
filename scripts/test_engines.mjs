#!/usr/bin/env node
/**
 * Suite de regresión automatizada para los motores JavaScript de Calculetra (Fase 1):
 * - Reglas de Cifras: consumo/recuperación de fichas, cascada, divisiones exactas, resultados > 0
 * - Solucionador de Cifras (solver.js): exactos y aproximaciones óptimas
 * - Validación de mazo oficial en Directo y límites de objetivo (100/101/999/1000)
 * - Reloj por plazo real: pausa con fracciones, segundo plano sin ráfagas, vencimiento y cierre único
 * - Motor de Letras (letters-engine.js): Ñ, tildes, diéresis, repetidas, sustitución, fallos de red/HTML
 *
 * Uso: node scripts/test_engines.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
} from '../public/game-rules.js';
import { solveNumbers } from '../public/solver.js';
import {
  isDictionaryLoaded,
  loadDictionary,
  loadDictionaryFromText,
  resetDictionaryForTesting,
  solveLetters,
  stripAccents,
  validateWord,
} from '../public/letters-engine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORDS_PATH = path.resolve(__dirname, '..', 'public', 'words-es.txt');

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`  [OK]   ${name}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${name}: ${err.message}`);
    failed++;
  }
}

console.log('=== 1. Cifras: aritmética, consumo/recuperación y cascada ===');

await test('Suma, resta positiva, multiplicación y división exacta válidas', () => {
  assert.deepEqual(computeNumbersOp(25, '+', 4), { ok: true, result: 29 });
  assert.deepEqual(computeNumbersOp(25, '−', 4), { ok: true, result: 21 });
  assert.deepEqual(computeNumbersOp(25, '×', 4), { ok: true, result: 100 });
  assert.deepEqual(computeNumbersOp(100, '÷', 25), { ok: true, result: 4 });
});

await test('Detecta capicúas oficiales (101, 121, 999) y rechaza controles negativos (123, 100)', () => {
  assert.equal(isCapicuaNumber(101), true);
  assert.equal(isCapicuaNumber(121), true);
  assert.equal(isCapicuaNumber(999), true);
  assert.equal(isCapicuaNumber(123), false);
  assert.equal(isCapicuaNumber(100), false);
  assert.equal(isCapicuaNumber(7), false);
});

await test('Rechaza restas <= 0 y divisiones no exactas o entre 0', () => {
  assert.equal(computeNumbersOp(5, '−', 5).ok, false);
  assert.equal(computeNumbersOp(4, '−', 10).ok, false);
  assert.equal(computeNumbersOp(10, '÷', 3).ok, false);
  assert.equal(computeNumbersOp(10, '÷', 0).ok, false);
});

await test('Consumo, recuperación y borrado en cascada conservando ramas independientes', () => {
  const tiles = [
    { id: 1, value: 25, isDerived: false, used: true, stepId: null },
    { id: 2, value: 4, isDerived: false, used: true, stepId: null },
    { id: 3, value: 10, isDerived: false, used: true, stepId: null },
    { id: 4, value: 7, isDerived: false, used: true, stepId: null },
    { id: 5, value: 2, isDerived: false, used: true, stepId: null },
    { id: 6, value: 1, isDerived: false, used: false, stepId: null },
    // Paso 1: 25 - 4 = 21 (usada en paso 2)
    { id: 7, value: 21, isDerived: true, used: true, stepId: 1 },
    // Paso 2: 21 * 10 = 210 (libre)
    { id: 8, value: 210, isDerived: true, used: false, stepId: 2 },
    // Paso 3 (rama independiente): 7 + 2 = 9 (libre)
    { id: 9, value: 9, isDerived: true, used: false, stepId: 3 },
  ];
  const steps = [
    { id: 1, aId: 1, bId: 2, aVal: 25, bVal: 4, op: '−', result: 21, resultTileId: 7 },
    { id: 2, aId: 7, bId: 3, aVal: 21, bVal: 10, op: '×', result: 210, resultTileId: 8 },
    { id: 3, aId: 4, bId: 5, aVal: 7, bVal: 2, op: '+', result: 9, resultTileId: 9 },
  ];

  // Borrar paso 1 debe borrar en cascada paso 2, liberar 25, 4 y 10, y conservar paso 3 intacto
  const res = removeStepWithCascade(tiles, steps, 1);
  assert.deepEqual(res.steps.map((s) => s.id), [3]);
  assert.equal(res.tiles.find((t) => t.id === 1).used, false);
  assert.equal(res.tiles.find((t) => t.id === 2).used, false);
  assert.equal(res.tiles.find((t) => t.id === 3).used, false);
  assert.equal(res.tiles.find((t) => t.id === 4).used, true);
  assert.equal(res.tiles.find((t) => t.id === 5).used, true);
  assert.equal(res.tiles.find((t) => t.id === 9).used, false);
  assert.equal(res.tiles.find((t) => t.id === 7), undefined);
  assert.equal(res.tiles.find((t) => t.id === 8), undefined);
});

console.log('\n=== 2. Solucionador de Cifras (solver.js) ===');

await test('Encuentra solución exacta para tirada resoluble', () => {
  const sol = solveNumbers([100, 75, 50, 25, 6, 3], 952);
  assert.equal(sol.exact, true);
  assert.equal(sol.bestValue, 952);
  assert.equal(sol.diff, 0);
});

await test('Encuentra mejor aproximación cuando no existe exacto', () => {
  const sol = solveNumbers([1, 1, 2, 2, 3, 3], 999);
  assert.equal(sol.exact, false);
  assert.equal(sol.diff > 0, true);
  assert.equal(sol.bestValue > 0 && sol.bestValue < 999, true);
});

console.log('\n=== 3. Validación de mazo oficial en Directo y límites 100/101/999/1000 ===');

await test('Acepta mazo oficial válido y objetivos frontera 101 y 999', () => {
  const r101 = validateLiveNumbersInput(['100', '75', '50', '25', '10', '10'], '101');
  assert.equal(r101.valid, true);
  assert.equal(r101.target, 101);

  const r999 = validateLiveNumbersInput(['1', '1', '2', '2', '3', '3'], '999');
  assert.equal(r999.valid, true);
  assert.equal(r999.target, 999);
});

await test('Rechaza objetivos 100 y 1000, señala error y conserva fichas válidas', () => {
  const r100 = validateLiveNumbersInput(['100', '75', '50', '25', '6', '3'], '100');
  assert.equal(r100.valid, false);
  assert.equal(r100.targetValid, false);
  assert.deepEqual(r100.invalidSlots, []);
  assert.deepEqual(r100.nums, [100, 75, 50, 25, 6, 3]);

  const r1000 = validateLiveNumbersInput(['100', '75', '50', '25', '6', '3'], '1000');
  assert.equal(r1000.valid, false);
  assert.equal(r1000.targetValid, false);
});

await test('Rechaza fichas fuera de mazo (17) y copias excedidas (2×100 o 3×5) marcando posición exacta', () => {
  const rDupLarge = validateLiveNumbersInput(['100', '100', '5', '4', '3', '2'], '242');
  assert.equal(rDupLarge.valid, false);
  assert.deepEqual(rDupLarge.invalidSlots, [1]);

  const rTripleSmall = validateLiveNumbersInput(['5', '5', '5', '4', '3', '2'], '242');
  assert.equal(rTripleSmall.valid, false);
  assert.deepEqual(rTripleSmall.invalidSlots, [2]);

  const rBadVal = validateLiveNumbersInput(['25', '17', '5', '4', '3', '2'], '242');
  assert.equal(rBadVal.valid, false);
  assert.deepEqual(rBadVal.invalidSlots, [1]);
});

await test('Desactiva valores agotados y los recupera al corregir una posición', () => {
  const rem1 = getRemainingDeckCounts(['100', '5', '5', '', '', '']);
  assert.equal(rem1[100], 0);
  assert.equal(rem1[5], 0);
  assert.equal(rem1[25], 1);
  assert.equal(rem1[4], 2);

  const rem2 = getRemainingDeckCounts(['', '5', '5', '', '', '']);
  assert.equal(rem2[100], 1);
});

console.log('\n=== 4. Reloj basado en plazo real (pausa, segundo plano, vencimiento y cierre único) ===');

await test('Conserva fracciones al pausar y reanudar sin perder milisegundos', () => {
  const clock = createRoundClock(45);
  clock.start(1000);
  const pausedRem = clock.pause(2450); // pasaron 1450 ms -> quedan 43550 ms
  assert.equal(pausedRem, 43550);

  // Tras 10s en pausa, reanudar en t=12450 debe seguir con 43550 ms exactos
  clock.start(12450);
  const snap = clock.sync(13000); // pasaron 550 ms más -> quedan 43000 ms
  assert.equal(snap.remainingMs, 43000);
  assert.equal(snap.displaySeconds, 43);
  assert.equal(snap.expired, false);
});

await test('Atajo de pausa: solo Espacio sin foco interactivo ni diálogo abierto reanuda', () => {
  assert.equal(shouldGlobalPauseResumeKey({ key: ' ', targetTag: 'BODY', hasOpenDialog: false }), true);
  assert.equal(shouldGlobalPauseResumeKey({ key: 'Enter', targetTag: 'BODY', hasOpenDialog: false }), false);
  assert.equal(shouldGlobalPauseResumeKey({ key: ' ', targetTag: 'BUTTON', hasOpenDialog: false }), false);
  assert.equal(shouldGlobalPauseResumeKey({ key: ' ', targetTag: 'INPUT', hasOpenDialog: false }), false);
  assert.equal(shouldGlobalPauseResumeKey({ key: ' ', targetTag: 'DIV', targetRole: 'tab', hasOpenDialog: false }), false);
  assert.equal(shouldGlobalPauseResumeKey({ key: ' ', targetTag: 'BODY', hasOpenDialog: true }), false);
  assert.equal(isInteractiveKeyTarget({ targetTag: 'BUTTON' }), true);
  assert.equal(isInteractiveKeyTarget({ targetTag: 'A' }), true);
  assert.equal(isInteractiveKeyTarget({ targetTag: 'DIV', targetRole: 'button' }), true);
  assert.equal(isInteractiveKeyTarget({ targetTag: 'MAIN' }), false);
});

await test('Detecta vencimiento al volver de segundo plano y garantiza cierre único (doble pulsación)', () => {
  const clock = createRoundClock(30);
  clock.start(0);
  assert.equal(clock.isExpired(29999), false);
  assert.equal(clock.isExpired(30000), true);

  const snap = clock.sync(45000); // volvió 15s tarde
  assert.equal(snap.expired, true);
  assert.equal(snap.displaySeconds, 0);
  assert.equal(clock.consumeEndOnce(), true);
  assert.equal(clock.consumeEndOnce(), false); // segunda llamada bloqueada
});

console.log('\n=== 5. Motor de Letras y resiliencia de red/HTML del diccionario ===');

await test('Rechaza respuestas vacías, HTML y malformadas sin corromper un diccionario cargado', async () => {
  resetDictionaryForTesting();
  assert.throws(() => loadDictionaryFromText(''), /vacío/i);
  assert.throws(() => loadDictionaryFromText('<!DOCTYPE html><html><body>404</body></html>'), /HTML/i);
  assert.throws(() => loadDictionaryFromText('Xmalformado'), /malformada/i);
  assert.equal(isDictionaryLoaded(), false);

  // Cargar diccionario real
  const realText = fs.readFileSync(WORDS_PATH, 'utf8');
  let failOnce = true;
  globalThis.fetch = async () => {
    if (failOnce) {
      failOnce = false;
      throw new Error('Network offline');
    }
    return {
      ok: true,
      headers: { get: () => 'text/plain; charset=utf-8' },
      text: async () => realText,
    };
  };

  // Primer intento falla (red caída), no queda promesa colgada
  await assert.rejects(() => loadDictionary('/words-es.txt'), /Network offline/);
  assert.equal(isDictionaryLoaded(), false);

  // Reintento tiene éxito
  const count = await loadDictionary('/words-es.txt');
  assert.equal(count > 350000, true);
  assert.equal(isDictionaryLoaded(), true);

  // Un intento malformado posterior NO destruye el diccionario ya cargado
  assert.throws(() => loadDictionaryFromText('<html>error</html>'), /HTML/i);
  assert.equal(validateWord('CAMIÓN', { requireAccents: true }).valid, true);
});

await test('Valida Ñ, tildes, diéresis, letras repetidas y sustitución de palabras', () => {
  assert.equal(validateWord('CIGÜEÑA', { requireAccents: true }).valid, true);
  assert.equal(validateWord('PINGÜINO', { requireAccents: true }).valid, true);
  assert.equal(validateWord('JEFAZO', { requireAccents: true }).valid, true);
  assert.equal(validateWord('TROLEARON', { requireAccents: true }).valid, true);
  assert.equal(validateWord('CIGUENA', { requireAccents: true }).valid, false);

  // Letras repetidas: ninguna solución puede usar más copias de una letra de las que hay en el atril
  const rack = ['C', 'A', 'S', 'A', 'S', 'Ñ', 'O', 'R', 'E', 'S'];
  const sol = solveLetters(rack, 20, 5);
  assert.equal(sol.words.length > 0, true);
  assert.equal(sol.words.every((w) => w.length >= 5), true);
  const rackMap = {};
  for (const ch of rack) {
    const k = ch.toLowerCase();
    rackMap[k] = (rackMap[k] || 0) + 1;
  }
  const stripMap = { á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u', ü: 'u' };
  for (const w of sol.words) {
    const used = {};
    for (const ch of w) {
      const k = stripMap[ch] || ch;
      used[k] = (used[k] || 0) + 1;
      assert.equal(used[k] <= (rackMap[k] || 0), true, `Excedió copias de '${k}' en '${w}'`);
    }
  }

  // Sustitución VOTO -> OJO con BZTVIOOLJO
  // Palabras de menos de 5 letras no se aceptan en Letras (regla oficial del programa)
  assert.equal(validateWord('VOTO', { requireAccents: true }).valid, false);
  assert.equal(validateWord('VOTO', { requireAccents: true }).reason, 'short');
  assert.equal(validateWord('OJO', { requireAccents: true }).valid, false);
  assert.equal(validateWord('OJO', { requireAccents: true }).reason, 'short');
  assert.equal(validateWord('BOTÓN', { requireAccents: true }).valid, true);
});

console.log('\n=== 6. Cambio de turno en Directo (Fase 2.1: Cifras <-> Letras) ===');

await test('Detecta rondas cerradas por tiempo agotado, exacto o abandono (nunca por pausa)', () => {
  // Cifras cerrada por exacto antes de tiempo
  assert.equal(
    isLiveRoundClosed({ discipline: 'numbers', phase: 'playing', exactReached: true, timeLeft: 25, remainingMs: 25000 }),
    true
  );
  // Cifras cerrada por tiempo agotado
  assert.equal(
    isLiveRoundClosed({ discipline: 'numbers', phase: 'playing', exactReached: false, timeLeft: 0, remainingMs: 0 }),
    true
  );
  // Cifras cerrada por abandono
  assert.equal(
    isLiveRoundClosed({ discipline: 'numbers', phase: 'playing', numbersAbandoned: true, timeLeft: 30, remainingMs: 30000 }),
    true
  );
  // Cifras pausada con tiempo restante -> NO cerrada
  assert.equal(
    isLiveRoundClosed({ discipline: 'numbers', phase: 'paused', exactReached: false, timeLeft: 18, remainingMs: 18000 }),
    false
  );
  // Letras cerrada por tiempo agotado / revelada
  assert.equal(
    isLiveRoundClosed({ discipline: 'letters', phase: 'playing', lettersRevealed: true, timeLeft: 0, remainingMs: 0 }),
    true
  );
  // Letras pausada -> NO cerrada
  assert.equal(
    isLiveRoundClosed({ discipline: 'letters', phase: 'paused', lettersRevealed: false, timeLeft: 12, remainingMs: 12000 }),
    false
  );
  // Formulario a medias (live-setup) -> NO cerrado
  assert.equal(
    isLiveRoundClosed({ discipline: 'numbers', phase: 'live-setup', timeLeft: 0, remainingMs: 0 }),
    false
  );
});

await test('Decide apertura limpia vs restauración en ambos sentidos Cifras <-> Letras', () => {
  // Sin sesión previa -> formulario limpio
  assert.equal(decideLiveEntryAction(null), 'fresh-setup');
  // Ronda anterior cerrada (exacto / tiempo agotado) -> formulario limpio (no rellena con datos viejos)
  assert.equal(
    decideLiveEntryAction({
      discipline: 'numbers',
      phase: 'playing',
      exactReached: true,
      hasActiveLiveRound: true,
      timeLeft: 20,
      remainingMs: 20000,
    }),
    'fresh-setup'
  );
  assert.equal(
    decideLiveEntryAction({
      discipline: 'letters',
      phase: 'playing',
      lettersRevealed: true,
      hasActiveLiveLetters: true,
      timeLeft: 0,
      remainingMs: 0,
    }),
    'fresh-setup'
  );
  // Ronda pausada accidentalmente -> restaurar ronda intacta
  assert.equal(
    decideLiveEntryAction({
      discipline: 'numbers',
      phase: 'paused',
      exactReached: false,
      hasActiveLiveRound: true,
      timeLeft: 22,
      remainingMs: 22000,
    }),
    'restore-round'
  );
  assert.equal(
    decideLiveEntryAction({
      discipline: 'letters',
      phase: 'paused',
      lettersRevealed: false,
      hasActiveLiveLetters: true,
      timeLeft: 15,
      remainingMs: 15000,
    }),
    'restore-round'
  );
  // Borrador a medias en live-setup -> conservar borrador sin limpiar
  assert.equal(
    decideLiveEntryAction({ discipline: 'numbers', phase: 'live-setup' }),
    'restore-draft'
  );
  assert.equal(
    decideLiveEntryAction({ discipline: 'letters', phase: 'live-setup' }),
    'restore-draft'
  );
});

console.log('\n=== 7. Fase 4: Caché acotada de solveLetters y MAX_NODES en solveNumbers ===');

await test('Caché de solveLetters: limit=1 no trunca limit=30, reordenar acierta y respeta Ñ/repetidas/vacío', () => {
  const rackA = ['B', 'Z', 'T', 'V', 'I', 'O', 'O', 'L', 'J', 'O'];
  const rackAReordered = ['O', 'J', 'L', 'O', 'O', 'I', 'V', 'T', 'Z', 'B'];

  // Primera consulta pidiendo solo 1 palabra (como checkViableLettersRack)
  const r1 = solveLetters(rackA, 1, 5);
  assert.equal(r1.words.length, 1);
  assert.equal(r1.bestLength >= 5, true);

  // Segunda consulta pidiendo 30 palabras con letras reordenadas -> debe acertar caché SIN truncar a 1!
  const r30 = solveLetters(rackAReordered, 30, 5);
  assert.equal(r30.cached, true);
  assert.equal(r30.words.length > 1, true);
  assert.equal(r30.bestLength, r1.bestLength);
  assert.equal(r30.words[0], r1.words[0]);

  // Tirada sin solución de 5 letras también cachea correctamente
  const empty1 = solveLetters(['Q', 'W', 'X', 'Z', 'K', 'Q', 'W', 'X', 'Z', 'K'], 30, 5);
  const empty2 = solveLetters(['K', 'Z', 'X', 'W', 'Q', 'K', 'Z', 'X', 'W', 'Q'], 30, 5);
  assert.equal(empty1.bestLength, 0);
  assert.equal(empty2.cached, true);
  assert.deepEqual(empty2.words, []);

  // Invalida caché al recargar diccionario
  const realText = fs.readFileSync(WORDS_PATH, 'utf8');
  loadDictionaryFromText(realText);
  const afterReload = solveLetters(rackA, 5, 5);
  assert.equal(afterReload.cached, false);
  assert.equal(afterReload.bestLength, r1.bestLength);
});

await test('solveNumbers distingue búsqueda exhaustiva de búsqueda acotada por maxNodes', () => {
  const exhaustiveSol = solveNumbers([1, 1, 2, 2, 3, 3], 999);
  assert.equal(exhaustiveSol.exact, false);
  assert.equal(exhaustiveSol.exhaustive, true);
  assert.equal(exhaustiveSol.truncated, false);

  // Forzar límite bajo de nodos sin tocar el valor de producción (180000)
  const truncatedSol = solveNumbers([100, 75, 50, 25, 6, 3], 952, { maxNodes: 25 });
  assert.equal(truncatedSol.truncated, true);
  assert.equal(truncatedSol.exhaustive, false);
});

console.log('\n=== 8. Cifras en directo (2 pasos · 10 toques · corrección y preservación) ===');

await test('Flujo 10 toques: 2, 2, 7, 10, 25, 100 avanza a paso 2 con objetivo vacío y acepta 742, 101, 999, 777 (rechaza 100)', () => {
  let d = createLiveNumbersDraft();
  for (const v of [2, 2, 7, 10, 25]) {
    const r = applyLiveTilePick(d, v);
    assert.equal(r.ok, true);
    assert.equal(r.autoAdvanced, false);
    d = r.draft;
  }
  // 2 ya está agotado (2 copias)
  assert.equal(getLiveDraftRemainingDeck(d)[2], 0);
  assert.equal(applyLiveTilePick(d, 2).ok, false);

  // 6.ª ficha (100) avanza automáticamente al paso 2 con objetivo vacío
  const r6 = applyLiveTilePick(d, 100);
  assert.equal(r6.ok, true);
  assert.equal(r6.autoAdvanced, true);
  d = r6.draft;
  assert.equal(d.step, 2);
  assert.equal(d.targetDigits, '');

  // Probar 742 (3 toques)
  d = applyTargetDigit(applyTargetDigit(applyTargetDigit(d, '7'), '4'), '2');
  assert.deepEqual(getLiveTargetStatus(d), { ready: true, invalid: false, value: 742, error: '' });

  // Probar 100 (inválido, sin truncar ni corregir silenciosamente)
  let d100 = { ...d, targetDigits: '100' };
  assert.equal(getLiveTargetStatus(d100).invalid, true);
  assert.equal(getLiveTargetStatus(d100).ready, false);

  // Probar 101, 999, 777 válidos
  assert.equal(getLiveTargetStatus({ ...d, targetDigits: '101' }).ready, true);
  assert.equal(getLiveTargetStatus({ ...d, targetDigits: '999' }).ready, true);
  assert.equal(getLiveTargetStatus({ ...d, targetDigits: '777' }).ready, true);
});

await test('Editar fichas desde paso 2: conserva objetivo 74, cambia 25 por 50 sin mover las otras 5 y vuelve al paso 2', () => {
  let d = createLiveNumbersDraft();
  for (const v of [2, 2, 7, 10, 25, 100]) d = applyLiveTilePick(d, v).draft;
  d = applyTargetDigit(applyTargetDigit(d, '7'), '4'); // objetivo parcial 74
  assert.equal(d.targetDigits, '74');

  // Volver a editar fichas -> conserva 74 y no avanza automáticamente solo por tener 6
  d = goToEditLiveTiles(d);
  assert.equal(d.step, 1);
  assert.equal(d.targetDigits, '74');

  // Tocar casilla 5 (índice 4, valor 25) -> 25 disponible provisionalmente y se cambia por 50
  d = toggleLiveSlotEdit(d, 4);
  assert.equal(d.editingSlot, 4);
  assert.equal(getLiveDraftRemainingDeck(d)[25], 1);
  const replaced = applyLiveTilePick(d, 50);
  assert.equal(replaced.ok, true);
  assert.equal(replaced.autoAdvanced, true);
  d = replaced.draft;
  assert.equal(d.step, 2);
  assert.deepEqual(d.tiles, [2, 2, 7, 10, 50, 100]);
  assert.equal(d.targetDigits, '74');

  // Borrar el 4 y completar 723
  d = applyTargetBackspace(d);
  assert.equal(d.targetDigits, '7');
  d = applyTargetDigit(applyTargetDigit(d, '2'), '3');
  assert.equal(getLiveTargetStatus(d).value, 723);

  // Vaciar fichas NO toca el objetivo y permite deshacer vaciado con 1 toque
  d = goToEditLiveTiles(d);
  d = applyLiveTilesClear(d);
  assert.equal(getLiveDraftFilledCount(d), 0);
  assert.equal(d.targetDigits, '723');
  d = applyLiveTilesUndoClear(d);
  assert.deepEqual(d.tiles, [2, 2, 7, 10, 50, 100]);
  assert.equal(d.targetDigits, '723');
});

console.log('\n=== 9. Letras v2: Vaciar y Deshacer por ID exacto (incluidas dos O y tildes) ===');

await test('Vaciar y Deshacer recupera orden, tildes y IDs exactos de las dos O en OANVOSPEDG', () => {
  const rack = [...'OANVOSPEDG'].map((ch, idx) => ({ id: idx + 1, char: ch, used: false }));
  // Usar la segunda O (id=5) acentuada Ó, la P (id=7) y la primera O (id=1)
  rack[4].used = true;
  rack[6].used = true;
  rack[0].used = true;
  const draft = [
    { tileId: 5, char: 'Ó' },
    { tileId: 7, char: 'P' },
    { tileId: 1, char: 'O' },
  ];

  const cleared = clearLettersDraftState(rack, draft);
  assert.deepEqual(cleared.wordSlots, []);
  assert.equal(cleared.letterTiles.every((t) => !t.used), true);
  assert.deepEqual(cleared.undoDraft, draft);

  const restored = undoLettersDraftState(cleared.letterTiles, cleared.undoDraft);
  assert.deepEqual(restored.wordSlots, draft);
  assert.equal(restored.undoDraft, null);
  assert.equal(restored.letterTiles.find((t) => t.id === 5).used, true);
  assert.equal(restored.letterTiles.find((t) => t.id === 7).used, true);
  assert.equal(restored.letterTiles.find((t) => t.id === 1).used, true);
  assert.equal(restored.letterTiles.find((t) => t.id === 2).used, false);
});

await test('isLettersResultMode distingue final real de pausa, reparto, validación pendiente y ronda abierta', () => {
  // Final real por 0s
  assert.equal(isLettersResultMode({ discipline: 'letters', phase: 'playing', timerEnabled: true, timeLeft: 0, lettersRevealed: false, lettersChecking: false }), true);
  // Final real en modo Sin tiempo tras revelar
  assert.equal(isLettersResultMode({ discipline: 'letters', phase: 'playing', timerEnabled: false, timeLeft: 30, lettersRevealed: true, lettersChecking: false }), true);
  // Nunca durante validación asíncrona pendiente
  assert.equal(isLettersResultMode({ discipline: 'letters', phase: 'playing', timerEnabled: true, timeLeft: 0, lettersRevealed: false, lettersChecking: true }), false);
  // Nunca en pausa, reparto ni ronda abierta
  assert.equal(isLettersResultMode({ discipline: 'letters', phase: 'paused', timerEnabled: true, timeLeft: 12, lettersRevealed: false, lettersChecking: false }), false);
  assert.equal(isLettersResultMode({ discipline: 'letters', phase: 'dealing', timerEnabled: true, timeLeft: 30, lettersRevealed: false, lettersChecking: false }), false);
  assert.equal(isLettersResultMode({ discipline: 'letters', phase: 'playing', timerEnabled: true, timeLeft: 15, lettersRevealed: false, lettersChecking: false }), false);
  // Nunca en Cifras
  assert.equal(isLettersResultMode({ discipline: 'numbers', phase: 'playing', timerEnabled: true, timeLeft: 0, lettersRevealed: true, lettersChecking: false }), false);
});

console.log('\n=== 10. Arrastrar letras en borrador (atril C A S A O O U N E R) ===');

await test('CSA + segunda A entre C y S -> CASA conservando IDs y orden del atril', () => {
  const rack = [...'CASAO OUNER'.replace(/\s/g, '')].map((ch, idx) => ({ id: idx + 1, char: ch, used: false }));
  // rack IDs: 1:C, 2:A, 3:S, 4:A, 5:O, 6:O, 7:U, 8:N, 9:E, 10:R
  let tiles = rack;
  let slots = [];
  // Formar CSA usando C(1), S(3), A(2)
  ({ letterTiles: tiles, wordSlots: slots } = insertLetterTileIntoDraft(tiles, slots, 1, 'C', 0));
  ({ letterTiles: tiles, wordSlots: slots } = insertLetterTileIntoDraft(tiles, slots, 3, 'S', 1));
  ({ letterTiles: tiles, wordSlots: slots } = insertLetterTileIntoDraft(tiles, slots, 2, 'A', 2));
  assert.equal(slots.map((s) => s.char).join(''), 'CSA');

  // Insertar segunda A(4) entre C y S (índice 1)
  const ins = insertLetterTileIntoDraft(tiles, slots, 4, 'A', 1);
  assert.equal(ins.ok, true);
  assert.equal(ins.wordSlots.map((s) => s.char).join(''), 'CASA');
  assert.deepEqual(ins.wordSlots.map((s) => s.tileId), [1, 4, 3, 2]);
  assert.deepEqual(ins.letterTiles.map((t) => t.id), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

await test('ACSA mover C al inicio -> CASA; CASA mover C al final -> ASAC y volver al inicio -> CASA', () => {
  const acsa = [
    { tileId: 2, char: 'A' },
    { tileId: 1, char: 'C' },
    { tileId: 3, char: 'S' },
    { tileId: 4, char: 'A' },
  ];
  const r1 = moveLetterSlotInDraft(acsa, 1, 0);
  assert.equal(r1.changed, true);
  assert.equal(r1.wordSlots.map((s) => s.char).join(''), 'CASA');

  // Mover C (índice 0) al final (índice virtual 3) -> ASAC
  const r2 = moveLetterSlotInDraft(r1.wordSlots, 0, 3);
  assert.equal(r2.changed, true);
  assert.equal(r2.wordSlots.map((s) => s.char).join(''), 'ASAC');

  // Devolver C (índice 3) al principio (índice virtual 0) -> CASA
  const r3 = moveLetterSlotInDraft(r2.wordSlots, 3, 0);
  assert.equal(r3.changed, true);
  assert.equal(r3.wordSlots.map((s) => s.char).join(''), 'CASA');

  // Mismo índice -> sin efectos secundarios
  const rSame = moveLetterSlotInDraft(r3.wordSlots, 2, 2);
  assert.equal(rSame.changed, false);
});

await test('CASA bajar primera A libera solo esa A por ID; dos O con una tilde conserva acento e identidad', () => {
  let tiles = [...'CASAO OUNER'.replace(/\s/g, '')].map((ch, idx) => ({ id: idx + 1, char: ch, used: false }));
  tiles[0].used = true; // C(1)
  tiles[1].used = true; // A(2)
  tiles[2].used = true; // S(3)
  tiles[3].used = true; // A(4)
  const casa = [
    { tileId: 1, char: 'C' },
    { tileId: 2, char: 'A' },
    { tileId: 3, char: 'S' },
    { tileId: 4, char: 'A' },
  ];
  const ret = returnLetterSlotToRack(tiles, casa, 1);
  assert.equal(ret.wordSlots.map((s) => s.char).join(''), 'CSA');
  assert.equal(ret.letterTiles.find((t) => t.id === 2).used, false);
  assert.equal(ret.letterTiles.find((t) => t.id === 4).used, true);

  // Dos O (id 5 = Ó, id 6 = O): reordenar y devolver id 6 conserva id 5 con tilde Ó
  let tilesO = [...'CASAO OUNER'.replace(/\s/g, '')].map((ch, idx) => ({ id: idx + 1, char: ch, used: false }));
  tilesO[4].used = true;
  tilesO[5].used = true;
  const twoO = [
    { tileId: 5, char: 'Ó' },
    { tileId: 6, char: 'O' },
  ];
  const movedO = moveLetterSlotInDraft(twoO, 0, 1);
  assert.deepEqual(movedO.wordSlots, [
    { tileId: 6, char: 'O' },
    { tileId: 5, char: 'Ó' },
  ]);
  const retO = returnLetterSlotToRack(tilesO, movedO.wordSlots, 0);
  assert.deepEqual(retO.wordSlots, [{ tileId: 5, char: 'Ó' }]);
  assert.equal(retO.letterTiles.find((t) => t.id === 6).used, false);
  assert.equal(retO.letterTiles.find((t) => t.id === 5).used, true);
});

await test('Diez letras mover de extremo a extremo e histéresis de computeLettersInsertIndex', () => {
  const ten = [...'CASAO OUNER'.replace(/\s/g, '')].map((ch, idx) => ({ tileId: idx + 1, char: ch }));
  const r = moveLetterSlotInDraft(ten, 0, 9);
  assert.equal(r.wordSlots.length, 10);
  assert.equal(new Set(r.wordSlots.map((s) => s.tileId)).size, 10);
  assert.equal(r.wordSlots[9].tileId, 1);

  // Índice con histéresis de 4 px
  const centers = [100, 140, 180];
  assert.equal(computeLettersInsertIndex([], 50), 0);
  assert.equal(computeLettersInsertIndex(centers, 90), 0);
  assert.equal(computeLettersInsertIndex(centers, 120), 1);
  assert.equal(computeLettersInsertIndex(centers, 200), 3);
  // Histéresis evita salto si apenas cruza 2 px sobre 100
  assert.equal(computeLettersInsertIndex(centers, 102, { prevIndex: 0, hysteresisPx: 4 }), 0);
  assert.equal(computeLettersInsertIndex(centers, 105, { prevIndex: 0, hysteresisPx: 4 }), 1);
});

console.log('\n=== 11. Finalizar ronda de Letras antes de tiempo (acción única, guardia 450 ms y cierre único) ===');

await test('computeLettersPrimaryAction cubre diferido, validación inmediata, tiempo infinito y bloqueos', () => {
  const base = {
    discipline: 'letters',
    phase: 'playing',
    timerEnabled: true,
    timeLeft: 20,
    liveValidateWords: false,
    lockedWord: '',
    foundWordsCount: 0,
    draftLen: 0,
    lettersRevealed: false,
    lettersChecking: false,
    lettersCloseReason: null,
    accentArmed: false,
    isDragging: false,
    hasOpenDialog: false,
  };

  // Sin registro y borrador vacío o insuficiente
  assert.equal(computeLettersPrimaryAction(base).kind, 'register');
  assert.equal(computeLettersPrimaryAction(base).enabled, false);
  assert.equal(computeLettersPrimaryAction({ ...base, draftLen: 4 }).enabled, false);

  // Primer borrador registrable
  const reg = computeLettersPrimaryAction({ ...base, draftLen: 5 });
  assert.equal(reg.kind, 'register');
  assert.equal(reg.enabled, true);
  assert.equal(reg.icon, 'bookmark');

  // Palabra registrada + borrador vacío -> Finalizar ronda (bandera)
  const fin = computeLettersPrimaryAction({ ...base, lockedWord: 'CHULO', draftLen: 0 });
  assert.equal(fin.kind, 'finish');
  assert.equal(fin.enabled, true);
  assert.equal(fin.label, 'Finalizar ronda');
  assert.equal(fin.icon, 'flag');

  // Palabra registrada + borrador de 1..4 letras -> Registrar desactivado, NUNCA finalizar
  const shortWithLocked = computeLettersPrimaryAction({ ...base, lockedWord: 'CHULO', draftLen: 1 });
  assert.equal(shortWithLocked.kind, 'register');
  assert.equal(shortWithLocked.enabled, false);

  // Palabra registrada + borrador >= 5 -> Sustituir (ámbar si más corta)
  const subLonger = computeLettersPrimaryAction({ ...base, lockedWord: 'CHULO', draftLen: 6 });
  assert.equal(subLonger.kind, 'substitute');
  assert.equal(subLonger.enabled, true);
  assert.equal(subLonger.isShorterReplace, false);
  assert.equal(subLonger.label, 'Sustituir 5 por 6 letras');

  const subShorter = computeLettersPrimaryAction({ ...base, lockedWord: 'CHULOS', draftLen: 5 });
  assert.equal(subShorter.kind, 'substitute');
  assert.equal(subShorter.isShorterReplace, true);

  // Bloqueos: arrastre, acento armado, diálogo, pausa, reparto, checking, cerrada
  assert.equal(computeLettersPrimaryAction({ ...base, lockedWord: 'CHULO', isDragging: true }).enabled, false);
  assert.equal(computeLettersPrimaryAction({ ...base, lockedWord: 'CHULO', accentArmed: true }).enabled, false);
  assert.equal(computeLettersPrimaryAction({ ...base, lockedWord: 'CHULO', hasOpenDialog: true }).kind, 'none');
  assert.equal(computeLettersPrimaryAction({ ...base, lockedWord: 'CHULO', phase: 'paused' }).kind, 'none');
  assert.equal(computeLettersPrimaryAction({ ...base, lockedWord: 'CHULO', lettersChecking: true }).kind, 'none');
  assert.equal(computeLettersPrimaryAction({ ...base, lockedWord: 'CHULO', lettersCloseReason: 'manual' }).kind, 'none');

  // Validación inmediata: Finalizar ronda si borrador vacío + palabra válida guardada
  const liveFin = computeLettersPrimaryAction({ ...base, liveValidateWords: true, foundWordsCount: 1, draftLen: 0 });
  assert.equal(liveFin.kind, 'finish');
  assert.equal(liveFin.enabled, true);
  assert.equal(computeLettersPrimaryAction({ ...base, liveValidateWords: true, foundWordsCount: 0, draftLen: 0 }).kind, 'register');
  assert.equal(computeLettersPrimaryAction({ ...base, liveValidateWords: true, foundWordsCount: 1, draftLen: 5 }).kind, 'register');

  // Tiempo infinito: intacto (nunca Finalizar ronda)
  const inf = computeLettersPrimaryAction({ ...base, timerEnabled: false, lockedWord: 'CHULO', draftLen: 0 });
  assert.equal(inf.kind, 'register');
  assert.equal(inf.enabled, false);
});

await test('Guardia monotónica de 450 ms: 100/449 ms descartadas, 400->550 ms descartada, 500 ms permitida y repintados no reinician', () => {
  const g = createLettersFinishGuard(450);

  // Transición a finish en t = 1000 ms -> ventana hasta 1450 ms
  g.syncActionKind('register', 900);
  const until = g.syncActionKind('finish', 1000);
  assert.equal(until, 1450);

  // Repintados del reloj cada 100 ms NO reinician la ventana
  assert.equal(g.syncActionKind('finish', 1100), 1450);
  assert.equal(g.syncActionKind('finish', 1200), 1450);
  assert.equal(g.syncActionKind('finish', 1300), 1450);

  // Pulsación a +100 ms (t = 1100) -> descartada
  g.beginPress('finish', 7, 1100);
  assert.deepEqual(
    g.canExecute({ currentKind: 'finish', enabled: true, roundToken: 7, now: 1120, fromPointer: true }),
    { allow: false, reason: 'guard-window' }
  );

  // Pulsación a +449 ms (t = 1449) -> descartada
  g.beginPress('finish', 7, 1449);
  assert.deepEqual(
    g.canExecute({ currentKind: 'finish', enabled: true, roundToken: 7, now: 1449, fromPointer: true }),
    { allow: false, reason: 'guard-window' }
  );

  // Pulsación iniciada a +400 ms (t = 1400) y soltada a +550 ms (t = 1550) -> descartada
  g.beginPress('finish', 7, 1400);
  assert.deepEqual(
    g.canExecute({ currentKind: 'finish', enabled: true, roundToken: 7, now: 1550, fromPointer: true }),
    { allow: false, reason: 'guard-window' }
  );

  // Nueva pulsación iniciada a +500 ms (t = 1500) -> permitida
  g.beginPress('finish', 7, 1500);
  assert.deepEqual(
    g.canExecute({ currentKind: 'finish', enabled: true, roundToken: 7, now: 1520, fromPointer: true }),
    { allow: true, actionKind: 'finish' }
  );

  // Cambio de intención entre pointerdown (register) y click (finish) -> descartada
  g.beginPress('register', 7, 1600);
  assert.deepEqual(
    g.canExecute({ currentKind: 'finish', enabled: true, roundToken: 7, now: 1620, fromPointer: true }),
    { allow: false, reason: 'intent-changed' }
  );

  // Cambio de ronda (roundToken) entre pointerdown y click -> descartada
  g.beginPress('finish', 7, 1600);
  assert.deepEqual(
    g.canExecute({ currentKind: 'finish', enabled: true, roundToken: 8, now: 1620, fromPointer: true }),
    { allow: false, reason: 'round-changed' }
  );

  // Activación accesible sin pointerdown: bloqueada en ventana y permitida fuera
  g.reset();
  g.syncActionKind('finish', 2000);
  assert.deepEqual(
    g.canExecute({ currentKind: 'finish', enabled: true, roundToken: 9, now: 2449, fromPointer: false }),
    { allow: false, reason: 'guard-window' }
  );
  assert.deepEqual(
    g.canExecute({ currentKind: 'finish', enabled: true, roundToken: 9, now: 2450, fromPointer: false }),
    { allow: true, actionKind: 'finish' }
  );
});

await test('Cierre manual vs vencimiento natural en el mismo instante y detección de ronda cerrada en Directo', () => {
  // Cierre manual con 12.5s restantes: conserva remainingMs real y bloquea cierre doble
  const clockA = createRoundClock(30);
  clockA.start(1000);
  const resA = clockA.consumeEndManually(18500); // 12500 ms restantes
  assert.equal(resA.ok, true);
  assert.equal(resA.expired, false);
  assert.equal(resA.remainingMs, 12500);
  assert.equal(clockA.consumeEndManually(18600).ok, false);
  assert.equal(clockA.consumeEndOnce(), false);

  // Carrera exacta al vencimiento (t = 31000): gana el cierre natural
  const clockB = createRoundClock(30);
  clockB.start(1000);
  const resB = clockB.consumeEndManually(31000);
  assert.equal(resB.ok, false);
  assert.equal(resB.expired, true);
  assert.equal(clockB.consumeEndOnce(), true);

  // isLettersResultMode y Directo: cierre manual con segundos restantes es ronda cerrada, nunca pausa
  assert.equal(
    isLettersResultMode({
      discipline: 'letters',
      phase: 'playing',
      timerEnabled: true,
      timeLeft: 18,
      lettersRevealed: false,
      lettersChecking: false,
      lettersCloseReason: 'manual',
    }),
    true
  );
  const manualClosedSnap = {
    discipline: 'letters',
    phase: 'playing',
    timeLeft: 18,
    remainingMs: 18000,
    lettersRevealed: true,
    lettersCloseReason: 'manual',
    hasActiveLiveLetters: true,
  };
  assert.equal(isLiveRoundClosed(manualClosedSnap), true);
  assert.equal(decideLiveEntryAction(manualClosedSnap), 'fresh-setup');
});

console.log('\n=== 12. Menú único de ronda, mejor aproximación pura y permisos de solución/atajos ===');

await test('getBestDerivedNumbersResult calcula 700 -> 700 -> 741, respeta empates y excluye fichas base', () => {
  const baseTiles = [100, 75, 50, 25, 9, 7].map((v, i) => ({
    id: i + 1,
    value: v,
    isDerived: false,
    used: false,
  }));
  // Sin operaciones derivadas -> null (nunca elige ficha original aunque esté cerca)
  assert.equal(getBestDerivedNumbersResult(baseTiles, 743), null);
  assert.equal(getBestDerivedNumbersResult(baseTiles, 100), null);

  // 100 * 7 = 700
  const with700 = [...baseTiles, { id: 7, value: 700, isDerived: true, used: false }];
  assert.deepEqual(getBestDerivedNumbersResult(with700, 743), {
    value: 700,
    diff: 43,
    exact: false,
    tileId: 7,
  });

  // 50 - 9 = 41 -> sigue ganando 700
  const with41 = [...with700, { id: 8, value: 41, isDerived: true, used: false }];
  assert.deepEqual(getBestDerivedNumbersResult(with41, 743), {
    value: 700,
    diff: 43,
    exact: false,
    tileId: 7,
  });

  // 700 + 41 = 741 (700 ya usado, pero 741 mejora a distancia 2)
  const with741 = [
    ...baseTiles,
    { id: 7, value: 700, isDerived: true, used: true },
    { id: 8, value: 41, isDerived: true, used: true },
    { id: 9, value: 741, isDerived: true, used: false },
  ];
  assert.deepEqual(getBestDerivedNumbersResult(with741, 743), {
    value: 741,
    diff: 2,
    exact: false,
    tileId: 9,
  });

  // Empate a distancia 2: 741 antes que 745 -> respeta el primero (741)
  const withTie = [...with741, { id: 10, value: 745, isDerived: true, used: false }];
  assert.equal(getBestDerivedNumbersResult(withTie, 743).value, 741);

  // Intermedio ya usado sigue contando si es el más cercano
  const withUsedBest = [
    ...baseTiles,
    { id: 7, value: 741, isDerived: true, used: true },
    { id: 8, value: 500, isDerived: true, used: false },
  ];
  assert.equal(getBestDerivedNumbersResult(withUsedBest, 743).value, 741);

  // canShowNumbersQuickFinish: solo con operación completa y sin exacto
  assert.equal(
    canShowNumbersQuickFinish({
      discipline: 'numbers',
      phase: 'playing',
      isFinished: false,
      exactReached: false,
      bestDerived: null,
    }),
    false
  );
  assert.equal(
    canShowNumbersQuickFinish({
      discipline: 'numbers',
      phase: 'playing',
      isFinished: false,
      exactReached: false,
      bestDerived: { value: 741, diff: 2, exact: false },
    }),
    true
  );
  assert.equal(
    canShowNumbersQuickFinish({
      discipline: 'numbers',
      phase: 'playing',
      isFinished: false,
      exactReached: false,
      bestDerived: { value: 743, diff: 0, exact: true },
    }),
    false
  );
});

await test('isRoundDefinitivelyFinished y canExecuteRoundShortcut bloquean S/R/N fuera de estado permitido', () => {
  // Jugando activo: NO terminado
  assert.equal(
    isRoundDefinitivelyFinished({
      discipline: 'numbers',
      phase: 'playing',
      timerEnabled: true,
      timeLeft: 25,
    }),
    false
  );
  // Pausa: NO terminado
  assert.equal(
    isRoundDefinitivelyFinished({
      discipline: 'numbers',
      phase: 'paused',
      timerEnabled: true,
      timeLeft: 0,
      numbersCloseReason: 'manual',
    }),
    false
  );
  // Letras comprobando: NO terminado (bloquea soluciones)
  assert.equal(
    isRoundDefinitivelyFinished({
      discipline: 'letters',
      phase: 'playing',
      timerEnabled: true,
      timeLeft: 0,
      lettersChecking: true,
      lettersCloseReason: 'manual',
    }),
    false
  );
  // Cifras cierre manual con tiempo restante: SÍ terminado
  assert.equal(
    isRoundDefinitivelyFinished({
      discipline: 'numbers',
      phase: 'playing',
      timerEnabled: true,
      timeLeft: 22,
      numbersCloseReason: 'manual',
    }),
    true
  );

  // Atajos en Cifras jugando: S, R y N bloqueados
  assert.equal(
    canExecuteRoundShortcut({ key: 's', discipline: 'numbers', mode: 'solo', phase: 'playing', isFinished: false }).allow,
    false
  );
  assert.equal(
    canExecuteRoundShortcut({ key: 'r', discipline: 'numbers', mode: 'solo', phase: 'playing', isFinished: false }).allow,
    false
  );
  assert.equal(
    canExecuteRoundShortcut({ key: 'n', discipline: 'numbers', mode: 'solo', phase: 'playing', isFinished: false }).allow,
    false
  );

  // En pausa de Cifras: S bloqueado, R y N (en Práctica) permitidos; N bloqueado en Directo
  assert.equal(
    canExecuteRoundShortcut({ key: 's', discipline: 'numbers', mode: 'solo', phase: 'paused', isFinished: false }).allow,
    false
  );
  assert.equal(
    canExecuteRoundShortcut({ key: 'r', discipline: 'numbers', mode: 'solo', phase: 'paused', isFinished: false }).action,
    'restart'
  );
  assert.equal(
    canExecuteRoundShortcut({ key: 'n', discipline: 'numbers', mode: 'solo', phase: 'paused', isFinished: false }).action,
    'next'
  );
  assert.equal(
    canExecuteRoundShortcut({ key: 'n', discipline: 'numbers', mode: 'live', phase: 'paused', isFinished: false }).allow,
    false
  );

  // En resultados: S permitido; en Directo N sigue bloqueado
  assert.equal(
    canExecuteRoundShortcut({ key: 's', discipline: 'numbers', mode: 'solo', phase: 'playing', isFinished: true }).action,
    'solve'
  );
  assert.equal(
    canExecuteRoundShortcut({ key: 'n', discipline: 'numbers', mode: 'live', phase: 'playing', isFinished: true }).allow,
    false
  );

  // En Letras jugando: S, R, N nunca disparan atajos (deben escribir letras)
  assert.equal(
    canExecuteRoundShortcut({ key: 's', discipline: 'letters', mode: 'solo', phase: 'playing', isFinished: false }).allow,
    false
  );
  assert.equal(
    canExecuteRoundShortcut({ key: 'r', discipline: 'letters', mode: 'solo', phase: 'playing', isFinished: false }).allow,
    false
  );
  assert.equal(
    canExecuteRoundShortcut({ key: 'n', discipline: 'letters', mode: 'solo', phase: 'playing', isFinished: false }).allow,
    false
  );
});

await test('formatRoundMenuHeader y getRoundMenuActions cubren reloj, singular, sin tiempo, Práctica y Directo', () => {
  assert.deepEqual(formatRoundMenuHeader({ timerEnabled: true, timeLeft: 23 }), {
    title: 'En pausa',
    subtitle: '23 segundos restantes',
  });
  assert.deepEqual(formatRoundMenuHeader({ timerEnabled: true, timeLeft: 1 }), {
    title: 'En pausa',
    subtitle: '1 segundo restante',
  });
  assert.deepEqual(formatRoundMenuHeader({ timerEnabled: false, timeLeft: 30 }), {
    title: 'Opciones',
    subtitle: 'Sin límite de tiempo',
  });

  const soloTimed = getRoundMenuActions({ discipline: 'numbers', mode: 'solo', timerEnabled: true });
  assert.deepEqual(
    soloTimed.map((a) => a.label),
    ['Reanudar', 'Reiniciar ronda', 'Nueva ronda', 'Finalizar ronda']
  );

  const soloUntimed = getRoundMenuActions({ discipline: 'letters', mode: 'solo', timerEnabled: false });
  assert.deepEqual(
    soloUntimed.map((a) => a.label),
    ['Continuar', 'Reiniciar ronda', 'Nueva ronda', 'Finalizar ronda']
  );

  const liveNumbers = getRoundMenuActions({ discipline: 'numbers', mode: 'live', timerEnabled: true });
  assert.deepEqual(
    liveNumbers.map((a) => a.label),
    ['Reanudar', 'Reiniciar ronda', 'Editar fichas', 'Finalizar ronda']
  );

  const liveLetters = getRoundMenuActions({ discipline: 'letters', mode: 'live', timerEnabled: true });
  assert.deepEqual(
    liveLetters.map((a) => a.label),
    ['Reanudar', 'Reiniciar ronda', 'Editar letras', 'Finalizar ronda']
  );
});

console.log('\n=== 13. Ciclo de vida iOS en segundo plano (Práctica vs Directo, reloj bloqueado e idempotencia) ===');

await test('Salir con 12 350 ms y volver 5 s / 20 s después en Práctica y Directo (Cifras y Letras)', () => {
  for (const discipline of ['numbers', 'letters']) {
    const dur = discipline === 'letters' ? 30 : 45;

    // 1) Práctica: salir con 12 350 ms y volver 5 s después -> pausa exacta en 12 350 ms
    const soloClock = createRoundClock(dur);
    soloClock.setRemainingMs(12350);
    soloClock.start(1000);
    const soloLife = createVisibilityLifecycleController();

    const hSolo = soloLife.onHide({
      mode: 'solo',
      discipline,
      phase: 'playing',
      timerEnabled: true,
      isRoundFinished: false,
      roundToken: 10,
      clock: soloClock,
      monoNowMs: 1000,
      wallNowMs: 50000,
    });
    assert.equal(hSolo.handled, true);
    assert.equal(hSolo.action, 'pause-solo');
    assert.equal(hSolo.remainingMs, 12350);

    const sSolo = soloLife.onShow({
      mode: 'solo',
      discipline,
      phase: 'paused',
      timerEnabled: true,
      isRoundFinished: false,
      roundToken: 10,
      clock: soloClock,
      monoNowMs: 6000,
      wallNowMs: 55000,
    });
    assert.equal(sSolo.handled, true);
    assert.equal(sSolo.action, 'preserve');
    assert.equal(soloClock.getState().remainingMs, 12350);
    assert.equal(soloClock.getState().running, false);

    // 2) Directo: salir con 12 350 ms y volver 5 s después con reloj monotónico congelado (iPhone bloqueado)
    const liveClockFrozen = createRoundClock(dur);
    liveClockFrozen.setRemainingMs(12350);
    liveClockFrozen.start(1000);
    const liveLifeFrozen = createVisibilityLifecycleController();

    const hLive = liveLifeFrozen.onHide({
      mode: 'live',
      discipline,
      phase: 'playing',
      timerEnabled: true,
      isRoundFinished: false,
      roundToken: 11,
      clock: liveClockFrozen,
      monoNowMs: 1000,
      wallNowMs: 50000,
    });
    assert.equal(hLive.action, 'suspend-live');
    assert.equal(hLive.remainingMs, 12350);

    // monoNowMs sigue en 1000 (bloqueado), pero wallNowMs avanzó 5000 ms -> conserva 7 350 ms sin restar doble
    const sLiveFrozen = liveLifeFrozen.onShow({
      mode: 'live',
      discipline,
      phase: 'playing',
      timerEnabled: true,
      isRoundFinished: false,
      roundToken: 11,
      clock: liveClockFrozen,
      monoNowMs: 1000,
      wallNowMs: 55000,
    });
    assert.equal(sLiveFrozen.action, 'resume-live');
    assert.equal(sLiveFrozen.remainingMs, 7350);
    assert.equal(sLiveFrozen.displaySeconds, 8);
    assert.equal(sLiveFrozen.msToNextTick, 350);

    // 3) Directo cuando ambos relojes (pared y monotónico) avanzan 5 s -> NO descuenta dos veces (sigue 7 350 ms)
    const liveClockBoth = createRoundClock(dur);
    liveClockBoth.setRemainingMs(12350);
    liveClockBoth.start(1000);
    const liveLifeBoth = createVisibilityLifecycleController();
    liveLifeBoth.onHide({
      mode: 'live',
      discipline,
      phase: 'playing',
      timerEnabled: true,
      isRoundFinished: false,
      roundToken: 12,
      clock: liveClockBoth,
      monoNowMs: 1000,
      wallNowMs: 50000,
    });
    const sLiveBoth = liveLifeBoth.onShow({
      mode: 'live',
      discipline,
      phase: 'playing',
      timerEnabled: true,
      isRoundFinished: false,
      roundToken: 12,
      clock: liveClockBoth,
      monoNowMs: 6000,
      wallNowMs: 55000,
    });
    assert.equal(sLiveBoth.remainingMs, 7350);

    // 4) Directo con 20 s fuera -> vencimiento silencioso y cierre único
    const liveClockExp = createRoundClock(dur);
    liveClockExp.setRemainingMs(12350);
    liveClockExp.start(1000);
    const liveLifeExp = createVisibilityLifecycleController();
    liveLifeExp.onHide({
      mode: 'live',
      discipline,
      phase: 'playing',
      timerEnabled: true,
      isRoundFinished: false,
      roundToken: 13,
      clock: liveClockExp,
      monoNowMs: 1000,
      wallNowMs: 50000,
    });
    const sLiveExp = liveLifeExp.onShow({
      mode: 'live',
      discipline,
      phase: 'playing',
      timerEnabled: true,
      isRoundFinished: false,
      roundToken: 13,
      clock: liveClockExp,
      monoNowMs: 21000,
      wallNowMs: 70000,
    });
    assert.equal(sLiveExp.action, 'expire-silently');
    assert.equal(sLiveExp.remainingMs, 0);
    assert.equal(liveClockExp.consumeEndOnce(), true);
    assert.equal(liveClockExp.consumeEndOnce(), false);
  }
});

await test('Pausa manual previa, sin reloj, preparación, cuenta previa, vencimiento al ocultar, duplicados y 10 ciclos', () => {
  for (const discipline of ['numbers', 'letters']) {
    // Pausa manual en Directo prevalece: no descuenta los 20 s fuera
    const pausedClock = createRoundClock(30);
    pausedClock.setRemainingMs(12350);
    const lifePaused = createVisibilityLifecycleController();
    const hPaused = lifePaused.onHide({
      mode: 'live',
      discipline,
      phase: 'paused',
      timerEnabled: true,
      isRoundFinished: false,
      roundToken: 1,
      clock: pausedClock,
      monoNowMs: 1000,
      wallNowMs: 10000,
    });
    assert.equal(hPaused.action, 'preserve');
    const sPaused = lifePaused.onShow({
      mode: 'live',
      discipline,
      phase: 'paused',
      timerEnabled: true,
      isRoundFinished: false,
      roundToken: 1,
      clock: pausedClock,
      monoNowMs: 21000,
      wallNowMs: 30000,
    });
    assert.equal(sPaused.action, 'preserve');
    assert.equal(pausedClock.getState().remainingMs, 12350);

    // Sin reloj (Tiempo infinito): conserva estado sin pausar ni crear reloj
    const untimedClock = createRoundClock(30);
    const lifeUntimed = createVisibilityLifecycleController();
    assert.equal(
      lifeUntimed.onHide({
        mode: 'solo',
        discipline,
        phase: 'playing',
        timerEnabled: false,
        isRoundFinished: false,
        roundToken: 2,
        clock: untimedClock,
        monoNowMs: 1000,
        wallNowMs: 10000,
      }).action,
      'preserve'
    );

    // Preparación / resultados / inicio -> preserve; cuenta previa (dealing) -> abort-dealing
    for (const ph of ['welcome', 'live-setup', 'vowel-pick']) {
      const l = createVisibilityLifecycleController();
      assert.equal(
        l.onHide({ mode: 'solo', discipline, phase: ph, timerEnabled: true, roundToken: 3, clock: untimedClock }).action,
        'preserve'
      );
    }
    const lifeDeal = createVisibilityLifecycleController();
    assert.equal(
      lifeDeal.onHide({ mode: 'solo', discipline, phase: 'dealing', timerEnabled: true, roundToken: 4, clock: untimedClock }).action,
      'abort-dealing'
    );

    // Ocultación justo al vencer (0 ms restantes): cierra en silencio, nunca pausa
    const expClock = createRoundClock(30);
    expClock.setRemainingMs(500);
    expClock.start(1000);
    const lifeAtZero = createVisibilityLifecycleController();
    const hZero = lifeAtZero.onHide({
      mode: 'solo',
      discipline,
      phase: 'playing',
      timerEnabled: true,
      isRoundFinished: false,
      roundToken: 5,
      clock: expClock,
      monoNowMs: 1500,
      wallNowMs: 20000,
    });
    assert.equal(hZero.action, 'expire-silently');
    assert.equal(hZero.remainingMs, 0);

    // Eventos duplicados (visibilitychange + pagehide y pageshow + visibilitychange) + 10 ciclos rápidos en Directo
    const cycleClock = createRoundClock(30);
    cycleClock.setRemainingMs(12350);
    cycleClock.start(1000);
    const lifeCycles = createVisibilityLifecycleController();
    let mono = 1000;
    let wall = 50000;

    for (let i = 0; i < 10; i++) {
      const h1 = lifeCycles.onHide({
        mode: 'live',
        discipline,
        phase: 'playing',
        timerEnabled: true,
        isRoundFinished: false,
        roundToken: 6,
        clock: cycleClock,
        monoNowMs: mono,
        wallNowMs: wall,
      });
      // Duplicado inmediato (pagehide tras visibilitychange) ignorado
      const h2 = lifeCycles.onHide({
        mode: 'live',
        discipline,
        phase: 'playing',
        timerEnabled: true,
        isRoundFinished: false,
        roundToken: 6,
        clock: cycleClock,
        monoNowMs: mono + 50,
        wallNowMs: wall + 50,
      });
      assert.equal(h1.handled, true);
      assert.equal(h2.handled, false);

      // 250 ms oculto en cada ciclo
      mono += 250;
      wall += 250;
      const s1 = lifeCycles.onShow({
        mode: 'live',
        discipline,
        phase: 'playing',
        timerEnabled: true,
        isRoundFinished: false,
        roundToken: 6,
        clock: cycleClock,
        monoNowMs: mono,
        wallNowMs: wall,
      });
      // Duplicado inmediato (visibilitychange tras pageshow) ignorado
      const s2 = lifeCycles.onShow({
        mode: 'live',
        discipline,
        phase: 'playing',
        timerEnabled: true,
        isRoundFinished: false,
        roundToken: 6,
        clock: cycleClock,
        monoNowMs: mono + 10,
        wallNowMs: wall + 10,
      });
      assert.equal(s1.handled, true);
      assert.equal(s2.handled, false);
    }
    // 10 * 250 ms = 2 500 ms descontados -> 9 850 ms exactos
    assert.equal(cycleClock.getState().remainingMs, 9850);
  }
});

console.log('\n=== 14. Audio compatible con otras apps (AudioSession ambient, silencio, interrupciones iOS y carreras) ===');

function createFakeAudioHarness({
  initialState = 'suspended',
  resumeBehavior = 'resolve', // 'resolve' | 'reject' | 'manual'
  hasAudioSession = true,
  audioSessionThrows = false,
} = {}) {
  let createCalls = 0;
  let resumeCalls = 0;
  let suspendCalls = 0;
  let sessionReads = 0;
  let sessionWrites = 0;
  let sessionType = 'auto';
  const createdSources = [];
  const timers = new Map();
  let nextTimerId = 1;
  let pendingResume = null;
  let stateListeners = [];
  let fakeCtx = null;

  const sessionObj = hasAudioSession
    ? {
        get type() {
          sessionReads++;
          return sessionType;
        },
        set type(val) {
          sessionWrites++;
          if (audioSessionThrows) {
            throw new TypeError('AudioSession type not supported');
          }
          sessionType = val;
        },
      }
    : null;

  function createContext() {
    createCalls++;
    stateListeners = [];
    fakeCtx = {
      sampleRate: 44100,
      currentTime: 10,
      state: initialState,
      destination: {},
      addEventListener(ev, fn) {
        if (ev === 'statechange') stateListeners.push(fn);
      },
      createBuffer(_ch, len, sr) {
        const data = new Float32Array(len);
        return {
          duration: len / sr,
          copyToChannel(src) {
            data.set(src);
          },
          getChannelData() {
            return data;
          },
        };
      },
      createGain() {
        return {
          gain: { value: 1 },
          disconnected: false,
          connect() {},
          disconnect() {
            this.disconnected = true;
          },
        };
      },
      createBufferSource() {
        const src = {
          buffer: null,
          startedAt: null,
          stopped: false,
          disconnected: false,
          onended: null,
          connect() {},
          disconnect() {
            this.disconnected = true;
          },
          start(when = 0) {
            this.startedAt = when;
          },
          stop() {
            this.stopped = true;
          },
          triggerEnded() {
            if (typeof this.onended === 'function') this.onended();
          },
        };
        createdSources.push(src);
        return src;
      },
      resume() {
        resumeCalls++;
        if (resumeBehavior === 'reject') {
          return Promise.reject(new Error('NotAllowedError'));
        }
        if (resumeBehavior === 'manual') {
          return new Promise((resolve, reject) => {
            pendingResume = {
              resolve: () => {
                this.state = 'running';
                resolve();
              },
              reject,
            };
          });
        }
        this.state = 'running';
        return Promise.resolve();
      },
      suspend() {
        suspendCalls++;
        this.state = 'suspended';
        return Promise.resolve();
      },
      triggerInterruption() {
        this.state = 'interrupted';
        for (const fn of stateListeners) fn();
      },
    };
    return fakeCtx;
  }

  const setTimer = (fn, ms) => {
    const id = nextTimerId++;
    timers.set(id, { fn, ms });
    return id;
  };
  const clearTimer = (id) => {
    timers.delete(id);
  };
  const flushTimers = () => {
    for (const [id, entry] of Array.from(timers.entries())) {
      timers.delete(id);
      entry.fn();
    }
  };

  return {
    createContext,
    getAudioSession: () => sessionObj,
    setTimer,
    clearTimer,
    flushTimers,
    getPendingTimersCount: () => timers.size,
    getStats: () => ({
      createCalls,
      resumeCalls,
      suspendCalls,
      sessionReads,
      sessionWrites,
      sessionType,
      sourcesCount: createdSources.length,
    }),
    getSources: () => createdSources,
    getCtx: () => fakeCtx,
    getPendingResume: () => pendingResume,
  };
}

await test('Silencio general, AudioSession ambient única y tolerancia a falta de AudioSession', async () => {
  let soundEnabled = false;
  let visible = true;
  let roundActive = false;

  const h = createFakeAudioHarness({ initialState: 'suspended', hasAudioSession: true });
  const ctrl = createGameAudioController({
    createContext: h.createContext,
    getAudioSession: h.getAudioSession,
    isSoundEnabled: () => soundEnabled,
    isPageVisible: () => visible,
    isRoundActive: () => roundActive,
    setTimer: h.setTimer,
    clearTimer: h.clearTimer,
  });

  // Con silencio general: cero aperturas, cero escrituras en audioSession y cero fuentes
  assert.equal(ctrl.unlockFromGesture(), false);
  assert.equal(ctrl.play('tick', () => new Float32Array(64), { fromUserGesture: true }), null);
  assert.equal(h.getStats().createCalls, 0);
  assert.equal(h.getStats().sessionWrites, 0);
  assert.equal(h.getStats().sourcesCount, 0);

  // Al activar sonido y desbloquear en gesto: configura 'ambient' una sola vez y reutiliza un único AudioContext
  soundEnabled = true;
  assert.equal(ctrl.unlockFromGesture(), true);
  await Promise.resolve();
  assert.equal(h.getStats().createCalls, 1);
  assert.equal(h.getStats().sessionType, 'ambient');
  assert.equal(h.getStats().sessionWrites, 1);

  // Varios sonidos posteriores NO reescriben audioSession.type ni crean otro contexto
  roundActive = true;
  ctrl.play('t1', () => new Float32Array(64), { tag: 'round' });
  ctrl.play('t2', () => new Float32Array(64), { tag: 'ui', fromUserGesture: true });
  assert.equal(h.getStats().createCalls, 1);
  assert.equal(h.getStats().sessionWrites, 1);
  assert.equal(ctrl.getActiveCount(), 2);

  // Sin soporte de AudioSession o con setter que lanza error: nunca bloquea el juego
  const hNoSession = createFakeAudioHarness({ hasAudioSession: false });
  const ctrlNoSession = createGameAudioController({
    createContext: hNoSession.createContext,
    getAudioSession: hNoSession.getAudioSession,
    isSoundEnabled: () => true,
    isPageVisible: () => true,
    setTimer: hNoSession.setTimer,
    clearTimer: hNoSession.clearTimer,
  });
  assert.notEqual(ctrlNoSession.play('ok', () => new Float32Array(32), { fromUserGesture: true }), null);

  const hThrowSession = createFakeAudioHarness({ hasAudioSession: true, audioSessionThrows: true });
  const ctrlThrowSession = createGameAudioController({
    createContext: hThrowSession.createContext,
    getAudioSession: hThrowSession.getAudioSession,
    isSoundEnabled: () => true,
    isPageVisible: () => true,
    setTimer: hThrowSession.setTimer,
    clearTimer: hThrowSession.clearTimer,
  });
  assert.notEqual(ctrlThrowSession.play('ok', () => new Float32Array(32), { fromUserGesture: true }), null);
});

await test('Interrupción iOS, rechazo de resume(), silencio en preescucha, pausa en últimos 10 s y carreras', async () => {
  let soundEnabled = true;
  let visible = true;
  let roundActive = true;

  const h = createFakeAudioHarness({ initialState: 'running' });
  const ctrl = createGameAudioController({
    createContext: h.createContext,
    getAudioSession: h.getAudioSession,
    isSoundEnabled: () => soundEnabled,
    isPageVisible: () => visible,
    isRoundActive: () => roundActive,
    setTimer: h.setTimer,
    clearTimer: h.clearTimer,
  });

  // 1) Preescucha con varias fuentes programadas -> silenciar corta todas al instante y suspende sin dejar timers
  for (let i = 0; i < 4; i++) {
    ctrl.play(`prev:${i}`, () => new Float32Array(64), {
      delaySec: i * 0.5,
      tag: 'preview',
      fromUserGesture: true,
    });
  }
  assert.equal(ctrl.getActiveCount(), 4);
  soundEnabled = false;
  ctrl.stopAllAndSuspend();
  assert.equal(ctrl.getActiveCount(), 0);
  assert.equal(h.getSources().every((s) => s.stopped && s.disconnected), true);
  assert.equal(h.getPendingTimersCount(), 0);

  // 2) Pausa en los últimos 10 segundos: cancela subtics programados de la ronda sin afectar reloj
  soundEnabled = true;
  ctrl.unlockFromGesture();
  await Promise.resolve();
  ctrl.play('tick:4', () => new Float32Array(64), { tag: 'round', delaySec: 0 });
  ctrl.play('tick:4b', () => new Float32Array(64), { tag: 'round', delaySec: 0.5 });
  assert.equal(ctrl.getActiveCount(), 2);
  roundActive = false;
  ctrl.cancelRoundSounds({ keepResult: false });
  assert.equal(ctrl.getActiveCount(), 0);
  // Limpiar el timer de inactividad al finalizar
  h.flushTimers();
  assert.equal(h.getPendingTimersCount(), 0);

  // 3) Interrupción de iOS con página visible: corta fuentes afectadas, descarta tics sin gesto y se recupera en siguiente gesto
  roundActive = true;
  ctrl.unlockFromGesture();
  await Promise.resolve();
  ctrl.play('tick:active', () => new Float32Array(64), { tag: 'round' });
  assert.equal(ctrl.getActiveCount(), 1);

  h.getCtx().triggerInterruption();
  assert.equal(ctrl.getActiveCount(), 0);
  // Tick automático sin gesto mientras sigue interrumpido -> descartado sin lanzar error ni encolar
  assert.equal(ctrl.play('tick:stale', () => new Float32Array(64), { tag: 'round', fromUserGesture: false }), null);
  // Siguiente gesto válido del jugador -> recupera el contexto
  assert.notEqual(ctrl.play('ui:tap', () => new Float32Array(64), { tag: 'ui', fromUserGesture: true }), null);

  // 4) Rechazo de resume() -> cero promesas sin manejar ni bloqueo
  const hReject = createFakeAudioHarness({ initialState: 'suspended', resumeBehavior: 'reject' });
  const ctrlReject = createGameAudioController({
    createContext: hReject.createContext,
    getAudioSession: hReject.getAudioSession,
    isSoundEnabled: () => true,
    isPageVisible: () => true,
    setTimer: hReject.setTimer,
    clearTimer: hReject.clearTimer,
  });
  assert.equal(ctrlReject.unlockFromGesture(), true);
  await new Promise((r) => setTimeout(r, 10));

  // 5) Carrera: resume() tarda y se resuelve cuando la app ya se ocultó -> vuelve a suspender de inmediato
  let raceVisible = true;
  const hManual = createFakeAudioHarness({ initialState: 'suspended', resumeBehavior: 'manual' });
  const ctrlManual = createGameAudioController({
    createContext: hManual.createContext,
    getAudioSession: hManual.getAudioSession,
    isSoundEnabled: () => true,
    isPageVisible: () => raceVisible,
    setTimer: hManual.setTimer,
    clearTimer: hManual.clearTimer,
  });
  ctrlManual.unlockFromGesture();
  raceVisible = false;
  ctrlManual.stopAllAndSuspend();
  hManual.getPendingResume().resolve();
  await Promise.resolve();
  assert.equal(hManual.getCtx().state, 'suspended');
});

console.log('\n=== 15. Regresión: arranque del reloj de Letras tras cierre manual de Cifras ===');

await test('canStartRoundTimer e isRoundDefinitivelyFinished permiten arrancar Letras aunque Cifras tuviera numbersFinishedManually=true', () => {
  // Escenario real de TV: jugador se planta en Cifras en directo (numbersFinishedManually=true, numbersCloseReason='manual')
  // y cambia a Letras en directo (30s): Letras NO está terminada y su temporizador DEBE arrancar
  const lettersAfterNumbersPlantarme = {
    discipline: 'letters',
    phase: 'playing',
    timerEnabled: true,
    timeLeft: 30,
    exactReached: true,
    numbersCloseReason: 'manual',
    numbersAbandoned: true,
    numbersFinishedManually: true,
    lettersRevealed: false,
    lettersChecking: false,
    lettersCloseReason: null,
  };
  const finishedInLetters = isRoundDefinitivelyFinished(lettersAfterNumbersPlantarme);
  assert.equal(finishedInLetters, false);
  assert.equal(
    canStartRoundTimer({
      timerEnabled: true,
      phase: 'playing',
      isFinished: finishedInLetters,
    }),
    true
  );

  // Y a la inversa: Cifras en directo arranca aunque Letras tuviera lettersRevealed=true
  const numbersAfterLettersClose = {
    discipline: 'numbers',
    phase: 'playing',
    timerEnabled: true,
    timeLeft: 45,
    exactReached: false,
    numbersCloseReason: null,
    numbersAbandoned: false,
    numbersFinishedManually: false,
    lettersRevealed: true,
    lettersChecking: false,
    lettersCloseReason: 'manual',
  };
  const finishedInNumbers = isRoundDefinitivelyFinished(numbersAfterLettersClose);
  assert.equal(finishedInNumbers, false);
  assert.equal(
    canStartRoundTimer({
      timerEnabled: true,
      phase: 'playing',
      isFinished: finishedInNumbers,
    }),
    true
  );

  // En cambio, una ronda ya cerrada en su propia disciplina NO vuelve a arrancar el reloj
  assert.equal(
    canStartRoundTimer({
      timerEnabled: true,
      phase: 'playing',
      isFinished: true,
    }),
    false
  );
});

console.log('\n=== 16. Tarjetas de resultados: contador de letras e invitaciones al solucionador ===');

await test('countWordLetters y formatLetterCountLabel cuentan bien tildes, diéresis, NFD y singular/plural', () => {
  assert.equal(countWordLetters('DUELO'), 5);
  assert.equal(countWordLetters('MURCIÉLAGO'), 10);
  // NFD descompuesto (E + combining acute) debe seguir contando 1 letra
  assert.equal(countWordLetters('MURCIE\u0301LAGO'), 10);
  assert.equal(countWordLetters('PINGÜINO'), 8);
  assert.equal(countWordLetters('CAMION'), 6);
  assert.equal(countWordLetters('  '), 0);
  assert.equal(formatLetterCountLabel(1), '1 letra');
  assert.equal(formatLetterCountLabel(5), '5 letras');
  assert.equal(formatLetterCountLabel(10), '10 letras');
});

await test('getLettersSolverInvitation cubre todos los escenarios sin revelar palabras', () => {
  // Varias máximas de 7 letras sin haberlas acertado
  assert.deepEqual(
    getLettersSolverInvitation({
      maxLength: 7,
      maxWordsCount: 4,
      otherMaxWordsCount: 4,
      playerMatchedMax: false,
      dictionaryLoaded: true,
    }),
    { show: true, label: 'Ver palabras de 7 letras', compactLabel: 'Ver las más largas', excludePlayerWord: false }
  );

  // Única máxima de 8 letras sin haberla acertado
  assert.deepEqual(
    getLettersSolverInvitation({
      maxLength: 8,
      maxWordsCount: 1,
      otherMaxWordsCount: 1,
      playerMatchedMax: false,
      dictionaryLoaded: true,
    }),
    { show: true, label: 'Ver la palabra de 8 letras', compactLabel: 'Ver la más larga', excludePlayerWord: false }
  );

  // Jugador acierta el máximo y existen otras máximas
  assert.deepEqual(
    getLettersSolverInvitation({
      maxLength: 7,
      maxWordsCount: 3,
      otherMaxWordsCount: 2,
      playerMatchedMax: true,
      dictionaryLoaded: true,
    }),
    { show: true, label: 'Ver otras de 7 letras', compactLabel: 'Ver las más largas', excludePlayerWord: true }
  );

  // Jugador acierta el máximo único
  assert.deepEqual(
    getLettersSolverInvitation({
      maxLength: 10,
      maxWordsCount: 1,
      otherMaxWordsCount: 0,
      playerMatchedMax: true,
      dictionaryLoaded: true,
    }),
    { show: true, label: 'Ver soluciones', compactLabel: 'Ver soluciones', excludePlayerWord: false }
  );

  // Sin palabras de 5+ letras en el diccionario
  assert.deepEqual(
    getLettersSolverInvitation({
      maxLength: 4,
      maxWordsCount: 0,
      otherMaxWordsCount: 0,
      playerMatchedMax: false,
      dictionaryLoaded: true,
    }),
    { show: false, label: '', compactLabel: '', excludePlayerWord: false }
  );

  // Diccionario aún no cargado
  assert.deepEqual(
    getLettersSolverInvitation({ dictionaryLoaded: false }),
    { show: true, label: 'Ver soluciones', compactLabel: 'Ver soluciones', excludePlayerWord: false }
  );
});

await test('getNumbersSolverInvitation adapta el texto a exacto, aproximación y búsqueda acotada', () => {
  assert.deepEqual(
    getNumbersSolverInvitation({
      target: 743,
      playerExact: true,
      solverExact: true,
      solverExhaustive: true,
    }),
    { show: true, label: 'Ver solución paso a paso', compactLabel: 'Ver solución' }
  );

  assert.deepEqual(
    getNumbersSolverInvitation({
      target: 743,
      playerExact: false,
      solverExact: true,
      solverExhaustive: true,
    }),
    { show: true, label: 'Ver cómo llegar al 743', compactLabel: 'Ver solución' }
  );

  assert.deepEqual(
    getNumbersSolverInvitation({
      target: 743,
      playerExact: false,
      solverExact: false,
      solverExhaustive: true,
    }),
    { show: true, label: 'Ver la mejor aproximación', compactLabel: 'Ver solución' }
  );

  assert.deepEqual(
    getNumbersSolverInvitation({
      target: 743,
      playerExact: false,
      solverExact: false,
      solverExhaustive: false,
    }),
    { show: true, label: 'Ver el cálculo encontrado', compactLabel: 'Ver solución' }
  );
});

console.log('\n=== 17. Entrega 2 (A1, A2, A6): preferencias seguras y reglas efectivas de ronda ===');

await test('createSafeStorage tolera fallos en getter de localStorage, getItem y setItem (A6)', () => {
  // 1) Getter lanza SecurityError al acceder a window.localStorage
  const throwingGetter = createSafeStorage(() => {
    throw new Error('SecurityError');
  });
  assert.equal(throwingGetter.getItem('calc-cifras-sound'), null);
  assert.equal(throwingGetter.setItem('calc-cifras-sound', 'false'), false);
  // Conserva la selección en memoria durante la sesión
  assert.equal(throwingGetter.getItem('calc-cifras-sound'), 'false');

  // 2) getItem lanza pero setItem funciona
  const store = new Map();
  const brokenRead = createSafeStorage(() => ({
    getItem() {
      throw new Error('ReadError');
    },
    setItem(k, v) {
      store.set(k, v);
    },
  }));
  assert.equal(brokenRead.getItem('k1'), null);
  assert.equal(brokenRead.setItem('k1', 'v1'), true);
  assert.equal(brokenRead.getItem('k1'), 'v1');

  // 3) setItem lanza QuotaExceededError pero getItem funciona
  const brokenWrite = createSafeStorage(() => ({
    getItem(k) {
      return store.has(k) ? store.get(k) : null;
    },
    setItem() {
      throw new Error('QuotaExceededError');
    },
  }));
  assert.equal(brokenWrite.setItem('calc-cifras-sound', 'false'), false);
  assert.equal(brokenWrite.getItem('calc-cifras-sound'), 'false');
});

await test('resolveEffectiveRoundRules aísla Práctica vs Directo y congela reglas de ronda (A1, A2)', () => {
  const prefs = {
    infiniteTime: true,
    largeCount: '3',
    vowelCount: '5',
    askVowelsEachRound: false,
    requireAccents: false,
    liveValidateWords: true,
  };
  const soloRules = resolveEffectiveRoundRules(prefs, 'solo');
  assert.equal(soloRules.timerEnabled, false);
  assert.equal(soloRules.liveValidateWords, true);
  assert.equal(soloRules.requireAccents, false);
  assert.equal(soloRules.largeCount, '3');
  assert.equal(soloRules.vowelCount, '5');
  assert.equal(soloRules.askVowelsEachRound, false);

  // En Directo el reloj de TV SIEMPRE está activo aunque infiniteTime sea true
  const liveRules = resolveEffectiveRoundRules(prefs, 'live');
  assert.equal(liveRules.timerEnabled, true);
  assert.equal(liveRules.liveValidateWords, true);

  // Mutar prefs después no altera las reglas ya capturadas de la ronda en curso
  prefs.liveValidateWords = false;
  prefs.infiniteTime = false;
  assert.equal(soloRules.liveValidateWords, true);
  assert.equal(soloRules.timerEnabled, false);
});

await test('shouldClearLettersDraftAfterAsyncSubmit protege el borrador editado durante carga lenta (A5)', () => {
  // Misma ronda, mismo borrador, jugando -> SÍ limpia
  assert.equal(
    shouldClearLettersDraftAfterAsyncSubmit({
      submitRoundToken: 5,
      currentRoundToken: 5,
      submitDraftRev: 12,
      currentDraftRev: 12,
      discipline: 'letters',
      phase: 'playing',
      roundClosed: false,
    }),
    true
  );
  // El jugador añadió letras (DUELO -> DUELORY) mientras cargaba el diccionario -> NO limpia
  assert.equal(
    shouldClearLettersDraftAfterAsyncSubmit({
      submitRoundToken: 5,
      currentRoundToken: 5,
      submitDraftRev: 12,
      currentDraftRev: 14,
      discipline: 'letters',
      phase: 'playing',
      roundClosed: false,
    }),
    false
  );
  // Cambió de ronda, se pausó o se cerró -> NO limpia
  assert.equal(
    shouldClearLettersDraftAfterAsyncSubmit({
      submitRoundToken: 5,
      currentRoundToken: 6,
      submitDraftRev: 12,
      currentDraftRev: 12,
      discipline: 'letters',
      phase: 'playing',
      roundClosed: false,
    }),
    false
  );
  assert.equal(
    shouldClearLettersDraftAfterAsyncSubmit({
      submitRoundToken: 5,
      currentRoundToken: 5,
      submitDraftRev: 12,
      currentDraftRev: 12,
      discipline: 'letters',
      phase: 'playing',
      roundClosed: true,
    }),
    false
  );
});

await test('Atril sin solución (dead-rack) cierra Letras en modo resultado con salida a Nueva ronda (A4)', () => {
  const deadRackState = {
    discipline: 'letters',
    phase: 'playing',
    timerEnabled: true,
    timeLeft: 29,
    lettersRevealed: true,
    lettersChecking: false,
    lettersCloseReason: 'dead-rack',
  };
  assert.equal(isRoundDefinitivelyFinished(deadRackState), true);
  assert.equal(isLettersResultMode(deadRackState), true);
});

console.log('\n=== 18. Entrega 2 (B3, B4): pausa al límite real y carrera de AudioContext.resume() ===');

await test('B3: createRoundClock.isExpired detecta plazo vencido antes del siguiente tick visual', () => {
  const clock = createRoundClock(30);
  clock.start(1000);
  assert.equal(clock.isExpired(30999), false);
  assert.equal(clock.isExpired(31000), true);
  // El cierre único sigue garantizado aunque se intente pausar/cerrar en el mismo instante
  assert.equal(clock.consumeEndOnce(), true);
  assert.equal(clock.consumeEndOnce(), false);
});

await test('B4: dos AudioContext.resume() resueltos en orden inverso no suspenden la ronda activa', async () => {
  let soundEnabled = true;
  let pageVisible = true;
  let suspendCalls = 0;
  const resolvers = [];
  const fakeCtx = {
    state: 'suspended',
    sampleRate: 44100,
    currentTime: 0,
    destination: {},
    resume() {
      return new Promise((resolve) => {
        resolvers.push(() => {
          fakeCtx.state = 'running';
          resolve();
        });
      });
    },
    suspend() {
      suspendCalls++;
      fakeCtx.state = 'suspended';
      return Promise.resolve();
    },
    createBuffer(ch, len, sr) {
      return {
        length: len,
        sampleRate: sr,
        copyToChannel() {},
        getChannelData() {
          return new Float32Array(len);
        },
      };
    },
    createGain() {
      return { gain: { value: 1 }, connect() {}, disconnect() {} };
    },
    createBufferSource() {
      return { buffer: null, connect() {}, start() {}, stop() {}, disconnect() {}, onended: null };
    },
  };

  const audio = createGameAudioController({
    createContext: () => fakeCtx,
    isSoundEnabled: () => soundEnabled,
    isPageVisible: () => pageVisible,
    isRoundActive: () => true,
  });

  // 1) Ronda 1 pide resume() (promesa #1 queda pendiente)
  audio.unlockFromGesture();
  assert.equal(resolvers.length, 1);

  // 2) Cambia de ronda (incrementa generation) y vuelve a pedir resume() (promesa #2)
  audio.cancelRoundSounds({ keepResult: false });
  fakeCtx.state = 'suspended';
  audio.unlockFromGesture();
  assert.equal(resolvers.length, 2);

  // 3) Se resuelve primero la promesa #2 (ronda actual) -> contexto queda running
  resolvers[1]();
  await Promise.resolve();
  assert.equal(fakeCtx.state, 'running');
  assert.equal(suspendCalls, 0);

  // 4) Ahora se resuelve tarde la promesa #1 (generación antigua) -> NO debe suspender el contexto vigente!
  resolvers[0]();
  await Promise.resolve();
  assert.equal(fakeCtx.state, 'running');
  assert.equal(suspendCalls, 0);

  // 5) En cambio, si el usuario silencia o se oculta la página antes de resolverse la última promesa, SÍ suspende
  fakeCtx.state = 'suspended';
  audio.unlockFromGesture();
  assert.equal(resolvers.length, 3);
  soundEnabled = false;
  resolvers[2]();
  await Promise.resolve();
  assert.equal(suspendCalls, 1);
  assert.equal(fakeCtx.state, 'suspended');
});

console.log('\n=== 19. Entrega 3 · Bloque 1: atajos de teclado desde botones de resultados y restricciones ===');

await test('canExecuteRoundShortcut permite S/R/N en botón de resultado tras Escape y respeta bloqueos', () => {
  // Foco en #verdict-solve-btn tras cerrar solución con Escape -> N, S y R funcionan en Práctica
  assert.deepEqual(
    canExecuteRoundShortcut({
      key: 'n',
      discipline: 'numbers',
      mode: 'solo',
      phase: 'playing',
      isFinished: true,
      interactiveTarget: true,
      allowResultButtonFocus: true,
      canSolve: true,
      canRestart: true,
    }),
    { allow: true, action: 'next' }
  );
  assert.deepEqual(
    canExecuteRoundShortcut({
      key: 's',
      discipline: 'letters',
      mode: 'solo',
      phase: 'playing',
      isFinished: true,
      interactiveTarget: true,
      allowResultButtonFocus: true,
      canSolve: true,
      canRestart: true,
    }),
    { allow: true, action: 'solve' }
  );
  // Sin botón de solución disponible (canSolve: false) -> S bloqueado
  assert.equal(
    canExecuteRoundShortcut({
      key: 's',
      discipline: 'letters',
      mode: 'solo',
      phase: 'playing',
      isFinished: true,
      interactiveTarget: true,
      allowResultButtonFocus: true,
      canSolve: false,
    }).allow,
    false
  );
  // Atril imposible (canRestart: false) -> R bloqueado
  assert.equal(
    canExecuteRoundShortcut({
      key: 'r',
      discipline: 'letters',
      mode: 'solo',
      phase: 'playing',
      isFinished: true,
      interactiveTarget: true,
      allowResultButtonFocus: true,
      canRestart: false,
    }).allow,
    false
  );
  // En Directo -> N bloqueado incluso en resultado
  assert.equal(
    canExecuteRoundShortcut({
      key: 'n',
      discipline: 'numbers',
      mode: 'live',
      phase: 'playing',
      isFinished: true,
      interactiveTarget: true,
      allowResultButtonFocus: true,
    }).allow,
    false
  );
  // En enlace (p. ej. RAE) -> allowResultButtonFocus es false -> bloqueado
  assert.equal(
    canExecuteRoundShortcut({
      key: 'n',
      discipline: 'letters',
      mode: 'solo',
      phase: 'playing',
      isFinished: true,
      interactiveTarget: true,
      allowResultButtonFocus: false,
    }).allow,
    false
  );
});

console.log('\n=== 20. Entrega 3 · Bloque 2: normalización NFC/NFD, Ñ y diagnóstico de tildes/diéresis ===');

await test('diagnoseDiacriticMismatch cubre los 8 casos de tildes y diéresis con tono y srPrefix exactos', () => {
  const cases = [
    ['MÚTUAS', 'mutuas', '¡Ay, sobraba la tilde!', '«MUTUAS» se escribe sin tilde.', 'Error de acentuación: '],
    ['CAMION', 'camión', '¡Ay, faltaba la tilde!', 'Se escribe «CAMIÓN».', 'Error de acentuación: '],
    ['CÁMION', 'camión', '¡Ay, la tilde iba en otra letra!', 'Se escribe «CAMIÓN».', 'Error de acentuación: '],
    ['PINGUINO', 'pingüino', '¡Ay, faltaba la diéresis!', 'Se escribe «PINGÜINO».', 'Error de diéresis: '],
    ['CÜENTO', 'cuento', '¡Ay, sobraba la diéresis!', '«CUENTO» se escribe sin diéresis.', 'Error de diéresis: '],
    ['PINGÚINO', 'pingüino', '¡Ay, ahí iba una diéresis!', 'Se escribe «PINGÜINO».', 'Error de diéresis: '],
    ['ARGÜIA', 'argüía', '¡Ay, faltaba la tilde!', 'Se escribe «ARGÜÍA».', 'Error de acentuación: '],
    ['ARGUIA', 'argüía', '¡Ay, faltaban la diéresis y la tilde!', 'Se escribe «ARGÜÍA».', 'Error de diéresis y acentuación: '],
  ];
  for (const [raw, sug, headline, correction, srPrefix] of cases) {
    const res = diagnoseDiacriticMismatch(raw, sug);
    assert.equal(res.headline, headline, `headline para ${raw}`);
    assert.equal(res.correction, correction, `correction para ${raw}`);
    assert.equal(res.srPrefix, srPrefix, `srPrefix para ${raw}`);
  }
  // Pista en validación inmediata para diéresis sin revelar la solución
  const diaRes = diagnoseDiacriticMismatch('PINGUINO', 'pingüino');
  assert.ok(diaRes.liveHint.toLowerCase().includes('diéresis'));
  assert.ok(!diaRes.liveHint.toUpperCase().includes('PINGÜINO'));
});

await test('validateWord y stripAccents normalizan NFC/NFD conservando Ñ y longitudes reales (CAMIÓN, PINGÜINO, CIGÜEÑA, ABSENTAS)', () => {
  loadDictionaryFromText(fs.readFileSync(WORDS_PATH, 'utf8'));

  // CAMIÓN NFC y NFD (O + combining acute) -> 6 letras válidas
  const camionNfc = validateWord('CAMIÓN', { requireAccents: true });
  const camionNfd = validateWord('CAMIO\u0301N', { requireAccents: true });
  assert.deepEqual(camionNfc, { valid: true, canonical: 'camión', length: 6 });
  assert.deepEqual(camionNfd, { valid: true, canonical: 'camión', length: 6 });

  // PINGÜINO NFC y NFD (U + combining diaeresis) -> 8 letras válidas
  const pingNfc = validateWord('PINGÜINO', { requireAccents: true });
  const pingNfd = validateWord('PINGU\u0308INO', { requireAccents: true });
  assert.deepEqual(pingNfc, { valid: true, canonical: 'pingüino', length: 8 });
  assert.deepEqual(pingNfd, { valid: true, canonical: 'pingüino', length: 8 });

  // CIGÜEÑA NFD (U+0308 y N+0303) y ABSENTAS
  const ciguenaNfd = validateWord('CIGU\u0308EN\u0303A', { requireAccents: true });
  assert.deepEqual(ciguenaNfd, { valid: true, canonical: 'cigüeña', length: 7 });
  const absentas = validateWord('ABSENTAS', { requireAccents: true });
  assert.deepEqual(absentas, { valid: true, canonical: 'absentas', length: 8 });

  // Sin exigir tildes: acepta PINGUINO y devuelve forma canónica pingüino
  const pingRelaxed = validateWord('PINGUINO', { requireAccents: false });
  assert.deepEqual(pingRelaxed, { valid: true, canonical: 'pingüino', length: 8 });

  // stripAccents con Ñ descompuesta en NFD conserva la ñ (no la convierte en n)
  const tenWithNfdEnye = 'CIGU\u0308EN\u0303AOSR';
  const cleaned = stripAccents(tenWithNfdEnye).toUpperCase().replace(/[^A-ZÑ]/g, '');
  assert.equal(cleaned, 'CIGUEÑAOSR');
  assert.equal(cleaned.length, 10);
});

console.log('\n=== 21. Entrega 3 · Bloque 3: soluciones completas de Letras y caché de Cifras ===');

await test('solveLetters devuelve listas completas (28 para EFERENTEAE y ABOCABAMOS, 0 para XYTOOOPYEO) y caché consistente 1<->28<->30', () => {
  loadDictionaryFromText(fs.readFileSync(WORDS_PATH, 'utf8'));

  const efe28 = solveLetters([...'EFERENTEAE'], 28, 5);
  assert.equal(efe28.bestLength, 8);
  assert.equal(efe28.words.length, 28);

  const abo28 = solveLetters([...'ABOCABAMOS'], 28, 5);
  assert.equal(abo28.bestLength, 10);
  assert.equal(abo28.words.length, 28);

  const dead = solveLetters([...'XYTOOOPYEO'], 28, 5);
  assert.equal(dead.bestLength, 0);
  assert.equal(dead.words.length, 0);

  // Orden creciente 1 -> 28 -> 30 y decreciente 30 -> 28 -> 1 usando la caché
  resetDictionaryForTesting();
  loadDictionaryFromText(fs.readFileSync(WORDS_PATH, 'utf8'));
  const r1 = solveLetters([...'EFERENTEAE'], 1, 5);
  const r28 = solveLetters([...'EFERENTEAE'], 28, 5);
  const r30 = solveLetters([...'EFERENTEAE'], 30, 5);
  assert.equal(r1.words.length, 1);
  assert.equal(r28.words.length, 28);
  assert.equal(r30.words.length, 30);
  assert.equal(r28.cached, true);
  assert.equal(r30.cached, true);
  assert.deepEqual(r1.words, r30.words.slice(0, 1));
  assert.deepEqual(r28.words, r30.words.slice(0, 28));

  // Orden inverso 30 -> 28 -> 1 sobre ABOCABAMOS
  const b30 = solveLetters([...'ABOCABAMOS'], 30, 5);
  const b28 = solveLetters([...'ABOCABAMOS'], 28, 5);
  const b1 = solveLetters([...'ABOCABAMOS'], 1, 5);
  assert.equal(b30.words.length, 30);
  assert.equal(b28.words.length, 28);
  assert.equal(b1.words.length, 1);
  assert.equal(b28.cached, true);
  assert.equal(b1.cached, true);
  assert.deepEqual(b1.words, b30.words.slice(0, 1));
});

await test('createNumbersSolutionCache reutiliza el cálculo de Cifras entre cierre y modal (0 cálculos extra)', () => {
  let calls = 0;
  const cache = createNumbersSolutionCache((nums, target) => {
    calls++;
    return solveNumbers(nums, target);
  });

  const first = cache.getOrSolve([100, 7, 50, 9, 3, 2], 743);
  const second = cache.getOrSolve([2, 3, 7, 9, 50, 100], 743);
  const third = cache.getOrSolve([100, 7, 50, 9, 3, 2], 743);
  assert.equal(calls, 1);
  assert.equal(first.fromCache, false);
  assert.equal(second.fromCache, true);
  assert.equal(third.fromCache, true);
  assert.equal(first.exact, true);
  assert.equal(second.bestValue, first.bestValue);

  // Cambiar de tirada u objetivo recalcula
  const other = cache.getOrSolve([1, 1, 2, 2, 3, 3], 999);
  assert.equal(calls, 2);
  assert.equal(other.fromCache, false);
  assert.equal(other.exact, false);
  assert.equal(other.bestValue, 81);
});

console.log('\n=== 22. Cierre Entrega 3: CÁMIÓN, pistas sin toque corto y atril CIGÜEÑAAEO en NFC/NFD ===');

await test('diagnoseDiacriticMismatch maneja CÁMIÓN sin decir "sin tilde" y las pistas no sugieren toque corto', () => {
  const doubleAcute = diagnoseDiacriticMismatch('CÁMIÓN', 'camión');
  assert.equal(doubleAcute.headline, '¡Ay, sobraba la tilde!');
  assert.equal(doubleAcute.correction, 'Se escribe «CAMIÓN».');
  assert.ok(!doubleAcute.liveHint.toLowerCase().includes('toca'));

  // Verificar que ninguna pista inmediata aconseja tocar la vocal/U
  for (const [raw, sug] of [
    ['MÚTUAS', 'mutuas'],
    ['CAMION', 'camión'],
    ['CÁMION', 'camión'],
    ['PINGUINO', 'pingüino'],
    ['CÜENTO', 'cuento'],
    ['PINGÚINO', 'pingüino'],
    ['ARGÜIA', 'argüía'],
    ['ARGUIA', 'argüía'],
  ]) {
    const res = diagnoseDiacriticMismatch(raw, sug);
    assert.ok(!res.liveHint.toLowerCase().includes('toca'), `liveHint no debe decir "toca" para ${raw}`);
  }
});

await test('solveLetters con CIGÜEÑAAEO en NFC y NFD devuelve las mismas listas con cigüeña, reutiliza caché y distingue N de Ñ', () => {
  resetDictionaryForTesting();
  loadDictionaryFromText(fs.readFileSync(WORDS_PATH, 'utf8'));

  const nfcRack = [...'CIGÜEÑAAEO'];
  const nfdRack = [...'CIGÜEÑAAEO'.normalize('NFD')];
  assert.ok(nfdRack.length > nfcRack.length, 'NFD debe tener más elementos al separar code points');

  const nfcRes = solveLetters(nfcRack, 50, 5);
  const nfdRes = solveLetters(nfdRack, 50, 5);
  assert.deepEqual(nfdRes.words, nfcRes.words);
  assert.equal(nfdRes.bestLength, nfcRes.bestLength);
  assert.equal(nfdRes.cached, true);
  assert.ok(nfcRes.words.includes('cigüeña'), 'Debe incluir cigüeña al pedir suficientes resultados');

  // N y Ñ siguen siendo distintas: con N en lugar de Ñ no puede formar cigüeña
  const withoutEnye = solveLetters([...'CIGÜENAAEO'], 50, 5);
  assert.ok(!withoutEnye.words.includes('cigüeña'), 'N no debe sustituir a Ñ');
});

console.log('\n=== 23. Ajustes dependientes: vocales por defecto y sonido al tocar fichas ===');

await test('getDependentSettingsState deshabilita vocales si se pregunta y sonido táctil si el altavoz está silenciado', () => {
  assert.deepEqual(
    getDependentSettingsState({ askVowelsEachRound: true, soundEnabled: true }),
    {
      vowelsDisabled: true,
      vowelsDescription: 'Para cambiar este valor, desactiva “Ofrecer número de vocales”',
      uiSoundsDisabled: false,
      uiSoundsDescription: 'Toque sutil al pulsar cifras, letras y operadores',
    }
  );
  assert.deepEqual(
    getDependentSettingsState({ askVowelsEachRound: false, soundEnabled: false }),
    {
      vowelsDisabled: false,
      vowelsDescription: 'Se usará en las nuevas rondas de Letras en Práctica',
      uiSoundsDisabled: true,
      uiSoundsDescription: 'Activa el sonido en la barra superior para usar esta opción',
    }
  );
});

console.log('\n=== 24. Letras: botón contextual de tilde/diéresis (5 estados) y protección de consonantes ===');

await test('getLettersAccentButtonState deriva los cinco estados exactos con prioridad de selección', () => {
  // 1) Selección activa siempre tiene prioridad sobre la última letra
  assert.deepEqual(getLettersAccentButtonState({ lastChar: 'U', accentArmed: true }), {
    mode: 'cancel',
    glyph: '×',
    glyphType: 'cancel',
    label: 'Cancelar',
    ariaLabel: 'Cancelar selección de vocal',
    title: 'Cancelar selección de vocal (Esc)',
  });

  // 2) Termina en A/E/I/O/U -> ´ Tilde
  for (const v of ['A', 'E', 'I', 'O', 'U']) {
    const st = getLettersAccentButtonState({ lastChar: v, accentArmed: false });
    assert.equal(st.glyphType, 'acute');
    assert.equal(st.label, 'Tilde');
    assert.equal(st.ariaLabel, `Tilde, acentuar ${v}`);
  }

  // 3) Termina en Á/É/Í/Ó -> Quitar tilde (sin signo)
  for (const [acc, plain] of [['Á', 'A'], ['É', 'E'], ['Í', 'I'], ['Ó', 'O']]) {
    const st = getLettersAccentButtonState({ lastChar: acc, accentArmed: false });
    assert.equal(st.glyphType, 'none');
    assert.equal(st.glyph, '');
    assert.equal(st.label, 'Quitar tilde');
    assert.equal(st.ariaLabel, `Quitar tilde, dejar ${plain}`);
  }

  // 4) Termina en Ú -> ¨ Diéresis
  assert.deepEqual(getLettersAccentButtonState({ lastChar: 'Ú', accentArmed: false }), {
    mode: 'diaeresis',
    glyph: '¨',
    glyphType: 'diaeresis',
    label: 'Diéresis',
    ariaLabel: 'Diéresis, cambiar Ú por Ü',
    title: 'Diéresis, cambiar Ú por Ü (´)',
  });

  // 5) Termina en Ü -> Quitar diéresis (sin signo)
  assert.deepEqual(getLettersAccentButtonState({ lastChar: 'Ü', accentArmed: false }), {
    mode: 'remove-diaeresis',
    glyph: '',
    glyphType: 'none',
    label: 'Quitar diéresis',
    ariaLabel: 'Quitar diéresis, dejar U',
    title: 'Quitar diéresis, dejar U (´)',
  });

  // 6) Borrador vacío o consonante -> ´ Tilde (elegir vocal)
  for (const ch of ['', 'N', 'M', 'Ñ']) {
    const st = getLettersAccentButtonState({ lastChar: ch, accentArmed: false });
    assert.equal(st.mode, 'select');
    assert.equal(st.glyphType, 'acute');
    assert.equal(st.label, 'Tilde');
    assert.equal(st.ariaLabel, 'Tilde, elegir una vocal');
  }
});

await test('shouldBlockConsonantDuringAccentSelect protege consonantes solo en modo selección', () => {
  assert.equal(shouldBlockConsonantDuringAccentSelect({ accentArmed: false, char: 'M' }), false);
  assert.equal(shouldBlockConsonantDuringAccentSelect({ accentArmed: true, char: 'M' }), true);
  assert.equal(shouldBlockConsonantDuringAccentSelect({ accentArmed: true, char: 'Ñ' }), true);
  assert.equal(shouldBlockConsonantDuringAccentSelect({ accentArmed: true, char: 'O' }), false);
  assert.equal(shouldBlockConsonantDuringAccentSelect({ accentArmed: true, char: 'Ü' }), false);
});

console.log(`\n=== Resumen motores JS ===`);
console.log(`  Pasadas: ${passed} | Fallidas: ${failed}`);
if (failed > 0) process.exit(1);
