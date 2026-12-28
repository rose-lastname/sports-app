// Independent replay of saved trial poses; never invent depth from a 2D-only scan.
const cueReplayCanvas=$('cue-replay-canvas');
let cueReplayId=null,cueReplayTime=0,cueReplayYaw=0,cueReplayAnimation=null,cueReplayLast=null;
const cueWorldMap={0:'head',11:'left_shoulder',12:'right_shoulder',13:'left_elbow',14:'right_elbow',15:'left_wrist',16:'right_wrist',19:'left_hand',20:'right_hand',23:'left_hip',24:'right_hip',25:'left_knee',26:'right_knee',27:'left_ankle',28:'right_ankle',31:'left_foot',32:'right_foot'};
function cueReplayTrial(){return trials.find(t=>t.id===cueReplayId);}
function cueReplayData(){
  const trial=cueReplayTrial(),fencing=Boolean(trial?.motionFencing?.frames?.length);
  return {trial,fencing,frames:fencing?trial.motionFencing.frames:(trial?.motionLocal?.frames||[])};
}
function cueReplayWorld(frame,data){
  if(!frame?.detected||frame.interpolated)return null;
  if(!data.fencing)return frame.world||null;
  const world=Array(33).fill(null),names=data.trial.motionFencing.names;
  for(const [i,name] of Object.entries(cueWorldMap)){
    const p=frame.joints?.[jointIndex(names,name)];
    if(Array.isArray(p)&&p.slice(0,3).every(Number.isFinite))world[i]={x:p[0],y:-p[1],z:p[2]};
  }
  // Hand/foot tips are display-only fallbacks. Measurements use named joints.
  for(const [tip,joint] of [[19,15],[20,16],[31,27],[32,28]])world[tip]??=world[joint];
  return world;
}
function cueReplayVisible(frame,data,ids){
  return data.fencing || ids.every(i=>(frame?.pose?.[i]?.visibility??0)>=.55);
}
function cueReplayMeasurementRows(frame,previous,data){
  const world=cueReplayWorld(frame,data),old=cueReplayWorld(previous,data);
  const rows=[];
  function angle(ids){return world&&cueReplayVisible(frame,data,ids)?practiceAngle(...ids.map(i=>world[i])):null;}
  for(const [side,s,e,w,h,k,a] of [['Left',11,13,15,23,25,27],['Right',12,14,16,24,26,28]]){
    for(const [label,ids] of [['elbow',[s,e,w]],['shoulder',[h,s,e]],['hip',[s,h,k]],['knee',[h,k,a]]])rows.push([`${side} ${label}`,angle(ids),'°']);
  }
  const right=(data.trial?.throwingHand||'right')==='right', [s,e,w,h]=right?[12,14,16,24]:[11,13,15,23];
  const dt=frame&&previous?frame.time-previous.time:0;
  let velocity=null,speed=null,tilt=null,separation=null;
  if(world&&[s,h].every(i=>world[i])&&cueReplayVisible(frame,data,[s,h])){
    const shoulder=world[s],hip=world[h],torso=Math.hypot(hip.x-shoulder.x,hip.y-shoulder.y,hip.z-shoulder.z);
    tilt=torso?Math.acos(practiceClamp((hip.y-shoulder.y)/torso,-1,1))*180/Math.PI:null;
    if(old&&dt>.001&&dt<.5&&[s,e,w,h].every(i=>world[i]&&old[i])&&cueReplayVisible(frame,data,[s,e,w,h])&&cueReplayVisible(previous,data,[s,e,w,h])){
      const currentAngle=practiceAngle(world[s],world[e],world[w]),oldAngle=practiceAngle(old[s],old[e],old[w]);
      if(currentAngle!==null&&oldAngle!==null)velocity=(currentAngle-oldAngle)/dt;
      if(data.fencing)speed=Math.hypot(world[w].x-old[w].x,world[w].y-old[w].y,world[w].z-old[w].z)/dt;
      else if(torso>.05)speed=Math.hypot(...['x','y','z'].map(axis=>(world[w][axis]-world[s][axis])-(old[w][axis]-old[s][axis])))/dt/torso;
    }
  }
  if(world&&[11,12,23,24].every(i=>world[i])&&cueReplayVisible(frame,data,[11,12,23,24])){
    const a=[world[12].x-world[11].x,world[12].z-world[11].z],b=[world[24].x-world[23].x,world[24].z-world[23].z];
    if(Math.hypot(...a)>.01&&Math.hypot(...b)>.01)separation=Math.abs(Math.atan2(a[0]*b[1]-a[1]*b[0],a[0]*b[0]+a[1]*b[1]))*180/Math.PI;
  }
  rows.push(['Trunk tilt',tilt,'°'],['Shoulder–hip separation',separation,'°'],['Throwing elbow velocity',velocity,'°/s'],['Wrist speed',speed,' m/s']);
  if(!data.fencing)return rows.map(([label,,unit])=>[label,null,label==='Wrist speed'?' m/s':unit]);
  const names=data.trial.motionFencing.names,side=(data.trial.throwingHand||'right');
  const point=name=>frame?.detected&&!frame.interpolated?frame.joints?.[jointIndex(names,name)]:null;
  const wrist=point(side+'_wrist'),pelvis=point('pelvis'),leftFoot=point('left_ankle'),rightFoot=point('right_ankle');
  const initial=data.frames?.find(f=>f.detected&&!f.interpolated)?.joints?.[jointIndex(names,'pelvis')];
  const valid=p=>Array.isArray(p)&&p.length>=3&&p.slice(0,3).every(Number.isFinite);
  rows.push(['Wrist height',valid(wrist)?wrist[1]:null,' m'],['Pelvis height',valid(pelvis)?pelvis[1]:null,' m'],['Pelvis displacement',valid(pelvis)&&valid(initial)?Math.hypot(...pelvis.map((v,i)=>v-initial[i])):null,' m'],['Foot separation',valid(leftFoot)&&valid(rightFoot)?Math.hypot(leftFoot[0]-rightFoot[0],leftFoot[2]-rightFoot[2]):null,' m']);
  return rows;
}
function cueReplayBounds(){
  const data=cueReplayData();
  return [0,cueReplayId===activeTrialId?knownVideoDuration():(data.trial?.source?.duration||data.frames.at(-1)?.time||0)];
}
function cueDrawVideo(){
  const canvas=$('cue-video-canvas'),ctx=canvas.getContext('2d');
  if(cueReplayId===activeTrialId&&video.readyState>=2){
    const ratio=video.videoHeight/video.videoWidth;
    if(Number.isFinite(ratio)&&ratio>0){const height=Math.round(640*ratio);if(canvas.height!==height)canvas.height=height;}
    ctx.drawImage(video,0,0,canvas.width,canvas.height);
    $('cue-video-status').textContent=cueReplayTrial()?.file?.name||'Recorded trial';
  }else{ctx.clearRect(0,0,canvas.width,canvas.height);$('cue-video-status').textContent=cueReplayTrial()?'Loading video…':'Add a video to begin.';}
}
function cueReplayDraw(){
  cueDrawVideo();
  const data=cueReplayData(),frames=data.frames;
  let index=0;
  // Binary search avoids rescanning a long trial on every animation frame.
  let lo=0,hi=frames.length;
  while(lo<hi){const mid=(lo+hi)>>1;if(frames[mid].time<cueReplayTime)lo=mid+1;else hi=mid;}
  index=Math.min(lo,frames.length-1);if(index>0&&Math.abs(frames[index-1].time-cueReplayTime)<Math.abs(frames[index].time-cueReplayTime))index--;
  const candidate=frames[index],frame=candidate&&Math.abs(candidate.time-cueReplayTime)<=.2?candidate:null;
  const world=cueReplayWorld(frame,data);
  const complete=world&&Object.keys(cueWorldMap).every(i=>world[i]);
  cueReplayCanvas.hidden=!complete;$('cue-replay-empty').hidden=Boolean(complete);
  $('cue-replay-empty').textContent=!frames.length?'Scan this throw or run FencingAI 3D first.':!data.fencing&&!frames.some(f=>f.world)?'This older scan contains 2D data only. Rescan to capture estimated 3D joints.':'Pose unavailable at this time. Scrub to a clearly tracked frame.';
  if(complete)practiceDrawMannequin(world,cueReplayCanvas,cueReplayYaw);
  const metrics=$('cue-replay-metrics');metrics.replaceChildren();
  for(const [label,value,unit] of cueReplayMeasurementRows(frame,frames[index-1],data)){
    const item=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=Number.isFinite(value)?`${value.toFixed(1)}${unit}`:'—';item.append(dt,dd);metrics.append(item);
  }
  $('cue-replay-time').textContent=timecode(cueReplayTime);
  const [start,end]=cueReplayBounds();
  $('cue-replay-timeline').value=end>start?Math.round((cueReplayTime-start)/(end-start)*1000):0;
}
function cueReplayPause(){if(cueReplayId===activeTrialId)video.pause();if(cueReplayAnimation!==null)cancelAnimationFrame(cueReplayAnimation);cueReplayAnimation=null;cueReplayLast=null;$('cue-replay-play').textContent='Play video + pose';}
function cueReplayRefresh(){
  if($('cue-panel').hidden)return;
  const select=$('cue-replay-trial'),old=cueReplayId;select.replaceChildren();
  for(const trial of trials){const option=document.createElement('option');option.value=trial.id;option.textContent=`${trial.number}. ${trial.source?.title||trial.file.name} · ${cueAssignment(trial).group||'unassigned'}`;select.append(option);}
  cueReplayId=trials.some(t=>t.id===old)?old:(activeTrialId||trials[0]?.id||null);select.value=cueReplayId||'';
  if(cueReplayId&&cueReplayId!==activeTrialId&&!analysisBusy){
    const trial=cueReplayTrial();switchingTrialId=trial.id;pendingSource=trial.source;loadVideo(trial.file);activateWorkspaceTab('cue');return;
  }
  const data=cueReplayData(),has3d=data.fencing||data.frames.some(f=>f.world);
  if(old!==cueReplayId){cueReplayPause();cueReplayTime=data.frames[0]?.time||0;}
  $('cue-replay-source').textContent=data.fencing?'FencingAI 3D · meters · recorded trial':has3d?'Local mannequin preview · run FencingAI 3D for measurements in standard units':data.trial?'No 3D pose yet for this trial.':'Load a throw to start.';
  for(const id of ['play','back','forward','timeline'])$('cue-replay-'+id).disabled=!data.trial||analysisBusy;
  $('cue-replay-release').disabled=!data.trial||!Number.isFinite(data.trial?.events?.['ball-release']);
  $('cue-replay-analyze').disabled=!data.trial||analysisBusy;
  $('cue-scan').disabled=!data.trial||analysisBusy;
  $('cue-mark-release').disabled=!data.trial||analysisBusy;
  select.disabled=!trials.length||analysisBusy;cueReplayDraw();
}
$('cue-replay-trial').addEventListener('change',()=>{cueReplayPause();cueReplayId=$('cue-replay-trial').value;cueReplayTime=cueReplayData().frames[0]?.time||0;const trial=cueReplayTrial();if(trial&&trial.id!==activeTrialId&&!analysisBusy){switchingTrialId=trial.id;pendingSource=trial.source;loadVideo(trial.file);activateWorkspaceTab('cue');}cueReplayRefresh();});
$('cue-replay-play').addEventListener('click',()=>{
  if(cueReplayAnimation!==null){cueReplayPause();return;}
  const [start,end]=cueReplayBounds();if(!end)return;
  if(cueReplayTime>=end)cueReplayTime=start;
  $('cue-replay-play').textContent='Pause';
  const linked=cueReplayId===activeTrialId&&video.readyState>=2;
  if(linked){video.currentTime=cueReplayTime;video.playbackRate=Number($('cue-replay-speed').value);video.play().catch(()=>cueReplayPause());}
  function tick(now){
    if($('cue-panel').hidden||(linked&&video.paused)){cueReplayPause();return;}
    if(linked)cueReplayTime=video.currentTime;
    else if(cueReplayLast!==null)cueReplayTime+=Math.min(now-cueReplayLast,100)/1000*Number($('cue-replay-speed').value);
    cueReplayLast=now;cueReplayTime=Math.min(cueReplayTime,end);cueReplayDraw();
    if(cueReplayTime>=end){cueReplayPause();return;}
    cueReplayAnimation=requestAnimationFrame(tick);
  }
  cueReplayAnimation=requestAnimationFrame(tick);
});
$('cue-replay-timeline').addEventListener('input',()=>{cueReplayPause();const [start,end]=cueReplayBounds();cueReplayTime=start+Number($('cue-replay-timeline').value)/1000*(end-start);if(cueReplayId===activeTrialId&&video.readyState>=2)video.currentTime=cueReplayTime;cueReplayDraw();});
for(const [id,step] of [['back',-1],['forward',1]])$('cue-replay-'+id).addEventListener('click',()=>{cueReplayPause();const frames=cueReplayData().frames;const next=step>0?frames.find(f=>f.time>cueReplayTime+.0001):frames.findLast(f=>f.time<cueReplayTime-.0001);cueReplayTime=next?next.time:Math.max(0,Math.min(cueReplayBounds()[1],cueReplayTime+step/(Number(cueReplayTrial()?.frameRate)||30)));if(cueReplayId===activeTrialId&&video.readyState>=2)video.currentTime=cueReplayTime;cueReplayDraw();});
$('cue-replay-release').addEventListener('click',()=>{cueReplayPause();const t=cueReplayTrial()?.events?.['ball-release'];if(Number.isFinite(t))cueReplayTime=t;if(cueReplayId===activeTrialId&&video.readyState>=2)video.currentTime=cueReplayTime;cueReplayDraw();});
const cueReplayOrbit=createMannequinOrbit(cueReplayCanvas,cueReplayDraw,angle=>cueReplayYaw=angle);
$('cue-replay-view').addEventListener('change',()=>cueReplayOrbit.turnTo(Number($('cue-replay-view').value)));
$('cue-replay-analyze').addEventListener('click',()=>{
  const trial=cueReplayTrial();if(!trial||analysisBusy)return;
  cueReplayPause();
  if(trial.id!==activeTrialId){switchingTrialId=trial.id;pendingSource=trial.source;loadVideo(trial.file);}
  activateWorkspaceTab('fencing');notify('Choose the athlete and preview cost before submitting this trial to FencingAI.');
});
document.addEventListener('throwlab:tab-changed',event=>{if(event.detail.name==='cue')cueReplayRefresh();else cueReplayPause();});
document.addEventListener('throwlab:trials-changed',cueReplayRefresh);
document.addEventListener('throwlab:video-removed',cueReplayRefresh);
$('cue-trials').addEventListener('change',cueReplayRefresh);

