// Workspace controls sit on top of the existing video and analysis contracts.
const EXAMPLE_CLIPS = [
  { id: 'mixkit-42553', title: 'Low angle practice pass', detail: 'Best starting clip for the demo: our test scan found a pose throughout.', file: 'quarterback-practice-low-angle.mp4', url: 'https://mixkit.co/free-stock-video/quarterback-training-his-passes-42553/' },
  { id: 'mixkit-42549', title: 'Wide practice pass', detail: 'Wider view with the receiver. Useful for testing low-visibility feedback; our test scan found a pose in 27% of frames.', file: 'quarterback-practice-wide.mp4', url: 'https://mixkit.co/free-stock-video/quarterback-throwing-the-ball-in-practice-42549/' },
  { id: 'mixkit-42552', title: 'Quick pass', detail: 'A short pass for checking phase markers and replay.', file: 'quarterback-quick-pass.mp4', url: 'https://mixkit.co/free-stock-video/quarterback-throwing-a-pass-42552/' }
];
const THROW_EVENTS = [
  { id: 'stride', short: 'SFC', label: 'Stride Foot Contact' },
  { id: 'rotation', short: 'MER', label: 'Max External Rotation' },
  { id: 'ball-release', short: 'REL', label: 'Ball Release' },
  { id: 'deceleration', short: 'DEC', label: 'Deceleration' }
];
const trials = [];
const exampleFiles = new Map();
let activeTrialId = null;
let switchingTrialId = null;
let trialCounter = 0;
let telemetryCache = null;
let trialDatabasePromise;

