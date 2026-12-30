/**
 * Motor de Letras para Calc Cifras:
 * - Decodifica public/words-es.txt (front-coded, ~361k palabras de 2-10 letras)
 * - Valida palabras con exigencia estricta de tildes (como en el programa)
 * - Resuelve las palabras más largas posibles dadas 10 letras en ~20-40 ms
 * - Genera mazos realistas de vocales y consonantes del español
 */

const VOWEL_POOL = [
  ...'AAAAAAAAAAAA',
  ...'EEEEEEEEEEEE',
  ...'OOOOOOOOO',
  ...'IIIIIII',
  ...'UUUU',
];

const CONSONANT_POOL = [
  ...'SSSSSSS',
  ...'RRRRRR',
  ...'NNNNNN',
  ...'LLLLL',
  ...'TTTTT',
  ...'DDDDD',
  ...'CCCC',
  ...'MMM',
  ...'PPP',
  ...'BB',
  ...'GG',
  ...'VV',
  ...'FF',
  ...'HH',
  ...'QJZYÑX',
];

const ACCENT_TO_BASE = {
  á: 'a',
  é: 'e',
  í: 'i',
  ó: 'o',
  ú: 'u',
  ü: 'u',
};

const BASE_TO_ACCENT = {
  a: ['á'],
  e: ['é'],
  i: ['í'],
  o: ['ó'],
  u: ['ú', 'ü'],
};

let exactSet = null;
let allWords = null;
let loadPromise = null;
let dictionaryVersion = 0;

const MAX_SOLVE_CACHE = 32;
const solveCache = new Map();

export function stripAccents(str) {
  return String(str ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[áéíóúü]/g, (ch) => ACCENT_TO_BASE[ch] || ch);
}

export function toggleVowelAccent(ch) {
  const upper = String(ch ?? '').normalize('NFC').toUpperCase();
  switch (upper) {
    case 'A': return 'Á';
    case 'Á': return 'A';
    case 'E': return 'É';
    case 'É': return 'E';
    case 'I': return 'Í';
    case 'Í': return 'I';
    case 'O': return 'Ó';
    case 'Ó': return 'O';
    case 'U': return 'Ú';
    case 'Ú': return 'Ü';
    case 'Ü': return 'U';
    default: return upper;
  }
}

export function isAccentableVowel(ch) {
  return /^[AEIOUÁÉÍÓÚÜ]$/i.test(String(ch ?? '').normalize('NFC'));
}

const DICT_WORD_RE = /^[a-záéíóúüñ]{2,10}$/;

export function isDictionaryLoaded() {
  return exactSet !== null;
}

export function resetDictionaryForTesting() {
  exactSet = null;
  allWords = null;
  loadPromise = null;
  dictionaryVersion++;
  solveCache.clear();
}

export function loadDictionaryFromText(text, { minWords = 1 } = {}) {
  if (typeof text !== 'string') {
    throw new Error('Diccionario inválido: formato no textual');
  }
  const trimmedHead = text.slice(0, 256).trimStart().toLowerCase();
  if (!trimmedHead) {
    throw new Error('Diccionario vacío');
  }
  if (
    trimmedHead.startsWith('<!doctype') ||
    trimmedHead.startsWith('<html') ||
    trimmedHead.startsWith('<head') ||
    trimmedHead.startsWith('<body') ||
    trimmedHead.startsWith('<script')
  ) {
    throw new Error('Respuesta HTML inesperada al cargar el diccionario');
  }

  const lines = text.split(/\r?\n/);
  const set = new Set();
  const list = new Array(lines.length);
  let prev = '';
  let count = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const prefixCode = line.charCodeAt(0);
    if (prefixCode < 48 || prefixCode > 57) {
      throw new Error(`Línea malformada en diccionario (línea ${i + 1})`);
    }
    const prefixLen = prefixCode - 48; // '0'..'9'
    if (prefixLen > prev.length) {
      throw new Error(`Prefijo fuera de rango en diccionario (línea ${i + 1})`);
    }
    const word = prev.slice(0, prefixLen) + line.slice(1);
    if (!DICT_WORD_RE.test(word)) {
      throw new Error(`Palabra inválida en diccionario (línea ${i + 1})`);
    }
    prev = word;
    set.add(word);
    list[count++] = word;
  }

  if (count < minWords) {
    throw new Error(`Diccionario incompleto (${count} palabras)`);
  }

  list.length = count;
  exactSet = set;
  allWords = list;
  dictionaryVersion++;
  solveCache.clear();
  return count;
}

