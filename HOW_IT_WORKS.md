# How ThrowLab analyzes a football throw

## What happens when you load a clip

The video stays on your device for the local 2D path. The browser decodes the clip. ThrowLab keeps its `File` object in memory and saves a copy in this browser's IndexedDB trial store, so you can record another throw and return to the earlier one. Browser storage belongs to that browser profile and site address; clearing site data removes it. JSON/CSV export and snapshots make separate files you can keep elsewhere.

The **Examples** tab supplies three short, silent practice clips. They let you exercise the controls immediately. The app does not train a new model on them. They are not labeled examples of correct technique.

## Finding the thrower and the joints: local 2D path

ThrowLab bundles Google's MediaPipe Pose Landmarker lite model, JavaScript runtime, and WASM files. When you press **Analyze frame**, it runs the model on the paused video image. When you press **Track joints & review throw**, it switches the model to video mode, slows playback to 0.25× when available, and processes each frame that the browser actually presents through `requestVideoFrameCallback`. It records the timestamp, detected landmarks, and derived measurements. The model is configured for **one person** (`numPoses: 1`), so clear footage with one full body works best. The scan reports when presented frames are missed during processing; it cannot guarantee every encoded source frame was analyzed.

MediaPipe predicts 33 landmark positions. ThrowLab retains the shoulder, elbow, wrist, hip, knee, and ankle landmarks used for the skeleton and measurements. Each landmark has image coordinates and a visibility confidence. Low-confidence points can be dimmed or hidden in the overlay. If the selected arm is obscured, an angle is left blank rather than guessed. The **right/left throwing hand** selector determines which arm supplies the elbow and wrist measurements.

The live recorder uses the same model on camera frames at up to roughly 15 samples per second. Recording uses the browser's `MediaRecorder` without audio; live pose tracking can fail independently of recording. The live estimate is a preview, not a saved analysis until the recorded clip is scanned.

## Measurements

- **Elbow angle:** the angle between the shoulder-to-elbow and wrist-to-elbow vectors. In 2D the vectors are scaled by the video's width and height before taking the angle, to avoid stretching the measurement when the video is not square. A straight arm approaches 180°.
- **Shoulder angle:** the same three-point calculation using hip, shoulder, and elbow.
- **Torso tilt:** the angle between the visible hip-to-shoulder line and the image's vertical direction.
- **Shoulder–hip separation:** the angle between the image's left-to-right shoulder line and left-to-right hip line. The local 2D value is a **projection in the camera view**, not true axial rotation. A side view can hide rotation.
- **Throwing-wrist speed:** the change in wrist position **relative to the throwing shoulder** between adjacent measured frames, divided by elapsed time and by current shoulder-to-hip length. The result is in **torso lengths per second**. This reduces some camera-motion and body-size effects, but it is still a 2D estimate. It is not ball speed or mph.
- **Elbow angular velocity:** the difference in elbow angle between adjacent valid frames divided by elapsed seconds, in degrees per second. Missing or interpolated frames do not contribute.

The charts and the video use the same timestamps. A binary search finds the nearest measured frame at the playhead. The skeleton and numeric overlay are drawn over the video, while the chart cursor uses the same playhead time. Click a chart to seek; use the transport for ±1/±5 frame steps. The step size uses the **Frame rate** value in Session inspector. This is a time step, so variable-frame-rate clips may not land on every encoded frame.

Stride Foot Contact (SFC), Max External Rotation (MER), Ball Release, and Deceleration are **manually marked** at the playhead. Number keys 1–4 mark an unset event or jump to an existing mark. The app does not track the ball, infer the release frame, or automatically classify the four events. The release card reports measurements nearest the time you marked.

The coaching cues are simple review prompts. The prototype checks visible elbow opening, a rise in wrist speed, torso tilt range, and pose coverage. Its thresholds are not learned from professional throws or clinically validated. A favorable cue count is not a form grade.

## Coach rail and practice set

`coach-chat.js` is a local, rule-based guide. It reads the active trial, current playhead, nearest valid measured frame, pose coverage, manual event times, and review moments. Its answer separates **what**, **where**, **why**, and **how**. It can jump to a measured moment or carry one suggested cue into Cue Lab. Hardcoded resource links point to USA Football drill videos and ACE exercise instructions. Resources are categorized by arm path, balance, or footwork; they are general instruction, not evidence that a specific exercise will fix a throw. With poor tracking, the guide prioritizes filming quality instead of confidently grading motion. No chat text or video is sent to a language-model service.

`practice.js` uses MediaPipe's **world landmarks** on live camera frames. These are a monocular estimate of 3D joint position, not a calibrated motion-capture rig. The mannequin rotates and projects those points with perspective into the canvas. A shadow-throw rep is counted only when the throwing elbow is visibly bent below 105°, then extends above 145° by at least 40°, with wrist movement and a short cooldown. The tracker samples around 14 frames per second. Occlusion, poor camera angle, and other arm movements can cause missed or false counts. The practice video is recorded locally with `MediaRecorder` when supported.

