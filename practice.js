// Five-rep shadow-throw practice using MediaPipe's monocular world landmarks.
const practiceVideo = $('practice-video');
const practiceCanvas = $('practice-canvas');
const practiceCtx = practiceCanvas.getContext('2d');
const practiceInputCanvas=document.createElement('canvas');
const practiceInputCtx=practiceInputCanvas.getContext('2d');
function practiceNeedsCpu(){return /iPhone|iPad|iPod/.test(navigator.userAgent||'')||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);}
const replayCanvas = $('practice-replay-canvas');
const replayCtx = replayCanvas.getContext('2d');
const practiceBones = [[11,12],[11,13],[13,15],[15,19],[12,14],[14,16],[16,20],[11,23],[12,24],[23,24],[23,25],[25,27],[27,31],[24,26],[26,28],[28,32]];
let practiceGeneration = 0, practiceStream = null, practiceAnimationId = null, practiceRecorder = null;
let practiceChunks = [], practiceBlob = null, practiceUrl = null, practiceStartTime = 0;
let practiceSamples = [], practiceReps = [], practiceCritiques = [], practicePose = null;
let practiceScore = null;
let practiceSetId=null;
const PRACTICE_EXERCISES = {
  throw: {name:'Shadow throw', joint:'elbow', hint:'Bend the throwing elbow, then extend smoothly.', source:'https://www.youtube.com/watch?v=PgN4Qa1cAKk'},
  squat: {name:'Bodyweight squat', joint:'knee', hint:'Start standing. Lower comfortably, then stand again. Use a side view.', source:'https://www.acefitness.org/resources/everyone/exercise-library/135/bodyweight-squat/'},
  pushup: {name:'Push-up', joint:'elbow', hint:'Start with arms extended in a plank. Lower comfortably, then press back up. Use a side view.', source:'https://www.youtube.com/watch?v=7dXB7ZdOhf4'}
};
let practiceExerciseSide=null;
let practiceExercise='throw', practiceReady=false, practiceLastGoodTime=null;
function practiceExerciseInfo(){return PRACTICE_EXERCISES[practiceExercise];}
let practiceExerciseTrackingIssue='';
function practiceBodyweightMetrics(world,image){
  practiceExerciseTrackingIssue='';
  if(!world||!image){practiceExerciseTrackingIssue='Body tracking briefly lost';return null;}
  const sides=[[12,14,16,24,26,28],[11,13,15,23,25,27]];
  const required=ids=>practiceExercise==='squat'?ids.slice(3):ids.slice(0,3);
  if((practiceStage==='waiting'&&!practiceReady)||practiceExerciseSide===null){
    const quality=sides.map(ids=>Math.min(...required(ids).map(i=>image[i]?.visibility??0)));
    practiceExerciseSide=quality[0]>=quality[1]?0:1;
  }
  const [s,e,w,h,k,a]=sides[practiceExerciseSide],ids=required(sides[practiceExerciseSide]);
  if(ids.some(i=>!world[i]||(image[i]?.visibility??0)<.45)){
    practiceExerciseTrackingIssue=practiceExercise==='squat'?'Keep the near-side hip, knee and ankle visible':'Keep the near-side shoulder, elbow and wrist visible';return null;
  }
  const angle=practiceExercise==='squat'?practiceAngle(world[h],world[k],world[a]):practiceAngle(world[s],world[e],world[w]);
  const bodyVisible=[s,h,a].every(i=>world[i]&&(image[i]?.visibility??0)>=.55);
  const alignment=bodyVisible?practiceAngle(world[s],world[h],world[a]):null;
  if(world[s]&&world[h]&&(image[s]?.visibility??0)>=.45&&(image[h]?.visibility??0)>=.45){
    const dy=Math.abs(world[s].y-world[h].y),distance=Math.hypot(world[s].x-world[h].x,dy,world[s].z-world[h].z);
    const upright=distance?dy/distance:0;
    if(practiceExercise==='squat'?upright<.35:upright>.8){practiceExerciseTrackingIssue=practiceExercise==='squat'?'Start standing for the squat':'Take the push-up position before starting';return null;}
  }else if(practiceExercise==='pushup'){
    practiceExerciseTrackingIssue='Include your hip so the tracker can recognize a push-up position';return null;
  }
  return {angle,alignment,confidence:ids.reduce((sum,i)=>sum+image[i].visibility,0)/ids.length};
}
function practiceHandleExercise(world,image,seconds){
  const m=practiceBodyweightMetrics(world,image);
  if(!m||!Number.isFinite(m.angle)){
    if(practiceLastGoodTime===null||seconds-practiceLastGoodTime>.35){practiceReady=false;practiceDraft=null;practiceStage='waiting';practiceExerciseSide=null;}
    $('practice-status').textContent=`${practiceReps.length} / 5 reps · ${practiceExerciseTrackingIssue||'Tracking unclear'}${practiceReady?' · holding this rep':' · reset at the top'}`;return;
  }
  if(practiceLastGoodTime!==null&&seconds-practiceLastGoodTime>.35){practiceReady=false;practiceDraft=null;practiceStage='waiting';}
  practiceLastGoodTime=seconds;
  const top=140,bottom=115;
  if(m.angle>=top&&practiceStage==='waiting')practiceReady=true;
  if(practiceReady&&m.angle<=bottom&&practiceStage==='waiting'){
    practiceStage='loaded';practiceDraft={started:seconds,time:seconds,minAngle:m.angle,maxAngle:m.angle,minAlignment:m.alignment,alignmentComplete:Number.isFinite(m.alignment),confidenceSum:m.confidence,n:1,lowFrames:1};
  }else if(practiceStage==='loaded'){
    const r=practiceDraft;if(m.angle<=bottom+5)r.lowFrames++;r.maxAngle=Math.max(r.maxAngle,m.angle);r.confidenceSum+=m.confidence;r.n++;
    if(m.angle<r.minAngle){r.minAngle=m.angle;r.time=seconds;}
    if(Number.isFinite(m.alignment))r.minAlignment=Number.isFinite(r.minAlignment)?Math.min(r.minAlignment,m.alignment):m.alignment;
    else r.alignmentComplete=false;
    if(seconds-r.started>12){practiceReady=false;practiceStage='waiting';practiceDraft=null;}
    else if(m.angle>=top&&seconds-r.started>=.15&&r.n>=3&&r.lowFrames>=2&&r.maxAngle-r.minAngle>=30){
      practiceReps.push({...r,excursion:r.maxAngle-r.minAngle,confidence:r.confidenceSum/r.n,tiltRange:0});
      practiceStage='waiting';practiceDraft=null;practiceReady=false;
      $('practice-count').innerHTML=`${practiceReps.length} / 5 <small>REPS</small>`;
      if(practiceReps.length===5){practiceFinish(true);return;}
    }
  }
  $('practice-status').textContent=`${practiceReps.length} / 5 reps · ${practiceExerciseInfo().joint} ${m.angle.toFixed(0)}° · ${practiceStage==='loaded'?'return to the top (140°)':practiceReady?'lower comfortably (115° or less)':'straighten to start (140°)'}`;
}

