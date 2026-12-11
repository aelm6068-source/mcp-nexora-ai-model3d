import os
import sys

import bpy


def main():
    try:
        separator = sys.argv.index("--")
        input_path, output_path = sys.argv[separator + 1 : separator + 3]
    except (ValueError, IndexError):
        raise RuntimeError("Expected controlled input and output paths.")

    axes = os.environ.get("NEXORA_FBX_AXES", "Y-up")
    unit = os.environ.get("NEXORA_FBX_UNIT", "m")
    include_materials = os.environ.get("NEXORA_FBX_INCLUDE_MATERIALS", "true") == "true"
    if axes not in ("Y-up", "Z-up") or unit not in ("m", "cm", "mm"):
        raise RuntimeError("Unsupported conversion options.")

    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    bpy.ops.import_scene.gltf(filepath=input_path)
    if not include_materials:
        for obj in bpy.context.scene.objects:
            if obj.type == "MESH" and obj.data:
                obj.data.materials.clear()
    bpy.ops.object.select_all(action="SELECT")

    unit_scale = {"m": 1.0, "cm": 100.0, "mm": 1000.0}[unit]
    axis_up = "Y" if axes == "Y-up" else "Z"
    axis_forward = "-Z" if axes == "Y-up" else "-Y"
    bpy.ops.export_scene.fbx(
        filepath=output_path,
        use_selection=True,
        apply_unit_scale=True,
        global_scale=unit_scale,
        axis_forward=axis_forward,
        axis_up=axis_up,
        bake_anim=False,
        use_mesh_modifiers=True,
        path_mode="COPY" if include_materials else "AUTO",
        embed_textures=include_materials,
    )


if __name__ == "__main__":
    main()
