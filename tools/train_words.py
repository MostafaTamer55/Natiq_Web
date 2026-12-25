"""
train_words.py - يدرّب موديل الكلمات على التسجيلات الجديدة من record.html ويحدّث الموقع.

    python tools/train_words.py natiq-words-s20261224.json      (محتاج tensorflow و numpy)
    python tools/train_words.py --add c.json                    (يضيف على المقاطع اللي في data_keypoints)
    node tools/test_words.js

  من غير --add الداتا = الملفات دي بس، والمقاطع القديمة بتتشال بعد ما التدريب يخلص.

  1) يحط المقاطع في tools/data_keypoints/<كلمة>/<شخص>__<جلسة>__0001.npy
  2) يقيس الموديل الحالي على التسجيلات الجديدة قبل ما يشوفها
  3) يدرّب من غير آخر تلت من التسجيلات الجديدة ويقيس عليه
  4) يدرّب على كل حاجة ويكتب models/words و models/words_model.js
"""
import base64
import json
import shutil
import sys
from pathlib import Path

import numpy as np

import nateq_words as W

ROOT = Path(__file__).resolve().parents[1]
DATA, OUT, SHAPES = ROOT / "tools" / "data_keypoints", ROOT / "models" / "words", ROOT / "models" / "letter_poses.js"


def other_hand(a):
    """الإشارة معمولة بـ RH؟ إيد الإشارة هي اللي رسغها أعلى. (مش الظاهرة أكتر: الإيد المرتاحة ساعات بتفضل باينة طول المقطع)"""
    y = np.asarray(a).reshape(W.SEQ, 65, 3)[:, [15, 16], 1]                 # y بيزيد لتحت
    score = y.mean(0) + y.min(0)
    return score[1] < score[0]


def import_file(path, data=DATA):
    d = json.loads(Path(path).read_text(encoding="utf-8"))
    assert d["format"] == "natiq-words-1", "مش ملف تسجيلات من record.html"
    tag, n = f"{d['person']}__{d['session']}", {}
    assert tag.replace("_", "").isalnum(), tag
    for old in data.glob(f"*/{tag}__*.npy"):          # نفس الجلسة اتدرّبت قبل كده: نستبدلها
        old.unlink()
    for c in d["clips"]:
        lab = c["label"]
        assert lab.isalnum(), lab
        n[lab] = n.get(lab, 0) + 1
        (data / lab).mkdir(parents=True, exist_ok=True)
        a = np.frombuffer(base64.b64decode(c["raw"]), "<f4").reshape(W.SEQ, W.RAW_DIM)
        assert np.isfinite(a).all()
        if other_hand(a):                                                  # التدريب بيفترض إن الإيد اللي بتعمل الإشارة هي LH
            a = W.mirror(a[None])[0]                                       # والعكس بيتولّد لوحده في make_training_set
        np.save(data / lab / f"{tag}__{n[lab]:04d}.npy", a)
    print("اتضاف:", n)
    return d["person"]


def report(model, X, y, labels, conf):
    p = model.predict(W.to_features(X), verbose=0)
    said = np.where(p.max(1) >= conf, np.array(labels)[p.argmax(1)], W.UNKNOWN)
    quiet = np.isin(said, [W.IDLE, W.UNKNOWN])
    for lab in labels:
        k = y == lab
        if k.any():
            silent = lab in (W.IDLE, W.UNKNOWN)
            print(f"   {lab:8s} {'سكت' if silent else 'صح'}: {(quiet[k] if silent else said[k] == lab).sum()}/{k.sum()}"
                  + ("" if silent else f"   كلمة غلط: {(~quiet[k] & (said[k] != lab)).sum()}"))


def main(files, fresh=True):
    import keras
    import export_words_model as E
    meta = json.loads((OUT / "labels.json").read_text(encoding="utf-8"))
    labels, conf = meta["labels"], meta["confidence"]
    data = DATA.with_name("data_keypoints_new") if fresh else DATA         # القديم مايتلمسش غير لما التدريب يخلص
    if fresh:
        shutil.rmtree(data, ignore_errors=True)
    people = {import_file(f, data) for f in files}
    missing = [l for l in labels if l != W.UNKNOWN and not any((data / l).glob("*.npy"))]
    if missing:
        sys.exit("ناقص تسجيلات: " + "، ".join(missing))
    X, y, who, _ = W.load_clips(data, [l for l in labels if (data / l).is_dir()])
    new = np.isin(who, list(people))
    if new.any():
        print("الموديل الحالي على التسجيلات الجديدة:")
        report(keras.models.load_model(OUT / "nateq_words_model.keras"), X[new], y[new], labels, conf)
        _, test = W.block_split(y, who)
        test &= new
        m, _ = W.fit(*W.make_training_set(X[~test], y[~test], labels, SHAPES), len(labels))
        print("بعد التدريب، على آخر تلت من التسجيلات الجديدة (مادخلش التدريب):")
        report(m, X[test], y[test], labels, conf)
    m, _ = W.fit(*W.make_training_set(X, y, labels, SHAPES), len(labels))
    if fresh:
        for lab in labels:
            shutil.rmtree(DATA / lab, ignore_errors=True)
            if (data / lab).is_dir():
                shutil.copytree(data / lab, DATA / lab)
        shutil.rmtree(data)
    m.save(OUT / "nateq_words_model.keras")
    E.export(m, meta)
    E.parity_cases(m, meta)
    print("خلص. جرّب: node tools/test_words.js")


if __name__ == "__main__":
    main([a for a in sys.argv[1:] if a != "--add"], "--add" not in sys.argv)
