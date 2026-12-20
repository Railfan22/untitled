// What surfaces are made of, up close: painted brick, floorboards, a scuffed
// stage floor, cloth. Worked out in the shader from where each point is in
// the room, so there are no pictures to load or stretch, and everything
// keeps its own colour (the detail only varies it).
//
// Floors also say how shiny they are in the picture's alpha channel, which
// main.js uses to put reflections on them.
import * as THREE from "three";
import "./shadow-atlas.js"; // it hooks the same shaders; keep its order

export const DETAIL = { brick: 1, stage: 2, cloth: 3, paint: 4, wood: 5 };
export function detailed(material, kind) {
  material.defines = { ...material.defines, DETAIL: DETAIL[kind] };
  return material;
}

THREE.ShaderChunk.lights_pars_begin += /* glsl */ `
#ifdef DETAIL
  float dHash( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
  float dNoise( vec2 p ) {
    vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( dHash( i ), dHash( i + vec2( 1, 0 ) ), f.x ), mix( dHash( i + vec2( 0, 1 ) ), dHash( i + vec2( 1, 1 ) ), f.x ), f.y );
  }
  float dFbm( vec2 p ) { return dNoise( p ) * 0.55 + dNoise( p * 2.3 + 7.1 ) * 0.28 + dNoise( p * 5.1 + 3.7 ) * 0.17; }
  // x: height (m), y: how light, z: added roughness. px: how much wall a pixel covers.
  vec3 detailAt( vec2 p, float px ) {
  #if DETAIL == 1
    vec2 size = vec2( 0.225, 0.075 );
    float row = floor( p.y / size.y );
    vec2 q = vec2( p.x / size.x + 0.5 * mod( row, 2.0 ), p.y / size.y ), cell = floor( q ), f = fract( q );
    vec2 edge = min( f, 1.0 - f ) * size;
    float brick = smoothstep( 0.003, 0.009 + px, min( edge.x, edge.y ) );
    float own = dHash( cell ), grain = dFbm( p * 45.0 );
    return vec3( brick * ( 0.006 + 0.003 * own ) + 0.002 * grain, mix( 0.72, 0.82 + 0.34 * own, brick ) * ( 0.86 + 0.28 * dFbm( p * 1.3 ) ), 0.0 );
  #elif DETAIL == 2
    vec2 q = p / vec2( 1.5, 30.0 ), f = fract( q );
    float joint = smoothstep( 0.0, 0.003 + px, min( f.x, 1.0 - f.x ) * 1.5 );
    float wear = dFbm( p * 0.9 ), scuff = smoothstep( 0.78, 1.0, dNoise( vec2( p.x * 14.0 + p.y * 5.0, p.y * 90.0 - p.x * 31.0 ) ) * ( 0.5 + 0.8 * dNoise( p * 1.7 ) ) );
    return vec3( 0.0012 * joint, ( 0.8 + 0.2 * joint ) * ( 0.84 + 0.32 * wear ) + 0.3 * scuff, 0.22 * ( wear - 0.5 ) + 0.16 * scuff );
  #elif DETAIL == 3
    return vec3( 0.0, 0.9 + 0.2 * dFbm( p * 60.0 ), 0.0 );
  #elif DETAIL == 4
    float brush = dFbm( vec2( p.x * 3.0, p.y * 11.0 ) );
    return vec3( 0.0007 * dFbm( p * 80.0 ), 0.93 + 0.14 * brush, 0.1 * ( brush - 0.5 ) );
  #else
    float strip = floor( p.y / 0.07 ), slide = dHash( vec2( strip, 3.0 ) ) * 5.0, along = p.x / 0.62 + slide;
    float board = floor( along ), fx = fract( along ), fy = fract( p.y / 0.07 );
    float gap = smoothstep( 0.0, 0.0011 + px, min( min( fx, 1.0 - fx ) * 0.62, min( fy, 1.0 - fy ) * 0.07 ) );
    float own = dHash( vec2( board, strip ) ), grain = dFbm( vec2( p.x * 5.0 + own * 40.0, p.y * 130.0 ) );
    return vec3( 0.0005 * gap, ( 0.72 + 0.28 * gap ) * ( 0.74 + 0.4 * own ) * ( 0.88 + 0.24 * grain ), 0.1 * ( own - 0.5 ) );
  #endif
  }
#endif`;

