const clamp = value => Math.max(0, Math.min(1, value));
const TURN = 2 * Math.PI;

export function renderMusicFire(points, audio, time, brightness, frame) {
  const bass = clamp(audio.low);
  const middle = clamp(audio.mid);
  const treble = clamp(audio.high);
  const volume = 0.65 * Math.max(bass, middle, treble) + 0.35 * (bass + middle + treble) / 3;
  const beat = clamp(audio.beatStrength) * Math.exp(-Math.max(0, audio.beatAge) / 0.29);
  const height = 0.12 + 0.97 * Math.pow(volume, 0.78);
  const fuel = clamp(0.035 + 1.05 * Math.sqrt(volume));
  // Both harmonics travel up, and the beat-driven phase speeds them up without a jump.
  const phase = TURN * (0.85 * time + audio.stripeTurns);

  for (const point of points) {
    const y = clamp(point.y);
    const angle = point.linePosition === undefined ? point.angle : 0;
    const tongue = 0.55 + 0.25 * Math.sin(3 * angle - 5 * y + phase)
                        + 0.20 * Math.sin(7 * angle + 8 * y - 2 * phase);
    const top = height * (0.80 + 0.28 * tongue);
    const edge = clamp(0.5 + (top - y) / 0.16);
    const body = 0.5 + 0.5 * Math.sin(12 * y + 2 * angle - phase);
    const detail = 0.5 + 0.5 * Math.sin(23 * y + 5 * angle - 2 * phase + 0.8);
    const heat = fuel * edge * (0.43 + 0.39 * body + 0.18 * detail);
    const gold = clamp(bass * (0.68 + 0.25 * body) + 0.27 * beat + 0.08 * (1 - y));

    const offset = point.index * 3;
    const intensity = brightness * heat;
    frame[offset] = Math.round((231 + 24 * gold) * intensity);
    frame[offset + 1] = Math.round((13 + 216 * gold) * intensity);
    frame[offset + 2] = Math.round(12 * gold * intensity);
  }
  return frame;
}
