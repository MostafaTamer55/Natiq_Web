# web/ – موقع ناطق (Landing page + التطبيق الحي)

| الملف | إيه هو |
|---|---|
| `index.html` | الصفحة الرئيسية للمشروع (landing page) |
| `app.html` | التطبيق الحي: كاميرا ← الحروف تظهر ← Done بالإيدين ← الجملة تتقال بصوت |
| `app.html#speak` | وضع «تحدث»: اللي بيسمع يقول الرد أو يكتبه، ويظهر إشارات حرف حرف (`js/reply.js`, `css/reply.css`). `reply.html` بيحوّل عليه |
| `js/natiq-spell.js` | تحويل النص لإشارات: ال، لا، ة، الهمزات (أ إ آ = ا، ؤ = و، ئ ى = ي). الأرقام والإنجليزي والهمزة لوحدها بتتعرض مكتوبة. الاختبار: `node tools/test_spell.js` |
| `js/natiq-core.js` | نفس منطق `natiq_common.py` + نوت بوك 04 بالظبط (features، الموديلين، التصويت، Done ثانية بثقة 0.8، المسح بإشارة delete بس (الهزة في النوت بوك بتمسح، هنا لأ)، مسافة بعد 1.5 ثانية) |
| `record.html` | تسجيل كلمات جديدة للتدريب (`js/record.js`)، والتدريب بـ `tools/train_words.py` |
| `js/vision-worker.js` | MediaPipe بعيد عن الصفحة عشان ماتعلقش: الإيدين على كارت الشاشة (أو المعالج لو أسرع)، والجسم على المعالج |
| `js/natiq-words.js` | الكلمات، ودمجها مع الحروف في نفس الجملة: أهلا، اسمي، بخير. التفاصيل والقياسات في `models/words/README.md` |
| `js/app.js` | الكاميرا + MediaPipe HandLandmarker في المتصفح + الصوت |
| `models/*.js` | أوزان `sign_model.pkl` (MLP) و `control_model.pkl` (RandomForest) متحوّلة لـ JS |
| `tools/` | التحويل والاختبارات وسيرفر VoiceTut المحلي |

مفيش سيرفر للموديل: كل حاجة بتحصل جوه المتصفح، والفيديو مش بيخرج من الجهاز.
محتاج نت أول مرة بس عشان MediaPipe (cdn.jsdelivr.net، ولو مقفول unpkg.com) وموديل الإيد (storage.googleapis.com).

## التشغيل على Windows

1. دبل كليك على `start-windows.bat` ← هيفتح `http://localhost:8000` في المتصفح.
   (محتاج Python. لو مش موجود الملف هيفتح `index.html` على طول، وده شغال في Chrome و Edge.)
2. اضغط **جرّب ناطق** ← **ابدأ الكاميرا** واسمح بالكاميرا.
3. استخدم **Microsoft Edge** عشان الصوت العربي (فيه أصوات مصري زي Salma و Shakir). في Chrome لو مفيش صوت عربي هتظهر رسالة.

لو الكاميرا مفتوحة في Jupyter (نوت بوك 04) اقفلها الأول، الكاميرا ماتتفتحش في برنامجين.

## الصوت: Cloud أو Local

- **Cloud:** صوت المتصفح العربي، وبيفضّل الأصوات الأونلاين (زي أصوات Edge المصرية). مفيش سيرفر سحابي بتاعنا لسه.
- **Local:** VoiceTut على اللابتوب بصوت Ahmed. لو مش متوصل، الكلام بيرجع لصوت Cloud وبيظهر سطر يقول كده.

## صوت Local: VoiceTut (اختياري، على اللابتوب بكارت الشاشة، الصوت الافتراضي Ahmed)

الأسهل: دبل كليك على `start-voicetut-windows.bat`. هيدوّر على Python بتاع `Natiq\.venv` (جنب فولدر web في الريبو، أو `M:\AI\innov\Hand Sign Project\natiq-repo\Natiq\.venv`، أو اللي في `NATIQ_VENV`)، ويحمّل VoiceTut (حوالي دقيقة)، ويفتح الموقع على **http://127.0.0.1:5005/app.html**.
السيرفر ده بيعرض الموقع وبيطلع الصوت من نفس العنوان، فمفيش مشاكل CORS ومش مهم الفولدر متفكوك فين.

يدوي:
```powershell
M:\AI\innov\Hand Sign Project\natiq-repo\Natiq\.venv\Scripts\python.exe web\tools\voicetut_server.py
```
في الصفحة اختار **الصوت ← Local**. الصفحة بتكلم `http://127.0.0.1:5005`، أو نفس العنوان لو مفتوحة من السيرفر نفسه على بورت 5005.
المتغيرات: `NATIQ_SPEAKER` (افتراضي Ahmed)، `NATIQ_TTS_STEPS` (افتراضي 12)، `NATIQ_TTS_PORT` (افتراضي 5005)، `NATIQ_OPEN=0` عشان مايفتحش المتصفح.

### من نسخة مستضافة (GitHub Pages)
الصفحة المستضافة (https) تقدر تكلم السيرفر على `http://127.0.0.1:5005` في Chrome و Edge: شغّل السيرفر الأول، وأول مرة لو المتصفح سأل عن "الوصول للأجهزة على الشبكة المحلية" اختار Allow. في Brave ضيف الموقع في `brave://settings/content/localhostAccess` (أو اقفل Shields). لو السيرفر لسه بيحمّل، الصفحة بتعيد المحاولة كل 4 ثواني لو الإذن موجود. Safari مابيسمحش بده.

## بعد إعادة تدريب الموديلات (نوت بوك 03)

```powershell
python web\tools\export_models.py          # pkl -> web/models/*.js (لازم scikit-learn 1.5.2)
python web\tools\make_parity_cases.py      # حالات اختبار من sklearn
node web\tools\test_parity.js              # لازم يطلع PARITY OK
node web\tools\test_engine.js              # منطق الحروف/Done/المسح/المسافة (المسح بالثواني: delete كل ثانية، والهزة مابتمسحش)
```

آخر مرة (2026-12-18): 300 حالة حروف + 300 حالة تحكم، أكبر فرق في الاحتمالات بين المتصفح و sklearn = 8e-8، وصفر اختلاف في الحرف المتوقع.

## النشر أونلاين

الفولدر ده static بالكامل، فممكن يترفع زي ما هو على GitHub Pages أو Netlify أو OBS static website على Huawei Cloud. لازم HTTPS عشان المتصفح يسمح بالكاميرا.

## الرد بالصوت (وضع «تحدث»)
بيستخدم التعرّف على الكلام بتاع المتصفح (Web Speech API، `ar-EG`): محتاج نت وإذن الميكروفون، والمتصفح بيبعت الصوت لخدمته هو. الأضمن Chrome. مش متاح في Firefox (الكتابة تفضل شغالة).

## Cache
`index.html` and `app.html` load the local CSS/JS with `?v=<version>` (for example `js/landing.js?v=20261224e`).
After changing any CSS or JS file, change that version in both HTML files (and for `words_model.js` in `js/app.js`), so browsers load the new files instead of an old cached copy.
