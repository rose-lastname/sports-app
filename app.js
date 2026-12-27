const PHASES = [
  { id: 'setup', label: 'Setup', cue: 'Starting stance' },
  { id: 'load', label: 'Load', cue: 'Arm moves back' },
  { id: 'release', label: 'Release', cue: 'Ball leaves hand' },
  { id: 'follow', label: 'Follow-through', cue: 'Finish of motion' }
];

const CHECKS = [
  { id: 'stance', phase: 'SETUP', title: 'Balanced stance', prompt: 'Weight is controlled before the throw.' },
  { id: 'base', phase: 'SETUP', title: 'Stable base', prompt: 'Feet leave room to step toward the target.' },
  { id: 'target', phase: 'SETUP', title: 'Eyes on target', prompt: 'The thrower locates the target before loading.' },
  { id: 'stride', phase: 'LOAD', title: 'Stride direction', prompt: 'Lead foot moves toward the intended target.' },
  { id: 'hips', phase: 'LOAD', title: 'Hip rotation', prompt: 'Hips begin to rotate as the throw develops.' },
  { id: 'arm', phase: 'LOAD', title: 'Arm position', prompt: 'Throwing arm loads without an obvious collapse.' },
  { id: 'sequence', phase: 'RELEASE', title: 'Body sequence', prompt: 'Lower body starts the motion before the arm finishes it.' },
  { id: 'head', phase: 'RELEASE', title: 'Head control', prompt: 'Head stays reasonably steady through release.' },
  { id: 'point', phase: 'RELEASE', title: 'Release point', prompt: 'Ball leaves the hand in a repeatable position.' },
  { id: 'finish', phase: 'FOLLOW-THROUGH', title: 'Full finish', prompt: 'Throwing arm continues naturally after release.' },
  { id: 'balance', phase: 'FOLLOW-THROUGH', title: 'Finish balance', prompt: 'The thrower remains controlled after the ball is gone.' },
  { id: 'alignment', phase: 'FOLLOW-THROUGH', title: 'Target alignment', prompt: 'Body finishes generally toward the target.' }
];

const SOURCES = [
  { id: 'mixkit-42553', kind: 'PRACTICE CLIP · 0:04', title: 'Quarterback training his passes', detail: 'Low angle, medium shot of a night practice throw.', url: 'https://mixkit.co/free-stock-video/quarterback-training-his-passes-42553/' },
  { id: 'mixkit-42552', kind: 'PRACTICE CLIP · 0:04', title: 'Quarterback throwing a pass', detail: 'The quarterback receives the ball and throws from a low camera angle.', url: 'https://mixkit.co/free-stock-video/quarterback-throwing-a-pass-42552/' },
  { id: 'mixkit-42554', kind: 'PRACTICE CLIP · 0:03', title: 'Portrait of a quarterback throwing', detail: 'Tight portrait view of a practice pass.', url: 'https://mixkit.co/free-stock-video/portrait-of-a-quarterback-throwing-the-ball-42554/' },
  { id: 'mixkit-42549', kind: 'PRACTICE CLIP · 0:04', title: 'Quarterback throwing to a receiver', detail: 'Wider view that shows the pass and receiver.', url: 'https://mixkit.co/free-stock-video/quarterback-throwing-the-ball-in-practice-42549/' },
  { id: 'youtube-wentz-goff', kind: 'PRO ATHLETES · MULTI-ANGLE', title: 'Carson Wentz & Jared Goff', detail: 'Throw mechanics breakdown. Side view begins around 2:00.', url: 'https://www.youtube.com/watch?v=wiJzp83WY80&t=120s', pro: true },
  { id: 'youtube-brees', kind: 'PRO ATHLETE · SLOW MOTION', title: 'Drew Brees throwing mechanics', detail: 'Slow motion quarterback throwing demonstration.', url: 'https://www.youtube.com/watch?v=ngel-VlrgAk', pro: true }
];

const $ = (id) => document.getElementById(id);
const video = $('video');
const stage = $('drop-zone');
const canvas = $('angle-canvas');
const ctx = canvas.getContext('2d');
const poseCanvas = $('pose-canvas');
const poseCtx = poseCanvas.getContext('2d');
const state = { file: null, objectUrl: null, phases: {}, ratings: {}, points: [], measuring: false, grid: false, source: null, pose: null, reference: null };
let pendingSource = null;
const storageKey = 'throwlab-review-v1';
let toastTimer;
let poseLandmarker;

