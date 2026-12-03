import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
function app(exportRecording = async () => new Blob(['video']), { getUserMedia, orientation } = {}) {
  const elements = new Map(), intervals = new Map(), timeouts = new Map(), events = new Map();
  const contexts = [], sessionTypes = []; let wallTime = 0, timerId = 0;
  const target = name => ({ addEventListener(type, handler) {
    const key = `${name}:${type}`; events.set(key, [...(events.get(key) || []), handler]);
  } });
  const audioSession = { ...target('audioSession'), state: 'active',
    get type() { return sessionTypes.at(-1) || 'auto'; }, set type(value) { sessionTypes.push(value); } };
  class FakeAudioContext {
    constructor() { this.state = 'running'; this.currentTime = 0; this.outputLatency = 0; contexts.push(this); }
    resume() { this.state = 'running'; return Promise.resolve(); }
    close() { this.state = 'closed'; return Promise.resolve(); }
    createBufferSource() { return { playbackRate: {}, connect() {}, disconnect() {}, stop() { this.stopped = true; }, start(when, offset) { this.when = when; this.offset = offset; } }; }
  }
  class Element {
    constructor() { this.value = '0'; this.paused = true; this.currentTime = 0; this.duration = 60; this.readyState = 4; this.attributes = {}; this.style = {}; this.children = []; this.classList = { add() {}, remove() {}, toggle() {} }; }
    setAttribute(name, value) { this.attributes[name] = value; }
    removeAttribute(name) { delete this.attributes[name]; }
    addEventListener() {}
    pause() { this.paused = true; this.onpause?.(); }
    play() { this.paused = false; return Promise.resolve(); }
    load() {}
    replaceChildren() { this.children = []; }
    append(...children) { this.children.push(...children); }
    click() {}
    remove() {}
  }
  for (const match of html.matchAll(/<[^>]+\bid="([^"]+)"[^>]*>/g)) {
    const el = new Element(); el.disabled = /\bdisabled\b/.test(match[0]); el.hidden = /\shidden(?:[\s=>])/.test(match[0]); elements.set(match[1], el);
  }
  const frames = new Map(); let frame = 0;
  const context = vm.createContext({
    document: { ...target('document'), hidden: false, getElementById: id => elements.get(id), querySelectorAll: () => [], createElement: () => new Element(), body: new Element() },
    window: { ...target('window'), DeviceOrientationEvent: orientation }, navigator: { audioSession, mediaDevices: { ...target('devices'), ...(getUserMedia && { getUserMedia }) } }, localStorage: { getItem() { return null; }, setItem() {} },
    Audio: Element, AudioContext: FakeAudioContext, Blob, AbortController, URL, console: { ...console, error() {}, warn() {} }, performance: { now: () => wallTime },
    setTimeout: callback => { timeouts.set(++timerId, callback); return timerId; }, clearTimeout: id => timeouts.delete(id),
    setInterval: callback => { intervals.set(++timerId, callback); return timerId; }, clearInterval: id => intervals.delete(id),
    requestAnimationFrame: callback => { frames.set(++frame, callback); return frame; }, cancelAnimationFrame: id => frames.delete(id),
    loadExporter: async () => ({ exportRecording }),
  });
  // Replace only the module loader; all application handlers run unchanged.
  vm.runInContext(source.replaceAll(/import\('\/fast-export\.js\?v=\d+'\)/g, 'loadExporter()'), context);
  const run = code => vm.runInContext(code, context);
  const review = () => run(`inReview = true; videoBlob = new Blob(['take']); songFile = new Blob(['song']);
    recordedSongOffset = 10; songStart = 0; previewSongBuffer = { duration: 180 };
    audioContext = new AudioContext(); lockRecordingControls(true);`);
  return { elements, run, review, contexts, sessionTypes,
    fire(name, type, event = {}) { for (const handler of events.get(`${name}:${type}`) || []) handler(event); },
    advance(ms) { wallTime += ms; for (const callback of [...intervals.values()]) callback(); },
    expireTimeouts() { for (const callback of [...timeouts.values()]) callback(); },
    nextFrame() { const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback()); } };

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
  assert.equal(a.run('previewMusicSource == null'), true);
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

const settle = () => new Promise(resolve => setImmediate(resolve));

test('Play after a long idle recording creates a fresh output context at the current video time', async () => {
  const a = app(); a.review();
  const stale = a.run('audioContext');
  a.advance(70000);
  a.run('ui.preview.currentTime = 70; ui.preview.paused = false; ui.preview.onplay();');
  await settle();
  assert.equal(stale.state, 'closed');
  assert.notEqual(a.run('audioContext'), stale);
  assert.equal(a.run('previewMusicSource.offset'), 80);
  assert.equal(a.sessionTypes.at(-1), 'playback');
});

