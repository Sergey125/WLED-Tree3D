import {PatternDecoder, selectNearby} from './decode.js';

const $ = id => document.getElementById(id);
const video = $('video');
const overlay = $('overlay');
const drawing = overlay.getContext('2d');
const sample = document.createElement('canvas');
const pixels = sample.getContext('2d', {willReadFrequently: true});
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const status = message => { $('status').textContent = message; };
let info;
let marks = [];
let active = false;
let stopped = false;
let stream;
let dots = [];
let calibrationBusy = false;

async function request(path, data, timeout = 6000) {
  const options = data === undefined ? {} : {
    method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(data), signal: AbortSignal.timeout(timeout),
  };
  const response = await fetch(new URL(path.slice(1), document.baseURI), options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function controls() {
  const connected = info && info.connected !== false;
  $('camera').disabled = !!stream || active;
  $('test').disabled = !connected || !stream || active;
  $('reset').disabled = !stream || active;
  $('start').disabled = !connected || marks.length !== 2 || active;
  $('stop').disabled = !active || calibrationBusy;
  $('level').disabled = $('delay').disabled = $('mode').disabled = active;
  if (info?.calibration) {
    $('build-map').disabled = active || info.views < 2;
    $('clear-calibration').disabled = active || (!info.views && !info.custom_map);
    $('restore-calibration').hidden = !info.backup;
    $('restore-calibration').disabled = active;
    $('connect-device').hidden = connected;
    $('connect-device').disabled = active;
    $('tree-height').disabled = $('max-spacing').disabled = $('interpolate').disabled = active;
  }
}

function redraw() {
  drawing.clearRect(0, 0, overlay.width, overlay.height);
  drawing.strokeStyle = '#e6ffb1';
  drawing.lineWidth = 2;
  drawing.beginPath();
  for (const [x, y] of marks) drawing.lineTo(x, y);
  drawing.stroke();
  drawing.fillStyle = '#e6ffb1';
  for (const [x, y] of marks) drawing.fillRect(x - 5, y - 5, 10, 10);
  drawing.fillStyle = '#62ffbd';
  for (const [x, y] of dots) drawing.fillRect(x - 2, y - 2, 4, 4);
}

$('camera').onclick = async () => {
  $('camera').disabled = true;
  try {
    stream = await navigator.mediaDevices.getUserMedia({video: {
      facingMode: {ideal: 'environment'}, width: {ideal: 1280}, height: {ideal: 720}, frameRate: {ideal: 30},
    }, audio: false});
    video.srcObject = stream;
    await video.play();
    sample.width = overlay.width = video.videoWidth;
    sample.height = overlay.height = video.videoHeight;
    $('stage').hidden = false;
    status('Отметьте верхушку, затем основание ёлки.');
  } catch (error) {
    stream?.getTracks().forEach(track => track.stop());
    stream = undefined;
    status(`Камера: ${error.message}`);
  }
  controls();
};

function reset() {
  marks = [];
  dots = [];
  redraw();
  controls();
  $('progress').value = 0;
  status('Отметьте верхушку, затем основание ёлки.');
}

$('reset').onclick = reset;
overlay.onclick = event => {
  if (active || !stream) return;
  if (marks.length === 2) reset();
  if (!marks.length) dots = [];
  const rect = overlay.getBoundingClientRect();
  marks.push([Math.min(overlay.width - 1, (event.clientX - rect.left) * overlay.width / rect.width),
              Math.min(overlay.height - 1, (event.clientY - rect.top) * overlay.height / rect.height)]);
  status(marks.length === 1 ? 'Отметьте основание ёлки.' : 'Можно сканировать. Оставьте камеру неподвижной.');
  redraw();
  controls();
};

async function frame(pattern, level, delay) {
  if (stopped || document.hidden) throw new Error('Съёмка остановлена.');
  await request('/frame', {...pattern, level});
  await sleep(delay);
  if (stopped || document.hidden) throw new Error('Съёмка остановлена.');
  if (video.videoWidth !== sample.width || video.videoHeight !== sample.height || video.readyState < 2) {
    throw new Error('Потерян кадр камеры. Перезагрузите страницу и включите камеру снова.');
  }
  // Wait for a fresh camera frame, since drawImage can otherwise reuse the previous one.
  if ('requestVideoFrameCallback' in video) {
    await new Promise((resolve, reject) => {
      const handle = video.requestVideoFrameCallback(() => {
        clearTimeout(timer);
        resolve();
      });
      const timer = setTimeout(() => {
        video.cancelVideoFrameCallback(handle);
        reject(new Error('Камера перестала отдавать кадры.'));
      }, 1200);
    });
  }
  pixels.drawImage(video, 0, 0);
  return pixels.getImageData(0, 0, sample.width, sample.height).data;
}

function detect(dark, lit, width, height) {
  const score = i => {
    const green = lit[i + 1] - dark[i + 1];
    const other = Math.max(0, lit[i] - dark[i], lit[i + 2] - dark[i + 2]);
    return Math.max(0, green - 0.6 * other);
  };
  let peak = 0;
  let bestX = 0;
  let bestY = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = (y * width + x) * 4;
      const center = score(i);
      if (center < 14 || center * 4 < peak) continue;
      const weighted = center * 2 + score(i + 4) + score(i + 4 * width);
      if (weighted > peak) {
        peak = weighted;
        bestX = x;
        bestY = y;
      }
    }
  }
  if (peak < 64) return;
  let mass = 0;
  let sumX = 0;
  let sumY = 0;
  const threshold = Math.max(10, peak * 0.10);
  for (let y = Math.max(0, bestY - 5); y <= Math.min(height - 1, bestY + 5); y++) {
    for (let x = Math.max(0, bestX - 5); x <= Math.min(width - 1, bestX + 5); x++) {
      const weight = Math.max(0, score((y * width + x) * 4) - threshold);
      mass += weight;
      sumX += x * weight;
      sumY += y * weight;
    }
  }
  if (mass > 20) return [Math.round(sumX / mass * 10) / 10, Math.round(sumY / mass * 10) / 10];
}

