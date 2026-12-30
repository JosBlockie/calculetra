#!/usr/bin/env python3
"""
Suite de regresión y auditoría técnica para el diccionario de Calculetra:
  - Verifica integridad, orden, Unicode NFC y tamaño gzip de public/words-es.txt
  - Verifica inclusiones clave del DLE (absenta/s, tildes, diéresis, conjugaciones, novedades)
  - Verifica exclusiones estrictas (enclíticos, nombres propios, formas sin tilde obligatoria)
  - Ejecuta pruebas end-to-end sobre public/letters-engine.js con Node.js (validación y rendimiento)
"""

import gzip
import json
import os
import re
import subprocess
import sys
import unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WORDS_PATH = os.path.join(ROOT, "public", "words-es.txt")
ENGINE_PATH = os.path.join(ROOT, "public", "letters-engine.js")
VALID_WORD_RE = re.compile(r"^[a-záéíóúüñ]{2,10}$")


def decode_words(path):
    words = []
    prev = ""
    with open(path, "r", encoding="utf-8") as f:
        for idx, raw in enumerate(f, start=1):
            line = raw.rstrip("\n")
            if not line:
                continue
            if not line[0].isdigit():
                raise AssertionError(f"Línea {idx} mal formada en words-es.txt: {line!r}")
            k = int(line[0])
            w = prev[:k] + line[1:]
            words.append(w)
            prev = w
    return words


def run_node_engine_tests():
    node_script = f"""
import fs from 'node:fs';
import {{ performance }} from 'node:perf_hooks';
import {{ loadDictionary, validateWord, solveLetters }} from 'file://{ENGINE_PATH}';

const text = fs.readFileSync({json.dumps(WORDS_PATH)}, 'utf8');
globalThis.fetch = async () => ({{ ok: true, text: async () => text }});

const tLoad0 = performance.now();
await loadDictionary('/words-es.txt');
const loadMs = Math.round(performance.now() - tLoad0);

const checks = {{
  absenta: validateWord('ABSENTA', {{ requireAccents: true }}),
  absentas: validateWord('ABSENTAS', {{ requireAccents: true }}),
  apache: validateWord('APACHE', {{ requireAccents: true }}),
  trolearon: validateWord('TROLEARON', {{ requireAccents: true }}),
  camionNoAccent: validateWord('CAMION', {{ requireAccents: true }}),
  camionAccent: validateWord('CAMIÓN', {{ requireAccents: true }}),
  pinguinoDiaeresis: validateWord('PINGÜINO', {{ requireAccents: true }}),
  encliticBlocked: validateWord('MÉTENOSLO', {{ requireAccents: true }}),
  properNounBlocked: validateWord('MADRID', {{ requireAccents: true }}),
}};

const tSolve0 = performance.now();
const solved = solveLetters(['A','B','S','E','N','T','A','S','Z','K'], 15);
const solveMs = Math.round((performance.now() - tSolve0) * 10) / 10;
const solvedMin5AllGe5 = solved.words.every((w) => w.length >= 5);
const solvedImpossible = solveLetters(['Q','W','X','Z','K','Q','W','X','Z','K'], 15);

console.log(JSON.stringify({{
  loadMs,
  solveMs,
  bestLength: solved.bestLength,
  topWords: solved.words.slice(0, 8),
  solvedMin5AllGe5,
  impossibleBestLen: solvedImpossible.bestLength,
  impossibleCount: solvedImpossible.words.length,
  checks,
}}));
"""
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", node_script],
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(proc.stdout.strip())


