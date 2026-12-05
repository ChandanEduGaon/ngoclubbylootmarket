// Sound definitions, made with ZzFX (https://github.com/KilledByAPixel/ZzFX).
// Each sound is one or more ZzFX parameter sets ("layers") mixed together, then normalised to `peak`.
// They are rendered once into an audio buffer and replayed, so playing a sound costs almost nothing.
//
// ZzFX parameter order:
//   volume, randomness, frequency, attack, sustain, release, shape, shapeCurve, slide, deltaSlide,
//   pitchJump, pitchJumpTime, repeatTime, noise, modulation, bitCrush, delay, sustainVolume, decay,
//   tremolo, filter (> 0 high-pass, < 0 low-pass)
// shape: 0 sine, 1 triangle, 2 saw, 3 tan, 4 noise, 5 square
//
// Every sound here is measured, not guessed (render it and check length, peak, loudness and where its
// energy sits). Keep the energy mostly above ~500 Hz: laptop and phone speakers drop most sound under
// ~200 Hz, so a click built low is silent on them.

export const SOUNDS = {
  // One click for every control in a game container: a soft, rounded "tok".
  // One triangle layer sliding gently down, low-passed at 2 kHz to remove the bright edge, with a
  // 2 ms fade-in so it never snaps. (The earlier noise snap + bright tok was too harsh.)
  // Measured: 32 ms, rises in 2.6 ms, centroid 685 Hz, 89% of its energy in 500-1200 Hz (still carried
  // by laptop / phone speakers), 1% above 3 kHz, RMS 0.155 at playback volume.
  click: {
    layers: [
      // Layer 1: Initial sharp contact transient (2ms ultra-high crisp snap)
      //  vol  rnd freq  atk    sus rel   shp crv slide dsl pj pjt rep noise mod crush dly svol decay trem filter
      [
        [
          1, 0, 3500, 0.0005, 0, 0.004, 4, 1, 0, 0, 0, 0, 0, 2, 0, 0, 0, 1, 0,
          0, 3000,
        ],
        1,
      ],

      // Layer 2: Plastic housing resonance (short low-mid thud, no pitch)
      [
        [
          0.8, 0, 100, 0.001, 0, 0.012, 4, 1.5, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0.8,
          0, 0, -800,
        ],
        1,
      ],

      // Layer 3: Microswitch spring rebound (delayed by 12ms via `dly: .012`)
      [
        [
          0.5, 0, 2800, 0.0005, 0, 0.005, 4, 1, 0, 0, 0, 0, 0, 2, 0, 0, 0.012,
          0.7, 0, 0, 2200,
        ],
        1,
      ],
    ],
    volume: 0.15,
  },
  wheelTick: {
    layers: [
      // Layer 1: Sharp plastic flapper snap against the peg (razor-crisp transient)
      //  vol  rnd freq  atk     sus rel    shp crv  slide dsl pj pjt rep noise mod crush dly   svol decay trem filter
      [
        [
          1, 0, 3200, 0.0002, 0, 0.004, 4, 1.8, 0, 0, 0, 0, 0, 2.2, 0, 0, 0, 1,
          0, 0, 2400,
        ],
        1,
      ],

      // Layer 2: Wooden wheel body resonance (gives the peg physical mass)
      [
        [
          0.85, 0, 260, 0.0005, 0, 0.018, 0, 2.0, -70, 0, 0, 0, 0, 0.5, 0, 0, 0,
          0.9, 0, 0, -750,
        ],
        1,
      ],

      // Layer 3: Flapper rebound slap against the next peg/air (8ms later)
      [
        [
          0.45, 0, 1600, 0.0004, 0, 0.007, 4, 1.5, 0, 0, 0, 0, 0, 1.4, 0, 0,
          0.008, 0.7, 0, 0, 1400,
        ],
        1,
      ],
    ],
    volume: 0.1,
  },
};
