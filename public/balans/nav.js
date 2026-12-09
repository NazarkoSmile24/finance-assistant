const up = document.querySelector('#up');
let selected = Boolean(location.hash);
function syncUp() {
  up.hidden = !selected && window.scrollY < 100;
}
document.querySelectorAll('a[href^="#"]').forEach(link => link.addEventListener('click', () => {
  selected = true;
  syncUp();
}));
up.addEventListener('click', () => {
  selected = false;
  history.replaceState(null, '', location.pathname + location.search);
  const brand = document.querySelector('.brand');
  brand.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  syncUp();
});
window.addEventListener('scroll', syncUp, { passive: true });
syncUp();