test('switching outputs rebuilds playback repeatedly without saving or reconnecting AirPods', async () => {
  const a = app(); a.review();
  a.run('ui.preview.paused = false; ui.preview.currentTime = 45; sync();');
  for (const position of [46, 47, 48]) {
    const old = a.run('audioContext'), source = a.run('previewMusicSource');
    a.run(`ui.preview.currentTime = ${position};`);
    a.fire('devices', 'devicechange'); await settle();
    assert.equal(old.state, 'closed'); assert.equal(source.stopped, true);
    assert.notEqual(a.run('audioContext'), old);
    assert.equal(a.run('previewMusicSource.offset'), position + 10);
    assert.equal(a.elements.get('preview').paused, false);
  }
  assert.ok(a.sessionTypes.includes('auto'));
  assert.equal(a.sessionTypes.at(-1), 'playback');
});

test('output changes while paused never start playback and the next Play uses the new route', async () => {
  const a = app(); a.review();
  a.fire('devices', 'devicechange'); await settle();
  assert.equal(a.run('audioContext'), null);
  assert.equal(a.run('previewMusicSource'), undefined);
  assert.equal(a.elements.get('preview').paused, true);
  a.run('ui.preview.paused = false; ui.preview.onplay();'); await settle();
  assert.ok(a.run('previewMusicSource'));
});

test('watchdog replaces a frozen render clock even when the context reports running', async () => {
  const a = app(); a.review();
  a.run('ui.preview.paused = false; sync();'); const old = a.run('audioContext');
  a.advance(500); a.advance(1100); await settle();
  assert.equal(old.state, 'closed'); assert.notEqual(a.run('audioContext'), old);
  const healthy = a.run('audioContext');
  a.advance(500); a.run('audioContext.currentTime += 1.1;'); a.advance(1100); await settle();
  assert.equal(a.run('audioContext'), healthy);
});

test('an interruption that resume cannot clear pauses with a retry instead of looping silently', async () => {
  const a = app(); a.review();
  a.run('ui.preview.paused = false; ui.preview.onplay();'); await settle();
  a.run(`globalThis.resumeCalls = 0;
    audioContext.resume = () => { resumeCalls++; return Promise.resolve(); };
    audioContext.state = 'interrupted'; audioContext.onstatechange();`);
  await settle();
  assert.equal(a.run('resumeCalls'), 1);
  assert.equal(a.elements.get('preview').paused, true);
  assert.match(a.elements.get('statusText').textContent, /Tap Play/);
  a.run('ui.preview.paused = false; ui.preview.onplay();'); await settle();
  assert.ok(a.run('previewMusicSource'));
});

test('backgrounding stops the old source and returning resynchronizes an active review', async () => {
  const a = app(); a.review();
  a.run('ui.preview.paused = false; sync();'); const old = a.run('audioContext');
  a.run('document.hidden = true;'); a.fire('document', 'visibilitychange');
  assert.equal(a.run('previewMusicSource'), null);
  a.run('ui.preview.currentTime = 20; document.hidden = false;'); a.fire('document', 'visibilitychange'); await settle();
  assert.equal(old.state, 'closed');
  assert.equal(a.run('previewMusicSource.offset'), 30);
  const current = a.run('audioContext'); a.fire('audioSession', 'statechange'); await settle();
  assert.equal(a.run('audioContext'), current, 'our own session activation must not trigger a recovery loop');
});

test('pausing during a pending resume prevents late audio from restarting', async () => {
  const a = app(); a.review();
  a.run(`ui.preview.paused = false;
    audioContext.state = 'suspended';
    audioContext.resume = () => new Promise(resolve => { globalThis.finishResume = () => { audioContext.state = 'running'; resolve(); }; });
    sync(); ui.preview.pause(); finishResume();`);
  await settle();
  assert.equal(a.run('previewMusicSource == null'), true);
});


test('opening the app requests camera access without pressing a camera button', async () => {
  const requests = [], camera = { getTracks: () => [], getVideoTracks: () => [{ getSettings: () => ({ width: 640, height: 480 }) }] };
  const a = app(undefined, { getUserMedia: constraints => { requests.push(constraints); return Promise.resolve(camera); } });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].audio, false);
  await settle();
  assert.equal(a.elements.get('live').srcObject, camera);
  assert.equal(a.elements.has('camera'), false);
  assert.equal(a.elements.get('cameraSpace').hidden, false);
});

test('a resume promise that never resolves times out and leaves Play available for recovery', async () => {
  const a = app(); a.review();
  a.run(`ui.preview.paused = false; audioContext.state = 'suspended';
    audioContext.resume = () => new Promise(() => {}); sync();`);
  a.expireTimeouts(); await settle();
  assert.equal(a.elements.get('preview').paused, true);
  assert.equal(a.run('audioRecovery'), null);
  assert.match(a.elements.get('statusText').textContent, /Tap Play/);
  a.run('ui.preview.paused = false; ui.preview.onplay();'); await settle();
  assert.ok(a.run('previewMusicSource'));
});


