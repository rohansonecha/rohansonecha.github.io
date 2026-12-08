// Site menu under the name: the name is a disclosure button that shows the
// Travel / Blog links. Loaded by index.html and blog.html; no dependencies.
//
// States: closed; "auto" = opened by hover or keyboard focus, closes when the
// pointer or focus leaves; "pinned" = opened by click/tap/Enter, stays open
// until clicked again, Esc, or a press/focus outside. The chevron follows
// aria-expanded in styles.css, so it flips once per open and once per close.
(() => {
  const nav = document.querySelector('.site-nav');
  if (!nav) return;
  const toggle = nav.querySelector('.menu-toggle');
  const menu = document.getElementById(toggle.getAttribute('aria-controls'));
  const canHover = window.matchMedia('(hover: hover)');
  const CLOSE_DELAY_MS = 150; // time to cross the gap between name and links

  let pinned = false;
  let suppress = false; // set after an explicit close; blocks hover/focus reopen
  let closeTimer = 0;

  function setOpen(open, pin = false) {
    clearTimeout(closeTimer);
    pinned = open && pin;
    toggle.setAttribute('aria-expanded', String(open));
    menu.hidden = !open;
  }

  function openAuto() {
    if (suppress || !menu.hidden) return;
    setOpen(true);
  }

  function closeExplicitly() {
    setOpen(false);
    suppress = true;
  }

  toggle.addEventListener('click', (e) => {
    // Keyboard activation fires click with detail 0: toggle, don't pin.
    if (!menu.hidden && (pinned || e.detail === 0)) closeExplicitly();
    else setOpen(true, true);
  });

  nav.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'touch' || !canHover.matches) return;
    clearTimeout(closeTimer);
    openAuto();
  });

  nav.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'touch') return;
    suppress = false;
    if (menu.hidden || pinned) return;
    closeTimer = setTimeout(() => {
      // Keep open while keyboard focus is inside the nav.
      if (nav.contains(document.activeElement) &&
          document.activeElement.matches(':focus-visible')) return;
      setOpen(false);
    }, CLOSE_DELAY_MS);
  });

  toggle.addEventListener('focus', () => {
    if (toggle.matches(':focus-visible')) openAuto();
  });
  toggle.addEventListener('blur', () => { suppress = false; });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.hidden) {
      const hadFocus = nav.contains(document.activeElement);
      closeExplicitly();
      if (hadFocus) toggle.focus();
    }
  });

  // Close when a pointer goes down or focus moves outside the menu. These
  // listeners never call preventDefault, so a globe drag still starts.
  function closeIfOutside(e) {
    if (!menu.hidden && !nav.contains(e.target)) setOpen(false);
  }
  document.addEventListener('pointerdown', closeIfOutside);
  document.addEventListener('focusin', closeIfOutside);

  // Back/forward cache can restore the page with the menu still open.
  window.addEventListener('pageshow', () => setOpen(false));
})();
