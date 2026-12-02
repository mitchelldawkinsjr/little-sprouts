// Android APK speech uses packaged recordings and the native English speech service.
// Websites use Kokoro in a worker so generation cannot freeze taps or Next.
// The browser’s own voice speaks while Kokoro is still downloading with no stored copy of the line,
// when Kokoro cannot run here, or when a new line is still not ready after 2 seconds.
// A clip that finishes after that switch is kept, so the next time plays from here.
// A queued line waits its turn, so the question on screen is not thrown away by the next line.
import { SPEED, bakedPath, chooseEngine, clipKey, commonLines, contextFor, profiles, retryDelay, settler, speakable, usable, voiceFor, voiceGain } from './speech-core.mjs?v=power1';
import { diagnostic } from './diagnostics.mjs';
import { englishLine } from './english-voice.mjs?v=en1';

export { commonLines, contextFor, profiles, voiceFor };

const STALL_MS = 2000;
const STORED_MS = 600;
const CLIP_LIMIT = 48;
const TRAIL_LIMIT = 50;

export const voices = [
  ['af_heart', 'Heart · American'],
  ['af_bella', 'Bella · American'],
  ['af_sarah', 'Sarah · American'],
  ['af_nicole', 'Nicole · American'],
  ['am_adam', 'Adam · American'],
  ['am_michael', 'Michael · American'],
  ['bf_emma', 'Emma · British'],
  ['bf_isabella', 'Isabella · British'],
  ['bm_george', 'George · British']
];
const defaultVoice = 'af_heart';
export const sampleLine = 'Hi! Let’s find the circle.';

export function knownVoice(id) {
  return voices.some(([voice]) => voice === id) ? id : defaultVoice;
}

const now = () => performance.now();
const audioCtor = () => globalThis.AudioContext || globalThis.webkitAudioContext;
const browserVoice = () => 'speechSynthesis' in globalThis && typeof globalThis.SpeechSynthesisUtterance === 'function';
const supported = () => typeof globalThis.Worker === 'function' && typeof globalThis.WebAssembly === 'object' && !!audioCtor();
const capacitor = globalThis.Capacitor || globalThis.window?.Capacitor;
const nativeAndroid = !!(capacitor?.isNativePlatform?.() && capacitor?.getPlatform?.() === 'android');
let nativeBridge = null;
if (nativeAndroid) {
  try { nativeBridge = capacitor.Plugins?.SproutsSpeech || capacitor.registerPlugin?.('SproutsSpeech'); }
  catch { /* An old APK needs rebuilding; never silently fall back to broken WebView speech. */ }
}
const nativePrefix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const DEV = ['localhost', '127.0.0.1'].includes(globalThis.location?.hostname) || /[?&]voicedebug\b/.test(globalThis.location?.search || '');

const state = { engine: nativeAndroid ? 'native' : supported() ? 'idle' : 'unsupported', progress: 0, loadMs: null, error: null, attempts: 0, retryAt: 0, cache: null };
let speechError = null, nativeInfo = null, nativeListener = null, resumable = null, lastFailed = null;
const metrics = { requests: 0, kokoro: 0, browser: 0, native: 0, 'native-file': 0, 'native-tts': 0, cacheHits: 0, completed: 0, interrupted: 0, failed: 0, skipped: 0, fallbacks: {} };
const trail = [];
const listeners = new Set();
const clips = new Map();
const upcoming = [];
const LINE_LIMIT = 6;
let ctx = null, worker = null, current = null, nextId = 0, loadStarted = 0, askedStatus = 0;
let browserUnlocked = false;

function note(entry) {
  if (!DEV && !nativeAndroid) return;
  trail.push(entry);
  if (trail.length > TRAIL_LIMIT) trail.shift();
  if (DEV) console.debug('[voice]', entry);
}

function snapshot() {
  return {
    engine: state.engine,
    audioState: ctx?.state ?? null,
    speechError,
    nativeInfo: nativeInfo ? { ...nativeInfo } : null,
    progress: state.progress,
    loadMs: state.loadMs,
    error: state.error,
    attempts: state.attempts,
    retryIn: state.retryAt ? Math.max(0, state.retryAt - Date.now()) : null,
    speaking: current?.startedAt ? current.engine : null,
    cache: state.cache,
    metrics: { ...metrics, fallbacks: { ...metrics.fallbacks } },
    log: trail.slice()
  };
}

function emit() {
  if (!listeners.size) return;
  const shot = snapshot();
  for (const listener of listeners) {
    try { listener(shot); } catch { /* a broken listener must not stop speech */ }
  }
}

