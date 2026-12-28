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
const state = { file: null, objectUrl: null, phases: {}, phaseResults: {}, ratings: {}, points: [], measuring: false, grid: false, source: null, pose: null, reference: null };
const WORKSPACE_TABS = { review: 'review-panel', motion: 'motion-panel', cue: 'cue-panel', practice: 'practice-panel', fencing: 'fencing-panel', videos: 'source-panel', examples: 'examples-panel', notes: 'notes-panel' };
let pendingSource = null;
const storageKey = 'throwlab-review-v1';
let toastTimer;
let poseLandmarker;
let poseLandmarkerPromise;
let analysisRun = 0;
let analysisBusy = false;
let poseMode = 'IMAGE';
let poseModeQueue = Promise.resolve();

function notify(message) {
  const toast = $('toast');
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 2800);
}

function activateWorkspaceTab(name, focusTab = false) {
  if (!Object.hasOwn(WORKSPACE_TABS, name)) return;
  for (const [tab, panel] of Object.entries(WORKSPACE_TABS)) {
    const selected = tab === name;
    $(panel).hidden = !selected;
    $(`tab-${tab}`).setAttribute('aria-selected', String(selected));
    $(`tab-${tab}`).tabIndex = selected ? 0 : -1;
  }
  $('workspace-grid').classList.toggle('wide-video', name !== 'review');
  $('workspace-grid').classList.toggle('practice-mode', name === 'practice');
  $('workspace-grid').classList.toggle('review-mode',name==='review');
  for (const link of document.querySelectorAll('.side-nav a')) {
    const target = link.getAttribute('href');
    const belongs = name === 'review' ? target === '#review' : `#${WORKSPACE_TABS[name]}` === target;
    link.classList.toggle('active', belongs);
  }
  if (focusTab) $(`tab-${name}`).focus();
  document.dispatchEvent(new CustomEvent('throwlab:tab-changed', { detail: { name } }));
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
      events: state.events || {},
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
    state.events = saved.events || {};
    state.ratings = saved.ratings || {};
    state.reference = saved.reference || null;
  } catch (_) { /* Ignore invalid saved data. */ }
}

function renderPhases() {
  $('phase-list').innerHTML = PHASES.map((phase, index) => {
    const marked = state.phases[phase.id];
    return `<div class="phase-item"><span class="phase-index">${String(index + 1).padStart(2, '0')}</span><div class="phase-info"><strong>${phase.label}</strong><small>${phase.cue}</small></div>${Number.isFinite(marked) ? `<button class="phase-jump" data-jump="${phase.id}" title="Jump to ${phase.label}" aria-label="Jump to ${phase.label}">↗</button><span class="phase-time">${timecode(marked)}</span>` : ''}<button class="phase-mark" data-mark="${phase.id}" ${state.file && !analysisBusy ? '' : 'disabled'}>${Number.isFinite(marked) ? 'Update' : 'Mark'}</button></div>`;
  }).join('');
  $('analyze-throw-btn').disabled = !state.file || analysisBusy || !PHASES.some(phase => Number.isFinite(state.phases[phase.id]));
}

function renderThrowAnalysis() {
  const results = PHASES.filter(phase => state.phaseResults[phase.id]).map(phase => ({ phase, result: state.phaseResults[phase.id] }));
  $('throw-analysis-results').innerHTML = results.map(({ phase, result }) => `<button class="analysis-result" type="button" data-inspect="${phase.id}" aria-label="View ${phase.label} at ${timecode(result.time)}"><img src="${result.thumbnail}" alt="${phase.label} frame" /><span class="analysis-result-copy"><strong>${phase.label}</strong><small>${timecode(result.time)} · ${result.found ? `${result.visible}/3 arm joints visible` : 'No pose found'}</small><b>${result.angle == null ? 'Angle unavailable' : result.angle + '° elbow'}</b></span><span class="analysis-result-arrow">↗</span></button>`).join('');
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
  if (typeof snapshotActiveTrial === 'function') snapshotActiveTrial();
  resetMotionAnalysis();
  if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
  state.file = file;
  state.practiceDuration = null;
  activateWorkspaceTab('review');
  state.source = pendingSource;
  pendingSource = null;
  state.objectUrl = URL.createObjectURL(file);
  state.phases = {};
  state.events = {};
  state.phaseResults = {};
  analysisRun++;
  state.points = [];
  state.measuring = false;
  state.pose = null;
  $('save-reference-btn').disabled = true;
  video.src = state.objectUrl;
  video.load();
  video.defaultPlaybackRate = Number($('playback-speed').value);
  video.playbackRate = video.defaultPlaybackRate;
  stage.classList.add('loaded');
  stage.classList.remove('measuring');
  $('angle-btn').setAttribute('aria-pressed', 'false');
  $('video-status').textContent = file.name.length > 27 ? `${file.name.slice(0, 24)}…` : file.name;
  $('tool-hint').textContent = 'Use the timeline to find each phase';
  for (const id of ['play-btn', 'back-btn', 'forward-btn', 'back-five-btn', 'forward-five-btn', 'timeline', 'grid-btn', 'angle-btn', 'clear-angle-btn', 'analyze-btn', 'remove-video-btn']) $(id).disabled = false;
  $('scan-video-btn').disabled = false;
  $('playback-speed').disabled = false;
  renderPhases();
  renderThrowAnalysis();
  $('throw-analysis-status').textContent = 'Mark at least one moment, then analyze it.';
  drawAngle();
  drawPose();
  $('metrics-content').innerHTML = '<p>Pause on a frame and select <strong>Analyze frame</strong>.</p>';
  saveReview();
  notify('Video loaded. Scrub to your first checkpoint.');
  document.dispatchEvent(new CustomEvent('throwlab:video-loaded', { detail: { file, source: state.source } }));
}

