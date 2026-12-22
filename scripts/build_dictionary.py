#!/usr/bin/env python3
"""
Expande el diccionario libre RLA-ES (es_ES.dic + es_ES.aff),
comprueba la cobertura de novedades recientes de la RAE (2023-2025),
fusiona scripts/extra-rae.txt y genera un archivo compacto para el navegador:
  public/words-es.txt  (codificación por prefijo compartido, UTF-8)
"""

import gzip
import os
import re
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIC_PATH = os.path.join(ROOT, "scripts", "dict", "es_ES.dic")
AFF_PATH = os.path.join(ROOT, "scripts", "dict", "es_ES.aff")
EXTRA_PATH = os.path.join(ROOT, "scripts", "extra-rae.txt")
OUT_PATH = os.path.join(ROOT, "public", "words-es.txt")

VALID_WORD_RE = re.compile(r"^[a-záéíóúüñ]{2,10}$")

# Flags SFX de RLA-ES que generan formas verbales con pronombres enclíticos
# de complemento directo (-lo, -la, -los, -las, -melo, -noslo, etc.),
# no admitidas en el concurso (se conservan conjugaciones y reflexivos).
EXCLUDED_ENCLITIC_SFX_FLAGS = set("ÀÃÄÇÈËÌÍÏÐÓÔØÙÜÝàáä")

# Enclíticos dobles escritos literalmente como lemas sueltos en es_ES.dic (sin flag SFX)
# p. ej. dámelo, díselo, házmelo, jugármela, habérmelo, úselo...
LITERAL_ENCLITIC_RE = re.compile(
    r"^[a-záéíóúüñ]*[áéíóú][a-záéíóúüñ]*(me|te|se|nos|os)(lo|la|los|las)$"
)

# Muestra representativa de novedades RAE 2023-2025 (<= 10 letras) para auditoría
RAE_AUDIT_SAMPLE = [
    # 2023 (23.7)
    "perreo", "postureo", "reguetón", "pódcast", "machirulo", "troleo", "pixelar", "yincana", "alien",
    # 2024 (23.8)
    "dana", "espóiler", "sérum", "barista", "frapé", "umami", "wasabi", "tabulé", "rapear",
    "micelar", "blusero", "infusionar", "aerotermia", "microbioma", "varietal", "capoeira", "curling", "indie",
    # 2025 (23.8.1)
    "milenial", "marcianada", "farlopa", "gravitón", "simpa", "loguearse", "cuperosis",
    "engelante", "ovulatorio", "chapar", "gif", "hashtag", "streaming",
]


def parse_aff(path):
    pfx = defaultdict(lambda: {"cross": False, "rules": []})
    sfx = defaultdict(lambda: {"cross": False, "rules": []})

    with open(path, "r", encoding="utf-8") as f:
        for raw in f:
            line = raw.strip()
            if not line or line.startswith("#"):
                continue
            parts = line.split()
            if parts[0] not in ("PFX", "SFX") or len(parts) < 4:
                continue
            kind, flag = parts[0], parts[1]
            target = pfx if kind == "PFX" else sfx
            if len(parts) == 4 and parts[2] in ("Y", "N"):
                target[flag]["cross"] = parts[2] == "Y"
            elif len(parts) >= 5:
                strip_str = "" if parts[2] == "0" else parts[2]
                add_raw = parts[3]
                # Conservar continuation flags tras '/' para expansión Hunspell de dos pasos
                if "/" in add_raw:
                    add_str, cont_flags = add_raw.split("/", 1)
                else:
                    add_str, cont_flags = add_raw, ""
                if add_str == "0":
                    add_str = ""
                cond_str = parts[4]
                if cond_str == ".":
                    cond_re = None
                else:
                    pattern = f"^{cond_str}" if kind == "PFX" else f"{cond_str}$"
                    cond_re = re.compile(pattern)
                target[flag]["rules"].append((strip_str, add_str, cont_flags, cond_re))
    return pfx, sfx


def apply_pfx(word, rule):
    strip_str, add_str, cont_flags, cond_re = rule
    if cond_re and not cond_re.search(word):
        return None, ""
    if strip_str and not word.startswith(strip_str):
        return None, ""
    return add_str + word[len(strip_str):], cont_flags


def apply_sfx(word, rule):
    strip_str, add_str, cont_flags, cond_re = rule
    if cond_re and not cond_re.search(word):
        return None, ""
    if strip_str and not word.endswith(strip_str):
        return None, ""
    base = word[:-len(strip_str)] if strip_str else word
    return base + add_str, cont_flags


def expand_dictionary():
    pfx_map, sfx_map = parse_aff(AFF_PATH)
    words = set()

    def add_if_valid(w):
        if w and VALID_WORD_RE.match(w) and not LITERAL_ENCLITIC_RE.match(w):
            words.add(w)

    def apply_continuation_sfx(base_word, cont_flags):
        if not cont_flags:
            return
        for cfl in cont_flags:
            if cfl in EXCLUDED_ENCLITIC_SFX_FLAGS or cfl not in sfx_map:
                continue
            for crule in sfx_map[cfl]["rules"]:
                w2, _ = apply_sfx(base_word, crule)
                add_if_valid(w2)

    with open(DIC_PATH, "r", encoding="utf-8") as f:
        first = True
        for raw in f:
            if first:
                first = False
                continue
            line = raw.strip()
            if not line:
                continue
            # Ignore morphological fields after whitespace
            entry = line.split()[0]
            if "/" in entry:
                stem, flags = entry.split("/", 1)
            else:
                stem, flags = entry, ""

            # Skip proper nouns, acronyms, hyphenated words, digits, and standalone literal enclitics
            if not stem.islower() or LITERAL_ENCLITIC_RE.match(stem):
                continue

            add_if_valid(stem)

            if not flags:
                continue

            prefixed_cross = []
            for fl in flags:
                if fl in pfx_map:
                    entry_p = pfx_map[fl]
                    for rule in entry_p["rules"]:
                        w, cont = apply_pfx(stem, rule)
                        if w:
                            add_if_valid(w)
                            apply_continuation_sfx(w, cont)
                            if entry_p["cross"]:
                                prefixed_cross.append(w)

            for fl in flags:
                if fl in EXCLUDED_ENCLITIC_SFX_FLAGS:
                    continue
                if fl in sfx_map:
                    entry_s = sfx_map[fl]
                    for rule in entry_s["rules"]:
                        w, cont = apply_sfx(stem, rule)
                        if w:
                            add_if_valid(w)
                            apply_continuation_sfx(w, cont)
                        if entry_s["cross"] and prefixed_cross:
                            for pw in prefixed_cross:
                                w2, cont2 = apply_sfx(pw, rule)
                                if w2:
                                    add_if_valid(w2)
                                    apply_continuation_sfx(w2, cont2)

    return words


