import { describe, expect, it } from "vitest";
import { fillWebMesh, type WebSilhouetteInput } from "./web-fill";
import type { WebGraph } from "./schemas";

function graph(nodes: WebGraph["nodes"], edges: WebGraph["edges"] = []): WebGraph {
  return { id: "test-web", name: "Test", nodes, edges, mirror: { enabled: false, axis: "x", tolerance: 0.03 } };
}
function mask(view: WebSilhouetteInput["view"], left = 8, right = 23, top = 8, bottom = 23): WebSilhouetteInput {
  const width = 32; const height = 32; const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = top; y <= bottom; y += 1) for (let x = left; x <= right; x += 1) rgba.set([255,255,255,255], (y*width+x)*4);
  return { view, width, height, rgba, heightMeters: 1, anchor: "bottom" };
}
function meshVolume(positions: Float32Array, indices: Uint32Array): number {
  let volume = 0;
  for (let i=0;i<indices.length;i+=3) {
    const a=indices[i]!*3,b=indices[i+1]!*3,c=indices[i+2]!*3;
    volume += positions[a]!*(positions[b+1]!*positions[c+2]!-positions[b+2]!*positions[c+1]!)
      +positions[a+1]!*(positions[b+2]!*positions[c]!-positions[b]!*positions[c+2]!)
      +positions[a+2]!*(positions[b]!*positions[c+1]!-positions[b+1]!*positions[c]!);
  }
  return volume/6;
}

describe("Web fill geometry", () => {
  it("turns a single Web node into a close, watertight sphere with a measurable volume", async () => {
    const result = await fillWebMesh({ web: graph([{ id:"ball", pos:[0,0,0], radius:0.5, tag:"ball" }]), mode:"skin", resolution:24, smooth:0.1, level:"weak" });
    expect(result.watertight).toBe(true);
    expect(result.triangles).toBeLessThanOrEqual(result.maxTriangles);
    expect(meshVolume(result.positions,result.indices)).toBeGreaterThan(0.25);
    expect(meshVolume(result.positions,result.indices)).toBeLessThan(0.8);
    expect(result.positions.length/3).toBeGreaterThan(100);
  });

  it("revolves an explicit profile and caps both ends", async () => {
    const web=graph([{id:"base",pos:[0,0,0],radius:0.2,tag:""},{id:"shoulder",pos:[0,0.5,0],radius:0.45,tag:""},{id:"neck",pos:[0,1,0],radius:0.2,tag:""}], [{a:"base",b:"shoulder"},{a:"shoulder",b:"neck"}]);
    const result=await fillWebMesh({web,mode:"revolve",resolution:16,smooth:0,level:"weak"});
    expect(result.watertight).toBe(true);
    expect(result.triangles).toBe(32*2*2+32*2);
    expect(meshVolume(result.positions,result.indices)).toBeGreaterThan(0);
  });

  it("builds a three-view visual hull for a cube from silhouettes", async () => {
    const result=await fillWebMesh({web:graph([{id:"seed",pos:[0,0.5,0],radius:0.1,tag:""}]),mode:"visual_hull",resolution:24,smooth:0,level:"weak",references:[mask("front"),mask("left"),mask("top")]});
    expect(result.watertight).toBe(true);
    expect(result.triangles).toBeLessThanOrEqual(result.maxTriangles);
    expect(meshVolume(result.positions,result.indices)).toBeGreaterThan(0.08);
  });

  it("reports explicit level-resolution and silhouette-count boundaries", async () => {
    const web=graph([{id:"ball",pos:[0,0,0],radius:0.5,tag:""}]);
    await expect(fillWebMesh({web,mode:"skin",resolution:33,smooth:0,level:"weak"})).rejects.toThrow("33 requested; 32 allowed");
    await expect(fillWebMesh({web,mode:"visual_hull",resolution:16,smooth:0,level:"weak",references:[mask("front")]})).rejects.toThrow("requires 2–3 reference silhouettes");
  });
});