function notify(message) {
  const toast = $('toast');
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 2800);
}

function timecode(seconds) {
  if (!Number.isFinite(seconds)) return '00:00.00';
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  return `${String(minutes).padStart(2, '0')}:${rest.toFixed(2).padStart(5, '0')}`;
}

function saveReview() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      cameraAngle: $('angle-select').value,
      throwingHand: $('hand-select').value,
      thrower: $('thrower-name').value,
      phases: state.phases,
      ratings: state.ratings,
      reference: state.reference,
      notes: $('notes').value
    }));
  } catch (_) { /* Local storage may be unavailable. Export still works. */ }
}

function restoreReview() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
    $('angle-select').value = saved.cameraAngle || 'side';
    $('hand-select').value = saved.throwingHand || 'right';
    $('thrower-name').value = saved.thrower || '';
    $('notes').value = saved.notes || '';
    state.phases = saved.phases || {};
    state.ratings = saved.ratings || {};
    state.reference = saved.reference || null;
  } catch (_) { /* Ignore invalid saved data. */ }
}

function renderPhases() {
  $('phase-list').innerHTML = PHASES.map((phase, index) => {
    const marked = state.phases[phase.id];
    return `<div class="phase-item"><span class="phase-index">${String(index + 1).padStart(2, '0')}</span><div class="phase-info"><strong>${phase.label}</strong><small>${phase.cue}</small></div>${Number.isFinite(marked) ? `<button class="phase-jump" data-jump="${phase.id}" title="Jump to ${phase.label}" aria-label="Jump to ${phase.label}">↗</button><span class="phase-time">${timecode(marked)}</span>` : ''}<button class="phase-mark" data-mark="${phase.id}" ${state.file ? '' : 'disabled'}>${Number.isFinite(marked) ? 'Update' : 'Mark'}</button></div>`;
  }).join('');
}

function renderChecks() {
  $('checklist').innerHTML = CHECKS.map(check => {
    const value = state.ratings[check.id];
    return `<article class="check-card"><div class="check-card-head"><span>${check.phase}</span></div><h3>${check.title}</h3><p>${check.prompt}</p><div class="rating"><button type="button" class="good ${value === 'good' ? 'active' : ''}" data-rate="${check.id}" data-value="good" aria-pressed="${value === 'good'}">✓ Looks good</button><button type="button" class="work ${value === 'work' ? 'active' : ''}" data-rate="${check.id}" data-value="work" aria-pressed="${value === 'work'}">↗ Needs work</button></div></article>`;
  }).join('');
  const count = Object.keys(state.ratings).length;
  $('progress-count').textContent = `${count} of ${CHECKS.length}`;
  $('progress-fill').style.width = `${count / CHECKS.length * 100}%`;
}

function renderSources() {
  $('source-list').innerHTML = SOURCES.map(source => `<article class="source-card ${source.pro ? 'pro' : ''}"><div class="source-tag">${source.kind}</div><h3>${source.title}</h3><p>${source.detail}</p><div class="source-actions"><a href="${source.url}" target="_blank" rel="noopener noreferrer">Open video ↗</a><button type="button" data-source="${source.id}">Load local copy</button></div></article>`).join('');
  $('source-panel').querySelector('.subtle-pill').textContent = `${SOURCES.length} VIDEOS`;
}

function renderReference() {
  const ref = state.reference;
  $('reference-summary').textContent = ref ? `Saved: ${ref.title} · elbow ${ref.angle}° at ${timecode(ref.time)}. Compare at a similar throw phase and camera angle.` : 'No reference saved yet. Analyze a pro clip, save its frame, then record yours.';
}