export function onSpeechStatus(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getSpeechStatus() {
  if (worker && Date.now() - askedStatus > 2000) {
    askedStatus = Date.now();
    worker.postMessage({ type: 'GET_STATUS' });
  }
  return snapshot();
}

export function canSpeak() {
  if (nativeAndroid) return !!nativeBridge;
  const browser = browserVoice();
  if (state.engine === 'unsupported' || (state.engine === 'failed' && !state.retryAt)) return browser;
  return !!audioCtor() || browser;
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function prime() {
  if (nativeAndroid) return Promise.resolve();
  const AudioCtx = audioCtor();
  if (!AudioCtx) return Promise.resolve();
  try { if (!ctx || ctx.state === 'closed') ctx = new AudioCtx(); }
  catch { return Promise.resolve(); }
  if (ctx.state === 'running') return Promise.resolve();
  // Without a tap, resume can wait forever on phones. Give up quickly and let play() decide.
  try { return Promise.race([Promise.resolve(ctx.resume?.()).catch(() => {}), wait(300)]); }
  catch { return Promise.resolve(); }
}

function unlockSpeech(event) {
  if (nativeAndroid || !event.isTrusted) return;
  void prime();
  if (!browserVoice() || current?.utterance) return;
  const synth = globalThis.speechSynthesis;
  try {
    if (synth.paused) synth.resume?.();
    if (browserUnlocked) return;
    // iOS gates speech separately from Web Audio. Its first speak() must run in
    // a real tap, before the file/cache lookup or worker can cross an async boundary.
    // Use nonempty text at zero volume; an empty utterance may never start.
    const unlock = englishLine('Ready');
    unlock.volume = 0;
    unlock.onstart = () => { browserUnlocked = true; };
    unlock.onerror = () => { browserUnlocked = false; };
    synth.speak(unlock);
  } catch { /* Try again on the next gesture if the service is not ready yet. */ }
}

function markFailed(kind, message) {
  state.attempts += 1;
  const delay = retryDelay(state.attempts);
  state.engine = 'failed';
  state.error = `${kind}: ${message}`;
  state.retryAt = delay == null ? 0 : Date.now() + delay;
  note({ event: 'engine-failed', kind, attempts: state.attempts });
  emit();
}

function crashed(message) {
  try { worker?.terminate(); } catch { /* already gone */ }
  worker = null;
  markFailed('worker', message);
  if (waitingOnWorker(current)) fallBack(current, 'worker-error');
}

function ensureWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('/lib/speech-worker.js?v=offline4', import.meta.url), { type: 'module' });
  worker.onmessage = event => receive(event.data || {});
  worker.onerror = event => {
    event?.preventDefault?.();
    crashed(event?.message || 'worker error');
  };
  return worker;
}

// Returns true when Kokoro is ready or on its way. Automatic retries wait for their backoff; force skips it.
function startEngine(force = false) {
  if (nativeAndroid) return false;
  if (state.engine === 'ready' || state.engine === 'loading') return true;
  if (state.engine === 'unsupported') return false;
  if (state.engine === 'failed' && !force && (!state.retryAt || Date.now() < state.retryAt)) return false;
  try { ensureWorker().postMessage({ type: 'INIT' }); }
  catch (error) {
    markFailed('worker', String(error?.message || error));
    return false;
  }
  state.engine = 'loading';
  state.error = null;
  state.progress = 0;
  loadStarted = now();
  emit();
  return true;
}

function waitingOnWorker(req) {
  return !!req && !req.done && req.engine === 'kokoro' && !req.node && req.source !== 'file';
}

function keep(key, clip) {
  clips.delete(key);
  clips.set(key, clip);
  while (clips.size > CLIP_LIMIT) clips.delete(clips.keys().next().value);
}

function stored(key) {
  const hit = clips.get(key);
  if (!hit) return null;
  clips.delete(key);
  clips.set(key, hit);
  return hit;
}

function arm(req, ms, then) {
  clearTimeout(req.guard);
  req.guard = setTimeout(then, ms);
}

function begin(req) {
  if (req.startedAt) return;
  req.startedAt = now();
  metrics[req.engine] += 1;
  emit();
}

