import {renderBlueFlares} from './blue-flares.js';
import {renderRedRain} from './red-rain.js';
import {renderMusicFire} from './music-fire.js';

const CUTS = [35, 105, 240, 620, 1600, 4000, 9000];
const PALETTE = [
  [255, 35, 80], [255, 133, 16], [230, 225, 28],
  [12, 229, 131], [29, 162, 255], [164, 52, 255],
];
const STRIPE_COLORS = [
  [255, 0, 0], [255, 140, 0], [255, 230, 0],
  [0, 255, 0], [0, 60, 255], [170, 0, 255],
];
const STRIPE_PERIOD = 6;
const STRIPE_RELEASE = 0.24;
const WAVE_BACKGROUND = [15, 10, 30];
const FREQUENCY_WAVES = [
  {band: 'low', color: [255, 36, 68], height: 0.30, phase: 0},
  {band: 'mid', color: [26, 244, 134], height: 0.47, phase: 0.70},
  {band: 'high', color: [67, 117, 255], height: 0.64, phase: 1.40},
];
const clamp = value => Math.max(0, Math.min(1, value));

export class MusicLevels {
  constructor(sampleRate, fftSize) {
    this.ranges = CUTS.slice(0, -1).map((lo, i) => [
      Math.max(1, Math.ceil(lo * fftSize / sampleRate)),
      Math.min(fftSize / 2, Math.ceil(CUTS[i + 1] * fftSize / sampleRate)),
    ]);
    this.levels = new Float32Array(PALETTE.length);
    this.bassAverage = 0;
    this.lastBass = 0;
    this.lastBeat = -Infinity;
    this.beatStrength = 0;
    this.stripeTurns = 0;
    this.stripeBoost = 0;
    this.previousTime = undefined;
  }

  update(spectrum, time, sensitivity) {
    const dt = this.previousTime === undefined ? 0.04 : Math.min(0.25, Math.max(0.001, time - this.previousTime));
    this.previousTime = time;
    const boostRemaining = Math.exp(-dt / STRIPE_RELEASE);
    this.stripeTurns = (this.stripeTurns + dt / STRIPE_PERIOD + this.stripeBoost * STRIPE_RELEASE * (1 - boostRemaining)) % 1;
    this.stripeBoost *= boostRemaining;
    let bass = 0;
    for (const [i, [start, end]] of this.ranges.entries()) {
      let power = 0;
      let maxPower = 0;
      for (let bin = start; bin < end; bin++) {
        const sample = Number.isFinite(spectrum[bin]) ? 10 ** (spectrum[bin] / 10) : 0;
        power += sample;
        maxPower = Math.max(maxPower, sample);
      }
      const levelDb = 10 * Math.log10(Math.max(1e-12, 0.75 * power / Math.max(1, end - start) + 0.25 * maxPower));
      const level = clamp((levelDb + 72) * sensitivity / 47);
      const smoothing = 1 - Math.exp(-dt / (level > this.levels[i] ? 0.045 : 0.20));
      this.levels[i] += (level - this.levels[i]) * smoothing;
      if (i < 2) bass = Math.max(bass, level);
    }
    if (bass > 0.18 && bass > this.bassAverage + 0.075 && bass > this.lastBass + 0.025 && time - this.lastBeat > 0.18) {
      this.lastBeat = time;
      this.beatStrength = bass;
      this.stripeBoost = Math.max(this.stripeBoost, 0.38 + 0.72 * bass);
    }
    this.lastBass = bass;
    this.bassAverage += (bass - this.bassAverage) * (1 - Math.exp(-dt / 0.42));
    return {
      bands: this.levels,
      low: Math.max(this.levels[0], this.levels[1]),
      mid: Math.max(this.levels[2], this.levels[3]),
      high: Math.max(this.levels[4], this.levels[5]),
      beatAge: time - this.lastBeat,
      beatStrength: this.beatStrength,
      stripeTurns: this.stripeTurns,
    };
  }
}

export function prepareMap(map) {
  if (map.version !== 1 || map.units !== 'tree_height' || !Number.isInteger(map.count) ||
      map.count < 1 || map.count > 65536 || !Array.isArray(map.points) || !map.points.length) {
    throw new Error('Повреждённая или пустая карта LED.');
  }
  const indices = new Set();
  return map.points.map(({index, xyz}) => {
    if (!Number.isInteger(index) || index < 0 || index >= map.count || indices.has(index) ||
        !Array.isArray(xyz) || xyz.length !== 3 || !xyz.every(Number.isFinite)) {
      throw new Error('Повреждённые координаты карты LED.');
    }
    indices.add(index);
    const [x, y, z] = xyz;
    const angle = Math.atan2(x, z);
    const sector = Math.min(PALETTE.length - 1, Math.floor((angle / (2 * Math.PI) + 0.5) * PALETTE.length));
    return {index, y, angle, sector};
  });
}

