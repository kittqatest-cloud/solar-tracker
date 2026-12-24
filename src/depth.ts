// Depth for a scene that spans half a metre to 100,000 AU. three.js's logarithmic depth stores
// log2(1 + w) with w in scene units; ours are astronomical units, so anything closer than ~20 km
// collapsed to the same depth and surfaces flickered through each other. Counting w in units of
// 1e-12 AU (15 cm) gives about 3 parts in a million everywhere. Import before any material is built.
import * as THREE from "three";

const K = 1e12;
const FAR = 1e7;
const chunk = THREE.ShaderChunk as unknown as Record<string, string>;
const swap = (name: string, from: string, to: string) => {
  if (!chunk[name].includes(from)) throw new Error(`three.js changed ${name}: update src/depth.ts`);
  chunk[name] = chunk[name].replace(from, to);
};
swap("logdepthbuf_vertex", "1.0 + gl_Position.w", `1.0 + gl_Position.w * ${K.toExponential(1)}`);
swap("logdepthbuf_fragment", "log2( vFragDepth ) * logDepthBufFC * 0.5", `log2( vFragDepth ) * ${(1 / Math.log2(1 + FAR * K)).toFixed(9)}`);
