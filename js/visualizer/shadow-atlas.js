// Shadows for every stage light.
//
// three.js gives each shadow-casting light a texture of its own, and a GPU
// only allows 16 in a shader, so no more than a handful of lights could cast
// one. Here they share a single big depth texture instead, one tile each:
// every lit surface (the patched chunk below) and every beam in the haze
// (beam.js) looks its light up in the same texture.
//
// A tile is redrawn when its light moves or the set does, a few per frame
// when lots are moving. Each covers a little more than the light's cone, and
// keeps the matrix it was drawn with, so one that's a frame or two old still
// puts the shadows in the right place.
import * as THREE from "three";

export const MAX_LIGHTS = 72; // the pool's 64, and the work lights
const MARGIN = 1.22;

const matrices = Array.from({ length: MAX_LIGHTS }, () => new THREE.Matrix4().set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0));
export const shadowUniforms = {
  uShadowAtlas: { value: null },
  uShadowMatrices: { value: matrices }, // in the order three.js numbers the spotlights; all zero = no shadow
  uShadowSoft: { value: 0.0006 }
};

// Every lit material gets the atlas. (three.js calls this for each material
// it compiles; the uniforms are the shared objects, so they stay live.)
const before = "getSpotLightInfo( spotLight, geometryPosition, directLight );";
const chunk = THREE.ShaderChunk.lights_fragment_begin;
if (chunk.includes(before)) {
  THREE.ShaderChunk.lights_pars_begin += /* glsl */ `
#if NUM_SPOT_LIGHTS > 0
  uniform highp sampler2DShadow uShadowAtlas;
  uniform mat4 uShadowMatrices[ NUM_SPOT_LIGHTS ];
  uniform float uShadowSoft;
  float atlasShadow( const in mat4 m, const in vec3 world, const in vec3 normal, const in vec3 toLight, const in vec2 turn ) {
    if ( m[ 3 ][ 3 ] == 0.0 && m[ 0 ][ 3 ] == 0.0 && m[ 1 ][ 3 ] == 0.0 && m[ 2 ][ 3 ] == 0.0 ) return 1.0;
    // Off the surface a little, more where the light grazes it, so nothing shades itself.
    float slope = 1.0 - saturate( dot( normal, toLight ) );
    vec4 s = m * vec4( world + normal * ( 0.012 + 0.05 * slope ), 1.0 );
    vec3 c = s.xyz / s.w;
    c.z -= 0.00012;
    if ( s.w <= 0.0 || c.z >= 1.0 ) return 1.0;
    vec2 a = turn * uShadowSoft, b = vec2( - a.y, a.x ) * 0.6;
    return 0.25 * ( texture( uShadowAtlas, vec3( c.xy + a, c.z ) ) + texture( uShadowAtlas, vec3( c.xy - a, c.z ) )
      + texture( uShadowAtlas, vec3( c.xy + b, c.z ) ) + texture( uShadowAtlas, vec3( c.xy - b, c.z ) ) );
  }
#endif`;
  THREE.ShaderChunk.lights_fragment_begin = chunk
    .replace("SpotLight spotLight;", /* glsl */ `SpotLight spotLight;
  vec3 atlasWorld = ( vec4( - vViewPosition, 0.0 ) * viewMatrix ).xyz + cameraPosition;
  vec3 atlasNormal = ( vec4( faceNormalForShadow, 0.0 ) * viewMatrix ).xyz;
  float atlasTurn = 6.2831853 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
  vec2 atlasSpin = vec2( cos( atlasTurn ), sin( atlasTurn ) );`)
    .replace(before, `${before}
    if ( receiveShadow && directLight.visible ) directLight.color *= atlasShadow( uShadowMatrices[ i ], atlasWorld, atlasNormal, ( vec4( directLight.direction, 0.0 ) * viewMatrix ).xyz, atlasSpin );`);
  // A light that doesn't reach this point (off, or pointing elsewhere) costs
  // nothing more: three.js would work out its whole shine and then add zero.
  THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin
    .replaceAll("RE_Direct( directLight,", "if ( directLight.visible ) RE_Direct( directLight,");
  // Nor does one that's off or whose cone misses: told apart without a square root.
  THREE.ShaderChunk.lights_pars_begin = THREE.ShaderChunk.lights_pars_begin
    .replace("void getSpotLightInfo( const in SpotLight spotLight, const in vec3 geometryPosition, out IncidentLight light ) {", `$&
    vec3 off = spotLight.position - geometryPosition;
    float along = dot( off, spotLight.direction );
    if ( spotLight.color == vec3( 0.0 ) || ( spotLight.coneCos > 0.0 && ( along <= 0.0 || along * along < 0.9999 * spotLight.coneCos * spotLight.coneCos * dot( off, off ) ) ) ) {
      light.color = light.direction = vec3( 0.0 ); light.visible = false; return;
    }`);
  // The surface itself, before any bumps are put on it (surfaces.js).
  THREE.ShaderChunk.normal_fragment_begin += "\nvec3 faceNormalForShadow = normal;";
} else console.warn("Visualiser: three.js has changed its lights; there won't be any shadows");

const hooks = [shadowUniforms];
export function addSharedUniforms(uniforms) { hooks.push(uniforms); }
THREE.Material.prototype.onBeforeCompile = function onBeforeCompile(shader) {
  for (const uniforms of hooks) Object.assign(shader.uniforms, uniforms);
};

