# Words Model (`nateq_words_model.keras`)

Dynamic Arabic Sign Language word-level recognition model (`Conv1D + BiLSTM`) trained with `tools/nateq_words_training.ipynb`.

## Files
- `nateq_words_model.keras` — Trained Keras model (30 frames × 195 normalized Holistic features per sample)
- `labels.json` — Class order, Arabic label mapping, and extraction settings

## Currently Trained Classes (from `labels.json`)
- `ahlan` → أهلا
- `idle` → (no sign / neutral)
- `esmi` → اسمي
- `b5er` → بخير

## Training Data & Notebook
- Notebook: `tools/nateq_words_training.ipynb`
- Keypoint sequences: `tools/data_keypoints/` (`ahlan`, `b5er`, `esmi`, `idle`, and `mama` — 30 `.npy` sequences each)
  - Note: `mama` keypoints are recorded and included in `tools/data_keypoints/mama/` for retraining, though not included in the currently saved `labels.json`.

## Feature Format
Each frame has `195` features:
- Upper-body Pose (`POSE_INDICES = 0..22`): `23 × 3 = 69`
- Left Hand: `21 × 3 = 63`
- Right Hand: `21 × 3 = 63`

All coordinates are centered at the midpoint between shoulders (landmarks 11 & 12) and scaled by shoulder distance.
