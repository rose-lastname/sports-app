const fs=require('fs'),vm=require('vm'),assert=require('assert');
const elements=new Map();
const fake=()=>({textContent:'',innerHTML:'',value:'0',disabled:false,hidden:false,style:{},classList:{add(){},remove(){}},addEventListener(){},replaceChildren(){this.children=[]},append(...items){(this.children??=[]).push(...items)},getContext(){return ctx},getTracks(){return[]},pause(){},load(){},scrollIntoView(){}});
const ctx={clearRect(){},fillRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},fill(){},arc(){},fillText(){},ellipse(){},closePath(){}};
const $=id=>{if(!elements.has(id))elements.set(id,fake());return elements.get(id)};
$('practice-canvas').width=640;$('practice-canvas').height=450;$('practice-replay-canvas').width=640;$('practice-replay-canvas').height=450;$('hand-select').value='right';
const messages=[];
const scope={$,document:{getElementById:$,createElement:()=>fake(),addEventListener(){}},getComputedStyle:()=>({getPropertyValue:()=> '#ddd'}),performance:{now:()=>0},navigator:{},window:{addEventListener(){}},localStorage:{getItem(){return null},setItem(){}},URL,Blob,File:class{},console,setTimeout,clearTimeout,Math,Number,Date,COACH_RESOURCES:{arm:[],balance:[]},coachMessage:(role,message)=>messages.push({role,message}),timecode:x=>x.toFixed(2),renderPhases(){},poseLandmarker:null,analysisBusy:true,notify(){},activateWorkspaceTab(){},loadVideo(){},pendingSource:null,poseTimestampMs:0};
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
console.log('PASS: rewards, duplicate guard, same-day bonus, year boundary, streak reset; immediate track stop; recorder timeout; cancel pending camera; complete reps; occlusion reset; exercise summary');
})().catch(e=>{console.error(e);process.exitCode=1});
