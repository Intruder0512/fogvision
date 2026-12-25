// Turns the camera picture upright. uX and uY say where "right" and "up" lie in the source.
uniform sampler2D uSrc; uniform vec2 uX; uniform vec2 uY;
void main(){
  vec2 c = v - 0.5;
  gl_FragColor = vec4(texture2D(uSrc, 0.5 + c.x*uX + c.y*uY).rgb, 1.0);
}
