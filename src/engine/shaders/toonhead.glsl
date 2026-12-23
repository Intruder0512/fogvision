vec2 gradDir(vec4 t){ float E = t.r, F = t.g*2.0 - 1.0, G = t.b;
  float d = sqrt((E-G)*(E-G) + 4.0*F*F); float l1 = 0.5*(E + G + d);
  vec2 g = vec2(l1 - G, F); float n = length(g);
  if (n < 1e-4) return E >= G ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  return g / n; }