function removeVideo() {
  if (!state.file) return;
  if (typeof forgetActiveTrial === 'function') forgetActiveTrial();
  resetMotionAnalysis();
  analysisRun++;
  video.pause();
  video.removeAttribute('src');
  video.load();
  if (state.objectUrl) URL.revokeObjectURL(state.objectUrl);
  state.file = null;
  state.objectUrl = null;
  state.source = null;
  state.phases = {};
  state.events = {};
  state.phaseResults = {};
  state.points = [];
  state.pose = null;
  state.measuring = false;
  state.grid = false;
  pendingSource = null;
  $('file-input').value = '';
  stage.classList.remove('loaded', 'measuring', 'dragging');
  $('grid-overlay').classList.remove('visible');
  $('grid-btn').setAttribute('aria-pressed', 'false');
  $('angle-btn').setAttribute('aria-pressed', 'false');
  $('video-status').textContent = 'NO VIDEO LOADED';
  $('tool-hint').textContent = 'Upload a clip to begin';
  for (const id of ['play-btn', 'back-btn', 'forward-btn', 'back-five-btn', 'forward-five-btn', 'timeline', 'grid-btn', 'angle-btn', 'clear-angle-btn', 'analyze-btn', 'remove-video-btn', 'save-reference-btn']) $(id).disabled = true;
  $('playback-speed').disabled = true;
  $('current-time').textContent = '00:00.00';
  $('duration').textContent = '00:00.00';
  $('timeline').value = 0;
  $('metrics-content').innerHTML = '<p>Pause on a loaded clip and select <strong>Analyze frame</strong> to detect body landmarks and measure the throwing elbow.</p>';
  $('throw-analysis-status').textContent = 'Load or record a throw, mark at least one moment, then analyze it.';
  renderPhases();
  renderThrowAnalysis();
  drawAngle();
  drawPose();
  saveReview();
  updateFencingButtons();
  notify('Video removed from the app. Your original file is untouched.');
  document.dispatchEvent(new Event('throwlab:video-removed'));
}

