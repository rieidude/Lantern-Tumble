// Ten sky / land / water palettes, one per PLACES entry (10 levels each).
// Numbers are 0xRRGGBB so Phaser Graphics can use them directly.
export const PLACE_PALETTES = [
  { // Bamboo Hollow — dusk teal with a warm horizon
    sky: [0x061428, 0x0f2c4d, 0x245a6b], horizon: 0xffb26b,
    hillsFar: 0x123a4f, hillsNear: 0x0c2738,
    moon: 0xfff1c9, moonHalo: 0xffd27d,
    ground: [0x2d6b55, 0x1b463d, 0x0e2a29],
    water: [0x2a7396, 0x17486b, 0x0d2c49],
    spark: 0xffe08a,
    tileTint: [0xffffff, 0xf1fff2, 0xe6f6e8, 0xdcf0e0],
  },
  { // Misty Terraces — lavender dusk
    sky: [0x12122e, 0x2a2858, 0x6a5a8f], horizon: 0xffb7d5,
    hillsFar: 0x2b2c5a, hillsNear: 0x1a1b41,
    moon: 0xfff6e8, moonHalo: 0xe8c7ff,
    ground: [0x3b6a66, 0x24454c, 0x122533],
    water: [0x4560a0, 0x2b3a76, 0x141f4d],
    spark: 0xffd9f0,
    tileTint: [0xffffff, 0xf4f1ff, 0xebf0ff, 0xe4f4f5],
  },
  { // Plum Orchard — plum / magenta twilight
    sky: [0x1a0a24, 0x45143c, 0x8a2f57], horizon: 0xff9e7a,
    hillsFar: 0x3a1638, hillsNear: 0x250d28,
    moon: 0xffe9d6, moonHalo: 0xffa3c7,
    ground: [0x3a7355, 0x244a3f, 0x12292b],
    water: [0x7a3a78, 0x4a2258, 0x24123a],
    spark: 0xffc6e0,
    tileTint: [0xffffff, 0xfbf0ff, 0xfff2f4, 0xeefbe9],
  },
  { // Stone Garden — slate blue and silver
    sky: [0x0a1018, 0x1c2636, 0x3c4c62], horizon: 0xcfd8e6,
    hillsFar: 0x263142, hillsNear: 0x161e2b,
    moon: 0xf4f7ff, moonHalo: 0xcfe0ff,
    ground: [0x3d6b66, 0x28494c, 0x152a31],
    water: [0x3a5c7e, 0x253f5e, 0x14263f],
    spark: 0xd9e8ff,
    tileTint: [0xffffff, 0xf2f7fb, 0xe9f1f4, 0xf3f9ee],
  },
  { // Reed Marsh — olive gold marsh evening
    sky: [0x0d1a12, 0x243a22, 0x556b32], horizon: 0xffcf72,
    hillsFar: 0x2a4226, hillsNear: 0x182a1a,
    moon: 0xfff0c2, moonHalo: 0xffd985,
    ground: [0x4c7a4c, 0x30553a, 0x1a3329],
    water: [0x33685f, 0x234a4c, 0x122e38],
    spark: 0xffe9a0,
    tileTint: [0xffffff, 0xf7fbe9, 0xf0f6df, 0xe9f4e6],
  },
  { // Moonlit Pines — deep blue night
    sky: [0x040a1c, 0x0c1e44, 0x1b3a6b], horizon: 0x9fc7ff,
    hillsFar: 0x102a4a, hillsNear: 0x081a30,
    moon: 0xf2f7ff, moonHalo: 0x9dc4ff,
    ground: [0x2a5e5a, 0x1a3e44, 0x0c2330],
    water: [0x2c5a91, 0x1a3767, 0x0d2046],
    spark: 0xd6e9ff,
    tileTint: [0xffffff, 0xeff6ff, 0xe4f1f4, 0xdcf0e4],
  },
  { // Hot Springs — amber / ember evening
    sky: [0x1d0d12, 0x4d1f24, 0x99432e], horizon: 0xffb35e,
    hillsFar: 0x3a1c20, hillsNear: 0x221013,
    moon: 0xffe0a8, moonHalo: 0xff9b52,
    ground: [0x4f6d4b, 0x334b3c, 0x1c2c2c],
    water: [0x8a4a3a, 0x5b2c37, 0x2f1830],
    spark: 0xffc67a,
    tileTint: [0xffffff, 0xfff3e6, 0xfff0e2, 0xf3f7e6],
  },
  { // Cloud Steps — high pastel blue
    sky: [0x0e2140, 0x274f86, 0x6c9bd1], horizon: 0xffe3c0,
    hillsFar: 0x35598a, hillsNear: 0x1d3760,
    moon: 0xfff7e6, moonHalo: 0xffe3ae,
    ground: [0x3b7a6d, 0x26565c, 0x143446],
    water: [0x3f7fb5, 0x2a568d, 0x193767],
    spark: 0xfff0c8,
    tileTint: [0xffffff, 0xf3fbff, 0xeaf6f7, 0xe6f7ea],
  },
  { // Snow Lantern Pass — icy slate
    sky: [0x0a1626, 0x203a5a, 0x5a7d9e], horizon: 0xe6f3ff,
    hillsFar: 0x365770, hillsNear: 0x20374d,
    moon: 0xf6fbff, moonHalo: 0xcfe9ff,
    ground: [0x4b7f80, 0x315d66, 0x1b3a48],
    water: [0x4c7ea6, 0x335d85, 0x1c3a5c],
    spark: 0xe9f6ff,
    tileTint: [0xffffff, 0xf4faff, 0xedf6f9, 0xf0fbf4],
  },
  { // Summit Festival — festive crimson night
    sky: [0x160714, 0x3f0f2c, 0x7c1f3e], horizon: 0xffb347,
    hillsFar: 0x3a1226, hillsNear: 0x220a18,
    moon: 0xffe9b8, moonHalo: 0xff9f5e,
    ground: [0x4e6a4e, 0x33483d, 0x1c2a2c],
    water: [0x7a2f52, 0x4a1c44, 0x25102e],
    spark: 0xffcf7a,
    tileTint: [0xffffff, 0xfff2f0, 0xffeef0, 0xf3fbe9],
  },
];

export function paletteIndexForLevel(level) {
  return Math.floor((level - 1) / 10) % PLACE_PALETTES.length;
}

export function paletteForLevel(level) {
  return PLACE_PALETTES[paletteIndexForLevel(level)];
}
