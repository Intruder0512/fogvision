uniform sampler2D uAcc, uRaw, uMean, uDev; uniform vec2 uTs; uniform float uA;
uniform float p_omega, p_cgain, p_flat, p_expo, p_gam, p_dn, p_edge, p_mono, p_sat;
uniform float uCompare, uSplit, uLineW;
float L(vec2 o){ return lum(texture2D(uAcc, v + o*uTs).rgb); }
void main(){
  if (uCompare > 0.5) {
    if (abs(v.x - uSplit) < uLineW) { gl_FragColor = vec4(1.0); return; }
    if (v.x < uSplit) { gl_FragColor = vec4(texture2D(uRaw, v).rgb, 1.0); return; }
  }
  vec3 c = texture2D(uAcc, v).rgb;
  vec3 I = c;
  if (p_dn > 0.001) {
    vec3 n = texture2D(uAcc, v + vec2( 2.0, 0.0)*uTs).rgb + texture2D(uAcc, v + vec2(-2.0, 0.0)*uTs).rgb
           + texture2D(uAcc, v + vec2( 0.0, 2.0)*uTs).rgb + texture2D(uAcc, v + vec2( 0.0,-2.0)*uTs).rgb
           + texture2D(uAcc, v + vec2( 1.0, 1.0)*uTs).rgb + texture2D(uAcc, v + vec2(-1.0, 1.0)*uTs).rgb
           + texture2D(uAcc, v + vec2( 1.0,-1.0)*uTs).rgb + texture2D(uAcc, v + vec2(-1.0,-1.0)*uTs).rgb;
    I = mix(c, n/8.0, p_dn*0.7);
  }
  float Y = lum(I);
  vec3 chroma = clamp(I / max(Y, 0.02), 0.0, 2.0);
  vec4 m = texture2D(uMean, v);
  float dark = m.r, mean = m.g;
  float dev = texture2D(uDev, v).r / 4.0;
  float t = clamp(1.0 - p_omega*dark/uA, 0.12, 1.0);
  float J = (Y - uA)/t + uA;
  float mJ = (mean - uA)/t + uA;
  float dJ = dev/t;
  float lit = smoothstep(0.025, 0.12, mean);
  float g = mix(1.0, clamp(0.075/(dJ + 0.004), 1.0, p_cgain), lit);
  float mOut = mix(mJ, 0.42, p_flat*lit);
  float Yo = mOut + (J - mJ)*g;
  vec3 K = Yo * max(mix(vec3(1.0), chroma, p_sat*(1.0 - p_mono)), 0.0);
  K = pow(clamp(K*p_expo, 0.0, 1.0), vec3(p_gam));
  if (p_edge > 0.001) {
    float s = 1.5;
    float tl = L(vec2(-s, s)), tc = L(vec2(0.0, s)), tr = L(vec2(s, s));
    float ml = L(vec2(-s, 0.0)),                       mr = L(vec2(s, 0.0));
    float bl = L(vec2(-s,-s)), bc = L(vec2(0.0,-s)), br = L(vec2(s,-s));
    float gx = (tr + 2.0*mr + br) - (tl + 2.0*ml + bl);
    float gy = (tl + 2.0*tc + tr) - (bl + 2.0*bc + br);
    float mag = length(vec2(gx, gy)) * g;
    float e = smoothstep(0.16, 0.45, mag) * lit;
    K = mix(K, vec3(1.0, 0.82, 0.15), e*p_edge);
  }
  gl_FragColor = vec4(K, 1.0);
}
