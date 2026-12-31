// Pictures of her behaviour on the real face, to be looked at.
//
//     flock /tmp/amanda-gl.lock node tools/presence/sheet.mjs [sheet|talk|bare|strips|seals|blind]...
//
//   sheet   the twelve presets at 0.45, 0.30 and the 0.15 they spend most of their time at
//   talk    five of them in the middle of a word, where the mouth is busy with something else
//   bare    the same with the head held straight: does the face carry it, or the tilt?
//   strips  a blink, a glance, looking up, idling, and a turn of conversation
//   seals   no picture: how far open her lips are, by the face's own reckoning, at every
//           p, b and m of a sentence full of them, in every preset
//   blind   shuffled and unlabelled, with the key in a separate file. Guess first.
//
// Writes work/presence/*.png. Software WebGL, so it is slow.

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { phonesFor, timePhones } from '../../src/mouth/index.js';
import { buildTrack } from '../../src/mouth/track.js';
import { createComposer } from '../../src/perform/index.js';
import { PresenceEngine } from '../../src/presence/index.js';
import { PRESETS, event, play, still } from './frames.mjs';

const web = fileURLToPath(new URL('../..', import.meta.url));
const out = `${web}work/presence/`;
fs.mkdirSync(out, { recursive: true });
const { chromium } = createRequire(import.meta.url)(`${execSync('npm root -g').toString().trim()}/playwright`);

// ---- the page ------------------------------------------------------------- //

const code = `
import { createFace } from './src/face/index.js';
import { createHair } from './src/hair/index.js';
let face, canvas;
const cells = new Map();
window.init = async (w, h) => {
  canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  canvas.style.cssText = 'width:' + w + 'px;height:' + h + 'px'; document.body.append(canvas);
  face = await createFace(canvas, { assetBase: '/assets/', look: 'real', maxPixelRatio: 1, preserve: true, fixedScale: 1 });
  try { face.mountHair(await createHair({ assetBase: '/assets/' })); } catch (e) { console.error('no hair: ' + e.message); }
  face.frame({ cx: 0, cy: 1.6, height: 25 });
};
window.gap = (c) => face.lipGap(c);
window.shot = async (f) => { face.render(f); face.render(f); return canvas.toDataURL('image/png').split(',')[1]; };
`;
const js = buildSync({
  stdin: { contents: code, resolveDir: web }, bundle: true, write: false, format: 'iife',
}).outputFiles[0].text;
const server = http.createServer((request, response) => {
  const path = request.url.split('?')[0];
  if (path === '/') { response.setHeader('content-type', 'text/html'); return response.end('<!doctype html><body style="margin:0"><script src="/h.js"></script>'); }
  if (path === '/h.js') return response.end(js);
  fs.readFile(web + path, (error, data) => { if (error) response.writeHead(404); response.end(data); });
  return undefined;
}).listen(0);

const [W, H] = [300, 340];
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.error(e.message));
page.on('console', (m) => { if (m.type() === 'error') console.error(m.text().slice(0, 600)); });
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.evaluate(([w, h]) => window.init(w, h), [W, H]);

