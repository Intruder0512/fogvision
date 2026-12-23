uniform sampler2D uSrc; uniform vec2 uTs;
float L(vec2 o){ return lum(texture2D(uSrc, v + o*uTs).rgb); }
void main(){
  float tl = L(vec2(-1.0, 1.0)), tc = L(vec2(0.0, 1.0)), tr = L(vec2(1.0, 1.0));
  float ml = L(vec2(-1.0, 0.0)),                         mr = L(vec2(1.0, 0.0));
  float bl = L(vec2(-1.0,-1.0)), bc = L(vec2(0.0,-1.0)), br = L(vec2(1.0,-1.0));
  vec2 g = vec2((tr + 2.0*mr + br) - (tl + 2.0*ml + bl), (tl + 2.0*tc + tr) - (bl + 2.0*bc + br));
  float m = length(g);
  vec2 u = m > 1e-5 ? g/m * sqrt(clamp(m*4.0, 0.0, 1.0)) : vec2(0.0);
  gl_FragColor = vec4(u.x*u.x, u.x*u.y*0.5 + 0.5, u.y*u.y, 1.0); }
