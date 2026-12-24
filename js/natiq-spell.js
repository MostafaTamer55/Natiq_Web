/* ناطق - الاتجاه العكسي: نص عربي -> تسلسل إشارات حروف (نفس الـ 31 إشارة اللي الموديل بيعرفها).
   spell('السلام') -> [{type:'sign',key:'Al',src:'ال'},{key:'Seen'},{key:'Laa'},{key:'Meem'}]
   type: sign = إشارة، space = مسافة بين كلمتين، text = حاجة مالهاش إشارة عندنا (رقم، إنجليزي، همزة لوحدها) فبتتعرض مكتوبة. */
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make(); else root.NatiqSpell = make();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const KEY = {
    'ا':'Alef','ب':'Beh','ت':'Teh','ث':'Theh','ج':'Jeem','ح':'Hah','خ':'Khah','د':'Dal','ذ':'Thal','ر':'Reh','ز':'Zain','س':'Seen','ش':'Sheen',
    'ص':'Sad','ض':'Dad','ط':'Tah','ظ':'Zah','ع':'Ain','غ':'Ghain','ف':'Feh','ق':'Qaf','ك':'Kaf','ل':'Lam','م':'Meem','ن':'Noon','ه':'Heh','و':'Waw','ي':'Yeh','ة':'Teh_Marbuta',
    // أشكال مالهاش إشارة لوحدها: بتاخد إشارة الحرف الأساسي
    'أ':'Alef','إ':'Alef','آ':'Alef','ٱ':'Alef','ؤ':'Waw','ئ':'Yeh','ى':'Yeh','ی':'Yeh','ک':'Kaf','گ':'Kaf','ڤ':'Feh','پ':'Beh','چ':'Jeem',
  };
  const LETTER = /[\p{L}\p{N}]/u, MARK = /[\p{M}\u0640\u200c-\u200f]/u;      // MARK: تشكيل وتطويل ورموز اتجاه
  const ALEFS = 'اأإآٱ';
  // «ال» بعد حرف زيادة (والبيت، بالسلامة). الكلمات دي ألفها ولامها أصليين مش أداة تعريف
  const NOT_ARTICLE = /^(والد|والي|والت|بالغ|بالون|بالي|بالك|بالت|فالح|كالح|كالسيوم)/;

  function units(word) {                             // كل حرف ومعاه التشكيل والترقيم اللي بعده، عشان النص المعروض يفضل زي ما اتكتب
    const out = []; let lead = '';
    for (const c of word) {
      if (LETTER.test(c) && !MARK.test(c)) { out.push({ c, src: lead + c, brk: !!lead }); lead = ''; }
      else if (out.length) { const u = out[out.length - 1]; u.src += c; if (!MARK.test(c)) u.end = true; }
      else lead += c;
    }
    return out;
  }
  function spellWord(word) {
    const u = units(word), out = [], bare = u.map(x => x.c).join('');
    let start = 0;                                   // أول حرف في الكلمة (أو بعد علامة ترقيم)
    for (let i = 0; i < u.length;) {
      if (i && u[i - 1].end) start = i;
      const a = u[i].c, b = u[i + 1] && !u[i].end ? u[i + 1].c : '', left = u.length - i - 2;
      const pair = key => { out.push({ type: 'sign', key, src: u[i].src + u[i + 1].src }); i += 2; };
      if (a === 'ل' && b && ALEFS.includes(b)) { pair('Laa'); continue; }
      const afterPrefix = i === start + 1 && 'وفبك'.includes(u[start].c) && left >= 2 && !NOT_ARTICLE.test(bare.slice(start));
      if (a === 'ا' && b === 'ل' && left >= 1 && (i === start || afterPrefix)) { pair('Al'); continue; }
      if (KEY[a]) { out.push({ type: 'sign', key: KEY[a], src: u[i].src }); i++; continue; }
      const last = out[out.length - 1];              // أرقام أو إنجليزي ورا بعض = كارت واحد
      if (last && last.type === 'text' && a !== 'ء' && last.src !== 'ء') last.src += u[i].src; else out.push({ type: 'text', src: u[i].src });
      i++;
    }
    return out;
  }
  function spell(text) {
    const out = [];
    for (const w of String(text || '').normalize('NFKC').trim().split(/\s+/)) {
      const t = spellWord(w); if (!t.length) continue;
      if (out.length) out.push({ type: 'space', src: ' ' });
      out.push(...t);
    }
    return out;
  }
  return { spell, KEY };
});