THREE.ShaderChunk.normal_fragment_maps += /* glsl */ `
#if defined( STANDARD ) && defined( DETAIL )
{
  vec3 dWorld = ( vec4( - vViewPosition, 0.0 ) * viewMatrix ).xyz + cameraPosition;
  vec3 dN = normalize( ( vec4( normal, 0.0 ) * viewMatrix ).xyz ), dA = abs( dN );
  // Flat on to whichever way the surface faces.
  vec3 dT = dA.x > max( dA.y, dA.z ) ? vec3( 0, 0, 1 ) : vec3( 1, 0, 0 );
  vec3 dB = dA.y >= max( dA.x, dA.z ) ? vec3( 0, 0, 1 ) : vec3( 0, 1, 0 );
  vec2 dP = vec2( dot( dWorld, dT ), dot( dWorld, dB ) );
  float px = max( length( dFdx( dP ) ), length( dFdy( dP ) ) );
  float dStep = max( 0.0015, px );
  vec3 dHere = detailAt( dP, px );
  // Too far away to see: fades out instead of shimmering.
  float dNear = 1.0 - smoothstep( 0.012, 0.05, px );
  float dShade = 1.0 - 0.75 * smoothstep( 0.03, 0.16, px );
  diffuseColor.rgb *= mix( 1.0, dHere.y, dShade );
  roughnessFactor = clamp( roughnessFactor + dHere.z * dShade, 0.05, 1.0 );
  if ( dNear > 0.0 ) {
    vec2 slope = vec2( detailAt( dP + vec2( dStep, 0.0 ), px ).x, detailAt( dP + vec2( 0.0, dStep ), px ).x ) - dHere.x;
    vec3 bumped = normalize( dN - dNear * ( dT * slope.x + dB * slope.y ) / dStep );
    normal = normalize( ( viewMatrix * vec4( bumped, 0.0 ) ).xyz );
  }
}
#endif`;

// 1 - shininess, for anything flat that faces up (0 shininess for the rest).
THREE.ShaderChunk.dithering_fragment += /* glsl */ `
#if defined( STANDARD ) && defined( OPAQUE )
  gl_FragColor.a = 1.0 - smoothstep( 0.97, 0.995, ( vec4( faceNormalForShadow, 0.0 ) * viewMatrix ).y ) * pow( 1.0 - clamp( roughnessFactor, 0.0, 1.0 ), 1.5 );
#endif`;

// The floor's reflection of everything else on screen: from each shiny point,
// step along the mirrored view until something's there. Rougher floors blur
// it, more the further away the thing is, as a real floor does.
export const REFLECTION_GLSL = /* glsl */ `
  uniform mat4 uProjection; uniform mat4 uProjectionInverse; uniform vec3 uUpInView; uniform float uReflect;
  vec3 viewAt(vec2 uv) { vec4 v = uProjectionInverse * vec4(uv * 2.0 - 1.0, texture2D(tDepth, uv).x * 2.0 - 1.0, 1.0); return v.xyz / v.w; }
  vec3 onScreen(vec3 p) { vec4 c = uProjection * vec4(p, 1.0); return vec3(c.xy / c.w * 0.5 + 0.5, c.w); }
  vec3 reflection(float shine) {
    vec3 p = viewAt(vUv), look = normalize(p);
    float facing = clamp(dot(-look, uUpInView), 0.0, 1.0);
    float strength = shine * (0.05 + 0.95 * pow(1.0 - facing, 4.0));
    if (strength < 0.004) return vec3(0.0);
    vec3 dir = reflect(look, uUpInView);
    float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float t = 0.04 + 0.05 * noise, last = 0.0, found = -1.0;
    for (int i = 0; i < 44; i++) {
      vec3 q = p + dir * t; vec3 s = onScreen(q);
      if (s.z <= 0.0 || s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) break;
      float behind = viewAt(s.xy).z - q.z;
      if (behind > 0.0 && behind < 0.08 + (t - last) * abs(dir.z) * 1.3) {
        float a = last, b = t;
        for (int k = 0; k < 5; k++) { float m = 0.5 * (a + b); vec3 r = p + dir * m; if (viewAt(onScreen(r).xy).z > r.z) b = m; else a = m; }
        // Narrowed down to something's outline in front, not to what was hit: keep the first answer.
        vec3 r = p + dir * b;
        found = abs(viewAt(onScreen(r).xy).z - r.z) < 0.15 ? b : t; break;
      }
      last = t; t += 0.05 + t * 0.11;
    }
    if (found < 0.0) return vec3(0.0);
    vec3 s = onScreen(p + dir * found);
    float rough = 1.0 - pow(shine, 0.667), spread = rough * rough * found * 0.55 / max(s.z, 0.1);
    vec3 sum = vec3(0.0); float a = noise * 6.2831853;
    for (int i = 0; i < 8; i++) {
      float r = sqrt((float(i) + 0.5) / 8.0) * spread; a += 2.3999632;
      vec2 uv = clamp(s.xy + vec2(cos(a) * r * 0.7, sin(a) * r * 1.4), 0.001, 0.999);
      sum += min(texture2D(tScene, uv).rgb + texture2D(tBeams, uv).rgb, vec3(4.0));
    }
    vec2 edge = smoothstep(vec2(0.0), vec2(0.08), s.xy) * smoothstep(vec2(0.0), vec2(0.08), 1.0 - s.xy);
    return sum / 8.0 * strength * edge.x * edge.y * uReflect;
  }
`;