function trialDatabase() {
  if (!('indexedDB' in window)) return Promise.resolve(null);
  if (!trialDatabasePromise) trialDatabasePromise = new Promise(resolve => {
    const request = indexedDB.open('throwlab-trials', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('trials', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
  return trialDatabasePromise;
}
async function persistTrial(trial) {
  const database = await trialDatabase();
  if (!database) return;
  try { database.transaction('trials', 'readwrite').objectStore('trials').put(trial); }
  catch (_) { notify('Could not save this trial in browser storage. Export or download it before closing.'); }
}
async function removeSavedTrial(id) {
  const database = await trialDatabase();
  if (database) database.transaction('trials', 'readwrite').objectStore('trials').delete(id);
}
async function restoreSavedTrials() {
  const database = await trialDatabase();
  if (!database) return;
  const request = database.transaction('trials').objectStore('trials').getAll();
  request.onsuccess = () => {
    for (const saved of request.result) {
      if (!saved.file || trials.some(trial => trial.id === saved.id)) continue;
      trials.push(saved);
      trialCounter = Math.max(trialCounter, Number(saved.number) || 0);
    }
    trials.sort((a, b) => a.number - b.number);
    renderTrialSelect();
    document.dispatchEvent(new Event('throwlab:trials-changed'));
  };
}

function activeTrial() { return trials.find(trial => trial.id === activeTrialId) || null; }

function snapshotActiveTrial() {
  const trial = activeTrial();
  if (!trial || !state.file) return;
  trial.file = state.file;
  trial.source = state.source;
  trial.phases = { ...state.phases };
  trial.events = { ...(state.events || {}) };
  trial.phaseResults = { ...state.phaseResults };
  trial.motionLocal = state.motionLocal;
  trial.motionFencing = state.motionFencing;
  trial.motionSource = state.motionSource;
  trial.time = video.currentTime || 0;
  trial.frameRate = Number($('frame-rate-input').value) || 30;
  trial.cameraAngle = $('angle-select').value;
  trial.throwingHand = $('hand-select').value;
  trial.thrower = $('thrower-name').value;
  trial.ratings = { ...state.ratings };
  trial.notes = $('notes').value;
  persistTrial(trial);
  document.dispatchEvent(new Event('throwlab:trials-changed'));
}

function forgetActiveTrial() {
  const index = trials.findIndex(trial => trial.id === activeTrialId);
  if (index >= 0) trials.splice(index, 1);
  if (activeTrialId) removeSavedTrial(activeTrialId);
  activeTrialId = null;
  switchingTrialId = null;
  document.dispatchEvent(new Event('throwlab:trials-changed'));
}

function renderTrialSelect() {
  const selector = $('trial-select');
  selector.replaceChildren();
  const empty = document.createElement('option');
  empty.value = ''; empty.textContent = 'Choose a saved trial';
  selector.append(empty);
  for (const trial of trials) {
    const option = document.createElement('option');
    option.value = trial.id;
    option.textContent = `${trial.number}. ${trial.source?.title || trial.file.name}`;
    selector.append(option);
  }
  selector.value = activeTrialId || '';
  selector.disabled = !trials.length || analysisBusy;
}

document.addEventListener('throwlab:video-loaded', ({ detail }) => {
  let trial = trials.find(item => item.id === switchingTrialId);
  if (!trial) {
    trial = { id: `trial-${Date.now()}-${++trialCounter}`, number: trialCounter, file: detail.file, source: detail.source };
    trials.push(trial);
  }
  activeTrialId = trial.id;
  switchingTrialId = null;
  if (trial.phases || trial.motionLocal) {
    state.phases = { ...(trial.phases || {}) };
    state.events = { ...(trial.events || {}) };
    state.phaseResults = { ...(trial.phaseResults || {}) };
    state.motionLocal = trial.motionLocal || { frames: [], skipped: 0, complete: false };
    state.motionFencing = trial.motionFencing || null;
    state.motionSource = trial.motionSource || 'local';
    state.ratings = { ...(trial.ratings || {}) };
    $('notes').value = trial.notes || '';
    $('angle-select').value = trial.cameraAngle || 'side';
    $('hand-select').value = trial.throwingHand || 'right';
    $('thrower-name').value = trial.thrower || '';
    $('frame-rate-input').value = trial.frameRate || 30;
    renderPhases(); renderThrowAnalysis(); renderChecks(); renderMotionSummary();
    video.addEventListener('loadedmetadata', () => {
      video.currentTime = Math.min(trial.time || 0, video.duration || 0);
      renderMotionAt(video.currentTime);
    }, { once: true });
  } else {
    $('frame-rate-input').value = detail.source?.frameRate || 30;
  }
  telemetryCache = null;
  persistTrial(trial);
  renderTrialSelect(); renderEvents(); updateReferenceToggle();
  document.dispatchEvent(new Event('throwlab:trials-changed'));
});
document.addEventListener('throwlab:video-removed', () => {
  telemetryCache = null;
  renderTrialSelect(); renderEvents(); updateReleaseMetrics(); drawTelemetryCharts();
});

$('trial-select').addEventListener('change', event => {
  const trial = trials.find(item => item.id === event.target.value);
  if (!trial || trial.id === activeTrialId || analysisBusy) return;
  switchingTrialId = trial.id;
  pendingSource = trial.source;
  loadVideo(trial.file);
});

function renderExamples() {
  $('examples-list').innerHTML = EXAMPLE_CLIPS.map(clip => `<article class="example-card"><video src="./examples/${clip.file}" controls muted playsinline preload="metadata" aria-label="${clip.title} preview"></video><div class="example-copy"><div class="source-tag">24 FPS · LICENSED PRACTICE CLIP</div><h3>${clip.title}</h3><p>${clip.detail}</p><div class="example-actions"><button type="button" class="button button-primary" data-example="${clip.id}" data-mode="analyze">Load & analyze ↗</button><button type="button" class="button button-outline" data-example="${clip.id}" data-mode="load">Load only</button><a href="${clip.url}" target="_blank" rel="noopener noreferrer">Source ↗</a></div></div></article>`).join('');
}

async function loadExample(clip, analyze) {
  if (analysisBusy) { notify('Finish the current analysis first.'); return; }
  try {
    let file = exampleFiles.get(clip.id);
    if (!file) {
      const response = await fetch(`./examples/${clip.file}`);
      if (!response.ok) throw new Error('Example video could not be loaded.');
      file = new File([await response.blob()], clip.file, { type: 'video/mp4' });
      exampleFiles.set(clip.id, file);
    }
    pendingSource = { id: clip.id, title: clip.title, url: clip.url, frameRate: 24 };
    loadVideo(file);
    activateWorkspaceTab('motion');
    if (analyze) {
      if (video.readyState < 2) await new Promise((resolve, reject) => {
        video.addEventListener('loadeddata', resolve, { once: true });
        video.addEventListener('error', reject, { once: true });
      });
      await scanFullVideo();
    }
  } catch (_) { notify('Could not load this example clip.'); }
}
$('examples-list').addEventListener('click', event => {
  const button = event.target.closest('[data-example]');
  if (!button) return;
  const clip = EXAMPLE_CLIPS.find(item => item.id === button.dataset.example);
  if (clip) loadExample(clip, button.dataset.mode === 'analyze');
});

function stepVideoFrames(count) {
  if (!state.file || analysisBusy) return;
  const fps = Math.max(12, Math.min(240, Number($('frame-rate-input').value) || 30));
  video.pause();
  video.currentTime = Math.max(0, Math.min(video.duration || 0, video.currentTime + count / fps));
}
$('back-five-btn').addEventListener('click', () => stepVideoFrames(-5));
$('forward-five-btn').addEventListener('click', () => stepVideoFrames(5));
$('new-video-btn').addEventListener('click', () => {
  if (analysisBusy) { notify('Finish the current analysis first.'); return; }
  snapshotActiveTrial();
  openRecorder();
});

function renderEvents() {
  const markers = state.events || {};
  $('event-list').innerHTML = THROW_EVENTS.map((item, index) => `<div class="event-chip"><button type="button" data-event-jump="${item.id}" ${state.file ? '' : 'disabled'}><b>${item.short}</b><span>${item.label}</span><time>${Number.isFinite(markers[item.id]) ? timecode(markers[item.id]) : '—'}</time></button><button type="button" class="event-mark" data-event-mark="${item.id}" title="Mark ${item.label} at current frame" aria-label="Mark ${item.label} at current frame" ${state.file ? '' : 'disabled'}>${Number.isFinite(markers[item.id]) ? '↺' : '+'}</button></div>`).join('');
  $('timeline-markers').innerHTML = THROW_EVENTS.filter(item => Number.isFinite(markers[item.id]) && Number.isFinite(video.duration) && video.duration > 0).map(item => `<button type="button" style="left:${Math.max(0, Math.min(100, markers[item.id] / video.duration * 100))}%" data-timeline-event="${item.id}" aria-label="Jump to ${item.label} at ${timecode(markers[item.id])}" title="${item.label} · ${timecode(markers[item.id])}"></button>`).join('');
  updateReleaseMetrics();
}

function markEvent(id) {
  if (!state.file || analysisBusy) return;
  state.events ||= {};
  state.events[id] = video.currentTime;
  renderEvents(); saveReview(); snapshotActiveTrial();
  notify(`${THROW_EVENTS.find(item => item.id === id)?.label || 'Event'} marked.`);
}
let eventSeekGeneration=0;
async function jumpEvent(id) {
  if(!state.file||analysisBusy){notify('Finish the current recording or analysis before jumping to an event.');return;}
  const time=state.events?.[id];
  if(!Number.isFinite(time)){markEvent(id);return;}
  const generation=++eventSeekGeneration;
  if(typeof cueReplayPause==='function')cueReplayPause();
  video.pause();activateWorkspaceTab(motionFrames().length?'motion':'review');
  state.points=[];drawAngle();
  try{
    await seekToFrame(time);
    if(generation!==eventSeekGeneration)return;
    lastRenderedFrameKey='';renderMotionAt(video.currentTime);drawTelemetryCharts();
    video.scrollIntoView({behavior:'smooth',block:'center'});
    notify(`${THROW_EVENTS.find(item=>item.id===id)?.label||'Event'} · ${timecode(video.currentTime)}`);
  }catch(_){notify('Could not load that event frame. Try the timestamp again.');}
}
$('event-list').addEventListener('click', event => {
  const mark = event.target.closest('[data-event-mark]');
  const jump = event.target.closest('[data-event-jump]');
  if (mark) markEvent(mark.dataset.eventMark);
  else if (jump) jumpEvent(jump.dataset.eventJump);
});
$('phase-list').addEventListener('click', () => queueMicrotask(snapshotActiveTrial));
$('timeline-markers').addEventListener('click', event => {
  const button = event.target.closest('[data-timeline-event]');
  if (button) jumpEvent(button.dataset.timelineEvent);
});
video.addEventListener('loadedmetadata', renderEvents);

document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || !state.file || analysisBusy) return;
  if (event.target.closest('input,textarea,select,button,a,summary,[contenteditable="true"],[role="tablist"],[role="dialog"]')) return;
  let handled = true;
  const key = event.key.toLowerCase();
  if (event.code === 'Space') video.paused ? video.play().catch(() => {}) : video.pause();
  else if (event.key === 'ArrowLeft') stepVideoFrames(event.shiftKey ? -5 : -1);
  else if (event.key === 'ArrowRight') stepVideoFrames(event.shiftKey ? 5 : 1);
  else if (/^[1-4]$/.test(event.key)) jumpEvent(THROW_EVENTS[Number(event.key) - 1].id);
  else if (key === 'j') stepVideoFrames(-1);
  else if (key === 'k') video.pause();
  else if (key === 'l') video.play().catch(() => {});
  else handled = false;
  if (handled) event.preventDefault();
});

function videoRect(w, h) {
  const scale = Math.min(w / video.videoWidth, h / video.videoHeight);
  return { x: (w - video.videoWidth * scale) / 2, y: (h - video.videoHeight * scale) / 2, width: video.videoWidth * scale, height: video.videoHeight * scale, scale };
}
function drawWristTrail(context, w, h) {
  if (!$('overlay-trail').checked || !video.videoWidth) return;
  const frames = motionFrames();
  if (!frames.length) return;
  const bounds = videoRect(w, h);
  const wristIndex = $('hand-select').value === 'right' ? 16 : 15;
  const fencingIndex = state.motionSource === 'fencing' ? jointIndex(state.motionFencing.names, `${$('hand-select').value}_wrist`) : -1;
  const selected = [];
  let index = frames.length - 1;
  while (index > 0 && frames[index].time > video.currentTime) index--;
  for (; index >= 0 && selected.length < 42 && frames[index].time >= video.currentTime - 0.75; index--) {
    const frame = frames[index];
    if (!frame.detected) continue;
    if (state.motionSource === 'local') {
      const point = frame.pose?.[wristIndex];
      if (point && (point.visibility ?? 1) > 0.5) selected.push({ x: bounds.x + point.x * bounds.width, y: bounds.y + point.y * bounds.height });
    } else {
      const raw = frame.points?.[fencingIndex];
      const x = Array.isArray(raw) ? raw[0] : raw?.u, y = Array.isArray(raw) ? raw[1] : raw?.v;
      if (Number.isFinite(x) && Number.isFinite(y)) selected.push({ x: bounds.x + x * (x <= 2 && y <= 2 ? bounds.width : bounds.scale), y: bounds.y + y * (x <= 2 && y <= 2 ? bounds.height : bounds.scale) });
    }
  }
  if (selected.length < 2) return;
  context.save(); context.beginPath();
  for (let i = selected.length - 1; i >= 0; i--) i === selected.length - 1 ? context.moveTo(selected[i].x, selected[i].y) : context.lineTo(selected[i].x, selected[i].y);
  context.strokeStyle = '#e06b66'; context.lineWidth = 2; context.lineCap = 'round'; context.stroke(); context.restore();
}
function drawReferenceGhost(context, w, h) {
  if (!$('reference-overlay-toggle').checked || !state.reference?.landmarks || !video.videoWidth) return;
  const bounds = videoRect(w, h), landmarks = state.reference.landmarks;
  const point = index => landmarks[index] && { x: bounds.x + landmarks[index].x * bounds.width, y: bounds.y + landmarks[index].y * bounds.height };
  context.save(); context.setLineDash([5, 5]); context.strokeStyle = '#dfbd78'; context.lineWidth = 2; context.globalAlpha = 0.85;
  for (const [a,b] of [[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[24,26]]) {
    const first = point(a), second = point(b);
    if (!first || !second) continue;
    context.beginPath(); context.moveTo(first.x, first.y); context.lineTo(second.x, second.y); context.stroke();
  }
  context.restore();
}
function updateReferenceToggle() {
  const toggle = $('reference-overlay-toggle');
  toggle.disabled = !state.reference?.landmarks || !state.file;
  if (toggle.disabled) toggle.checked = false;
  drawPose();
}
for (const id of ['overlay-bones', 'overlay-joints', 'overlay-trail', 'overlay-confidence', 'reference-overlay-toggle']) $(id).addEventListener('change', () => { drawPose(); drawFencingOverlay(nearestMotionFrame(state.motionFencing?.frames || [], video.currentTime)); });
$('inspector-angle-select').addEventListener('change', event => { $('angle-select').value = event.target.value; saveReview(); });
$('angle-select').addEventListener('change', event => { $('inspector-angle-select').value = event.target.value; });

function angularVelocityFrames(frames) {
  if (telemetryCache?.frames === frames && telemetryCache.length === frames.length && telemetryCache.hand === $('hand-select').value) return telemetryCache.values;
  const values = frames.map((frame, index) => {
    const previous = frames[index - 1], dt = frame.time - (previous?.time ?? frame.time);
    const angular = frame.detected && !frame.interpolated && previous?.detected && !previous.interpolated && Number.isFinite(frame.elbow) && Number.isFinite(previous.elbow) && dt > 0.001 && dt < 0.5 ? (frame.elbow - previous.elbow) / dt : null;
    return { time: frame.time, speed: frame.speed, angular, torso: frame.torso, separation: frame.separation };
  });
  telemetryCache = { frames, length: frames.length, hand: $('hand-select').value, values };
  return values;
}
function drawTelemetryCanvas(canvas, rows, labels) {
  const context = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
  context.clearRect(0, 0, w, h);
  context.fillStyle = '#0b2229'; context.fillRect(0, 0, w, h);
  if (!rows.length) { context.fillStyle = '#9bb4ae'; context.font = '13px Arial'; context.fillText('Scan a video to see telemetry', 20, h / 2); return; }
  const from = rows[0].time, to = Math.max(from + 0.01, rows[rows.length - 1].time);
  const xOf = time => 42 + (time - from) / (to - from) * (w - 58);
  context.font = '10px Arial'; context.textAlign = 'right';
  labels.forEach((band, bandIndex) => {
    const top = 12 + bandIndex * (h - 25) / 2, bottom = 12 + (bandIndex + 1) * (h - 25) / 2;
    const values = rows.map(row => row[band.key]).filter(Number.isFinite);
    const low = band.zero ? 0 : Math.min(0, ...values), high = Math.max(low + 1, ...values);
    context.strokeStyle = '#30525a'; context.lineWidth = 1;
    context.beginPath(); context.moveTo(42, bottom); context.lineTo(w - 16, bottom); context.stroke();
    context.fillStyle = '#9bb4ae'; context.fillText(high.toFixed(0), 37, top + 8); context.fillText(low.toFixed(0), 37, bottom);
    context.beginPath(); context.strokeStyle = band.color; context.lineWidth = 2;
    let connected = false;
    const stride = Math.max(1, Math.ceil(rows.length / 800));
    for (let index = 0; index < rows.length; index += stride) {
      const value = rows[index][band.key];
      if (!Number.isFinite(value)) { connected = false; continue; }
      const x = xOf(rows[index].time), y = bottom - 6 - (value - low) / (high - low) * (bottom - top - 12);
      connected ? context.lineTo(x, y) : context.moveTo(x, y);
      connected = true;
    }
    context.stroke();
  });
  context.strokeStyle = '#f4e7b7'; context.lineWidth = 1;
  const cursor = xOf(Math.max(from, Math.min(to, video.currentTime || 0)));
  context.beginPath(); context.moveTo(cursor, 9); context.lineTo(cursor, h - 12); context.stroke();
  context.fillStyle = '#a9c4ba'; context.textAlign = 'left'; context.fillText(timecode(from), 42, h - 3);
  context.textAlign = 'right'; context.fillText(timecode(to), w - 16, h - 3);
}
function drawTelemetryCharts() {
  const frames = motionFrames();
  const rows = frames.length ? angularVelocityFrames(frames) : [];
  $('velocity-unit').textContent = state.motionSource === 'fencing' ? '3D m/s' : 'm/s · FencingAI required';
  $('separation-unit').textContent = state.motionSource === 'fencing' ? '3D horizontal °' : '2D projected °';
  drawTelemetryCanvas($('velocity-chart'), rows, [{ key: 'speed', color: '#f1df9b', zero: true }, { key: 'angular', color: '#e06b66' }]);
  drawTelemetryCanvas($('rotation-chart'), rows, [{ key: 'torso', color: '#f1df9b', zero: true }, { key: 'separation', color: '#e06b66', zero: true }]);
  updateReleaseMetrics();
}
function updateReleaseMetrics() {
  const time = state.events?.['ball-release'], frame = Number.isFinite(time) ? nearestMotionFrame(motionFrames(), time) : null;
  $('release-metrics').innerHTML = Number.isFinite(time) ? `<b>BALL RELEASE · ${timecode(time)}</b><span>Elbow ${metricText(frame?.elbow, 'elbow')}</span><span>Wrist ${metricText(frame?.speed, 'speed')}</span><span>Shoulder–hip ${metricText(frame?.separation, 'separation')}</span><small>Release time is marked manually. Ball speed is not measured.</small>` : 'Mark Ball Release on the event bar to inspect release measurements.';
}
for (const [checkbox, wrapper] of [['show-velocity-chart', 'velocity-chart-wrap'], ['show-rotation-chart', 'rotation-chart-wrap']]) $(checkbox).addEventListener('change', event => { $(wrapper).hidden = !event.target.checked; });
for (const id of ['velocity-chart', 'rotation-chart']) $(id).addEventListener('click', event => {
  const frames = motionFrames();
  if (!frames.length || analysisBusy) return;
  const rect = event.currentTarget.getBoundingClientRect();
  const fraction = Math.max(0, Math.min(1, ((event.clientX - rect.left) / rect.width - 0.042) / 0.942));
  video.pause(); video.currentTime = frames[0].time + fraction * (frames[frames.length - 1].time - frames[0].time);
});

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = name; document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$('export-json-quick-btn').addEventListener('click', () => $('export-btn').click());
$('export-csv-btn').addEventListener('click', () => {
  const frames = motionFrames();
  if (!frames.length) { notify('Scan or import analysis before exporting CSV.'); return; }
  const angular = angularVelocityFrames(frames);
  const escape = value => value == null ? '' : String(value);
  const header = 'timeSeconds,poseDetected,interpolated,elbowDegrees,shoulderDegrees,elbowAngularVelocityDegPerSec,torsoTiltDegrees,shoulderHipSeparationDegrees,wristSpeedMetersPerSecond';
  const rows = frames.map((frame, index) => [frame.time, frame.detected, Boolean(frame.interpolated), frame.elbow, frame.shoulder, angular[index].angular, frame.torso, frame.separation, frame.speed].map(escape).join(','));
  downloadBlob(new Blob([[header, ...rows].join('\n')], { type: 'text/csv' }), 'throwlab-telemetry.csv');
  notify('Telemetry exported as CSV.');
});
$('snapshot-btn').addEventListener('click', () => {
  if (!state.file || !video.videoWidth) { notify('Load a video frame first.'); return; }
  const shot = document.createElement('canvas'); shot.width = video.videoWidth; shot.height = video.videoHeight;
  const target = shot.getContext('2d'); target.drawImage(video, 0, 0);
  const rect = videoRect(poseCanvas.clientWidth, poseCanvas.clientHeight);
  for (const overlay of [poseCanvas, $('fencing-canvas'), canvas]) {
    const pixelRatio = overlay.width / overlay.clientWidth;
    target.drawImage(overlay, rect.x * pixelRatio, rect.y * pixelRatio, rect.width * pixelRatio, rect.height * pixelRatio, 0, 0, shot.width, shot.height);
  }
  shot.toBlob(blob => blob ? downloadBlob(blob, `throwlab-frame-${Math.round(video.currentTime * 1000)}.png`) : notify('Could not make a snapshot.'), 'image/png');
});

$('inspector-angle-select').value = $('angle-select').value;
renderExamples(); renderEvents(); renderTrialSelect(); updateReferenceToggle(); drawTelemetryCharts(); restoreSavedTrials();