export class ShadowAtlas {
  constructor(size, perFrame) {
    this.size = size;
    this.perFrame = perFrame;
    const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
    depth.compareFunction = THREE.LessEqualCompare; // the GPU compares and smooths four texels at once
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    this.target = new THREE.WebGLRenderTarget(size, size, { depthTexture: depth, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.target.scissorTest = true;
    shadowUniforms.uShadowAtlas.value = depth;
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.3, 40);
    this.material = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    // Casters are drawn from here: a flat list, left where they are in the scene.
    this.casters = new THREE.Scene();
    this.casters.matrixAutoUpdate = this.casters.matrixWorldAutoUpdate = false;
    this.casters.overrideMaterial = this.material;
    this.tiles = new Map(); // fixture → { matrix, place, position, direction, angle, near, stale }
    this.grid = 1;
    this.scene = 0; // goes up when the set changes
  }

  setChanged() { this.scene++; }

  // owners: the fixture each pool light is doing (or null); lights: the
  // visible spotlights in the order three.js numbers them.
  update(renderer, scene, pool, order) {
    const owners = pool.owners.map((owner, i) => [owner, pool.lights[i]]).filter(([owner]) => owner);
    const grid = Math.max(2, Math.ceil(Math.sqrt(owners.length)));
    const wanted = new Set(owners.map(([owner]) => owner));
    if (grid > this.grid || grid < this.grid - 2) { this.grid = grid; this.tiles.clear(); }
    for (const owner of this.tiles.keys()) if (!wanted.has(owner)) this.tiles.delete(owner);
    const used = new Set([...this.tiles.values()].map(t => t.place));
    let place = 0;
    const due = [];
    for (const [owner, light] of owners) {
      const l = owner.light;
      let tile = this.tiles.get(owner);
      if (!tile) {
        while (used.has(place)) place++;
        used.add(place);
        this.tiles.set(owner, tile = { place, matrix: new THREE.Matrix4(), drawn: false, position: new THREE.Vector3(), target: new THREE.Vector3(), age: 0 });
      }
      const changed = !tile.drawn || tile.scene !== this.scene || tile.angle !== l.angle || tile.near !== l.near
        || tile.position.distanceToSquared(l.position) > 1e-7 || tile.target.distanceToSquared(l.target) > 1e-7;
      if (changed) { tile.age++; due.push([tile, l]); }
      tile.light = light;
    }
    this.pending = due.length > this.perFrame;
    if (!this.ready) {
      // A texture has to exist before a shader reads it, lights or no lights.
      this.ready = true;
      const before = renderer.getRenderTarget();
      renderer.setRenderTarget(this.target);
      renderer.clear(false, true, false);
      renderer.setRenderTarget(before);
    }
    if (due.length) {
      // New ones first, then the longest waiting.
      due.sort(([a], [b]) => (a.drawn - b.drawn) || b.age - a.age);
      this.draw(renderer, scene, due.filter(([tile], i) => !tile.drawn || i < this.perFrame));
    }
    const byLight = new Map([...this.tiles.values()].map(t => [t.light, t]));
    matrices.forEach((m, i) => {
      const tile = byLight.get(order[i]);
      if (tile) m.copy(tile.matrix); else if (m.elements[3] || m.elements[7] || m.elements[11] || m.elements[15]) m.elements.fill(0);
    });
    shadowUniforms.uShadowSoft.value = 1.5 / this.size;
  }

  matrixFor(owner) { return this.tiles.get(owner)?.matrix || null; }

  draw(renderer, scene, due) {
    const casters = this.casters.children;
    casters.length = 0;
    scene.updateMatrixWorld();
    scene.traverseVisible(o => { if (o.isMesh && o.castShadow) casters.push(o); });
    // Only themselves, not whatever hangs off them (that's in the list if it casts).
    const children = casters.map(o => o.children);
    casters.forEach(o => { o.children = NONE; });
    const side = Math.floor(this.size / this.grid), before = renderer.getRenderTarget();
    for (const [tile, l] of due) {
      const x = (tile.place % this.grid) * side, y = Math.floor(tile.place / this.grid) * side;
      const camera = this.camera;
      camera.fov = Math.min(165, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(Math.min(1.42, l.angle)) * MARGIN)));
      camera.near = l.near; camera.far = l.near + 40;
      camera.position.copy(l.position);
      camera.up.set(0, Math.abs(l.target.y - l.position.y) > 9.8 ? 0 : 1, Math.abs(l.target.y - l.position.y) > 9.8 ? 1 : 0);
      camera.lookAt(l.target);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      this.target.viewport.set(x, y, side, side);
      this.target.scissor.set(x, y, side, side);
      renderer.setRenderTarget(this.target);
      renderer.clear(false, true, false);
      renderer.render(this.casters, camera);
      // World → this tile's corner of the atlas, and depth, from 0 to 1.
      const k = side / this.size / 2, ox = x / this.size + k, oy = y / this.size + k;
      tile.matrix.set(k, 0, 0, ox, 0, k, 0, oy, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
      Object.assign(tile, { drawn: true, scene: this.scene, angle: l.angle, near: l.near, age: 0 });
      tile.position.copy(l.position); tile.target.copy(l.target);
    }
    casters.forEach((o, i) => { o.children = children[i]; });
    casters.length = 0;
    renderer.setRenderTarget(before);
  }

  dispose() { this.target.depthTexture.dispose(); this.target.dispose(); this.material.dispose(); }
}
const NONE = [];
