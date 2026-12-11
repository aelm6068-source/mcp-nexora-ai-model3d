import * as THREE from "three";

export type ExportFormat = "glb" | "gltf" | "obj" | "stl" | "ply";
export type ExportAxis = "Y-up" | "Z-up";
export type ExportUnit = "m" | "cm" | "mm";

export interface ExportOptions {
  format: ExportFormat;
  name: string;
  axes: ExportAxis;
  unit: ExportUnit;
  includeMaterials: boolean;
}

export interface ExportFile {
  name: string;
  blob: Blob;
}

const unitScale: Readonly<Record<ExportUnit, number>> = { m: 1, cm: 100, mm: 1_000 };

function safeMaterialName(value: string, index: number, usedNames: Pick<ReadonlyMap<string, THREE.Material>, "has">): string {
  const cleaned = value.normalize("NFKD").replace(/[^\p{L}\p{N}_-]+/gu, "_").replace(/^_+|_+$/g, "").slice(0, 48);
  const base = cleaned || `NexoraMaterial_${index}`;
  let candidate = base;
  let suffix = 2;
  while (usedNames.has(candidate)) candidate = `${base}_${suffix++}`;
  return candidate;
}

function makeMtl(materials: ReadonlyMap<string, THREE.Material>): string {
  const lines = ["# Materials generated locally by Nexora 3D"];
  for (const [name, material] of materials) {
    const standard = material as THREE.MeshStandardMaterial;
    const color = standard.color instanceof THREE.Color
      ? standard.color.getRGB(new THREE.Color(), THREE.SRGBColorSpace)
      : new THREE.Color(0xcccccc);
    const diffuse = `${color.r.toFixed(5)} ${color.g.toFixed(5)} ${color.b.toFixed(5)}`;
    const roughness = Number.isFinite(standard.roughness) ? THREE.MathUtils.clamp(standard.roughness, 0, 1) : 0.5;
    const metalness = Number.isFinite(standard.metalness) ? THREE.MathUtils.clamp(standard.metalness, 0, 1) : 0;
    lines.push(
      `newmtl ${name}`,
      "Ka 0.00000 0.00000 0.00000",
      `Kd ${diffuse}`,
      `Ks ${(0.04 + metalness * 0.46).toFixed(5)} ${(0.04 + metalness * 0.46).toFixed(5)} ${(0.04 + metalness * 0.46).toFixed(5)}`,
      `Ns ${Math.round((1 - roughness) * 1_000)}`,
      "d 1.00000",
      "illum 2",
      "",
    );
  }
  return `${lines.join("\n")}\n`;
}

function prepareExportRoot(source: THREE.Object3D, options: ExportOptions): { root: THREE.Group; materials: Map<string, THREE.Material> } {
  const root = new THREE.Group();
  root.name = options.name;
  root.add(source.clone(true));
  root.scale.setScalar(unitScale[options.unit]);
  if (options.axes === "Z-up") root.rotation.x = Math.PI / 2;

  const materials = new Map<string, THREE.Material>();
  const copies = new Map<THREE.Material, THREE.Material>();
  let nextMaterial = 1;
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const cloneMaterial = (original: THREE.Material): THREE.Material => {
      if (!options.includeMaterials) return new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.5, metalness: 0 });
      let copy = copies.get(original);
      if (!copy) {
        copy = original.clone();
        const name = safeMaterialName(original.name, nextMaterial++, materials);
        copy.name = name;
        copies.set(original, copy);
        materials.set(name, copy);
      }
      return copy;
    };
    object.material = Array.isArray(object.material)
      ? object.material.map(cloneMaterial)
      : cloneMaterial(object.material);
  });
  root.updateMatrixWorld(true);
  return { root, materials };
}

function blobFromDataView(value: DataView, type: string): Blob {
  const bytes = new Uint8Array(value.byteLength);
  bytes.set(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
  return new Blob([bytes.buffer], { type });
}

export async function exportSceneFiles(source: THREE.Object3D, options: ExportOptions): Promise<ExportFile[]> {
  const { root, materials } = prepareExportRoot(source, options);
  const baseName = options.name.replace(/\.[^.]+$/u, "") || "nexora-scene";
  try {
    if (options.format === "glb" || options.format === "gltf") {
      const { GLTFExporter } = await import("three/addons/exporters/GLTFExporter.js");
      const result = await new GLTFExporter().parseAsync(root, {
        binary: options.format === "glb",
        onlyVisible: true,
        embedImages: options.includeMaterials,
      });
      if (options.format === "glb") {
        if (!(result instanceof ArrayBuffer)) throw new Error("The GLB exporter did not return binary data.");
        return [{ name: `${baseName}.glb`, blob: new Blob([result], { type: "model/gltf-binary" }) }];
      }
      if (result instanceof ArrayBuffer) throw new Error("The glTF exporter did not return JSON data.");
      return [{ name: `${baseName}.gltf`, blob: new Blob([JSON.stringify(result, null, 2)], { type: "model/gltf+json" }) }];
    }

    if (options.format === "obj") {
      const { OBJExporter } = await import("three/addons/exporters/OBJExporter.js");
      const originalMaterials = new Map<THREE.Mesh, THREE.Material[]>();
      root.traverse((object) => {
        if (!(object instanceof THREE.Mesh) || !Array.isArray(object.material)) return;
        if (object.material.length === 0) return;
        originalMaterials.set(object, object.material);
        object.material = object.material[0]!;
      });
      let obj: string;
      try {
        obj = new OBJExporter().parse(root);
      } finally {
        for (const [mesh, material] of originalMaterials) mesh.material = material;
      }
      const files: ExportFile[] = [];
      if (options.includeMaterials && materials.size > 0) {
        const mtlName = `${baseName.replace(/\s+/gu, "_")}.mtl`;
        files.push({ name: mtlName, blob: new Blob([makeMtl(materials)], { type: "model/mtl" }) });
        files.push({ name: `${baseName}.obj`, blob: new Blob([`mtllib ${mtlName}\n${obj}`], { type: "text/plain" }) });
      } else {
        files.push({ name: `${baseName}.obj`, blob: new Blob([obj], { type: "text/plain" }) });
      }
      return files;
    }

    if (options.format === "stl") {
      const { STLExporter } = await import("three/addons/exporters/STLExporter.js");
      const result = new STLExporter().parse(root, { binary: true });
      if (typeof result === "string") return [{ name: `${baseName}.stl`, blob: new Blob([result], { type: "model/stl" }) }];
      return [{ name: `${baseName}.stl`, blob: blobFromDataView(result, "model/stl") }];
    }

    const { PLYExporter } = await import("three/addons/exporters/PLYExporter.js");
    const result = await new Promise<ArrayBuffer>((resolve, reject) => {
      try {
        new PLYExporter().parse(root, (value) => {
          if (value instanceof ArrayBuffer) resolve(value);
          else reject(new Error("The PLY exporter did not return binary data."));
        }, { binary: true, littleEndian: true });
      } catch (error) {
        reject(error);
      }
    });
    return [{ name: `${baseName}.ply`, blob: new Blob([result], { type: "application/octet-stream" }) }];
  } finally {
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const list = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of list) material.dispose();
    });
  }
}
