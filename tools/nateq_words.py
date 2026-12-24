"""
nateq_words.py - كل منطق موديل الكلمات في مكان واحد (النوت بوك nateq_words_training.ipynb بيستورده).

  - شكل الداتا:   (30 فريم، 195 رقم) = جسم 23 نقطة + إيد شمال 21 + إيد يمين 21، كل نقطة x,y,z (متطبّعة على الكتفين)
  - to_features:  الـ 195 رقم -> 136 ميزة للموديل (من غير z، ومعاها شكل كل إيد بالنسبة لرسغها)
  - mirror:       نفس الإشارة بالإيد التانية
  - make_training_set: augmentation + أمثلة "unknown" (إشارات مش من كلماتنا)
  - WordGate:     قرار النطق في التجربة الحية (الكلمة تتقال مرة واحدة لكل إشارة)

نفس to_features و WordGate مكتوبين كمان بـ JS في js/natiq-words.js. لو غيّرت هنا غيّر هناك وشغّل tools/test_words.js.
"""
import json
import re
from pathlib import Path

import numpy as np

SEQ = 30            # فريمات لكل نافذة
WINDOW_S = 2.0      # النافذة بالثواني في التشغيل الحي (مش بعدد الفريمات، عشان سرعة الجهاز ماتفرقش)
RAW_DIM = 195
FEAT_DIM = 136
POSE, LH, RH = slice(0, 23), slice(23, 44), slice(44, 65)
UNKNOWN = "unknown"
IDLE = "idle"

# تبديل نقط الجسم شمال/يمين (MediaPipe Pose 0..22) وبعدها الإيدين
MIRROR_IDX = np.array([0, 4, 5, 6, 1, 2, 3, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22, 21]
                      + list(range(44, 65)) + list(range(23, 44)))
L_ARM, R_ARM = [13, 15, 17, 19, 21], [14, 16, 18, 20, 22]


def present(h):
    """h: (..., 21, 3) -> هل الإيد ظاهرة في الفريم؟"""
    return np.any(h != 0, axis=(-1, -2))


def mirror(x):
    """(..., 30, 195) -> نفس الحركة بالإيد التانية."""
    p = np.asarray(x, np.float32).reshape(*x.shape[:-1], 65, 3)
    vis = np.any(p != 0, axis=-1, keepdims=True)
    p = np.where(vis, p * np.array([-1, 1, 1], np.float32), 0)
    return p[..., MIRROR_IDX, :].reshape(x.shape).astype(np.float32)


def to_features(x):
    """(..., 195) -> (..., 136): جسم xy (46) + لكل إيد: الشكل بالنسبة للرسغ ×3 (42) + مكان الرسغ (2) + ظاهرة؟ (1)."""
    p = np.asarray(x, np.float32).reshape(*x.shape[:-1], 65, 3)
    lead = p.shape[:-2]
    out = [p[..., POSE, :2].reshape(*lead, 46)]
    for s in (LH, RH):
        h = p[..., s, :]
        v = present(h)[..., None].astype(np.float32)
        wrist = h[..., :1, :2]
        out += [((h[..., :2] - wrist) * 3).reshape(*lead, 42) * v, wrist[..., 0, :] * v, v]
    return np.concatenate(out, axis=-1).astype(np.float32)


def resample(seq, n=SEQ):
    """يغيّر عدد الفريمات. الإيد المختفية (أصفار) مابتتخلطش مع الظاهرة: بناخد أقرب فريم ليها."""
    seq = np.asarray(seq, np.float32)
    return sample_at(seq, np.linspace(0, len(seq) - 1, n))


def sample_at(seq, pos):
    pos = np.clip(pos, 0, len(seq) - 1)
    lo = np.floor(pos).astype(int)
    hi = np.minimum(lo + 1, len(seq) - 1)
    f = (pos - lo).astype(np.float32)[:, None, None]
    p = seq.reshape(len(seq), 65, 3)
    a, b = p[lo], p[hi]
    out = a * (1 - f) + b * f
    near = np.where(f < 0.5, a, b)
    for s in (LH, RH):
        both = present(a[:, s]) & present(b[:, s])
        out[~both, s] = near[~both, s]
    return out.reshape(len(pos), RAW_DIM).astype(np.float32)


# ===================== تحميل الداتا =====================
def load_clips(data_dir, labels):
    """بيرجع X (N,30,195), y (أسماء), sess (مين/أنهي جلسة), order.
    اسم الملف: 0007.npy = الجلسة القديمة، أو <person>__<session>__0007.npy للتسجيلات الجديدة."""
    X, y, sess, order = [], [], [], []
    for lab in labels:
        for f in sorted((Path(data_dir) / lab).glob("*.npy")):
            a = np.load(f, allow_pickle=False).astype(np.float32)
            X.append(a if a.shape == (SEQ, RAW_DIM) else resample(a))
            y.append(lab)
            m = re.match(r"(.+?)__(.+?)__\d+$", f.stem)
            sess.append(m.group(1) if m else "p1")
            order.append(f.stem)
    return np.stack(X), np.array(y), np.array(sess), np.array(order)