function knownVideoDuration(){return Number.isFinite(video.duration)&&video.duration>0?video.duration:Number(state.source?.duration||state.practiceDuration)||0;}
function syncPlayer() {
  $('current-time').textContent = timecode(video.currentTime);
  $('duration').textContent = timecode(knownVideoDuration());
  $('timeline').value = knownVideoDuration() > 0 ? Math.round(video.currentTime / knownVideoDuration() * 1000) : 0;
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
  if (typeof drawWristTrail === 'function') drawWristTrail(poseCtx, w, h);
  if (typeof drawReferenceGhost === 'function') drawReferenceGhost(poseCtx, w, h);
  if (!state.pose || Math.abs(video.currentTime - state.pose.time) > 0.05 || !video.videoWidth) return;
  const scale = Math.min(w / video.videoWidth, h / video.videoHeight);
  const imageW = video.videoWidth * scale, imageH = video.videoHeight * scale;
  const left = (w - imageW) / 2, top = (h - imageH) / 2;
  const dimConfidence = $('overlay-confidence').checked;
  const point = index => { const p = state.pose.landmarks[index]; return p && (p.visibility ?? 1) > (dimConfidence ? 0.1 : 0.5) ? { x: left + p.x * imageW, y: top + p.y * imageH, confidence: p.visibility ?? 1 } : null; };
  const segments = [[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28]];
  poseCtx.strokeStyle = '#f3e4aa'; poseCtx.lineWidth = 3; poseCtx.lineCap = 'round';
  if ($('overlay-bones').checked) for (const [a,b] of segments) { const p = point(a), q = point(b); if (!p || !q) continue; poseCtx.globalAlpha = dimConfidence ? Math.max(0.2, Math.min(p.confidence, q.confidence)) : 1; poseCtx.beginPath(); poseCtx.moveTo(p.x,p.y); poseCtx.lineTo(q.x,q.y); poseCtx.stroke(); }
  if ($('overlay-joints').checked) for (const index of [11,12,13,14,15,16,23,24,25,26,27,28]) { const p = point(index); if (!p) continue; poseCtx.globalAlpha = dimConfidence ? Math.max(0.2, p.confidence) : 1; poseCtx.beginPath(); poseCtx.arc(p.x,p.y,4,0,Math.PI*2); poseCtx.fillStyle = '#fff2c7'; poseCtx.fill(); }
  poseCtx.globalAlpha = 1;
  const arm = $('hand-select').value === 'right' ? [12,14,16] : [11,13,15];
  const elbow = point(arm[1]);
  const angle = armMetrics(state.pose.landmarks).angle;
  if (elbow && angle != null && ($('overlay-bones').checked || $('overlay-joints').checked)) {
    const label = `${angle}° elbow`;
    poseCtx.font = '700 12px Arial, sans-serif';
    const labelWidth = poseCtx.measureText(label).width + 16;
    const x = Math.min(Math.max(elbow.x + 10, 5), Math.max(5, w - labelWidth - 5));
    const y = Math.min(Math.max(elbow.y - 30, 5), Math.max(5, h - 26));
    poseCtx.fillStyle = '#111b15e8'; poseCtx.fillRect(x, y, labelWidth, 23);
    poseCtx.fillStyle = '#fff0b7'; poseCtx.fillText(label, x + 8, y + 16);
  }
}

function jointAngle(a, b, c) {
  if (![a,b,c].every(p => p && (p.visibility ?? 1) > 0.5)) return null;
  const u = [(a.x-b.x)*video.videoWidth, (a.y-b.y)*video.videoHeight], v = [(c.x-b.x)*video.videoWidth, (c.y-b.y)*video.videoHeight];
  const length = Math.hypot(...u) * Math.hypot(...v);
  return length ? Math.round(Math.acos(Math.max(-1,Math.min(1,(u[0]*v[0]+u[1]*v[1])/length))) * 180 / Math.PI) : null;
}

async function getPoseLandmarker() {
  if (poseLandmarker) return poseLandmarker;
  if (!poseLandmarkerPromise) {
    poseLandmarkerPromise = (async () => {
      const { FilesetResolver, PoseLandmarker } = await import('./vision_bundle.mjs');
      const vision = await FilesetResolver.forVisionTasks(new URL('./wasm', document.baseURI).href);
      const options = { baseOptions: { modelAssetPath: new URL('./models/pose_landmarker_lite.task', document.baseURI).href, delegate: 'GPU' }, runningMode: 'IMAGE', numPoses: 1 };
      try { poseLandmarker = await PoseLandmarker.createFromOptions(vision, options); }
      catch (_) { options.baseOptions.delegate = 'CPU'; poseLandmarker = await PoseLandmarker.createFromOptions(vision, options); }
      return poseLandmarker;
    })().catch(error => { poseLandmarkerPromise = null; throw error; });
  }
  return poseLandmarkerPromise;
}

async function setPoseMode(mode) {
  const model = await getPoseLandmarker();
  poseModeQueue = poseModeQueue.catch(() => {}).then(async () => {
    if (poseMode !== mode) { await model.setOptions({ runningMode: mode }); poseMode = mode; }
  });
  await poseModeQueue;
  return model;
}

function armMetrics(landmarks) {
  if (!landmarks) return { angle: null, visible: 0 };
  const indices = $('hand-select').value === 'right' ? [12, 14, 16] : [11, 13, 15];
  const arm = indices.map(index => landmarks[index]);
  return { angle: jointAngle(...arm), visible: arm.filter(point => point && (point.visibility ?? 1) > 0.5).length };
}