async function scanMasks(level, delay) {
  const indexBits = Math.max(1, Math.ceil(Math.log2(info.count)));
  const checkBits = 4;
  const total = 1 + 2 * (indexBits + checkBits);
  let captured = 0;
  function progress(label) {
    $('progress').value = ++captured / total;
    status(`${label} · кадр ${captured} из ${total}`);
  }
  const dark = await frame({index: -1}, level, delay);
  progress('Фон');
  const decoded = new PatternDecoder(dark, sample.width, sample.height, info.count, 1);
  const verification = new PatternDecoder(dark, sample.width, sample.height, info.count, 0);
  for (const [decoder, bits, verify, label] of [
    [decoded, indexBits, false, 'Зелёные маски'],
    [verification, checkBits, true, 'Красная проверка'],
  ]) {
    for (let bit = 0; bit < bits; bit++) {
      const normal = await frame({bit, inverted: false, verify}, level, delay);
      progress(label);
      const inverted = await frame({bit, inverted: true, verify}, level, delay);
      progress(label);
      decoder.add(bit, normal, inverted);
    }
  }
  return decoded.candidates(verification);
}

async function scanSingle(level, delay) {
  const candidates = Array.from({length: info.count}, () => []);
  for (let index = 0; index < info.count; index++) {
    const dark = await frame({index: -1}, level, delay);
    const lit = await frame({index}, level, delay);
    const point = detect(dark, lit, sample.width, sample.height);
    if (point) {
      const [x, y] = point;
      candidates[index].push({x, y, quality: 75});
      dots.push(point);
    }
    redraw();
    $('progress').value = (index + 1) / info.count;
    status(`Проверено ${index + 1} из ${info.count} · найдено ${dots.length}`);
  }
  return candidates;
}

$('test').onclick = async () => {
  active = true;
  stopped = false;
  controls();
  try {
    await request('/frame', {index: -2});
    status('Гирлянда должна загореться зелёным и вернуться к обычному эффекту через две секунды.');
    await sleep(2200);
  } catch (error) {
    status(error.message);
  } finally {
    active = false;
    controls();
  }
};

$('stop').onclick = () => { stopped = true; };
document.addEventListener('visibilitychange', () => { if (document.hidden && active) stopped = true; });
window.addEventListener('elka-camera-pause', () => {
  if (!stream) return;
  stopped = true;
  stream.getTracks().forEach(track => track.stop());
  stream = undefined;
  video.srcObject = null;
  $('stage').hidden = true;
  reset();
  status('Включите камеру, чтобы снять следующий ракурс.');
});

