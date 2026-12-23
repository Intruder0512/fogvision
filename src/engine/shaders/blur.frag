uniform sampler2D uSrc; uniform vec2 uDir;
void main(){
  vec4 c = texture2D(uSrc, v) * 0.2270270;
  c += texture2D(uSrc, v + uDir*1.3846) * 0.3162162; c += texture2D(uSrc, v - uDir*1.3846) * 0.3162162;
  c += texture2D(uSrc, v + uDir*3.2308) * 0.0702703; c += texture2D(uSrc, v - uDir*3.2308) * 0.0702703;
  gl_FragColor = c; }
