uniform sampler2D uBase, uEdge, uRaw;
uniform float p_levels, p_ink, p_edge, p_mono, uCompare, uSplit, uLineW;
void main(){
  if (uCompare > 0.5) {
    if (abs(v.x - uSplit) < uLineW) { gl_FragColor = vec4(1.0); return; }
    if (v.x < uSplit) { gl_FragColor = vec4(texture2D(uRaw, v).rgb, 1.0); return; }
  }
  vec3 c = texture2D(uBase, v).rgb; float L = lum(c);
  vec3 ch = clamp(c/max(L, 0.02), 0.0, 2.0);
  float f = L*p_levels;
  float Lq = (floor(f) + smoothstep(0.3, 0.7, fract(f)))/p_levels;
  vec3 col = Lq*mix(vec3(1.0), ch, 0.85*(1.0 - p_mono));
  vec4 e = texture2D(uEdge, v);
  float D = (e.r - 0.5)/3.0, R = e.g*0.5;
  float ink = 1.0 - smoothstep(-0.025, -0.006, D);
  col = mix(col, vec3(0.02, 0.02, 0.03), ink*p_ink);
  float lane = smoothstep(0.03, 0.08, R);
  col = mix(col, vec3(1.0, 0.85, 0.2), lane*p_edge);
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0); }
