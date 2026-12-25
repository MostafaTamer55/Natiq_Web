// الوضع الفاتح والغامق. بيتحمّل في الـ head عشان الصفحة تظهر باللون الصح من الأول. الفاتح هو الأساسي.
(() => {
  const root = document.documentElement, KEY = 'natiq.theme';
  const isDark = () => root.dataset.theme === 'dark';
  function apply(dark) {
    root.dataset.theme = dark ? 'dark' : 'light';
    const meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.content = dark ? '#641F35' : '#FFF8F0';
    document.querySelectorAll('.theme-btn').forEach(b => {
      const t = dark ? 'الوضع الفاتح' : 'الوضع الغامق';
      b.title = t; b.setAttribute('aria-label', t);
    });
    root.dispatchEvent(new Event('themechange'));
  }
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) { /* التخزين مقفول */ }
  apply(saved === 'dark');
  document.addEventListener('DOMContentLoaded', () => {
    apply(isDark());
    document.querySelectorAll('.theme-btn').forEach(b => b.addEventListener('click', () => {
      apply(!isDark());
      try { localStorage.setItem(KEY, root.dataset.theme); } catch (e) { /* التخزين مقفول */ }
    }));
  });
  // لو الصفحة مفتوحة في تاب تاني
  addEventListener('storage', e => { if (e.key === KEY) apply(e.newValue === 'dark'); });
})();
