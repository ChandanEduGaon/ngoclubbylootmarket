// Sky Jet's aircraft, drawn in code (no image file) and rendered once to an
// offscreen canvas so each frame is a single cheap drawImage.
//
// Style (CLAUDE.md "Canvas game art"): stylised 2D glossy cel-shaded game art,
// mature and sleek, not cute. A sharp, swept fighter silhouette with hard-edged
// cel shading (base / one shadow tone / one light tone), one crisp specular
// highlight per form, a lit chine edge, an even dark outline and violet accents.
// No faces or cute details. The exhaust flame is NOT part of the art:
// CrashCanvas draws a live flame at JET_NOZZLE.

const W = 520; // artwork space
const H = 220;
const SCALE = 2; // render at 2x for crisp edges on high-DPR screens

// Geometry in artwork fractions (same convention the canvas expects):
// anchor = point that rides the curve tip; nozzle = centre of the engine exit.
export const JET_ANCHOR = { x: 290 / W, y: 112 / H };
export const JET_NOZZLE = { x: 40 / W, y: 112 / H };
export const JET_ANGLE = 0; // nose points right
export const JET_WIDTH = 170; // on-screen width at scale 1 (px)

const INK = 'rgba(12,11,24,0.92)';
const OUT = 2.6; // outline width (artwork px)

// palettes: [base, shadow, light]
const HULL = ['#c9cee2', '#7a81a3', '#f3f5fc'];
const HULL_DARK = ['#8f95b3', '#585e80', '#b8bdd3'];
const GLASS = ['#2a3263', '#181d42', '#5b6cc2'];
const VIOLET = '#8b5cf6';
const VIOLET_LIGHT = '#b39bff';

function poly(x, pts) {
  x.beginPath();
  x.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) x.lineTo(pts[i][0], pts[i][1]);
  x.closePath();
}

/** Hard-edged cel shading inside `shape`: base fill, a shadow band below
 *  `shadowY` and a light band above `lightY` (straight hard edges), then outline. */
function cel(x, shape, [base, shadow, light], shadowY, lightY) {
  x.save();
  shape(); x.clip();
  x.fillStyle = base; x.fillRect(0, 0, W, H);
  x.fillStyle = shadow; x.fillRect(0, shadowY, W, H - shadowY);
  x.fillStyle = light; x.fillRect(0, 0, W, lightY);
  x.restore();
  shape();
  x.lineWidth = OUT; x.strokeStyle = INK; x.stroke();
}

function line(x, pts, width, color) {
  x.beginPath();
  x.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) x.lineTo(pts[i][0], pts[i][1]);
  x.lineWidth = width; x.strokeStyle = color; x.stroke();
}

