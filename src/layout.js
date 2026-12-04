// Shared measurements of the little world. One unit is roughly "an arm's length".
export const GROUND = -2.2;        // the meadow floor (the viewer's eyes are at y = 0)
export const TULIP_DIST = 6;       // how far the tulip stands from the viewer
export const RING = 7;             // how far the photos float from the viewer
export const PHOTO_Y = 0.1;        // height of each photo's centre
export const DOLLY_PHOTO = 1.1;    // how far the camera leans in toward an open photo
export const STEP = Math.PI / 3;   // 6 stations around the circle: the tulip + 5 photos
export const TAU = Math.PI * 2;

// Signed shortest difference between two angles, in (-PI, PI].
export function angleDiff(a, b) {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
}

// Angle 0 looks at the tulip (-z); positive angles turn to the right.
export function pointAt(angle, radius, y, out) {
  return out.set(Math.sin(angle) * radius, y, -Math.cos(angle) * radius);
}
