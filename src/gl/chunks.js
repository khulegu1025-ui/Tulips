// GLSL snippets shared by several materials.

export const NOISE = /* glsl */ `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
vec3 hash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + 17.1;
    a *= 0.5;
  }
  return s;
}
`;

// The sky changes with direction: night behind the tulip, dawn on the far side.
// uDawn (0..1) lets the morning spread over the whole sky at the end.
export const SKY = /* glsl */ `
uniform float uDawn;
float skyDay(vec3 dir) {
  float az = atan(dir.x, -dir.z);
  float day = 0.5 - 0.5 * cos(az);
  return clamp(day + uDawn * 0.62 * (1.0 - day), 0.0, 1.0);
}
vec3 skyColor(vec3 dir) {
  float day = skyDay(dir);
  vec3 nightZen = vec3(0.004, 0.004, 0.016);
  vec3 nightHor = vec3(0.050, 0.028, 0.115);
  vec3 roseHor  = vec3(0.380, 0.120, 0.270);
  vec3 dawnHor  = vec3(0.950, 0.470, 0.330);
  vec3 dawnZen  = vec3(0.070, 0.060, 0.200);
  vec3 hor = mix(nightHor, roseHor, smoothstep(0.15, 0.62, day));
  hor = mix(hor, dawnHor, smoothstep(0.6, 1.0, day));
  vec3 zen = mix(nightZen, dawnZen, smoothstep(0.2, 1.0, day));
  float t = smoothstep(-0.03, 0.62, dir.y);
  vec3 c = mix(hor, zen, pow(t, 0.55));
  vec3 sunDir = normalize(vec3(0.0, -0.05, 1.0));
  float sd = max(dot(dir, sunDir), 0.0);
  c += vec3(1.0, 0.55, 0.32) * (pow(sd, 30.0) * 0.2 + pow(sd, 3.0) * 0.08) * smoothstep(0.35, 1.0, day);
  return c;
}
`;

// Soft pools of light on the ground under the tulip and under each open photo.
export const POOLS = /* glsl */ `
uniform vec3 uPools[6];
uniform vec3 uPoolCol[6];
vec3 poolLight(vec3 w) {
  vec3 l = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    vec2 d = w.xz - uPools[i].xy;
    l += uPoolCol[i] * exp(-dot(d, d) / uPools[i].z);
  }
  return l;
}
`;

// Fragment for soft round glowing points (additive).
export const GLOW_POINT_FRAG = /* glsl */ `
varying float vA;
varying vec3 vC;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = pow(max(1.0 - d, 0.0), 1.8) * vA;
  if (a < 0.002) discard;
  gl_FragColor = vec4(vC * a, 1.0);
}
`;
