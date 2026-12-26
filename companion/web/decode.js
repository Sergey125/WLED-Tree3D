function colorSignal(data, offset, channel) {
  return 3 * data[offset + channel] - data[offset] - data[offset + 1] - data[offset + 2];
}

export function ledChecksum(index) {
  return (index ^ (index >> 4) ^ (index >> 8) ^ (index >> 12)) & 15;
}

export class PatternDecoder {
  constructor(dark, width, height, count, channel) {
    this.dark = dark;
    this.width = width;
    this.height = height;
    this.count = count;
    this.channel = channel;
    this.codes = new Uint16Array(width * height);
    this.weakest = new Uint8Array(width * height).fill(255);
    this.strongest = new Uint8Array(width * height);
  }

  add(bit, normal, inverted) {
    const mask = 1 << bit;
    for (let pixel = 0, offset = 0; pixel < this.codes.length; pixel++, offset += 4) {
      const a = colorSignal(normal, offset, this.channel);
      const b = colorSignal(inverted, offset, this.channel);
      if (a > b) this.codes[pixel] |= mask;
      const rise = Math.max(a, b) - colorSignal(this.dark, offset, this.channel);
      const strength = Math.max(0, Math.min(255, Math.abs(a - b), 1.4 * rise));
      if (strength < this.weakest[pixel]) this.weakest[pixel] = strength;
      if (strength > this.strongest[pixel]) this.strongest[pixel] = strength;
    }
  }

  candidates(verification) {
    const {width, height, count, codes, weakest, strongest} = this;
    const output = Array.from({length: count}, () => []);
    const valid = new Uint8Array(codes.length);
    const queue = new Int32Array(codes.length);
    for (let i = 0; i < valid.length; i++) {
      if (codes[i] < count && strongest[i] >= 32 && weakest[i] >= Math.max(16, 0.24 * strongest[i])) {
        valid[i] = 1;
      }
    }

    for (let start = 0; start < valid.length; start++) {
      if (!valid[start]) continue;
      const index = codes[start];
      let size = 0;
      let mass = 0;
      let sumX = 0;
      let sumY = 0;
      let peak = 0;
      let confirmed = 0;
      let contradicted = 0;
      const checksum = ledChecksum(index);
      function enqueue(i) {
        if (valid[i] && codes[i] === index) {
          valid[i] = 0;
          queue[size++] = i;
        }
      }
      enqueue(start);
      for (let head = 0; head < size; head++) {
        const i = queue[head];
        const x = i % width;
        const y = (i - x) / width;
        const weight = weakest[i];
        mass += weight;
        sumX += x * weight;
        sumY += y * weight;
        peak = Math.max(peak, weight);
        const redPeak = verification.strongest[i];
        const redWeakest = verification.weakest[i];
        if (redPeak >= 24 && redWeakest >= Math.max(12, 0.23 * redPeak)) {
          if (verification.codes[i] === checksum) confirmed += weight;
          else contradicted += weight;
        }
        if (x > 0) enqueue(i - 1);
        if (x + 1 < width) enqueue(i + 1);
        if (y > 0) enqueue(i - width);
        if (y + 1 < height) enqueue(i + width);
      }
      if (size >= 2 && size <= codes.length * 0.002 && confirmed >= 0.15 * mass && confirmed > contradicted) {
        output[index].push({x: sumX / mass, y: sumY / mass, quality: peak + Math.min(size, 24)});
      }
    }
    return output.map(blobs => blobs.sort((a, b) => b.quality - a.quality).slice(0, 5));
  }
}

export function selectNearby(candidates, top, base, stepOverHeight) {
  const upX = top[0] - base[0];
  const upY = top[1] - base[1];
  const height = Math.hypot(upX, upY);
  const step = Math.max(8, height * stepOverHeight);
  const nodes = [];
  let best;
  for (const [index, points] of candidates.entries()) {
    for (const point of points) {
      const x = point.x - base[0];
      const y = point.y - base[1];
      const vertical = (x * upX + y * upY) / (height * height);
      const horizontal = (-x * upY + y * upX) / (height * height);
      if (vertical < -0.10 || vertical > 1.10 || Math.abs(horizontal) > 0.55) continue;

      const reward = 1 + Math.min(1, point.quality / 130);
      const node = {...point, index, score: reward};
      for (const before of nodes) {
        const gap = index - before.index;
        if (!gap) continue;
        const distance = Math.hypot(point.x - before.x, point.y - before.y);
        const ratio = distance / (step * gap);
        // A wide allowance accounts for perspective. Missing LEDs increase the allowed gap.
        if (ratio > 2.1) continue;
        const score = before.score + reward - 0.75 * ratio ** 2 / Math.sqrt(gap);
        if (score > node.score) {
          node.score = score;
          node.previous = before;
        }
      }
      nodes.push(node);
      if (!best || node.score > best.score) best = node;
    }
  }
  const accepted = {};
  for (let node = best; node; node = node.previous) {
    accepted[node.index] = [Math.round(node.x * 10) / 10, Math.round(node.y * 10) / 10];
  }
  return accepted;
}
