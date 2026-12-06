// Site menu under the name: the name is a disclosure button that shows the
// Travel / Blog links. Loaded by index.html and blog.html; no dependencies.
(() => {
  const nav = document.querySelector('.site-nav');
  if (!nav) return;
  const toggle = nav.querySelector('.menu-toggle');
  const menu = document.getElementById(toggle.getAttribute('aria-controls'));

  function setOpen(open) {
    toggle.setAttribute('aria-expanded', String(open));
    menu.hidden = !open;
  }

  toggle.addEventListener('click', () => setOpen(menu.hidden));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.hidden) {
      setOpen(false);
      toggle.focus();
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