function loadVideo(file) {
  if (!file || (!file.type.startsWith('video/') && !/\.(mp4|mov|webm|m4v)$/i.test(file.name))) {
    notify('Choose an MP4, MOV, or WebM video.');
    return;
  }
  if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
  state.file = file;
  state.source = pendingSource;
  pendingSource = null;
  state.objectUrl = URL.createObjectURL(file);
  state.phases = {};
  state.points = [];
  state.measuring = false;
  state.pose = null;
  $('save-reference-btn').disabled = true;
  video.src = state.objectUrl;
  video.load();
  stage.classList.add('loaded');
  stage.classList.remove('measuring');
  $('angle-btn').setAttribute('aria-pressed', 'false');
  $('video-status').textContent = file.name.length > 27 ? `${file.name.slice(0, 24)}…` : file.name;
  $('tool-hint').textContent = 'Use the timeline to find each phase';
  for (const id of ['play-btn', 'back-btn', 'forward-btn', 'timeline', 'grid-btn', 'angle-btn', 'clear-angle-btn', 'analyze-btn']) $(id).disabled = false;
  renderPhases();
  drawAngle();
  drawPose();
  $('metrics-content').innerHTML = '<p>Pause on a frame and select <strong>Analyze frame</strong>.</p>';
  saveReview();
  notify('Video loaded. Scrub to your first checkpoint.');
}

function syncPlayer() {
  $('current-time').textContent = timecode(video.currentTime);
  $('duration').textContent = timecode(video.duration);
  $('timeline').value = Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.currentTime / video.duration * 1000) : 0;
  $('play-btn').textContent = video.paused ? '▶' : 'Ⅱ';
  $('play-btn').setAttribute('aria-label', video.paused ? 'Play video' : 'Pause video');
  drawPose();
}

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const scale = window.devicePixelRatio || 1;
  canvas.width = Math.round(rect.width * scale);
  canvas.height = Math.round(rect.height * scale);
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  poseCanvas.width = Math.round(rect.width * scale);
  poseCanvas.height = Math.round(rect.height * scale);
  poseCtx.setTransform(scale, 0, 0, scale, 0, 0);
  drawAngle();
  drawPose();
}

function drawPose() {
  const w = poseCanvas.clientWidth, h = poseCanvas.clientHeight;
  poseCtx.clearRect(0, 0, w, h);
  if (!state.pose || Math.abs(video.currentTime - state.pose.time) > 0.05 || !video.videoWidth) return;
  const scale = Math.min(w / video.videoWidth, h / video.videoHeight);
  const imageW = video.videoWidth * scale, imageH = video.videoHeight * scale;
  const left = (w - imageW) / 2, top = (h - imageH) / 2;
  const point = index => { const p = state.pose.landmarks[index]; return p && (p.visibility ?? 1) > 0.35 ? { x: left + p.x * imageW, y: top + p.y * imageH } : null; };
  const segments = [[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28]];
  poseCtx.strokeStyle = '#c8ee79'; poseCtx.lineWidth = 3; poseCtx.lineCap = 'round';
  for (const [a,b] of segments) { const p = point(a), q = point(b); if (!p || !q) continue; poseCtx.beginPath(); poseCtx.moveTo(p.x,p.y); poseCtx.lineTo(q.x,q.y); poseCtx.stroke(); }
  for (const index of [11,12,13,14,15,16,23,24,25,26,27,28]) { const p = point(index); if (!p) continue; poseCtx.beginPath(); poseCtx.arc(p.x,p.y,4,0,Math.PI*2); poseCtx.fillStyle = '#ecffa9'; poseCtx.fill(); }
}

function jointAngle(a, b, c) {
  if (![a,b,c].every(p => p && (p.visibility ?? 1) > 0.5)) return null;
  const u = [a.x-b.x, a.y-b.y], v = [c.x-b.x, c.y-b.y];
  const length = Math.hypot(...u) * Math.hypot(...v);
  return length ? Math.round(Math.acos(Math.max(-1,Math.min(1,(u[0]*v[0]+u[1]*v[1])/length))) * 180 / Math.PI) : null;
}

