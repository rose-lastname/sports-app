// Measurement-grounded coach with optional server-side visual review.
const COACH_RESOURCES = {
  arm: [
    { type: 'Watch', title: 'QB grip and throwing motion · USA Football', url: 'https://www.youtube.com/watch?v=PgN4Qa1cAKk' },
    { type: 'Strength', title: 'Rotator cuff external rotation · ACE', url: 'https://www.acefitness.org/resources/everyone/exercise-library/352/rotator-cuff-external-rotation/' }
  ],
  balance: [
    { type: 'Watch', title: 'Pocket slide drill · USA Football', url: 'https://www.youtube.com/watch?v=yJoKTnpv-7o' },
    { type: 'Strength', title: 'Bird-dog for trunk control · ACE', url: 'https://www.acefitness.org/resources/everyone/exercise-library/14/bird-dog/' }
  ],
  footwork: [
    { type: 'Watch', title: 'Pocket slide drill · USA Football', url: 'https://www.youtube.com/watch?v=yJoKTnpv-7o' },
    { type: 'Strength', title: 'Bodyweight squat · ACE', url: 'https://www.acefitness.org/resources/everyone/exercise-library/135/bodyweight-squat/' }
  ]
};
const coachLog = $('coach-messages');
const coachContextLabel = $('coach-context');
function coachData() {
  const trial = activeTrial();
  const frames = motionFrames();
  const at = video.currentTime || 0;
  const frame = nearestMotionFrame(frames, at);
  const measured = frames.filter(item => item.detected && !item.interpolated);
  return { trial, frames, frame, at, coverage: frames.length ? measured.length / frames.length : null,
    moments: frames.length >= 10 ? buildReviewMoments(frames) : [],
    release: state.events?.['ball-release'], stride: state.events?.stride,
    source: state.motionSource === 'fencing' ? '3D FencingAI' : 'local 2D' };
}
function coachContextUpdate() {
  const practice = $('tab-practice').getAttribute('aria-selected') === 'true';
  const frame = nearestMotionFrame(motionFrames(), video.currentTime || 0);
  const valid = frame?.detected && !frame.interpolated;
  $('coach-metric-a-label').textContent = practice ? 'SET PROGRESS' : 'ELBOW';
  $('coach-metric-b-label').textContent = practice ? 'COMPLETED SCORE' : 'WRIST SPEED';
  $('coach-metric-a').textContent = practice ? `${typeof practiceReps === 'undefined' ? 0 : practiceReps.length} / 5` : valid && Number.isFinite(frame.elbow) ? `${frame.elbow.toFixed(1)}°` : '—';
  $('coach-metric-b').textContent = practice ? (typeof practiceScore !== 'undefined' && Number.isFinite(practiceScore) ? practiceScore.toFixed(3) : '—') : valid && state.motionSource==='fencing' && Number.isFinite(frame.speed) ? `${frame.speed.toFixed(1)} m/s` : '—';

  if(practice){coachContextLabel.textContent=`Practice · ${practiceExerciseInfo().name||practiceExercise} · ${practiceReps.length} reps · ${practiceBlob?'recorded footage available':'live measurements only'}`;return;}
  if (!state.file) { coachContextLabel.textContent = 'No trial loaded'; return; }
  const trial = activeTrial(), frames = motionFrames();
  const title = trial?.source?.title || trial?.file?.name || state.file.name;
  coachContextLabel.textContent = `${title} · ${timecode(video.currentTime || 0)} · ${frames.length ? `${frames.length} frames · ${state.motionSource === 'fencing' ? '3D FencingAI' : 'local 2D'}` : 'not scanned'}`;
}
function coachResponse(question) {
  if(coachInPractice())return coachPracticeFallback();
  const q = question.toLowerCase();
  const d = coachData();
  const answer = (what, where, why, how, extras = {}) => ({ what, where, why, how, ...extras });
  if (/exercise|push.?up|squat|bodyweight/.test(q)) return answer('Practice supports bodyweight squats and push-ups.', 'Select an exercise in Practice and use a full-body side view.', 'Squats track knee bend and return; push-ups track elbow bend and shoulder–hip–ankle alignment. These checks cannot diagnose strength or establish perfect form.', 'Choose a comfortable exercise and complete five controlled reps. Review the timed flags after the set. FencingAI can review the recording in 3D through the backend.', {action:'practice',resources:[{type:'Technique',title:'Push-up instruction · ACE',url:'https://www.youtube.com/watch?v=7dXB7ZdOhf4'},...COACH_RESOURCES.footwork.slice(-1)]});
  if (/fencing|3d api/.test(q)) return answer('FencingAI is the optional 3D pose source.', 'Open the FencingAI 3D tab after loading a clip.', 'It can return 3D joints and wrist speed in m/s. The local scan uses 2D image landmarks.', 'Run the local backend with your key, preview cost, choose the athlete, then run 3D analysis. The key stays on the server.');
  if (/cue lab|experiment|before|after/.test(q)) return answer('Test one coaching cue on the same athlete.', 'Cue Lab groups up to three baseline and three after throws.', 'A single good rep can be noise; matched trials and target hits give more context.', 'Keep camera and task the same, mark release, score hits, enter measured radar speed if available, then compare. A change does not prove the cue caused it.', { action: 'cue' });
  if (/record|camera|phone/.test(q)) return answer('Record a full-body side view.', 'Use New video or Record; your earlier trial remains in the trial selector.', 'Side view and stable light make elbow tracking more reliable.', 'Keep head, feet, and throwing hand visible. On a phone, camera capture requires HTTPS or localhost.');
  if (/grade|perfect|score/.test(q)) return answer(Number.isFinite(typeof practiceScore === 'undefined' ? null : practiceScore) ? `Your completed practice set scored ${practiceScore.toFixed(3)} / 100 on this drill rubric.` : 'The practice score describes visible rep consistency, not perfect form.', 'Open Practice to review the five-rep set and timed flags.', 'A single webcam angle cannot establish the best technique or diagnose an injury. Three decimals do not mean three-decimal accuracy.', 'Review the set summary and replay, then use Cue Lab to test one change at a time.', { action: 'practice' });
  if (/practice|drill|rep|set/.test(q) && typeof practiceReps !== 'undefined') {
    if (practiceReps.length === 5) return answer(`The five-rep set scored ${practiceScore?.toFixed(3) ?? '—'} / 100 on this drill rubric.`, practiceCritiques.length ? `First flagged moment: ${timecode(practiceCritiques[0].time)}.` : 'No review flag passed the current drill checks.', 'The score uses the selected exercise’s visible range, consistency or alignment, and tracking visibility. It cannot establish perfect form.', 'Use the replay critique list and test one cue in the next set.', { action: 'practice', resources: practiceCritiques[0]?.message.includes('torso') ? COACH_RESOURCES.balance : COACH_RESOURCES.arm });
    return answer(`${practiceReps.length} of 5 reps counted so far.`, 'Keep your full body inside the camera view.', 'The counter uses exercise-specific joint bend and return checks; it may miss or falsely count reps.', 'Complete five comfortable reps of the selected movement. Coach feedback appears after the set finishes.', { action: 'practice' });
  }
  if (/video|exercise|strength|watch/.test(q) && !state.file) return answer('Start with a general throwing-motion drill and shoulder exercise.', 'These are starting resources; no video has been measured to identify a personal weak point.', 'A resource can teach a movement, but it cannot diagnose your form.', 'Watch the USA Football drill, then use light, comfortable external rotations as general shoulder work. Load and scan your throw for specific advice.', { resources: COACH_RESOURCES.arm });
  if (!state.file) return answer('Load or record a throw first.', 'Start in Examples if you want a test clip immediately.', 'Without footage, I cannot point to a measured joint or frame.', 'After loading, scan in Motion & coaching, then ask about elbow, hand speed, balance, or a specific moment.');
  if (/phase|release|stride|event/.test(q)) return answer(
    Number.isFinite(d.release) ? `Ball Release is marked at ${timecode(d.release)}.` : 'Ball Release has not been marked.',
    Number.isFinite(d.stride) ? `Stride Foot Contact is marked at ${timecode(d.stride)}.` : 'Stride Foot Contact is not marked yet.',
    'These events are placed by you. The app does not reliably see the ball leaving the hand.',
    'Pause at each event and use the event bar to mark it. Then the telemetry and Cue Lab can line throws up to release.',
    Number.isFinite(d.release) ? { time: d.release } : {});
  if (!d.frames.length) return answer('This clip has not been scanned.', 'Open Motion & coaching and select Track joints & review throw.', 'One paused frame cannot show how the throwing motion changes over time.', 'Scan the clip, mark Ball Release, then ask me what to review. Keep the full body in frame.');
  if (d.coverage < 0.7) {
    const missing = d.frames.find(item => !item.detected || item.interpolated);
    return answer(`Tracking covers ${Math.round(d.coverage * 100)}% of sampled frames.`, missing ? `The first unclear moment is ${timecode(missing.time)}.` : 'Several frames are unclear.', 'Angles and speed from missing or interpolated joints are weak evidence for form advice.', 'Refilm in steady light from the side with the full body visible. Then rescan before judging mechanics.', { time: missing?.time });
  }
  const current = d.frame?.detected && !d.frame?.interpolated ? d.frame : null;
  if (/speed|velocity|fast|mph|ball/.test(q)) return answer(
    state.motionSource==='fencing' && Number.isFinite(current?.speed) ? `Throwing wrist speed here is ${current.speed.toFixed(1)} m/s.` : 'Wrist speed is unavailable at this frame.',
    `Playhead: ${timecode(d.at)}${Number.isFinite(d.release) ? `; marked release: ${timecode(d.release)}` : '; release is not marked'}.`,
    'Wrist motion is not football speed. The local 2D value is body-scaled and depends on camera view.',
    'Mark release, compare the speed curve around it, and enter a radar reading in Cue Lab if you want ball mph.',
    { time: Number.isFinite(d.release) ? d.release : undefined, resources: COACH_RESOURCES.arm });
  if (/elbow|angle|arm|shoulder/.test(q)) return answer(
    Number.isFinite(current?.elbow) ? `Throwing elbow angle at this frame is ${current.elbow.toFixed(1)}°.` : 'The throwing elbow is not clear at this frame.',
    `Playhead: ${timecode(d.at)}. Check the elbow chart through load, release, and follow-through.`,
    'The angle is measured shoulder–elbow–wrist. Its change is useful; a universal “good” angle is not established by this camera view.',
    'Film from the side, compare your arm path across three throws, then test one cue in Cue Lab. Start with slow, comfortable dry throws.',
    { time: d.at, resources: COACH_RESOURCES.arm, cue: 'Repeat the same arm path through release' });
  if (/torso|hip|balance|lean|core|trunk/.test(q)) return answer(
    Number.isFinite(current?.torso) ? `Torso tilt here is ${current.torso.toFixed(1)}°.` : 'Torso tilt is not clear at this frame.',
    `Playhead: ${timecode(d.at)}. Compare stride, release, and finish.`,
    'Large visible changes can reflect motion, camera position, or loss of balance; the 2D separation number is only a projection.',
    'Watch the whole throw at 0.5× and keep the finish balanced. Use bird-dog as a general trunk-control exercise, not a form cure.',
    { time: d.at, resources: COACH_RESOURCES.balance, cue: 'Finish in balance' });
  if (/foot|step|stride|leg/.test(q)) return answer('Review the lead step and landing.',
    Number.isFinite(d.stride) ? `Stride Foot Contact is marked at ${timecode(d.stride)}.` : 'Mark Stride Foot Contact on the event bar.',
    'Foot position can affect balance and timing, but this pose model does not detect the target line or ground forces.',
    'Replay the stride at 0.5×, compare the same camera angle across reps, and practice an easy pocket-slide pattern.',
    { time: Number.isFinite(d.stride) ? d.stride : undefined, resources: COACH_RESOURCES.footwork, cue: 'Land in balance toward the target' });
  const moment = d.moments.find(item => item.kind === 'review') || d.moments[0];
  if (moment) {
    const isArm = /elbow|arm|hand/i.test(moment.title), isBalance = /torso|lean/i.test(moment.title);
    const resources = isArm ? COACH_RESOURCES.arm : isBalance ? COACH_RESOURCES.balance : COACH_RESOURCES.footwork;
    return answer(moment.title + '.', `${timecode(moment.time)} · ${moment.detail}`, 'This is a review flag from visible movement, not a diagnosis or proof of poor technique.',
      isArm ? 'Replay the arm path at 0.5×; try one slow, comfortable throw cue.' : isBalance ? 'Replay the stride and finish; see whether you can end in balance.' : 'Compare this frame with release and look for a repeatable setup.',
      { time: moment.time, resources, cue: isArm ? 'Repeat the same arm path through release' : 'Finish in balance' });
  }
  return answer('No clear automatic review moment was flagged.', `Current frame: ${timecode(d.at)}.`, 'That does not establish that the throw is optimal.', 'Mark release, review the angle and speed curves, and compare several throws with a consistent camera.', { resources: COACH_RESOURCES.arm });
}
function coachMessage(role, response) {
  const messageSetId=typeof practiceSetId==='undefined'?null:practiceSetId;
  const item = document.createElement('div'); item.className = `coach-message coach-message-${role}`;
  const label = document.createElement('span'); label.textContent = role === 'user' ? 'You' : 'Coach'; item.append(label);
  if (typeof response === 'string') { const p = document.createElement('p'); p.textContent = response; item.append(p); }
  else {
    for (const [name, value] of [['What', response.what], ['Where', response.where], ['Why', response.why], ['How', response.how]]) {
      if(!value)continue;const p=document.createElement('p');p.textContent=value;item.append(p);
    }
    if (response.resources?.length) {
      const links = document.createElement('div'); links.className = 'coach-resources';
      for (const resource of response.resources) { const a = document.createElement('a'); a.href = resource.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = `${resource.type}: ${resource.title} ↗`; links.append(a); }
      item.append(links);
    }
    if (Number.isFinite(response.time) || Number.isFinite(response.practiceTime) || response.action || response.cue) {
      const actions = document.createElement('div'); actions.className = 'coach-actions';
      if (Number.isFinite(response.time)) { const jump = document.createElement('button'); jump.type = 'button'; jump.textContent = `Jump to ${timecode(response.time)}`; jump.addEventListener('click', () => { video.pause(); video.currentTime = response.time; video.scrollIntoView({ behavior: 'smooth', block: 'center' }); }); actions.append(jump); }
      if (Number.isFinite(response.practiceTime)) { const jump = document.createElement('button'); jump.type = 'button'; jump.textContent = `Review rep at ${timecode(response.practiceTime)}`; jump.addEventListener('click', () => { if(messageSetId!==practiceSetId){notify('That timestamp belongs to a previous practice set.');return;}practiceSeek(response.practiceTime); }); actions.append(jump); }
      if (response.cue || response.action === 'cue') { const cue = document.createElement('button'); cue.type = 'button'; cue.textContent = 'Test in Cue Lab'; cue.addEventListener('click', () => { activateWorkspaceTab('cue'); if (response.cue && !$('cue-text').value.trim()) { $('cue-text').value = response.cue; $('cue-text').dispatchEvent(new Event('input')); } $('cue-panel').scrollIntoView({ behavior: 'smooth' }); }); actions.append(cue); }
      if (response.action === 'practice') { const practice = document.createElement('button'); practice.type = 'button'; practice.textContent = 'Open Practice'; practice.addEventListener('click', () => activateWorkspaceTab('practice')); actions.append(practice); }
      item.append(actions);
    }
  }
  coachLog.append(item);
  while (coachLog.children.length > 30) coachLog.firstElementChild.remove();
  coachLog.scrollTop = coachLog.scrollHeight;
}
let coachBusy=false,coachHistory=[],coachHistoryId=null;
function coachInPractice(){return $('tab-practice').getAttribute('aria-selected')==='true';}
function coachPracticeFallback(){
  const flag=practiceCritiques[0],count=practiceReps.length;
  return {what:`${count} rep${count===1?'':'s'} counted in this ${practiceExercise} set. ${practiceStream?'Finish the set before reviewing your form.':flag?flag.message:'No specific correction is supported by the current tracking flags.'}`,
    where:flag?`Take a look at ${timecode(flag.time)} in your recording.`:'',
    why:'This is local measurement feedback. The visual coach is not connected, so I haven’t visually reviewed your footage.',
    how:flag?'Replay that moment slowly and test one small change in your next set.':'Keep the joints needed for this exercise visible and review a full bend-and-return cycle.',
    practiceTime:!practiceStream&&flag?flag.time:undefined};
}
function coachPracticeEvidence(){
  return {kind:'practice',id:practiceSetId,exercise:practiceExercise,repCount:practiceReps.length,
    source:'Local MediaPipe estimates; not FencingAI measurements',score:practiceScore,
    reps:practiceReps.map(({time,started,minAngle,maxAngle,minAlignment,alignmentComplete,confidence})=>({time,started,minAngle,maxAngle,minAlignment,alignmentComplete,confidence})),
    flags:practiceCritiques.slice(0,8),resources:COACH_RESOURCES};
}
function coachWaitMedia(media,event,action){
  return new Promise((resolve,reject)=>{const done=()=>{cleanup();resolve();},fail=()=>{cleanup();reject(Error('Could not read the recording'));};
    const timer=setTimeout(fail,7000);function cleanup(){clearTimeout(timer);media.removeEventListener(event,done);media.removeEventListener('error',fail);}
    media.addEventListener(event,done,{once:true});media.addEventListener('error',fail,{once:true});action();
  });
}
async function coachSampleFrames(blob,times){
  if(!blob)return [];
  const media=document.createElement('video'),canvas=document.createElement('canvas'),url=URL.createObjectURL(blob);media.muted=true;media.playsInline=true;media.preload='auto';
  try{
    await coachWaitMedia(media,'loadeddata',()=>{media.src=url;media.load();});
    const frames=[];canvas.width=640;canvas.height=Math.max(1,Math.round(640*media.videoHeight/media.videoWidth));
    for(const raw of times.slice(0,4)){
      const time=Math.max(0,Math.min(raw,Number.isFinite(media.duration)?Math.max(0,media.duration-.03):raw));
      if(Math.abs(media.currentTime-time)>.001)await coachWaitMedia(media,'seeked',()=>{media.currentTime=time;});
      canvas.getContext('2d').drawImage(media,0,0,canvas.width,canvas.height);frames.push({time,image:canvas.toDataURL('image/jpeg',.7)});
    }return frames;
  }finally{media.removeAttribute('src');media.load();URL.revokeObjectURL(url);}
}
async function coachAsk(question){
  const clean=question.trim().slice(0,500);if(!clean||coachBusy)return;
  coachMessage('user',clean);
  const practice=coachInPractice();
  if(!practice||practiceStream){coachMessage('assistant',coachResponse(clean));return;}
  const evidence=coachPracticeEvidence(),blob=practiceBlob,setId=practiceSetId;
  const times=[...new Set([...practiceCritiques.map(f=>f.time),...practiceReps.map(r=>r.time)].filter(Number.isFinite))].slice(0,4);
  if(!times.length&&practiceSamples.length){const end=practiceSamples.at(-1).time;times.push(0,end/3,end*2/3,end);}
  const button=$('coach-form').querySelector('button');coachBusy=true;button.disabled=true;button.textContent='Reviewing…';
  try{
    const status=await fetch('./api/coach/status',{signal:AbortSignal.timeout(5000)});
    if(!status.ok||!(await status.json()).configured){if(setId===practiceSetId)coachMessage('assistant',coachPracticeFallback());return;}
    if(coachHistoryId!==setId){coachHistory=[];coachHistoryId=setId;}
    const frames=await coachSampleFrames(blob,times);
    evidence.history=coachHistory.slice(-6);evidence.sampledFrames=frames.map(f=>f.time);
    const response=await fetch('./api/coach',{method:'POST',headers:{'Content-Type':'application/json','X-ThrowLab-Request':'1'},body:JSON.stringify({question:clean,context:evidence,frames}),signal:AbortSignal.timeout(55000)});
    const result=await response.json();if(!response.ok)throw Error(result.detail||'Coach unavailable.');
    if(setId!==practiceSetId){coachMessage('assistant','That review belonged to your previous set. Ask again to review the new recording.');return;}
    coachHistory.push({role:'user',text:clean},{role:'assistant',text:result.text});coachMessage('assistant',result.text);
    if(frames.length)coachMessage('assistant',{where:`Reviewed ${frames.length} sampled frames from this set—not every frame of the video.`,practiceTime:frames[0].time});
  }catch(error){coachMessage('assistant',`Visual review unavailable: ${error.message}`);if(setId===practiceSetId)coachMessage('assistant',coachPracticeFallback());}
  finally{coachBusy=false;button.disabled=false;button.textContent='Ask';}
}
$('coach-form').addEventListener('submit', event => { event.preventDefault(); coachAsk($('coach-input').value); $('coach-input').value = ''; });
document.querySelector('.coach-prompts').addEventListener('click', event => { const button = event.target.closest('[data-coach-question]'); if (button) coachAsk(button.dataset.coachQuestion); });
for (const name of ['timeupdate', 'seeked', 'loadedmetadata']) video.addEventListener(name, coachContextUpdate);
for (const name of ['throwlab:trials-changed', 'throwlab:video-removed']) document.addEventListener(name, coachContextUpdate);
coachContextUpdate();

$('coach-open-analysis').addEventListener('click',()=>{activateWorkspaceTab('motion');$('motion-panel').scrollIntoView({behavior:'smooth',block:'start'});});
document.addEventListener('throwlab:tab-changed',coachContextUpdate);
new MutationObserver(coachContextUpdate).observe($('practice-count'),{childList:true,subtree:true});
new MutationObserver(coachContextUpdate).observe($('practice-result'),{childList:true,subtree:true});