function finish(req, status) {
  if (req.done) return;
  req.done = true;
  clearTimeout(req.guard);
  if (current === req) current = null;
  metrics[status] += 1;
  if (status === 'failed') {
    speechError = req.reason || 'playback-failed';
    lastFailed = req;
  } else if (status === 'completed') {
    speechError = null;
    lastFailed = null;
  }
  if (status === 'interrupted' && ['background', 'audio-focus-lost'].includes(req.reason)) {
    resumable = req;
    if (req.reason === 'audio-focus-lost') { speechError = req.reason; lastFailed = req; }
  }
  const end = now();
  note({
    id: req.id, status, engine: req.engine, voice: req.voice, context: req.context, chars: req.text.length,
    source: req.source ?? null, reason: req.reason ?? null, synthMs: req.synthMs ?? null,
    waitMs: req.startedAt ? Math.round(req.startedAt - req.asked) : null,
    playMs: req.startedAt ? Math.round(end - req.startedAt) : null
  });
  req.settle(status, req.engine);
  emit();
  if (status !== 'interrupted') pump();
}

function halt(req) {
  if (nativeAndroid) { void nativeStop(req.nativeId); return; }
  if (req.utterance) globalThis.speechSynthesis?.cancel();
  try { req.node?.stop(); } catch { /* already stopped */ }
}

function browserSay(req, reason) {
  const synth = globalThis.speechSynthesis;
  req.engine = 'browser';
  req.reason = reason;
  diagnostic('speech_fallback');
  metrics.fallbacks[reason] = (metrics.fallbacks[reason] || 0) + 1;

  // Fire OS WebView sometimes accepts speak() before its voice service is ready
  // without ever starting playback. Do not count that silent request as completed.
  function attempt() {
    if (req.done || current !== req) return;
    req.utterance = null;
    if (synth.speaking || synth.pending) synth.cancel();
    if (synth.paused) synth.resume?.();
    const utterance = englishLine(req.text);
    utterance.rate = SPEED;
    utterance.volume = 1;
    req.utterance = utterance;
    utterance.onstart = () => {
      if (req.done || current !== req || req.utterance !== utterance) return;
      begin(req);
      arm(req, 4000 + req.text.length * 150, () => {
        req.reason = 'browser-playback-timeout';
        finish(req, 'failed');
      });
    };
    utterance.onend = () => {
      if (req.done || current !== req || req.utterance !== utterance) return;
      if (!req.startedAt) return retryOrFail();
      finish(req, 'completed');
    };
    utterance.onerror = event => {
      if (req.done || current !== req || req.utterance !== utterance) return;
      // App-initiated cancellation is already ignored by the request guards.
      // A platform interruption must offer a retry and release queued questions;
      // treating it like stop() leaves the queue silent with no failed prompt.
      if (['interrupted', 'canceled'].includes(event?.error)) {
        req.reason = 'browser-interrupted';
        finish(req, 'failed');
        return;
      }
      if (!req.startedAt) return retryOrFail();
      finish(req, 'failed');
    };
    // Only retry a line that never started; never replay a line the child heard.
    arm(req, 2500, () => {
      if (!req.startedAt) retryOrFail();
    });
    try { synth.speak(utterance); }
    catch { return retryOrFail(); }
  }

  function retryOrFail() {
    if (req.done || current !== req) return;
    if (req.browserRetried) return finish(req, 'failed');
    req.browserRetried = true;
    // Allow Fire OS speech services a moment to initialize after a game switch.
    req.utterance = null;
    synth.cancel();
    arm(req, 400, attempt);
  }

  attempt();
}

function fallBack(req, reason) {
  if (!req || req.done || current !== req) return;
  clearTimeout(req.guard);
  if (req.fallback === 'never' || !browserVoice()) {
    req.reason = reason;
    finish(req, 'failed');
    return;
  }
  browserSay(req, reason);
}

async function play(req, clip) {
  await req.resumed;
  if (current !== req || req.done || req.engine === 'browser') return;
  if (!usable(clip.samples)) return fallBack(req, 'bad-audio');
  if (ctx?.state !== 'running') await prime();
  if (current !== req || req.done || req.engine === 'browser') return;
  if (!ctx || ctx.state !== 'running') return fallBack(req, 'audio-locked');
  const buffer = ctx.createBuffer(1, clip.samples.length, clip.rate || 24000);
  buffer.getChannelData(0).set(clip.samples);
  const node = ctx.createBufferSource();
  node.buffer = buffer;
  const level = ctx.createGain();
  level.gain.value = voiceGain(clip.samples);
  node.connect(level);
  level.connect(ctx.destination);
  node.onended = () => {
    if (req.done || current !== req) return;
    finish(req, ctx?.state === 'running' ? 'completed' : 'failed');
  };
  req.node = node;
  begin(req);
  try { node.start(); }
  catch { req.reason = 'audio-start-failed'; return finish(req, 'failed'); }
  arm(req, buffer.duration * 1000 + 2000, () => {
    req.reason = 'playback-timeout';
    finish(req, 'failed');
    try { node.stop(); } catch { /* already stopped */ }
  });
}