async function analyzeFrame() {
  if (!state.file || video.readyState < 2) { notify('Wait for the video frame to load.'); return; }
  video.pause();
  const button = $('analyze-btn'); button.disabled = true; button.innerHTML = '✦ <span>Analyzing…</span>';
  $('metrics-content').innerHTML = '<p>Loading pose model and reading this frame…</p>';
  try {
    if (!poseLandmarker) {
      const { FilesetResolver, PoseLandmarker } = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.32/+esm');
      const vision = await FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.32/wasm');
      const options = { baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task', delegate: 'GPU' }, runningMode: 'IMAGE', numPoses: 1 };
      try { poseLandmarker = await PoseLandmarker.createFromOptions(vision, options); }
      catch (_) { options.baseOptions.delegate = 'CPU'; poseLandmarker = await PoseLandmarker.createFromOptions(vision, options); }
    }
    const result = poseLandmarker.detect(video);
    const landmarks = result.landmarks?.[0];
    if (!landmarks) { state.pose = null; drawPose(); $('save-reference-btn').disabled = true; $('metrics-content').innerHTML = '<p>No full-body pose found in this frame. Try a clearer frame with one person visible.</p>'; return; }
    state.pose = { time: video.currentTime, landmarks };
    drawPose();
    const right = $('hand-select').value === 'right';
    const shoulder = landmarks[right ? 12 : 11], elbow = landmarks[right ? 14 : 13], wrist = landmarks[right ? 16 : 15];
    const angle = jointAngle(shoulder, elbow, wrist);
    $('save-reference-btn').disabled = angle == null;
    const visible = [shoulder, elbow, wrist].filter(p => (p.visibility ?? 1) > 0.5).length;
    const difference = angle != null && state.reference ? `<div class="metric-row"><span>Vs saved reference</span><b>${angle - state.reference.angle > 0 ? '+' : ''}${angle - state.reference.angle}°</b></div>` : '';
    $('metrics-content').innerHTML = `<div class="metric-row"><span>Throwing elbow</span><b>${angle == null ? 'Not visible' : angle + '°'}</b></div>${difference}<div class="metric-row"><span>Arm landmarks visible</span><b>${visible}/3</b></div><div class="metric-row"><span>Frame time</span><b>${timecode(video.currentTime)}</b></div><p class="metric-note">2D image estimate. Camera angle and occlusion affect measurements; this is not a form grade.</p>`;
  } catch (error) {
    $('metrics-content').innerHTML = '<p>Pose model could not load. Check your connection and try again. Manual review still works.</p>';
    notify('Pose analysis unavailable right now.');
  } finally { button.disabled = false; button.innerHTML = '✦ <span>Analyze frame</span>'; }
}

function drawAngle() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  ctx.clearRect(0, 0, w, h);
  if (!state.points.length) { $('stage-angle').classList.add('hidden'); return; }
  const p = state.points.map(point => ({ x: point.x * w, y: point.y * h }));
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#c8ee79';
  ctx.shadowColor = '#101419';
  ctx.shadowBlur = 5;
  ctx.beginPath();
  ctx.moveTo(p[0].x, p[0].y);
  if (p[1]) ctx.lineTo(p[1].x, p[1].y);
  if (p[2]) ctx.lineTo(p[2].x, p[2].y);
  ctx.stroke();
  p.forEach(point => {
    ctx.beginPath(); ctx.arc(point.x, point.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#c8ee79'; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = '#101419'; ctx.stroke();
  });
  ctx.shadowBlur = 0;
  if (p.length === 3) {
    const a = Math.atan2(p[0].y - p[1].y, p[0].x - p[1].x);
    const b = Math.atan2(p[2].y - p[1].y, p[2].x - p[1].x);
    const degrees = Math.round(Math.acos(Math.max(-1, Math.min(1, Math.cos(a - b)))) * 180 / Math.PI);
    $('stage-angle').textContent = `${degrees}°`;
    $('stage-angle').classList.remove('hidden');
    $('tool-hint').textContent = 'Click again to start a new measurement';
  } else {
    $('stage-angle').classList.add('hidden');
    $('tool-hint').textContent = `Click ${p.length === 1 ? 'the joint (angle vertex)' : 'the final point'}`;
  }
}

$('choose-video').addEventListener('click', event => { event.stopPropagation(); pendingSource = null; $('file-input').click(); });
stage.addEventListener('click', event => { if (!state.file && event.target !== $('choose-video') && event.target !== $('record-empty-btn')) { pendingSource = null; $('file-input').click(); } });
stage.addEventListener('keydown', event => { if (!state.file && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); pendingSource = null; $('file-input').click(); } });
$('file-input').addEventListener('change', event => { loadVideo(event.target.files[0]); event.target.value = ''; });
for (const name of ['dragenter', 'dragover']) stage.addEventListener(name, event => { event.preventDefault(); stage.classList.add('dragging'); });
for (const name of ['dragleave', 'drop']) stage.addEventListener(name, event => { event.preventDefault(); stage.classList.remove('dragging'); });
stage.addEventListener('drop', event => { pendingSource = null; loadVideo(event.dataTransfer.files[0]); });
$('play-btn').addEventListener('click', () => video.paused ? video.play().catch(() => notify('This video could not be played.')) : video.pause());
$('back-btn').addEventListener('click', () => { video.pause(); video.currentTime = Math.max(0, video.currentTime - 1 / 30); });
$('forward-btn').addEventListener('click', () => { video.pause(); video.currentTime = Math.min(video.duration || 0, video.currentTime + 1 / 30); });
$('timeline').addEventListener('input', event => { video.currentTime = Number(event.target.value) / 1000 * (video.duration || 0); });
for (const name of ['loadedmetadata', 'timeupdate', 'play', 'pause', 'seeked']) video.addEventListener(name, syncPlayer);
video.addEventListener('error', () => notify('The browser could not play this file. Try MP4 or WebM.'));
$('grid-btn').addEventListener('click', () => { state.grid = !state.grid; $('grid-overlay').classList.toggle('visible', state.grid); $('grid-btn').setAttribute('aria-pressed', String(state.grid)); });
$('angle-btn').addEventListener('click', () => { state.measuring = !state.measuring; if (state.measuring) video.pause(); stage.classList.toggle('measuring', state.measuring); $('angle-btn').setAttribute('aria-pressed', String(state.measuring)); $('tool-hint').textContent = state.measuring ? 'Click three points: start, joint, end' : 'Use the timeline to find each phase'; });
$('clear-angle-btn').addEventListener('click', () => { state.points = []; drawAngle(); $('tool-hint').textContent = state.measuring ? 'Click three points: start, joint, end' : 'Use the timeline to find each phase'; });
$('analyze-btn').addEventListener('click', analyzeFrame);
$('save-reference-btn').addEventListener('click', () => {
  if (!state.pose) return;
  const indices = $('hand-select').value === 'right' ? [12,14,16] : [11,13,15];
  const angle = jointAngle(...indices.map(index => state.pose.landmarks[index]));
  if (angle == null) return;
  state.reference = { title: state.source?.title || $('thrower-name').value.trim() || state.file.name, angle, time: state.pose.time, cameraAngle: $('angle-select').value, throwingHand: $('hand-select').value };
  renderReference(); saveReview(); notify('Reference frame saved.');
});
$('source-list').addEventListener('click', event => { const button = event.target.closest('[data-source]'); if (!button) return; pendingSource = SOURCES.find(source => source.id === button.dataset.source) || null; $('file-input').click(); });
canvas.addEventListener('click', event => { if (!state.measuring) return; video.pause(); if (state.points.length === 3) state.points = []; const rect = canvas.getBoundingClientRect(); state.points.push({ x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }); drawAngle(); });
$('phase-list').addEventListener('click', event => { const mark = event.target.closest('[data-mark]'); const jump = event.target.closest('[data-jump]'); if (mark && state.file) { state.phases[mark.dataset.mark] = video.currentTime; renderPhases(); saveReview(); notify('Moment marked.'); } if (jump) { video.currentTime = state.phases[jump.dataset.jump]; video.pause(); } });
$('checklist').addEventListener('click', event => { const button = event.target.closest('[data-rate]'); if (!button) return; const { rate, value } = button.dataset; if (state.ratings[rate] === value) delete state.ratings[rate]; else state.ratings[rate] = value; renderChecks(); saveReview(); });
for (const id of ['angle-select', 'hand-select', 'thrower-name', 'notes']) $(id).addEventListener('input', saveReview);

