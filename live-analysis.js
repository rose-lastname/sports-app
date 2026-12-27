// Live 2D preview uses the same MediaPipe model as uploaded-video analysis.
const liveVideo = $('camera-preview');
const liveCanvas = $('live-pose-canvas');
const liveCtx = liveCanvas.getContext('2d');
const liveBones = [[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28]];
let liveGeneration = 0;
let liveFrameId = null;
let liveFrameKind = null;
let liveStartPromise = Promise.resolve();
let liveLandmarks = null;

function liveJointAngle(a, b, c) {
  if (![a, b, c].every(point => point && (point.visibility ?? 1) > 0.5)) return null;
  const u = [(a.x - b.x) * liveVideo.videoWidth, (a.y - b.y) * liveVideo.videoHeight];
  const v = [(c.x - b.x) * liveVideo.videoWidth, (c.y - b.y) * liveVideo.videoHeight];
  const length = Math.hypot(...u) * Math.hypot(...v);
  return length ? Math.round(Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / length))) * 180 / Math.PI) : null;
}

function drawLivePose() {
  const w = liveCanvas.clientWidth, h = liveCanvas.clientHeight;
  liveCtx.clearRect(0, 0, w, h);
  if (!liveLandmarks || !liveVideo.videoWidth) return;
  const scale = Math.min(w / liveVideo.videoWidth, h / liveVideo.videoHeight);
  const imageW = liveVideo.videoWidth * scale, imageH = liveVideo.videoHeight * scale;
  const left = (w - imageW) / 2, top = (h - imageH) / 2;
  const point = index => {
    const joint = liveLandmarks[index];
    return joint && (joint.visibility ?? 1) > 0.4 ? { x: left + joint.x * imageW, y: top + joint.y * imageH } : null;
  };
  liveCtx.strokeStyle = '#c8ee79'; liveCtx.lineWidth = 3; liveCtx.lineCap = 'round';
  for (const [a, b] of liveBones) {
    const p = point(a), q = point(b);
    if (!p || !q) continue;
    liveCtx.beginPath(); liveCtx.moveTo(p.x, p.y); liveCtx.lineTo(q.x, q.y); liveCtx.stroke();
  }
  for (const index of POSE_JOINTS) {
    const p = point(index);
    if (!p) continue;
    liveCtx.beginPath(); liveCtx.arc(p.x, p.y, 4, 0, Math.PI * 2);
    liveCtx.fillStyle = '#e8ffa9'; liveCtx.fill();
  }
}

function resizeLiveCanvas() {
  const rect = liveCanvas.getBoundingClientRect(), scale = window.devicePixelRatio || 1;
  liveCanvas.width = Math.round(rect.width * scale);
  liveCanvas.height = Math.round(rect.height * scale);
  liveCtx.setTransform(scale, 0, 0, scale, 0, 0);
  drawLivePose();
}

function startLivePose() {
  const generation = ++liveGeneration;
  $('live-pose-status').textContent = 'Loading live joint tracker…';
  liveStartPromise = (async () => {
    try {
      if (!liveVideo.requestVideoFrameCallback) throw new Error('Live frame callbacks are unavailable in this browser');
      const model = await setPoseMode('VIDEO');
      if (generation !== liveGeneration || !cameraStream) return;
      resizeLiveCanvas();
      let lastAnalyzed = -Infinity;
      const onFrame = (now) => {
        liveFrameId = null;
        if (generation !== liveGeneration || !cameraStream) return;
        if (now - lastAnalyzed >= 65 && liveVideo.readyState >= 2) {
          lastAnalyzed = now;
          try {
            poseTimestampMs = Math.max(poseTimestampMs + 1, Math.round(now));
            liveLandmarks = model.detectForVideo(liveVideo, poseTimestampMs).landmarks?.[0] || null;
            const arm = $('hand-select').value === 'right' ? [12, 14, 16] : [11, 13, 15];
            const angle = liveLandmarks ? liveJointAngle(...arm.map(index => liveLandmarks[index])) : null;
            $('live-elbow').textContent = angle == null ? 'Elbow —' : `Elbow ${angle}°`;
            $('live-elbow').classList.toggle('hidden', angle == null);
            $('live-pose-status').textContent = liveLandmarks ? `Live 2D joint tracking · ${angle == null ? 'elbow not clear' : `elbow ${angle}°`}` : 'Live tracker: keep your full body visible in the frame.';
            drawLivePose();
          } catch (_) {
            $('live-pose-status').textContent = 'Live joint tracking paused; recording still works.';
            return;
          }
        }
        liveFrameKind = 'video';
        liveFrameId = liveVideo.requestVideoFrameCallback(onFrame);
      };
      liveFrameKind = 'video';
      liveFrameId = liveVideo.requestVideoFrameCallback(onFrame);
    } catch (error) {
      if (generation === liveGeneration) $('live-pose-status').textContent = `Live tracking unavailable: ${error.message}. Recording still works.`;
    }
  })();
  return liveStartPromise;
}

async function stopLivePose() {
  liveGeneration++;
  if (liveFrameId != null && liveFrameKind === 'video') liveVideo.cancelVideoFrameCallback(liveFrameId);
  liveFrameId = null;
  liveLandmarks = null;
  drawLivePose();
  $('live-elbow').classList.add('hidden');
  $('live-pose-status').textContent = 'Live joint tracking starts with the camera.';
  await liveStartPromise;
  if (poseLandmarker) try { await setPoseMode('IMAGE'); } catch (_) { /* Retry on the next analysis. */ }
}

new ResizeObserver(resizeLiveCanvas).observe(liveCanvas);
