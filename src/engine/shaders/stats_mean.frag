uniform sampler2D uSrc; uniform vec2 uTs;
void main(){ float d = 0.0, l = 0.0;
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
    vec2 o = (vec2(float(i), float(j)) - 1.5) * 2.0;
    vec3 c = texture2D(uSrc, v + o*uTs).rgb;
    d += min(c.r, min(c.g, c.b)); l += lum(c); }
  gl_FragColor = vec4(d/16.0, l/16.0, 0.0, 1.0); }