$('cue-replay-speed').addEventListener('change',()=>{if(cueReplayId===activeTrialId)video.playbackRate=Number($('cue-replay-speed').value);});
video.addEventListener('timeupdate',()=>{if(!$('cue-panel').hidden&&cueReplayId===activeTrialId&&cueReplayAnimation===null){cueReplayTime=video.currentTime;cueReplayDraw();}});

video.addEventListener('loadedmetadata',()=>{if(!$('cue-panel').hidden&&cueReplayId===activeTrialId){video.currentTime=cueReplayTime;cueReplayDraw();}});

video.addEventListener('seeked',()=>{if(!$('cue-panel').hidden)cueReplayDraw();});
$('cue-upload').addEventListener('click',()=>{if(!analysisBusy)$('cue-file').click();});
$('cue-file').addEventListener('change',event=>{
  const file=event.target.files[0];event.target.value='';if(!file||analysisBusy)return;
  cueReplayPause();cueReplayId=null;pendingSource=null;loadVideo(file);cueReplayId=activeTrialId;cueReplayTime=0;activateWorkspaceTab('cue');cueReplayRefresh();
});
$('cue-scan').addEventListener('click',async()=>{
  if(analysisBusy||cueReplayId!==activeTrialId)return;
  cueReplayPause();activateWorkspaceTab('motion');await scanFullVideo();snapshotActiveTrial();
});
$('cue-mark-release').addEventListener('click',()=>{
  if(analysisBusy||cueReplayId!==activeTrialId)return;
  state.events['ball-release']=cueReplayTime;renderEvents();saveReview();snapshotActiveTrial();cueRender();cueReplayRefresh();notify('Ball Release marked at '+timecode(cueReplayTime));
});
