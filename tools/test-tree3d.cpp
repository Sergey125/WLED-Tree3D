// Host C++ UBSan test for WLED-Tree3D map storage and all 20 autonomous 3D effects.
// Compile: c++ -std=c++17 -O2 -Wall -Wextra -fsanitize=undefined,float-divide-by-zero -fno-sanitize-recover=all tools/test-tree3d.cpp -o /tmp/test-tree3d -lm
#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstdint>
#include <cstring>
#include <vector>

#include "../wled00/tree3d.h"
#include "../wled00/tree3d_effects.h"

static void testChecksum() {
  assert(Tree3D::ledChecksum(0) == 0);
  assert(Tree3D::ledChecksum(1) == 1);
  assert(Tree3D::ledChecksum(0x11) == 0);
  assert(Tree3D::ledChecksum(0x123) == ((0x1 ^ 0x2 ^ 0x3) & 0xF));
  for (uint16_t i = 0; i < 2048; ++i) {
    assert(Tree3D::ledChecksum(i) < 16);
  }
}

static void testDefaultCone() {
  float prevY = -1.0f;
  for (uint16_t i = 0; i < 200; ++i) {
    float x = 0, y = 0, z = 0;
    Tree3D::defaultConeCoord(i, 200, x, y, z);
    assert(std::isfinite(x) && std::isfinite(y) && std::isfinite(z));
    assert(y >= prevY);
    assert(y >= 0.0f && y <= 1.0f);
    prevY = y;
  }
  float x = 1, y = 1, z = 1;
  Tree3D::defaultConeCoord(0, 0, x, y, z);
  assert(std::isfinite(x) && std::isfinite(y) && std::isfinite(z));
}

static void testBinaryCodec() {
  Tree3D::MapStore store;
  // Reject malformed payloads
  std::vector<uint8_t> bad(10, 0);
  assert(!store.loadBinary(bad.data(), bad.size()));
  assert(!store.loadBinary(nullptr, 0));

  // Build a valid 300-LED TR3D map
  const uint16_t N = 300;
  std::vector<uint8_t> bin(sizeof(Tree3D::FileHeader) + N * sizeof(Tree3D::Point), 0);
  Tree3D::FileHeader h{};
  h.magic = Tree3D::FILE_MAGIC;
  h.version = Tree3D::FILE_VERSION;
  h.count = N;
  h.treeHeightCm = 185;
  h.medianErrX100 = 142;
  h.viewCount = 4;
  std::memcpy(bin.data(), &h, sizeof(h));

  for (uint16_t i = 0; i < N; ++i) {
    float x, y, z;
    Tree3D::defaultConeCoord(i, N, x, y, z);
    Tree3D::Point p{};
    p.x = Tree3D::quantizeCoord(x);
    p.y = Tree3D::quantizeCoord(y);
    p.z = Tree3D::quantizeCoord(z);
    if (i % 15 == 0) {
      p.flags = Tree3D::FLAG_MAPPED | Tree3D::FLAG_INTERPOLATED;
      p.views = 0;
    } else if (i % 29 == 0) {
      p.flags = 0; // unmapped gap
      p.views = 0;
    } else {
      p.flags = Tree3D::FLAG_MAPPED;
      p.views = 3;
    }
    std::memcpy(bin.data() + sizeof(h) + i * sizeof(p), &p, sizeof(p));
  }

  assert(store.loadBinary(bin.data(), bin.size()));
  assert(store.loaded);
  assert(!store.flatMode); // 360° default cone must stay cylindrical
  assert(store.revision == 1);
  assert(store.header.count == N);
  assert(store.header.treeHeightCm == 185);
  assert(store.header.mappedCount + store.header.interpCount < N);

  // Verify front-only flat matrix auto-detection and planar U projection
  {
    const uint16_t M = 80;
    std::vector<uint8_t> fbin(sizeof(Tree3D::FileHeader) + M * sizeof(Tree3D::Point), 0);
    Tree3D::FileHeader fh{};
    fh.magic = Tree3D::FILE_MAGIC; fh.version = Tree3D::FILE_VERSION; fh.count = M; fh.treeHeightCm = 150; fh.viewCount = 2;
    std::memcpy(fbin.data(), &fh, sizeof(fh));
    for (uint16_t i = 0; i < M; ++i) {
      const int row = i / 8, col = i % 8;
      const float y = 0.06f + 0.86f * (float(row) / 9.0f);
      const float w = 0.36f * (1.0f - 0.75f * y);
      const float x = (float(col) / 7.0f - 0.5f) * 2.0f * w;
      const float z = 0.14f + 0.04f * (1.0f - fabsf(x) / 0.36f);
      Tree3D::Point p{Tree3D::quantizeCoord(x), Tree3D::quantizeCoord(y), Tree3D::quantizeCoord(z), Tree3D::FLAG_MAPPED, 2};
      std::memcpy(fbin.data() + sizeof(fh) + i * sizeof(p), &p, sizeof(p));
    }
    Tree3D::MapStore fstore;
    assert(fstore.loadBinary(fbin.data(), fbin.size()));
    assert(fstore.flatMode);
    assert(fstore.densityScale > 1.15f); // sparse 80-LED matrix auto-boosts feature width
    const float uLeft = fstore.mapSurfaceU(-0.34f, 0.14f, 0.0f);
    const float uMid  = fstore.mapSurfaceU( 0.00f, 0.18f, 0.0f);
    const float uRight= fstore.mapSurfaceU( 0.34f, 0.14f, 0.0f);
    assert(uLeft < 0.15f && uMid > 0.42f && uMid < 0.58f && uRight > 0.85f);
    // Verify cone-fitted mapTextU spans full [0..1] on BOTH wide base AND narrow upper rows
    const float uBotL = fstore.mapTextU(-0.33f, 0.08f, 0.14f, 0.0f);
    const float uBotR = fstore.mapTextU( 0.33f, 0.08f, 0.14f, 0.0f);
    const float uTopL = fstore.mapTextU(-0.18f, 0.65f, 0.14f, 0.0f);
    const float uTopR = fstore.mapTextU( 0.18f, 0.65f, 0.14f, 0.0f);
    assert(uBotL < 0.12f && uBotR > 0.88f && uTopL < 0.15f && uTopR > 0.85f);
    // Also verify all 25 effects render cleanly on flatMode sparse matrix without NaN/UB
    for (uint8_t s = 0; s < Tree3DEffects::Count; ++s) {
      uint32_t nonZero = 0;
      Tree3DEffects::render(fstore, M, 4500u, 128u, 128u, Tree3DEffects::Scene(s),
        [&](uint16_t, uint32_t col) { if (col) nonZero++; }, 0, M);
      assert(nonZero > 0);
    }
  }

  // Round-trip serialization
  std::vector<uint8_t> re = store.serializeBinary();
  assert(re.size() == bin.size());
  Tree3D::MapStore store2;
  assert(store2.loadBinary(re.data(), re.size()));
  assert(store2.revision == 1);
  assert(store2.header.mappedCount == store.header.mappedCount);
  assert(store2.header.interpCount == store.header.interpCount);
  store2.clear();
  assert(!store2.loaded && store2.revision == 2);

  // Verify wrong magic & truncated size fail
  re[0] ^= 0xFF;
  assert(!store2.loadBinary(re.data(), re.size()));
  re[0] ^= 0xFF;
  assert(!store2.loadBinary(re.data(), re.size() - 8));

  // Verify getCoord on mapped and unmapped indices
  float x, y, z;
  bool mapped = false;
  assert(store.getCoord(1, N, x, y, z, mapped) && mapped);
  assert(!store.getCoord(29, N, x, y, z, mapped) && !mapped);
  assert(std::isfinite(x) && std::isfinite(y) && std::isfinite(z));
}

