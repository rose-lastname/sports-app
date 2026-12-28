// Measurements for full-clip review stay in memory with the loaded video.
state.motionLocal = { frames: [], skipped: 0, complete: false };
state.motionFencing = null;
state.motionSource = 'local';

const standardizedLocalFrames=new WeakSet();
let motionScan = null;
let replayCallback = null;
let lastChartDraw = 0;
let poseTimestampMs = 0;
let reviewMoments = [];
let lastRenderedFrameKey = '';
const motionChart = $('motion-chart');
const motionCtx = motionChart.getContext('2d');
const POSE_JOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

function visibleJoint(point) { return point && (point.visibility ?? 1) > 0.5; }
function videoDistance(a, b) { return Math.hypot((a.x - b.x) * video.videoWidth, (a.y - b.y) * video.videoHeight); }

function compactPose(landmarks) {
  if (!landmarks) return null;
  const pose = [];
  for (const index of POSE_JOINTS) {
    const point = landmarks[index];
    if (point) pose[index] = { x: point.x, y: point.y, visibility: point.visibility ?? 1 };
  }
  return pose;
}

function localMetrics(pose, previous, time) {
  const [shoulderIndex, elbowIndex, wristIndex, hipIndex] = $('hand-select').value === 'right' ? [12, 14, 16, 24] : [11, 13, 15, 23];
  const shoulder = pose?.[shoulderIndex], elbow = pose?.[elbowIndex], wrist = pose?.[wristIndex], hip = pose?.[hipIndex];
  const elbowAngle = pose ? jointAngle(shoulder, elbow, wrist) : null;
  const shoulderAngle = pose ? jointAngle(hip, shoulder, elbow) : null;
  let torso = null, speed = null, separation = null;
  const leftShoulder = pose?.[11], rightShoulder = pose?.[12], leftHip = pose?.[23], rightHip = pose?.[24];
  if ([leftShoulder, rightShoulder, leftHip, rightHip].every(visibleJoint)) {
    const shoulderLine = [(rightShoulder.x - leftShoulder.x) * video.videoWidth, (rightShoulder.y - leftShoulder.y) * video.videoHeight];
    const hipLine = [(rightHip.x - leftHip.x) * video.videoWidth, (rightHip.y - leftHip.y) * video.videoHeight];
    const dot = shoulderLine[0] * hipLine[0] + shoulderLine[1] * hipLine[1];
    const cross = shoulderLine[0] * hipLine[1] - shoulderLine[1] * hipLine[0];
    separation = Math.round(Math.abs(Math.atan2(cross, dot)) * 180 / Math.PI);
  }
  if (visibleJoint(shoulder) && visibleJoint(hip)) {
    const dx = (shoulder.x - hip.x) * video.videoWidth;
    const dy = (shoulder.y - hip.y) * video.videoHeight;
    torso = Math.round(Math.atan2(Math.abs(dx), Math.abs(dy)) * 180 / Math.PI);
    const torsoLength = Math.hypot(dx, dy);
    const oldPose = previous?.pose;
    const oldShoulder = oldPose?.[shoulderIndex], oldWrist = oldPose?.[wristIndex];
    const dt = time - (previous?.time ?? time);
    if (visibleJoint(wrist) && visibleJoint(oldShoulder) && visibleJoint(oldWrist) && torsoLength > 1 && dt > 0.001 && dt < 0.5) {
      const x = (wrist.x - shoulder.x - oldWrist.x + oldShoulder.x) * video.videoWidth;
      const y = (wrist.y - shoulder.y - oldWrist.y + oldShoulder.y) * video.videoHeight;
      speed = Math.round(Math.hypot(x, y) / torsoLength / dt * 10) / 10;
    }
  }
  return { elbow: elbowAngle, shoulder: shoulderAngle, torso, speed:null, relativeSpeed:speed, separation };
}

function motionFrames() {
  if(state.motionSource==='fencing')return state.motionFencing?.frames||[];
  const frames=state.motionLocal.frames;
  if(!standardizedLocalFrames.has(frames)){for(const frame of frames){if(Number.isFinite(frame.speed))frame.relativeSpeed=frame.speed;frame.speed=null;}standardizedLocalFrames.add(frames);}
  return frames;
}