let practiceYaw = 0;
const mannequinRest = Array.from({length:33},()=>({x:0,y:-.7,z:0}));
for(const [i,x,y,z] of [[0,0,-.72,0],[11,-.2,-.5,0],[12,.2,-.5,0],[13,-.26,-.22,0],[14,.26,-.22,0],[15,-.29,.02,0],[16,.29,.02,0],[19,-.3,.08,0],[20,.3,.08,0],[23,-.13,0,0],[24,.13,0,0],[25,-.14,.4,0],[26,.14,.4,0],[27,-.15,.8,0],[28,.15,.8,0],[31,-.15,.84,-.13],[32,.15,.84,-.13]])mannequinRest[i]={x,y,z};
let practiceStage = 'waiting', practiceDraft = null, practiceLastAt = 0, practiceLastWrist = null;
let practiceLastRepAt = -Infinity, practiceLastAnalyzeAt = -Infinity, practiceFinishing = false;
const practiceColor = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const practiceClamp = (value, low, high) => Math.max(low, Math.min(high, value));
function practiceAngle(a, b, c) {
  if (![a,b,c].every(point => point && [point.x,point.y,point.z].every(Number.isFinite))) return null;
  const u = [a.x-b.x,a.y-b.y,a.z-b.z], v = [c.x-b.x,c.y-b.y,c.z-b.z];
  const divisor = Math.hypot(...u) * Math.hypot(...v);
  return divisor ? Math.acos(practiceClamp((u[0]*v[0]+u[1]*v[1]+u[2]*v[2])/divisor,-1,1))*180/Math.PI : null;
}
function practiceMetrics(world, image, seconds) {
  const right = $('hand-select').value === 'right';
  const [s,e,w,h] = right ? [12,14,16,24] : [11,13,15,23];
  const indices = [s,e,w,h,11,12,23,24];
  const visibility = indices.map(index => image[index]?.visibility ?? 0);
  const confidence = visibility.reduce((a,b) => a+b,0) / visibility.length;
  if (visibility.slice(0,3).some(value => value < .55)) return { angle: null, tilt: null, speed: null, confidence };
  const angle = practiceAngle(world[s],world[e],world[w]);
  const torso = Math.hypot(world[s].x-world[h].x,world[s].y-world[h].y,world[s].z-world[h].z);
  const tilt = torso ? Math.acos(practiceClamp((world[h].y-world[s].y)/torso,-1,1))*180/Math.PI : null;
  const relative = { x: world[w].x-world[s].x, y: world[w].y-world[s].y, z: world[w].z-world[s].z };
  const dt = seconds - practiceLastAt;
  const speed = practiceLastWrist && dt > .02 && dt < .3 && torso > .05 ? Math.hypot(relative.x-practiceLastWrist.x,relative.y-practiceLastWrist.y,relative.z-practiceLastWrist.z)/torso/dt : null;
  practiceLastWrist = relative; practiceLastAt = seconds;
  return { angle, tilt, speed, confidence, elevation:practiceAngle(world[h],world[s],world[e]), relative, torso, armConfidence:Math.min(...visibility.slice(0,3)) };
}
function mannequinGeometry(world,w,h,yawDegrees){
  const root={x:(world[23].x+world[24].x)/2,z:(world[23].z+world[24].z)/2};
  const distance=(a,b)=>Math.hypot(world[a].x-world[b].x,world[a].y-world[b].y,world[a].z-world[b].z);
  const stature=Math.max(1,distance(12,24)+distance(24,26)+distance(26,28)+.3);
  const scale=Math.min(w*.78/(stature*1.25),h*.72/(stature*1.15));
  const support=[15,16,19,20,27,28,31,32].map(i=>world[i]).filter(Boolean);
  const floorY=Math.max(...support.map(p=>p.y))+.035;
  const yaw=yawDegrees*Math.PI/180,pitch=.22;
  const projectPoint=p=>{
    const x=p.x-root.x,z=p.z-root.z,rx=x*Math.cos(yaw)-z*Math.sin(yaw),depth=x*Math.sin(yaw)+z*Math.cos(yaw);
    return {x:w/2+rx*scale,y:h*.8+((p.y-floorY)*Math.cos(pitch)-depth*Math.sin(pitch))*scale,z:depth};
  };
  const project=i=>world[i]?projectPoint(world[i]):null;
  const radius=stature*.62;
  const ground=(x,z)=>projectPoint({x:root.x+x,y:floorY,z:root.z+z});
  const floor=[ground(-radius,-radius),ground(radius,-radius),ground(radius,radius),ground(-radius,radius)];
  const floorLines=[[-.5,0,.5].map(n=>[ground(n*radius,-radius),ground(n*radius,radius)]),[-.5,0,.5].map(n=>[ground(-radius,n*radius),ground(radius,n*radius)])].flat();
  return {project,floor,floorLines,floorY,scale};
}
function practiceDrawMannequin(world, targetCanvas=practiceCanvas, yawDegrees=practiceYaw) {
  const ctx = targetCanvas.getContext('2d'), w = targetCanvas.width, h = targetCanvas.height;
  ctx.clearRect(0,0,w,h); ctx.fillStyle = practiceColor('--shell'); ctx.fillRect(0,0,w,h);
  if(!world&&targetCanvas===practiceCanvas&&$('practice-start').disabled){ctx.fillStyle=practiceColor('--cream');ctx.font='14px sans-serif';ctx.fillText('Waiting for a clear full-body pose',w*.2,h*.5);return;}
  world = world?.[23] && world?.[24] ? world : mannequinRest;
  const geometry=mannequinGeometry(world,w,h,yawDegrees),project=geometry.project;
  // Draw a floor in the same coordinate system as the pose, under hands/feet.
  ctx.fillStyle=practiceColor('--deep');ctx.strokeStyle=practiceColor('--line');ctx.lineWidth=1;
  ctx.beginPath();geometry.floor.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.fill();ctx.stroke();
  for(const line of geometry.floorLines){ctx.beginPath();ctx.moveTo(line[0].x,line[0].y);ctx.lineTo(line[1].x,line[1].y);ctx.stroke();}
  const segments=practiceBones.map(([a,b])=>({a:project(a),b:project(b),depth:(project(a)?.z+project(b)?.z)/2,arm:[13,14,15,16].includes(a)||[13,14,15,16].includes(b)})).filter(segment=>segment.a&&segment.b).sort((a,b)=>b.depth-a.depth);
  for (const item of segments) {
    ctx.lineCap='round'; ctx.lineWidth=item.arm?29:39; ctx.strokeStyle=practiceColor('--deep');
    ctx.beginPath();ctx.moveTo(item.a.x,item.a.y);ctx.lineTo(item.b.x,item.b.y);ctx.stroke();
    ctx.lineWidth=item.arm?23:33;ctx.strokeStyle=item.arm?practiceColor('--red'):practiceColor('--cream');
    ctx.beginPath();ctx.moveTo(item.a.x,item.a.y);ctx.lineTo(item.b.x,item.b.y);ctx.stroke();
  }
  // Filled body shell follows the shoulder and hip planes.
  const torso=[11,12,24,23].map(project);
  ctx.fillStyle=practiceColor('--cream');ctx.strokeStyle=practiceColor('--line');ctx.lineWidth=3;
  ctx.beginPath();torso.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();ctx.fill();ctx.stroke();
  const neck={x:(torso[0].x+torso[1].x)/2,y:(torso[0].y+torso[1].y)/2},head=project(0);
  ctx.strokeStyle=practiceColor('--cream');ctx.lineWidth=18;ctx.beginPath();ctx.moveTo(neck.x,neck.y);ctx.lineTo(head.x,head.y);ctx.stroke();
  ctx.beginPath();ctx.ellipse(head.x,head.y,20,27,Math.atan2(head.y-neck.y,head.x-neck.x)-Math.PI/2,0,Math.PI*2);ctx.fill();
  const joints=[11,12,13,14,15,16,19,20,23,24,25,26,27,28,31,32].map(index=>({index,p:project(index)})).filter(item=>item.p).sort((a,b)=>b.p.z-a.p.z);
  for (const {index,p} of joints) {
    const radius=index===0?16:[23,24,11,12].includes(index)?10:7;
    ctx.fillStyle=practiceColor('--deep');ctx.beginPath();ctx.arc(p.x,p.y,radius+2,0,Math.PI*2);ctx.fill();
    ctx.fillStyle=[13,14,15,16].includes(index)?practiceColor('--red'):practiceColor('--cream');ctx.beginPath();ctx.arc(p.x,p.y,radius,0,Math.PI*2);ctx.fill();
  }
}
function practiceDrawArrow(ctx, from, to) {
  const angle=Math.atan2(to.y-from.y,to.x-from.x), size=12;
  ctx.beginPath();ctx.moveTo(from.x,from.y);ctx.lineTo(to.x,to.y);ctx.stroke();
  ctx.beginPath();ctx.moveTo(to.x,to.y);ctx.lineTo(to.x-size*Math.cos(angle-.55),to.y-size*Math.sin(angle-.55));ctx.moveTo(to.x,to.y);ctx.lineTo(to.x-size*Math.cos(angle+.55),to.y-size*Math.sin(angle+.55));ctx.stroke();
}
function practiceReplayDuration() {
  return Number.isFinite(practiceVideo.duration) && practiceVideo.duration > 0 ? practiceVideo.duration : (practiceSamples.at(-1)?.time || 0);
}
function practiceClearAnnotations() {
  replayCtx.clearRect(0,0,replayCanvas.width,replayCanvas.height);
  $('practice-playback-note').textContent = 'Select a review moment or play the set.';
}
function practiceSeek(seconds) {
  if (!practiceBlob || !Number.isFinite(seconds)) return;
  activateWorkspaceTab('practice');
  practiceVideo.pause();
  practiceClearAnnotations();
  practiceVideo.currentTime = practiceClamp(seconds,0,practiceReplayDuration());
  practiceReplayUpdate();
  $('practice-panel').scrollIntoView({behavior:'smooth',block:'start'});
}
function practiceReplayUpdate() {
  practiceClearAnnotations();
  if (!practiceBlob || !practiceVideo.videoWidth) return;
  const seconds=practiceVideo.currentTime||0, closest=practiceSamples.reduce((best,item)=>!best||Math.abs(item.time-seconds)<Math.abs(best.time-seconds)?item:best,null);
  practicePose=closest?.world||null;
  const trackingGap=!closest||Math.abs(closest.time-seconds)>.25;
  $('practice-pose-label').textContent=trackingGap?'TRACKING GAP · LAST POSE':'RECORDED 3D POSE';
  practiceShowAngles(trackingGap?null:practicePose,trackingGap?null:closest?.image);
  practiceDrawMannequin(practicePose);
  const w=replayCanvas.width,h=replayCanvas.height;
  replayCtx.clearRect(0,0,w,h);
  const critique=practiceCritiques.find(item=>Math.abs(item.time-seconds)<.8);
  $('practice-playback-note').textContent=critique ? `${timecode(critique.time)} · ${critique.message}` : 'Replay the set. Circles and arrows appear near measured review moments.';
  if (critique && closest?.image) {
    const videoRatio=practiceVideo.videoWidth/practiceVideo.videoHeight, canvasRatio=w/h;
    const drawW=videoRatio>canvasRatio?w:h*videoRatio, drawH=videoRatio>canvasRatio?w/videoRatio:h;
    const left=(w-drawW)/2,top=(h-drawH)/2;
    const joint=closest.image[critique.joint];
    if (joint && (joint.visibility??0)>.4) {
      const p={x:left+joint.x*drawW,y:top+joint.y*drawH};
      replayCtx.strokeStyle=practiceColor('--red');replayCtx.lineWidth=5;
      replayCtx.beginPath();replayCtx.arc(p.x,p.y,27,0,Math.PI*2);replayCtx.stroke();
      practiceDrawArrow(replayCtx,{x:p.x+70,y:p.y-65},{x:p.x+20,y:p.y-20});
    }
  }
  const fraction=practiceReplayDuration()?seconds/practiceReplayDuration():0;
  $('practice-replay-timeline').value=Math.round(fraction*1000);
  $('practice-replay-time').textContent=timecode(seconds);
  $('practice-replay-play').textContent=practiceVideo.paused?'Play replay':'Pause replay';
}
function practiceHandleFrame(result, now) {
  const image=result.landmarks?.[0],world=result.worldLandmarks?.[0],seconds=(now-practiceStartTime)/1000;
  if (!image || !world) {
    practiceShowAngles(null,null);practiceDrawMannequin(practicePose);
    $('practice-pose-label').textContent=practicePose?'TRACKING PAUSED · LAST POSE':'WAITING FOR BODY TRACKING';
    if(practiceExercise!=='throw')practiceHandleExercise(null,null,seconds);
    else{practiceResetThrow();$('practice-status').textContent=`${practiceReps.length} / 5 reps · keep your full body visible`;}
    return;
  }
  practicePose=world;
  $('practice-pose-label').textContent='LIVE ESTIMATED 3D POSE';
  practiceShowAngles(world,image);
  if (practiceSamples.length<2400) practiceSamples.push({time:seconds,image:image.map(p=>p?{x:p.x,y:p.y,visibility:p.visibility}:null),world:world.map(p=>p?{x:p.x,y:p.y,z:p.z}:null)});
  practiceDrawMannequin(world);
  if(practiceExercise!=='throw'){practiceHandleExercise(world,image,seconds);return;}
  practiceHandleThrow(practiceMetrics(world,image,seconds),seconds);
}
function practiceResetThrow(){practiceStage='waiting';practiceDraft=null;practiceLastGoodTime=null;practiceLastWrist=null;}
function practiceHandleThrow(m,seconds){
  if(!Number.isFinite(m.angle)||m.armConfidence<.65||m.confidence<.65||!m.relative||m.torso<.05){
    practiceResetThrow();$('practice-status').textContent=`${practiceReps.length} / 5 reps · arm tracking unclear; reset before the next throw`;return;
  }
  if(practiceLastGoodTime!==null&&seconds-practiceLastGoodTime>.25)practiceResetThrow();
  practiceLastGoodTime=seconds;
  if(practiceStage==='waiting'&&m.angle<110&&m.elevation>50&&seconds-practiceLastRepAt>1){
    practiceStage='loaded';practiceDraft={started:seconds,minAngle:m.angle,maxAngle:m.angle,minTilt:m.tilt,maxTilt:m.tilt,confidenceSum:m.confidence,n:1,peakSpeed:0,peakTime:seconds,loadFrames:1,startWrist:m.relative,maxTravel:0};
  }else if(practiceStage==='loaded'){
    const rep=practiceDraft;
    rep.minAngle=Math.min(rep.minAngle,m.angle);rep.maxAngle=Math.max(rep.maxAngle,m.angle);
    if(m.angle<115)rep.loadFrames++;
    if(Number.isFinite(m.tilt)){rep.minTilt=Math.min(rep.minTilt,m.tilt);rep.maxTilt=Math.max(rep.maxTilt,m.tilt);}
    rep.confidenceSum+=m.confidence;rep.n++;
    if((m.speed||0)>rep.peakSpeed){rep.peakSpeed=m.speed;rep.peakTime=seconds;}
    rep.maxTravel=Math.max(rep.maxTravel,Math.hypot(...['x','y','z'].map(axis=>m.relative[axis]-rep.startWrist[axis]))/m.torso);
    const duration=seconds-rep.started;
    if(duration>3||m.elevation<30){practiceResetThrow();}
    else if(m.angle>145&&duration>=.12&&rep.loadFrames>=2&&rep.n>=4&&rep.maxAngle-rep.minAngle>=45&&rep.peakSpeed>1.2&&rep.maxTravel>.35){
      practiceReps.push({...rep,time:rep.peakTime,excursion:rep.maxAngle-rep.minAngle,tiltRange:rep.maxTilt-rep.minTilt,confidence:rep.confidenceSum/rep.n});
      practiceLastRepAt=seconds;practiceResetThrow();
      $('practice-count').innerHTML=`${practiceReps.length} / 5 <small>REPS</small>`;
      if(practiceReps.length===5){practiceFinish(true);return;}
    }
  }
  $('practice-status').textContent=`${practiceReps.length} / 5 reps · elbow ${m.angle.toFixed(0)}° · ${practiceStage==='loaded'?'follow through smoothly':'raise and load the throwing arm'}`;
}

