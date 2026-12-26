/**
 * Solucionador exacto/aproximado para el juego de las cifras.
 * Reglas:
 * - Operaciones permitidas: +, -, ×, ÷
 * - Cada número inicial puede usarse como máximo una vez.
 * - Todos los resultados intermedios deben ser enteros positivos (> 0).
 * - Las divisiones deben ser exactas (resto 0).
 * - Prioriza la solución exacta con el menor número de pasos.
 */

export function solveNumbers(initialNumbers, target, { maxNodes = 180000 } = {}) {
  const nums = initialNumbers
    .map((n) => Number(n))
    .filter((n) => Number.isInteger(n) && n > 0);

  if (nums.length === 0 || !Number.isInteger(target) || target <= 0) {
    return {
      exact: false,
      exhaustive: true,
      truncated: false,
      bestValue: null,
      diff: Infinity,
      steps: [],
      elapsedMs: 0,
    };
  }

  const t0 = performance.now();

  let bestValue = nums[0];
  let bestDiff = Math.abs(nums[0] - target);
  let bestSteps = [];

  for (const n of nums) {
    const d = Math.abs(n - target);
    if (d < bestDiff) {
      bestDiff = d;
      bestValue = n;
      bestSteps = [];
    }
  }

  if (bestDiff === 0) {
    return {
      exact: true,
      exhaustive: true,
      truncated: false,
      bestValue,
      diff: 0,
      steps: [],
      elapsedMs: Math.round(performance.now() - t0),
    };
  }

  // Mapa de estados visitados: clave ordenada -> menor profundidad con la que se visitó
  const visited = new Map();
  const currentSteps = [];
  let nodes = 0;
  let truncated = false;
  const MAX_NODES = maxNodes;

  function stateKey(arr) {
    const copy = arr.slice().sort((a, b) => a - b);
    return copy.join(',');
  }

  function search(arr, depth) {
    if (nodes >= MAX_NODES) {
      truncated = true;
      return;
    }
    nodes++;

    // Si ya tenemos una solución exacta en <= depth pasos, no merece la pena profundizar más
    if (bestDiff === 0 && depth >= bestSteps.length) return;

    const len = arr.length;
    if (len < 2) return;

    const key = stateKey(arr);
    const prevDepth = visited.get(key);
    if (prevDepth !== undefined && prevDepth <= depth) return;
    visited.set(key, depth);

    // Evitar probar pares de valores idénticos en este nivel
    const triedPairs = new Set();

    for (let i = 0; i < len; i++) {
      for (let j = i + 1; j < len; j++) {
        let a = arr[i];
        let b = arr[j];
        if (a < b) {
          const tmp = a;
          a = b;
          b = tmp;
        }

        const pairKey = `${a}:${b}`;
        if (triedPairs.has(pairKey)) continue;
        triedPairs.add(pairKey);

        // Construir array restante sin i y j
        const rest = [];
        for (let k = 0; k < len; k++) {
          if (k !== i && k !== j) rest.push(arr[k]);
        }

        // Generar operaciones válidas y no redundantes (a >= b > 0)
        const candidates = [];

        // Suma
        candidates.push({ a, op: '+', b, res: a + b });

        // Multiplicación (evitar × 1 que no aporta nada)
        if (b > 1) {
          candidates.push({ a, op: '×', b, res: a * b });
        }

        // Resta (solo si a > b para resultado estrictamente positivo)
        if (a > b) {
          candidates.push({ a, op: '−', b, res: a - b });
        }

        // División exacta (evitar ÷ 1 que no aporta nada)
        if (b > 1 && a % b === 0) {
          candidates.push({ a, op: '÷', b, res: a / b });
        }

        for (const cand of candidates) {
          const { res } = cand;
          const diff = Math.abs(res - target);
          const nextStepCount = depth + 1;

          currentSteps.push(cand);

          if (
            diff < bestDiff ||
            (diff === bestDiff && nextStepCount < bestSteps.length)
          ) {
            bestDiff = diff;
            bestValue = res;
            bestSteps = currentSteps.slice();
          }

          if (diff !== 0 && rest.length > 0) {
            if (!(bestDiff === 0 && nextStepCount >= bestSteps.length)) {
              rest.push(res);
              search(rest, nextStepCount);
              rest.pop();
            }
          }

          currentSteps.pop();
        }
      }
    }
  }

  search(nums, 0);

  return {
    exact: bestDiff === 0,
    exhaustive: !truncated,
    truncated,
    bestValue,
    diff: bestDiff,
    steps: bestSteps,
    elapsedMs: Math.round(performance.now() - t0),
  };
}