export async function loadDictionary(url = '/words-es.txt?v=1.1.0', { minWords = 10000 } = {}) {
  if (exactSet) return allWords.length;
  if (loadPromise) return loadPromise;

  loadPromise = fetch(url)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const ctype = res.headers?.get?.('content-type')?.toLowerCase() || '';
      if (ctype.includes('text/html')) {
        throw new Error('Respuesta HTML inesperada al cargar el diccionario');
      }
      return res.text();
    })
    .then((text) => loadDictionaryFromText(text, { minWords }))
    .catch((err) => {
      loadPromise = null;
      throw err;
    });

  return loadPromise;
}

/**
 * Busca una variante acentuada válida de una palabra (para detectar
 * si el usuario solo olvidó o puso mal una tilde).
 */
function findAccentVariant(lowerWord) {
  if (!exactSet) return null;
  const plain = stripAccents(lowerWord);

  // Primero comprobar la forma sin ninguna tilde (por si el usuario puso una tilde de más)
  if (plain !== lowerWord && exactSet.has(plain)) {
    return plain;
  }

  // Probar tilde única en cada vocal (cubre el 99.9% de palabras españolas)
  for (let i = 0; i < plain.length; i++) {
    const alts = BASE_TO_ACCENT[plain[i]];
    if (!alts) continue;
    for (const alt of alts) {
      const candidate = plain.slice(0, i) + alt + plain.slice(i + 1);
      if (candidate !== lowerWord && exactSet.has(candidate)) {
        return candidate;
      }
    }
  }

  // Caso raro: palabra con diéresis + tilde (ej. lingüísta no, pero pingüínos / argüía)
  const uIdx = plain.indexOf('u');
  if (uIdx !== -1) {
    const withDieresis = plain.slice(0, uIdx) + 'ü' + plain.slice(uIdx + 1);
    for (let i = 0; i < withDieresis.length; i++) {
      if (i === uIdx) continue;
      const alts = BASE_TO_ACCENT[withDieresis[i]];
      if (!alts) continue;
      for (const alt of alts) {
        const candidate = withDieresis.slice(0, i) + alt + withDieresis.slice(i + 1);
        if (exactSet.has(candidate)) return candidate;
      }
    }
  }

  return null;
}

export const MIN_LETTERS_WORD_LENGTH = 5;

export function validateWord(rawWord, { requireAccents = true, minLength = MIN_LETTERS_WORD_LENGTH } = {}) {
  if (!exactSet) {
    return { valid: false, reason: 'loading', word: rawWord };
  }

  const lower = String(rawWord ?? '').normalize('NFC').trim().toLowerCase();
  if (lower.length < minLength) {
    return { valid: false, reason: 'short', word: lower, minLength };
  }

  if (exactSet.has(lower)) {
    return { valid: true, canonical: lower, length: lower.length };
  }

  const accentMatch = findAccentVariant(lower);
  if (accentMatch) {
    if (!requireAccents) {
      return { valid: true, canonical: accentMatch, length: accentMatch.length };
    }
    return {
      valid: false,
      reason: 'accent',
      word: lower,
      suggestion: accentMatch,
    };
  }

  return { valid: false, reason: 'unknown', word: lower };
}

function charToIdx(ch) {
  const norm = String(ch ?? '').normalize('NFC').toLowerCase();
  if (!norm) return -1;
  const code = norm.charCodeAt(0);
  if (code >= 97 && code <= 122) return code - 97; // a..z -> 0..25
  if (norm === 'ñ') return 26;
  const base = ACCENT_TO_BASE[norm];
  if (base) return base.charCodeAt(0) - 97;
  return -1;
}