def block_split(y, sess, frac=1 / 3):
    """آخر تلت كل كلمة (بترتيب التسجيل) للاختبار، بدل العشوائي اللي بيخلط مقاطع ورا بعض."""
    test = np.zeros(len(y), bool)
    for lab in np.unique(y):
        for s in np.unique(sess):
            i = np.flatnonzero((y == lab) & (sess == s))
            if len(i):
                test[i[len(i) - max(1, int(round(len(i) * frac))):]] = True
    return ~test, test


# ===================== Augmentation =====================
def _swap_off_arm(x, donor):
    """الدراع اللي مش بيعمل الإشارة (R) ييجي من مقطع تاني، عشان الموديل مايحفظش وضعه."""
    p, d = x.reshape(SEQ, 65, 3).copy(), donor.reshape(SEQ, 65, 3)
    p[:, R_ARM] = d[:, R_ARM]
    p[:, RH] = d[:, RH]
    return p.reshape(SEQ, RAW_DIM)


def _jitter(x, rng):
    p = x.reshape(SEQ, 65, 3).copy()
    vis = np.any(p != 0, axis=-1, keepdims=True)
    # أجسام/كاميرات مختلفة: مقاس x و y، ميل بسيط، إزاحة
    sx, sy = rng.uniform(0.85, 1.15), rng.uniform(0.85, 1.15)
    a = np.deg2rad(rng.uniform(-8, 8))
    R = np.array([[np.cos(a) * sx, -np.sin(a) * sy], [np.sin(a) * sx, np.cos(a) * sy]], np.float32)
    q = p[..., :2] @ R.T + rng.uniform(-0.06, 0.06, 2).astype(np.float32)
    # حجم الإيد وميلها حوالين الرسغ
    for s in (LH, RH):
        b, k = np.deg2rad(rng.uniform(-12, 12)), rng.uniform(0.85, 1.18)
        H = k * np.array([[np.cos(b), -np.sin(b)], [np.sin(b), np.cos(b)]], np.float32)
        w = q[:, s][:, :1]
        q[:, s] = (q[:, s] - w) @ H.T + w
    q += rng.normal(0, 0.012, q.shape).astype(np.float32)
    p[..., :2] = q
    p = np.where(vis, p, 0)
    # الكاميرا بتضيّع الإيد شوية فريمات
    for s in (LH, RH):
        if rng.random() < 0.4:
            t, n = rng.integers(0, SEQ), rng.integers(1, 7)
            p[t:t + n, s] = 0
    return p.reshape(SEQ, RAW_DIM).astype(np.float32)


def _window(clip, rest, rng):
    """نافذة حية: الإشارة بسرعة مختلفة، وممكن قبلها/بعدها سكون. لازم 65%+ من الإشارة يبان."""
    n = int(round(SEQ * rng.uniform(0.6, 1.35)))
    c = resample(clip, n)
    stream = np.concatenate([resample(rest, SEQ), c, np.repeat(c[-1:], SEQ, 0) if rng.random() < 0.6 else resample(rest, SEQ)])
    a, b = SEQ, SEQ + n                                     # مكان الإشارة في الشريط
    lo, hi = a + 0.65 * n - SEQ, b - 0.65 * min(n, SEQ)     # بداية النافذة
    s = int(np.clip(rng.uniform(min(lo, hi), max(lo, hi)), 0, len(stream) - SEQ))
    return stream[s:s + SEQ]


def letter_shapes(path):
    """31 شكل إيد حقيقي (models/letter_poses.js) نستخدمهم كأشكال إيد 'مش من كلماتنا'."""
    t = Path(path).read_text(encoding="utf-8")
    d = json.JSONDecoder().raw_decode(t[t.index("= {") + 2:])[0]
    out = []
    for v in d["letters"].values():
        h = np.array(v["pose"], np.float32)
        h -= h[:1]
        out.append(h / (np.linalg.norm(h[9, :2]) + 1e-6))
    return np.stack(out)


def _shape_dist(a, b):
    """فرق شكل الإيد (الرسغ=0، طول الكف=1)، بأقل من الشكل ومعكوسه."""
    return min(np.abs(a[:, :2] - b[:, :2]).mean(), np.abs(a[:, :2] * [-1, 1] - b[:, :2]).mean())