let cameraStream = null;
let recorder = null;
let recordedChunks = [];
let useRecording = false;

async function openRecorder() {
  $('record-modal').classList.remove('hidden');
  $('record-status').textContent = 'Requesting camera access…';
  $('start-record-btn').disabled = true;
  try {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('Camera recording is unavailable in this browser or page context.');
    cameraStream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    $('camera-preview').srcObject = cameraStream;
    await $('camera-preview').play();
    $('record-status').textContent = 'Place your full body in frame. Side view works best for elbow measurements.';
    $('start-record-btn').disabled = false;
  } catch (error) {
    $('record-status').textContent = error.name === 'NotAllowedError' ? 'Camera access was denied. Allow it in the browser, then try again.' : `${error.message} Try opening the app through localhost or HTTPS.`;
  }
}

function closeRecorder() {
  if (recorder?.state === 'recording') { useRecording = false; recorder.stop(); }
  if (cameraStream) { cameraStream.getTracks().forEach(track => track.stop()); cameraStream = null; }
  $('camera-preview').srcObject = null;
  $('record-modal').classList.add('hidden');
  $('record-status').classList.remove('recording-live');
  $('start-record-btn').disabled = false;
  $('stop-record-btn').disabled = true;
}

function startRecording() {
  if (!cameraStream) return;
  const formats = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/mp4', 'video/webm'];
  const mimeType = formats.find(type => MediaRecorder.isTypeSupported(type));
  try { recorder = new MediaRecorder(cameraStream, mimeType ? { mimeType } : undefined); }
  catch (_) { notify('This browser cannot record video in a supported format.'); return; }
  recordedChunks = [];
  useRecording = true;
  recorder.ondataavailable = event => { if (event.data.size) recordedChunks.push(event.data); };
  recorder.onstop = () => {
    if (useRecording && recordedChunks.length) {
      pendingSource = null;
      const type = recorder.mimeType || 'video/webm';
      const extension = type.includes('mp4') ? 'mp4' : 'webm';
      const file = new File(recordedChunks, `my-throw-${new Date().toISOString().replace(/[:.]/g, '-')}.${extension}`, { type });
      loadVideo(file);
    } else if (useRecording) {
      notify('Recording was too short. Try again.');
    }
    recordedChunks = [];
  };
  recorder.start(250);
  $('record-status').textContent = '● Recording — throw when ready.';
  $('record-status').classList.add('recording-live');
  $('start-record-btn').disabled = true;
  $('stop-record-btn').disabled = false;
}

