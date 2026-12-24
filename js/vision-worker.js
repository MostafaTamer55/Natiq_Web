/*
 * vision-worker.js - MediaPipe (نقط الإيدين + الجسم) في thread لوحده، عشان الصفحة ماتعلقش مهما كان الجهاز بطيء.
 *  - شغال على المعالج (CPU) مش كارت الشاشة: كارت الشاشة بيرسم المتصفح والكاميرا، ولما كان MediaPipe عليه كمان كان كروم بيعلق.
 *  - الجسم من PoseLandmarker lite بدل Holistic: نفس نقط الإيدين بالظبط، من غير حساب الوش اللي مش بنستخدمه.
 * الكود بيتشغل من Blob، فالصفحة تفضل شغالة لو اتفتحت بدبل كليك (file://).
 *
 * رسايل: {load:'hands'|'pose'} -> {loaded} أو {failed, error}   |   {frame: ImageBitmap, t} -> {hands, pose, ms}
 */
(function () {
  'use strict';
  function code() {
    const V = '0.10.21', CDNS = [`https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${V}`, `https://unpkg.com/@mediapipe/tasks-vision@${V}`];
    const STORE = 'https://storage.googleapis.com/mediapipe-models/';
    const POSE_EVERY = 90;                            // مللي ثانية: الكلمات بيكفيها 10 مرات في الثانية
    let lib = null, hand = null, pose = null, lastPose = -1e9;
    async function vision() {
      if (lib) return lib;
      let err = null;
      for (const c of CDNS) {                         // لو CDN واحد مقفول جرّب التاني
        try { const m = await import(c + '/vision_bundle.mjs'); lib = { m, files: await m.FilesetResolver.forVisionTasks(c + '/wasm') }; return lib; } catch (e) { err = e; }
      }
      throw err;
    }
    async function load(what) {
      const { m, files } = await vision(), base = p => ({ baseOptions: { modelAssetPath: STORE + p, delegate: 'CPU' }, runningMode: 'VIDEO' });
      if (what === 'hands') hand = hand || await m.HandLandmarker.createFromOptions(files, Object.assign(base('hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'),
        { numHands: 2, minHandDetectionConfidence: 0.4, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5 }));
      else pose = pose || await m.PoseLandmarker.createFromOptions(files, base('pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'));
    }
    const xy = l => l.map(p => [p.x, p.y]);
    self.onmessage = async e => {
      const d = e.data;
      if (d.load) {
        try { await load(d.load); self.postMessage({ loaded: d.load }); }
        catch (x) { self.postMessage({ failed: d.load, error: String(x && x.message || x) }); }
        return;
      }
      const t0 = performance.now(), out = { hands: [], pose: undefined, ms: 0, t: d.t };   // pose: undefined = ماتحسبش المرة دي، null = مفيش حد
      try {
        if (hand) out.hands = hand.detectForVideo(d.frame, d.t).landmarks.map(xy);
        if (pose && d.words && d.t - lastPose >= POSE_EVERY) { lastPose = d.t; const r = pose.detectForVideo(d.frame, d.t).landmarks; out.pose = r[0] ? xy(r[0]) : null; }
      } catch (x) { out.error = String(x && x.message || x); }
      d.frame.close(); out.ms = performance.now() - t0;
      self.postMessage(out);
    };
  }

  /** بيرجع { load(what) -> Promise, detect(bitmap, t, words), busy } و onresult(out) بتتنادى مع كل فريم */
  window.NatiqVision = function (onresult) {
    const url = URL.createObjectURL(new Blob([`(${code})()`], { type: 'text/javascript' }));
    const w = new Worker(url), wait = {};
    const api = {
      busy: false, last: 0,
      load: what => new Promise((ok, no) => { wait[what] = { ok, no }; w.postMessage({ load: what }); }),
      detect(frame, t, words) { api.busy = true; w.postMessage({ frame, t, words }, [frame]); },
    };
    w.onmessage = e => {
      const d = e.data;
      if (d.loaded) wait[d.loaded].ok();
      else if (d.failed) wait[d.failed].no(new Error(d.error));
      else { api.busy = false; onresult(d); }
    };
    w.onerror = e => { for (const k in wait) wait[k].no(new Error(e.message || 'worker')); };
    return api;
  };
})();
