// From Fog Vision (https://github.com/nsisodiya/fog-vision)
// Copyright (c) 2026 Narendra Sisodiya. MIT License.
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v;
float lum(vec3 c){ return dot(c, vec3(0.299,0.587,0.114)); }