function nearestMotionFrame(frames, time) {
  if (!frames.length) return null;
  let low = 0, high = frames.length - 1;
  while (low < high) { const mid = Math.floor((low + high) / 2); if (frames[mid].time < time) low = mid + 1; else high = mid; }
  const a = frames[low], b = frames[Math.max(0, low - 1)];
  const nearest = Math.abs(a.time - time) < Math.abs(b.time - time) ? a : b;
  const interval = frames.length > 1 ? (frames[frames.length - 1].time - frames[0].time) / (frames.length - 1) : 1 / 30;
  return Math.abs(nearest.time - time) <= Math.max(0.07, interval * 0.6) ? nearest : null;
}

function motionUnit() { return state.motionSource === 'fencing' ? 'm/s · 3D' : 'm/s · requires FencingAI'; }
function metricText(value, metric) { return value == null || !Number.isFinite(value) ? '—' : `${Number.isInteger(value) ? value : value.toFixed(1)}${metric === 'speed' ? ' m/s' : '°'}`; }

function buildReviewMoments(frames) {
  if (!frames.length || (state.motionSource === 'local' && !state.motionLocal.complete)) return [];
  const usable = frames.filter(frame => frame.detected && !frame.interpolated);
  if (frames.length < 10) return [];
  const moments = [];
  const coverage = usable.length / frames.length;
  if (coverage < 0.75) {
    const firstGap = frames.find(frame => !frame.detected || frame.interpolated) || frames[0];
    moments.push({ time: firstGap.time, title: 'Clearer camera view', detail: `Joints were tracked in ${Math.round(coverage * 100)}% of frames. Keep your full body and throwing arm visible, with steadier light.`, kind: 'review' });
  }
  if (coverage < 0.6) return moments;

  const elbows = usable.filter(frame => Number.isFinite(frame.elbow));
  if (elbows.length / usable.length < 0.6) {
    const hiddenElbow = usable.find(frame => !Number.isFinite(frame.elbow)) || usable[0];
    moments.push({ time: hiddenElbow.time, title: 'Show the throwing elbow', detail: 'The elbow angle is missing in many frames. Try a side view with the full arm in frame.', kind: 'review' });
  } else {
    let lowest = Infinity, opening = 0, openingFrame = elbows[0];
    for (const frame of elbows) {
      if (frame.elbow < lowest) lowest = frame.elbow;
      if (frame.elbow - lowest > opening) { opening = frame.elbow - lowest; openingFrame = frame; }
    }
    if (opening < 25) moments.push({ time: openingFrame.time, title: 'Review elbow opening', detail: `Visible elbow opening is ${Math.round(opening)}°. Check the arm path through the throw; camera angle can hide this movement.`, kind: 'review' });
  }

  const tilts = usable.filter(frame => Number.isFinite(frame.torso));
  if (tilts.length >= 5) {
    const low = tilts.reduce((a, b) => a.torso < b.torso ? a : b);
    const high = tilts.reduce((a, b) => a.torso > b.torso ? a : b);
    if (high.torso - low.torso > 25) moments.push({ time: high.time, title: 'Review torso lean', detail: `Torso tilt changes ${Math.round(high.torso - low.torso)}°. Watch your balance while stepping and throwing.`, kind: 'review' });
  }

  const speedFrames = usable.filter(frame => Number.isFinite(frame.speed) && frame.speed > 0);
  if (speedFrames.length >= 5) {
    const sorted = speedFrames.map(frame => frame.speed).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const fast = sorted[Math.floor(sorted.length * 0.9)];
    const peak = speedFrames.reduce((a, b) => a.speed > b.speed ? a : b);
    moments.unshift({ time: peak.time, title: 'Fastest hand movement', detail: `${metricText(peak.speed, 'speed')} at this frame. Compare it with the moment the ball leaves your hand; the app does not track the ball.`, kind: 'peak' });
    if (median > 0 && fast / median < 1.5) moments.push({ time: peak.time, title: 'Review arm acceleration', detail: `Fast hand speed is ${((fast / median)).toFixed(1)}× the clip median. Check whether your arm accelerates smoothly; slow practice can look different.`, kind: 'review' });
  }
  return moments.slice(0, 4);
}

