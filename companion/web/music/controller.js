import {MusicLevels, prepareMap, prepareStrip, renderMusic} from './visuals.js';

const $ = id => document.getElementById(id);
const status = message => { $('status').textContent = message; };
const soundConstraints = {echoCancellation: false, noiseSuppression: false, autoGainControl: false};
const builtIn = /macbook|built.in|internal microphone|встроенн/i;
const meters = ['low', 'mid', 'high'];
let map;
let points;
let strip = [];
let session;

const initialEffect = location.hash.slice(1);
if (Array.from($('effect').options).some(option => option.value === initialEffect)) {
  $('effect').value = initialEffect;
}

for (const name of ['sensitivity', 'brightness']) {
  $(name).oninput = () => { $(`${name}-value`).textContent = `${$(name).value}%`; };
}

function controls() {
  $('start').disabled = !!session || !points;
  $('stop').disabled = !session;
}

function stopTracks(stream) {
  stream?.getTracks().forEach(track => track.stop());
}

function finish(current, message) {
  if (session !== current) return;
  session = undefined;
  current.abort.abort();
  if (current.clock) current.clock.port.onmessage = null;
  stopTracks(current.stream);
  current.context.close().catch(() => {});
  for (const id of meters) $(id).value = 0;
  controls();
  status(message);
}

async function microphone() {
  const devices = navigator.mediaDevices;
  const stream = await devices.getUserMedia({audio: soundConstraints, video: false});
  if (builtIn.test(stream.getAudioTracks()[0].label)) return stream;
  try {
    const inputs = await devices.enumerateDevices();
    const internal = inputs.find(input => input.kind === 'audioinput' && input.deviceId !== 'default' && builtIn.test(input.label));
    if (internal) {
      const preferred = await devices.getUserMedia({audio: {...soundConstraints, deviceId: {exact: internal.deviceId}}, video: false});
      stopTracks(stream);
      return preferred;
    }
  } catch {
    // Keep the input already granted by the browser if the internal device is unavailable.
  }
  return stream;
}

async function sendFrame(current, rgb) {
  current.pending = true;
  try {
    const response = await fetch('/music/frame', {
      method: 'POST', headers: {'Content-Type': 'application/octet-stream'}, body: rgb,
      signal: AbortSignal.any([current.abort.signal, AbortSignal.timeout(2500)]),
    });
    if (!response.ok) throw new Error((await response.json()).error || 'Ошибка передачи кадра.');
  } catch (error) {
    finish(current, `WLED: ${error.message}`);
  } finally {
    current.pending = false;
  }
}

$('start').onclick = async () => {
  if (session || !points) return;
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) {
    status('В этом браузере недоступен микрофон. Откройте страницу сканера в Brave.');
    return;
  }
  const context = new AudioContext({latencyHint: 'interactive'});
  const current = {context, abort: new AbortController(), pending: false};
  session = current;
  controls();
  status('Жду разрешения на доступ к микрофону…');
  try {
    await context.resume();
    if (session !== current) return;
    const stream = await microphone();
    if (session !== current) {
      stopTracks(stream);
      return;
    }
    current.stream = stream;
    const input = stream.getAudioTracks()[0];
    input.onended = () => finish(current, 'Микрофон отключился.');
    await context.audioWorklet.addModule('/music/audio-clock.js');
    if (session !== current) return;
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.36;
    const clock = new AudioWorkletNode(context, 'led-audio-clock');
    current.clock = clock;
    const levels = new MusicLevels(context.sampleRate, analyser.fftSize);
    const spectrum = new Float32Array(analyser.frequencyBinCount);
    const frame = new Uint8Array((map.count + strip.length) * 3);
    const treeFrame = frame.subarray(0, map.count * 3);
    const stripFrame = frame.subarray(treeFrame.length);
    clock.port.onmessage = ({data: time}) => {
      if (session !== current || current.pending) return;
      analyser.getFloatFrequencyData(spectrum);
      const audio = levels.update(spectrum, time, $('sensitivity').valueAsNumber / 100);
      for (const id of meters) $(id).value = audio[id];
      const effect = $('effect').value;
      const brightness = $('brightness').valueAsNumber / 100;
      renderMusic(effect, points, audio, time, brightness, treeFrame);
      if (strip.length) renderMusic(effect, strip, audio, time, brightness, stripFrame);
      sendFrame(current, frame);
    };
    source.connect(analyser).connect(clock).connect(context.destination);
    status(`${input.label || 'Микрофон'} · включите музыку рядом с ноутбуком.`);
  } catch (error) {
    const message = error.name === 'NotAllowedError' ? 'Brave не получил доступ к микрофону. Разрешите его для этой страницы.' : error.message;
    finish(current, message);
  }
};

$('stop').onclick = () => { if (session) finish(session, 'Музыкальный эффект остановлен.'); };
window.addEventListener('pagehide', () => { if (session) finish(session, 'Музыкальный эффект остановлен.'); });

try {
  const response = await fetch('/music/map');
  map = await response.json();
  if (!response.ok) throw new Error(map.error);
  points = prepareMap(map);
  if (map.strip) strip = prepareStrip(map.strip.count);
  $('devices').textContent = `Ёлка: ${points.length} LED${strip.length ? ` · Лента: ${strip.length} LED` : ''}`;
  status(map.strip_error ? `${map.strip_error} Музыкальные эффекты доступны на ёлке.` : 'Нажмите «Включить микрофон», чтобы начать.');
  controls();
} catch (error) {
  status(error.message);
}
