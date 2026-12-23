uniform sampler2D uSrc, uST; uniform vec2 uTs;
void main(){
  vec4 acc = texture2D(uSrc, v); float ws = 1.0;
  vec2 g0 = gradDir(texture2D(uST, v)); vec2 t0 = vec2(-g0.y, g0.x);
  for (int s = 0; s < 2; s++) {
    vec2 p = v; vec2 t = s == 0 ? t0 : -t0;
    for (int i = 1; i <= 8; i++) {
      vec2 g = gradDir(texture2D(uST, p)); vec2 t2 = vec2(-g.y, g.x);
      t = dot(t2, t) < 0.0 ? -t2 : t2;
      p += t*uTs;
      float x = float(i); float w = exp(-x*x/18.0);
      acc += texture2D(uSrc, p)*w; ws += w; } }
  gl_FragColor = acc/ws; }