REGULAR_AR_ENDINGS = (
    # Infinitivo, gerundio, participios
    "ar", "ando", "ado", "ada", "ados", "adas",
    # Presente indicativo
    "o", "as", "a", "amos", "áis", "an",
    # Pretérito imperfecto indicativo
    "aba", "abas", "ábamos", "abais", "aban",
    # Pretérito perfecto simple
    "é", "aste", "ó", "asteis", "aron",
    # Futuro indicativo
    "aré", "arás", "ará", "aremos", "aréis", "arán",
    # Condicional simple
    "aría", "arías", "aríamos", "aríais", "arían",
    # Presente subjuntivo
    "e", "es", "emos", "éis", "en",
    # Pretérito imperfecto subjuntivo
    "ara", "aras", "áramos", "arais", "aran",
    "ase", "ases", "ásemos", "aseis", "asen",
    # Futuro subjuntivo
    "are", "ares", "áremos", "areis", "aren",
    # Imperativo
    "ad",
)


def conjugate_regular_ar(infinitive):
    """Genera todas las formas regulares de un verbo en -ar (con cambios ortográficos -car/-gar/-zar, 2-10 letras)."""
    if not infinitive.endswith("ar") or len(infinitive) < 3:
        return set()
    stem = infinitive[:-2]
    stem_e = stem
    if stem.endswith("z"):
        stem_e = stem[:-1] + "c"
    elif stem.endswith("c"):
        stem_e = stem[:-1] + "qu"
    elif stem.endswith("g"):
        stem_e = stem + "u"

    forms = set()
    for end in REGULAR_AR_ENDINGS:
        base = stem_e if end[0] in ("e", "é") else stem
        w = base + end
        if VALID_WORD_RE.match(w):
            forms.add(w)
    return forms


def load_extra_words():
    extras = set()
    if not os.path.exists(EXTRA_PATH):
        return extras
    with open(EXTRA_PATH, "r", encoding="utf-8") as f:
        for raw in f:
            line = raw.strip()
            if not line or line.startswith("#"):
                continue
            if line.endswith("/AR"):
                verb = line[:-3].strip().lower()
                extras.update(conjugate_regular_ar(verb))
                continue
            word = line.lower()
            if VALID_WORD_RE.match(word):
                extras.add(word)
    return extras


def encode_prefix_list(sorted_words):
    """
    Codificación por prefijo compartido (front-coding):
    Cada línea es: <n_chars_prefijo_comun><sufijo>
    Ej: 'casa', 'casas', 'caso' -> '0casa', '4s', '3o'
    Reduce el tamaño ~45% antes incluso de gzip/brotli.
    """
    lines = []
    prev = ""
    for w in sorted_words:
        # Calcular prefijo común (máximo 9 para usar un solo dígito 0-9)
        max_k = min(len(prev), len(w), 9)
        k = 0
        while k < max_k and prev[k] == w[k]:
            k += 1
        lines.append(f"{k}{w[k:]}")
        prev = w
    return "\n".join(lines)


def main():
    print("Expandiendo RLA-ES v2.9...")
    base_words = expand_dictionary()
    print(f"Palabras base (2-10 letras, sin nombres propios): {len(base_words):,}")

    # Auditoría contra novedades RAE 2023-2025
    present = [w for w in RAE_AUDIT_SAMPLE if w in base_words]
    missing = [w for w in RAE_AUDIT_SAMPLE if w not in base_words]
    print(f"\nAuditoría novedades RAE 2023-2025 ({len(RAE_AUDIT_SAMPLE)} muestra):")
    print(f"  Ya en RLA-ES v2.9 ({len(present)}): {', '.join(present)}")
    print(f"  Faltan en RLA-ES  ({len(missing)}): {', '.join(missing)}")

    # Fusionar extra-rae.txt
    extras = load_extra_words()
    added = extras - base_words
    all_words = sorted(base_words | extras)
    print(f"\nAñadidas desde extra-rae.txt: {len(added)} nuevas formas")
    print(f"Total final en diccionario: {len(all_words):,} palabras (2-10 letras)")

    # Escribir formato compacto por prefijo
    encoded = encode_prefix_list(all_words)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        f.write(encoded)

    raw_bytes = os.path.getsize(OUT_PATH)
    gz_bytes = len(gzip.compress(encoded.encode("utf-8"), compresslevel=9))
    print(f"\nArchivo generado: {OUT_PATH}")
    print(f"  Tamaño plano (front-coded): {raw_bytes / 1024:.1f} KB")
    print(f"  Tamaño transferido (gzip):  {gz_bytes / 1024:.1f} KB")


if __name__ == "__main__":
    main()
