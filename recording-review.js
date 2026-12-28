// Automatic local skeleton preview; paid FencingAI submission stays explicit.
let recordingAnalysisGeneration=0;
const reviewPanel=document.querySelector('.video-panel');
function recordingProgress(message,percent=null){
  $('recording-analysis-progress').hidden=false;
  $('recording-analysis-status').textContent=message;
  if(Number.isFinite(percent))$('recording-analysis-bar').value=Math.max(0,Math.min(100,percent));
  else $('recording-analysis-bar').removeAttribute('value');
}
async function queueRecordedAnalysis(file){
  const generation=++recordingAnalysisGeneration;
  $('recording-fencing-next').hidden=true;
  recordingProgress('Preparing recorded video and pose model…');
  const deadline=performance.now()+30000;
  while(state.file===file&&generation===recordingAnalysisGeneration&&(analysisBusy||video.readyState<2)){
    if(performance.now()>deadline){recordingProgress('Preview is waiting for the camera to close or video to load. Use Build skeleton to retry.',0);return;}
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  if(state.file!==file||generation!==recordingAnalysisGeneration)return;
  $('overlay-bones').checked=true;$('overlay-joints').checked=true;
  activateWorkspaceTab('review');
  await scanFullVideo();
  if(state.file!==file||generation!==recordingAnalysisGeneration)return;
  if(state.motionLocal.complete){
    recordingProgress(`Skeleton ready · ${state.motionLocal.frames.length} frames. Play the video to review.`,100);
    $('recording-fencing-next').hidden=false;
  }else recordingProgress($('scan-status').textContent,0);
}
new MutationObserver(()=>{
  if(motionScan||$('scan-status').textContent==='Loading pose model…')recordingProgress($('scan-status').textContent,motionScan?Number.parseFloat($('scan-progress-fill').style.width)||0:null);
}).observe($('scan-status'),{childList:true,characterData:true,subtree:true});
$('recording-fencing-next').addEventListener('click',()=>{activateWorkspaceTab('fencing');$('fencing-panel').scrollIntoView({behavior:'smooth',block:'start'});checkFencingBackend();});
$('review-build-skeleton').addEventListener('click',()=>{if(state.file&&!analysisBusy)queueRecordedAnalysis(state.file);else notify('Load a video and finish any active recording first.');});
$('review-focus-video').addEventListener('click',()=>{
  const expanded=reviewPanel.classList.toggle('video-expanded');
  document.body.classList.toggle('has-expanded-video',expanded);
  $('review-focus-video').textContent=expanded?'Exit expanded view':'Expand video';
  $('review-focus-video').setAttribute('aria-pressed',String(expanded));
  resizeCanvas();resizeFencingCanvas();
});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&reviewPanel.classList.contains('video-expanded'))$('review-focus-video').click();});
document.addEventListener('throwlab:tab-changed',event=>{
  if(event.detail.name!=='review'&&reviewPanel.classList.contains('video-expanded'))$('review-focus-video').click();
  if(event.detail.name==='review'&&state.file)requestAnimationFrame(()=>{if($('tab-review').getAttribute('aria-selected')==='true')reviewPanel.scrollIntoView({behavior:'smooth',block:'start'});});
});
document.addEventListener('throwlab:video-removed',()=>{recordingAnalysisGeneration++;$('recording-analysis-progress').hidden=true;});
document.addEventListener('throwlab:video-loaded',()=>{$('recording-analysis-progress').hidden=true;});