function showPoseMetrics(landmarks, time) {
  if (!landmarks) {
    $('save-reference-btn').disabled = true;
    $('metrics-content').innerHTML = '<p>No pose found in this frame. Try a clearer view with one person visible.</p>';
    return;
  }
  const { angle, visible } = armMetrics(landmarks);
  $('save-reference-btn').disabled = angle == null;
  const difference = angle != null && state.reference ? `<div class="metric-row"><span>Vs saved reference</span><b>${angle - state.reference.angle > 0 ? '+' : ''}${angle - state.reference.angle}°</b></div>` : '';
  $('metrics-content').innerHTML = `<div class="metric-row"><span>Throwing elbow</span><b>${angle == null ? 'Not visible' : angle + '°'}</b></div>${difference}<div class="metric-row"><span>Arm landmarks visible</span><b>${visible}/3</b></div><div class="metric-row"><span>Frame time</span><b>${timecode(time)}</b></div><p class="metric-note">2D image estimate. Camera angle and occlusion affect measurements; this is not a form grade.</p>`;
}

async function analyzeFrame() {
  if (analysisBusy) { notify('Finish the current scan first.'); return; }
  if (!state.file || video.readyState < 2) { notify('Wait for the video frame to load.'); return; }
  analysisBusy = true;
  video.pause();
  const run = analysisRun;
  const button = $('analyze-btn'); button.disabled = true; button.innerHTML = '✦ <span>Analyzing…</span>';
  $('metrics-content').innerHTML = '<p>Loading pose model and reading this frame…</p>';
  try {
    const model = await setPoseMode('IMAGE');
    if (run !== analysisRun) return;
    const landmarks = model.detect(video).landmarks?.[0] || null;
    state.pose = landmarks ? { time: video.currentTime, landmarks } : null;
    drawPose();
    showPoseMetrics(landmarks, video.currentTime);
  } catch (_) {
    if (run !== analysisRun) return;
    $('metrics-content').innerHTML = '<p>Pose model could not load. Check your connection and try again. Manual review still works.</p>';
    notify('Pose analysis unavailable right now.');
  } finally { analysisBusy = false; button.disabled = !state.file; button.innerHTML = '✦ <span>Analyze frame</span>'; renderPhases(); }
}

function frameThumbnail(landmarks) {
  const thumb = document.createElement('canvas');
  thumb.width = 240; thumb.height = 135;
  const context = thumb.getContext('2d');
  context.fillStyle = '#111719'; context.fillRect(0, 0, thumb.width, thumb.height);
  const scale = Math.min(thumb.width / video.videoWidth, thumb.height / video.videoHeight);
  const width = video.videoWidth * scale, height = video.videoHeight * scale;
  const left = (thumb.width - width) / 2, top = (thumb.height - height) / 2;
  context.drawImage(video, left, top, width, height);
  if (landmarks) {
    const indices = $('hand-select').value === 'right' ? [12, 14, 16] : [11, 13, 15];
    const points = indices.map(index => landmarks[index]).filter(point => point && (point.visibility ?? 1) > 0.35);
    if (points.length === 3) {
      context.beginPath();
      points.forEach((point, index) => index ? context.lineTo(left + point.x * width, top + point.y * height) : context.moveTo(left + point.x * width, top + point.y * height));
      context.strokeStyle = '#c8ee79'; context.lineWidth = 3; context.stroke();
      points.forEach(point => { context.beginPath(); context.arc(left + point.x * width, top + point.y * height, 4, 0, Math.PI * 2); context.fillStyle = '#ecffa9'; context.fill(); });
    }
  }
  return thumb.toDataURL('image/jpeg', 0.72);
}

function seekToFrame(time) {
  return new Promise((resolve, reject) => {
    const target = Math.max(0, Math.min(time, Math.max(0, knownVideoDuration() - 0.001)));
    if (!video.seeking && Math.abs(video.currentTime - target) < 0.002 && video.readyState >= 2) { resolve(); return; }
    const cleanup = () => { clearTimeout(timeout); video.removeEventListener('seeked', done); video.removeEventListener('error', failed); };
    const done = () => { cleanup(); resolve(); };
    const failed = () => { cleanup(); reject(new Error('Video seek failed.')); };
    const timeout = setTimeout(failed, 6000);
    video.addEventListener('seeked', done);
    video.addEventListener('error', failed);
    video.currentTime = target;
  });
}

async function inspectPhase(id) {
  const result = state.phaseResults[id];
  if (!result || !state.file) return;
  video.pause();
  try {
    await seekToFrame(result.time);
    state.pose = result.landmarks ? { time: video.currentTime, landmarks: result.landmarks } : null;
    drawPose();
    showPoseMetrics(result.landmarks, video.currentTime);
    $('throw-analysis-status').textContent = `${PHASES.find(phase => phase.id === id).label}: ${result.angle == null ? 'elbow angle unavailable' : result.angle + '° throwing elbow'} at ${timecode(result.time)}.`;
  } catch (_) { notify('Could not jump to that moment.'); }
}