function finishRecording() {
  if (recorder?.state !== 'recording') return;
  useRecording = true;
  recorder.stop();
  $('record-status').classList.remove('recording-live');
  closeRecorder();
}

$('record-btn').addEventListener('click', openRecorder);
$('record-empty-btn').addEventListener('click', event => { event.stopPropagation(); openRecorder(); });
$('close-record-btn').addEventListener('click', closeRecorder);
$('start-record-btn').addEventListener('click', startRecording);
$('stop-record-btn').addEventListener('click', finishRecording);
$('record-modal').addEventListener('click', event => { if (event.target === $('record-modal')) closeRecorder(); });
$('export-btn').addEventListener('click', () => {
  const report = {
    app: 'ThrowLab', exportedAt: new Date().toISOString(),
    video: state.file ? { name: state.file.name, durationSeconds: Number.isFinite(video.duration) ? video.duration : null } : null,
    cameraAngle: $('angle-select').value, throwingHand: $('hand-select').value, thrower: $('thrower-name').value.trim(),
    source: state.source ? { title: state.source.title, url: state.source.url } : null,
    reference: state.reference,
    phases: PHASES.map(phase => ({ id: phase.id, label: phase.label, timeSeconds: state.phases[phase.id] ?? null })),
    checkpoints: CHECKS.map(check => ({ id: check.id, phase: check.phase, title: check.title, rating: state.ratings[check.id] || 'unreviewed' })),
    notes: $('notes').value.trim(), measurement: state.points.length === 3 ? { degrees: Number.parseInt($('stage-angle').textContent, 10), videoTimeSeconds: video.currentTime, points: state.points } : null,
    poseFrame: state.pose ? { timeSeconds: state.pose.time, throwingElbowDegrees: jointAngle(...($('hand-select').value === 'right' ? [12,14,16] : [11,13,15]).map(index => state.pose.landmarks[index])) } : null
  };
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a'); link.href = url; link.download = `throwlab-review-${new Date().toISOString().slice(0, 10)}.json`; document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify('Review exported as JSON.');
});

restoreReview();
renderPhases();
renderChecks();
renderSources();
renderReference();
new ResizeObserver(resizeCanvas).observe(canvas);
window.addEventListener('beforeunload', () => { if (state.objectUrl) URL.revokeObjectURL(state.objectUrl); });
