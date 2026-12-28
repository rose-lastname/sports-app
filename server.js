// Local-only demo server. The FencingAI key never reaches the browser.
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');

const port = Number(process.env.PORT || 8787);
const host = '127.0.0.1';
const maxUploadBytes = 205 * 1024 * 1024;
const mime = {
  'index.html': 'text/html; charset=utf-8',
  'styles.css': 'text/css; charset=utf-8',
  'polish.css': 'text/css; charset=utf-8',
  'app.js': 'text/javascript; charset=utf-8',
  'motion-analysis.js': 'text/javascript; charset=utf-8',
  'fencingai.js': 'text/javascript; charset=utf-8',
  'live-analysis.js': 'text/javascript; charset=utf-8',
  'workspace-upgrade.js': 'text/javascript; charset=utf-8',
  'recording-review.js': 'text/javascript; charset=utf-8',
  'cue-replay.js': 'text/javascript; charset=utf-8',
  'cue-lab.js': 'text/javascript; charset=utf-8',
  'coach-chat.js': 'text/javascript; charset=utf-8',
  'practice.js': 'text/javascript; charset=utf-8',
  'vision_bundle.mjs': 'text/javascript; charset=utf-8',
  'wasm/vision_wasm_internal.js': 'text/javascript; charset=utf-8',
  'wasm/vision_wasm_internal.wasm': 'application/wasm',
  'wasm/vision_wasm_nosimd_internal.js': 'text/javascript; charset=utf-8',
  'wasm/vision_wasm_nosimd_internal.wasm': 'application/wasm',
  'models/pose_landmarker_lite.task': 'application/octet-stream'
};
const exampleFiles = new Set([
  'examples/quarterback-practice-wide.mp4',
  'examples/quarterback-practice-low-angle.mp4',
  'examples/quarterback-quick-pass.mp4'
]);

function keyFromFile(filename, name = 'POSE_API_KEY') {
  try {
    const line = fs.readFileSync(filename, 'utf8').split(/\r?\n/).find(row => new RegExp('^\\s*'+name+'\\s*=').test(row));
    return line ? line.slice(line.indexOf('=') + 1).trim().replace(/^['"]|['"]$/g, '') : '';
  } catch (_) { return ''; }
}

const key = process.env.POSE_API_KEY || keyFromFile(process.env.POSE_API_ENV_FILE || path.join(__dirname, '.env'));

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(value));
}

function allowedApiPath(method, pathname) {
  if (method === 'GET') return ['/v1/models', '/v1/price', '/v1/usage'].includes(pathname) || /^\/v1\/jobs\/[a-zA-Z0-9_-]+$/.test(pathname);
  return method === 'POST' && ['/v1/people', '/v1/pose3d'].includes(pathname);
}

function proxy(req, res, route) {
  if (!key) return json(res, 503, { detail: 'FencingAI key is not configured on the local backend.' });
  if (!allowedApiPath(req.method, route.pathname)) return json(res, 404, { detail: 'Unknown API route.' });
  if (req.headers['x-throwlab-request'] !== '1') return json(res, 403, { detail: 'Request must come from ThrowLab.' });
  if (req.method === 'POST' && !String(req.headers['content-type'] || '').startsWith('multipart/form-data;')) return json(res, 415, { detail: 'Expected a multipart video request.' });
  if (Number(req.headers['content-length']) > maxUploadBytes) return json(res, 413, { detail: 'Video upload exceeds the demo limit.' });

  const headers = { Authorization: `Bearer ${key}`, Accept: 'application/json' };
  if (req.method === 'POST') {
    headers['Content-Type'] = req.headers['content-type'];
    if (req.headers['content-length']) headers['Content-Length'] = req.headers['content-length'];
  }
  const upstream = https.request({ hostname: 'api.fencingai.org', path: route.pathname + route.search, method: req.method, headers, timeout: 120000 }, answer => {
    res.writeHead(answer.statusCode || 502, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    answer.pipe(res);
  });
  upstream.on('timeout', () => upstream.destroy(new Error('FencingAI timed out')));
  upstream.on('error', () => { if (!res.headersSent) json(res, 502, { detail: 'Could not reach FencingAI from the local backend.' }); else res.destroy(); });
  if (req.method === 'POST') {
    let bytes = 0;
    req.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > maxUploadBytes) {
        req.unpipe(upstream);
        upstream.destroy();
        if (!res.headersSent) json(res, 413, { detail: 'Video upload exceeds the demo limit.' });
        req.resume();
      }
    });
    req.pipe(upstream);
  } else upstream.end();
}

const coachKey=process.env.OPENAI_API_KEY||keyFromFile(path.join(__dirname,'.env'),'OPENAI_API_KEY');
const coachHandler=require('./coach-api.cjs').createCoachHandler(coachKey,process.env.OPENAI_MODEL||'gpt-6.3-astra',json);

const server = http.createServer((req, res) => {
  const expectedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  if (!expectedHosts.has(req.headers.host)) return json(res, 403, { detail: 'This demo only serves localhost.' });
  const origin = req.headers.origin;
  if (origin && ![`http://127.0.0.1:${port}`, `http://localhost:${port}`].includes(origin)) return json(res, 403, { detail: 'Cross-origin requests are blocked.' });
  const url = new URL(req.url, `http://${host}:${port}`);
  if(url.pathname==='/api/coach/status'&&req.method==='GET')return json(res,200,{configured:Boolean(coachKey)});
  if(url.pathname==='/api/coach')return coachHandler(req,res);
  if (url.pathname === '/api/fencing/status' && req.method === 'GET') return json(res, 200, { configured: Boolean(key) });
  if (url.pathname.startsWith('/api/fencing/')) return proxy(req, res, new URL(url.pathname.slice('/api/fencing'.length) + url.search, 'https://api.fencingai.org'));

  const filename = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  if (exampleFiles.has(filename) && ['GET', 'HEAD'].includes(req.method)) {
    const filepath = path.join(__dirname, filename);
    const size = fs.statSync(filepath).size;
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    const start = range ? Number(range[1]) : 0;
    const end = range && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start >= size || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
    const headers = { 'Content-Type': 'video/mp4', 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff' };
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    res.writeHead(range ? 206 : 200, headers);
    if (req.method === 'HEAD') return res.end();
    return fs.createReadStream(filepath, { start, end }).pipe(res);
  }
  if (req.method !== 'GET' || !Object.hasOwn(mime, filename)) return json(res, 404, { detail: 'Not found.' });
  res.writeHead(200, { 'Content-Type': mime[filename], 'X-Content-Type-Options': 'nosniff' });
  fs.createReadStream(path.join(__dirname, filename)).on('error', () => res.destroy()).pipe(res);
});

server.listen(port, host, () => {
  process.stdout.write(`ThrowLab: http://${host}:${port}/ · FencingAI ${key ? 'configured' : 'not configured'}\n`);
});
