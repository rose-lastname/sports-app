// The same-origin demo backend adds the private FencingAI key to requests.
const FENCING_API = './api/fencing';
const fencingCanvas = $('fencing-canvas');
const fencingCtx = fencingCanvas.getContext('2d');
let fencingPeople = [];
let fencingPrice = null;
let fencingBusy = false;
let fencingGeneration = 0;
let fencingBackendReady = false;

function fencingStatus(message) { $('fencing-status').textContent = message; }
function fencingBackendMessage() { return fencingBackendReady ? 'Backend connected. Load a video, then find the athlete and preview the token cost.' : 'FencingAI needs the local backend. Run node server.js with POSE_API_KEY or POSE_API_ENV_FILE set; GitHub Pages runs the local 2D demo only.'; }
async function checkFencingBackend() {
  try {
    const response = await fetch(`${FENCING_API}/status`, { cache: 'no-store' });
    const data = await response.json();
    fencingBackendReady = response.ok && data.configured === true;
  } catch (_) { fencingBackendReady = false; }
  fencingStatus(fencingBackendMessage());
  updateFencingButtons();
}
function fencingSettings() {
  const duration=knownVideoDuration();
  const start = Number($('fencing-start').value), end = Number($('fencing-end').value), fps = Number($('fencing-fps').value);
  if (!state.file || !Number.isFinite(duration) || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end > duration + 0.05 || end - start > 60.001 || ![10, 15, 30].includes(fps)) return null;
  return { start, end, fps };
}
function selectedPerson() { const value = $('fencing-person').value; return value === '' ? null : fencingPeople[Number(value)] || null; }
function fencingSignature() { return JSON.stringify({ settings: fencingSettings(), target: selectedPerson()?.target }); }
function updateFencingButtons() {
  const ready = Boolean(state.file && fencingBackendReady && fencingSettings() && !fencingBusy);
  $('fencing-standard-btn').disabled=!state.file||fencingBusy;
  $('fencing-people-btn').disabled = !ready;
  $('fencing-person').disabled = !fencingPeople.length || fencingBusy;
  $('fencing-price-btn').disabled = !ready || !selectedPerson();
  $('fencing-run-btn').disabled = !ready || !selectedPerson() || !fencingPrice || fencingPrice.signature !== fencingSignature();
}
function invalidateFencingPrice() { fencingPrice = null; updateFencingButtons(); }

async function fencingRequest(path, options = {}) {
  const response = await fetch(`${FENCING_API}${path}`, { ...options, headers: { 'X-ThrowLab-Request': '1', ...(options.headers || {}) } });
  let data;
  try { data = await response.json(); } catch (_) { data = {}; }
  if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : typeof data.error === 'string' ? data.error : `FencingAI returned ${response.status}.`);
  return data;
}

async function findFencingPeople() {
  if (!state.file || !fencingBackendReady || !fencingSettings()) { fencingStatus('Load a video, start the backend, and choose a valid time range first.'); return; }
  const generation = ++fencingGeneration;
  fencingBusy = true; fencingPeople = []; fencingPrice = null; updateFencingButtons();
  fencingStatus('Sending one frame to FencingAI to find the athlete…');
  try {
    const body = new FormData(); body.append('video', state.file); body.append('t', String(fencingSettings().start));
    const data = await fencingRequest('/v1/people', { method: 'POST', body });
    if (generation !== fencingGeneration) return;
    const people = data.people || data.result?.people || [];
    fencingPeople = people.map((person, index) => ({ label: String(person.label || person.name || `Person ${index + 1}`), target: typeof person.target === 'string' ? JSON.parse(person.target) : person.target || (Number.isFinite(person.x) && Number.isFinite(person.y) ? { x: person.x, y: person.y, t: fencingSettings().start } : null) })).filter(person => person.target);
    $('fencing-person').innerHTML = '<option value="">Choose athlete</option>' + fencingPeople.map((person, index) => `<option value="${index}">${person.label.replace(/[<>&"']/g, '')}</option>`).join('');
    const image = data.image_jpeg_base64 || data.result?.image_jpeg_base64;
    $('fencing-people-image').classList.toggle('hidden', !image);
    if (image && /^[A-Za-z0-9+/=]+$/.test(image)) $('fencing-people-image').src = `data:image/jpeg;base64,${image}`;
    fencingStatus(fencingPeople.length ? `Found ${fencingPeople.length} athlete${fencingPeople.length === 1 ? '' : 's'}. Choose one, then preview the token cost.` : 'No athlete found. Try a frame where the full body is visible.');
  } catch (error) { if (generation === fencingGeneration) fencingStatus(`Could not find athletes: ${error.message}. You can still import a FencingAI result JSON.`); }
  finally { if (generation === fencingGeneration) { fencingBusy = false; updateFencingButtons(); } }
}