function practiceBuildCritiques() {
  const right=$('hand-select').value==='right';
  const armJoint=practiceExercise==='squat'?(right?26:25):(right?14:13);
  practiceCritiques=[];
  for (const [index,rep] of practiceReps.entries()) {
    if(practiceExercise!=='throw'){
      if(practiceExercise==='pushup'&&rep.alignmentComplete===false)practiceCritiques.push({time:rep.time,joint:right?24:23,message:`Rep ${index+1}: counted from elbow motion, but hip/ankle visibility was insufficient for a form grade. Include the whole body to review alignment.`});
      else if(rep.confidence<.75)practiceCritiques.push({time:rep.time,joint:armJoint,message:`Rep ${index+1}: tracking visibility was low. Keep the full body visible before comparing form.`});
      else if(practiceExercise==='pushup'&&rep.minAlignment<155)practiceCritiques.push({time:rep.time,joint:right?24:23,message:`Rep ${index+1}: shoulder–hip–ankle alignment reached ${rep.minAlignment.toFixed(1)}°. Review the hip position and try moving shoulders and hips together.`});
      continue;
    }
    if (rep.confidence<.75) practiceCritiques.push({time:rep.time,joint:armJoint,message:`Rep ${index+1}: elbow visibility was inconsistent. Move farther from the camera and keep the whole arm in view. This helps the tracker measure the motion.`});
    else if (rep.excursion<60) practiceCritiques.push({time:rep.time,joint:armJoint,message:`Rep ${index+1}: visible elbow excursion was ${rep.excursion.toFixed(1)}°. Review the arm path and try a smooth, comfortable extension. Camera view can hide some motion.`});
    else if (rep.tiltRange>22) practiceCritiques.push({time:rep.time,joint:24,message:`Rep ${index+1}: estimated torso lean changed ${rep.tiltRange.toFixed(1)}°. Check whether you can finish balanced rather than falling away.`});
  }
  return practiceCritiques;
}
function practiceSummary() {
  const scores=practiceReps.map(rep=>{
    if(practiceExercise==='pushup'&&rep.alignmentComplete===false)return null;
    if(practiceExercise!=='throw')return 100*(.5*practiceClamp(rep.excursion/70,0,1)+.3*(practiceExercise==='pushup'?practiceClamp((rep.minAlignment-120)/50,0,1):practiceClamp(1-Math.abs(rep.excursion-practiceReps[0].excursion)/40,0,1))+.2*rep.confidence);
    const range=practiceClamp((rep.excursion-35)/45,0,1);
    const balance=practiceClamp(1-Math.max(0,rep.tiltRange-10)/35,0,1);
    return 100*(.45*range+.35*balance+.20*rep.confidence);
  });
  const score=scores.length&&scores.every(Number.isFinite)?scores.reduce((a,b)=>a+b,0)/scores.length:null;
  practiceScore=score;
  practiceBuildCritiques();
  const result=$('practice-result');result.replaceChildren();
  const h=document.createElement('h3');h.textContent=Number.isFinite(score)?`Set complete · ${Number.isFinite(score)?score.toFixed(3):'unavailable'} / 100`:'Set complete · form grade unavailable';result.append(h);
  const lead=document.createElement('p');lead.textContent=practiceCritiques.length?`${practiceCritiques.length} moment${practiceCritiques.length===1?'':'s'} to review in the replay.`:'All five counted reps met the drill’s visible range and balance checks. Review them yourself too.';result.append(lead);
  const list=document.createElement('div');list.className='practice-critique-list';
  for (const critique of practiceCritiques) { const button=document.createElement('button');button.type='button';button.textContent=`${timecode(critique.time)} · ${critique.message}`;button.disabled=!practiceBlob;button.addEventListener('click',()=>{practiceSeek(critique.time);});list.append(button); }
  result.append(list);
  if(practiceExercise!=='throw'){
    coachMessage('assistant',{what:Number.isFinite(score)?`${score>=85?'Great job.':'Set finished—keep practicing.'} ${practiceExerciseInfo().name}: ${score.toFixed(3)} / 100 on the visible-movement rubric.`:`Five ${practiceExerciseInfo().name.toLowerCase()} reps counted. Form grade unavailable because body alignment was not consistently visible.`,where:practiceCritiques[0]?.message||'No review flag passed the current checks.',why:'This heuristic uses joint excursion, tracking visibility, and push-up body alignment or squat range consistency. It is not a validated form grade.',how:practiceExerciseInfo().hint,resources:[{type:'Technique',title:practiceExerciseInfo().name+' instruction',url:practiceExerciseInfo().source}]});
    for(const c of practiceCritiques)coachMessage('assistant',{what:'Review this rep',where:c.message,why:'Camera perspective and occlusion can affect these estimated joint angles.',how:'Replay this moment slowly, then repeat a comfortable controlled rep.',practiceTime:c.time});
    return;
  }
  const first=practiceCritiques[0];
  const reaction=score>=85?'Great job on this set.':score>=65?'Solid set; there is one area to sharpen.':'Good effort. Let’s clean up the next set.';
  if (typeof coachMessage==='function') coachMessage('assistant',{
    what:`${reaction} Drill score ${Number.isFinite(score)?score.toFixed(3):'unavailable'} / 100 across five counted reps.`,
    where:first?`${timecode(first.time)} · ${first.message}`:'No specific review moment passed the current flags.',
    why:'This score combines elbow movement range, estimated torso lean consistency, and joint visibility. It is not a validated form grade.',
    how:first?.message.includes('visibility')?'Move the camera back, keep the full arm visible, and repeat the set.':first?.message.includes('torso')?'Try a balanced finish, then repeat the same five-rep set.':'Try smooth, comfortable shadow throws and compare the next set.',
    resources:first?.message.includes('torso')?COACH_RESOURCES.balance:COACH_RESOURCES.arm
  });
  for (const critique of practiceCritiques) {
    const visibility=critique.message.includes('visibility'), torso=critique.message.includes('torso');
    coachMessage('assistant',{
      what:visibility?'Tracking needs a clearer elbow view.':torso?'Review the finish balance.':'Review elbow extension.',
      where:`${timecode(critique.time)} · ${critique.message}`,
      why:visibility?'Low visibility makes joint measurements unreliable.':torso?'The estimated torso angle changed across this rep; that can reflect body motion or camera perspective.':'The visible elbow opened through a smaller range in this rep; a single angle cannot define ideal form.',
      how:visibility?'Keep the entire throwing arm visible and use steadier light.':torso?'Rewatch the stride and finish slowly, then try to finish under control.':'Rewatch at half speed and try a smooth, comfortable arm path.',
      resources:torso?COACH_RESOURCES.balance:COACH_RESOURCES.arm,
      practiceTime:critique.time
    });
  }
}
async function practiceFinish(completed=false, failure='') {
  if (practiceFinishing) return;
  practiceFinishing=true;const generation=++practiceGeneration;
  if (practiceAnimationId!=null) { cancelAnimationFrame(practiceAnimationId);practiceAnimationId=null; }
  const recording=practiceRecorder;
  $('practice-stop').disabled=true;
  $('practice-status').textContent=failure || (completed?'Set complete. Saving replay…':'Set stopped. Saving replay…');
  const saved = recording && recording.state!=='inactive' ? new Promise(resolve=>{
    const timer=setTimeout(resolve,2000);
    recording.addEventListener('stop',()=>{clearTimeout(timer);resolve();},{once:true});
    try { recording.stop(); } catch (_) { clearTimeout(timer);resolve(); }
  }) : Promise.resolve();
  if (practiceStream) { practiceStream.getTracks().forEach(track=>track.stop());practiceStream=null; }
  practiceVideo.pause();practiceVideo.srcObject=null;
  await saved;
  if (practiceChunks.length) {
    practiceBlob=new Blob(practiceChunks,{type:recording?.mimeType||practiceChunks[0].type||'video/webm'});
    practiceUrl=URL.createObjectURL(practiceBlob);
    practiceVideo.autoplay=false;practiceVideo.src=practiceUrl;practiceVideo.load();practiceVideo.pause();$('practice-replay-controls').hidden=false;$('practice-camera-label').textContent='SET REPLAY';
  }
  practiceRecorder=null;
  // The next analysis selects its own model mode; stopping must not wait on inference.
  if (generation!==practiceGeneration) return;
  analysisBusy=false;renderPhases();$('practice-goal-start').disabled=false;$('practice-exercise').disabled=false;$('practice-facing').disabled=false;$('practice-start').disabled=false;$('practice-stop').disabled=true;
  if (completed && practiceReps.length===5) { practiceSummary();practiceAwardSet();$('practice-status').textContent=practiceBlob?'Five reps counted. Play the replay to see annotated review moments.':'Five reps counted. Video replay is unavailable in this browser; review the coach notes.'; }
  else $('practice-status').textContent=failure || `Set stopped at ${practiceReps.length} / 5. No grade was issued.`;
  practiceFinishing=false;practiceReplayUpdate();
}
async function practiceStart() {
  if (analysisBusy || practiceStream || practiceFinishing) { notify('Finish the current recording or analysis first.'); return; }
  const generation=++practiceGeneration;
  practiceSetId=typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random()}`;
  practiceExercise=$('practice-exercise').value;practiceExerciseSide=null;practiceReady=false;practiceLastGoodTime=null;
  $('practice-exercise').disabled=true;
  $('practice-goal-start').disabled=true;
  $('practice-pose-label').textContent='WAITING FOR BODY TRACKING';
  if (practiceUrl) { URL.revokeObjectURL(practiceUrl);practiceUrl=null; }
  practiceClearAnnotations();
  practiceBlob=null;practiceChunks=[];practiceSamples=[];practiceReps=[];practiceCritiques=[];practicePose=null;practiceScore=null;practiceStage='waiting';practiceDraft=null;practiceLastWrist=null;practiceLastRepAt=-Infinity;practiceLastAt=0;practiceLastAnalyzeAt=-Infinity;
  $('practice-reward').textContent='';
  $('practice-result').innerHTML='<p>The set summary appears after five counted reps.</p>';
  $('practice-count').innerHTML='0 / 5 <small>REPS</small>';
  $('practice-replay-controls').hidden=true;$('practice-camera-label').textContent='LIVE CAMERA';
  $('practice-facing').disabled=true;$('practice-start').disabled=true;$('practice-status').textContent='Requesting camera access…';
  $('practice-stop').disabled=false;
  practiceDrawMannequin(null);
  analysisBusy=true;renderPhases();
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access is unavailable in this browser.');
    const stream=await requestFacingCamera($('practice-facing').value);
    if (generation!==practiceGeneration) {stream.getTracks().forEach(track=>track.stop());return;}
    practiceStream=stream;configureCameraZoom(stream,"practice");practiceVideo.autoplay=true;practiceVideo.removeAttribute('src');practiceVideo.srcObject=stream;await practiceVideo.play();
    if(generation!==practiceGeneration)return;
    $('practice-status').textContent='Camera ready. Loading body tracker…';
    $('practice-pose-label').textContent='LOADING BODY TRACKER';
    const model=await setPoseMode('VIDEO');
    if (generation!==practiceGeneration) return;
    await model.setOptions({...(practiceNeedsCpu()?{baseOptions:{delegate:'CPU'}}:{}),minPoseDetectionConfidence:.35,minPosePresenceConfidence:.35,minTrackingConfidence:.35});
    if (generation!==practiceGeneration) return;
    if (window.MediaRecorder) {
      try {const chunks=practiceChunks;practiceRecorder=new MediaRecorder(stream);practiceRecorder.addEventListener('dataavailable',event=>{if(event.data.size)chunks.push(event.data);});practiceRecorder.start(500);} catch (_) {practiceRecorder=null;}
    }
    practiceStartTime=performance.now();
    $('practice-stop').disabled=false;
    $('practice-status').textContent=practiceRecorder?`0 / 5 reps · ${practiceExerciseInfo().hint}`:'0 / 5 reps · replay recording unavailable in this browser';
    practiceBeginTracking(model,generation);

  } catch(error) {
    if(generation!==practiceGeneration)return;
    const message=error.name==='NotAllowedError'?'Camera permission was denied. Allow camera access and retry.':`${error.message} Use HTTPS or localhost for camera access.`;
    await practiceFinish(false,message);
  }
}
// Camera-video callbacks can stop when the preview scrolls offscreen on phones.
// Drive inference from the visible page instead, processing each camera timestamp once.
function practiceBeginTracking(model,generation){
  let lastVideoTime=-1,failures=0,frames=0,emptyFrames=0,recovering=false,recovered=practiceNeedsCpu();
  let lastPlaybackRetry=-Infinity;
  const active=()=>generation===practiceGeneration&&Boolean(practiceStream);
  async function recover(){
    if(recovering||recovered||!active())return;
    recovering=true;recovered=true;
    $('practice-status').textContent='Switching body tracking to compatibility mode…';
    try{await model.setOptions({baseOptions:{delegate:'CPU'},runningMode:'VIDEO'});failures=0;}
    catch(error){if(active())$('practice-status').textContent=`Tracker recovery failed: ${String(error.message||error).slice(0,120)}`;}
    finally{recovering=false;}
  }
  const onFrame=now=>{
    practiceAnimationId=null;
    if(!active())return;
    if(practiceVideo.paused&&now-lastPlaybackRetry>2000){lastPlaybackRetry=now;practiceVideo.play().catch(()=>{if(active())$('practice-status').textContent='Camera playback paused. Stop and restart this set.';});}
    const ready=practiceVideo.readyState>=2&&practiceVideo.videoWidth>0&&practiceVideo.videoHeight>0;
    const interval=practiceNeedsCpu()?80:(practiceExercise==='throw'?30:70);
    // Some mobile streams advance their timestamp irregularly; still sample after 500 ms.
    if(!recovering&&ready&&(practiceVideo.currentTime!==lastVideoTime||now-practiceLastAnalyzeAt>=500)&&now-practiceLastAnalyzeAt>=interval){
      lastVideoTime=practiceVideo.currentTime;practiceLastAnalyzeAt=now;
      try{
        const scale=Math.min(1,640/practiceVideo.videoWidth);
        const width=Math.round(practiceVideo.videoWidth*scale),height=Math.round(practiceVideo.videoHeight*scale);
        if(practiceInputCanvas.width!==width||practiceInputCanvas.height!==height){practiceInputCanvas.width=width;practiceInputCanvas.height=height;}
        // A copied image avoids mobile GPU paths that fail on live video textures.
        practiceInputCtx.drawImage(practiceVideo,0,0,width,height);
        poseTimestampMs=Math.max(poseTimestampMs+1,Math.round(now));
        const result=model.detectForVideo(practiceInputCanvas,poseTimestampMs);
        frames++;failures=0;
        const detected=Boolean(result.landmarks?.[0]?.length&&result.worldLandmarks?.[0]?.length);
        emptyFrames=detected?0:emptyFrames+1;
        practiceHandleFrame(result,now);
        if(!detected){
          $('practice-pose-label').textContent=`ANALYZING CAMERA · ${frames} FRAMES`;
          $('practice-status').textContent=result.landmarks?.[0]?.length?'Body found in 2D; 3D joints are not available yet.':`Camera is being analyzed (${frames} frames). No person detected yet—keep your torso and hips visible in good light.`;
          if(emptyFrames>=25&&!recovered)recover();
        }
      }catch(error){
        failures++;
        $('practice-pose-label').textContent='TRACKING ERROR';
        $('practice-status').textContent=`Tracking could not update: ${String(error.message||error).slice(0,140)}`;
        if(!recovered)recover();
        else if(failures>=3){practiceFinish(false,'Body tracking failed. Stop and restart the set; the camera recording is preserved when available.');return;}
      }
    }else if(!ready&&!recovering){$('practice-pose-label').textContent='WAITING FOR CAMERA FRAMES';}
    if(active())practiceAnimationId=requestAnimationFrame(onFrame);
  };
  practiceAnimationId=requestAnimationFrame(onFrame);
}
$('practice-start').addEventListener('click',practiceStart);
$('practice-stop').addEventListener('click',()=>practiceFinish(false));
function mannequinEase(current,target,dt){return current+(target-current)*(1-Math.exp(-Math.min(dt,50)/65));}
function createMannequinOrbit(canvas,redraw,onYaw){
  let current=0,target=0,animation=null,last=null,drag=null;
  const reduced=typeof matchMedia==='function'?matchMedia('(prefers-reduced-motion: reduce)'):null;
  function tick(now){
    animation=null;
    current=reduced?.matches?target:mannequinEase(current,target,last===null?16:now-last);last=now;
    if(Math.abs(target-current)<.02)current=target;
    onYaw(current);redraw();
    if(current!==target)animation=requestAnimationFrame(tick);else last=null;
  }
  function schedule(){if(animation===null)animation=requestAnimationFrame(tick);}
  canvas.addEventListener('pointerdown',event=>{
    if(event.isPrimary===false||event.button>0)return;
    drag={id:event.pointerId,x:event.clientX};canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove',event=>{
    if(!drag||event.pointerId!==drag.id)return;
    target+=(event.clientX-drag.x)*240/Math.max(240,canvas.getBoundingClientRect().width);drag.x=event.clientX;schedule();
  });
  for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,e=>{if(drag?.id===e.pointerId)drag=null;});
  return {turnTo(degrees){target=current+((degrees-current+180)%360+360)%360-180;schedule();}};
}
const practiceOrbit=createMannequinOrbit(practiceCanvas,()=>practiceDrawMannequin(practicePose),angle=>practiceYaw=angle);
$('practice-view').addEventListener('change',()=>practiceOrbit.turnTo(Number($('practice-view').value)));
$('practice-replay-play').addEventListener('click',()=>practiceVideo.paused?practiceVideo.play():practiceVideo.pause());
$('practice-replay-timeline').addEventListener('input',event=>{practiceSeek(Number(event.target.value)/1000*practiceReplayDuration());});
practiceVideo.addEventListener('timeupdate',practiceReplayUpdate);
practiceVideo.addEventListener('loadedmetadata',practiceReplayUpdate);
practiceVideo.addEventListener('seeked',practiceReplayUpdate);
practiceVideo.addEventListener('play',practiceReplayUpdate);
practiceVideo.addEventListener('pause',practiceReplayUpdate);
$('practice-save-video').addEventListener('click',()=>{
  if(!practiceBlob)return;
  const extension=practiceBlob.type.includes('mp4')?'mp4':'webm';
  const file=new File([practiceBlob],`throwlab-practice-${new Date().toISOString().replace(/[:.]/g,'-')}.${extension}`,{type:practiceBlob.type});
  pendingSource={title:practiceExerciseInfo().name+' practice',id:'practice-set',exercise:practiceExercise,duration:practiceReplayDuration()};
  loadVideo(file);
  notify('Practice replay saved as a new trial.');
  if(typeof queueRecordedAnalysis==='function')queueRecordedAnalysis(file);
});
document.addEventListener('throwlab:tab-changed',event=>{if(event.detail.name!=='practice'&&($('practice-start').disabled||practiceStream))practiceFinish(false);});
practiceDrawMannequin(null);

practiceVideo.addEventListener('seeking',practiceClearAnnotations);
practiceVideo.addEventListener('emptied',practiceClearAnnotations);
let practiceReplayAnimation = null;
function practiceReplayTick() {
  practiceReplayAnimation = null;
  if (!practiceBlob || practiceVideo.paused || practiceVideo.ended) return;
  practiceReplayUpdate();
  practiceReplayAnimation = requestAnimationFrame(practiceReplayTick);
}
practiceVideo.addEventListener('play',()=>{if(practiceReplayAnimation===null)practiceReplayTick();});
for(const event of ['pause','ended'])practiceVideo.addEventListener(event,()=>{if(practiceReplayAnimation!==null)cancelAnimationFrame(practiceReplayAnimation);practiceReplayAnimation=null;practiceReplayUpdate();});
$('practice-next-moment').addEventListener('click',()=>{const next=practiceCritiques.find(item=>item.time>practiceVideo.currentTime+.05);practiceSeek(next?.time ?? practiceReplayDuration());});

function practiceShowAngles(world,image) {
  const right=$('hand-select').value==='right';
  const joints=right?[[12,14,16],[24,12,14],[24,26,28]]:[[11,13,15],[23,11,13],[23,25,27]];
  ['elbow','shoulder','knee'].forEach((name,i)=>{
    const visible=world&&joints[i].every(index=>(image?.[index]?.visibility??0)>.55);
    const value=visible?practiceAngle(...joints[i].map(index=>world[index])):null;
    $('practice-'+name+'-angle').textContent=Number.isFinite(value)?value.toFixed(1)+'°':'—';
  });
}

$('practice-exercise').addEventListener('change',()=>{
  const selected=PRACTICE_EXERCISES[$('practice-exercise').value];
  $('practice-exercise-help').textContent=selected.hint;
  $('practice-status').textContent=selected.hint;
});
$('practice-fencing-review').addEventListener('click',()=>{
  if(!practiceBlob)return;
  const duration=practiceReplayDuration(), exercise=practiceExercise;
  const file=new File([practiceBlob],`practice-${exercise}.${practiceBlob.type.includes('mp4')?'mp4':'webm'}`,{type:practiceBlob.type});
  pendingSource={title:PRACTICE_EXERCISES[exercise].name+' practice',id:'practice-'+exercise,exercise};
  loadVideo(file);
  // WebM recordings can report Infinity; use captured frame timestamps for the range.
  state.practiceDuration=duration;
  $('fencing-start').value='0';$('fencing-end').value=String(Math.min(60,duration));
  $('fencing-fps').value=exercise==='throw'?'30':'15';
  activateWorkspaceTab('fencing');updateFencingButtons();
  fencingStatus(fencingBackendMessage()+' Choose the athlete, preview cost, then run. No video has been uploaded yet.');
});

// Completion rewards are independent of the heuristic form score.
const PRACTICE_PROGRESS_KEY='throwlab.practice-progress.v1';
function practiceDay(date=new Date()){
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}
function practiceDayNumber(day){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day||''))return NaN;
  const [y,m,d]=day.split('-').map(Number);return Date.UTC(y,m-1,d)/86400000;
}
function practiceEmptyProgress(){return {points:0,sets:0,reps:0,streak:0,best:0,lastDay:null,lastSet:null,exercises:[],days:[]};}
function practiceReadProgress(){
  try{
    const raw=JSON.parse(localStorage.getItem(PRACTICE_PROGRESS_KEY));
    if(!raw||!['points','sets','reps','streak','best'].every(k=>Number.isSafeInteger(raw[k])&&raw[k]>=0))return practiceEmptyProgress();
    return {...practiceEmptyProgress(),...raw,days:Array.isArray(raw.days)?raw.days.filter(day=>Number.isFinite(practiceDayNumber(day))).slice(-90):raw.lastDay?[raw.lastDay]:[],exercises:Array.isArray(raw.exercises)?raw.exercises.filter(x=>PRACTICE_EXERCISES[x]):[]};
  }catch(_){return practiceEmptyProgress();}
}
let practiceProgress=practiceReadProgress();
function practiceNextProgress(previous,day,setId,exercise){
  if(!setId||previous.lastSet===setId)return null;
  const gap=practiceDayNumber(day)-practiceDayNumber(previous.lastDay);
  const firstToday=previous.lastDay!==day;
  const streak=firstToday?(gap===1?previous.streak+1:1):previous.streak;
  const earned=100+(firstToday?25:0);
  return {earned,firstToday,progress:{points:previous.points+earned,sets:previous.sets+1,reps:previous.reps+5,streak,best:Math.max(previous.best,streak),lastDay:day,lastSet:setId,days:[...new Set([...(previous.days||[]),day])].sort().slice(-90),exercises:[...new Set([...previous.exercises,exercise])]}};
}
function practiceRenderProgress(){
  const p=practiceProgress,day=practiceDay(),gap=practiceDayNumber(day)-practiceDayNumber(p.lastDay);
  const currentStreak=gap===0||gap===1?p.streak:0;
  const level=Math.floor(p.points/500)+1,within=p.points%500;
  $('practice-points').textContent=p.points.toLocaleString();
  $('practice-streak').textContent=String(currentStreak);
  $('practice-level').textContent=`Level ${level}`;
  $('practice-level-bar').value=within;
  $('practice-level-progress').textContent=`${within} / 500 points to level ${level+1}`;
  $('practice-daily-goal').textContent=p.lastDay===day?'Daily goal complete. Extra practice is optional.':'Today’s goal: one comfortable five-rep set.';
  $('practice-history').textContent=`${p.sets} sets · ${p.reps} reps · best streak ${p.best} day${p.best===1?'':'s'}`;
  $('practice-goal-start').textContent=p.lastDay===day?'Start another set':'Start today’s set';
  $('practice-week').replaceChildren();
  for(let i=6;i>=0;i--){const date=new Date();date.setDate(date.getDate()-i);const key=practiceDay(date),done=(p.days||[]).includes(key)||p.lastDay===key;const cell=document.createElement('span');cell.className=done?'practice-day is-complete':'practice-day';cell.setAttribute('role','listitem');cell.setAttribute('aria-label',`${key}: ${done?'set completed':'no completed set'}`);cell.textContent=date.toLocaleDateString(undefined,{weekday:'short'});$('practice-week').append(cell);}
  $('practice-milestone').textContent=p.sets>=20?'20-set milestone earned':p.exercises.length===3?'All three movements practiced':p.sets>=5?'Five-set milestone earned':p.sets>=1?'First set complete':'Your first set starts your progress';
}
function practiceAwardSet(){
  // Re-read storage to include another tab’s latest completed set.
  const saved=practiceReadProgress();if(saved.points>practiceProgress.points)practiceProgress=saved;
  const award=practiceNextProgress(practiceProgress,practiceDay(),practiceSetId,practiceExercise);
  if(!award)return;
  const oldLevel=Math.floor(practiceProgress.points/500)+1;
  practiceProgress=award.progress;
  let persisted=true;try{localStorage.setItem(PRACTICE_PROGRESS_KEY,JSON.stringify(practiceProgress));}catch(_){persisted=false;}
  practiceRenderProgress();
  const level=Math.floor(practiceProgress.points/500)+1;
  $('practice-reward').textContent=`+${award.earned} points · set complete${award.firstToday?' + daily bonus':''}${level>oldLevel?` · Level ${level} reached!`:''}${persisted?'':' · Progress is temporary: browser storage is unavailable.'}`;
}
window.addEventListener('storage',event=>{if(event.key===PRACTICE_PROGRESS_KEY){practiceProgress=practiceReadProgress();practiceRenderProgress();}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)practiceRenderProgress();});
practiceRenderProgress();

let practiceFlipping=false;
$('practice-flip').addEventListener('click',async()=>{
  if(practiceFlipping||practiceFinishing)return;
  if(analysisBusy&&!practiceStream&&!$('practice-start').disabled){notify('Finish the current analysis first.');return;}
  practiceFlipping=true;$('practice-flip').disabled=true;
  const active=$('practice-start').disabled;
  try{
    if(active){
      await practiceFinish(false);
      if(practiceBlob){
        const extension=practiceBlob.type.includes('mp4')?'mp4':'webm';
        pendingSource={title:practiceExerciseInfo().name+' · before camera flip',id:'practice-'+practiceExercise,exercise:practiceExercise};
        loadVideo(new File([practiceBlob],`practice-before-flip-${Date.now()}.${extension}`,{type:practiceBlob.type}));
        activateWorkspaceTab('practice');
      }
    }
    $('practice-facing').value=$('practice-facing').value==='user'?'environment':'user';
    if(active)await practiceStart();
    else $('practice-status').textContent='Camera switched. Start a set to open the selected camera.';
  }finally{practiceFlipping=false;$('practice-flip').disabled=false;}
});

$('practice-goal-start').addEventListener('click',practiceStart);
$('practice-rewards-toggle').addEventListener('click',()=>{
  const details=$('practice-progress-details');details.hidden=!details.hidden;
  $('practice-rewards-toggle').setAttribute('aria-expanded',String(!details.hidden));
  $('practice-rewards-toggle').textContent=details.hidden?'View progress':'Hide progress';
});
