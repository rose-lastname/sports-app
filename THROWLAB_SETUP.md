# ThrowLab demo

The local 2D reviewer works by opening `index.html` in a current browser. The pose model downloads on first use, so that part needs an internet connection. Camera recording needs camera permission and may require serving this folder on `localhost` or HTTPS.

For FencingAI 3D analysis, use the local backend. Node.js 20 or newer is enough; there are no packages to install. Put `POSE_API_KEY=fai_...` in a local `.env` file next to `server.js`, or point to the starter folder's existing `.env` without copying its key:

```bash
POSE_API_ENV_FILE=/path/to/fencingai-starter/.claude/skills/fencingai-pose3d/.env node server.js
```

Open `http://127.0.0.1:8787/`. The backend binds to localhost, serves the app, and streams approved video requests to FencingAI with the key added on the server. It never includes the key in page code or API responses. `.env` is ignored by Git. On Windows PowerShell, run `$env:POSE_API_ENV_FILE='C:\path\to\fencingai-starter\.claude\skills\fencingai-pose3d\.env'` and then `node server.js`.

## Review a throw

1. Load a local MP4, MOV, or WebM clip, or select **Record** and make one.
2. Choose the throwing hand. Open the **Motion & coaching** tab and select **Track joints & review throw**.
3. When the scan finishes, select **Play analyzed video** or scrub the video or chart. The joint overlay, elbow degrees, shoulder angle, torso tilt, and hand speed follow the video. Use the **Speed** menu beside the player timeline for slow motion, down to 0.25×.
4. Select a card under **Moments to review** to jump to a speed peak or a movement cue. Switch the chart metric to see how each measurement changes. Export the review to save frame timestamps and numbers as JSON.

The video player stays on screen while **Review tools**, **Motion & coaching**, **FencingAI 3D**, **Videos**, and **Notes** switch the workspace below it. The tabs support Left/Right Arrow, Home, and End keys.

The **Record** camera preview also draws joints and updates the elbow angle live at up to about 15 samples per second. This is a local 2D estimate; recording still works if live tracking is unavailable.

The local scan uses MediaPipe Pose Landmarker in video mode. It processes browser-presented frames at slow playback and reports missed presented frames. Browsers may skip source frames, especially with high-frame-rate footage or a slow device. The elbow and shoulder angles are 2D image measurements; they depend on camera view and visible joints. Local wrist speed is measured relative to the shoulder in **torso lengths per second**, not meters per second or miles per hour.

The **favorable movement cues** count checks three simple signals across one clip: elbow opening at least 25°, 90th-percentile wrist speed at least 1.5 times its median, and torso tilt range at most 25°. The timestamped review cards use these same signals, along with pose coverage and peak speed, to point to frames worth checking. These are experimental movement cues, not a validated form score. They cannot tell whether a pass was accurate or whether the movement was safe. Your separate coaching checklist records your own observations.

## Optional FencingAI 3D analysis

The **FencingAI Pose API** panel connects through `server.js` to [api.fencingai.org](https://api.fencingai.org/docs). With the backend running, select up to 60 seconds, find an athlete, and preview the token cost before **Run 3D analysis** becomes available. That action sends the selected video to FencingAI. An API result supplies 3D joints and a wrist speed estimate in meters per second. You can also use **Import FencingAI result JSON** from the starter script. A matching local video must be loaded for replay.

The key was verified with the read-only models endpoint. A full video job has not yet been run. GitHub Pages can host the local 2D reviewer, but it cannot execute `server.js`; run the backend locally for FencingAI features.

## Other features

- Six practice and pro source links open at their original hosts. Load a local copy you are allowed to use to analyze it.
- Mark setup, load, release, and follow-through and analyze those selected frames individually.
- Save an analyzed reference frame and compare its elbow angle with a later frame.
- Delete the current video from the page without deleting the original file from the device.
- Save notes and ratings in this browser's local storage. Local video files and local pose frames are held only in memory. Export writes a JSON file to your device.
