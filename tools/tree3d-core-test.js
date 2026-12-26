'use strict';

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const htmlPath = path.join(__dirname, '../wled00/data/tree3d.htm');
const docsPath = path.join(__dirname, '../docs/index.html');
const html = fs.readFileSync(htmlPath, 'utf8');
const coreMatch = html.match(/<script id="tree3d-core">([\s\S]*?)<\/script>/);
assert(coreMatch, 'Missing #tree3d-core script block in wled00/data/tree3d.htm');

const core = vm.createContext({
  Math, Number, Array, Object, Map, Set, Int32Array, Uint8Array, Uint16Array, Float32Array,
  ArrayBuffer, DataView, Error, parseInt, btoa, atob
});
vm.runInContext(coreMatch[1] + '\nObject.assign(globalThis, { PatternDecoder, MusicLevels });', core);

// Helper: deterministic PRNG (Mulberry32)
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Helper: build a synthetic 3D spiral Christmas tree and project it into perspective camera views.
function buildSyntheticTree(count, seed = 42) {
  const rand = rng(seed);
  const pts = [];
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const y = 0.06 + 0.88 * t + (rand() - 0.5) * 0.012;
    const r = 0.34 * (1 - 0.84 * t) * (0.92 + 0.16 * rand());
    const ang = t * 7.5 * 2 * Math.PI + (rand() - 0.5) * 0.08;
    pts.push([r * Math.sin(ang), y, r * Math.cos(ang)]);
  }
  return pts;
}

function renderSyntheticView(treePts, angleDeg, opts = {}) {
  const w = 1280, h = 720;
  const H = opts.H || 540;
  const bx = opts.bx || 640, by = opts.by || 640;
  const th = angleDeg * Math.PI / 180;
  const rho = opts.rho || 0.25;
  const elev = opts.elev || 0.45;
  const jitter = opts.jitter || 0.6;
  const rand = rng(Math.round(angleDeg * 100) + 7);
  const points = {};
  for (let i = 0; i < treePts.length; i++) {
    if (opts.dropSet && opts.dropSet.has(i)) continue;
    const [x, y, z] = treePts[i];
    const xc = x * Math.cos(th) - z * Math.sin(th);
    const zc = x * Math.sin(th) + z * Math.cos(th);
    // Simulate occasional occlusion on far back side
    if (opts.occludeBack && zc < -0.22 && rand() < 0.35) continue;
    const s = 1 / (1 - rho * zc);
    const u = s * xc;
    const v = elev + s * (y - elev);
    const px = bx + u * H + (rand() - 0.5) * 2 * jitter;
    const py = by - v * H + (rand() - 0.5) * 2 * jitter;
    points[String(i)] = [Math.round(px * 10) / 10, Math.round(py * 10) / 10];
  }
  // Inject a couple of wild reflection outliers
  if (opts.outliers) {
    points['5'] = [bx + 0.9 * H, by - 0.5 * H];
    points['17'] = [bx - 0.85 * H, by - 0.2 * H];
  }
  return {
    size: [w, h],
    count: treePts.length,
    top: [bx, by - H],
    base: [bx, by],
    points
  };
}

// Compute Procrustes-aligned RMS error (allowing global yaw rotation and optional Z mirror).
function alignedRmsError(truePts, mapPts) {
  let bestRms = Infinity;
  for (const mirror of [1, -1]) {
    for (let deg = 0; deg < 360; deg += 2) {
      const a = deg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
      let sum2 = 0, cnt = 0;
      for (const rec of mapPts) {
        if (rec.interpolated) continue;
        const gt = truePts[rec.index];
        const rx = rec.xyz[0] * ca - (mirror * rec.xyz[2]) * sa;
        const rz = rec.xyz[0] * sa + (mirror * rec.xyz[2]) * ca;
        const dx = rx - gt[0], dy = rec.xyz[1] - gt[1], dz = rz - gt[2];
        sum2 += dx * dx + dy * dy + dz * dz;
        cnt++;
      }
      if (cnt) {
        const rms = Math.sqrt(sum2 / cnt);
        if (rms < bestRms) bestRms = rms;
      }
    }
  }
  return bestRms;
}