function bounded(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('native-timeout')), ms);
    Promise.resolve(promise).then(value => { clearTimeout(timer); resolve(value); }, error => { clearTimeout(timer); reject(error); });
  });
}

async function nativeStop(id) {
  try { await bounded(nativeBridge?.stop(id ? { id } : {}), 3000); } catch { /* cancellation must not hang the queue */ }
}

function nativeReason(reason) {
  return typeof reason === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(reason) ? reason : 'native-speech-failed';
}

async function nativeStatus(force = false) {
  try {
    if (!nativeBridge) throw new Error('missing-bridge');
    const info = await bounded(force ? nativeBridge.prepare() : nativeBridge.status(), 9000);
    nativeInfo = { ready: !!info.ready, english: !!info.english, offline: !!info.offline,
      reason: info.reason ? nativeReason(info.reason) : null };
    emit();
    return { status: info.ready ? 'ready' : 'failed', error: nativeInfo.reason };
  } catch {
    nativeInfo = { ready: false, english: false, offline: false, reason: 'native-unavailable' };
    emit();
    return { status: 'failed', error: nativeInfo.reason };
  }
}

async function nativeSay(req) {
  req.engine = 'native';
  req.nativeId = `${nativePrefix}-${req.id}`;
  arm(req, Math.min(120000, 15000 + req.text.length * 180), () => {
    req.reason = 'native-timeout';
    void nativeStop(req.nativeId);
    finish(req, 'failed');
  });
  try {
    if (!nativeBridge) throw new Error('missing-bridge');
    if (!nativeListener) {
      nativeListener = bounded(Promise.all([nativeBridge.addListener('speechStart', event => {
        const line = current;
        if (!line || line.done || line.nativeId !== event.id) return;
        line.engine = event.engine === 'native-file' ? 'native-file' : 'native-tts';
        line.source = line.engine === 'native-file' ? 'file' : 'device';
        begin(line);
      }), nativeBridge.addListener('speechResume', () => { recoverSpeech(); })]), 3000)
        .catch(error => { nativeListener = null; throw error; });
    }
    await nativeListener;
    if (current !== req || req.done) return;
    const path = bakedPath(req);
    const result = await nativeBridge.speak({ id: req.nativeId, text: req.text, rate: req.speed, ...(path ? { clipPath: path } : {}) });
    if (current !== req || req.done) return;
    req.engine = ['native-file', 'native-tts'].includes(result?.engine) ? result.engine : req.engine;
    req.reason = result?.reason ? nativeReason(result.reason) : null;
    finish(req, ['completed', 'interrupted', 'failed'].includes(result?.status) ? result.status : 'failed');
    void nativeStatus();
  } catch {
    if (current !== req || req.done) return;
    req.reason = 'native-unavailable';
    finish(req, 'failed');
  }
}

function receive(message) {
  switch (message.type) {
    case 'PROGRESS':
      state.progress = message.progress;
      emit();
      break;
    case 'READY':
      state.engine = 'ready';
      state.progress = 1;
      state.loadMs = message.loadMs ?? state.loadMs ?? Math.round(now() - loadStarted);
      state.attempts = 0;
      state.retryAt = 0;
      state.error = null;
      note({ event: 'ready', loadMs: state.loadMs });
      if (waitingOnWorker(current) && !current.cachedOnly) arm(current, STALL_MS, () => fallBack(current, 'stall'));
      emit();
      break;
    case 'AUDIO': {
      const clip = { samples: message.samples, rate: message.rate };
      const req = current;
      const mine = waitingOnWorker(req) && req.id === message.id;
      if (!usable(clip.samples)) {
        if (mine) fallBack(req, 'bad-audio');
        break;
      }
      keep(clipKey(message), clip);
      if (!mine) break;
      clearTimeout(req.guard);
      req.source = message.source;
      req.synthMs = message.synthMs;
      if (message.source !== 'model') metrics.cacheHits += 1;
      play(req, clip);
      break;
    }
    case 'ERROR': {
      if (message.kind === 'load') markFailed('load', message.message);
      else if (message.kind !== 'miss') note({ event: 'error', kind: message.kind });
      const req = current;
      if (!waitingOnWorker(req)) break;
      if (message.kind === 'load') {
        if (!req.cachedOnly) fallBack(req, 'load-error');
      } else if (message.id === req.id) fallBack(req, message.kind === 'miss' ? req.missReason : 'synth-error');
      break;
    }
    case 'STATUS':
      state.cache = message.cache;
      emit();
      break;
  }
}

