// How light leaves a fixture, in one place, so the beam in the haze and the
// pool it makes on stage are always the same light.
//
// Across the beam (r = 0 in the middle, 1 at the edge):
//   even   profiles and spots: a lens images a lit hole, so the field is flat,
//          a little hotter in the middle, with an edge set by focus
//   bell   pars, washes and fresnels: half as bright at the beam angle, a tenth
//          at the field angle (the edge)
// Along it: brightness falls with the square of the distance, measured from
// where the beam's edges would meet behind the lens, not from the lens. That's
// why a real beam leaves at the full width of its lens, and why a narrow one
// hardly fades with distance.
import * as THREE from "three";

export const PROFILE_GLSL = /* glsl */ `
  // r2 = r squared (nothing needs the root but the even field's edge).
  float beamProfile(float r2, float soft, float bell) {
    if (bell > 0.5) return exp(-2.3 * r2) * (1.0 - smoothstep(0.64, 1.0, r2));
    return (1.0 - smoothstep(1.0 - soft, 1.0, sqrt(r2))) * (1.0 - 0.35 * r2);
  }
`;

// Haze takes light out of a beam as well as showing it: this much per metre
// at full haze (the same figure BEAM_SCALE in main.js scatters).
export const HAZE_PER_METRE = 0.045;
export const throughHaze = (haze, metres) => Math.exp(-HAZE_PER_METRE * Math.max(0, haze) * Math.max(0, metres));

// How far behind the lens the beam's edges meet.
export const apexBehindLens = (lensRadius, halfAngle) => Math.min(6, lensRadius / Math.tan(Math.max(0.004, Math.min(1.45, halfAngle))));

// three.js spotlights fade with a plain smoothstep. Give them the profile
// above instead. A spotlight has only an angle and a penumbra to say which:
// BELL is a penumbra that makes its cosine -1, which no ordinary one does.
export const penumbraFor = (bell, angle, soft) => bell
  ? 1 - Math.PI / angle
  : 1 - Math.atan((1 - Math.max(0.02, Math.min(1, soft))) * Math.tan(angle)) / angle;

const plain = "return smoothstep( coneCosine, penumbraCosine, angleCosine );";
const chunk = THREE.ShaderChunk.lights_pars_begin;
if (chunk.includes(plain)) {
  THREE.ShaderChunk.lights_pars_begin = chunk
    .replace("float getSpotAttenuation(", `${PROFILE_GLSL}\nfloat tan2Of( const in float c ) { return max( 1e-9, 1.0 / max( c * c, 1e-8 ) - 1.0 ); }\nfloat getSpotAttenuation(`)
    .replace(plain, `if ( angleCosine <= coneCosine ) return 0.0;
      float edge2 = tan2Of( coneCosine );
      float r2 = tan2Of( angleCosine ) / edge2;
      if ( penumbraCosine < -0.5 ) return beamProfile( r2, 1.0, 1.0 );
      return beamProfile( r2, clamp( 1.0 - sqrt( tan2Of( penumbraCosine ) / edge2 ), 0.02, 1.0 ), 0.0 );`);
} else console.warn("Visualiser: three.js has changed its spotlights; pools keep its own soft edge");