def main():
    failures = []
    warnings = []

    def check(cond, msg, warn_only=False):
        if cond:
            print(f"  [OK]   {msg}")
        elif warn_only:
            print(f"  [WARN] {msg}")
            warnings.append(msg)
        else:
            print(f"  [FAIL] {msg}")
            failures.append(msg)

    print("=== 1. Integridad y compresión de public/words-es.txt ===")
    raw_bytes = open(WORDS_PATH, "rb").read()
    gz_kb = len(gzip.compress(raw_bytes, compresslevel=9)) / 1024
    words = decode_words(WORDS_PATH)
    word_set = set(words)

    check(len(words) == len(word_set), f"Sin duplicados ({len(words):,} palabras)")
    check(words == sorted(words), "Orden alfabético estricto (front-coding válido)")
    invalid_format = [w for w in words if not VALID_WORD_RE.match(w)]
    check(len(invalid_format) == 0, f"Todas cumplen ^[a-záéíóúüñ]{{2,10}}$ (inválidas: {len(invalid_format)})")
    non_nfc = [w for w in words if unicodedata.normalize("NFC", w) != w]
    check(len(non_nfc) == 0, f"Normalización Unicode NFC en todo el corpus (no-NFC: {len(non_nfc)})")
    check(gz_kb <= 185.0, f"Tamaño transferido gzip dentro de presupuesto ({gz_kb:.1f} KB <= 185 KB)")

    print("\n=== 2. Regresiones positivas (palabras DLE obligatorias) ===")
    must_have = [
        "absenta", "absentas",
        "camión", "pingüino", "cigüeña", "pateéis", "árbol",
        "perreo", "pódcast", "barista", "espóiler", "dana", "milenial", "simpa",
        "esnórquel", "grisines", "oscaricé", "docuserie", "metaverso", "burrata", "cámper", "acitronado",
        "cupo", "quepo", "anduve", "haya", "voy",
    ]
    missing_core = [w for w in must_have if w not in word_set]
    check(len(missing_core) == 0, f"Núcleo DLE + tildes + novedades presentes (faltan: {missing_core})")

    print("\n=== 3. Auditoría de huecos corregidos (continuación Hunspell + reportes) ===")
    cont_sample = ["anillos", "admirables", "adorables", "amplísima", "aleaciones"]
    missing_cont = [w for w in cont_sample if w not in word_set]
    check(
        len(missing_cont) == 0,
        f"Formas con continuation flags Hunspell presentes (faltan: {missing_cont})",
    )
    reported = ["apache", "apaches", "jefazo", "jefaza", "jefazos", "jefazas", "trolearon", "troleaste", "troleaba", "troleando", "troleado", "pixelaron", "loguearon"]
    missing_rep = [w for w in reported if w not in word_set]
    check(
        len(missing_rep) == 0,
        f"Palabras reportadas por usuario en DLE presentes (faltan: {missing_rep})",
    )

    print("\n=== 4. Exclusiones estrictas (enclíticos, nombres propios, sin tilde) ===")
    must_exclude = [
        "madrid", "barcelona", "carlos", "españa", "albacete",
        "dámelo", "métenoslo", "cómpralas", "díselo", "házmelo", "tráemelo",
        "camion", "pinguino", "arbol", "cancion",
    ]
    present_bad = [w for w in must_exclude if w in word_set]
    check(len(present_bad) == 0, f"Cero nombres propios, enclíticos o formas sin tilde obligatoria (colados: {present_bad})")

    print("\n=== 5. Pruebas end-to-end en public/letters-engine.js (Node.js) ===")
    eng = run_node_engine_tests()
    c = eng["checks"]
    check(c["absenta"].get("valid") is True, "letters-engine.js acepta ABSENTA")
    check(c["absentas"].get("valid") is True, "letters-engine.js acepta ABSENTAS")
    check(c["apache"].get("valid") is True, "letters-engine.js acepta APACHE")
    check(c["trolearon"].get("valid") is True, "letters-engine.js acepta TROLEARON")
    check(
        c["camionNoAccent"].get("valid") is False
        and c["camionNoAccent"].get("reason") == "accent"
        and c["camionNoAccent"].get("suggestion") == "camión",
        "letters-engine.js rechaza CAMION por tilde y sugiere «camión»",
    )
    check(c["camionAccent"].get("valid") is True, "letters-engine.js acepta CAMIÓN")
    check(c["pinguinoDiaeresis"].get("valid") is True, "letters-engine.js acepta PINGÜINO")
    check(c["encliticBlocked"].get("valid") is False, "letters-engine.js bloquea MÉTENOSLO (enclítico)")
    check(c["properNounBlocked"].get("valid") is False, "letters-engine.js bloquea MADRID (nombre propio)")
    check(eng["solveMs"] <= 25.0, f"Rendimiento solveLetters(10 letras): {eng['solveMs']} ms (carga: {eng['loadMs']} ms)")
    check("absentas" in eng["topWords"], f"solveLetters encuentra «absentas» en top: {eng['topWords'][:5]}")
    check(eng["solvedMin5AllGe5"] is True, "solveLetters devuelve solo palabras de >= 5 letras")
    check(
        eng["impossibleBestLen"] == 0 and eng["impossibleCount"] == 0,
        "solveLetters devuelve vacío si no hay palabras de >= 5 letras",
    )

    print("\n=== Resumen ===")
    print(f"  Fallos críticos: {len(failures)} | Huecos de auditoría pendientes: {len(warnings)}")
    if failures:
        sys.exit(1)


if __name__ == "__main__":
    main()
