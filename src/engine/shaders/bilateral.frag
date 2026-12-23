uniform sampler2D uSrc, uST; uniform vec2 uTs; uniform float uAlong, uSr;
void main(){
  vec2 g = gradDir(texture2D(uST, v));
  vec2 d = uAlong > 0.5 ? vec2(-g.y, g.x) : g;
  float st = uAlong > 0.5 ? 1.5 : 1.0, sig = uAlong > 0.5 ? 4.0 : 2.0;
  float k = 1.0/(2.0*uSr*uSr);
  vec3 c = texture2D(uSrc, v).rgb, s = c; float ws = 1.0;
  for (int i = 1; i <= 5; i++) {
    float x = float(i)*st; float wsp = exp(-x*x/(2.0*sig*sig));
    vec3 a = texture2D(uSrc, v + d*x*uTs).rgb, b = texture2D(uSrc, v - d*x*uTs).rgb;
    vec3 da = a - c, db = b - c;
    float wa = wsp*exp(-dot(da, da)*k), wb = wsp*exp(-dot(db, db)*k);
    s += a*wa + b*wb; ws += wa + wb; }
  gl_FragColor = vec4(s/ws, 1.0); }