def word_hand_shapes(X):
    """أشكال الإيد اللي بتظهر في نص/آخر الإشارة في كلماتنا."""
    out = []
    for x in X:
        for h in x.reshape(SEQ, 65, 3)[12:, LH][::6]:
            if present(h):
                g = h - h[:1]
                out.append(g / (np.linalg.norm(g[9, :2]) + 1e-6))
    return np.stack(out)


def _move_hand(p, off):
    """ينقل الإيد (والدراع معاها) لمكان تاني."""
    v = present(p[:, LH])
    p[v, LH, :2] += off[v][:, None] if off.ndim == 2 else off
    o = off[:, None] if off.ndim == 2 else off
    p[:, L_ARM[1:], :2] += o
    p[:, L_ARM[0], :2] += (off if off.ndim == 2 else off[None]) * 0.5
    return p


def make_unknown(words, idles, shapes, rng):
    """إشارة 'مش من كلماتنا': شكل إيد تاني، أو مكان تاني، أو حركة تانية، أو نص إشارة بس."""
    x = words[rng.integers(len(words))]
    rest = idles[rng.integers(len(idles))]
    kind = rng.choice(["shape", "place", "path", "partial", "shape_place"], p=[0.25, 0.25, 0.25, 0.1, 0.15])
    if kind == "partial":                                   # أول الإشارة أو آخرها بس (أقل من 30%)
        k = rng.integers(3, 9)
        if rng.random() < 0.5:
            return np.concatenate([resample(rest)[: SEQ - k], x[:k]])
        return np.concatenate([x[-k:], resample(rest)[: SEQ - k]])
    p = x.reshape(SEQ, 65, 3).copy()
    if kind == "path":                                      # من السكون لمكان عشوائي، وممكن يهز/يلف هناك
        r = rest.reshape(SEQ, 65, 3)
        p[:, L_ARM] = r[:, L_ARM]
        start = r[:, 15, :2].mean(0)
        goal = np.array([rng.uniform(-0.5, 1.6), rng.uniform(-1.3, 1.4)])
        t = np.clip((np.arange(SEQ) - rng.integers(0, 8)) / rng.integers(6, 16), 0, 1)
        t = (t * t * (3 - 2 * t))[:, None]
        amp, f, ph = rng.uniform(0, 0.4, 2), rng.uniform(1, 4), rng.uniform(0, 6.28)
        w = np.arange(SEQ)[:, None] / SEQ * 6.28 * f + np.array([0, ph])
        path = start * (1 - t) + goal * t + np.sin(w) * amp * t
        p[:, L_ARM[1:], :2] += (path - p[:, 15, :2])[:, None]
        p[:, 13, :2] += (path - start) * 0.5
        size = rng.uniform(0.26, 0.36)
        h = shapes[rng.integers(len(shapes))] * size
        p[:, LH] = h[None]
        p[:, LH, :2] += path[:, None]
    if kind in ("place", "shape_place"):                    # نفس الإيد بس بعيد عن مكان الكلمة
        ang, r = rng.uniform(0, 6.28), rng.uniform(0.6, 1.3)
        p = _move_hand(p, np.array([np.cos(ang) * r, np.sin(ang) * r], np.float32))
    if kind in ("shape", "shape_place"):                    # نفس المكان والحركة بس شكل إيد تاني
        h = shapes[rng.integers(len(shapes))]
        v = present(p[:, LH])
        if not v.any():
            v[:] = True
            p[:, LH] = p[:, 15][:, None]
        size = np.linalg.norm(p[v][:, 32, :2] - p[v][:, 23, :2], axis=-1)
        size = np.clip(np.median(size), 0.24, 0.36)
        p[v, LH] = p[v, 23][:, None] + h * size
    return p.reshape(SEQ, RAW_DIM).astype(np.float32)


def make_training_set(X, y, labels, shapes_path, per_class=900, unknown_mult=2, seed=42):
    """X,y = مقاطع التدريب بس. بيرجع (features, class index). labels لازم فيها idle و unknown."""
    rng = np.random.default_rng(seed)
    words = X[(y != IDLE) & (y != UNKNOWN)]
    idles = X[y == IDLE]
    ours = word_hand_shapes(words)
    L = letter_shapes(shapes_path)
    L = np.concatenate([L, L * np.array([-1, 1, 1], np.float32)])
    far = np.array([min(_shape_dist(h, o) for o in ours) for h in L])
    shapes = L[far > np.quantile(far, 0.35)]                # الأشكال القريبة من كلماتنا مش 'غير معروفة'
    real_unknown = X[y == UNKNOWN]                          # لو سجلت مقاطع unknown حقيقية بتدخل هنا
    outX, outY = [], []
    for k, lab in enumerate(labels):
        pool = X[y == lab]
        for i in range(per_class * (unknown_mult if lab == UNKNOWN else 1)):
            rest = idles[rng.integers(len(idles))]
            if lab == UNKNOWN:
                if len(real_unknown) and rng.random() < 0.5:
                    x = _window(real_unknown[rng.integers(len(real_unknown))], rest, rng)
                else:
                    x = make_unknown(words, idles, shapes, rng)
            elif lab == IDLE:
                x = pool[rng.integers(len(pool))]
                if rng.random() < 0.05:
                    x = np.zeros_like(x)                    # مفيش حد قدام الكاميرا
            else:
                x = _window(pool[rng.integers(len(pool))], rest, rng)
            if rng.random() < 0.6:
                x = _swap_off_arm(x, X[rng.integers(len(X))])
            x = _jitter(x, rng)
            outX.append(mirror(x) if rng.random() < 0.5 else x)
            outY.append(k)
    perm = rng.permutation(len(outY))
    return to_features(np.stack(outX))[perm], np.array(outY)[perm]