async function previewFencingPrice() {
  const settings = fencingSettings();
  if (!settings || !selectedPerson()) return;
  const generation = fencingGeneration;
  fencingBusy = true; updateFencingButtons(); fencingStatus('Checking FencingAI token cost…');
  try {
    const params = new URLSearchParams({ seconds: String(settings.end - settings.start), fps: String(settings.fps), people: '1', sword: 'false' });
    const data = await fencingRequest(`/v1/price?${params}`);
    if (generation !== fencingGeneration) return;
    const tokens = Number(data.tokens ?? data.estimated_tokens ?? data.cost_tokens ?? data.total_tokens ?? data.price?.tokens ?? data.estimate?.tokens);
    if (!Number.isFinite(tokens)) throw new Error('The price response did not include a token total');
    fencingPrice = { tokens, signature: fencingSignature() };
    fencingStatus(`Estimated cost: ${tokens.toLocaleString()} FencingAI tokens for ${settings.end - settings.start}s at ${settings.fps} fps. Run 3D analysis to submit the video.`);
  } catch (error) { if (generation === fencingGeneration) fencingStatus(`Could not preview cost: ${error.message}. No job was submitted.`); }
  finally { if (generation === fencingGeneration) { fencingBusy = false; updateFencingButtons(); } }
}

function jointIndex(names, name) {
  const exact = names.findIndex(item => item === name);
  return exact >= 0 ? exact : names.findIndex(item => item.endsWith(`_${name}`));
}
function joint3dAngle(a, b, c) {
  if (![a, b, c].every(point => Array.isArray(point) && point.length >= 3 && point.slice(0, 3).every(Number.isFinite))) return null;
  const u = a.slice(0, 3).map((value, i) => value - b[i]), v = c.slice(0, 3).map((value, i) => value - b[i]);
  const length = Math.hypot(...u) * Math.hypot(...v);
  return length ? Math.acos(Math.max(-1, Math.min(1, u.reduce((sum, value, i) => sum + value * v[i], 0) / length))) * 180 / Math.PI : null;
}
function fencingMetrics(frame, previous, names) {
  if(!frame.detected||frame.interpolated)return {elbow:null,shoulder:null,knee:null,torso:null,speed:null,separation:null};
  const side = $('hand-select').value;
  const shoulderIndex = jointIndex(names, `${side}_shoulder`), elbowIndex = jointIndex(names, `${side}_elbow`), wristIndex = jointIndex(names, `${side}_wrist`), hipIndex = jointIndex(names, `${side}_hip`);
  const shoulder = frame.joints?.[shoulderIndex], elbow = frame.joints?.[elbowIndex], wrist = frame.joints?.[wristIndex], hip = frame.joints?.[hipIndex];
  const elbowAngle = joint3dAngle(shoulder, elbow, wrist);
  const shoulderAngle = joint3dAngle(hip, shoulder, elbow);
  let torso = null, speed = null, separation = null;
  const ls = frame.joints?.[jointIndex(names, 'left_shoulder')], rs = frame.joints?.[jointIndex(names, 'right_shoulder')];
  const lh = frame.joints?.[jointIndex(names, 'left_hip')], rh = frame.joints?.[jointIndex(names, 'right_hip')];
  if ([ls, rs, lh, rh].every(point => Array.isArray(point) && point.length >= 3 && point.slice(0, 3).every(Number.isFinite))) {
    const a = [rs[0] - ls[0], rs[2] - ls[2]], b = [rh[0] - lh[0], rh[2] - lh[2]];
    separation = Math.round(Math.abs(Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1])) * 180 / Math.PI);
  }
  if (Array.isArray(shoulder) && Array.isArray(hip)) {
    const dx = shoulder[0] - hip[0], dy = shoulder[1] - hip[1], dz = shoulder[2] - hip[2];
    torso = Math.round(Math.atan2(Math.hypot(dx, dz), Math.abs(dy)) * 180 / Math.PI);
  }
  const oldWrist = previous?.joints?.[wristIndex], dt = frame.time - (previous?.time ?? frame.time);
  if (previous?.detected && !frame.interpolated && !previous?.interpolated && [wrist, oldWrist].every(point => Array.isArray(point) && point.slice(0, 3).every(Number.isFinite)) && dt > 0.001 && dt < 0.5) speed = Math.hypot(...wrist.slice(0, 3).map((value, i) => value - oldWrist[i])) / dt;
  const knee=joint3dAngle(hip,frame.joints?.[jointIndex(names, `${side}_knee`)],frame.joints?.[jointIndex(names, `${side}_ankle`)]);
  return { elbow: elbowAngle, shoulder: shoulderAngle, knee, torso, speed, separation };
}

