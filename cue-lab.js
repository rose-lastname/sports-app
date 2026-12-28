// Coach-led, within-session comparison. Uses saved trials; no inference contract changes.
const CUE_STORAGE_KEY = 'throwlab-cue-lab-v1';
let cueSession = { cue: '', assignments: {} };
try {
  const saved = JSON.parse(localStorage.getItem(CUE_STORAGE_KEY) || 'null');
  if (saved && typeof saved === 'object') cueSession = { cue: String(saved.cue || ''), assignments: saved.assignments || {} };
} catch (_) { /* Browser storage may be unavailable. */ }
const cueChart = $('cue-chart');
const cueContext = cueChart.getContext('2d');
let cueRefreshPending = false;

function cueSave() {
  try { localStorage.setItem(CUE_STORAGE_KEY, JSON.stringify(cueSession)); }
  catch (_) { notify('Cue Lab could not save in browser storage.'); }
}
function cueMedian(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
function cueNumber(value, digits = 0) { return Number.isFinite(value) ? value.toFixed(digits) : '—'; }
function cueAssignment(trial) { return cueSession.assignments[trial.id] || { group: '', target: '', radar: '' }; }
function cueFrames(trial) { return trial.motionFencing?.frames || []; }
function cueCoverage(trial) {
  const frames = cueFrames(trial);
  return frames.length ? frames.filter(frame => frame.detected && !frame.interpolated).length / frames.length : null;
}
function cueReleaseFrame(trial) {
  const release = trial.events?.['ball-release'];
  const frame=Number.isFinite(release)?nearestMotionFrame(cueFrames(trial),release):null;
  return frame&&Math.abs(frame.time-release)<=.2?frame:null;
}
function cueRecord(trial) {
  const release = trial.events?.['ball-release'];
  const stride = trial.events?.stride;
  const frame = cueReleaseFrame(trial);
  const assignment = cueAssignment(trial);
  return {
    elbow: frame?.detected && !frame.interpolated ? frame.elbow : null,
    speed: frame?.detected && !frame.interpolated ? frame.speed : null,
    strideToRelease: Number.isFinite(release) && Number.isFinite(stride) && release > stride ? release - stride : null,
    coverage: cueCoverage(trial),
    target: assignment.target,
    radar: assignment.radar === '' ? null : Number(assignment.radar)
  };
}
function cueGroupSummary(group) {
  const records = group.map(cueRecord);
  const scored = records.filter(record => record.target === 'hit' || record.target === 'miss');
  return {
    count: group.length,
    elbow: cueMedian(records.map(record => record.elbow)),
    speed: cueMedian(records.map(record => record.speed)),
    strideToRelease: cueMedian(records.map(record => record.strideToRelease)),
    coverage: cueMedian(records.map(record => record.coverage)),
    radar: cueMedian(records.map(record => record.radar)),
    hits: scored.filter(record => record.target === 'hit').length,
    scored: scored.length
  };
}
function cueMetric(label, baseline, after, unit, digits = 0) {
  const delta = Number.isFinite(baseline) && Number.isFinite(after) ? after - baseline : null;
  return `<div class="cue-result"><span>${label}</span><div><b>${cueNumber(baseline, digits)}${Number.isFinite(baseline) ? unit : ''}</b><span>→</span><b>${cueNumber(after, digits)}${Number.isFinite(after) ? unit : ''}</b></div><small>${Number.isFinite(delta) ? `${delta > 0 ? '+' : ''}${delta.toFixed(digits)}${unit} after` : 'More marked data needed'}</small></div>`;
}
function cueDrawChart(baseline, after, showKinematics) {
  const ctx = cueContext, w = cueChart.width, h = cueChart.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--shell').trim();
  ctx.fillRect(0, 0, w, h);
  const left = 48, right = 18, top = 18, bottom = 34;
  const times = Array.from({ length: 37 }, (_, index) => -0.9 + index * 0.035);
  const series = [baseline, after].map(group => times.map(offset => cueMedian(group.map(trial => {
    const release = trial.events?.['ball-release'];
    const frame = Number.isFinite(release) ? nearestMotionFrame(cueFrames(trial), release + offset) : null;
    return frame?.detected && !frame.interpolated && Math.abs(frame.time-(release+offset))<=.2 ? frame.elbow : null;
  }))));
  const values = series.flat().filter(Number.isFinite);
  if (!showKinematics || !values.length) {
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim();
    ctx.font = '14px DM Sans, sans-serif';
    ctx.fillText('Scan clips and mark Ball Release to align the curves.', 28, h / 2);
    return;
  }
  const min = Math.floor(Math.min(...values) / 20) * 20;
  const max = Math.max(min + 20, Math.ceil(Math.max(...values) / 20) * 20);
  const x = index => left + index / (times.length - 1) * (w - left - right);
  const y = value => h - bottom - (value - min) / (max - min) * (h - top - bottom);
  const line = getComputedStyle(document.documentElement).getPropertyValue('--line').trim();
  ctx.font = '11px DM Sans, sans-serif';
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim();
  ctx.strokeStyle = line;
  for (let tick = 0; tick <= 3; tick++) {
    const value = min + (max - min) * tick / 3, yy = y(value);
    ctx.beginPath(); ctx.moveTo(left, yy); ctx.lineTo(w - right, yy); ctx.stroke();
    ctx.fillText(`${Math.round(value)}°`, 6, yy + 4);
  }
  const zeroIndex = times.findIndex(time => time >= 0);
  ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(x(zeroIndex), top); ctx.lineTo(x(zeroIndex), h - bottom); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillText('−0.9 s', left, h - 10); ctx.fillText('RELEASE', x(zeroIndex) - 21, h - 10); ctx.fillText('+0.4 s', w - 62, h - 10);
  [getComputedStyle(document.documentElement).getPropertyValue('--cream').trim(), getComputedStyle(document.documentElement).getPropertyValue('--red').trim()].forEach((color, groupIndex) => {
    ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = 2.5;
    let connected = false;
    series[groupIndex].forEach((value, index) => {
      if (!Number.isFinite(value)) { connected = false; return; }
      connected ? ctx.lineTo(x(index), y(value)) : ctx.moveTo(x(index), y(value));
      connected = true;
    });
    ctx.stroke();
  });
}
function cueRender() {
  cueRefreshPending = false;
  if ($('cue-panel').hidden) return;
  const existing = new Set(trials.map(trial => trial.id));
  let pruned = false;
  for (const id of Object.keys(cueSession.assignments)) if (!existing.has(id)) { delete cueSession.assignments[id]; pruned = true; }
  if (pruned) cueSave();
  const tbody = $('cue-trials');
  tbody.replaceChildren();
  if (!trials.length) {
    const row = tbody.insertRow(), cell = row.insertCell(); cell.colSpan = 5; cell.textContent = 'Record or load a throw to start.';
  }
  for (const trial of trials) {
    const assignment = cueAssignment(trial), row = tbody.insertRow();
    row.dataset.trial = trial.id;
    const name = row.insertCell(); name.dataset.label = 'Trial';
    const title = document.createElement('strong'); title.textContent = `${trial.number}. ${trial.source?.title || trial.file.name}`;
    const detail = document.createElement('small'); detail.textContent = `${trial.thrower || 'Unnamed thrower'} · ${trial.cameraAngle || 'side'} view`;
    name.append(title, detail);
    const groupCell = row.insertCell(); groupCell.dataset.label = 'Group';
    const groupSelect = document.createElement('select'); groupSelect.dataset.field = 'group'; groupSelect.setAttribute('aria-label', `Group for trial ${trial.number}`);
    for (const [value, label] of [['', 'Unassigned'], ['baseline', 'Baseline'], ['after', 'After cue']]) groupSelect.add(new Option(label, value));
    groupSelect.value = assignment.group || ''; groupCell.append(groupSelect);
    const targetCell = row.insertCell(); targetCell.dataset.label = 'Target';
    const targetSelect = document.createElement('select'); targetSelect.dataset.field = 'target'; targetSelect.setAttribute('aria-label', `Target result for trial ${trial.number}`);
    for (const [value, label] of [['', 'Not scored'], ['hit', 'Hit'], ['miss', 'Miss']]) targetSelect.add(new Option(label, value));
    targetSelect.value = assignment.target || ''; targetCell.append(targetSelect);
    const radarCell = row.insertCell(); radarCell.dataset.label = 'Radar mph';
    const radarInput = document.createElement('input'); radarInput.dataset.field = 'radar'; radarInput.type = 'number'; radarInput.inputMode = 'decimal'; radarInput.min = '0'; radarInput.max = '120'; radarInput.step = '0.1'; radarInput.placeholder = '—'; radarInput.setAttribute('aria-label', `Radar speed in miles per hour for trial ${trial.number}`); radarInput.value = assignment.radar ?? ''; radarCell.append(radarInput);
    const quality = row.insertCell(); quality.dataset.label = 'Tracking';
    const coverage = cueCoverage(trial); quality.textContent = coverage == null ? 'Not scanned' : `${Math.round(coverage * 100)}% pose`;
    if (coverage != null && coverage < 0.7) quality.classList.add('cue-low-quality');
  }
  const baseline = trials.filter(trial => cueAssignment(trial).group === 'baseline');
  const after = trials.filter(trial => cueAssignment(trial).group === 'after');
  $('cue-count').textContent = `${baseline.length} baseline / ${after.length} after`;
  const selected = [...baseline, ...after], warnings = [];
  if (!baseline.length || !after.length) warnings.push('Assign at least one throw to each group.');
  if (baseline.length && baseline.length < 3 || after.length && after.length < 3) warnings.push('Three throws per group give a more useful view of variation.');
  const angles = new Set(selected.map(trial => trial.cameraAngle || 'side'));
  const hands = new Set(selected.map(trial => trial.throwingHand || 'right'));
  const named = new Set(selected.map(trial => (trial.thrower || '').trim().toLowerCase()).filter(Boolean));
  const incompatible = angles.size > 1 || hands.size > 1 || named.size > 1;
  const poorCoverage = selected.some(trial => cueCoverage(trial) != null && cueCoverage(trial) < 0.7);
  const missingScan = selected.some(trial => !cueFrames(trial).length);
  const missingRelease = selected.some(trial => !Number.isFinite(trial.events?.['ball-release']));
  const pauseJointComparison = incompatible || poorCoverage || missingScan || missingRelease;
  if (angles.size > 1) warnings.push('Camera angles differ. Match views before interpreting joint changes.');
  if (hands.size > 1) warnings.push('Throwing hands differ. Compare the same athlete and hand.');
  if (named.size > 1) warnings.push('Thrower names differ. Cue Lab is designed for one athlete at a time.');
  if (selected.some(trial => trial.source?.id?.startsWith('mixkit-'))) warnings.push('Example clips are test footage; use your own before/after throws for a real cue experiment.');
  if (missingScan) warnings.push('Run FencingAI 3D for each assigned clip. Comparisons use the same 3D measurement source.');
  if (poorCoverage) warnings.push('At least one clip has under 70% pose coverage. Refilm it before trusting angle changes.');
  if (missingRelease) warnings.push('Mark Ball Release on each assigned clip for aligned measurements.');
  $('cue-quality').replaceChildren(...warnings.map(message => { const p = document.createElement('p'); p.textContent = message; return p; }));
  if (!warnings.length) $('cue-quality').textContent = 'Comparable setup recorded. Review the clips before drawing a coaching conclusion.';
  const results = $('cue-results');
  if (!baseline.length || !after.length) { results.textContent = ''; cueDrawChart([], [], false); return; }
  const a = cueGroupSummary(baseline), b = cueGroupSummary(after);
  const target = a.scored && b.scored ? `${a.hits}/${a.scored} → ${b.hits}/${b.scored}` : 'Enter hits and misses';
  results.innerHTML = `<div class="cue-result cue-outcome"><span>TARGET HITS</span><b>${target}</b><small>Coach-scored outcome</small></div>${cueMetric('RADAR SPEED', a.radar, b.radar, ' mph', 1)}${pauseJointComparison ? '<div class="cue-guard">Joint comparison is paused. Check camera setup, pose coverage, scan, and release marks above.</div>' : `${cueMetric('ELBOW AT RELEASE', a.elbow, b.elbow, '°')}${cueMetric('STRIDE → RELEASE', a.strideToRelease, b.strideToRelease, ' s', 2)}${cueMetric('WRIST AT RELEASE', a.speed, b.speed, ' m/s', 1)}`}`;
  cueDrawChart(baseline, after, !pauseJointComparison);
}
function cueScheduleRender() {
  if (cueRefreshPending || $('cue-panel').hidden) return;
  cueRefreshPending = true;
  requestAnimationFrame(cueRender);
}
$('cue-text').value = cueSession.cue;
$('cue-text').addEventListener('input', event => { cueSession.cue = event.target.value; cueSave(); });
$('cue-trials').addEventListener('change', event => {
  const field = event.target.dataset.field, id = event.target.closest('tr')?.dataset.trial;
  if (!id || !field) return;
  const assignment = cueSession.assignments[id] || (cueSession.assignments[id] = { group: '', target: '', radar: '' });
  const value = event.target.value;
  if (field === 'group' && value && Object.values(cueSession.assignments).filter(item => item.group === value).length >= 3 && assignment.group !== value) {
    notify('Use up to three throws per group.'); cueScheduleRender(); return;
  }
  assignment[field] = value;
  cueSave(); cueScheduleRender();
});
$('cue-trials').addEventListener('input', event => {
  if (event.target.dataset.field !== 'radar') return;
  const id = event.target.closest('tr')?.dataset.trial;
  if (!id) return;
  const value = event.target.value;
  if (value && (Number(value) < 0 || Number(value) > 120)) return;
  const assignment = cueSession.assignments[id] || (cueSession.assignments[id] = { group: '', target: '', radar: '' });
  assignment.radar = value; cueSave();
  // Keep focus while the coach types. Recalculate on change/blur.
});
$('cue-export').addEventListener('click', () => {
  const selected = trials.filter(trial => cueAssignment(trial).group);
  if (!selected.length) { notify('Assign at least one trial before exporting.'); return; }
  const baseline = selected.filter(trial => cueAssignment(trial).group === 'baseline');
  const after = selected.filter(trial => cueAssignment(trial).group === 'after');
  const a = cueGroupSummary(baseline), b = cueGroupSummary(after);
  const jointPaused = Boolean(document.querySelector('#cue-results .cue-guard'));
  const plain = value => String(value || '').replace(/[\r\n]+/g, ' ').trim();
  const row = (label, before, afterValue, suffix = '', digits = 0) => `| ${label} | ${cueNumber(before, digits)}${Number.isFinite(before) ? suffix : ''} | ${cueNumber(afterValue, digits)}${Number.isFinite(afterValue) ? suffix : ''} |`;
  const lines = [
    '# ThrowLab cue comparison',
    `Date: ${new Date().toLocaleDateString()}`,
    `Cue: ${plain(cueSession.cue) || 'Not entered'}`,
    `Trials: ${baseline.length} baseline, ${after.length} after`,
    '',
    '| Metric | Baseline median | After median |',
    '| --- | ---: | ---: |',
    `| Target hits (coach scored) | ${a.scored ? `${a.hits}/${a.scored}` : '—'} | ${b.scored ? `${b.hits}/${b.scored}` : '—'} |`,
    row('Radar ball speed (coach entered)', a.radar, b.radar, ' mph', 1),
    row('Elbow at manually marked release', jointPaused ? null : a.elbow, jointPaused ? null : b.elbow, '°'),
    row('Stride to release', jointPaused ? null : a.strideToRelease, jointPaused ? null : b.strideToRelease, ' s', 2),
    row('FencingAI wrist speed at release', jointPaused ? null : a.speed, jointPaused ? null : b.speed, ' m/s', 1),
    '',
    '## Trial evidence',
    ...selected.map(trial => {
      const assignment = cueAssignment(trial), record = cueRecord(trial);
      return `- ${assignment.group === 'baseline' ? 'Baseline' : 'After'} · ${plain(trial.source?.title || trial.file.name)} · ${plain(trial.thrower) || 'unnamed athlete'} · ${trial.cameraAngle || 'side'} view · pose ${record.coverage == null ? 'not scanned' : `${Math.round(record.coverage * 100)}%`} · release ${Number.isFinite(trial.events?.['ball-release']) ? timecode(trial.events['ball-release']) : 'unmarked'} · target ${assignment.target || 'unscored'} · radar ${Number.isFinite(record.radar) ? `${record.radar} mph` : 'not entered'}`;
    }),
    '',
    '## Quality notes',
    ...[...$('cue-quality').querySelectorAll('p')].map(node => `- ${node.textContent}`),
    '',
    'Within-session observation only. A change in this report does not prove the cue caused it or that the throw is better. Wrist speed is not ball speed.'
  ];
  downloadBlob(new Blob([lines.join('\n')], { type: 'text/markdown' }), `throwlab-cue-${new Date().toISOString().slice(0, 10)}.md`);
  notify('Cue summary downloaded.');
});
document.addEventListener('throwlab:tab-changed', event => {
  if (event.detail.name !== 'cue') return;
  snapshotActiveTrial();
  cueScheduleRender();
});
document.addEventListener('throwlab:trials-changed', cueScheduleRender);
document.addEventListener('throwlab:video-removed', cueScheduleRender);
cueScheduleRender();
