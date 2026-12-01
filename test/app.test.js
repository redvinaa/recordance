import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
function app(exportRecording = async () => new Blob(['video'])) {
  const elements = new Map();
  class Element {
    constructor() { this.value = '0'; this.paused = true; this.currentTime = 0; this.duration = 60; this.readyState = 4; this.attributes = {}; this.classList = { add() {}, remove() {}, toggle() {} }; }
    setAttribute(name, value) { this.attributes[name] = value; }
    removeAttribute(name) { delete this.attributes[name]; }
    addEventListener() {}
    pause() { this.paused = true; this.onpause?.(); }
    play() { this.paused = false; return Promise.resolve(); }
    load() {}
    replaceChildren() {}
    append() {}
    click() {}
    remove() {}
  }
  for (const match of html.matchAll(/<[^>]+\bid="([^"]+)"[^>]*>/g)) {
    const el = new Element(); el.disabled = /\bdisabled\b/.test(match[0]); el.hidden = /\bhidden\b/.test(match[0]); elements.set(match[1], el);
  }
  const frames = new Map(); let frame = 0;
  const context = vm.createContext({
    document: { getElementById: id => elements.get(id), querySelectorAll: () => [], createElement: () => new Element(), body: new Element() },
    window: { addEventListener() {} }, navigator: {}, localStorage: { getItem() { return null; }, setItem() {} },
    Audio: Element, Blob, AbortController, URL, console: { ...console, error() {} }, performance, setTimeout: () => 0,
    requestAnimationFrame: callback => { frames.set(++frame, callback); return frame; }, cancelAnimationFrame: id => frames.delete(id),
    loadExporter: async () => ({ exportRecording }),
  });
  // Replace only the module loader; all application handlers run unchanged.
  vm.runInContext(source.replaceAll(/import\('\/fast-export\.js\?v=\d+'\)/g, 'loadExporter()'), context);
  const run = code => vm.runInContext(code, context);
  const review = () => run("inReview = true; videoBlob = new Blob(['take']); songFile = new Blob(['song']); recordedSongOffset = 10; songStart = 0; lockRecordingControls(true);");
  return { elements, run, review, nextFrame() { const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback()); } };
}

test('positive timing delays playback, negative advances it, including fine adjustments', async () => {
  const a = app(); a.review();
  a.run('ui.preview.paused = false; ui.preview.currentTime = 2; ui.offset.value = 0; sync(true);');
  await Promise.resolve();
  assert.equal(a.run('music.currentTime'), 12);
  for (const seconds of [0.5, -0.5, 0.01, -0.01, 0]) {
    a.run(`ui.offset.value = ${Math.sign(seconds) * Math.sqrt(Math.abs(seconds))}; ui.offset.oninput();`);
    assert.ok(Math.abs(a.run('music.currentTime') - (12 - seconds)) < 1e-9);
  }
  assert.equal(a.elements.get('offsetValue').textContent, '0 ms');
});

test('delayed music waits for the video and realigns when playback reaches its start', async () => {
  const a = app(); a.review();
  a.run('ui.preview.paused = false; ui.preview.currentTime = 0; ui.offset.value = 1; sync(true);');
  assert.equal(a.run('music.paused'), true);
  a.run('ui.preview.currentTime = 1.02;'); a.nextFrame();
  assert.equal(a.run('music.paused'), false);
  assert.ok(Math.abs(a.run('music.currentTime') - 10.02) < 1e-9);
  await Promise.resolve();
  a.run('ui.preview.pause();');
  assert.equal(a.run('music.paused'), true);
});

test('timing is unavailable before review, during recording and while saving', () => {
  const a = app();
  assert.equal(a.elements.get('offset').disabled, true);
  a.run('lockRecordingControls(true);');
  assert.equal(a.elements.get('offsetValue').disabled, true);
  a.review();
  assert.equal(a.elements.get('offset').disabled, false);
  a.run('inReview = false; lockRecordingControls(false);');
  assert.equal(a.elements.get('offset').disabled, true);
});

test('saving shows a spinner and Cancel aborts without discarding the take', async () => {
  let signal, markStarted;
  const started = new Promise(resolve => { markStarted = resolve; });
  const a = app(options => new Promise((resolve, reject) => {
    signal = options.signal; markStarted();
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  }));
  a.review(); const saving = a.run('ui.save.onclick()');
  await started;
  assert.equal(a.elements.get('saveLabel').textContent, 'Saving…');
  assert.equal(a.elements.get('saveSpinner').hidden, false);
  assert.equal(a.elements.get('againLabel').textContent, 'Cancel');
  assert.equal(a.elements.get('again').disabled, false);
  assert.equal(a.elements.get('offset').disabled, true);
  a.run('ui.again.onclick()');
  assert.equal(signal.aborted, true);
  await saving;
  assert.equal(a.run('inReview'), true);
  assert.equal(a.elements.get('saveLabel').textContent, 'Save video');
  assert.equal(a.elements.get('saveSpinner').hidden, true);
  assert.equal(a.elements.get('againLabel').textContent, 'Record again');
  assert.equal(a.elements.get('offset').disabled, false);
});

test('save controls recover after export errors and successful retries', async () => {
  let attempts = 0;
  const a = app(async () => { if (!attempts++) throw new Error('Export failed'); return new Blob(['video']); });
  a.review();
  await a.run('ui.save.onclick()');
  assert.equal(a.elements.get('statusText').textContent, 'Export failed');
  assert.equal(a.elements.get('save').disabled, false);
  await a.run('ui.save.onclick()');
  assert.equal(attempts, 2);
  assert.equal(a.elements.get('statusText').textContent, '');
  assert.equal(a.elements.get('saveSpinner').hidden, true);
});

test('audio startup latency does not become an extra music delay', async () => {
  const a = app(); a.review();
  a.run(`music.play = () => new Promise(resolve => { globalThis.finishMusicPlay = () => { music.paused = false; resolve(); }; });
    ui.preview.paused = false; ui.preview.currentTime = 2; ui.offset.value = Math.sqrt(0.5); sync(true);
    ui.preview.currentTime = 2.2; finishMusicPlay();`);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(Math.abs(a.run('music.currentTime') - 11.7) < 1e-9);
});

test('saved video receives the same signed timing and selected song start as playback', async () => {
  const calls = [];
  const a = app(async options => { calls.push(options); return new Blob(['video']); }); a.review();
  for (const delay of [-0.5, 0, 0.5]) {
    a.run(`songStart = 0.1; ui.offset.value = ${Math.sign(delay) * Math.sqrt(Math.abs(delay))};`);
    await a.run('ui.save.onclick()');
    assert.ok(Math.abs(calls.at(-1).delay - (0.1 + delay)) < 1e-9);
    assert.equal(calls.at(-1).startOffset, 10);
  }
});