async function analyzeThrow() {
  if (analysisBusy) { notify('Finish the current scan first.'); return; }
  const marked = PHASES.filter(phase => Number.isFinite(state.phases[phase.id]));
  if (!state.file || !marked.length || video.readyState < 2) { notify('Load a video and mark a moment first.'); return; }
  analysisBusy = true;
  const run = analysisRun;
  video.pause();
  const button = $('analyze-throw-btn');
  button.disabled = true; button.textContent = '✦ Analyzing…';
  for (const id of ['play-btn', 'back-btn', 'forward-btn', 'back-five-btn', 'forward-five-btn', 'timeline', 'analyze-btn']) $(id).disabled = true;
  try {
    $('throw-analysis-status').textContent = 'Loading pose model…';
    const model = await setPoseMode('IMAGE');
    if (run !== analysisRun) return;
    state.phaseResults = {};
    for (const [index, phase] of marked.entries()) {
      $('throw-analysis-status').textContent = `Analyzing ${phase.label} (${index + 1}/${marked.length})…`;
      await seekToFrame(state.phases[phase.id]);
      if (run !== analysisRun) return;
      const landmarks = model.detect(video).landmarks?.[0] || null;
      const metrics = armMetrics(landmarks);
      state.phaseResults[phase.id] = { time: video.currentTime, landmarks, thumbnail: frameThumbnail(landmarks), found: Boolean(landmarks), ...metrics };
      renderThrowAnalysis();
    }
    $('throw-analysis-status').textContent = `Analyzed ${marked.length} marked moment${marked.length === 1 ? '' : 's'}. Tap a result to inspect its pose overlay.`;
    await inspectPhase(state.phaseResults.release ? 'release' : marked[0].id);
  } catch (_) {
    if (run !== analysisRun) return;
    $('throw-analysis-status').textContent = 'Analysis stopped. Check the video and connection, then try again.';
    notify('Could not analyze the marked moments.');
  } finally {
    analysisBusy = false;
    button.textContent = '✦ Analyze marked moments';
    if (run === analysisRun) {
      renderPhases();
      for (const id of ['play-btn', 'back-btn', 'forward-btn', 'back-five-btn', 'forward-five-btn', 'timeline', 'analyze-btn']) $(id).disabled = false;
    }
  }
}