test('motion permission uses click activation and an explicit level button can retry denial', async () => {
  let requests = 0;
  const a = app(undefined, { orientation: { requestPermission() { requests++; return Promise.resolve(requests === 1 ? 'denied' : 'granted'); } } });
  assert.equal(a.elements.get('motionPermission').hidden, false);
  a.fire('document', 'pointerdown'); await settle();
  assert.equal(requests, 0, 'touch-down must not consume the motion permission request');
  a.fire('document', 'click'); await settle();
  assert.equal(requests, 1);
  assert.equal(a.elements.get('motionPermission').hidden, false);
  a.fire('document', 'click'); await settle();
  assert.equal(requests, 1, 'a denial must not cause repeated prompts on unrelated clicks');
  await a.run('ui.motionPermission.onclick()');
  assert.equal(requests, 2);
  assert.equal(a.elements.get('motionPermission').hidden, true);
  a.run('globalThis.screen = { orientation: { angle: 0 } };');
  a.fire('window', 'deviceorientation', { beta: 90, gamma: 0 });
  assert.equal(a.elements.get('level').hidden, false);
});

test('start offset ruler labels endpoints and major ticks with song times', () => {
  const a = app();
  a.run('songReady = true; ui.songStartOffset.max = 181; ui.songStartOffset.clientWidth = 200; renderStartTicks();');
  const ticks = a.elements.get('startTicks').children;
  const labels = ticks.flatMap(tick => tick.children.map(label => label.textContent));
  assert.deepEqual(labels, ['0:00', '2:00', '3:01']);
  assert.equal(ticks[0].style.left, '0%');
  assert.equal(ticks.at(-1).style.left, '100%');
});

function prepareCountdown(a, delay) {
  a.run(`globalThis.order = []; globalThis.playedSources = []; beep = () => {};
    getSongBuffer = () => Promise.resolve({ duration: 90 });
    globalThis.MediaRecorder = window.MediaRecorder = class {
      constructor() { this.state = 'inactive'; }
      start() { this.state = 'recording'; order.push('record'); }
      stop() { this.state = 'inactive'; }
    };
    AudioContext.prototype.createBufferSource = function() { return {
      playbackRate: {}, connect() {}, disconnect() {}, stop() { this.stopped = true; },
      start(when, position) { order.push('song'); playedSources.push({ position, rate: this.playbackRate.value, recording: recorder?.state, time: performance.now() }); }
    }; };
    stream = {}; songReady = songIdentityReady = true; startDelay = ${delay}; music.duration = 90;
    music.play = () => { throw new Error('Recording must never play or prime the HTML music element'); };`);
}

test('first recording never plays or primes music during countdown and starts it only after recording', async () => {
  const a = app(); prepareCountdown(a, 3);
  await a.run('ui.record.onclick()');
  assert.deepEqual(Array.from(a.run('order')), []);
  assert.equal(a.run('recordingMusicSource'), undefined);
  assert.equal(a.run('music.paused'), true);
  a.advance(2999); await settle();
  assert.deepEqual(Array.from(a.run('order')), []);
  a.advance(1); await settle();
  assert.deepEqual(Array.from(a.run('order')), ['record', 'song']);
});

test('cancelling countdown never starts audible music or a recorder and permits another take', async () => {
  const a = app(); prepareCountdown(a, 5);
  await a.run('ui.record.onclick()'); a.advance(1000);
  a.run('ui.stop.onclick()'); a.advance(6000); await settle();
  assert.deepEqual(Array.from(a.run('order')), []);
  assert.equal(a.run('music.paused'), true);
  assert.equal(a.run('music.muted'), false);
  assert.equal(a.run('music.volume'), 1);
  assert.equal(a.elements.get('record').disabled, false);
});


test('recording ignores positive and negative music timing at zero and delayed starts', async () => {
  for (const delay of [0, 3]) for (const timing of [-1, -0.035, 0, 0.035, 1]) {
    const a = app(); prepareCountdown(a, delay);
    a.run(`ui.songStartOffset.value = '17'; ui.offset.value = ${Math.sign(timing) * Math.sqrt(Math.abs(timing))}; music.playbackRate = 0.5;`);
    await a.run('ui.record.onclick()');
    if (delay) a.advance(delay * 1000);
    await settle();
    const audible = a.run('playedSources');
    assert.equal(audible.length, 1, `delay=${delay}, timing=${timing}`);
    assert.equal(audible[0].position, 17);
    assert.equal(audible[0].rate, 1);
    assert.equal(audible[0].recording, 'recording');
    assert.equal(a.elements.get('offset').disabled, true);
    assert.ok(Math.abs(a.run('offset()') - timing) < 1e-9, 'the review adjustment stays selected');
  }
});


test('stale HTML music time and a five-second countdown cannot enter the review alignment', async () => {
  const a = app(); prepareCountdown(a, 5);
  a.run("music.currentTime = 85; ui.songStartOffset.value = '17';");
  await a.run('ui.record.onclick()');
  a.run('audioContext.outputLatency = 0.08;');
  a.advance(5000); await settle();
  assert.equal(a.run('playedSources[0].position'), 17);
  assert.ok(Math.abs(a.run('songStart') - 0.08) < 1e-9);
  assert.deepEqual(Array.from(a.run('order')), ['record', 'song']);
});
