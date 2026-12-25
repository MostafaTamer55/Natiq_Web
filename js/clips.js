/* ناطق - فيديوهات الإشارات: الحرف بينوّر وهو بيتعمل. التوقيت من موديل الحروف نفسه (sign_model) لما قرا كل فريم. */
(function () {
  'use strict';
  const V = '20261225a';
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SAFARI = /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent);   // Safari مبيعرضش شفافية WebM
  document.querySelectorAll('.clip').forEach(el => {
    const vid = el.querySelector('video'), btn = el.querySelector('.play');
    const webm = !SAFARI && vid.canPlayType('video/webm; codecs="vp9"');
    // data-on / data-off: بداية ونهاية كل حرف بالثواني
    const cues = Array.from(el.querySelectorAll('figcaption span')).map(s => ({ s, a: +s.dataset.on, b: +s.dataset.off }));
    let userPaused = RM, loaded = false, raf = 0;
    if (!webm) el.classList.add('flat');
    function load() { if (!loaded) { loaded = true; vid.src = 'assets/demo/' + el.dataset.clip + (webm ? '.webm' : '.mp4') + '?v=' + V; } }
    function mark() { const t = vid.currentTime; cues.forEach(c => c.s.classList.toggle('on', t >= c.a && t < c.b)); }
    function tick() { mark(); raf = vid.paused ? 0 : requestAnimationFrame(tick); }
    function state() {
      el.classList.toggle('playing', !vid.paused);
      btn.setAttribute('aria-label', vid.paused ? 'شغّل الفيديو' : 'وقّف الفيديو');
      if (!vid.paused && !raf) raf = requestAnimationFrame(tick);
    }
    function play() { load(); vid.play().catch(() => {}); }
    vid.addEventListener('play', state); vid.addEventListener('pause', state); vid.addEventListener('seeked', mark);
    btn.addEventListener('click', () => { if (vid.paused) { userPaused = false; play(); } else { userPaused = true; vid.pause(); } });
    // بيتحمّل ويشتغل بس وهو باين على الشاشة
    new IntersectionObserver(es => { const e = es[es.length - 1]; if (e.isIntersecting) { if (!userPaused) play(); } else vid.pause(); }, { threshold: .25 }).observe(el);
  });
})();
