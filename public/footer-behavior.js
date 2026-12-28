/**
 * Comportamiento compartido del pie de página (.footer y .guide-footer):
 * - En pantallas cortas queda en flujo normal al fondo de la ventana (sin subir al encoger el tablero).
 * - En páginas largas con scroll real se fija abajo con transform (175 ms), se oculta al bajar
 *   (umbral acumulado 14 px), reaparece al subir o al llegar al final real, y nunca reaparece sola
 *   al dejar de desplazarse.
 * - Ignora rebote iOS, cambios de altura del tablero/teclado y nunca oculta el foco dentro del pie.
 * - En zoom alto o paisaje muy bajo vuelve a flujo normal como alternativa accesible.
 */
(function initAutoHideFooter() {
  const footer = document.querySelector('footer.footer, footer.guide-footer');
  if (!footer) return;

  const THRESHOLD_PX = 14;
  const BOTTOM_EPSILON_PX = 24;
  const MIN_FLOATING_VIEWPORT_H = 460;
  const MAX_FLOATING_RATIO = 0.22;
  const MAX_FLOATING_ZOOM = 1.35;

  let isFloating = false;
  let isHidden = false;
  let lastScrollY = window.scrollY || 0;
  let lastDocHeight = document.documentElement.scrollHeight;
  let lastViewportH = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  let accumDelta = 0;
  let rafId = 0;

  function getViewportMetrics() {
    const vv = window.visualViewport;
    const height = vv ? vv.height : window.innerHeight;
    const scale = vv && typeof vv.scale === 'number' ? vv.scale : 1;
    return { height, scale };
  }

  function hasFocusInsideFooter() {
    return Boolean(document.activeElement && footer.contains(document.activeElement));
  }

  function overlapsActiveGameControls(footerH, viewportH) {
    if (!footer.classList.contains('footer')) return false;
    const footerTop = viewportH - footerH;
    const targets = document.querySelectorAll(
      '#bottom-actions:not([hidden]), #letters-board:not([hidden]), #numbers-board:not([hidden]), #welcome-card:not([hidden])'
    );
    for (const el of targets) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.bottom > footerTop + 4 && rect.top < viewportH) {
        return true;
      }
    }
    return false;
  }

  function setHidden(nextHidden) {
    if (nextHidden && hasFocusInsideFooter()) {
      nextHidden = false;
    }
    if (isHidden === nextHidden) return;
    isHidden = nextHidden;
    footer.classList.toggle('is-footer-hidden', isHidden);
  }

  function evaluateLayoutMode() {
    const { height: viewportH, scale } = getViewportMetrics();
    const docEl = document.documentElement;
    const footerH = Math.ceil(footer.getBoundingClientRect().height || 0);

    // Calcular scroll real sin el padding reservado del propio modo flotante
    // En la app principal solo activar modo flotante si hay scroll real sustancial (> 48px)
    // para evitar que la barra flotante de Safari iOS (sin PWA) provoque falsos solapamientos
    const currentReserve = isFloating ? footerH : 0;
    const naturalDocH = docEl.scrollHeight - currentReserve;
    const scrollMinExcess = footer.classList.contains('footer') ? 48 : 18;
    const hasScroll = naturalDocH > viewportH + scrollMinExcess;
    const extremeViewport =
      viewportH < MIN_FLOATING_VIEWPORT_H ||
      scale > MAX_FLOATING_ZOOM ||
      (footerH > 0 && footerH > viewportH * MAX_FLOATING_RATIO);

    const shouldFloat = hasScroll && !extremeViewport;

    if (shouldFloat !== isFloating) {
      isFloating = shouldFloat;
      if (isFloating) {
        docEl.style.setProperty('--footer-reserve-h', `${footerH}px`);
        document.body.classList.add('has-floating-footer');
        footer.classList.add('is-floating-footer');
      } else {
        document.body.classList.remove('has-floating-footer');
        footer.classList.remove('is-floating-footer', 'is-footer-hidden');
        docEl.style.removeProperty('--footer-reserve-h');
        isHidden = false;
      }
    } else if (isFloating && footerH > 0) {
      docEl.style.setProperty('--footer-reserve-h', `${footerH}px`);
    }

    if (isFloating) {
      const scrollY = window.scrollY || 0;
      const maxScroll = Math.max(0, docEl.scrollHeight - viewportH);
      const atBottom = scrollY >= maxScroll - BOTTOM_EPSILON_PX;
      if (atBottom) {
        setHidden(false);
      } else if (overlapsActiveGameControls(footerH, viewportH)) {
        setHidden(true);
      }
    }

    lastDocHeight = docEl.scrollHeight;
    lastViewportH = viewportH;
    lastScrollY = Math.max(0, window.scrollY || 0);
  }

  function handleScroll() {
    if (!isFloating) return;
    const docEl = document.documentElement;
    const { height: viewportH } = getViewportMetrics();
    const docHeight = docEl.scrollHeight;
    const maxScroll = Math.max(0, docHeight - viewportH);
    const rawY = window.scrollY || 0;

    // Ignorar cambios involuntarios por cambio de altura del tablero o teclado virtual
    if (Math.abs(docHeight - lastDocHeight) > 8 || Math.abs(viewportH - lastViewportH) > 24) {
      lastDocHeight = docHeight;
      lastViewportH = viewportH;
      lastScrollY = Math.min(Math.max(0, rawY), maxScroll);
      accumDelta = 0;
      return;
    }

    // Ignorar rebote elástico de iOS fuera de [0, maxScroll]
    if (rawY < 0 || rawY > maxScroll + 2) {
      return;
    }

    const scrollY = Math.min(Math.max(0, rawY), maxScroll);
    const atBottom = scrollY >= maxScroll - BOTTOM_EPSILON_PX;
    if (atBottom) {
      accumDelta = 0;
      lastScrollY = scrollY;
      setHidden(false);
      return;
    }

    const delta = scrollY - lastScrollY;
    lastScrollY = scrollY;
    if (delta === 0) return;

    // Reiniciar acumulador al invertir dirección
    if ((delta > 0 && accumDelta < 0) || (delta < 0 && accumDelta > 0)) {
      accumDelta = 0;
    }
    accumDelta += delta;

    if (accumDelta >= THRESHOLD_PX) {
      accumDelta = 0;
      setHidden(true);
    } else if (accumDelta <= -THRESHOLD_PX) {
      accumDelta = 0;
      const footerH = Math.ceil(footer.getBoundingClientRect().height || 0);
      if (!overlapsActiveGameControls(footerH, viewportH)) {
        setHidden(false);
      }
    }
  }

  function scheduleEvaluate() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      evaluateLayoutMode();
    });
  }

  window.addEventListener('scroll', handleScroll, { passive: true });
  window.addEventListener('resize', scheduleEvaluate, { passive: true });
  window.addEventListener('orientationchange', scheduleEvaluate, { passive: true });
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', scheduleEvaluate, { passive: true });
  }

  // Al entrar con Tab, revelar antes de mostrar el foco y mantener visible mientras siga dentro
  footer.addEventListener('focusin', () => {
    setHidden(false);
  });

  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(scheduleEvaluate);
    ro.observe(document.body);
  }

  evaluateLayoutMode();
})();
