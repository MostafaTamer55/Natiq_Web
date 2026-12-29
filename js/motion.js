/* ناطق - حركة إضافية للصفحة الرئيسية: البار الجانبي، عمق الهيرو، وترتيب ظهور النقط والحروف. */
(function () {
  'use strict';
  const RM = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $$ = s => Array.from(document.querySelectorAll(s));
  const rail = document.querySelector('.rail'), hero = document.querySelector('.hero');
  const dots = $$('.rail .dots a'), secs = dots.map(a => document.querySelector(a.getAttribute('href')));

  function onScroll() {
    const y = window.scrollY, H = document.documentElement.scrollHeight - innerHeight;
    if (rail) rail.style.setProperty('--p', H > 0 ? Math.min(1, y / H).toFixed(4) : 0);
    let cur = 0;
    secs.forEach((s, i) => { if (s && s.getBoundingClientRect().top < innerHeight * .45) cur = i; });
    if (H > 0 && y >= H - 4) cur = dots.length - 1;
    dots.forEach((a, i) => { a.classList.toggle('on', i === cur); if (i === cur) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
    if (!RM && hero && y < hero.offsetHeight) {
      hero.style.setProperty('--par', (y * .16).toFixed(1) + 'px');
      hero.style.setProperty('--fade', Math.max(0, 1 - y / (hero.offsetHeight * .8)).toFixed(3));
    }
  }
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll);
  onScroll();

  $$('.step .skel').forEach(g => {
    const p = g.querySelector('path'); if (p) p.setAttribute('pathLength', '1');
    g.querySelectorAll('circle').forEach((c, i) => c.style.setProperty('--k', i));
  });
  $$('.alpha button').forEach((b, i) => b.style.setProperty('--k', i));
})();
