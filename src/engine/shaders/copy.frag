uniform sampler2D uSrc; void main(){ gl_FragColor = vec4(texture2D(uSrc, v).rgb, 1.0); }