function drawJet(x) {
  x.lineJoin = 'round';
  x.lineCap = 'round';

  // ── far side (behind the fuselage) ──
  cel(x, () => poly(x, [[300, 102], [232, 58], [262, 54], [344, 98]]), HULL_DARK, 86, 66);   // far wing
  cel(x, () => poly(x, [[104, 96], [86, 40], [110, 38], [152, 94]]), HULL_DARK, 78, 52);     // far tail

  // ── engine nozzle ──
  x.beginPath(); x.ellipse(46, 112, 10, 16, 0, 0, Math.PI * 2);
  x.fillStyle = '#3d4160'; x.fill();
  x.lineWidth = OUT; x.strokeStyle = INK; x.stroke();
  x.globalAlpha = 0.55;
  for (let i = -2; i <= 2; i++) line(x, [[46, 112 + i * 5.5], [38, 112 + i * 6]], 1, INK); // petals
  x.globalAlpha = 1;

  // ── fuselage: long, sharp-nosed ──
  const hull = () => poly(x, [
    [42, 100], [120, 94], [220, 88], [330, 86], [420, 93], [478, 104], [512, 112],
    [478, 119], [420, 126], [330, 134], [220, 136], [120, 131], [42, 124],
  ]);
  cel(x, hull, HULL, 116, 96);
  // lit chine edge running back from the nose
  line(x, [[508, 112], [460, 108], [380, 104], [260, 104], [150, 106]], 2, 'rgba(255,255,255,0.7)');
  // panel lines
  x.globalAlpha = 0.4;
  for (const px of [140, 205, 270, 440]) line(x, [[px, 92], [px - 3, 132]], 1.1, INK);
  x.globalAlpha = 1;
  // violet accent stripe + its light edge
  x.save(); hull(); x.clip();
  poly(x, [[120, 120], [300, 124], [470, 115], [470, 121], [300, 131], [120, 127]]);
  x.fillStyle = VIOLET; x.fill();
  line(x, [[120, 120], [300, 124], [470, 115]], 1.6, VIOLET_LIGHT);
  x.restore();
  hull(); x.lineWidth = OUT; x.strokeStyle = INK; x.stroke();
  // spine specular
  line(x, [[150, 96], [250, 90], [340, 89], [410, 95]], 3.5, 'rgba(255,255,255,0.95)');

  // ── air intake under the canopy ──
  cel(x, () => poly(x, [[300, 104], [352, 102], [358, 118], [306, 120]]), ['#1d1f34', '#111222', '#34375a'], 114, 106);

  // ── canopy: angular tinted glass ──
  const canopy = () => poly(x, [[330, 90], [366, 68], [418, 70], [454, 96], [392, 98]]);
  cel(x, canopy, GLASS, 90, 78);
  line(x, [[350, 84], [372, 72], [400, 72]], 2.5, 'rgba(255,255,255,0.85)'); // glint
  line(x, [[400, 69], [396, 97]], 1.4, INK);                                 // frame

  // ── near tail fin (canted) with violet tip ──
  const tail = () => poly(x, [[110, 102], [76, 28], [106, 26], [170, 100]]);
  cel(x, tail, HULL, 76, 46);
  x.save(); tail(); x.clip();
  poly(x, [[70, 22], [112, 22], [116, 36], [80, 38]]); x.fillStyle = VIOLET; x.fill();
  x.restore();
  tail(); x.lineWidth = OUT; x.strokeStyle = INK; x.stroke();
  line(x, [[106, 96], [80, 36]], 1.6, 'rgba(255,255,255,0.65)'); // leading-edge light

  // ── main wing (near side), swept, violet leading edge ──
  const wing = () => poly(x, [[290, 124], [188, 194], [234, 196], [340, 128]]);
  cel(x, wing, HULL, 168, 140);
  x.save(); wing(); x.clip();
  poly(x, [[290, 124], [188, 194], [198, 196], [300, 126]]); x.fillStyle = VIOLET; x.fill();
  x.restore();
  wing(); x.lineWidth = OUT; x.strokeStyle = INK; x.stroke();
  // wing-tip navigation light
  x.beginPath(); x.arc(212, 194, 2.8, 0, Math.PI * 2); x.fillStyle = '#7cf0b0'; x.fill();

  // ── horizontal stabiliser ──
  cel(x, () => poly(x, [[120, 126], [86, 160], [114, 162], [168, 126]]), HULL_DARK, 148, 134);

  // ── hot core (the flame comes out of here) ──
  x.beginPath(); x.ellipse(41, 112, 4.5, 9, 0, 0, Math.PI * 2);
  x.fillStyle = '#ffb347'; x.fill();
  x.beginPath(); x.ellipse(40, 112, 2.4, 5, 0, 0, Math.PI * 2);
  x.fillStyle = '#fff4d8'; x.fill();
}

let cached = null;

/** Same promise interface the canvas used for the old image sprite. */
export function loadJetSprite() {
  if (!cached) {
    const c = document.createElement('canvas');
    c.width = W * SCALE;
    c.height = H * SCALE;
    const x = c.getContext('2d');
    x.scale(SCALE, SCALE);
    drawJet(x);
    cached = c;
  }
  return Promise.resolve(cached);
}