function drawAngle() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  ctx.clearRect(0, 0, w, h);
  if (!state.points.length) { $('stage-angle').classList.add('hidden'); return; }
  const p = state.points.map(point => ({ x: point.x * w, y: point.y * h }));
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#f4e8bb';
  ctx.shadowColor = '#101419';
  ctx.shadowBlur = 5;
  ctx.beginPath();
  ctx.moveTo(p[0].x, p[0].y);
  if (p[1]) ctx.lineTo(p[1].x, p[1].y);
  if (p[2]) ctx.lineTo(p[2].x, p[2].y);
  ctx.stroke();
  p.forEach(point => {
    ctx.beginPath(); ctx.arc(point.x, point.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#f4e8bb'; ctx.fill();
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
$('back-btn').addEventListener('click', () => stepVideoFrames(-1));
$('forward-btn').addEventListener('click', () => stepVideoFrames(1));
$('timeline').addEventListener('input', event => { video.currentTime = Number(event.target.value) / 1000 * knownVideoDuration(); });
for (const name of ['loadedmetadata', 'timeupdate', 'play', 'pause', 'seeked']) video.addEventListener(name, syncPlayer);
$('playback-speed').addEventListener('change', () => {
  const rate = Number($('playback-speed').value);
  if (![0.25, 0.5, 0.75, 1, 1.5].includes(rate)) return;
  video.defaultPlaybackRate = rate;
  if (!analysisBusy) video.playbackRate = rate;
});
video.addEventListener('error', () => notify('The browser could not play this file. Try MP4 or WebM.'));
$('grid-btn').addEventListener('click', () => { state.grid = !state.grid; $('grid-overlay').classList.toggle('visible', state.grid); $('grid-btn').setAttribute('aria-pressed', String(state.grid)); });
$('angle-btn').addEventListener('click', () => { state.measuring = !state.measuring; if (state.measuring) video.pause(); stage.classList.toggle('measuring', state.measuring); $('angle-btn').setAttribute('aria-pressed', String(state.measuring)); $('tool-hint').textContent = state.measuring ? 'Click three points: start, joint, end' : 'Use the timeline to find each phase'; });
$('clear-angle-btn').addEventListener('click', () => { state.points = []; drawAngle(); $('tool-hint').textContent = state.measuring ? 'Click three points: start, joint, end' : 'Use the timeline to find each phase'; });
$('analyze-btn').addEventListener('click', analyzeFrame);
$('remove-video-btn').addEventListener('click', removeVideo);
$('analyze-throw-btn').addEventListener('click', analyzeThrow);
$('throw-analysis-results').addEventListener('click', event => { const result = event.target.closest('[data-inspect]'); if (result) inspectPhase(result.dataset.inspect); });
$('save-reference-btn').addEventListener('click', () => {
  if (!state.pose) return;
  const indices = $('hand-select').value === 'right' ? [12,14,16] : [11,13,15];
  const angle = jointAngle(...indices.map(index => state.pose.landmarks[index]));
  if (angle == null) return;
  state.reference = { title: state.source?.title || $('thrower-name').value.trim() || state.file.name, angle, time: state.pose.time, cameraAngle: $('angle-select').value, throwingHand: $('hand-select').value, landmarks: state.pose.landmarks.map(point => point && ({ x: point.x, y: point.y, visibility: point.visibility ?? 1 })) };
  renderReference(); saveReview(); notify('Reference frame saved.');
  if (typeof updateReferenceToggle === 'function') updateReferenceToggle();
});
$('source-list').addEventListener('click', event => { const button = event.target.closest('[data-source]'); if (!button) return; pendingSource = SOURCES.find(source => source.id === button.dataset.source) || null; $('file-input').click(); });
canvas.addEventListener('click', event => { if (!state.measuring) return; video.pause(); if (state.points.length === 3) state.points = []; const rect = canvas.getBoundingClientRect(); state.points.push({ x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }); drawAngle(); });
$('phase-list').addEventListener('click', event => { const mark = event.target.closest('[data-mark]'); const jump = event.target.closest('[data-jump]'); if (mark && state.file) { state.phases[mark.dataset.mark] = video.currentTime; delete state.phaseResults[mark.dataset.mark]; renderPhases(); renderThrowAnalysis(); saveReview(); notify('Moment marked.'); } if (jump) { video.currentTime = state.phases[jump.dataset.jump]; video.pause(); } });
$('checklist').addEventListener('click', event => { const button = event.target.closest('[data-rate]'); if (!button) return; const { rate, value } = button.dataset; if (state.ratings[rate] === value) delete state.ratings[rate]; else state.ratings[rate] = value; renderChecks(); saveReview(); });
for (const id of ['angle-select', 'hand-select', 'thrower-name', 'notes']) $(id).addEventListener('input', saveReview);
$('hand-select').addEventListener('change', () => { state.phaseResults = {}; renderThrowAnalysis(); $('throw-analysis-status').textContent = 'Throwing hand changed. Analyze marked moments again.'; if (state.pose) showPoseMetrics(state.pose.landmarks, state.pose.time); refreshMotionMeasurements(); });

let cameraStream = null;
let cameraFacing = 'user';
let recorder = null;
let recordedChunks = [];
let useRecording = false;
let recordingStartedAt=0;
let cameraOpenId = 0;

async function openRecorder() {
  if (analysisBusy) { notify('Finish the current analysis or camera preview first.'); return; }
  const openId = ++cameraOpenId;
  analysisBusy = true;
  renderPhases();
  $('record-modal').classList.remove('hidden');
  $('record-status').textContent = 'Requesting camera access…';
  $('start-record-btn').disabled = true;
  try {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('Camera recording is unavailable in this browser or page context.');
    const stream = await requestFacingCamera(cameraFacing,1280,720);
    if (openId !== cameraOpenId) { stream.getTracks().forEach(track => track.stop()); return; }
    cameraStream = stream;
    configureCameraZoom(stream, "record");
    $('camera-preview').srcObject = cameraStream;
    await $('camera-preview').play();
    $('record-status').textContent = 'Place your full body in frame. Side view works best for elbow measurements.';
    $('start-record-btn').disabled = false;
    startLivePose();
  } catch (error) {
    if (openId !== cameraOpenId) return;
    $('record-status').textContent = error.name === 'NotAllowedError' ? 'Camera access was denied. Allow it in the browser, then try again.' : `${error.message} Try opening the app through localhost or HTTPS.`;
    analysisBusy = false;
    renderPhases();
  }
}

function closeRecorder() {
  cameraOpenId++;
  if (recorder?.state === 'recording') { useRecording = false; recorder.stop(); }
  if (cameraStream) { cameraStream.getTracks().forEach(track => track.stop()); cameraStream = null; }
  $('camera-preview').srcObject = null;
  $('record-modal').classList.add('hidden');
  $('flip-record-camera').disabled = false;
  $('record-status').classList.remove('recording-live');
  $('start-record-btn').disabled = false;
  $('stop-record-btn').disabled = true;
  stopLivePose().finally(() => { analysisBusy = false; renderPhases(); });
}

function startRecording() {
  if (!cameraStream) return;
  const formats = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/mp4', 'video/webm'];
  const mimeType = formats.find(type => MediaRecorder.isTypeSupported(type));
  try { recorder = new MediaRecorder(cameraStream, mimeType ? { mimeType } : undefined); }
  catch (_) { notify('This browser cannot record video in a supported format.'); return; }
  recordedChunks = [];
  recordingStartedAt=performance.now();
  useRecording = true;
  recorder.ondataavailable = event => { if (event.data.size) recordedChunks.push(event.data); };
  recorder.onstop = () => {
    if (useRecording && recordedChunks.length) {
      pendingSource = {id:'recording',title:'Recorded throw',duration:Math.max(.1,(performance.now()-recordingStartedAt)/1000)};
      const type = recorder.mimeType || 'video/webm';
      const extension = type.includes('mp4') ? 'mp4' : 'webm';
      const file = new File(recordedChunks, `my-throw-${new Date().toISOString().replace(/[:.]/g, '-')}.${extension}`, { type });
      loadVideo(file);
      if(typeof queueRecordedAnalysis==='function')queueRecordedAnalysis(file);
    } else if (useRecording) {
      notify('Recording was too short. Try again.');
    }
    recordedChunks = [];
  };
  recorder.start(250);
  $('flip-record-camera').disabled = false;
  $('flip-record-camera').title = 'Save this segment and switch cameras';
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
    events: state.events || {},
    phases: PHASES.map(phase => ({ id: phase.id, label: phase.label, timeSeconds: state.phases[phase.id] ?? null, analysis: state.phaseResults[phase.id] ? { frameTimeSeconds: state.phaseResults[phase.id].time, poseFound: state.phaseResults[phase.id].found, throwingElbowDegrees: state.phaseResults[phase.id].angle, armLandmarksVisible: state.phaseResults[phase.id].visible } : null })),
    checkpoints: CHECKS.map(check => ({ id: check.id, phase: check.phase, title: check.title, rating: state.ratings[check.id] || 'unreviewed' })),
    notes: $('notes').value.trim(), measurement: state.points.length === 3 ? { degrees: Number.parseInt($('stage-angle').textContent, 10), videoTimeSeconds: video.currentTime, points: state.points } : null,
    poseFrame: state.pose ? { timeSeconds: state.pose.time, throwingElbowDegrees: jointAngle(...($('hand-select').value === 'right' ? [12,14,16] : [11,13,15]).map(index => state.pose.landmarks[index])) } : null,
    fullVideoAnalysis: exportMotionData()
  };
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a'); link.href = url; link.download = `throwlab-review-${new Date().toISOString().slice(0, 10)}.json`; document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify('Review exported as JSON.');
});

const workspaceTabButtons = [...$('workspace-tabs').querySelectorAll('[role="tab"]')];
for (const button of workspaceTabButtons) button.addEventListener('click', () => activateWorkspaceTab(button.dataset.tab));
$('workspace-tabs').addEventListener('keydown', event => {
  const current = workspaceTabButtons.indexOf(document.activeElement);
  if (current < 0) return;
  let next;
  if (event.key === 'ArrowRight') next = (current + 1) % workspaceTabButtons.length;
  else if (event.key === 'ArrowLeft') next = (current - 1 + workspaceTabButtons.length) % workspaceTabButtons.length;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = workspaceTabButtons.length - 1;
  else return;
  event.preventDefault();
  activateWorkspaceTab(workspaceTabButtons[next].dataset.tab, true);
});
for (const link of document.querySelectorAll('.side-nav a')) link.addEventListener('click', event => {
  const target = link.getAttribute('href');
  const name = Object.entries(WORKSPACE_TABS).find(([, panel]) => `#${panel}` === target)?.[0] || 'review';
  event.preventDefault();
  activateWorkspaceTab(name, true);
  if (target === '#phase-panel') {
    for (const navLink of document.querySelectorAll('.side-nav a')) navLink.classList.toggle('active', navLink === link);
  }
  if (target === '#phase-panel') $('phase-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  else $('workspace-tabs').scrollIntoView({ behavior: 'smooth', block: 'start' });
});

restoreReview();
// Phase and event times belong to a saved trial, not to an empty player.
state.phases = {};
state.events = {};
const initialTab = Object.entries(WORKSPACE_TABS).find(([, panel]) => `#${panel}` === location.hash)?.[0] || 'review';
activateWorkspaceTab(initialTab);
renderPhases();
renderThrowAnalysis();
renderChecks();
renderSources();
renderReference();
new ResizeObserver(resizeCanvas).observe(canvas);
window.addEventListener('beforeunload', () => { if (state.objectUrl) URL.revokeObjectURL(state.objectUrl); });

$('open-practice').addEventListener('click',()=>{activateWorkspaceTab('practice');$('practice-panel').scrollIntoView({behavior:'smooth',block:'start'});});
async function requestFacingCamera(facing,width=960,height=720){
  const video={facingMode:{exact:facing},width:{ideal:width},height:{ideal:height}};
  try{return await navigator.mediaDevices.getUserMedia({video,audio:false});}
  catch(error){
    if(!['OverconstrainedError','NotFoundError'].includes(error.name))throw error;
    const stream=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:width},height:{ideal:height}},audio:false});
    notify('The requested camera is unavailable. Using the available camera.');return stream;
  }
}
$('flip-record-camera').addEventListener('click',async()=>{
  const button=$('flip-record-camera');button.disabled=true;
  const openId=cameraOpenId;
  try{
    if(recorder?.state==='recording'){
      const recording=recorder;useRecording=true;
      await new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(new Error('Recording did not finish saving. Stop and retry the camera switch.')),3000);
        recording.addEventListener('stop',()=>{clearTimeout(timeout);resolve();},{once:true});recording.stop();
      });
    }
    if(openId!==cameraOpenId)return;
    cameraStream?.getTracks().forEach(track=>track.stop());cameraStream=null;
    $('camera-preview').srcObject=null;
    await stopLivePose();
    if(openId!==cameraOpenId)return;
    cameraFacing=cameraFacing==='user'?'environment':'user';
    $('stop-record-btn').disabled=true;$('record-status').classList.remove('recording-live');
    analysisBusy=false;await openRecorder();
  }catch(error){notify(error.message);}
  finally{button.disabled=false;}
});

