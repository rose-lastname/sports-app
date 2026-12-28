const fs=require('fs'),vm=require('vm'),assert=require('assert');
const elements=new Map();
const fake=()=>({textContent:'',innerHTML:'',value:'0',disabled:false,hidden:false,style:{},classList:{add(){},remove(){}},addEventListener(){},setAttribute(){},replaceChildren(){this.children=[]},append(...items){(this.children??=[]).push(...items)},getContext(){return ctx},getTracks(){return[]},pause(){},load(){},scrollIntoView(){}});
const ctx={clearRect(){},fillRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},fill(){},arc(){},fillText(){},drawImage(){},ellipse(){},closePath(){}};
const $=id=>{if(!elements.has(id))elements.set(id,fake());return elements.get(id)};
$('practice-canvas').width=640;$('practice-canvas').height=450;$('practice-replay-canvas').width=640;$('practice-replay-canvas').height=450;$('hand-select').value='right';
const messages=[];
const scope={$,document:{getElementById:$,createElement:()=>fake(),addEventListener(){}},getComputedStyle:()=>({getPropertyValue:()=> '#ddd'}),performance:{now:()=>0},navigator:{},window:{addEventListener(){}},localStorage:{getItem(){return null},setItem(){}},URL,Blob,File:class{},console,setTimeout,clearTimeout,Math,Number,Date,COACH_RESOURCES:{arm:[],balance:[]},coachMessage:(role,message)=>messages.push({role,message}),timecode:x=>x.toFixed(2),renderPhases(){},requestFacingCamera(){return scope.navigator.mediaDevices.getUserMedia()},poseLandmarker:null,analysisBusy:true,notify(){},activateWorkspaceTab(){},loadVideo(){},pendingSource:null,poseTimestampMs:0};
vm.createContext(scope);vm.runInContext(fs.readFileSync(require('path').join(__dirname,'practice.js'),'utf8'),scope);