function renderReviewMoments(frames) {
  reviewMoments = buildReviewMoments(frames);
  const list = $('review-moments-list');
  if (!reviewMoments.length) {
    list.innerHTML = `<p class="review-empty">${frames.length && (state.motionSource === 'fencing' || state.motionLocal.complete) ? 'No clear movement cue was flagged. Review the elbow and speed chart alongside your coaching notes.' : 'Scan a full throw to see specific moments worth a closer look.'}</p>`;
    return;
  }
  list.innerHTML = reviewMoments.map((moment, index) => `<button class="review-moment ${moment.kind}" type="button" data-review-index="${index}" aria-label="Jump to ${moment.title} at ${timecode(moment.time)}"><span class="moment-time">${timecode(moment.time)} · ${moment.kind === 'peak' ? 'SPEED PEAK' : 'REVIEW'}</span><strong>${moment.title}</strong><small>${moment.detail}</small></button>`).join('');
}

function renderMovementAssessment(frames) {
  const box = $('motion-assessment');
  if(state.motionSource!=='fencing'){box.textContent='Local pose preview only. Run FencingAI 3D for standard-unit recorded measurements and movement review.';return;}
  const measured = frames.filter(frame => frame.detected && !frame.interpolated);
  const angles = measured.map(frame => frame.elbow).filter(Number.isFinite);
  const speeds = measured.map(frame => frame.speed).filter(value => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  const tilts = measured.map(frame => frame.torso).filter(Number.isFinite);
  if (frames.length < 10 || measured.length / frames.length < 0.6 || angles.length < 5 || speeds.length < 5 || tilts.length < 5) {
    box.textContent = frames.length ? 'More clear, full-body frames are needed for movement cues. Try steady footage of one throw.' : 'Track a throw to see elbow extension, wrist speed, and torso control cues here.';
    return;
  }
  let smallest = Infinity, extension = 0;
  for (const angle of angles) { extension = Math.max(extension, angle - smallest); smallest = Math.min(smallest, angle); }
  const median = speeds[Math.floor(speeds.length / 2)], fast = speeds[Math.floor(speeds.length * 0.9)];
  const speedRise = median > 0 ? fast / median : 0;
  const tiltRange = tilts.reduce((max, value) => Math.max(max, value), -Infinity) - tilts.reduce((min, value) => Math.min(min, value), Infinity);
  const cues = [
    { good: extension >= 25, text: `Elbow opens ${Math.round(extension)}° across the clip` },
    { good: speedRise >= 1.5, text: `Wrist speed rises ${speedRise.toFixed(1)}× above its median` },
    { good: tiltRange <= 25, text: `Torso tilt varies ${Math.round(tiltRange)}°` }
  ];
  const favorable = cues.filter(cue => cue.good).length;
  const ratings = Object.values(state.ratings), reviewed = ratings.length, good = ratings.filter(value => value === 'good').length;
  box.innerHTML = `<strong>${favorable}/3 favorable movement cues</strong><p>Prototype readout for one throw. These cues describe motion; they do not prove throwing accuracy or overall technique.${reviewed ? ` Your coaching checklist: ${good}/${reviewed} marked “looks good.”` : ''}</p><ul>${cues.map(cue => `<li class="${cue.good ? 'good' : 'review'}">${cue.good ? '✓' : '↗'} ${cue.text}</li>`).join('')}</ul>`;
}

function renderMotionSummary() {
  const frames = motionFrames();
  const detected = frames.filter(frame => frame.detected && !frame.interpolated).length;
  const elbowValues = frames.filter(frame => !frame.interpolated).map(frame => frame.elbow).filter(Number.isFinite);
  const speedValues = frames.filter(frame => !frame.interpolated).map(frame => frame.speed).filter(Number.isFinite);
  $('motion-frame-count').textContent = frames.length ? frames.length.toLocaleString() : '—';
  $('motion-peak-speed').textContent = speedValues.length ? speedValues.reduce((max, value) => Math.max(max, value), 0).toFixed(1) : '—';
  $('motion-speed-unit').textContent = motionUnit();
  $('motion-elbow-range').textContent = elbowValues.length ? `${elbowValues.reduce((min, value) => Math.min(min, value), Infinity).toFixed(1)}–${elbowValues.reduce((max, value) => Math.max(max, value), -Infinity).toFixed(1)}°` : '—';
  $('motion-pose-coverage').textContent = frames.length ? `${Math.round(detected / frames.length * 100)}%` : '—';
  $('play-analysis-btn').disabled = !state.file || !frames.length || Boolean(motionScan);
  $('motion-source-switch').classList.toggle('hidden', !(state.motionLocal.frames.length && state.motionFencing?.frames.length));
  $('motion-local-source').setAttribute('aria-pressed', String(state.motionSource === 'local'));
  $('motion-fencing-source').setAttribute('aria-pressed', String(state.motionSource === 'fencing'));
  renderMovementAssessment(frames);
  renderReviewMoments(frames);
  drawMotionChart();
}

function drawMotionChart() {
  const frames = motionFrames(), metric = $('motion-metric').value;
  const w = motionChart.width, h = motionChart.height;
  motionCtx.clearRect(0, 0, w, h);
  motionCtx.fillStyle = '#0b2229'; motionCtx.fillRect(0, 0, w, h);
  const pad = { left: 48, right: 20, top: 20, bottom: 34 };
  const values = frames.map(frame => frame[metric]).filter(Number.isFinite);
  if (!values.length) { motionCtx.fillStyle = '#819083'; motionCtx.font = '14px Arial'; motionCtx.fillText('No measurements yet', 34, h / 2); if (typeof drawTelemetryCharts === 'function') drawTelemetryCharts(); return; }
  const min = metric === 'speed' ? 0 : Math.floor(values.reduce((lowest, value) => Math.min(lowest, value), Infinity) / 10) * 10;
  const max = Math.max(min + 1, Math.ceil(values.reduce((highest, value) => Math.max(highest, value), -Infinity) / 10) * 10);
  const start = frames[0].time, end = Math.max(start + 0.01, frames[frames.length - 1].time);
  const xOf = time => pad.left + (time - start) / (end - start) * (w - pad.left - pad.right);
  const yOf = value => h - pad.bottom - (value - min) / (max - min) * (h - pad.top - pad.bottom);
  motionCtx.strokeStyle = '#315258'; motionCtx.lineWidth = 1;
  motionCtx.fillStyle = '#a6bdba'; motionCtx.font = '11px Arial';
  for (let i = 0; i <= 4; i++) {
    const value = min + (max - min) * i / 4, y = yOf(value);
    motionCtx.beginPath(); motionCtx.moveTo(pad.left, y); motionCtx.lineTo(w - pad.right, y); motionCtx.stroke();
    motionCtx.fillText(value.toFixed(metric === 'speed' ? 1 : 0), 7, y + 4);
  }
  motionCtx.fillText(timecode(start), pad.left, h - 10);
  motionCtx.fillText(timecode(end), w - 92, h - 10);
  motionCtx.strokeStyle = '#f4e8bb'; motionCtx.lineWidth = 2; motionCtx.beginPath();
  let drawing = false;
  for (const frame of frames) {
    const value = frame[metric];
    if (!Number.isFinite(value)) { drawing = false; continue; }
    const x = xOf(frame.time), y = yOf(value);
    if (drawing) motionCtx.lineTo(x, y); else motionCtx.moveTo(x, y);
    drawing = true;
  }
  motionCtx.stroke();
  for (const moment of reviewMoments) {
    const x = xOf(moment.time);
    motionCtx.strokeStyle = moment.kind === 'peak' ? '#f4e8bb' : '#e06b66';
    motionCtx.setLineDash([3, 4]); motionCtx.lineWidth = 1;
    motionCtx.beginPath(); motionCtx.moveTo(x, pad.top); motionCtx.lineTo(x, h - pad.bottom); motionCtx.stroke();
  }
  motionCtx.setLineDash([]);
  const cursor = xOf(Math.max(start, Math.min(end, video.currentTime || 0)));
  motionCtx.strokeStyle = '#e06b66'; motionCtx.lineWidth = 1;
  motionCtx.beginPath(); motionCtx.moveTo(cursor, pad.top); motionCtx.lineTo(cursor, h - pad.bottom); motionCtx.stroke();
  if (typeof drawTelemetryCharts === 'function') drawTelemetryCharts();
}

function renderMotionAt(time) {
  const frames = motionFrames();
  if (!frames.length) { $('video-insights').classList.add('hidden'); return; }
  const frame = nearestMotionFrame(frames, time);
  state.pose = state.motionSource === 'local' && frame?.pose ? { time: video.currentTime, landmarks: frame.pose } : null;
  $('save-reference-btn').disabled = !state.pose || frame.elbow == null;
  drawPose();
  if (typeof drawFencingOverlay === 'function') drawFencingOverlay(frame);
  const frameKey = frame ? `${state.motionSource}:${frame.time}` : '';
  if (frameKey !== lastRenderedFrameKey) {
    lastRenderedFrameKey = frameKey;
    $('motion-current').innerHTML = frame ? `<span><b>${timecode(frame.time)}</b></span><span>Elbow <b>${metricText(frame.elbow, 'elbow')}</b></span><span>Shoulder <b>${metricText(frame.shoulder, 'shoulder')}</b></span><span>Torso tilt <b>${metricText(frame.torso, 'torso')}</b></span><span>Throwing-hand speed <b>${metricText(frame.speed, 'speed')}</b></span>` : 'No measured frame at this time.';
    $('video-insights').classList.toggle('hidden', !frame?.detected);
    if (frame?.detected) {
      $('video-elbow').textContent = metricText(frame.elbow, 'elbow');
      $('video-speed').textContent = metricText(frame.speed, 'speed');
      $('video-speed-source').textContent = state.motionSource === 'fencing' ? '3D wrist speed · not ball speed' : 'Run FencingAI for wrist speed in m/s';
    }
  }
  if (performance.now() - lastChartDraw > 120) { lastChartDraw = performance.now(); drawMotionChart(); }
}

function cancelReplayCallback() {
  if (replayCallback != null && video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(replayCallback);
  replayCallback = null;
}

function scheduleReplayCallback() {
  if (motionScan || replayCallback != null || video.paused || !motionFrames().length || !video.requestVideoFrameCallback) return;
  replayCallback = video.requestVideoFrameCallback((_, metadata) => {
    replayCallback = null;
    if (!motionScan) renderMotionAt(metadata.mediaTime);
    scheduleReplayCallback();
  });
}

function stopMotionScan(reason = 'stopped') {
  const session = motionScan;
  if (!session) return;
  motionScan = null;
  session.active = false;
  if (session.callbackId != null) video.cancelVideoFrameCallback(session.callbackId);
  video.removeEventListener('ended', session.onEnded);
  video.removeEventListener('error', session.onError);
  video.removeEventListener('pause', session.onPause);
  video.pause();
  video.playbackRate = session.rate;
  video.muted = session.muted;
  state.motionLocal.complete = reason === 'complete';
  $('stop-scan-btn').classList.add('hidden');
  const frames = state.motionLocal.frames.length, skipped = state.motionLocal.skipped;
  $('scan-status').textContent = reason === 'complete' ? `Measured ${frames} presented frames across the clip. ${skipped} presented frames were missed during processing.` : reason === 'stopped' ? `Stopped after ${frames} measured frames. ${skipped} presented frames were missed.` : 'Full-video scan stopped because playback failed.';
  renderMotionSummary();
  if (typeof snapshotActiveTrial === 'function') snapshotActiveTrial();
  session.resolve(reason);
}

async function scanFullVideo() {
  if (analysisBusy) { notify('Finish the current analysis first.'); return; }
  if (!state.file || video.readyState < 2 || knownVideoDuration() <= 0) { notify('Load a playable video first.'); return; }
  if (!video.requestVideoFrameCallback || !video.cancelVideoFrameCallback) { $('scan-status').textContent = 'This browser cannot scan presented frames. Try a current Chrome, Edge, Firefox, or Safari.'; return; }
  analysisBusy = true;
  const run = analysisRun;
  cancelReplayCallback();
  video.pause();
  state.motionLocal = { frames: [], skipped: 0, complete: false };
  state.motionSource = 'local';
  lastRenderedFrameKey = '';
  $('video-insights').classList.add('hidden');
  $('scan-video-btn').disabled = true;
  $('play-analysis-btn').disabled = true;
  $('playback-speed').disabled = true;
  for (const id of ['play-btn', 'back-btn', 'forward-btn', 'back-five-btn', 'forward-five-btn', 'timeline', 'analyze-btn', 'analyze-throw-btn', 'angle-btn', 'grid-btn']) $(id).disabled = true;
  renderPhases();
  $('scan-status').textContent = 'Loading pose model…';
  $('scan-progress-fill').style.width = '0%';
  renderMotionSummary();
  try {
    const model = await setPoseMode('VIDEO');
    if (run !== analysisRun) return;
    await seekToFrame(0);
    if (run !== analysisRun) return;
    const session = { active: true, callbackId: null, lastPresented: null, timestampBase: poseTimestampMs + 1, rate: video.playbackRate, muted: video.muted, resolve: null, onEnded: null, onError: null, onPause: null };
    motionScan = session;
    video.muted = true;
    try { video.playbackRate = 0.25; } catch (_) { video.playbackRate = 0.5; }
    $('stop-scan-btn').classList.remove('hidden');
    $('scan-status').textContent = 'Scanning video frames…';
    await new Promise(resolve => {
      session.resolve = resolve;
      session.onEnded = () => stopMotionScan('complete');
      session.onError = () => stopMotionScan('error');
      session.onPause = () => { if (session.active) stopMotionScan(video.ended ? 'complete' : 'stopped'); };
      video.addEventListener('ended', session.onEnded);
      video.addEventListener('error', session.onError);
      video.addEventListener('pause', session.onPause);
      const onFrame = (_, metadata) => {
        if (!session.active || run !== analysisRun) return;
        try {
          if (session.lastPresented != null) state.motionLocal.skipped += Math.max(0, metadata.presentedFrames - session.lastPresented - 1);
          session.lastPresented = metadata.presentedFrames;
          const time = metadata.mediaTime;
          const frames = state.motionLocal.frames;
          if (!frames.length || time > frames[frames.length - 1].time + 0.0005) {
            const stamp = Math.max(poseTimestampMs + 1, session.timestampBase + Math.round(time * 1000));
            poseTimestampMs = stamp;
            const result = model.detectForVideo(video, stamp);
            const pose = compactPose(result.landmarks?.[0]);
            const world = result.worldLandmarks?.[0]?.map(p=>({x:p.x,y:p.y,z:p.z})) || null;
            const previous = frames[frames.length - 1];
            const frame = { time, pose, world, detected: Boolean(pose), ...localMetrics(pose, previous, time) };
            frames.push(frame);
            state.pose = pose ? { time: video.currentTime, landmarks: pose } : null;
            drawPose();
            if (frames.length % 6 === 0) {
              $('scan-status').textContent = `Scanning ${timecode(time)} / ${timecode(knownVideoDuration())} · ${frames.length} frames measured`;
              $('scan-progress-fill').style.width = `${Math.min(100, time / knownVideoDuration() * 100)}%`;
              if (frames.length % 30 === 0) renderMotionSummary();
            }
          }
          if (session.active) session.callbackId = video.requestVideoFrameCallback(onFrame);
        } catch (_) { stopMotionScan('error'); }
      };
      session.callbackId = video.requestVideoFrameCallback(onFrame);
      video.play().catch(() => stopMotionScan('error'));
    });
  } catch (_) {
    if (run === analysisRun) $('scan-status').textContent = 'Could not load the pose model or scan this video. Check your connection and try again.';
    stopMotionScan('error');
  } finally {
    try { await setPoseMode('IMAGE'); } catch (_) { /* The next analysis will retry. */ }
    analysisBusy = false;
    if (run === analysisRun && state.file) {
      for (const id of ['play-btn', 'back-btn', 'forward-btn', 'back-five-btn', 'forward-five-btn', 'timeline', 'analyze-btn', 'angle-btn', 'grid-btn']) $(id).disabled = false;
      $('scan-video-btn').disabled = false;
      $('playback-speed').disabled = false;
      if (state.motionLocal.complete) { video.currentTime = 0; $('scan-progress-fill').style.width = '100%'; }
    }
    renderPhases();
    renderMotionSummary();
    renderMotionAt(video.currentTime || 0);
  }
}

function resetMotionAnalysis() {
  stopMotionScan('stopped');
  cancelReplayCallback();
  state.motionLocal = { frames: [], skipped: 0, complete: false };
  state.motionFencing = null;
  state.motionSource = 'local';
  $('scan-video-btn').disabled = true;
  $('play-analysis-btn').disabled = true;
  $('stop-scan-btn').classList.add('hidden');
  $('scan-status').textContent = 'Load or record a video to scan its presented frames.';
  $('scan-progress-fill').style.width = '0%';
  $('motion-current').textContent = 'Scrub the video after a scan to see measurements at each frame.';
  $('video-insights').classList.add('hidden');
  lastRenderedFrameKey = '';
  if (typeof resetFencingAnalysis === 'function') resetFencingAnalysis();
  renderMotionSummary();
}

function refreshMotionMeasurements() {
  const frames = state.motionLocal.frames;
  for (let i = 0; i < frames.length; i++) Object.assign(frames[i], localMetrics(frames[i].pose, frames[i - 1], frames[i].time));
  if (typeof refreshFencingMeasurements === 'function') refreshFencingMeasurements();
  lastRenderedFrameKey = '';
  renderMotionSummary();
  renderMotionAt(video.currentTime || 0);
}

function exportMotionData() {
  const frames = motionFrames();
  return frames.length ? { source: state.motionSource === 'fencing' ? 'FencingAI Pose API 3D' : 'MediaPipe local 2D', speedUnits: motionUnit(), skippedPresentedFrames: state.motionSource === 'local' ? state.motionLocal.skipped : null, reviewMoments: reviewMoments.map(moment => ({ timeSeconds: moment.time, title: moment.title, detail: moment.detail, kind: moment.kind })), frames: frames.map(frame => ({ timeSeconds: frame.time, poseDetected: frame.detected, interpolated: Boolean(frame.interpolated), elbowDegrees: frame.elbow, shoulderDegrees: frame.shoulder, torsoTiltDegrees: frame.torso, shoulderHipSeparationDegrees: frame.separation, wristSpeed: frame.speed, jointPositionsMeters: state.motionSource==='fencing'?frame.joints:undefined })) } : null;
}

$('scan-video-btn').addEventListener('click', scanFullVideo);
$('stop-scan-btn').addEventListener('click', () => stopMotionScan('stopped'));
$('play-analysis-btn').addEventListener('click', async () => { if (!motionFrames().length || !state.file) return; video.pause(); video.currentTime = motionFrames()[0].time; try { await video.play(); } catch (_) { notify('Could not play this video.'); } });
$('review-moments-list').addEventListener('click', event => { const button = event.target.closest('[data-review-index]'); if (!button || !state.file) return; const moment = reviewMoments[Number(button.dataset.reviewIndex)]; if (!moment) return; video.pause(); video.currentTime = moment.time; $('video').scrollIntoView({ behavior: 'smooth', block: 'center' }); });
$('motion-metric').addEventListener('change', drawMotionChart);
$('motion-local-source').addEventListener('click', () => { if (!state.motionLocal.frames.length) return; state.motionSource = 'local'; renderMotionSummary(); renderMotionAt(video.currentTime || 0); scheduleReplayCallback(); });
$('motion-fencing-source').addEventListener('click', () => { if (!state.motionFencing?.frames.length) return; state.motionSource = 'fencing'; renderMotionSummary(); renderMotionAt(video.currentTime || 0); scheduleReplayCallback(); });
motionChart.addEventListener('click', event => { const frames = motionFrames(); if (!frames.length || motionScan) return; const rect = motionChart.getBoundingClientRect(); const fraction = Math.max(0, Math.min(1, ((event.clientX - rect.left) / rect.width - 0.048) / 0.932)); video.pause(); video.currentTime = frames[0].time + fraction * (frames[frames.length - 1].time - frames[0].time); });
video.addEventListener('play', scheduleReplayCallback);
video.addEventListener('pause', cancelReplayCallback);
video.addEventListener('seeked', () => renderMotionAt(video.currentTime));
video.addEventListener('timeupdate', () => renderMotionAt(video.currentTime));
new ResizeObserver(() => { if (typeof resizeFencingCanvas === 'function') resizeFencingCanvas(); }).observe($('fencing-canvas'));
renderMotionSummary();