const cameraZoomBindings=new Map();
function configureCameraZoom(stream,prefix){
  const track=stream.getVideoTracks()[0],slider=$(prefix+'-zoom'),output=$(prefix+'-zoom-value'),note=$(prefix+'-zoom-note');
  const binding={};cameraZoomBindings.set(prefix,binding);
  let range;try{range=track?.getCapabilities?.().zoom;}catch(_){}
  slider.oninput=null;slider.disabled=true;
  if(!range||!Number.isFinite(range.min)||!Number.isFinite(range.max)||range.max<=range.min){
    output.textContent='1×';note.textContent='This camera does not expose adjustable zoom. Move the phone back for a wider view.';return;
  }
  const step=range.step>0?range.step:.1;
  slider.min=range.min;slider.max=range.max;slider.step=step;
  let applied=track.getSettings().zoom??range.min,desired=applied,busy=false;
  slider.value=applied;output.textContent=Number(applied).toFixed(2)+'×';slider.disabled=false;
  note.textContent=`Camera range ${range.min}×–${range.max}×. Slide left for the widest supported view.`;
  slider.oninput=async()=>{
    desired=Math.max(range.min,Math.min(range.max,range.min+Math.round((Number(slider.value)-range.min)/step)*step));
    if(busy)return;busy=true;
    try{
      while(cameraZoomBindings.get(prefix)===binding&&track.readyState!=='ended'){
        const requested=desired;
        try{
          await track.applyConstraints({advanced:[{zoom:requested}]});
          if(cameraZoomBindings.get(prefix)!==binding||track.readyState==='ended')return;
          const actual=track.getSettings().zoom;
          if(Number.isFinite(actual)){applied=actual;output.textContent=actual.toFixed(2)+'×';}
          else{applied=requested;output.textContent=requested.toFixed(2)+'× requested';}
          note.textContent=Number.isFinite(actual)&&Math.abs(actual-requested)>step?'Camera limited the requested zoom.':`Camera range ${range.min}×–${range.max}×. Zoom applies to the live feed and recording.`;
        }catch(_){
          if(cameraZoomBindings.get(prefix)!==binding)return;
          note.textContent='The camera could not apply that zoom. The previous zoom is unchanged.';
        }
        if(desired===requested){slider.value=applied;break;}
      }
    }finally{busy=false;}
  };
  track.addEventListener?.('ended',()=>{if(cameraZoomBindings.get(prefix)===binding){slider.disabled=true;slider.oninput=null;note.textContent='Start the camera to adjust zoom.';}},{once:true});
}