static void testAllEffects() {
  static_assert(Tree3DEffects::Count == 25, "Expected 25 Tree3D effects");

  Tree3D::MapStore emptyMap;
  Tree3D::MapStore customMap;
  {
    const uint16_t N = 298;
    std::vector<uint8_t> bin(sizeof(Tree3D::FileHeader) + N * sizeof(Tree3D::Point), 0);
    Tree3D::FileHeader h{};
    h.magic = Tree3D::FILE_MAGIC;
    h.version = Tree3D::FILE_VERSION;
    h.count = N;
    h.treeHeightCm = 180;
    h.viewCount = 4;
    std::memcpy(bin.data(), &h, sizeof(h));
    for (uint16_t i = 0; i < N; ++i) {
      float x, y, z;
      Tree3D::defaultConeCoord(i, N, x, y, z);
      Tree3D::Point p{
        Tree3D::quantizeCoord(x), Tree3D::quantizeCoord(y), Tree3D::quantizeCoord(z),
        Tree3D::FLAG_MAPPED, 3
      };
      std::memcpy(bin.data() + sizeof(h) + i * sizeof(p), &p, sizeof(p));
    }
    assert(customMap.loadBinary(bin.data(), bin.size()));
  }

  const uint16_t counts[] = {1, 12, 100, 298, 512};
  const uint32_t times[] = {0u, 333u, 4500u, 27500u, 0x7FFFFFFFu};
  const uint8_t speeds[] = {0, 128, 255};
  const uint8_t intens[] = {0, 128, 255};

  for (int sc = 0; sc < Tree3DEffects::Count; ++sc) {
    uint64_t litSum = 0;
    for (uint16_t cnt : counts) {
      for (uint32_t tm : times) {
        uint16_t emitted = 0;
        const auto& map = (cnt == 298) ? customMap : emptyMap;
        Tree3DEffects::render(
          map, cnt, tm, speeds[sc % 3], intens[(sc + 1) % 3],
          Tree3DEffects::Scene(sc),
          [&](uint16_t idx, uint32_t col) {
            assert(idx < cnt);
            assert((col & 0xFF000000u) == 0);
            litSum += ((col >> 16) & 0xFFu) + ((col >> 8) & 0xFFu) + (col & 0xFFu);
            emitted++;
          }
        );
        assert(emitted == cnt);
      }
    }
    assert(litSum > 0);
  }

  // Test non-zero segment offset rendering
  uint16_t segEmitted = 0;
  Tree3DEffects::render(
    customMap, 50, 1234, 128, 128, Tree3DEffects::Spiral,
    [&](uint16_t i, uint32_t col) {
      assert(i < 50);
      assert((col & 0xFF000000u) == 0);
      segEmitted++;
    },
    100, 298
  );
  assert(segEmitted == 50);
}

int main() {
  testChecksum();
  testDefaultCone();
  testBinaryCodec();
  testAllEffects();
  std::printf("PASS: Tree3D C++ tests (%d effects, TR3D binary codec, cone fallback)\n",
              int(Tree3DEffects::Count));
  return 0;
}