function dropUpcoming(reason) {
  const waiting = upcoming.splice(0);
  for (const item of waiting) {
    item.reason ??= reason;
    item.settle('interrupted', null);
  }
}

function waitingText(text) {
  return (current && current.text === text) || upcoming.some(item => item.text === text);
}

function pump() {
  if (current || !upcoming.length) return;
  startLine(upcoming.shift());
}

export function stop(reason = 'interrupted') {
  if (reason !== 'hidden') resumable = null;
  lastFailed = null;
  speechError = null;
  dropUpcoming(reason);
  const req = current;
  if (!req) return;
  current = null;
  if (waitingOnWorker(req)) worker?.postMessage({ type: 'CANCEL', id: req.id });
  halt(req);
  req.reason ??= reason;
  finish(req, 'interrupted');
}

const MISS_REASON = { idle: 'not-ready', loading: 'not-ready', failed: 'engine-failed', unsupported: 'unsupported' };

function askWorker(req) {
  const before = state.engine;
  const route = chooseEngine({ engine: before, fallback: req.fallback, browser: browserVoice(), store: !!worker || before === 'idle' || before === 'loading' });
  if (route === 'browser') {
    if (before === 'idle') startEngine();
    browserSay(req, MISS_REASON[before] || 'not-ready');
    return;
  }
  if (!route) {
    req.reason = MISS_REASON[before] || null;
    finish(req, 'failed');
    return;
  }
  req.engine = 'kokoro';
  req.source = null;
  req.cachedOnly = route === 'cached';
  req.missReason = MISS_REASON[before] || 'not-ready';
  if (before === 'idle' && !startEngine()) {
    fallBack(req, 'engine-failed');
    return;
  }
  try {
    ensureWorker().postMessage({ type: 'SYNTHESIZE', id: req.id, text: req.text, voice: req.voice, speed: req.speed, cachedOnly: req.cachedOnly });
  } catch (error) {
    crashed(String(error?.message || error));
    return;
  }
  if (req.cachedOnly) arm(req, STORED_MS, () => fallBack(req, req.missReason));
  else if (state.engine === 'ready') arm(req, STALL_MS, () => fallBack(req, 'stall'));
}

// A shipped line plays before Kokoro has downloaded. A missing file falls through to generation.
async function playFile(req, path) {
  req.engine = 'kokoro';
  req.source = 'file';
  arm(req, STALL_MS, () => fallBack(req, 'stall'));
  try {
    // Baked clips live at the site root in both source and bundled builds.
    const response = await fetch(new URL(`/${path}`, import.meta.url));
    if (!response.ok) throw new Error('missing');
    const bytes = await response.arrayBuffer();
    await req.resumed;
    if (current !== req || req.done || req.engine === 'browser') return;
    if (!ctx || ctx.state !== 'running') return fallBack(req, 'audio-locked');
    const audio = await ctx.decodeAudioData(bytes.slice(0));
    if (current !== req || req.done || req.engine === 'browser') return;
    const channel = audio.getChannelData(0);
    const samples = new Float32Array(channel.length);
    samples.set(channel);
    if (!usable(samples)) throw new Error('unusable');
    const clip = { samples, rate: audio.sampleRate || 24000 };
    keep(clipKey(req), clip);
    metrics.cacheHits += 1;
    req.synthMs = 0;
    play(req, clip);
  } catch {
    if (current !== req || req.done || req.engine === 'browser') return;
    askWorker(req);
  }
}

function startLine(req) {
  req.id = ++nextId;
  req.asked = now();
  current = req;
  speechError = null;
  emit();
  if (nativeAndroid) { void nativeSay(req); return; }
  req.resumed = prime();
  const hit = stored(clipKey(req));
  if (hit) {
    req.engine = 'kokoro';
    req.source = 'page';
    metrics.cacheHits += 1;
    play(req, hit);
    return;
  }
  const path = bakedPath(req);
  if (path) {
    void playFile(req, path);
    return;
  }
  askWorker(req);
}

