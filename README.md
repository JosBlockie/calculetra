# Calculetra

Atril web interactivo y minimalista para practicar **Cifras** y **Letras**, pensado tanto para entrenar en modo **Practicar** como para jugar en paralelo viendo la televisión en modo **En directo**.

**Web oficial:** https://calculetra.com  
**Versión actual:** `v1.2.11`

> **Proyecto altruista y abierto:** Calculetra nace por pura pasión por los números y las palabras, pensada para **fanes de todas las edades**. Es **100 % gratuita, sin publicidad, sin registros y sin rastreadores**, y abierta a todo el mundo para aprender, entrenar y disfrutar.

---

## Cómo instalarla como app

Calculetra es una aplicación web progresiva (PWA): puedes instalarla con su propio icono y usarla a pantalla completa, sin barra de navegador.

- **iOS (iPhone / iPad — Safari):**
  1. Abre [calculetra.com](https://calculetra.com) en **Safari**.
  2. Pulsa el botón **Compartir** (cuadrado con flecha hacia arriba).
  3. Selecciona **«Añadir a pantalla de inicio»** y pulsa **Añadir**.
- **Android (Chrome / Edge / Brave):**
  1. Abre [calculetra.com](https://calculetra.com) en tu navegador.
  2. Pulsa el menú **⋮** arriba a la derecha.
  3. Selecciona **«Instalar aplicación»** (o **«Añadir a pantalla de inicio»**).
- **macOS (Safari):**
  1. Abre [calculetra.com](https://calculetra.com) en **Safari**.
  2. En la barra de menús superior, ve a **Archivo → Añadir al Dock…** (o desde el botón **Compartir → Añadir al Dock**).
  3. Pulsa **Añadir** y ya la tendrás como app independiente en tu Dock y Launchpad.

---

## Características

### Cifras
- **Mazo oficial de 24 fichas:** dos copias del `1` al `10` más `25`, `50`, `75` y `100`, con sorteo real de 6 fichas (o cantidad fija de fichas grandes en Ajustes) y objetivo entre `101` y `999`.
- **Reglas estrictas en tiempo real:** consumo único de cada ficha, resultados intermedios reutilizables, bloqueo de divisiones no exactas y restas `≤ 0`.
- **Modo En directo:** orden real del programa (1º las 6 fichas mediante chips rápidos o teclado, 2º el objetivo con teclado numérico táctil integrado).
- **Solucionador instantáneo:** calcula la solución exacta con el menor número de pasos (o la aproximación más cercana) en el navegador.

### Letras
- **10 letras en una fila** con cronómetro de **30 segundos** y selector de vocales en Ajustes (`Auto` o `3–6`, como en el programa).
- **Validación estricta de tildes:** exige las tildes correctas (con opción de desactivarlo en Ajustes). Permite acentuar tocando cualquier vocal ya colocada, pulsando el botón `´ Tilde` o directamente desde el teclado físico.
- **Diccionario local compacto (~169 KB gzip):** más de **351.000 palabras** (2–10 letras) con plurales, femeninos, conjugaciones verbales y reflexivos, excluyendo pronombres enclíticos de complemento directo (`-lo, -la, -los, -las`) y ampliado con novedades recientes de la RAE.
- **Solucionador y enlace directo a la RAE:** muestra las palabras más largas posibles y enlaza cada palabra directamente a `dle.rae.es`.

### Experiencia y PWA
- **Instalable en iOS, Android y macOS** como aplicación independiente (`manifest.json`, iconos PNG nativos y soporte de `safe-area`).
- **Temporizador circular** integrado en el objetivo (45s en Cifras, 30s en Letras) con pulso visual y 4 estilos de sonido sintetizados en los últimos 10 segundos.
- **Soporte completo de teclado** en ordenador, sesiones independientes por pestaña y modo claro/oscuro.

---

## Estructura del proyecto

```text
public/
  index.html           # Interfaz principal y modales nativos
  styles.css           # Diseño, temas y animaciones
  app.js               # Estado, UI, audio PCM y confeti
  solver.js            # Solucionador de Cifras
  letters-engine.js    # Motor de validación y solucionador de Letras
  words-es.txt         # Diccionario compacto (front-coded)
  manifest.json        # Manifiesto PWA
  version.json         # Control de actualizaciones en PWA
  favicon.svg          # Favicon vectorial
  apple-touch-icon.png / icon-192.png / icon-512.png
scripts/
  build_dictionary.py  # Compilador de RLA-ES + extra-rae.txt -> public/words-es.txt
  extra-rae.txt        # Novedades recientes del DLE añadidas manualmente
```

---

## Desarrollo local y despliegue

No requiere paso de compilación ni dependencias de `node_modules`: es HTML, CSS y JavaScript modular puro.

```bash
# Previsualización local con Firebase Hosting
npx -y firebase-tools@latest emulators:start --only hosting

# Recompilar el diccionario tras editar scripts/extra-rae.txt
# (requiere es_ES.dic y es_ES.aff de RLA-ES en scripts/dict/)
python3 scripts/build_dictionary.py

# Despliegue a Firebase Hosting
npx -y firebase-tools@latest deploy --only hosting
```

---

## Licencia y atribuciones

- **Código fuente de Calculetra:** licenciado bajo **[PolyForm Noncommercial License 1.0.0](LICENSE)** (`PolyForm-Noncommercial-1.0.0`). Puedes ver, usar, modificar y compartir el código libremente **únicamente para fines no comerciales**.
- **Diccionario (`public/words-es.txt`):** derivado de **[RLA-ES (Recursos Lingüísticos Abiertos del Español)](https://github.com/sbosio/rla-es)** v2.9, distribuido bajo su triple licencia libre original (GPLv3 / LGPLv3 / MPL 1.1), filtrado y ampliado con `scripts/extra-rae.txt`.
- **Tipografía:** [Google Sans Code](https://fonts.google.com/specimen/Google+Sans+Code) (Google Fonts).

## Aviso legal

**Calculetra** es un proyecto personal de [doscontrauno.com](https://doscontrauno.com), gratuito y sin ánimo de lucro, creado con fines de entretenimiento y cálculo mental. No está afiliado, patrocinado, autorizado ni vinculado en modo alguno con RTVE, La 2, France Télévisions ni con los titulares de la marca o formato televisivo *Cifras y Letras*.