$('start').onclick = async () => {
  const level = $('level').valueAsNumber;
  const delay = $('delay').valueAsNumber;
  if (!$('level').checkValidity() || !$('delay').checkValidity() || !Number.isInteger(level) || !Number.isFinite(delay)) {
    status('Проверьте яркость и паузу.');
    return;
  }
  if (Math.hypot(marks[0][0] - marks[1][0], marks[0][1] - marks[1][1]) < 10) {
    status('Отметьте верхушку и основание в разных точках кадра.');
    return;
  }
  const mode = $('mode').value;
  dots = [];
  $('progress').value = 0;
  active = true;
  stopped = false;
  controls();
  try {
    status('Начинаю съёмку. Держите камеру неподвижно и оставьте вкладку открытой.');
    let photo;
    if (info.calibration) {
      pixels.drawImage(video, 0, 0);
      photo = sample.toDataURL('image/jpeg', 0.70);
    }
    const candidates = mode === 'binary' ? await scanMasks(level, delay) : await scanSingle(level, delay);
    if (stopped || document.hidden) throw new Error('Съёмка остановлена.');
    const points = selectNearby(candidates, marks[0], marks[1], info.step_over_height);
    dots = Object.values(points);
    redraw();
    const found = dots.length;
    if (found < 12) {
      throw new Error('Найдено меньше 12 LED. Проверьте кадр, увеличьте паузу или попробуйте режим «По одному LED».');
    }
    const result = await request('/view', {
      size: [sample.width, sample.height], top: marks[0], base: marks[1], points, method: mode, photo,
    });
    info.views++;
    showInfo();
    if (photo) showPhoto(photo);
    status(`Сохранено ${found} LED в ${result.file}. Переставьте камеру и заново отметьте верхушку и основание.`);
  } catch (error) {
    status(error.message);
  } finally {
    marks = [];
    active = false;
    controls();
  }
};

function showInfo() {
  $('device').textContent = `${info.name} · ${info.count} LED · сохранено ракурсов: ${info.views}${info.connected === false ? ' · WLED недоступен' : ''}`;
}

function showPhoto(photo) {
  const image = $('last-photo');
  image.hidden = !photo;
  if (photo) image.src = photo;
  else image.removeAttribute('src');
}

async function refreshInfo() {
  info = await request('/info');
  showInfo();
  if (info.calibration) {
    $('music-link').hidden = true;
    $('calibration').hidden = false;
    $('tree-height').value = info.tree_height_cm;
    $('max-spacing').value = info.max_led_spacing_cm;
    $('interpolate').checked = info.interpolate;
    showPhoto(info.last_photo);
  }
  controls();
}

async function calibrationAction(path, input, pending, message) {
  if (active) return;
  active = calibrationBusy = true;
  controls();
  status(pending);
  try {
    const result = await request(path, input, 120000);
    await refreshInfo();
    status(message(result));
  } catch (error) {
    status(error.message);
  } finally {
    active = calibrationBusy = false;
    controls();
  }
}

$('build-map').onclick = () => {
  if (!$('tree-height').checkValidity() || !$('max-spacing').checkValidity()) {
    status('Укажите высоту ёлки и максимальный шаг LED.');
    return;
  }
  calibrationAction('/calibration/build', {height: $('tree-height').valueAsNumber,
    spacing: $('max-spacing').valueAsNumber, interpolate: $('interpolate').checked}, 'Собираю 3D-карту…',
  result => `Карта обновлена · ${result.measured} измерено · ${result.interpolated} рассчитано · ${result.total} LED на карте.`);
};
$('clear-calibration').onclick = () => {
  if (confirm('Сбросить ракурсы и текущую калибровку? Копия сохранится в приложении.')) {
    reset();
    calibrationAction('/calibration/reset', {}, 'Сохраняю резервную копию…',
      () => 'Калибровка сброшена. Можно начать съёмку заново.');
  }
};
$('restore-calibration').onclick = () => {
  if (confirm('Восстановить предыдущую калибровку? Текущие ракурсы будут сохранены в архив.')) {
    reset();
    calibrationAction('/calibration/restore', {}, 'Восстанавливаю калибровку…',
      () => 'Предыдущая калибровка восстановлена.');
  }
};
$('connect-device').onclick = () => refreshInfo().then(() => status(info.connected ? 'WLED подключён.' : 'WLED недоступен.')).catch(error => status(error.message));

refreshInfo().then(() => {
  if (!stream) status(info.connected === false ? 'WLED недоступен. Можно открыть сохранённую карту.' : 'Включите камеру, чтобы начать.');
}).catch(error => status(error.message));
