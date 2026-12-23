// From Fog Vision (https://github.com/nsisodiya/fog-vision)
// Copyright (c) 2026 Narendra Sisodiya. MIT License.
attribute vec2 p;
varying vec2 v;
void main(){
  v = p*0.5+0.5;
  gl_Position = vec4(p,0.0,1.0);
}