After five counted reps, the drill score is the average of a fixed weighted rubric: 45% elbow excursion, 35% torso lean consistency, and 20% joint visibility. It is displayed to three decimals solely for repeatable comparison of this rubric. It is **not** a validated measure of throwing form, injury risk, or proximity to a perfect professional throw. Low elbow visibility, a small visible elbow excursion, or a large estimated torso lean change creates a timed critique. The replay reads saved pose samples nearest to its playhead and draws a circle and arrow at the relevant joint near each critique. The coach rail explains each critique after the set; it does not interrupt reps with qualitative judgments. Saving the replay to the video library creates a standard trial that can be scanned again and compared in Cue Lab.

## Cue Lab: test one coaching change

Cue Lab uses the **saved trial records** from the local reviewer. The coach names one cue, assigns up to three throws before it and up to three after it, then records a target hit or miss and optionally a radar-measured ball speed for each throw. Those outcomes are entered by the coach; neither comes from pose estimation. Cue assignments and outcomes are stored in this browser's local storage. The video and pose frames stay in IndexedDB as described above.

For each assigned trial, Cue Lab reads local 2D pose frames and the manually marked Ball Release time. It samples the elbow angle around release and takes the median across throws in each group at each relative time. It also compares group medians for elbow angle and wrist speed at release, Stride Foot Contact to release time (when both events are marked), and optional radar speed. The chart aligns release to zero seconds, so different clip start times do not shift the comparison. The median reduces the effect of one outlying rep; it does not make a small sample statistically conclusive.

The quality panel checks for matching camera-angle labels, throwing hand, athlete names, a local scan, a marked release, and pose coverage. If the selected trials have different angle/hand/athlete labels or any scanned clip has under 70% pose coverage, Cue Lab pauses joint comparison. It still shows coach-entered target and radar outcomes. Matching labels are a **recorded setup check**, not an automatic proof that the camera and throw task truly matched. The coach should also keep distance, lens orientation, target, and effort consistent. Example clips are explicitly flagged as test footage rather than a real before/after experiment. One session can suggest a useful cue for this athlete, but cannot prove causality or technique quality.

## What FencingAI adds

FencingAI is an **optional, separate 3D analysis source**. It is not used by the local 2D scan or live camera preview. The flow is:

1. Start `server.js` with `POSE_API_KEY` or `POSE_API_ENV_FILE` configured locally. The secret stays in the server environment or `.env` and is not exposed in the page.
2. Load the matching video. In **FencingAI 3D**, choose up to 60 seconds and an FPS setting. **Find athlete** sends a frame through the local server to FencingAI so you can select the correct person.
3. **Preview cost** asks FencingAI for the token estimate. **Run 3D analysis** submits the video and selected target only after that preview; the app polls the returned job until it finishes. An existing FencingAI result JSON can also be imported.
4. The result supplies timestamped 3D joint coordinates and, when present, 2D points for drawing. ThrowLab calculates the 3D elbow and shoulder angles from joint vectors, torso tilt from the shoulder-to-hip vector, shoulder–hip separation from horizontal shoulder and hip lines, and wrist speed from 3D wrist displacement divided by elapsed time. Wrist speed is then in **meters per second**. These calculations are in `fencingai.js`; FencingAI supplies the joint data, not the coaching score.
5. The **Local 2D / FencingAI 3D** switch selects which measured frames feed the common player, charts, and export. It does not blend or retrain either model.

FencingAI 3D can reduce some camera projection ambiguity, but its accuracy still depends on video quality and the API's pose estimate. The 2D drawing points and 3D joint coordinates have different purposes. A camera angle selector records your view; it does not geometrically transform the pose.

## Code map

| File | Role |
| --- | --- |
| `index.html`, `styles.css`, `polish.css` | Workspace layout and dark bluish green / cream / red visual system |
| `app.js` | Video, recording, single-frame 2D pose, manual review, JSON export |
| `motion-analysis.js` | Full-video 2D scan, measurements, frame summaries, primary chart |
| `live-analysis.js` | Live camera pose overlay and elbow preview |
| `fencingai.js` | Optional FencingAI API flow, 3D measurements, 2D projected overlay |
| `workspace-upgrade.js` | Examples, saved trials, events, transport shortcuts, telemetry, CSV and snapshot |
| `cue-lab.js` | Before/after cue assignments, coach-entered outcomes, quality gates, release-aligned comparison |
| `coach-chat.js` | Local contextual coach answers, jump-to-moment actions, sourced drill/exercise links |
| `practice.js` | Live estimated 3D mannequin, five-rep counter, drill score, annotated replay |
| `server.js` | Local static host and optional FencingAI key-holding proxy |