/** Draw labelled frames into one picture, `columns` across. */
async function sheet(name, columns, cells) {
  const pictures = [];
  for (const { frame } of cells) {
    const { curves, head, eyes, now = 5 } = frame;
    pictures.push(await page.evaluate((f) => window.shot(f), { now, curves, head, eyes }));
  }
  const paper = await browser.newPage({ viewport: { width: columns * W, height: Math.ceil(cells.length / columns) * (H + 22) } });
  await paper.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(${columns},${W}px);font:15px/22px sans-serif">${
    pictures.map((p, i) => `<div>&nbsp;${cells[i].label}<img style="display:block" src="data:image/png;base64,${p}"></div>`).join('')}`);
  await paper.screenshot({ path: `${out}${name}.png` });
  await paper.close();
  console.log(`${out}${name}.png`);
}

// ---- what to draw ----------------------------------------------------------- //

const user = (hold_ms) => event('gaze.set_target', { target: 'user', hold_ms });
const look = (target, hold_ms) => event('gaze.set_target', { target, hold_ms });
const mood = (preset, intensity, transition_ms) => event('performance.update', { preset, intensity, transition_ms });
const straight = (frame) => ({ ...frame, head: { yaw: 0, pitch: 0, roll: 0 }, eyes: { yaw: 0, pitch: -1 } });
const every = (from, n, step) => Array.from({ length: n }, (_, i) => from + i * step);

function strips() {
  const steady = play([[0.1, user(60000)]], every(1, 1200, 1 / 60));
  const onset = steady.findIndex((f) => f.state.parts.blinkStartedAt !== null);
  const composer = createComposer();
  composer.lookAway();
  return {
    blink: [-1, 1, 2, 3, 5, 7, 9, 12].map((k) => steady[onset + k]),
    glance: play([[0.1, user(9000)], [4, look('slightly_left', 1600)], [5.6, user(9000)]],
      [3.95, 4.05, 4.1, 4.25, 4.7, 5.65, 5.9, 6.6]),
    'look up': play([[0.5, (c, now) => c.lookUp(now)]], [0.4, 0.56, 0.65, 0.8, 1.0, 1.3, 1.8, 2.6], { composer }),
    idle: play([[0.1, user(0)]], every(2, 8, 1.7)),
    turn: play([
      [0.1, user(0)],
      [1, event('user.speech_started')], [1, mood('listening', 0.18, 400)], [1, user(0)],
      [4, event('user.speech_ended')], [4, event('assistant.thinking_started')],
      [4, mood('considering', 0.28, 520)], [4, look('slightly_right', 900)],
      [6.2, event('assistant.thinking_ended')], [6.2, mood('warm', 0.22, 400)], [6.2, user(3000)],
    ], [0.9, 2.5, 3.9, 4.3, 5.0, 6.1, 6.6, 8.0]),
  };
}

const draw = {
  sheet: async () => {
    for (const i of [0.45, 0.30, 0.15]) {
      await sheet(`presets-${i.toFixed(2)}`, 4, PRESETS.map((p) => ({ label: `${p} ${i.toFixed(2)}`, frame: still(p, i) })));
    }
  },
  talk: async () => {
    const track = buildTrack(timePhones(phonesFor('That sounds like a hard week, so start with the small thing.')));
    const cells = [];
    for (const i of [0.45, 0.20]) for (const p of ['neutral_attentive', 'considering', 'serious', 'explaining', 'surprised']) {
      const composer = createComposer();
      const state = new PresenceEngine({ seed: 11 }).tick(0);
      const parts = { ...state.parts, aim: [0, 0], head: [0, 0], drift: [0, 0, 0], breath: 0, blinkStartedAt: null };
      let frame;
      for (let ms = 0; ms <= 1500; ms += 1000 / 60) {
        frame = composer.composeFrame({ ...state, parts, eye_yaw: 0, eye_pitch: 0, t: ms / 1000, preset: p, intensity: i, speaking: true },
          track.sample(ms), { closure: track.closure(ms), accent: track.accent(ms) });
      }
      cells.push({ label: `${p} ${i.toFixed(2)}, talking`, frame });
    }
    await sheet('talking', 5, cells);
  },
  bare: () => sheet('presets-straight-0.45', 4, PRESETS.map((p) => ({ label: `${p} 0.45, head straight`, frame: straight(still(p, 0.45)) }))),
  strips: () => sheet('strips', 8, Object.entries(strips()).flatMap(([name, frames]) =>
    frames.map((frame) => ({ label: `${name} ${frame.now.toFixed(2)} s`, frame })))),
  seals: async () => {
    const track = buildTrack(timePhones(phonesFor('Maybe my mum bought a big pump, but Bob popped up.')));
    const middles = track.seals.map((s) => (s.t0 + s.t1) / 2);
    const gaps = (list) => page.evaluate((l) => l.map((c) => window.gap(c)), list);
    const say = (name, g) => console.log(name.padEnd(20), `widest ${(10 * Math.max(...g)).toFixed(2)} mm, tightest ${(10 * Math.min(...g)).toFixed(2)} mm`);
    say('at rest', await gaps([{}]));
    say('the mouth alone', await gaps(middles.map((ms) => track.sample(ms))));
    for (const preset of PRESETS) {
      const engine = new PresenceEngine({ seed: 5 });
      const composer = createComposer();
      engine.handle(mood(preset, 0.45, 100), 0);
      engine.handle(event('speech.started', { utterance_id: 'u' }), 0);
      const sealed = [];
      for (let ms = 0; ms < track.durationMs; ms += 1000 / 60) {
        const { curves } = composer.composeFrame(engine.tick(ms / 1000), track.sample(ms), { closure: track.closure(ms) });
        if (middles.some((m) => Math.abs(m - ms) < 9)) sealed.push(curves);
      }
      say(preset, await gaps(sealed));
    }
  },
  blind: async () => {
    const key = {};
    for (const [name, i, bare] of [['a', 0.45, false], ['b', 0.15, false], ['c', 0.45, true]]) {
      const order = PRESETS.map((p) => [Math.random(), p]).sort((x, y) => x[0] - y[0]).map(([, p]) => p);
      key[name] = order;
      await sheet(`blind-${name}`, 4, order.map((p, n) => ({
        label: String(n + 1), frame: bare ? straight(still(p, i)) : still(p, i),
      })));
    }
    fs.writeFileSync(`${out}blind-key.json`, JSON.stringify(key));
  },
};

for (const what of process.argv.length > 2 ? process.argv.slice(2) : ['sheet', 'strips']) await draw[what]();
await browser.close();
server.close();
