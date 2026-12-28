# ThrowLab

A local-first football throwing review app. The UI is plain HTML, CSS, and JavaScript; `server.js` is a small Node server for local hosting and the optional FencingAI proxy. There is no build step or package install.

## Run it

In this folder, run `node server.js` with Node 20 or newer, then open <http://127.0.0.1:8787/>. On Windows, use the VS Code terminal (PowerShell) from this folder and run the same command. For a static preview, GitHub Pages also serves the 2D analysis. Opening `index.html` as `file://` can block the bundled model and camera APIs; use localhost or HTTPS.

The MediaPipe Pose Landmarker runtime, WASM, and lite model are bundled under `vision_bundle.mjs`, `wasm/`, and `models/`. They load from the same origin as the app, so the browser does not need jsDelivr or Google Storage at analysis time. The package and model are Apache 2.0; see `MEDIAPIPE_LICENSE.txt`. The three silent practice clips in `examples/` are from [Mixkit](https://mixkit.co/license/).

## Review a throw

1. Open **Examples** and choose **Load & analyze**, or upload/record your own clip. Example clips are ready for testing; they are not training data.
2. Open **Motion & coaching** and run **Track joints & review throw** if the clip has not been scanned yet. The scan measures presented video frames and reports missed frames.
3. Play or scrub. The skeleton overlay, wrist trail, video readout, and charts follow the same playhead. Click a chart to seek. Use ±1/±5 frame controls and the speed selector for close review.
4. Mark SFC, MER, ball release, and deceleration in the event bar. The timeline markers jump back to those moments. The app does not detect ball release automatically.
5. Open **Session inspector** for the trial selector, camera angle, reference ghost, frame rate for stepping, and CSV/JSON/snapshot export.
6. Select **New video** in the top right to record another throw. Previous trials remain in the selector and are saved in this browser with IndexedDB. **Delete video** removes the active trial from the app's browser storage, without deleting the original device file. Browser storage can be cleared by the browser or private mode; export important results.
7. Use the **AI coach** rail to ask what/where/why/how questions about a loaded throw. It reads the selected trial, playhead, measured frame, coverage, and review flags. It can jump to a flagged time, copy a cue into Cue Lab, and suggest a relevant [USA Football drill video](https://www.youtube.com/watch?v=PgN4Qa1cAKk) or [ACE exercise](https://www.acefitness.org/resources/everyone/exercise-library/352/rotator-cuff-external-rotation/). The chat is a local rule-based guide, not a cloud language model or a validated form diagnosis.
8. Open **Cue Lab** to test one coaching cue. Name the cue, assign up to three saved throws to **Baseline** and three to **After cue**, and enter target hit/miss and optional radar speed for each trial. Scan and mark Ball Release on each clip to compare the median elbow path aligned to release. Cue Lab flags mismatched camera views, throwing hands, athlete names, missing scans, and low pose coverage. It pauses the joint comparison when camera setup or tracking quality is too different. **Export summary** downloads a Markdown evidence sheet with trial and quality notes. A single before/after pair is exploratory; three per group are more useful.

## Live practice

Open **Practice**, set your throwing hand in Review setup, then start the five-rep shadow-throw drill. Allow camera access and keep the full body visible. The local MediaPipe model supplies estimated 3D world landmarks from one camera; the mannequin projects those points into a rotatable view. The counter looks for a visible elbow bend followed by extension and wrist motion. It may miss or falsely count a rep, especially when joints leave the frame. The rep count is live; qualitative feedback appears **only after five reps**.

At the end of the set, the app reports a drill score to three decimal places, based on observed elbow range, torso lean consistency, and joint visibility. These decimals are formatting for comparisons, not validated accuracy or a universal form grade. When a moment passes a review flag, the recorded replay draws a circle and arrow around the relevant joint as the video reaches it. Select a flagged time to seek, or read its explanation in the coach rail. **Save to video library** makes the recorded set a normal saved trial for the full-video scanner and Cue Lab. Recording/replay requires browser `MediaRecorder`; live tracking can work without it.

On a phone, open [the HTTPS GitHub Pages site](https://rose-lastname.github.io/sports-app/) to use camera capture; browsers generally require a secure origin for camera access. The layout switches to touch-sized transport controls, stacked practice camera/mannequin views, and stacked Cue Lab trial rows. Keep the same phone position for each baseline and after clip. The optional FencingAI backend still requires a computer running `server.js`.

Keyboard shortcuts: Space play/pause; Left/Right ±1 frame; Shift+Left/Right ±5; 1–4 mark or jump to events; J/K/L back/pause/play. Tab switching uses Left/Right, Home, and End while a tab is focused.

## How analysis works

The local MediaPipe model predicts 33 body landmarks on each video frame. ThrowLab uses the selected arm's shoulder, elbow, and wrist to calculate a 2D elbow angle. It also calculates a shoulder angle, torso tilt, a **projected** shoulder–hip line difference, and throwing-wrist movement relative to the shoulder in torso lengths per second. These are camera-dependent estimates; wrist speed is not ball speed. Live camera preview samples the same pose model at up to about 15 times per second. See [HOW_IT_WORKS.md](HOW_IT_WORKS.md) for the data flow, equations, FencingAI role, and limits.

The movement cues are simple prototype thresholds. They identify moments to review; they do not grade throwing accuracy, safety, or quality against a validated professional baseline. Three example videos cannot train a reliable throwing model.

## Optional FencingAI 3D

The **FencingAI 3D** tab uses the local backend in `server.js`. Put `POSE_API_KEY=fai_...` in a local `.env` next to `server.js`, or set `POSE_API_ENV_FILE` to an existing `.env` path, then run the server. For example:

```bash
POSE_API_ENV_FILE=/path/to/fencingai-starter/.claude/skills/fencingai-pose3d/.env node server.js
```

On Windows PowerShell, set `$env:POSE_API_ENV_FILE='C:\path\to\fencingai-starter\.claude\skills\fencingai-pose3d\.env'`, then run `node server.js`. The key stays on the local server and is never sent to the browser. GitHub Pages cannot run this backend; the 2D reviewer works there, while FencingAI requires the local server.

Load a video, choose a time range, select an athlete after **Find athlete**, and **Preview cost**. **Run 3D analysis** then submits the video to FencingAI. A result can also be imported from JSON. FencingAI returns 3D joint coordinates; ThrowLab calculates 3D elbow/shoulder angles, torso tilt, shoulder–hip separation, and wrist speed in m/s from them. A read-only key check succeeded earlier, but a paid full-video FencingAI job has not been verified here.


## Practice exercises and recorded 3D review

Practice offers five-rep shadow throws, bodyweight squats, and push-ups. Squats and push-ups require a visible top position, a bend below 110 degrees, and a return above 155 degrees; tracking gaps reset an unfinished rep. Push-ups also check torso orientation and shoulder–hip–ankle alignment. These are prototype movement checks, not validated form grades. Scores use range, consistency/alignment, and visibility; three decimals are formatting only.

Stop set cancels pending camera startup, closes tracks immediately, and waits at most two seconds for recording finalization. A browser that fails to finalize may leave a truncated replay. The ground under the local mannequin is an approximate visual support plane, not a measured floor.

After a recording, choose **Review with FencingAI 3D**. This saves the exercise clip as a trial and opens the existing athlete selection and cost-preview workflow. No upload happens until you request it. Returned 3D data powers joint measurements and a squat/push-up bend-return review with seekable timestamps. The public GitHub Pages site cannot hold the private API key or run this backend; use the local server or deploy the backend separately.

Verification: JavaScript syntax checks; mocked five-throw regression; immediate camera stop; recorder-finalization timeout; cancellation while camera permission is pending; full exercise cycles and occlusion reset. Real-camera exercise accuracy and a paid FencingAI inference job still require live validation.

Practice progress is saved under `throwlab.practice-progress.v1` in localStorage: 100 points per completed set, 25 first-set daily bonus, 500 points per level, consecutive local-day streak, and milestones. Stopping a partial set earns no points. Rewards do not depend on the estimated form grade. Clearing browser site data resets progress; devices do not sync.

Run the practice regression checks with `node practice-tests.cjs`. Mobile layout checked at 390px with no horizontal overflow.


## Cue Lab 3D replay and camera controls

Cue Lab now includes a trial selector, a rotatable mannequin, frame stepping, slow motion, timeline, and release jump. The selected trial loads into the main video player; replay controls synchronize the video and pose. Readouts include both sides’ elbow, shoulder, hip and knee angles, trunk tilt, shoulder–hip separation, throwing-elbow angular velocity, and wrist speed. FencingAI uses its saved 3D joints and meters/second; new local scans retain MediaPipe world landmarks and use shoulder-relative torso-lengths/second. Old 2D-only scans need rescanning. Missing, low-visibility, and interpolated data are not displayed as measured angles.

Mannequin rotation uses time-based easing and shortest-path preset transitions, with reduced-motion support. It smooths the view rotation, not measurement data.

Practice throw detection now requires multiple clear frames, an elevated arm load, elbow excursion, sufficient wrist speed/travel, and a cooldown. Tracking gaps reset unfinished throws. Throws sample up to approximately 30 Hz when the device keeps up. These filters reject simple test false positives; real throw-count accuracy has not been validated on a labeled dataset.

Flip camera requests the intended facing mode and reports a fallback if unavailable. Flipping during a Practice set saves the segment as a trial and starts a fresh set; flipping during ordinary recording saves the clip and opens the other camera’s preview. Camera zoom reads hardware limits, clamps requests, coalesces rapid input, and reads back the applied setting. It is available in recording and Practice when the browser exposes adjustable camera zoom; unsupported cameras cannot zoom out beyond their physical view.

The mannequin now uses a shared projected ground plane beneath tracked hands and feet, so horizontal poses stay horizontal. Head orientation follows the neck. Missing live tracking retains the last measured pose with an explicit paused label rather than resetting to a standing figure. The ground remains an estimate from the pose, not a calibrated surface measurement. Practice progress now has a seven-day completion strip, an expandable progress panel, and a working daily-set action. Cut-corner and pressed/focus button styling applies across the app without changing the palette.

Standard recorded analysis now defaults to **Analyze with FencingAI 3D**. The local scan remains a mannequin/pose preview; relative torso-length wrist speed is no longer shown in main results or exports. Cue Lab group comparisons require FencingAI data for each assigned trial, so sources and speed units are consistent. Cue Lab also exposes FencingAI wrist/pelvis height, pelvis displacement, and horizontal foot separation in meters. Missing and interpolated FencingAI frames remain unmeasured. The backend is still required and a full paid inference job has not been tested.

Clicking a marked throw event now stops Cue Lab playback, opens the video view, awaits the timestamp seek, clears old manual annotations, and refreshes the pose and telemetry at that frame.

Recording now queues an automatic local skeleton preview after the camera closes. A progress bar shows loading and frame analysis; FencingAI submission remains an explicit paid step. Review tools keep the whole image contained, offer Expand video and Build skeleton, and show the skeleton during analyzed playback. Recorded WebM clips can use their recorded duration when the browser reports an infinite duration. Exercise counters select the better-visible body side and require repeated low-position frames before counting a complete return. Synthetic joint-position tests count five push-ups and five squats and cover low visibility and interrupted reps.


## Real footage in Cue Lab and practice coach

Cue Lab → Add video saves a real clip as a trial. Original footage and the mannequin share the video clock; play, slow playback, stepping, scrubbing and release jumps work together. Unscanned clips can still play. Build skeleton opens the local scan; return to Cue Lab for replay. FencingAI remains the source of standard-unit comparison measurements. Run it for each assigned baseline/after trial, mark release, then compare. Gaps over 0.2 seconds are not filled with distant poses in comparison curves.

The practice coach now reads the active practice set instead of an unrelated review trial. It uses counted reps and timestamped tracking flags for local feedback. Optional visual conversation samples up to four JPEG stills from the completed recording, includes set measurements and six conversation messages, and submits them to the server only when Ask is pressed. It does not watch every video frame. Stills are not persisted by this app; provider data handling still applies.

To enable visual conversation, set OPENAI_API_KEY in the server environment or a local .env (never commit it), optionally OPENAI_MODEL (default gpt-6.3-astra), then run PORT=8789 node server.js. No npm dependencies. The server uses the OpenAI Responses API with store:false, request size limits and a single concurrent review. GitHub Pages is static: it supports local feedback only; the conversational service needs this backend. FencingAI credentials do not enable OpenAI chat. No OpenAI key was available during implementation, so live model replies were not tested.

Validation: node practice-tests.cjs; node coach-tests.cjs; node --check on changed JavaScript. Real MP4 upload, unscanned frame step and release jump were browser-tested. Physical iPhone rep counting still needs a user test.
