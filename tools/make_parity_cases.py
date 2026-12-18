"""
make_parity_cases.py - بيعمل حالات اختبار من Python (نفس hand_feats/two_hand_feats + predict_proba)
عشان test_parity.js يتأكد إن الموقع بيطلع نفس النتايج بالظبط.

    python web/tools/make_parity_cases.py [letters.csv اختياري]
لو إديته csv فيه x0..x20,y0..y20 (زي data/own/my_letters_test.csv) هيستخدم صفوف حقيقية كمان.
"""
import json, sys
from pathlib import Path
import joblib, numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'Natiq' / 'notebooks'))
from natiq_common import hand_feats  # noqa: E402  (نفس الدالة اللي اتدرب بيها الموديل)

MODELS = ROOT / 'Natiq' / 'models'
sign = joblib.load(MODELS / 'sign_model.pkl')
ctrl = joblib.load(MODELS / 'control_model.pkl')
rng = np.random.default_rng(0)


def fake_hand(cx, cy, size):
    """إيد شكلها قريب من MediaPipe: رسغ + 5 صوابع كل واحد 4 نقط."""
    pts = [[cx, cy]]
    for f in range(5):
        ang = -np.pi / 2 + (f - 2) * rng.uniform(0.2, 0.45) + rng.normal(0, 0.15)
        bend = rng.uniform(-0.6, 0.6)
        r = 0.0
        for j in range(4):
            r += size * rng.uniform(0.18, 0.32)
            a = ang + bend * j / 3
            pts.append([cx + r * np.cos(a), cy + r * np.sin(a)])
    return np.array(pts)


def two_hand_feats_pts(h1, h2):     # نفس two_hand_feats في natiq_common بس من مصفوفات
    hs = sorted([h1, h2], key=lambda p: p[0, 0])
    pts = np.vstack(hs).copy()
    pts -= pts.mean(0)
    pts /= (np.abs(pts).max() + 1e-6)
    return pts.flatten()


cases = {'letters': [], 'controls': []}
W, H = 1280, 720
for i in range(300):
    pts = fake_hand(rng.uniform(.3, .7), rng.uniform(.5, .8), rng.uniform(.15, .35))
    f = hand_feats(pts, W, H)
    p = sign.predict_proba(f[None])[0]
    cases['letters'].append({'pts': pts.tolist(), 'w': W, 'h': H, 'feats': f.tolist(), 'proba': p.tolist()})

if len(sys.argv) > 1:
    import pandas as pd
    df = pd.read_csv(sys.argv[1])
    cols = [f'x{i}' for i in range(21)] + [f'y{i}' for i in range(21)]
    X = df[cols].to_numpy(float)[:500]
    P = sign.predict_proba(X)
    for x, p in zip(X, P):
        cases['letters'].append({'feats': x.tolist(), 'proba': p.tolist()})

for i in range(300):
    h1 = fake_hand(rng.uniform(.15, .45), rng.uniform(.5, .8), .25)
    h2 = fake_hand(rng.uniform(.55, .85), rng.uniform(.5, .8), .25)
    f = two_hand_feats_pts(h1, h2)
    p = ctrl.predict_proba(f[None])[0]
    cases['controls'].append({'hands': [h2.tolist(), h1.tolist()], 'feats': f.tolist(), 'proba': p.tolist()})

out = Path(__file__).with_name('parity_cases.json')
out.write_text(json.dumps(cases))
print('wrote', out, len(cases['letters']), 'letter cases,', len(cases['controls']), 'control cases')
