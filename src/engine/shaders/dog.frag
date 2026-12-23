uniform sampler2D uSrc, uST; uniform vec2 uTs;
float Ls(vec2 o){ return lum(texture2D(uSrc, v + o*uTs).rgb); }
void main(){
  vec2 g = gradDir(texture2D(uST, v));
  float s1 = 0.0, w1 = 0.0, s2 = 0.0, w2 = 0.0;
  for (int i = -5; i <= 5; i++) {
    float x = float(i); float l = Ls(g*x);
    float a = exp(-x*x*0.5), b = exp(-x*x/5.12);
    s1 += l*a; w1 += a; s2 += l*b; w2 += b; }
  float D = s1/w1 - s2/w2;
  float L0 = Ls(vec2(0.0));
  float r1 = min(L0 - Ls(g*2.5), L0 - Ls(-g*2.5));
  float r2 = min(L0 - Ls(g*6.0), L0 - Ls(-g*6.0));
  gl_FragColor = vec4(clamp(D*3.0 + 0.5, 0.0, 1.0), clamp(max(r1, r2)*2.0, 0.0, 1.0), 0.0, 1.0); }
