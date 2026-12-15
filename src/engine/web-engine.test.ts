import { describe, expect, it } from "vitest";
import { CommandEngine } from "./engine";

describe("Web graph engine", () => {
  it("creates and atomically edits nodes, edges, mirror merges, and undo/redo", () => {
    const engine=new CommandEngine("weak");
    expect(engine.execute({command:"web_create",id:"vase-web",name:"Vase"}).ok).toBe(true);
    const edit=engine.execute({command:"web_edit",web_id:"vase-web",operations:[
      {op:"add_nodes",nodes:[{id:"center",pos:[0.01,0.5,0],radius:0.1,tag:"axis"},{id:"right",pos:[0.5,0,0],radius:0.2,tag:"side"}]},
      {op:"connect",a:"center",b:"right"},
      {op:"mirror",axis:"x",enabled:true,tolerance:0.05},
    ]});
    expect(edit.ok).toBe(true);
    expect(engine.getScene().webs[0]).toMatchObject({mirror:{enabled:true,axis:"x",tolerance:0.05},nodes:[{id:"center"},{id:"right"},{mirrorOf:"right",pos:[-0.5,0,0]}],edges:[{a:"center",b:"right"},{a:"center",b:"mirror-right"}]});
    expect(engine.undo().scene.webs[0]).toMatchObject({nodes:[],edges:[],mirror:{enabled:false}});
    expect(engine.redo().scene.webs[0]?.nodes).toHaveLength(3);
  });

  it("rolls back a semantically invalid Web batch and supports edit operations", () => {
    const engine=new CommandEngine("weak");
    expect(engine.execute({command:"web_create",id:"blank-name",name:"   "}).ok).toBe(false);
    expect(engine.getScene().webs).toEqual([]);
    const failed=engine.execute({command:"batch",commands:[{command:"web_create",id:"atomic"},{command:"web_edit",web_id:"atomic",operations:[{op:"add_nodes",nodes:[{id:"a",pos:[0,0,0],radius:0.1,tag:""}]},{op:"connect",a:"a",b:"missing"}]}]});
    expect(failed.ok).toBe(false);
    expect(engine.getScene().webs).toEqual([]);
    expect(engine.execute({command:"web_create",id:"atomic"}).ok).toBe(true);
    expect(engine.execute({command:"web_edit",web_id:"atomic",operations:[{op:"add_nodes",nodes:[{id:"a",pos:[0,0,0],radius:0.2,tag:""},{id:"b",pos:[0,1,0],radius:0.2,tag:""}]},{op:"connect",a:"a",b:"b"}]}).ok).toBe(true);
    expect(engine.execute({command:"web_edit",web_id:"atomic",operations:[{op:"move_nodes",nodes:[{id:"b",pos:[0,2,0]}]},{op:"set_radius",id:"a",radius:0.3},{op:"disconnect",a:"a",b:"b"},{op:"remove_nodes",ids:["b"]}]}).scene.webs[0]).toMatchObject({nodes:[{id:"a",radius:0.3}],edges:[]});
    expect(engine.undo().scene.webs[0]).toMatchObject({nodes:[{id:"a"},{id:"b",pos:[0,1,0]}],edges:[{a:"a",b:"b"}]});
  });

  it("links generated imports to a Web and atomically replaces the previous fill", () => {
    const engine = new CommandEngine("weak");
    expect(engine.execute({ command: "web_create", id: "vase-web", name: "Vase" }).ok).toBe(true);
    const importFill = (assetId: string, fillResolution: number) => engine.execute({
      command: "import_glb", assetId, name: "Vase filled", source: { kind: "local", fileName: `${assetId}.glb` },
      triangles: 128, meshCount: 1, fileSizeBytes: 1024, optimizedFileSizeBytes: 768, imageCount: 0,
      missingMaterialCount: 0, optimize: "auto", maxDimensionMeters: 2,
      source_web_id: "vase-web", fill_mode: "revolve", fill_resolution: fillResolution, fill_smooth: 0.15,
    });
    expect(importFill("vase-fill-1", 24).ok).toBe(true);
    const first = engine.getScene().objects[0];
    expect(first).toMatchObject({ source_web_id: "vase-web", fill_mode: "revolve", fill_resolution: 24, fill_smooth: 0.15 });
    expect(importFill("vase-fill-2", 48).ok).toBe(true);
    expect(engine.getScene().objects).toHaveLength(1);
    expect(engine.getScene().objects[0]).toMatchObject({ assetId: "vase-fill-2", source_web_id: "vase-web", fill_resolution: 48 });
    expect(engine.undo().scene.objects[0]).toMatchObject({ assetId: "vase-fill-1", source_web_id: "vase-web", fill_resolution: 24 });
    expect(engine.redo().scene.objects[0]).toMatchObject({ assetId: "vase-fill-2", source_web_id: "vase-web", fill_resolution: 48 });
  });
});