function importFencingResult(payload, requestedStart = Number($('fencing-start').value) || 0) {
  if (!state.file) throw new Error('Load the matching video before importing its result');
  const root = payload.result || payload;
  if(root.model&&root.model!=='fencingai')throw new Error('Standard-unit analysis requires a FencingAI model result, not a local-model export');
  const result = !root.frames && Array.isArray(root.people) ? root.people[0] : root;
  const jointNames = result?.joint_names || root.joint_names;
  if (!result || !Array.isArray(result.frames) || !Array.isArray(jointNames) || !result.frames.length) throw new Error('This JSON does not contain FencingAI pose frames and joint names');
  const names = jointNames.map(name => String(name).toLowerCase().replace(/[ -]/g, '_'));
  const firstTime = Number(result.frames[0].t ?? result.frames[0].time);
  const offset = requestedStart > 0 && firstTime < requestedStart - 0.2 ? requestedStart : 0;
  const frames = result.frames.map(frame => ({ time: Number(frame.t ?? frame.time) + offset, joints: frame.joints, points: frame.joints_2d, interpolated: frame.interpolated === true, detected: frame.detected !== false && Array.isArray(frame.joints) && frame.joints.length > 0 })).filter(frame => Number.isFinite(frame.time)).sort((a, b) => a.time - b.time);
  if (!frames.length) throw new Error('No timestamped pose frames were found');
  for (let i = 0; i < frames.length; i++) Object.assign(frames[i], fencingMetrics(frames[i], frames[i - 1], names));
  state.motionFencing = { frames, names, skeleton: result.skeleton || root.skeleton || [], fps: result.video?.fps || root.video?.fps || 30 };
  state.motionSource = 'fencing';
  lastRenderedFrameKey = '';
  renderMotionSummary();
  renderFencingExerciseReview(frames);
  renderMotionAt(video.currentTime || 0);
  if (typeof snapshotActiveTrial === 'function') snapshotActiveTrial();
  fencingStatus(`Loaded ${frames.length} FencingAI 3D frames. Play or scrub the video to see the overlay and measurements.`);
  activateWorkspaceTab('motion');
  $('workspace-tabs').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function runFencingAnalysis() {
  const settings = fencingSettings(), person = selectedPerson();
  if (!settings || !person || !fencingPrice || fencingPrice.signature !== fencingSignature()) return;
  const generation = ++fencingGeneration;
  fencingBusy = true; updateFencingButtons();
  $('fencing-progress').hidden=false;$('fencing-progress').removeAttribute('value');
  fencingStatus(`Uploading video to FencingAI. Estimated cost: ${fencingPrice.tokens.toLocaleString()} tokens…`);
  try {
    const body = new FormData();
    body.append('video', state.file); body.append('target', JSON.stringify(person.target));
    body.append('fps', String(settings.fps)); body.append('start', String(settings.start)); body.append('end', String(settings.end)); body.append('sword', 'false');
    const submitted = await fencingRequest('/v1/pose3d', { method: 'POST', body });
    if (generation !== fencingGeneration) return;
    if (!submitted.job_id) throw new Error('FencingAI did not return a job ID');
    let job;
    do {
      fencingStatus(`FencingAI job ${submitted.status || 'queued'}${submitted.jobs_ahead != null ? ` · ${submitted.jobs_ahead} ahead` : ''}. Waiting for 3D joints…`);
      await new Promise(resolve => setTimeout(resolve, 3000));
      if (generation !== fencingGeneration) return;
      job = await fencingRequest(`/v1/jobs/${encodeURIComponent(submitted.job_id)}`);
      if (generation !== fencingGeneration) return;
      submitted.status = job.status;
      if(Number.isFinite(job.progress))$('fencing-progress').value=Math.max(0,Math.min(100,job.progress*100));
    } while (['queued', 'running', 'processing', 'pending'].includes(job.status));
    if (job.status !== 'done') throw new Error(job.message || `Job ended with status ${job.status}`);
    importFencingResult(job, settings.start);$('fencing-progress').value=100;
  } catch (error) { if (generation === fencingGeneration) fencingStatus(`3D analysis unavailable: ${error.message}. You can also run the starter script and import its result JSON.`); }
  finally { if (generation === fencingGeneration) { fencingBusy = false; updateFencingButtons(); } }
}

function resizeFencingCanvas() {
  const rect = fencingCanvas.getBoundingClientRect(), scale = window.devicePixelRatio || 1;
  fencingCanvas.width = Math.round(rect.width * scale); fencingCanvas.height = Math.round(rect.height * scale);
  fencingCtx.setTransform(scale, 0, 0, scale, 0, 0);
  drawFencingOverlay(nearestMotionFrame(state.motionFencing?.frames || [], video.currentTime || 0));
}
function drawFencingOverlay(frame) {
  const w = fencingCanvas.clientWidth, h = fencingCanvas.clientHeight;
  fencingCtx.clearRect(0, 0, w, h);
  if (state.motionSource !== 'fencing' || !frame?.detected || !Array.isArray(frame.points) || !video.videoWidth) return;
  const scale = Math.min(w / video.videoWidth, h / video.videoHeight);
  const left = (w - video.videoWidth * scale) / 2, top = (h - video.videoHeight * scale) / 2;
  const normalized = frame.points.some(raw => { const x = Array.isArray(raw) ? raw[0] : raw?.u, y = Array.isArray(raw) ? raw[1] : raw?.v; return Number.isFinite(x) && Number.isFinite(y) && (x > 2 || y > 2); }) === false;
  const point = index => { const raw = frame.points[index]; const x = Array.isArray(raw) ? raw[0] : raw?.u, y = Array.isArray(raw) ? raw[1] : raw?.v; return Number.isFinite(x) && Number.isFinite(y) ? { x: left + x * (normalized ? video.videoWidth * scale : scale), y: top + y * (normalized ? video.videoHeight * scale : scale) } : null; };
  fencingCtx.strokeStyle = '#f3e4aa'; fencingCtx.lineWidth = 2.5; fencingCtx.lineCap = 'round';
  if ($('overlay-bones').checked) for (const edge of state.motionFencing.skeleton) { if (!Array.isArray(edge) || edge.length < 2) continue; const [a, b] = edge; const p = point(a), q = point(b); if (!p || !q) continue; fencingCtx.beginPath(); fencingCtx.moveTo(p.x, p.y); fencingCtx.lineTo(q.x, q.y); fencingCtx.stroke(); }
  if ($('overlay-joints').checked) for (let i = 0; i < frame.points.length; i++) { const p = point(i); if (!p) continue; fencingCtx.beginPath(); fencingCtx.arc(p.x, p.y, 3, 0, Math.PI * 2); fencingCtx.fillStyle = '#fff2c7'; fencingCtx.fill(); }
  const elbow = point(jointIndex(state.motionFencing.names, `${$('hand-select').value}_elbow`));
  if (elbow && frame.elbow != null && ($('overlay-bones').checked || $('overlay-joints').checked)) {
    const label = `${frame.elbow.toFixed(1)}° elbow · 3D`;
    fencingCtx.font = '700 12px Arial'; const width = fencingCtx.measureText(label).width + 14;
    const x = Math.min(Math.max(elbow.x + 10, 5), Math.max(5, w - width - 5)), y = Math.min(Math.max(elbow.y - 30, 5), Math.max(5, h - 25));
    fencingCtx.fillStyle = '#10232be8'; fencingCtx.fillRect(x, y, width, 23);
    fencingCtx.fillStyle = '#d8f5ff'; fencingCtx.fillText(label, x + 7, y + 16);
  }
}

function refreshFencingMeasurements() {
  const analysis = state.motionFencing;
  if (!analysis) return;
  for (let i = 0; i < analysis.frames.length; i++) Object.assign(analysis.frames[i], fencingMetrics(analysis.frames[i], analysis.frames[i - 1], analysis.names));
}
function resetFencingAnalysis() {
  $('fencing-progress').hidden=true;
  $('fencing-exercise-review').hidden=true;
  fencingGeneration++;
  fencingBusy = false; fencingPeople = []; fencingPrice = null;
  $('fencing-person').innerHTML = '<option value="">Choose athlete</option>';
  $('fencing-people-image').classList.add('hidden');
  $('fencing-people-image').removeAttribute('src');
  fencingStatus(fencingBackendMessage());
  updateFencingButtons();
  drawFencingOverlay(null);
}

for (const id of ['fencing-start', 'fencing-end', 'fencing-fps']) $(id).addEventListener('input', invalidateFencingPrice);
$('fencing-person').addEventListener('change', invalidateFencingPrice);
$('fencing-people-btn').addEventListener('click', findFencingPeople);
$('fencing-price-btn').addEventListener('click', previewFencingPrice);
$('fencing-run-btn').addEventListener('click', runFencingAnalysis);
$('fencing-import-input').addEventListener('change', async event => {
  const file = event.target.files[0]; event.target.value = '';
  if (!file) return;
  try { importFencingResult(JSON.parse(await file.text())); }
  catch (error) { fencingStatus(`Could not import result: ${error.message}.`); }
});
video.addEventListener('loadedmetadata', () => {
  if (knownVideoDuration()>0) { $('fencing-start').value = '0'; $('fencing-end').value = String(Math.min(knownVideoDuration(), 60).toFixed(1)); }
  invalidateFencingPrice();
});
updateFencingButtons();
checkFencingBackend();

function renderFencingExerciseReview(frames){
  const panel=$('fencing-exercise-review');panel.replaceChildren();
  const exercise=state.source?.exercise;
  panel.hidden=!['squat','pushup'].includes(exercise);if(panel.hidden)return;
  const metric=exercise==='squat'?'knee':'elbow';
  let ready=false,bottom=null,last=null;const reps=[];
  for(const frame of frames){
    const angle=frame[metric];
    if(!frame.detected||frame.interpolated||!Number.isFinite(angle)||(last!==null&&frame.time-last>.5)){ready=false;bottom=null;last=frame.time;continue;}
    last=frame.time;
    if(!bottom&&angle>155)ready=true;
    if(ready&&!bottom&&angle<110)bottom={time:frame.time,angle};
    else if(bottom){
      if(angle<bottom.angle)bottom={time:frame.time,angle};
      if(angle>155){reps.push(bottom);bottom=null;ready=false;}
    }
  }
  const title=document.createElement('h3');title.textContent=`FencingAI ${exercise==='squat'?'squat':'push-up'} review · ${reps.length} bend/return cycles`;panel.append(title);
  const note=document.createElement('p');note.textContent='Cycles use 3D joint angles, excluding missing and interpolated frames. Check each movement in the video; these thresholds are not a validated form grade.';panel.append(note);
  for(const [i,rep] of reps.entries()){
    const button=document.createElement('button');button.type='button';button.textContent=`Rep ${i+1} · ${timecode(rep.time)} · ${metric} ${rep.angle.toFixed(1)}°`;
    button.addEventListener('click',()=>{video.pause();video.currentTime=rep.time;});panel.append(button);
  }
}

$('fencing-standard-btn').addEventListener('click',()=>{if(!state.file)return;activateWorkspaceTab('fencing');$('fencing-panel').scrollIntoView({behavior:'smooth',block:'start'});checkFencingBackend();});
document.addEventListener('throwlab:video-loaded',updateFencingButtons);
document.addEventListener('throwlab:video-removed',updateFencingButtons);
