uniform sampler2D uSrc, uMean; uniform vec2 uTs;
void main(){ float s = 0.0;
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
    vec2 uv = v + (vec2(float(i), float(j)) - 1.5) * 2.0 * uTs;
    s += abs(lum(texture2D(uSrc, uv).rgb) - texture2D(uMean, uv).g); }
  gl_FragColor = vec4(clamp(s/16.0*4.0, 0.0, 1.0), 0.0, 0.0, 1.0); }