export function prepareStrip(count) {
  if (!Number.isInteger(count) || count < 1 || count > 65536) {
    throw new Error('Некорректное число LED на ленте.');
  }
  return Array.from({length: count}, (_, index) => {
    const position = (index + 0.5) / count;
    const band = position * PALETTE.length;
    return {index, y: position, angle: 2 * Math.PI * position,
            sector: Math.floor(band), bandPosition: band % 1, linePosition: position};
  });
}

function renderWaveEqualizer(points, audio, time, brightness, frame) {
  for (const {index, y, angle, linePosition} of points) {
    const isStrip = linePosition !== undefined;
    const phase = (isStrip ? 2 * Math.PI * linePosition : 3 * angle) - 1.2 * time;
    const color = WAVE_BACKGROUND.slice();
    for (const wave of FREQUENCY_WAVES) {
      const level = audio[wave.band];
      const swell = Math.sin(phase + wave.phase);
      const crest = wave.height + level * 0.18 + (0.11 + 0.10 * level) * swell;
      const shape = isStrip ? ((1 + swell) / 2) ** 2 : Math.exp(-((y - crest) ** 2) / 0.012);
      const light = shape * Math.sqrt(level);
      for (let channel = 0; channel < 3; channel++) {
        color[channel] += (255 - color[channel]) * (wave.color[channel] / 255) * light;
      }
    }
    for (let channel = 0; channel < 3; channel++) {
      frame[index * 3 + channel] = Math.round(color[channel] * brightness);
    }
  }
  return frame;
}

function renderBeatStripes(points, audio, brightness, frame) {
  const count = STRIPE_COLORS.length;
  const accent = 0.78 + 0.22 * audio.beatStrength * Math.exp(-audio.beatAge / 0.16);
  for (const {index, angle} of points) {
    const position = (angle / (2 * Math.PI) - audio.stripeTurns) * count - 0.5;
    const left = Math.floor(position);
    const fraction = clamp((position - left - 0.31) / 0.38);
    const blend = fraction * fraction * (3 - 2 * fraction);
    const stripe = (left % count + count) % count;
    const a = STRIPE_COLORS[stripe];
    const b = STRIPE_COLORS[(stripe + 1) % count];
    for (let channel = 0; channel < 3; channel++) {
      const color = a[channel] + (b[channel] - a[channel]) * blend;
      frame[index * 3 + channel] = Math.round(color * brightness * accent);
    }
  }
  return frame;
}

export function renderMusic(mode, points, audio, time, brightness, frame) {
  if (mode === 'blue-flares') return renderBlueFlares(points, audio, time, brightness, frame);
  if (mode === 'red-rain') return renderRedRain(points, audio, time, brightness, frame);
  if (mode === 'music-fire') return renderMusicFire(points, audio, time, brightness, frame);
  if (mode === 'beat-stripes') return renderBeatStripes(points, audio, brightness, frame);
  if (mode === 'vu') return renderWaveEqualizer(points, audio, time, brightness, frame);
  const ringHeight = 0.08 + 1.4 * audio.beatAge;
  const ringStrength = audio.beatStrength * clamp(1 - audio.beatAge / 0.8);
  for (const {index, y, angle, sector, bandPosition = y} of points) {
    let color;
    let intensity;
    if (mode === 'spectrum') {
      const height = 0.08 + 0.91 * audio.bands[sector];
      intensity = clamp((height - bandPosition) / 0.12 + 0.24) * Math.sqrt(audio.bands[sector]);
      color = PALETTE[sector];
    } else if (mode === 'sparks') {
      const sample = Math.sin(index * 127.1 + Math.floor(time * 10) * 311.7) * 43758.5453;
      const random = sample - Math.floor(sample);
      const spark = random < 0.45 * audio.high ? audio.high : 0;
      intensity = Math.max(spark, 0.22 * audio.low, 0.15 * audio.mid);
      color = spark ? [255, 226, 172] : [139, 34, 255];
    } else {
      const ring = ringStrength * Math.exp(-Math.pow((y - ringHeight) / 0.093, 2));
      const base = (0.25 * audio.low + 0.32 * audio.mid) * (0.78 + 0.22 * Math.cos(angle - time));
      intensity = Math.max(base, ring);
      const warm = clamp(ring * 1.4);
      color = [20 + 235 * warm, 145 + 50 * warm, 255 - 190 * warm];
    }
    const offset = index * 3;
    for (let channel = 0; channel < 3; channel++) {
      frame[offset + channel] = Math.round(color[channel] * clamp(brightness * intensity));
    }
  }
  return frame;
}