describe('Tree3D Core JS', () => {
  it('docs/index.html stays synced with wled00/data/tree3d.htm', () => {
    assert.equal(fs.readFileSync(docsPath, 'utf8'), html);
  });

  it('decodes synthetic binary masks + red checksum frames cleanly', () => {
    const W = 96, H = 96, count = 16;
    const dark = new Uint8Array(W * H * 4);
    const dec = new core.PatternDecoder(dark, W, H, count, 1);
    const ver = new core.PatternDecoder(dark, W, H, count, 0);
    // Place 16 LEDs along a spiral path in the 96x96 frame
    const coords = Array.from({ length: count }, (_, i) => [
      Math.round(48 + Math.sin(i * 0.7) * (24 - i * 1.1)),
      Math.round(82 - i * 4.2)
    ]);
    const paint = (isChk, bit, val) => {
      const img = new Uint8Array(W * H * 4);
      for (let i = 0; i < count; i++) {
        const code = isChk ? core.ledChecksum(i) : i;
        const lit = (((code >> bit) & 1) === val);
        if (!lit) continue;
        const [cx, cy] = coords[i];
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const o = ((cy + dy) * W + (cx + dx)) * 4;
            img[o + (isChk ? 0 : 1)] = 220;
            img[o + 3] = 255;
          }
        }
      }
      return img;
    };
    for (let b = 0; b < 4; b++) dec.add(b, paint(false, b, 1), paint(false, b, 0));
    for (let b = 0; b < 4; b++) ver.add(b, paint(true, b, 1), paint(true, b, 0));
    const cands = dec.candidates(ver);
    const selected = core.selectNearby(cands, [48, 12], [48, 86], 0.18);
    assert(Object.keys(selected).length >= 14, 'Expected >=14 decoded LEDs, got ' + Object.keys(selected).length);
    for (const [k, [x, y]] of Object.entries(selected)) {
      const [ex, ey] = coords[Number(k)];
      assert(Math.hypot(x - ex, y - ey) <= 1.5);
    }
  });

  it('reconstructs a 4-view perspective 3D tree with outliers and gaps', () => {
    const N = 120;
    const truePts = buildSyntheticTree(N, 101);
    const dropGap = new Set([40, 41]);
    const views = [
      renderSyntheticView(truePts, 0, { rho: 0.26, elev: 0.44, jitter: 0.7, outliers: true, dropSet: dropGap }),
      renderSyntheticView(truePts, 82, { rho: 0.24, elev: 0.47, jitter: 0.7, occludeBack: true, dropSet: dropGap }),
      renderSyntheticView(truePts, 174, { rho: 0.27, elev: 0.46, jitter: 0.7, occludeBack: true, dropSet: dropGap }),
      renderSyntheticView(truePts, 266, { rho: 0.25, elev: 0.45, jitter: 0.7, occludeBack: true, dropSet: dropGap })
    ];
    const map = core.reconstructViews(views, { treeHeightCm: 180, maxSpacingCm: 24, interpolate: true });
    assert.equal(map.version, 1);
    assert.equal(map.units, 'tree_height');
    assert.equal(map.count, N);
    assert.equal(map.views_count, 4);
    assert(map.median_error_px < 3.0, 'Median reprojection error too high: ' + map.median_error_px);
    const measured = map.points.filter(p => !p.interpolated);
    assert(measured.length >= 100, 'Expected >=100 measured LEDs, got ' + measured.length);
    assert(map.points.some(p => p.index === 40 && p.interpolated), 'Expected gap LED 40 interpolated');
    const rms = alignedRmsError(truePts, map.points);
    assert(rms < 0.025, '3D RMS reconstruction error too high: ' + rms.toFixed(4));
  });

  it('reconstructs a 2-view perspective 3D tree accurately', () => {
    const N = 100;
    const truePts = buildSyntheticTree(N, 202);
    const views = [
      renderSyntheticView(truePts, 0, { rho: 0.28, elev: 0.45, jitter: 0.4 }),
      renderSyntheticView(truePts, 85, { rho: 0.28, elev: 0.45, jitter: 0.4 })
    ];
    const map = core.reconstructViews(views, { treeHeightCm: 180, maxSpacingCm: 25, interpolate: true });
    assert.equal(map.views_count, 2);
    assert(map.points.length >= 85);
    const rms = alignedRmsError(truePts, map.points);
    assert(rms < 0.045, '2-view 3D RMS error too high: ' + rms.toFixed(4));
  });

  it('encodes TR3D binary matching firmware FileHeader + Point layout', () => {
    const map = {
      version: 1, units: 'tree_height', count: 3, tree_height_cm: 195,
      views_count: 4, median_error_px: 1.25,
      points: [
        { index: 0, xyz: [0.1234, 0.5, -0.25], views: 3 },
        { index: 1, xyz: [0.0, 0.75, 0.1], views: 0, interpolated: true }
      ]
    };
    const bin = core.encodeTR3D(map);
    assert.equal(bin.byteLength, 20 + 3 * 8);
    const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
    assert.equal(dv.getUint32(0, true), 0x44335254); // "TR3D"
    assert.equal(dv.getUint16(4, true), 1);
    assert.equal(dv.getUint16(6, true), 3);
    assert.equal(dv.getUint16(8, true), 1);  // mapped
    assert.equal(dv.getUint16(10, true), 1); // interpolated
    assert.equal(dv.getUint16(12, true), 195);
    assert.equal(dv.getUint16(14, true), 125);
    assert.equal(dv.getUint8(16), 4);
    // Point 0
    assert.equal(dv.getInt16(20, true), 1234);
    assert.equal(dv.getInt16(22, true), 5000);
    assert.equal(dv.getInt16(24, true), -2500);
    assert.equal(dv.getUint8(26), 1);
    assert.equal(dv.getUint8(27), 3);
    // Point 1 (interpolated)
    assert.equal(dv.getUint8(28 + 6), 3);
    assert.equal(dv.getUint8(28 + 7), 0);
    // Point 2 (unmapped)
    assert.equal(dv.getUint8(36 + 6), 0);
  });

  it('renders all 8 live music modes with non-zero RGB output', () => {
    const levels = new core.MusicLevels(48000, 2048);
    const spec = new Float32Array(1024).fill(-30);
    const audio = levels.update(spec, 1.0, 1.4);
    assert(audio.low > 0.3 && audio.mid > 0.3 && audio.high > 0.3);
    const pts = Array.from({ length: 60 }, (_, i) => ({
      index: i, y: (i + 0.5) / 60, angle: (i / 10) * Math.PI, sector: i % 6
    }));
    const modes = ['rings', 'spectrum', 'sparks', 'vu', 'beat-stripes', 'blue-flares', 'red-rain', 'music-fire'];
    for (const mode of modes) {
      const frame = new Uint8Array(60 * 3);
      core.renderMusic(mode, pts, audio, 1.25, 0.9, frame);
      let sum = 0;
      for (const v of frame) sum += v;
      assert(sum > 0, 'Music mode produced dark frame: ' + mode);
    }
  });

  it('detects optical blue sync flashes in noisy Zero-HTTPS video timeline', () => {
    const slotSec = 0.26, totalSlots = 32; // 9 index bits + 4 check bits
    const expectedSpan = (totalSlots - 3) * slotSec; // 7.54s
    const startAt = 1.85;
    const samples = [];
    for (let t = 0; t < 12.0; t += 0.05) {
      const inStart = Math.abs(t - startAt) < 0.13;
      const inEnd = Math.abs(t - (startAt + expectedSpan)) < 0.13;
      const blue = (inStart || inEnd) ? (48 + Math.sin(t * 20) * 3) : (4 + (Math.sin(t * 17) + 1) * 1.5);
      samples.push({ t, blue });
    }
    const sync = core.findBlueSyncPair(samples, expectedSpan);
    assert(sync, 'Failed to locate blue sync flash pair');
    assert(Math.abs(sync.tStart - startAt) < 0.04, 'tStart off: ' + sync.tStart);
    assert(Math.abs(sync.tEnd - (startAt + expectedSpan)) < 0.04, 'tEnd off: ' + sync.tEnd);
  });

  it('encodes valid single-frame and animated GIF89a verified by omggif GifReader', () => {
    const omggifSrc = fs.readFileSync(path.join(__dirname, '..', 'wled00', 'data', 'pixelforge', 'omggif.js'), 'utf8');
    const gctx = vm.createContext({ module: { exports: {} }, exports: {}, Uint8Array, Array, Math, Error });
    vm.runInContext(omggifSrc, gctx);
    const GifReader = gctx.GifReader || gctx.module.exports.GifReader;
    assert(typeof GifReader === 'function', 'GifReader not loaded from omggif.js');

    const W = 24, H = 16;
    const f1 = new Uint8Array(W * H * 3);
    const f2 = new Uint8Array(W * H * 3);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const o = (y * W + x) * 3;
        if ((x + y) % 5 === 0) { f1[o] = 255; f1[o + 1] = 40; f1[o + 2] = 10; }
        else if (x === y) { f1[o] = 20; f1[o + 1] = 220; f1[o + 2] = 80; }
        if (y === 0 || y === H - 1) { f2[o] = 40; f2[o + 1] = 120; f2[o + 2] = 255; }
        else if ((x * 3 + y) % 7 === 0) { f2[o] = 255; f2[o + 1] = 215; f2[o + 2] = 0; }
      }
    }
    const gif = core.encodeTreeGif([f1, f2], W, H, 25);
    assert(gif instanceof Uint8Array && gif.length > 64);
    const rd = new GifReader(gif);
    assert.strictEqual(rd.width, W);
    assert.strictEqual(rd.height, H);
    assert.strictEqual(rd.numFrames(), 2);

    const out = new Uint8Array(W * H * 4);
    [f1, f2].forEach((src, fi) => {
      out.fill(0);
      rd.decodeAndBlitFrameRGBA(fi, out);
      for (let i = 0; i < W * H; i++) {
        assert.strictEqual(out[i * 4], src[i * 3], `Frame ${fi} px ${i} R`);
        assert.strictEqual(out[i * 4 + 1], src[i * 3 + 1], `Frame ${fi} px ${i} G`);
        assert.strictEqual(out[i * 4 + 2], src[i * 3 + 2], `Frame ${fi} px ${i} B`);
      }
    });
  });

  it('decodes color-agnostic white/swapped-RGB masks, auto top/base, white sync, base64url, and front rotation', () => {
    const W = 200, H = 300, count = 40, bits = 6;
    const dark = new Uint8Array(W * H * 4);
    for (let i = 0; i < dark.length; i += 4) { dark[i] = 18; dark[i + 1] = 16; dark[i + 2] = 14; dark[i + 3] = 255; }
    const truth = [];
    for (let i = 0; i < count; i++) {
      const y = 30 + (H - 60) * (i / (count - 1));
      const x = W / 2 + Math.sin(i * 0.7) * (20 + 45 * (i / (count - 1)));
      truth.push([x, y]);
    }
    const paint = (maskFn, rgb) => {
      const fr = new Uint8Array(dark);
      for (let i = 0; i < count; i++) {
        if (!maskFn(i)) continue;
        const cx = Math.round(truth[i][0]), cy = Math.round(truth[i][1]);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const o = ((cy + dy) * W + (cx + dx)) * 4;
          fr[o] = rgb[0]; fr[o + 1] = rgb[1]; fr[o + 2] = rgb[2];
        }
      }
      return fr;
    };
    const dec = new core.PatternDecoder(dark, W, H, count, -1);
    const ver = new core.PatternDecoder(dark, W, H, count, -1);
    // Test with pure white AND swapped-red masks — color-agnostic decoder handles both!
    for (let b = 0; b < bits; b++) {
      dec.add(b, paint(i => ((i >> b) & 1) === 1, [240, 240, 240]), paint(i => ((i >> b) & 1) === 0, [240, 240, 240]));
    }
    for (let c = 0; c < 4; c++) {
      ver.add(c, paint(i => ((core.ledChecksum(i) >> c) & 1) === 1, [240, 30, 30]), paint(i => ((core.ledChecksum(i) >> c) & 1) === 0, [240, 30, 30]));
    }
    const cands = dec.candidates(ver);
    const [top, base] = core.autoTopBase(cands, W, H);
    assert(top[1] < 50 && base[1] > 250 && Math.abs(top[0] - W / 2) < 25, `Bad autoTopBase: ${top} / ${base}`);
    const pts = core.selectNearby(cands, top, base, 0.25);
    assert(Object.keys(pts).length >= 36, 'Expected >=36 decoded LEDs, got ' + Object.keys(pts).length);

    // Test white beacon v2 sync detection (+ 2 color-probe slots before end pulse)
    const slotSec = 0.22, nMasks = 2 * (bits + 4);
    const samples = [];
    for (let t = 0; t < 9.0; t += 0.04) {
      const slot = Math.floor((t - 0.5) / slotSec);
      let score = 2;
      if (slot === 3 || slot === 4 || slot === 6 + nMasks + 3) score = 95;
      else if (slot >= 6 && slot < 6 + nMasks + 2) score = 38;
      samples.push({ t, score });
    }
    const sync = core.findWhiteSyncPair(samples, slotSec, bits);
    assert(sync && sync.proto === 2, 'White beacon v2 sync not detected');
    assert(Math.abs(sync.tDark - (0.5 + 5.5 * slotSec)) < 0.08);

    // Exhaustive test of ALL 36 (curOrder, trueOrder) RGB color-order permutations!
    const wire = [[1,0,2],[0,1,2],[2,0,1],[0,2,1],[2,1,0],[1,2,0]];
    for (let cur = 0; cur < 6; cur++) {
      for (let tru = 0; tru < 6; tru++) {
        // When WLED sends logical R(0) or G(1) with curOrder, wire slot pos has wire[cur][pos] == L, physical LED lights wire[tru][pos]
        const posR = wire[cur].indexOf(0), posG = wire[cur].indexOf(1);
        const seenR = wire[tru][posR], seenG = wire[tru][posG];
        assert.strictEqual(core.solveColorOrder(cur, seenR, seenG), tru, `cur=${cur} tru=${tru}`);
      }
    }
    const pr = new Uint8Array(dark);
    for (let i = 0; i < 40; i++) pr[i * 4 + 1] = 240; // physical green flashed when Red requested
    assert.strictEqual(core.detectDominantChannel(dark, pr), 1);

    // Test Base64URL TR3D round-trip + yaw rotation
    const map = { count: 2, points: [{ index: 0, xyz: [0.2, 0.5, 0.0], views: 3, interpolated: false }, { index: 1, xyz: [0.0, 0.9, 0.1], views: 3, interpolated: false }] };
    const rot = core.rotateMapYaw(map, 90);
    assert(Math.abs(rot.points[0].xyz[0]) < 1e-3 && Math.abs(rot.points[0].xyz[2] - 0.2) < 1e-3);
    const bin = core.encodeTR3D(rot);
    const back = core.base64UrlToBytes(core.bytesToBase64Url(bin));
    assert.deepStrictEqual(Array.from(back), Array.from(bin));
  });
});
