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
  Math, Number, String, Array, Object, Map, Set, Int32Array, Uint8Array, Uint16Array, Float32Array,
  ArrayBuffer, DataView, Error, parseInt, btoa, atob
});
vm.runInContext(coreMatch[1] + '\nObject.assign(globalThis, { PatternDecoder, MusicLevels, BeaconDiffTracker });', core);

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

  it('aligns mismatched autoTopBase scales across views and recovers 1-view occluded LEDs via ray projection', () => {
    const count = 90;
    const truth = buildSyntheticTree(count, 77);
    const makeView = (thDeg, scaleMul, vOffset, keepFn) => {
      const th = thDeg * Math.PI / 180, rho = 0.22, e = 0.48;
      const W = 720, H = 960, base = [360, 860], top = [360, 120], thH = base[1] - top[1];
      const points = {};
      for (let i = 0; i < count; i++) {
        if (!keepFn(i)) continue;
        const [x, y, z] = truth[i];
        const xc = x * Math.cos(th) - z * Math.sin(th);
        const zc = x * Math.sin(th) + z * Math.cos(th);
        const s = 1 / (1 - rho * zc);
        const u = s * xc;
        const v = e + s * (y - e);
        points[i] = [base[0] + u * thH * scaleMul, base[1] - (v * scaleMul + vOffset) * thH];
      }
      return { size: [W, H], count, top, base, points };
    };
    // View 1 sees 85% of LEDs (including #0..#5); View 2 is scaled 1.35x & shifted and misses #0..#5 + every 3rd LED
    const v1 = makeView(0, 1.0, 0.0, i => i % 7 !== 3);
    const v2 = makeView(65, 1.35, -0.09, i => i >= 6 && i % 3 !== 1);
    const map = core.reconstructViews([v1, v2], { treeHeightCm: 180, maxSpacingCm: 25, interpolate: true });
    assert(map.points.length >= count - 1, `Expected nearly all LEDs recovered (got ${map.points.length}/${count})`);
    const measuredOrRay = map.points.filter(p => !p.interpolated).length;
    assert(measuredOrRay >= 78, `Expected >=78 measured+ray-projected LEDs, got ${measuredOrRay}`);
    assert(map.points.some(p => p.index === 0), 'Endpoint LED #0 must be recovered via single-view ray projection!');
    assert(map.median_error_px < 3.0, 'Scale-aligned reprojection error too high: ' + map.median_error_px);
  });

  it('auto-detects exact front angle and mirror chirality from a single 3-color RGB compass photo', () => {
    const N = 100;
    const rawPts = buildSyntheticTree(N, 303);
    const fullMap = {
      count: N,
      points: rawPts.map((xyz, index) => ({ index, xyz }))
    };
    const cfgFull = core.compassSectorConfig(fullMap);
    assert.strictEqual(cfgFull.centerDeg, 0);
    assert.strictEqual(cfgFull.halfWidthDeg, 60);
    const sectorsFull = core.assignCompassSectors(fullMap, cfgFull);

    // Render synthetic RGB camera photo from any (trueDeg, trueMirror) with realistic foliage occlusion & ambient room noise
    const renderCompassPhoto = (map, sectors, trueDeg, trueMirror) => {
      const W = 160, H = 120;
      const rgba = new Uint8Array(W * H * 4);
      // Warm neutral room background (should be ignored by saturation filter!)
      for (let i = 0; i < W * H; i++) {
        rgba[i * 4] = 52; rgba[i * 4 + 1] = 48; rgba[i * 4 + 2] = 44; rgba[i * 4 + 3] = 255;
      }
      const rad = trueDeg * Math.PI / 180, c = Math.cos(rad), s = Math.sin(rad);
      for (const pt of map.points) {
        let rx = pt.xyz[0] * c - pt.xyz[2] * s;
        const rz = pt.xyz[0] * s + pt.xyz[2] * c;
        if (trueMirror) rx = -rx;
        // Back-side foliage occlusion: back LEDs are mostly hidden behind pine needles
        if (rz < -0.04) continue;
        const px = Math.round(W * (0.52 + rx * 0.95));
        const py = Math.round(H * (0.90 - pt.xyz[1] * 0.78));
        if (px < 1 || px >= W - 1 || py < 1 || py >= H - 1) continue;
        const sec = sectors.get(pt.index);
        const bright = Math.round(170 + 85 * Math.max(0, rz / Math.max(0.05, Math.hypot(rx, rz))));
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const o = ((py + dy) * W + (px + dx)) * 4;
            rgba[o + sec] = Math.min(255, Math.max(rgba[o + sec], bright));
          }
        }
      }
      return { rgba, W, H };
    };

    // Test all 12 azimuth angles x BOTH mirror states (24 poses!)
    for (const mirror of [false, true]) {
      for (let deg = -150; deg <= 180; deg += 30) {
        const photo = renderCompassPhoto(fullMap, sectorsFull, deg, mirror);
        const stats = core.extractCompassColorStats(photo.rgba, photo.W, photo.H);
        assert(stats, `Failed to extract color stats at deg=${deg}, mirror=${mirror}`);
        const sol = core.solveCompassPose(fullMap, cfgFull, stats);
        assert(sol.ok, `Solver failed at deg=${deg}, mirror=${mirror}`);
        assert.strictEqual(sol.mirror, mirror, `Wrong mirror at deg=${deg}, mirror=${mirror}: got ${JSON.stringify(sol)}`);
        let errDeg = Math.abs(sol.deg - deg);
        if (errDeg > 180) errDeg = 360 - errDeg;
        assert(errDeg <= 15, `Front yaw off by ${errDeg}° at deg=${deg}, mirror=${mirror}: got ${sol.deg}°`);
      }
    }

    // Also test a narrow front-only matrix wrap (only ~100 deg wide!) + tilted concave front matrix (-28 deg like real corner tree!)
    const frontPts = [];
    for (let row = 0; row < 10; row++) {
      for (let col = 0; col < 10; col++) {
        const y = 0.08 + 0.84 * (row / 9);
        const r = 0.34 * (1 - 0.75 * y);
        const ang = ((col / 9) - 0.5) * (100 * Math.PI / 180);
        frontPts.push({ index: row * 10 + col, xyz: [r * Math.sin(ang), y, r * Math.cos(ang)] });
      }
    }
    const frontMap = { count: 100, points: frontPts };
    const surfFront = core.analyzeMapSurface(frontMap);
    assert.strictEqual(surfFront.flatMode, true, 'Front-only arc must activate flatMode');
    assert.strictEqual(core.analyzeMapSurface(fullMap).flatMode, false, '360 spiral must stay cylindrical');
    const cfgFront = core.compassSectorConfig(frontMap);
    assert(cfgFront.flat === true && cfgFront.halfWidthDeg < 45, `Expected flat front-matrix compass config, got ${JSON.stringify(cfgFront)}`);
    const sectorsFront = core.assignCompassSectors(frontMap, cfgFront);
    for (const mirror of [false, true]) {
      const photo = renderCompassPhoto(frontMap, sectorsFront, 0, mirror);
      const stats = core.extractCompassColorStats(photo.rgba, photo.W, photo.H);
      const sol = core.solveCompassPose(frontMap, cfgFront, stats);
      assert(sol.ok && sol.mirror === mirror, `Front-only mirror=${mirror} failed: ${JSON.stringify(sol)}`);
    }

    // Test tilted (-28°) + backward-bowing (-Z) front matrix auto-alignment & flatMode UV coverage
    const tiltedPts = frontPts.map(pt => {
      // Center around z=0, invert convex bulge to -Z, and tilt by -28°
      const x0 = pt.xyz[0], z0 = -(pt.xyz[2] - 0.22);
      const a = -28 * Math.PI / 180;
      return { index: pt.index, xyz: [x0 * Math.cos(a) - z0 * Math.sin(a), pt.xyz[1], x0 * Math.sin(a) + z0 * Math.cos(a)] };
    });
    const tiltedMap = { count: 100, points: tiltedPts };
    const aligned = core.alignFrontMatrix(tiltedMap);
    const surfAligned = core.analyzeMapSurface(aligned);
    assert.strictEqual(surfAligned.flatMode, true, 'Aligned front matrix must stay flatMode');
    assert(surfAligned.medZ >= 0.12, 'Aligned front matrix must sit forward in +Z: ' + surfAligned.medZ);
    // Verify U coordinates span smoothly across center (no giant hole in middle!)
    const midColCount = aligned.points.filter(p => {
      const u = core.mapSurfaceU(p, surfAligned);
      return u >= 0.40 && u <= 0.60;
    }).length;
    assert(midColCount >= 18, 'Expected >=18 front-center LEDs filling center columns, got ' + midColCount);

    // Verify human-readable map quality summary helper
    const qNone = core.mapQualitySummary({ hasMap: false, stripCount: 97 }, null);
    assert.strictEqual(qNone.level, 'none');
    const qOk = core.mapQualitySummary({ hasMap: true, flatMode: true, count: 97, mapped: 85, interpolated: 12, medianErrorPx: 2.7 }, surfAligned);
    assert.strictEqual(qOk.level, 'ok');
    assert.strictEqual(qOk.missing, 0);
    assert.strictEqual(qOk.flat, true);
    const qWarn = core.mapQualitySummary({ hasMap: true, count: 100, mapped: 55, interpolated: 40, medianErrorPx: 4.1 }, null);
    assert.strictEqual(qWarn.level, 'warn');
    assert.strictEqual(qWarn.missing, 5);
    const qBad = core.mapQualitySummary({ hasMap: true, count: 100, mapped: 25, interpolated: 25, medianErrorPx: 6.2 }, null);
    assert.strictEqual(qBad.level, 'bad');
  });

  it('auto-detects per-bus color orders across 4+ strips (multi-view + saturated halos) and series-chained mixed strips', () => {
    const W = 240, H = 200;
    const wire = [[1,0,2],[0,1,2],[2,0,1],[0,2,1],[2,1,0],[1,2,0]]; // GRB, RGB, BRG, RBG, BGR, GBR
    // Simulate LED glow when driven with configured order curOrd but physically wired as physOrd
    const physChannelForLogical = (curOrd, physOrd, logCh) => {
      // Logical channel logCh is placed on wire index wIdx where wire[curOrd][wIdx] === logCh
      const wIdx = wire[curOrd].indexOf(logCh);
      // Physical LED interprets wire index wIdx as physical color wire[physOrd][wIdx]
      return wire[physOrd][wIdx];
    };
    const renderProbeFrame = (pts, ledPhysOrder, curOrder, logCh) => {
      const buf = new Uint8Array(W * H * 4);
      for (let i = 0; i < buf.length; i += 4) { buf[i] = 10; buf[i + 1] = 12; buf[i + 2] = 14; buf[i + 3] = 255; }
      for (const [k, [cx, cy]] of Object.entries(pts)) {
        const idx = parseInt(k, 10);
        const ch = physChannelForLogical(curOrder, ledPhysOrder(idx), logCh);
        for (let dy = -3; dy <= 3; dy++) {
          for (let dx = -3; dx <= 3; dx++) {
            const x = Math.round(cx) + dx, y = Math.round(cy) + dy;
            if (x < 0 || x >= W || y < 0 || y >= H) continue;
            const d2 = dx * dx + dy * dy;
            const o = (y * W + x) * 4;
            if (d2 <= 1) {
              // Blown-out saturated white camera core!
              buf[o] = 255; buf[o + 1] = 255; buf[o + 2] = 252;
            } else if (d2 <= 9) {
              // Colored halo around core
              const amp = Math.round(210 * Math.exp(-d2 / 5.5));
              buf[o + ch] = Math.min(255, buf[o + ch] + amp);
            }
          }
        }
      }
      return buf;
    };
    const dark = new Uint8Array(W * H * 4);
    for (let i = 0; i < dark.length; i += 4) { dark[i] = 10; dark[i + 1] = 12; dark[i + 2] = 14; dark[i + 3] = 255; }

    // Case 1: 4 physical strips on 4 different pins (+ 1 virtual DDP bus skipped), split across 2 views
    const buses = core.parseBusesQuery('0-40,40-40,80-40,120-40,160-40v');
    assert.strictEqual(buses.length, 5);
    assert.strictEqual(buses[4].v, 1);
    const physOrders = [1, 0, 2, 4]; // Bus0=RGB(1), Bus1=GRB(0), Bus2=BRG(2), Bus3=BGR(4); all currently configured as GRB(0)
    const busOrderOf = idx => physOrders[Math.min(3, Math.floor(idx / 40))];

    const ptsV1 = {}, ptsV2 = {};
    for (let i = 0; i < 80; i++) ptsV1[i] = [20 + (i % 10) * 20, 20 + Math.floor(i / 10) * 20];
    for (let i = 80; i < 160; i++) ptsV2[i] = [20 + ((i - 80) % 10) * 20, 20 + Math.floor((i - 80) / 10) * 20];

    const v1R = renderProbeFrame(ptsV1, busOrderOf, 0, 0);
    const v1G = renderProbeFrame(ptsV1, busOrderOf, 0, 1);
    const v2R = renderProbeFrame(ptsV2, busOrderOf, 0, 0);
    const v2G = renderProbeFrame(ptsV2, busOrderOf, 0, 1);

    const probesV1 = core.sampleLedColorProbes(dark, v1R, v1G, W, H, ptsV1);
    const probesV2 = core.sampleLedColorProbes(dark, v2R, v2G, W, H, ptsV2);
    const ranges4 = core.analyzeColorOrderRanges([{ ledProbes: probesV1 }, { ledProbes: probesV2 }], buses, 200);
    assert.strictEqual(ranges4.length, 4, 'Expected 4 physical bus ranges (virtual bus skipped), got ' + ranges4.length);
    for (let b = 0; b < 4; b++) {
      assert.strictEqual(ranges4[b].start, b * 40);
      assert.strictEqual(ranges4[b].len, 40);
      const solved = core.solveColorOrder(0, ranges4[b].r, ranges4[b].g);
      assert.strictEqual(solved, physOrders[b], `Bus ${b} expected order ${physOrders[b]}, got ${solved}`);
    }
    const enc = core.encodeColorRanges(ranges4);
    assert.match(enc, /^0-40:[0-2]{2},40-40:[0-2]{2},80-40:[0-2]{2},120-40:[0-2]{2}$/);

    // Case 2: 2 different strips chained IN SERIES (DOUT->DIN) on 1 single pin (0..39 = RGB, 40..79 = BRG)
    const chainBus = [{ s: 0, l: 80, v: 0 }];
    const chainPhys = idx => (idx < 40 ? 1 : 2);
    const cR = renderProbeFrame(ptsV1, chainPhys, 0, 0);
    const cG = renderProbeFrame(ptsV1, chainPhys, 0, 1);
    const cProbes = core.sampleLedColorProbes(dark, cR, cG, W, H, ptsV1);
    const chainRanges = core.analyzeColorOrderRanges([{ ledProbes: cProbes }], chainBus, 80);
    assert.strictEqual(chainRanges.length, 2, 'Expected series-chained bus to split into 2 ranges, got ' + JSON.stringify(chainRanges));
    assert.strictEqual(chainRanges[0].start, 0);
    assert.strictEqual(chainRanges[0].len, 40);
    assert.strictEqual(core.solveColorOrder(0, chainRanges[0].r, chainRanges[0].g), 1);
    assert.strictEqual(chainRanges[1].start, 40);
    assert.strictEqual(chainRanges[1].len, 40);
    assert.strictEqual(core.solveColorOrder(0, chainRanges[1].r, chainRanges[1].g), 2);

    // Case 3: Uniform single strip with 2 noisy outlier LEDs must NOT false-split
    const noisyPhys = idx => (idx === 15 || idx === 52) ? 2 : 1;
    const nR = renderProbeFrame(ptsV1, noisyPhys, 0, 0);
    const nG = renderProbeFrame(ptsV1, noisyPhys, 0, 1);
    const nProbes = core.sampleLedColorProbes(dark, nR, nG, W, H, ptsV1);
    const noisyRanges = core.analyzeColorOrderRanges([{ ledProbes: nProbes }], chainBus, 80);
    assert.strictEqual(noisyRanges.length, 1, 'Expected uniform strip with 2 outliers NOT to split');
    assert.strictEqual(core.solveColorOrder(0, noisyRanges[0].r, noisyRanges[0].g), 1);
  });

  it('scans reliably in bright daylight (sunny window + 50Hz lamp flicker + AE drift + single-bit dip) and auto-scales without height/spacing inputs', () => {
    // 1. Test BeaconDiffTracker in bright daylight: 40% sunlit window (luma=245), bright walls (luma=170),
    //    only 40 tiny dim LEDs (+32 luma above sunlit green tree), plus global -12 AE shift when LEDs turn ON!
    const PW = 80, PH = 45;
    const makeDaylightProbe = (ledsOn, aeShift) => {
      const buf = new Uint8Array(PW * PH * 4);
      for (let y = 0; y < PH; y++) {
        for (let x = 0; x < PW; x++) {
          const o = (y * PW + x) * 4;
          let r = 165, g = 170, b = 175;
          if (x < 32) { r = 248; g = 246; b = 242; } // huge sunny window covering 40% of frame!
          else if (x >= 44 && x <= 72 && y >= 6 && y <= 40) { r = 52; g = 86; b = 48; } // sunlit green tree
          buf[o] = Math.max(0, Math.min(255, r + aeShift));
          buf[o + 1] = Math.max(0, Math.min(255, g + aeShift));
          buf[o + 2] = Math.max(0, Math.min(255, b + aeShift));
          buf[o + 3] = 255;
        }
      }
      if (ledsOn) {
        for (let i = 0; i < 40; i++) {
          const x = 46 + (i % 8) * 3, y = 8 + Math.floor(i / 8) * 6;
          const o = (y * PW + x) * 4;
          buf[o] = Math.min(255, buf[o] + 34);
          buf[o + 1] = Math.min(255, buf[o + 1] + 34);
          buf[o + 2] = Math.min(255, buf[o + 2] + 34);
        }
      }
      return buf;
    };
    const tracker = new core.BeaconDiffTracker(PW, PH);
    let darkMax = 0, onMin = 1e9;
    for (let f = 0; f < 22; f++) {
      const s = tracker.push(makeDaylightProbe(false, (f % 2) ? 3 : -3), 33);
      if (f >= 4 && s > darkMax) darkMax = s;
    }
    for (let f = 0; f < 14; f++) {
      // Simulate camera AE darkening the whole frame by -10 when LEDs flash ON!
      const s = tracker.push(makeDaylightProbe(true, -10), 33);
      if (s < onMin) onMin = s;
    }
    assert(onMin > darkMax * 4 + 1.0, `Daylight BeaconDiffTracker SNR too low: darkMax=${darkMax.toFixed(2)}, onMin=${onMin.toFixed(2)}`);

    // 2. Test PatternDecoder in bright daylight with:
    //    - sunlit background + sunny window
    //    - 50Hz room-lamp flicker (+14 luma between normal & inverted!)
    //    - global AE dimming (-18 luma relative to dark!)
    //    - dim LED contrast (+28 luma over bright tree) + 1 dipped bit (half contrast)
    const W = 200, H = 180, N = 48, bits = 6;
    const ledXY = [];
    for (let i = 0; i < N; i++) {
      const row = Math.floor(i / 6), col = (row % 2 === 0) ? (i % 6) : (5 - (i % 6));
      const t = i / (N - 1);
      ledXY.push([Math.round(70 + col * 18), Math.round(25 + t * 130)]);
    }
    const drawDayMask = (litFn, globalBias, amp = 28) => {
      const buf = new Uint8Array(W * H * 4);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const o = (y * W + x) * 4;
          const base = x < 55 ? 235 : 85;
          buf[o] = Math.max(0, Math.min(255, base + globalBias));
          buf[o + 1] = Math.max(0, Math.min(255, base + 12 + globalBias));
          buf[o + 2] = Math.max(0, Math.min(255, base - 4 + globalBias));
          buf[o + 3] = 255;
        }
      }
      for (let i = 0; i < N; i++) {
        if (!litFn(i)) continue;
        const [cx, cy] = ledXY[i];
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const o = ((cy + dy) * W + (cx + dx)) * 4;
            const d = (dx === 0 && dy === 0) ? amp : Math.round(amp * 0.7);
            buf[o] = Math.min(255, buf[o] + d);
            buf[o + 1] = Math.min(255, buf[o + 1] + d);
            buf[o + 2] = Math.min(255, buf[o + 2] + d);
          }
        }
      }
      return buf;
    };
    const dark = drawDayMask(() => false, 0);
    const dec = new core.PatternDecoder(dark, W, H, N, -1);
    const ver = new core.PatternDecoder(dark, W, H, N, -1);
    for (let b = 0; b < bits; b++) {
      // Bit 2 suffers a brief dip (amp=10) + all bits suffer AE shift (-18) & 50Hz lamp flicker (+14 between normal & inv)!
      const amp = (b === 2) ? 10 : 28;
      const nrm = drawDayMask(i => ((i >> b) & 1) === 1, -18 + 14, amp);
      const inv = drawDayMask(i => ((i >> b) & 1) === 0, -18, amp);
      dec.add(b, nrm, inv);
    }
    for (let c = 0; c < 4; c++) {
      const nrm = drawDayMask(i => ((core.ledChecksum(i) >> c) & 1) === 1, -16 + 12, 26);
      const inv = drawDayMask(i => ((core.ledChecksum(i) >> c) & 1) === 0, -16, 26);
      ver.add(c, nrm, inv);
    }
    const cands = dec.candidates(ver);
    const marks = core.autoTopBase(cands, W, H);
    const pts = core.selectNearby(cands, marks[0], marks[1], 0); // 0 = 100% automatic LED spacing!
    const found = Object.keys(pts).length;
    assert(found >= 44, `Expected >=44/48 LEDs in harsh daylight+flicker+AE drift, got ${found}`);

    // 3. Test zero-input reconstructViews (NO treeHeightCm, NO maxSpacingCm) with 2 independent GPIO strips
    //    where Strip 1 (0..39) ends at TOP and Strip 2 (40..79) restarts at BOTTOM!
    const twoBusPts = [];
    for (let i = 0; i < 80; i++) {
      const sIdx = i < 40 ? i : (i - 40);
      const t = sIdx / 39;
      const y = 0.05 + 0.90 * t; // Both Strip 1 AND Strip 2 climb bottom->top -> huge jump from LED 39 (top) to LED 40 (bottom)!
      const rad = 0.34 * (1 - 0.80 * t);
      const ang = (i < 40 ? 0 : Math.PI) + t * 2.5 * Math.PI * 2;
      twoBusPts.push([rad * Math.cos(ang), y, rad * Math.sin(ang)]);
    }
    const views2Bus = [0, 75, 165, 255].map(deg => renderSyntheticView(twoBusPts, deg, { jitter: 0.5 }));
    const mapAuto = core.reconstructViews(views2Bus, { interpolate: true, busBreaks: [40] });
    assert(mapAuto.points.length >= 74, `Auto-scaled 2-strip map dropped strip across busBreak: ${mapAuto.points.length}/80`);
    const strip1Cnt = mapAuto.points.filter(p => p.index < 40).length;
    const strip2Cnt = mapAuto.points.filter(p => p.index >= 40).length;
    assert(strip1Cnt >= 36 && strip2Cnt >= 36, `Expected both strips recovered (got ${strip1Cnt} & ${strip2Cnt})`);
  });

  it('stabilizes handheld drift (daylight & pitch-dark), locks via isolatedDotScore, and rejects glossy Christmas ornament reflections', () => {
    const W = 240, H = 200, N = 36, bits = 6;
    const ledXY = [];
    for (let i = 0; i < N; i++) {
      const row = Math.floor(i / 6), col = (row % 2 === 0) ? (i % 6) : (5 - (i % 6));
      ledXY.push([55 + col * 24, 30 + row * 26]);
    }
    // Render textured daylight room + sunny window + 3 glossy ornaments (static specular glares + dynamic mirrored reflections of nearby LEDs!)
    // shifted by handheld camera drift (dx, dy)
    const renderDaylightBaubles = (litFn, dx, dy) => {
      const buf = new Uint8Array(W * H * 4);
      for (let y = 0; y < H; y++) {
        const sy = Math.max(0, Math.min(H - 1, y - dy));
        for (let x = 0; x < W; x++) {
          const sx = Math.max(0, Math.min(W - 1, x - dx));
          const o = (y * W + x) * 4;
          // Textured room wallpaper + dark green tree triangle + sunny window on left
          let r = 135 + ((sx >> 3) & 1) * 14, g = 140 + ((sy >> 3) & 1) * 12, b = 138;
          if (sx < 38) { r = 248; g = 246; b = 242; } // sunny window
          else if (Math.abs(sx - 115) < 15 + (sy - 15) * 0.48 && sy >= 15 && sy <= 185) {
            r = 38 + ((sx * 7 + sy * 13) % 15);
            g = 68 + ((sx * 11 + sy * 5) % 20);
            b = 34 + ((sx * 3 + sy * 9) % 12);
          }
          // Glossy ornaments with bright static specular highlights
          for (const [bx, by] of [[92, 72], [142, 118], [104, 148]]) {
            const d2 = (sx - bx) * (sx - bx) + (sy - by) * (sy - by);
            if (d2 <= 64) { r = 180; g = 30; b = 30; }
            if (d2 <= 4) { r = 245; g = 240; b = 235; } // constant bright specular dot on bauble
          }
          buf[o] = r; buf[o + 1] = g; buf[o + 2] = b; buf[o + 3] = 255;
        }
      }
      for (let i = 0; i < N; i++) {
        if (!litFn(i)) continue;
        const cx = ledXY[i][0] + dx, cy = ledXY[i][1] + dy;
        for (let oy = -2; oy <= 2; oy++) {
          for (let ox = -2; ox <= 2; ox++) {
            const x = cx + ox, y = cy + oy;
            if (x < 0 || x >= W || y < 0 || y >= H) continue;
            const d2 = ox * ox + oy * oy;
            const amp = d2 === 0 ? 155 : (d2 <= 2 ? 110 : 55);
            const o = (y * W + x) * 4;
            buf[o] = Math.min(255, buf[o] + amp);
            buf[o + 1] = Math.min(255, buf[o + 1] + amp);
            buf[o + 2] = Math.min(255, buf[o + 2] + amp);
          }
        }
        // Simulate dimmer mirrored reflection of LED i on nearby glossy bauble (offset by +11, +6 px)
        if (i === 7 || i === 15 || i === 22) {
          const rx = cx + 11, ry = cy + 6;
          for (let oy = -2; oy <= 2; oy++) {
            for (let ox = -2; ox <= 2; ox++) {
              const x = rx + ox, y = ry + oy;
              if (x < 0 || x >= W || y < 0 || y >= H) continue;
              const amp = (ox === 0 && oy === 0) ? 45 : 28; // dimmer secondary reflection!
              const o = (y * W + x) * 4;
              buf[o] = Math.min(255, buf[o] + amp);
              buf[o + 1] = Math.min(255, buf[o + 1] + amp);
              buf[o + 2] = Math.min(255, buf[o + 2] + amp);
            }
          }
        }
      }
      return buf;
    };

    // 1. Verify isolatedDotScore separates ALL-ON from DARK cleanly despite sunny window & glossy ornament glares
    const sDark = core.isolatedDotScore(renderDaylightBaubles(() => false, 0, 0), W, H);
    const sDarkShaken = core.isolatedDotScore(renderDaylightBaubles(() => false, 8, -4), W, H);
    const sOn = core.isolatedDotScore(renderDaylightBaubles(() => true, 6, -3), W, H);
    assert(sOn > Math.max(sDark, sDarkShaken) * 2.5 + 100, `isolatedDotScore failed with baubles: dark=${sDark.toFixed(0)} shaken=${sDarkShaken.toFixed(0)} on=${sOn.toFixed(0)}`);

    // 2. Verify decodeStabilizedScan tracks 16px handheld drift & rejects bauble reflections!
    const dark = renderDaylightBaubles(() => false, 0, 0);
    const maskPairs = [], chkPairs = [];
    for (let b = 0; b < bits; b++) {
      const dx = Math.round(b * 1.6), dy = Math.round(b * 0.7);
      maskPairs.push([
        core.extractLumaSig(renderDaylightBaubles(i => ((i >> b) & 1) === 1, dx, dy)),
        core.extractLumaSig(renderDaylightBaubles(i => ((i >> b) & 1) === 0, dx, dy))
      ]);
    }
    for (let c = 0; c < 4; c++) {
      const dx = Math.round((bits + c) * 1.6), dy = Math.round((bits + c) * 0.7);
      chkPairs.push([
        core.extractLumaSig(renderDaylightBaubles(i => ((core.ledChecksum(i) >> c) & 1) === 1, dx, dy)),
        core.extractLumaSig(renderDaylightBaubles(i => ((core.ledChecksum(i) >> c) & 1) === 0, dx, dy))
      ]);
    }
    const res = core.decodeStabilizedScan(dark, maskPairs, chkPairs, W, H, N);
    assert(res.maxShiftPx >= 12, 'Expected stabilizer to track >=12px drift, got ' + res.maxShiftPx);
    const marks = core.autoTopBase(res.cands, W, H);
    const pts = core.selectNearby(res.cands, marks[0], marks[1], 0);
    assert(Object.keys(pts).length >= 34, `Expected >=34/36 LEDs under 16px drift + baubles, got ${Object.keys(pts).length}`);
    // Verify the 3 LEDs with glossy bauble reflections locked onto the TRUE LED coordinates, NOT the (+11,+6) bauble reflection!
    for (const idx of [7, 15, 22]) {
      assert(pts[idx], `LED ${idx} missing`);
      const err = Math.hypot(pts[idx][0] - ledXY[idx][0], pts[idx][1] - ledXY[idx][1]);
      assert(err < 2.0, `LED ${idx} snapped to bauble reflection instead of real LED! err=${err.toFixed(2)}`);
    }
  });

  it('preserves true left-right chirality in 2-view front-matrix scans and ignores daylight room clutter in compass photo', () => {
    // 1. Front-matrix 2-view scans across all angles & weak perspective (where depth flip previously caused 180° X-mirror!)
    const pts = [];
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 10; c++) {
        const y = 0.06 + 0.88 * (r / 8);
        const hw = 0.36 * (1 - 0.72 * y);
        const col = (r % 2 === 0) ? c : (9 - c);
        const frac = col / 9 - 0.5;
        pts.push([frac * 2 * hw, y, 0.08 + hw * Math.cos(frac * 1.4)]);
      }
    }
    const makeFrontView = (deg, rho) => {
      const th = deg * Math.PI / 180, ct = Math.cos(th), st = Math.sin(th);
      const points = {};
      for (let i = 0; i < pts.length; i++) {
        const [x, y, z] = pts[i];
        const xc = x * ct - z * st, zc = x * st + z * ct;
        const s = 1 / (1 - rho * zc);
        points[i] = [200 + s * xc * 560, 630 - (0.5 + s * (y - 0.5)) * 560];
      }
      return { count: pts.length, size: [400, 700], top: [200, 70], base: [200, 630], points };
    };
    for (const deg2 of [-45, -35, -25, 25, 35, 45]) {
      for (const rho of [0.08, 0.14, 0.22]) {
        const map = core.reconstructViews([makeFrontView(0, rho), makeFrontView(deg2, rho)], { interpolate: true });
        let cov = 0;
        for (const p of map.points) cov += pts[p.index][0] * p.xyz[0];
        assert(cov > 1.5, `Front-matrix scan mirrored at deg2=${deg2}, rho=${rho}: cov=${cov.toFixed(3)}`);
      }
    }

    // 2. Daylight compass photo with sunlit green pine tree, warm brown wood floor/doorframe on right, and blue blanket on right
    const W = 180, H = 240;
    const rgba = new Uint8Array(W * H * 4);
    for (let py = 0; py < H; py++) {
      for (let px = 0; px < W; px++) {
        const o = (py * W + px) * 4;
        let r = 135, g = 130, b = 122;
        if (px > W * 0.72 || py > H * 0.78) { r = 138; g = 96; b = 62; }
        if (px > W * 0.78 && py > H * 0.45 && py < H * 0.75) { r = 42; g = 65; b = 108; }
        const fracY = py / H;
        if (fracY > 0.12 && fracY < 0.84 && Math.abs(px - W * 0.5) < (fracY - 0.08) * W * 0.42) {
          r = 48; g = 88; b = 46;
        }
        rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = 255;
      }
    }
    const paintDot = (cx, cy, cr, cg, cb) => {
      for (let dy = -3; dy <= 3; dy++) {
        for (let dx = -3; dx <= 3; dx++) {
          const d2 = dx * dx + dy * dy;
          if (d2 > 10) continue;
          const x = Math.round(cx + dx), y = Math.round(cy + dy);
          if (x < 0 || x >= W || y < 0 || y >= H) continue;
          const k = Math.exp(-d2 / 5.5), o = (y * W + x) * 4;
          rgba[o] = Math.min(255, Math.round(rgba[o] + cr * k));
          rgba[o + 1] = Math.min(255, Math.round(rgba[o + 1] + cg * k));
          rgba[o + 2] = Math.min(255, Math.round(rgba[o + 2] + cb * k));
        }
      }
    };
    const frontMap = { count: pts.length, points: pts.map((xyz, index) => ({ index, xyz })) };
    const cfg = core.compassSectorConfig(frontMap);
    const sectors = core.assignCompassSectors(frontMap, cfg);
    for (let i = 0; i < pts.length; i++) {
      const [x, y] = pts[i], k = sectors.get(i);
      const px = W * 0.5 - x * W * 0.95;
      const py = H * (0.85 - y * 0.72);
      if (k === 0) paintDot(px, py, 225, 18, 18);
      else if (k === 1) paintDot(px, py, 18, 225, 22);
      else paintDot(px, py, 20, 35, 230);
    }
    const stats = core.extractCompassColorStats(rgba, W, H);
    assert(stats, 'Daylight compass stats must detect vivid RGB LEDs');
    assert(stats.xPos[1] < stats.xPos[0] && stats.xPos[0] < stats.xPos[2], `Expected GREEN left < RED center < BLUE right, got ${JSON.stringify(stats.xPos)}`);
    const sol = core.solveCompassPose(frontMap, cfg, stats);
    assert(sol.ok && sol.mirror === true, `Daylight compass must detect mirror=true despite room clutter: ${JSON.stringify(sol)}`);
  });

  it('builds and round-trip parses custom 3D + WLED playlists with per-effect durations, palettes, order, shuffle, and boot config', () => {
    const items = [
      { fx: 240, fxOffset: 20, name: '3D Шары', enabled: true, sec: 30, sx: 115, ix: 170 },
      { fx: 80,  fxOffset: -1, name: 'Twinklefox', pal: 6, enabled: true, sec: 25, sx: 115, ix: 155, isWled: true },
      { fx: 223, fxOffset: 3,  name: '3D Сияние', enabled: false, sec: 15, sx: 110, ix: 160 },
      { fx: 101, fxOffset: -1, name: 'Pacifica', pal: 9, enabled: true, sec: 18, sx: 110, ix: 150, isWled: true },
      { fx: 237, fxOffset: 17, name: '3D Фейерверк', enabled: true, sec: 45, sx: 135, ix: 175 }
    ];
    const plan = core.buildPlaylistPlan(items, { fxBase: 220, bri: 215, transitionSec: 2.0, shuffle: true, playlistId: 50 });
    assert.strictEqual(plan.presets.length, 4);
    assert.deepStrictEqual(Array.from(plan.playlistState.playlist.ps), [1, 2, 3, 4]);
    assert.deepStrictEqual(Array.from(plan.playlistState.playlist.dur), [300, 250, 180, 450]);
    assert.deepStrictEqual(Array.from(plan.playlistState.playlist.transition), [20, 20, 20, 20]);
    assert.strictEqual(plan.playlistState.playlist.r, true);
    assert.strictEqual(plan.bootCfg.def.ps, 50);
    assert.strictEqual(plan.bootCfg.def.on, true);
    assert.strictEqual(plan.presets[0].state.seg[0].fx, 240);
    assert.strictEqual(plan.presets[1].state.seg[0].fx, 80);
    assert.strictEqual(plan.presets[1].state.seg[0].pal, 6);
    assert.strictEqual(plan.presets[2].state.seg[0].fx, 101);
    assert.strictEqual(plan.presets[2].state.seg[0].pal, 9);
    assert.strictEqual(plan.presets[3].state.seg[0].fx, 237);

    // Simulate WLED /presets.json round-trip for mixed 3D + WLED effects
    const presetsJson = { '0': {} };
    for (const p of plan.presets) presetsJson[String(p.id)] = p.state;
    presetsJson['50'] = plan.playlistState;
    const parsed = core.parseExistingPlaylist(presetsJson, 220);
    assert(parsed, 'Expected playlist to parse back cleanly');
    assert.strictEqual(parsed.playlistId, 50);
    assert.strictEqual(parsed.shuffle, true);
    assert.strictEqual(parsed.transitionSec, 2.0);
    assert.deepStrictEqual(
      Array.from(parsed.items, x => [x.fx, x.pal, x.sec, x.isWled]),
      [[240, 0, 30, false], [80, 6, 25, true], [101, 9, 18, true], [237, 0, 45, false]]
    );

    // Ensure long Cyrillic names truncate byte-safely <= 30 UTF-8 bytes (WLED saveName limit is 32 bytes)
    const longCyr = core.buildPlaylistPlan([{ fx: 240, name: '3D Новогодние ёлочные шары и сияние', enabled: true, sec: 20 }], { playlistName: 'Новогоднее праздничное шоу 3D 2027' });
    assert(Buffer.byteLength(longCyr.presets[0].name, 'utf8') <= 30, 'Preset name must fit <= 30 UTF-8 bytes');
    assert(Buffer.byteLength(longCyr.playlistName, 'utf8') <= 30, 'Playlist name must fit <= 30 UTF-8 bytes');

    // Ensure palette suffix in saved WLED preset name does not stack when parsed back
    presetsJson['2'].n = 'Twinklefox · Party';
    const parsedNoDup = core.parseExistingPlaylist(presetsJson, 220);
    assert.strictEqual(parsedNoDup.items[1].name, 'Twinklefox');

    // Ensure 30 mixed effects fit cleanly with zero collision with playlistId=50
    const mix30 = Array.from({ length: 30 }, (_, k) => ({ fx: k < 20 ? (220 + k) : (k * 3), name: 'FX' + k, enabled: true, sec: 10 + k }));
    const bigPlan = core.buildPlaylistPlan(mix30, { fxBase: 220, shuffle: false, playlistId: 50 });
    assert.strictEqual(bigPlan.presets.length, 30);
    assert(!bigPlan.playlistState.playlist.ps.includes(50));
    assert.strictEqual(bigPlan.playlistState.playlist.r, false);
  });

  it('rejects diffuse ornament reflections, removes ornament Z-spikes on occluded trees, and guards against calibration downgrades', () => {
    // 1. Diffuse large dim reflection on a white ornament when real LED is blocked behind an ornament
    const W = 120, H = 120, count = 40;
    const dark = new Uint8Array(W * H).fill(28);
    const dec = new core.PatternDecoder(dark, W, H, count, -1);
    const ver = new core.PatternDecoder(dark, W, H, count, -1);
    const bits = 6;
    const drawDot = (buf, cx, cy, amp, rad, soft = 0.45) => {
      for (let dy = -rad; dy <= rad; dy++) {
        for (let dx = -rad; dx <= rad; dx++) {
          const d2 = dx * dx + dy * dy;
          if (d2 > rad * rad) continue;
          const x = cx + dx, y = cy + dy;
          if (x < 0 || x >= W || y < 0 || y >= H) continue;
          const v = Math.round(amp * Math.exp(-d2 / Math.max(1.2, rad * rad * soft)));
          const i = y * W + x;
          buf[i] = Math.min(255, buf[i] + v);
        }
      }
    };
    for (let b = 0; b < bits; b++) {
      const a = new Uint8Array(dark), inv = new Uint8Array(dark);
      // LED 5 = real compact bright LED (small radius 2, peak ~95)
      drawDot(((5 >> b) & 1) ? a : inv, 35, 50, 95, 2, 0.45);
      // LED 12 = hidden behind white snowflake -> ONLY wide dim diffuse glow (radius 5, ~45 px area, peak ~26)
      drawDot(((12 >> b) & 1) ? a : inv, 82, 62, 26, 5, 1.35);
      dec.addSig(b, a, inv);
    }
    for (let c = 0; c < 4; c++) {
      const a = new Uint8Array(dark), inv = new Uint8Array(dark);
      drawDot(((core.ledChecksum(5) >> c) & 1) ? a : inv, 35, 50, 95, 2, 0.45);
      drawDot(((core.ledChecksum(12) >> c) & 1) ? a : inv, 82, 62, 26, 5, 1.35);
      ver.addSig(c, a, inv);
    }
    const cands = dec.candidates(ver);
    assert(cands[5].length >= 1, 'Real compact LED 5 must be detected');
    assert.strictEqual(cands[12].length, 0, 'Large dim diffuse glow on ornament for occluded LED 12 must be rejected');

    // 2. Front-matrix corner tree with heavy ornaments: 3 narrow views (-20°, 0°, +22°), 25% occluded + 8 ornament glints
    const N = 96;
    const truth = [];
    for (let i = 0; i < N; i++) {
      const row = Math.floor(i / 12), col = i % 12;
      const frac = (row % 2 === 0) ? (col / 11) : (1 - col / 11);
      const y = 0.06 + (row / 7) * 0.86;
      const hw = 0.34 * (1 - 0.72 * y);
      const x = (frac * 2 - 1) * hw;
      const z = 0.06 * Math.cos((frac * 2 - 1) * 1.15);
      truth.push([x, y, z]);
    }
    const Hpx = 800, cx = 400, by = 880, ty = 80;
    const camDefs = [
      { th: -20 * Math.PI / 180, rho: 0.22, e: 0.48, du: 0, dv: 0 },
      { th: 0,                   rho: 0.22, e: 0.48, du: 0, dv: 0 },
      { th:  22 * Math.PI / 180, rho: 0.22, e: 0.48, du: 0, dv: 0 }
    ];
    const views = camDefs.map((cam, k) => {
      const points = {};
      for (let i = 0; i < N; i++) {
        // Occlude ~25% of LEDs behind ornaments in view-dependent patterns
        if ((i + k * 3) % 4 === 0) continue;
        const [u, v] = core.projCam(truth[i], cam);
        let px = cx + u * Hpx;
        let py = by - v * Hpx;
        // Inject severe glossy-bauble reflection shift (+26 px) on 6 scattered LEDs in one view
        if (k === 1 && (i === 14 || i === 29 || i === 41 || i === 55 || i === 68 || i === 81)) {
          px += 26; py -= 14;
        }
        points[i] = [Math.round(px * 10) / 10, Math.round(py * 10) / 10];
      }
      return { count: N, size: [800, 960], top: [cx, ty], base: [cx, by], points };
    });
    const rec = core.reconstructViews(views, { interpolate: true });
    assert(rec.points.length >= 90, `Expected nearly complete map with ornament interpolation, got ${rec.points.length}`);
    assert(rec.median_error_px <= 3.0, `Expected low error despite ornament glints, got ${rec.median_error_px}px`);
    const surf = core.analyzeMapSurface(rec.points);
    assert(surf.flatMode === true, `Front-matrix tree with ornaments must stay flatMode=true (aspect=${surf.aspect})`);

    // 3. TR3D header parsing & calibration downgrade guard
    const goodBin = core.encodeTR3D({ version: 1, count: 97, tree_height_cm: 180, views_count: 2, median_error_px: 1.62, points: Array.from({ length: 97 }, (_, i) => ({ index: i, xyz: [0, i / 97, 0.1], views: i < 90 ? 2 : 0, interpolated: i >= 90 })) });
    const badBin  = core.encodeTR3D({ version: 1, count: 97, tree_height_cm: 180, views_count: 3, median_error_px: 4.71, points: Array.from({ length: 97 }, (_, i) => ({ index: i, xyz: [0, i / 97, 0.1], views: i < 65 ? 2 : 0, interpolated: i >= 65 })) });
    const goodHdr = core.parseTR3DHeader(goodBin);
    const badHdr  = core.parseTR3DHeader(badBin);
    assert.strictEqual(goodHdr.mapped, 90);
    assert.strictEqual(goodHdr.medianErrorPx, 1.62);
    assert.strictEqual(badHdr.mapped, 65);
    assert.strictEqual(badHdr.medianErrorPx, 4.71);
    const curGood = { hasMap: true, count: 97, mapped: 90, medianErrorPx: 1.62 };
    assert.strictEqual(core.shouldWarnMapDowngrade(curGood, badHdr), true, 'Must warn when ornament scan downgrades 90/97 -> 65/97');
    assert.strictEqual(core.shouldWarnMapDowngrade(curGood, goodHdr), false, 'Must not warn on equal quality map');
    assert.strictEqual(core.shouldWarnMapDowngrade({ hasMap: true, count: 97, mapped: 65, medianErrorPx: 4.71 }, goodHdr), false, 'Must not warn on upgrade');

    // 4. Rotated front-matrix sheet (aspect ~1.74, rotated +58°) must detect flatMode=true & balanced 3-color compass
    const rotPts = [];
    const ang = 58 * Math.PI / 180, ca = Math.cos(ang), sa = Math.sin(ang);
    for (let i = 0; i < 97; i++) {
      const row = Math.floor(i / 10), col = i % 10;
      const fx = ((col / 9) * 2 - 1) * 0.38;
      const fy = 0.05 + (row / 9) * 0.90;
      const fz = 0.12 * Math.cos(fx * 2.4) + ((i % 3) - 1) * 0.07;
      // Rotate by -58° so alignDeg = +58°
      rotPts.push({ index: i, xyz: [fx * ca + fz * sa, fy, -fx * sa + fz * ca] });
    }
    const rotMap = { count: 97, points: rotPts };
    const rSurf = core.analyzeMapSurface(rotMap);
    assert(rSurf.flatMode === true, `Rotated front sheet (aspect=${rSurf.aspect.toFixed(2)}) must detect flatMode=true`);
    const rCfg = core.compassSectorConfig(rotMap);
    assert(rCfg.flat === true && Math.abs(Math.abs(rCfg.centerDeg) - 58) <= 8, `Expected aligned compass centerDeg near ±58°, got ${JSON.stringify(rCfg)}`);
    const rSecs = core.assignCompassSectors(rotMap, rCfg);
    const cnts = [0, 0, 0];
    for (const k of rSecs.values()) cnts[k]++;
    assert(cnts[0] >= 20 && cnts[1] >= 20 && cnts[2] >= 20, `Rotated flat compass must light balanced R/G/B, got ${JSON.stringify(cnts)}`);
  });
});