# ===================== الموديل =====================
def build_model(num_classes):
    import keras
    from keras import layers
    inp = keras.Input((SEQ, FEAT_DIM), name="words_features")
    x = layers.Conv1D(64, 3, padding="same", activation="relu")(inp)
    x = layers.BatchNormalization()(x)
    x = layers.Dropout(0.3)(x)
    x = layers.Bidirectional(layers.LSTM(48, return_sequences=True))(x)
    x = layers.Dropout(0.3)(x)
    x = layers.Bidirectional(layers.LSTM(32))(x)
    x = layers.Dropout(0.3)(x)
    x = layers.Dense(48, activation="relu")(x)
    out = layers.Dense(num_classes, activation="softmax", name="word_probs")(x)
    m = keras.Model(inp, out, name="nateq_words_v2")
    m.compile(optimizer=keras.optimizers.Adam(1e-3), loss=keras.losses.CategoricalCrossentropy(label_smoothing=0.05),
              metrics=["accuracy"])
    return m


def fit(F, yi, num_classes, epochs=14, seed=42, verbose=0):
    import keras
    keras.utils.set_random_seed(seed)
    m = build_model(num_classes)
    lr = keras.callbacks.LearningRateScheduler(lambda e: 1e-3 if e < epochs * 0.6 else 3e-4 if e < epochs * 0.85 else 1e-4)
    h = m.fit(F, np.eye(num_classes, dtype=np.float32)[yi], batch_size=64, epochs=epochs, callbacks=[lr], verbose=verbose)
    return m, h


# ===================== التشغيل الحي =====================
class WordGate:
    """يقرر إمتى الكلمة تتقال: ثقة >= conf لمدة hold_s، ومرة واحدة لكل إشارة.
    نفس الكلمة ماتتكررش إلا لما الإيد تنزل/تسيب الإشارة rearm_s.
    وأي كلمة جديدة لازم يكون معاها حركة (moved): إيد ثابتة مكانها مابتطلعش كلام جديد."""

    def __init__(self, conf=0.85, hold_s=0.3, rearm_s=0.6):
        self.conf, self.hold_s, self.rearm_s = conf, hold_s, rearm_s
        self.reset()

    def reset(self):
        self.cand, self.since, self.spoken, self.away, self.stale = None, 0.0, None, None, None

    def step(self, label, conf, now, moved=True):
        ok = conf >= self.conf and label not in (IDLE, UNKNOWN)
        if ok and label == self.spoken:
            self.away, self.cand = None, None
            return None
        if self.spoken is not None:                         # سايب آخر كلمة؟
            self.away = now if self.away is None else self.away
            if now - self.away >= self.rearm_s:
                self.spoken = None
        if not ok or label != self.stale:
            self.stale = None
        if ok and not moved:                                # ظهرت والإيد ثابتة: متجاهَلة لحد ما تختفي
            self.stale = label
        if not ok or self.stale is not None:
            self.cand = None
            return None
        if label != self.cand:
            self.cand, self.since = label, now
        if now - self.since >= self.hold_s:
            self.spoken, self.away, self.cand = label, None, None
            return label
        return None


def has_motion(win, min_range=0.25, last=24):
    """هل أي رسغ اتحرك في آخر 1.6 ثانية؟ (بعرض الكتفين)"""
    w = np.asarray(win).reshape(len(win), 65, 3)[-last:, [15, 16], :2]
    return bool((w.max(0) - w.min(0)).max() >= min_range)


def live_window(times, frames, now, window_s=WINDOW_S):
    """آخر window_s ثانية من الفريمات -> 30 فريم. None لو لسه مفيش وقت كفاية."""
    t = np.asarray(times)
    if len(t) < 8 or now - t[0] < window_s * 0.95:
        return None
    pos = np.interp(np.linspace(now - window_s, now, SEQ), t, np.arange(len(t)))
    return sample_at(np.stack(frames), pos)
