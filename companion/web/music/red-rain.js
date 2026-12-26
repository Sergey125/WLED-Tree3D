const TAU = 2 * Math.PI;
const MAX_RAIN_AGE = 0.65;
const clamp = value => Math.max(0, Math.min(1, value));

export function renderRedRain(points, audio, time, brightness, frame) {
  const {beatAge, beatStrength} = audio;
  const strength = clamp(beatStrength);
  const showRain = strength > 0 && beatAge >= 0 && beatAge < MAX_RAIN_AGE;
  const beat = showRain ? Math.round((time - beatAge) * 24) : 0;
  const spread = beat * 0.61803398875;
  const fallSpeed = 3.15 + 1.25 * strength;
  const white = Math.round(255 * brightness);

  for (const {index, y, angle, linePosition} of points) {
    const linear = linePosition !== undefined;
    const turn = angle / TAU;
    const tailLength = linear ? 0.10 + 0.07 * strength : 0.23 + 0.10 * strength;
    const tipLength = linear ? 0.035 : 0.065;
    let red = 0;
    if (showRain) {
      const drops = linear ? 3 : 5;
      for (let lane = 0; lane < drops; lane++) {
        const speed = fallSpeed + 0.13 * lane;
        const launchDelay = lane * (linear ? 0.075 : 0.022);
        const head = 1.035 - speed * (beatAge - launchDelay);
        const distance = (linear ? linePosition : y) - head;
        if (distance < -tipLength || distance > tailLength) continue;

        const tail = distance < 0 ? clamp(1 + distance / tipLength)
          : 1 - clamp((distance - 0.035) / (tailLength - 0.035));
        let width = 1;
        if (!linear) {
          const delta = turn - spread - lane / drops;
          const around = Math.abs(delta - Math.round(delta));
          const core = 0.027 - 0.014 * clamp(distance / tailLength);
          width = 1 - clamp((around - core) / 0.042);
        }
        red = Math.max(red, tail * width);
      }
    }
    const pale = Math.round(white * (1 - red));
    frame[index * 3] = white;
    frame[index * 3 + 1] = pale;
    frame[index * 3 + 2] = pale;
  }
  return frame;
}