function buildSolveCacheKey(rackLetters, minLength) {
  const normalized = [];
  for (const raw of rackLetters) {
    const ch = stripAccents(String(raw)).trim();
    if (ch) normalized.push(ch[0]);
  }
  normalized.sort();
  return `${dictionaryVersion}|${minLength}|${normalized.join('')}`;
}

/**
 * Encuentra las palabras más largas posibles con las letras del atril.
 * Por defecto devuelve solo palabras de 5 o más letras (regla del programa).
 * Utiliza una caché acotada (LRU) por tirada canónica, longitud mínima y versión del diccionario.
 */
export function solveLetters(rackLetters, maxResults = 30, minLength = 5) {
  if (!allWords || rackLetters.length === 0) {
    return { bestLength: 0, words: [], elapsedMs: 0, cached: false };
  }

  const t0 = performance.now();
  const cacheKey = buildSolveCacheKey(rackLetters, minLength);
  const cachedEntry = solveCache.get(cacheKey);
  if (cachedEntry && cachedEntry.computedLimit >= maxResults) {
    // Refrescar orden LRU
    solveCache.delete(cacheKey);
    solveCache.set(cacheKey, cachedEntry);
    return {
      bestLength: cachedEntry.bestLength,
      words: cachedEntry.words.slice(0, maxResults),
      elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
      cached: true,
    };
  }

  // Calcular al menos 30 resultados para que una consulta de 1 palabra nunca trunque una posterior de 30
  const computeLimit = Math.max(maxResults, 30);
  const rackLen = rackLetters.length;
  const rackCounts = new Uint8Array(27);
  for (const raw of rackLetters) {
    const idx = charToIdx(raw.toLowerCase());
    if (idx >= 0) rackCounts[idx]++;
  }

  // Agrupar resultados por longitud (hasta 10)
  const buckets = Array.from({ length: rackLen + 1 }, () => []);
  const used = new Uint8Array(27);
  let bestLength = 0;

  for (let i = 0; i < allWords.length; i++) {
    const w = allWords[i];
    const len = w.length;
    if (len < minLength || len > rackLen) continue;
    // Pequeña poda: si ya tenemos suficientes palabras de longitud >= bestLength - 1, saltar muy cortas
    if (bestLength >= 6 && len < bestLength - 2) continue;

    used.fill(0);
    let ok = true;
    for (let j = 0; j < len; j++) {
      const idx = charToIdx(w[j]);
      if (idx < 0 || ++used[idx] > rackCounts[idx]) {
        ok = false;
        break;
      }
    }

    if (ok) {
      if (len > bestLength) bestLength = len;
      if (buckets[len].length < computeLimit) {
        buckets[len].push(w);
      }
    }
  }

  const topWords = [];
  for (let len = bestLength; len >= minLength && topWords.length < computeLimit; len--) {
    for (const w of buckets[len]) {
      topWords.push(w);
      if (topWords.length >= computeLimit) break;
    }
  }

  if (solveCache.size >= MAX_SOLVE_CACHE) {
    const oldestKey = solveCache.keys().next().value;
    if (oldestKey !== undefined) solveCache.delete(oldestKey);
  }
  solveCache.set(cacheKey, {
    bestLength,
    words: topWords,
    computedLimit: computeLimit,
  });

  return {
    bestLength,
    words: topWords.slice(0, maxResults),
    elapsedMs: Math.round(performance.now() - t0),
    cached: false,
  };
}

function pickRandom(pool) {
  return pool[Math.floor(Math.random() * pool.length)];
}

/**
 * Genera 10 letras equilibradas (por defecto 4 o 5 vocales).
 */
export function drawTenLetters(vowelSetting = 'auto') {
  const vowelCount =
    vowelSetting === 'auto'
      ? (Math.random() < 0.5 ? 4 : 5)
      : Math.max(3, Math.min(6, Number(vowelSetting)));
  const consonantCount = 10 - vowelCount;

  const letters = [];
  for (let i = 0; i < vowelCount; i++) letters.push(pickRandom(VOWEL_POOL));
  for (let i = 0; i < consonantCount; i++) letters.push(pickRandom(CONSONANT_POOL));

  // Barajar
  for (let i = letters.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [letters[i], letters[j]] = [letters[j], letters[i]];
  }
  return letters;
}