(async()=>{
// A stop event that never arrives must not keep the camera running.
let stopped=0;scope.track={stop(){stopped++}};
vm.runInContext("practiceStream={getTracks:()=>[track]};practiceRecorder={state:'recording',addEventListener(){},stop(){}}",scope);
const stopping=vm.runInContext('practiceFinish(false)',scope);
assert.equal(stopped,1);assert.equal(vm.runInContext('practiceStream',scope),null);
await stopping;assert.equal($('practice-start').disabled,false);assert.equal(scope.analysisBusy,false);
// Stop while permission is pending: a late stream must be closed.
let resolveCamera;scope.navigator.mediaDevices={getUserMedia:()=>new Promise(r=>resolveCamera=r)};
$('practice-video').requestVideoFrameCallback=()=>1;$('practice-exercise').value='squat';
const starting=vm.runInContext('practiceStart()',scope);assert.equal($('practice-stop').disabled,false);
await vm.runInContext('practiceFinish(false)',scope);resolveCamera({getTracks:()=>[scope.track]});await starting;assert.equal(stopped,2);
// Exercise counter must see top -> bottom -> top, and reset after occlusion.
vm.runInContext("practiceMetricsOriginal=practiceBodyweightMetrics;practiceBodyweightMetrics=()=>testMetric;practiceExercise='squat';practiceReps=[];practiceStage='waiting';practiceReady=false;practiceFinishing=false;practiceLastGoodTime=null;practiceFinish=()=>{}",scope);
let t=0;function feed(angle,good=true){scope.testMetric=good?{angle,alignment:175,confidence:.95}:null;scope.seconds=t+=.2;vm.runInContext('practiceHandleExercise([],[],seconds)',scope);}
feed(90);feed(170);assert.equal(vm.runInContext('practiceReps.length',scope),0);
feed(90);feed(90,false);feed(170);assert.equal(vm.runInContext('practiceReps.length',scope),0);
for(let i=0;i<5;i++){feed(170);feed(90);feed(100);feed(170);}
assert.equal(vm.runInContext('practiceReps.length',scope),5);
vm.runInContext('practiceSummary()',scope);assert(Number.isFinite(vm.runInContext('practiceScore',scope)));
scope.prior=vm.runInContext('practiceEmptyProgress()',scope);
function award(day,id){scope.day=day;scope.setId=id;return vm.runInContext("practiceNextProgress(prior,day,setId,'squat')",scope);}
let reward=award('2026-12-31','a');assert.equal(reward.earned,125);scope.prior=reward.progress;
assert.equal(award('2026-12-31','a'),null);
reward=award('2026-12-31','b');assert.equal(reward.earned,100);assert.equal(reward.progress.streak,1);scope.prior=reward.progress;
reward=award('2027-01-01','c');assert.equal(reward.progress.streak,2);scope.prior=reward.progress;
reward=award('2027-01-03','d');assert.equal(reward.progress.streak,1);assert.equal(reward.progress.best,2);assert.equal(reward.progress.points,475);
// Realistic extension and brief occlusion should not silently discard a rep.
function resetCounter(){vm.runInContext('practiceReps=[];practiceStage="waiting";practiceReady=false;practiceLastGoodTime=null;practiceExercise="pushup"',scope);}
function at(time,angle){scope.seconds=time;scope.testMetric=angle===null?null:{angle,alignment:175,confidence:.9};vm.runInContext('practiceHandleExercise([],[],seconds)',scope);}
resetCounter();at(0,145);at(.1,110);at(.18,null);at(.25,108);at(.4,145);assert.equal(vm.runInContext('practiceReps.length',scope),1);
resetCounter();at(0,145);at(.1,110);at(.5,null);at(.6,145);assert.equal(vm.runInContext('practiceReps.length',scope),0);
resetCounter();at(0,145);at(.1,130);at(.2,128);at(.4,145);assert.equal(vm.runInContext('practiceReps.length',scope),0);
resetCounter();at(0,145);at(.1,110);at(.3,145);assert.equal(vm.runInContext('practiceReps.length',scope),0);
console.log('PASS: 145-degree extension, brief gap tolerance, long-gap reset and partial-rep rejection');
// Actual exercise geometry, including a clearer left side, must count full cycles.
vm.runInContext('practiceBodyweightMetrics=practiceMetricsOriginal;practiceReps=[];practiceExerciseSide=null;practiceStage="waiting";practiceReady=false;practiceLastGoodTime=null',scope);
function exercisePose(kind,bottom){
 const w=Array.from({length:33},()=>({x:0,y:0,z:0}));
 for(const [shoulder,elbow,wrist,hip,knee,ankle,z] of [[11,13,15,23,25,27,-.1],[12,14,16,24,26,28,.1]]){
  if(kind==='pushup'){
   w[shoulder]={x:-.4,y:bottom?-.12:-.3,z};w[elbow]={x:bottom?-.25:-.4,y:bottom?-.12:-.15,z};w[wrist]={x:-.4,y:0,z};w[hip]={x:0,y:bottom?-.12:-.3,z};w[knee]={x:.4,y:-.1,z};w[ankle]={x:.8,y:0,z};
  }else{w[shoulder]={x:bottom?-.4:0,y:bottom?-.2:-.7,z};w[hip]={x:bottom?-.4:0,y:bottom?.3:-.2,z};w[knee]={x:0,y:.3,z};w[ankle]={x:0,y:.8,z};}
 }
 return w;
}
for(const kind of ['pushup','squat']){
 scope.kind=kind;vm.runInContext('practiceExercise=kind;practiceReps=[];practiceStage="waiting";practiceReady=false;practiceLastGoodTime=null',scope);
 let t=0;
 for(let rep=0;rep<5;rep++)for(const bottom of [false,true,true,false]){
  scope.world=exercisePose(kind,bottom);scope.image=Array.from({length:33},(_,i)=>({visibility:i%2===0?.3:.95}));scope.seconds=t+=.2;
  vm.runInContext('practiceHandleExercise(world,image,seconds)',scope);
 }
 assert.equal(vm.runInContext('practiceReps.length',scope),5,kind+' counted reps');assert.equal(vm.runInContext('practiceExerciseSide',scope),1);
}
scope.world=exercisePose('pushup',false);scope.image=Array.from({length:33},()=>({visibility:.95}));scope.image[27].visibility=0;scope.image[28].visibility=0;
vm.runInContext('practiceExercise="pushup";practiceStage="waiting";practiceReady=false',scope);
const partialBody=vm.runInContext('practiceBodyweightMetrics(world,image)',scope);assert(Number.isFinite(partialBody.angle));assert.equal(partialBody.alignment,null);
console.log('PASS: hidden ankles do not block clear push-up rep tracking; alignment remains ungraded');
console.log('PASS: real joint geometry counts five squats and push-ups using the visible side');
// Throw detector rejects isolated bends, lowered-arm curls and tracking gaps.
vm.runInContext("practiceExercise='throw';practiceReps=[];practiceLastRepAt=-Infinity;practiceResetThrow()",scope);
function throwFrame(time,angle,{elevation=90,speed=2,x=0,confidence=.95}={}){
 scope.m={angle,elevation,speed,relative:{x,y:0,z:0},torso:.5,tilt:10,confidence,armConfidence:confidence};scope.seconds=time;
 vm.runInContext('practiceHandleThrow(m,seconds)',scope);
}
throwFrame(0,90);throwFrame(.05,160,{x:.6});assert.equal(vm.runInContext('practiceReps.length',scope),0);
vm.runInContext('practiceResetThrow()',scope);
throwFrame(1,90,{elevation:20});throwFrame(1.2,160,{elevation:20,x:.6});assert.equal(vm.runInContext('practiceReps.length',scope),0);
throwFrame(2,90);throwFrame(2.05,90,{confidence:.3});throwFrame(2.2,160,{x:.6});assert.equal(vm.runInContext('practiceReps.length',scope),0);
vm.runInContext('practiceResetThrow()',scope);
for(let i=0;i<5;i++){let t=4+i*2;throwFrame(t,90);throwFrame(t+.04,95,{x:.03});throwFrame(t+.09,120,{x:.2});throwFrame(t+.17,160,{x:.6});}
assert.equal(vm.runInContext('practiceReps.length',scope),5);
// The renderer preserves horizontal push-up posture and anchors the support plane.
scope.pushupWorld=Array.from({length:33},()=>({x:0,y:-.3,z:0}));
for(const [i,x,y,z] of [[0,-.65,-.3,0],[11,-.4,-.3,-.15],[12,-.4,-.3,.15],[13,-.4,-.15,-.15],[14,-.4,-.15,.15],[15,-.4,0,-.15],[16,-.4,0,.15],[19,-.4,0,-.15],[20,-.4,0,.15],[23,0,-.3,-.1],[24,0,-.3,.1],[25,.4,-.15,-.1],[26,.4,-.15,.1],[27,.8,0,-.1],[28,.8,0,.1],[31,.85,0,-.1],[32,.85,0,.1]])scope.pushupWorld[i]={x,y,z};
const geometry=vm.runInContext('mannequinGeometry(pushupWorld,640,450,0)',scope);
const shoulder=geometry.project(12),hip=geometry.project(24);
assert(Math.abs(shoulder.x-hip.x)>4*Math.abs(shoulder.y-hip.y));assert(Math.abs(geometry.floorY-.035)<.00001);
vm.runInContext('practiceDrawMannequin(pushupWorld)',scope);
assert.equal(scope.pushupWorld[12].y,-.3); // Renderer never rewrites measured pose.
console.log('PASS: horizontal push-up posture and shared support plane');
// Smooth rotation must converge without overshoot and be frame-rate independent.
let yaw60=0,yaw120=0;
for(let n=0;n<60;n++){scope.current=yaw60;scope.dt=1000/60;yaw60=vm.runInContext('mannequinEase(current,90,dt)',scope);assert(yaw60<=90);}
for(let n=0;n<120;n++){scope.current=yaw120;scope.dt=1000/120;yaw120=vm.runInContext('mannequinEase(current,90,dt)',scope);}
assert(Math.abs(yaw60-yaw120)<.0001);assert(Math.abs(90-yaw60)<.01);
// Cue Lab must not turn a 2D-only frame or interpolated frame into measured 3D.
scope.trials=[];scope.activeTrialId=null;scope.video=fake();scope.cueAssignment=()=>({group:''});
vm.runInContext(fs.readFileSync(require('path').join(__dirname,'cue-replay.js'),'utf8'),scope);
scope.frame={detected:true,pose:[]};scope.data={fencing:false,trial:{throwingHand:'right'}};
assert.equal(vm.runInContext('cueReplayWorld(frame,data)',scope),null);
assert(vm.runInContext('cueReplayMeasurementRows(frame,null,data).every(row=>row[1]===null)',scope));
scope.knownVideoDuration=()=>4.42;scope.activeTrialId='real';scope.trials=[{id:'real',file:{name:'throw.mp4'}}];vm.runInContext("cueReplayId='real'",scope);assert.equal(vm.runInContext('cueReplayBounds()[1]',scope),4.42);assert.equal(vm.runInContext('cueReplayData().frames.length',scope),0);
console.log('PASS: unscanned real clips retain full playback bounds');
scope.frame={detected:true,interpolated:true,world:[]};assert.equal(vm.runInContext('cueReplayWorld(frame,data)',scope),null);
scope.frame={detected:true,joints:[[1,2,3]]};scope.data={fencing:true,trial:{motionFencing:{names:['head']}}};scope.jointIndex=(names,name)=>names.indexOf(name);
assert.equal(vm.runInContext('cueReplayWorld(frame,data)[0].y',scope),-2);
// Strict facing selection; only unavailable-camera failures may fall back.
const appCode=fs.readFileSync(require('path').join(__dirname,'app.js'),'utf8');
vm.runInContext(appCode.slice(appCode.indexOf('async function requestFacingCamera('),appCode.indexOf("$('flip-record-camera').addEventListener")),scope);
let calls=[];scope.navigator.mediaDevices.getUserMedia=async options=>{calls.push(options);return {ok:true}};
await vm.runInContext("requestFacingCamera('environment')",scope);assert.equal(calls[0].video.facingMode.exact,'environment');
calls=[];scope.navigator.mediaDevices.getUserMedia=async options=>{calls.push(options);if(calls.length===1)throw Object.assign(new Error(),{name:'OverconstrainedError'});return {ok:true}};
await vm.runInContext("requestFacingCamera('environment')",scope);assert.equal(calls.length,2);
calls=[];scope.navigator.mediaDevices.getUserMedia=async options=>{calls.push(options);throw Object.assign(new Error(),{name:'NotAllowedError'})};
await assert.rejects(vm.runInContext("requestFacingCamera('user')",scope));assert.equal(calls.length,1);
// Zoom coalesces fast slider changes and clamps to hardware limits.
vm.runInContext(appCode.slice(appCode.indexOf('const cameraZoomBindings=')),scope);
let actualZoom=1,zoomCalls=[];const zoomTrack={readyState:'live',getCapabilities:()=>({zoom:{min:1,max:4,step:.1}}),getSettings:()=>({zoom:actualZoom}),async applyConstraints(c){zoomCalls.push(c.advanced[0].zoom);await Promise.resolve();actualZoom=c.advanced[0].zoom},addEventListener(){}};
scope.zoomStream={getVideoTracks:()=>[zoomTrack]};vm.runInContext("configureCameraZoom(zoomStream,'practice')",scope);
$('practice-zoom').value='2';const zooming=$('practice-zoom').oninput();$('practice-zoom').value='9';await $('practice-zoom').oninput();await zooming;
assert.equal(actualZoom,4);assert.equal($('practice-zoom').value,4);assert.equal(zoomCalls.length,2);
zoomTrack.getCapabilities=()=>({});vm.runInContext("configureCameraZoom(zoomStream,'record')",scope);assert.equal($('record-zoom').disabled,true);
console.log('PASS: multi-frame throws, false-count gates, hardware zoom coalescing and limits');
// Standard wrist speed is the distance between FencingAI meter coordinates / seconds.
const fencingCode=fs.readFileSync(require('path').join(__dirname,'fencingai.js'),'utf8');
vm.runInContext(fencingCode.slice(fencingCode.indexOf('function jointIndex('),fencingCode.indexOf('function importFencingResult(')),scope);
scope.names=['right_shoulder','right_elbow','right_wrist','right_hip'];
scope.oldFrame={time:0,detected:true,joints:[[0,1,0],[0,0,0],[1,0,0],[0,-1,0]]};
scope.newFrame={time:.1,detected:true,joints:[[0,1,0],[0,0,0],[1.1,0,0],[0,-1,0]]};
const metric=vm.runInContext('fencingMetrics(newFrame,oldFrame,names)',scope);assert(Math.abs(metric.speed-1)<1e-10);assert.equal(metric.elbow,90);
scope.newFrame.interpolated=true;assert.equal(vm.runInContext('fencingMetrics(newFrame,oldFrame,names).speed',scope),null);
// Live tracking must not depend on requestVideoFrameCallback or preview visibility.
let nextAnimation=0;const animations=new Map();scope.requestAnimationFrame=fn=>{const id=++nextAnimation;animations.set(id,fn);return id};scope.cancelAnimationFrame=id=>animations.delete(id);
let detections=0;scope.modelStub={detectForVideo(input){assert.notEqual(input,$('practice-video'));assert.equal(input.width,640);detections++;return {landmarks:[Array.from({length:33},()=>({x:.5,y:.5,visibility:.95}))],worldLandmarks:[scope.pushupWorld]}}};
$('practice-video').requestVideoFrameCallback=undefined;$('practice-video').readyState=4;$('practice-video').videoWidth=640;$('practice-video').videoHeight=480;$('practice-video').currentTime=1;
vm.runInContext('practiceStream={};practiceExercise="pushup";practiceReps=[];practiceSamples=[];practiceStartTime=0;practiceLastAnalyzeAt=-Infinity;practiceGeneration++;practiceBeginTracking(modelStub,practiceGeneration)',scope);
function cameraTick(now){const [id,fn]=animations.entries().next().value;animations.delete(id);fn(now);}
cameraTick(100);assert.equal(detections,1);assert.equal(vm.runInContext('practicePose[12].y',scope),scope.pushupWorld[12].y);
cameraTick(200);assert.equal(detections,1); // Never infer the same decoded frame twice.
$('practice-video').currentTime=1.1;cameraTick(300);assert.equal(detections,2);
vm.runInContext('practiceGeneration++;practiceStream=null',scope);cameraTick(400);assert.equal(animations.size,0);
scope.navigator.userAgent='Mozilla/5.0 (iPhone) AppleWebKit Safari';assert.equal(vm.runInContext('practiceNeedsCpu()',scope),true);scope.navigator.userAgent='';
console.log('PASS: Safari CPU selection and copied canvas input');
console.log('PASS: live mannequin updates without video callbacks; duplicate frames skipped; stopped loop exits');
console.log('PASS: FencingAI meter/second calculations and interpolation exclusion');
console.log('PASS: rotation easing, cue 3D validity, camera facing/fallback/denial');
console.log('PASS: rewards, duplicate guard, same-day bonus, year boundary, streak reset; immediate track stop; recorder timeout; cancel pending camera; complete reps; occlusion reset; exercise summary');
})().catch(e=>{console.error(e);process.exitCode=1});
