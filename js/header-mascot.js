(() => {
  const mascot = document.getElementById('header-mascot');
  if (!mascot) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  function dance() {
    if (reduced.matches) return;
    mascot.classList.remove('is-dancing');
    void mascot.offsetWidth;
    mascot.classList.add('is-dancing');
  }
  mascot.addEventListener('click', dance);
  mascot.addEventListener('animationend', event => {
    if (event.animationName === 'mu-mascot-dance') mascot.classList.remove('is-dancing');
  });
  if (!document.hidden) dance();
})();
