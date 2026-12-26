const BACKGROUND = [5, 10, 29];
const FLARE_RGB = [128, 211, 226];
const TRAIL_RGB = [71, 93, 182];
const TRAIL_DELAY = 0.11;
const clamp = value => Math.max(0, Math.min(1, value));

function envelope(age) {
  if (age < 0 || age >= 0.76) return 0;
  return (0.72 + 0.28 * clamp(age / 0.045)) * clamp((0.76 - age) / 0.24);
}

function flareShape(height, head) {
  const distance = height - head;
  const width = distance >= 0 ? 0.075 : 0.16;
  const relative = distance / width;
  return Math.exp(-relative * relative);
}

function angularLobe(angle) {
  const spread = 0.5 + 0.5 * Math.cos(angle);
  return 0.14 + 0.86 * spread ** 4;
}

export function renderBlueFlares(points, audio, time, brightness, frame) {
  const age = audio.beatAge;
  const strength = clamp(0.17 + 0.83 * audio.beatStrength);
  const lead = envelope(age) * strength;
  const trail = envelope(age - TRAIL_DELAY) * strength * 0.68;
  const active = lead > 0 || trail > 0;
  const beatTime = active ? time - age : 0;
  const bearing = 2.3 * beatTime + 0.7 * Math.sin(2 * beatTime);
  const head = 0.055 + 1.7 * age;
  const trailHead = head - 1.7 * TRAIL_DELAY;

  for (const {index, y, angle, linePosition} of points) {
    const linear = linePosition !== undefined;
    const height = linear ? linePosition : y;
    let front = 0;
    let behind = 0;
    if (active) {
      front = lead * flareShape(height, head);
      behind = trail * flareShape(height, trailHead);
      if (!linear) {
        front *= angularLobe(angle - bearing - 0.95 * height);
        behind *= angularLobe(angle - bearing + 2.45 + 0.60 * height);
      }
    }
    for (let channel = 0; channel < 3; channel++) {
      const color = Math.min(255, BACKGROUND[channel] + front * FLARE_RGB[channel] + behind * TRAIL_RGB[channel]);
      frame[index * 3 + channel] = Math.round(color * brightness);
    }
  }
  return frame;
}
