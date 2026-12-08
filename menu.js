// Site menu under the name: the name is a disclosure button that shows the
// Travel / Blog links. Loaded by every page with the site header (index, blog, travel); no dependencies.
//
// openedBy records why the menu is open: '' (closed); 'hover' (pointer on
// the nav, closes 150ms after it leaves); 'focus' (keyboard focus in the nav,
// stays open while focus is inside, closes when focus leaves); 'pin' (click,
// tap or Enter on a closed menu, stays until clicked again, Esc, or a
// press/focus outside). The chevron follows aria-expanded in styles.css, so it
// flips once per open and once per close.
(() => {
  const nav = document.querySelector('.site-nav');
  if (!nav) return;
  const toggle = nav.querySelector('.menu-toggle');
  const menu = document.getElementById(toggle.getAttribute('aria-controls'));
  const canHover = window.matchMedia('(hover: hover)');
  const CLOSE_DELAY_MS = 150; // time to cross the gap between name and links

  let openedBy = '';
  let suppress = false; // set after an explicit close; blocks hover/focus reopen
  let closeTimer = 0;
  let windowRefocus = false; // true for one task after the window regains focus

  function setOpen(by) {
    clearTimeout(closeTimer);
    openedBy = by;
    toggle.setAttribute('aria-expanded', String(by !== ''));
    menu.hidden = by === '';
  }

  function openAuto(by) {
    if (suppress || !menu.hidden) return;
    setOpen(by);
  }

  function closeExplicitly() {
    setOpen('');
    suppress = true;
  }

  toggle.addEventListener('click', (e) => {
    // Keyboard activation fires click with detail 0: toggle, don't pin.
    if (!menu.hidden && (openedBy === 'pin' || e.detail === 0)) closeExplicitly();
    else setOpen('pin');
  });

  nav.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'touch' || !canHover.matches) return;
    clearTimeout(closeTimer);
    openAuto('hover');
  });

  nav.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'touch') return;
    suppress = false;
    if (menu.hidden || openedBy === 'pin') return;
    closeTimer = setTimeout(() => {
      // A keyboard-opened menu stays open while focus is inside the nav.
      if (openedBy === 'focus' && nav.contains(document.activeElement)) return;
      setOpen('');
    }, CLOSE_DELAY_MS);
  });

  nav.addEventListener('focusin', (e) => {
    if (windowRefocus) return;
    if (!e.target.matches(':focus-visible')) return;
    if (menu.hidden) {
      if (e.target === toggle) openAuto('focus');
    } else if (openedBy === 'hover') {
      openedBy = 'focus'; // keyboard took over a hover-opened menu
    }
  });
  // Returning to the window re-fires focus on the old element; that is not
  // a new keyboard action, so it must not open or upgrade the menu.
  window.addEventListener('focus', (e) => {
    if (e.target !== window) return;
    windowRefocus = true;
    setTimeout(() => { windowRefocus = false; }, 0);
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
    if (!menu.hidden && !nav.contains(e.target)) setOpen('');
  }
  document.addEventListener('pointerdown', closeIfOutside);
  document.addEventListener('focusin', closeIfOutside);

  // Back/forward cache can restore the page with the menu still open.
  window.addEventListener('pageshow', () => setOpen(''));
})();
