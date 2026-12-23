uniform sampler2D uFrame, uPrev; uniform float uK;
void main(){ vec3 f = texture2D(uFrame, v).rgb; vec3 a = texture2D(uPrev, v).rgb;
  gl_FragColor = vec4(mix(a, f, uK), 1.0); }