// Resolves once the line has finished, been cut off, or could not be said: { status, engine }.
// queue holds the line until the one already speaking finishes, instead of cutting it off.
export function speakAndWait(text, { voiceId, context = 'narrator', interrupt = true, queue = false, fallback = 'not-ready', spell = false } = {}) {
  resumable = null;
  let settle;
  const finished = new Promise(resolve => { settle = settler(resolve); });
  metrics.requests += 1;
  const spoken = speakable(text, { spell });
  if (!spoken || (!queue && !interrupt && current)) {
    metrics.skipped += 1;
    settle('skipped', null);
    return finished;
  }
  const req = { text: spoken, voice: knownVoice(voiceId), speed: SPEED, context, fallback, settle, engine: null, asked: now() };
  if (queue) {
    if (waitingText(spoken)) {
      metrics.skipped += 1;
      settle('skipped', null);
      return finished;
    }
    if (current) {
      upcoming.push(req);
      if (upcoming.length > LINE_LIMIT) {
        const dropped = upcoming.shift();
        metrics.skipped += 1;
        dropped.settle('skipped', null);
      }
      return finished;
    }
  } else stop();
  startLine(req);
  return finished;
}

// The older call shape. full waits for Kokoro to download instead of using the browser voice meanwhile.
// queue keeps this line behind the one already speaking so a question is not thrown away.
export function speak(text, voice, opts = {}) {
  return speakAndWait(text, {
    voiceId: voice,
    context: opts.context,
    spell: opts.spell,
    queue: opts.queue,
    fallback: opts.fallback || (opts.full ? 'on-error' : 'not-ready')
  });
}

export function prefetchSpeech(items, { priority = 'background' } = {}) {
  if (nativeAndroid) return 0;
  const jobs = [];
  for (const item of items || []) {
    const { text, voiceId, spell } = typeof item === 'string' ? { text: item } : item || {};
    const spoken = speakable(text, { spell });
    if (!spoken) continue;
    const job = { text: spoken, voice: knownVoice(voiceId), speed: SPEED };
    if (!clips.has(clipKey(job)) && !bakedPath(job)) jobs.push(job);
  }
  if (!jobs.length || !startEngine()) return 0;
  worker.postMessage({ type: 'PREFETCH', items: jobs, priority });
  return jobs.length;
}

export function warm(voiceId, { lines = commonLines } = {}) {
  if (nativeAndroid) return;
  prefetchSpeech(lines.map(text => ({ text, voiceId })));
  // Repeated lines are already files. The model still has to download for a new word or question.
  startEngine();
}

// For a grown-up's tap: tries again even after earlier failures and reports download progress.
export function prepareSpeech({ voiceId, onProgress } = {}) {
  if (nativeAndroid) return nativeStatus(true);
  prime();
  if (state.engine === 'ready' || state.engine === 'unsupported') return Promise.resolve({ status: state.engine });
  startEngine(true);
  if (state.engine !== 'loading') return Promise.resolve({ status: state.engine, error: state.error });
  if (voiceId) warm(voiceId);
  return new Promise(resolve => {
    const off = onSpeechStatus(shot => {
      if (shot.engine === 'loading') {
        onProgress?.(shot.progress);
        return;
      }
      off();
      resolve({ status: shot.engine, error: shot.error });
    });
  });
}

export function clearSpeechCache() {
  clips.clear();
  worker?.postMessage({ type: 'CLEAR_CACHE' });
}

/** Retry the last failed line without exposing its text in diagnostics. */
export function retrySpeech() {
  const failed = lastFailed;
  if (!failed) return Promise.resolve({ status: 'skipped', engine: null });
  return speakAndWait(failed.text, { voiceId: failed.voice, context: failed.context, fallback: failed.fallback });
}

function recoverSpeech() {
  if (globalThis.document?.hidden) return;
  if (nativeAndroid) void nativeStatus(true);
  else void prime();
  const line = resumable;
  resumable = null;
  if (line && !current) void speakAndWait(line.text, { voiceId: line.voice, context: line.context, fallback: line.fallback });
}

if (globalThis.document?.addEventListener) {
  // touchend/click are recognized user gestures on iPhone; pointerdown alone is
  // insufficient for touch input. Unlock both engines before delayed prompts.
  for (const type of ['touchend', 'click', 'keydown']) document.addEventListener(type, unlockSpeech, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      resumable = current || resumable;
      stop('hidden');
    } else recoverSpeech();
  });
}
if (DEV) globalThis.sproutsVoice = { status: getSpeechStatus, clear: clearSpeechCache };
