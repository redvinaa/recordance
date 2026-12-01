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
  const review = () => run("inReview = true; videoBlob = new Blob(['take']); songFile = new Blob(['song']); recordedSongOffset = 10; songStart = 0;     previewSongBuffer = { duration: 60 };     audioContext = { state: 'running', currentTime: 0, outputLatency: 0,       createBufferSource() { return { playbackRate: {}, connect() {}, disconnect() {}, stop() { this.stopped = true; }, start(when, offset) { this.when = when; this.offset = offset; } }; } };     lockRecordingControls(true);");
  return { elements, run, review, nextFrame() { const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback()); } };
}

test('positive timing delays playback, negative advances it, including fine adjustments', async () => {
  const a = app(); a.review();
  a.run('ui.preview.paused = false; ui.preview.currentTime = 2; ui.offset.value = 0; sync(true);');
  await Promise.resolve();
  assert.equal(a.run('previewMusicSource.offset'), 12);
  for (const seconds of [0.5, -0.5, 0.01, -0.01, 0]) {
    a.run(`ui.offset.value = ${Math.sign(seconds) * Math.sqrt(Math.abs(seconds))}; ui.offset.oninput();`);
    assert.ok(Math.abs(a.run('previewMusicSource.offset') - (12 - seconds)) < 1e-9);
  }
  assert.equal(a.elements.get('offsetValue').textContent, '0 ms');
});

test('decoded music is scheduled after positive delay and stopped on pause', () => {
  const a = app(); a.review();
  a.run('ui.preview.paused = false; ui.preview.currentTime = 0; ui.offset.value = 1; sync();');
  assert.equal(a.run('previewMusicSource.when'), 1);
  assert.equal(a.run('previewMusicSource.offset'), 10);
  a.run('ui.preview.currentTime = 1.02; sync();');
  assert.ok(Math.abs(a.run('previewMusicSource.offset') - 10.02) < 1e-9);
  a.run('ui.preview.pause();');
  assert.equal(a.run('previewMusicSource'), null);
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
    signal = options.signal; options.onProgress(42); markStarted();
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  }));
  a.review(); const saving = a.run('ui.save.onclick()');
  await started;
  assert.equal(a.elements.get('saveLabel').textContent, '42%');
  assert.equal(a.elements.get('saveSpinner').hidden, false);
  assert.equal(a.elements.get('status').hidden, true);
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

test('decoded preview bypasses the separate media player and its startup latency', () => {
  const a = app(); a.review();
  a.run(`music.play = () => { throw new Error('Review must not start a second media element'); };
    ui.preview.paused = false; ui.preview.currentTime = 2; ui.offset.value = Math.sqrt(0.035); sync();`);
  assert.ok(Math.abs(a.run('previewMusicSource.offset') - 11.965) < 1e-9);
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

test('decoded preview schedules +35 ms exactly and reuses the same samples for export', async () => {
  const calls = [];
  const a = app(async options => { calls.push(options); return new Blob(['video']); }); a.review();
  a.run(`globalThis.scheduled = [];
    previewSongBuffer = { duration: 60 };
    audioContext = { state: 'running', currentTime: 20, outputLatency: 0,
      createBufferSource() { const node = { playbackRate: {}, connect() {}, disconnect() {}, stop() { this.stopped = true; }, start(when, offset) { this.when = when; this.offset = offset; } }; scheduled.push(node); return node; } };
    ui.preview.currentTime = 2; ui.preview.paused = false;
    ui.offset.value = Math.sqrt(0.035); ui.offset.oninput();`);
  assert.ok(Math.abs(a.run('scheduled[0].offset') - 11.965) < 1e-9);
  assert.equal(a.run('scheduled[0].when'), 20);
  a.run('ui.offset.value = -Math.sqrt(0.035); ui.offset.oninput();');
  assert.equal(a.run('scheduled[0].stopped'), true);
  assert.ok(Math.abs(a.run('scheduled[1].offset') - 12.035) < 1e-9);
  await a.run('ui.save.onclick()');
  assert.equal(a.run('scheduled[1].stopped'), true);
  assert.equal(calls[0].songBuffer, a.run('previewSongBuffer'));
  assert.ok(Math.abs(calls[0].delay + 0.035) < 1e-9);
});

test('decoded preview compensates audio output latency and schedules delayed starts', () => {
  const a = app(); a.review();
  a.run(`previewSongBuffer = { duration: 60 };
    audioContext = { state: 'running', currentTime: 20, outputLatency: 0.08,
      createBufferSource() { return { playbackRate: {}, connect() {}, disconnect() {}, stop() {}, start(when, offset) { globalThis.start = { when, offset }; } }; } };
    ui.preview.currentTime = 0; ui.preview.paused = false;
    ui.offset.value = Math.sqrt(0.5); sync(true);`);
  assert.ok(Math.abs(a.run('start.when') - 20.42) < 1e-9);
  assert.equal(a.run('start.offset'), 10);
  a.run('ui.preview.currentTime = 2; sync(true);');
  assert.ok(Math.abs(a.run('start.offset') - 11.58) < 1e-9);
});
