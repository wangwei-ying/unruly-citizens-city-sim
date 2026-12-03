import bpy
import bmesh
import math
import os

OUT_DIR = "/home/antigravity/city-sim-3d/public/models"
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, rough=0.75, metal=0.05):
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name=name)
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = (*color, 1.0)
            bsdf.inputs["Roughness"].default_value = rough
            bsdf.inputs["Metallic"].default_value = metal
    return mat


def init_mats():
    return {
        "stone": make_mat("AnnoStone", (0.86, 0.82, 0.74), 0.78, 0.03),
        "trim": make_mat("AnnoStoneTrim", (0.94, 0.90, 0.83), 0.70, 0.04),
        "brick": make_mat("AnnoBrick", (0.64, 0.30, 0.22), 0.86, 0.02),
        "hauss": make_mat("AnnoHaussmann", (0.88, 0.83, 0.74), 0.72, 0.05),
        "slate": make_mat("AnnoRoofSlate", (0.24, 0.28, 0.34), 0.60, 0.16),
        "copper": make_mat("AnnoRoofCopper", (0.28, 0.56, 0.49), 0.36, 0.58),
        "glass": make_mat("AnnoGlass", (0.16, 0.28, 0.42), 0.08, 0.35),
        "iron": make_mat("AnnoIron", (0.15, 0.18, 0.22), 0.35, 0.80),
        "cobble": make_mat("AnnoCobble", (0.58, 0.56, 0.52), 0.88, 0.03),
        "gold": make_mat("AnnoGold", (0.90, 0.72, 0.30), 0.22, 0.88),
        "awning": make_mat("AnnoAwning", (0.58, 0.16, 0.15), 0.84, 0.02),
        "foliage": make_mat("AnnoFoliage", (0.28, 0.43, 0.20), 0.85, 0.02),
        # Vehicle-specific PBR materials (preserved directly by GLTFLoader for trains)
        "loco_body": make_mat("TrainLocoNavy", (0.11, 0.20, 0.36), 0.28, 0.45),
        "coach_body": make_mat("TrainCoachCrimson", (0.56, 0.13, 0.16), 0.30, 0.35),
        "coach_cream": make_mat("TrainCoachCream", (0.92, 0.88, 0.78), 0.36, 0.18),
        "train_roof": make_mat("TrainRoofGrey", (0.30, 0.33, 0.38), 0.45, 0.52),
        "train_win": make_mat("TrainWindowGlow", (0.98, 0.86, 0.52), 0.12, 0.25),
        "train_steel": make_mat("TrainSteel", (0.14, 0.15, 0.18), 0.35, 0.85),
    }


def add_box(col, name, loc, size, mat, rot=(0, 0, 0)):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    uv_layer = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        n = f.normal
        for loop in f.loops:
            co = loop.vert.co
            if abs(n.z) > 0.7:
                loop[uv_layer].uv = (co.x * 1.4 + 0.5, co.y * 1.4 + 0.5)
            elif abs(n.x) > 0.7:
                loop[uv_layer].uv = (co.y * 1.4 + 0.5, co.z * 1.4 + 0.5)
            else:
                loop[uv_layer].uv = (co.x * 1.4 + 0.5, co.z * 1.4 + 0.5)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    obj.data.materials.append(mat)
    col.objects.link(obj)
    return obj


def add_cyl(col, name, loc, radius, height, segs, mat, rot=(0, 0, 0)):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=segs,
        radius1=radius, radius2=radius, depth=height
    )
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    obj.data.materials.append(mat)
    col.objects.link(obj)
    return obj


def add_arch_vault(col, name, loc, length, radius, height_scale, segs, mat):
    """Half-cylinder vaulted glass/iron train shed roof along X axis."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    rings = []
    for xi in (-length * 0.5, length * 0.5):
        ring = []
        for k in range(segs + 1):
            ang = math.pi * k / segs
            y = math.cos(ang) * radius
            z = math.sin(ang) * radius * height_scale
            ring.append(bm.verts.new((xi, y, z)))
        rings.append(ring)
    for k in range(segs):
        bm.faces.new((rings[0][k], rings[0][k + 1], rings[1][k + 1], rings[1][k]))
    # End caps
    c0 = bm.verts.new((-length * 0.5, 0, 0))
    c1 = bm.verts.new((length * 0.5, 0, 0))
    for k in range(segs):
        bm.faces.new((c0, rings[0][k + 1], rings[0][k]))
        bm.faces.new((c1, rings[1][k], rings[1][k + 1]))
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.data.materials.append(mat)
    col.objects.link(obj)
    return obj


def export_glb(filename):
    path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=False,
        export_apply=True,
        export_yup=True,
    )
    print(f"Exported {path} ({os.path.getsize(path)} bytes)")


def build_train_station():
    """Grand Parisian Beaux-Arts Central Railway Station with vaulted glass shed & clocktower."""
    clear_scene()
    M = init_mats()
    col = bpy.context.scene.collection

    # Wide granite platform & forecourt plaza
    add_box(col, "Base", (0, 0, 0.04), (0.98, 0.96, 0.08), M["cobble"])
    add_box(col, "Platform", (0, 0.16, 0.10), (0.94, 0.54, 0.08), M["trim"])

    # Front grand limestone headhouse + side pavilions
    add_box(col, "Headhouse", (0, -0.26, 0.30), (0.90, 0.30, 0.44), M["hauss"])
    add_box(col, "Cornice", (0, -0.26, 0.53), (0.94, 0.34, 0.05), M["trim"])
    add_box(col, "FrontRoof", (0, -0.26, 0.62), (0.86, 0.26, 0.14), M["slate"])

    # Central iconic Beaux-Arts entrance arch + gilded station clock
    add_box(col, "CenterFacade", (0, -0.34, 0.44), (0.34, 0.20, 0.68), M["stone"])
    add_box(col, "ArchGlass", (0, -0.445, 0.34), (0.20, 0.03, 0.30), M["glass"])
    add_cyl(col, "ClockRim", (0, -0.45, 0.62), 0.085, 0.03, 16, M["gold"], rot=(math.pi / 2, 0, 0))
    add_cyl(col, "ClockFace", (0, -0.46, 0.62), 0.068, 0.02, 16, M["trim"], rot=(math.pi / 2, 0, 0))
    add_box(col, "Pediment", (0, -0.34, 0.82), (0.36, 0.22, 0.09), M["copper"])

    # Twin corner clock/bell pavilions
    for sx in (-0.36, 0.36):
        add_box(col, f"Pav_{sx}", (sx, -0.28, 0.42), (0.20, 0.28, 0.64), M["stone"])
        add_box(col, f"PavCap_{sx}", (sx, -0.28, 0.79), (0.18, 0.24, 0.12), M["copper"])
        add_cyl(col, f"Spire_{sx}", (sx, -0.28, 0.90), 0.02, 0.14, 8, M["gold"])

    # Grand vaulted glass-and-iron arched train shed over the tracks!
    add_arch_vault(col, "GlassVault", (0, 0.16, 0.22), 0.90, 0.27, 1.35, 14, M["glass"])
    # Exposed dark-iron structural ribs framing the glass vault
    for rx in (-0.42, -0.21, 0.0, 0.21, 0.42):
        add_arch_vault(col, f"IronRib_{rx}", (rx, 0.16, 0.22), 0.035, 0.285, 1.36, 14, M["iron"])

    # Platform benches & iron lamps
    for lx in (-0.32, 0.32):
        add_cyl(col, f"LampPole_{lx}", (lx, -0.42, 0.22), 0.012, 0.28, 6, M["iron"])
        add_cyl(col, f"LampOrb_{lx}", (lx, -0.42, 0.37), 0.028, 0.04, 8, M["gold"])

    export_glb("anno_train_station.glb")


def build_metro_station():
    """Parisian Art Nouveau Guimard Metro Entrance with green iron canopy, M sign & descending stairwell."""
    clear_scene()
    M = init_mats()
    col = bpy.context.scene.collection

    # Paved stone plaza base
    add_box(col, "Plaza", (0, 0, 0.035), (0.94, 0.94, 0.07), M["cobble"])
    # Recessed dark stairwell pit leading underground
    add_box(col, "StairPit", (0, 0.05, 0.06), (0.48, 0.52, 0.06), M["iron"])
    # Descending stone steps inside stairwell
    for i in range(4):
        add_box(col, f"Step_{i}", (0, -0.14 + i * 0.07, 0.075 - i * 0.014), (0.42, 0.07, 0.03), M["trim"])

    # Stone parapet balustrade walls around 3 sides
    add_box(col, "WallL", (-0.28, 0.05, 0.17), (0.08, 0.62, 0.20), M["stone"])
    add_box(col, "WallR", (0.28, 0.05, 0.17), (0.08, 0.62, 0.20), M["stone"])
    add_box(col, "WallB", (0, 0.34, 0.17), (0.64, 0.08, 0.20), M["stone"])

    # Iconic Guimard patinated copper-green iron pillars & glass skylight canopy!
    for px in (-0.26, 0.26):
        for py in (-0.20, 0.28):
            add_cyl(col, f"Post_{px}_{py}", (px, py, 0.34), 0.028, 0.56, 8, M["copper"])
    add_box(col, "GlassCanopy", (0, 0.05, 0.60), (0.64, 0.62, 0.045), M["glass"], rot=(0.12, 0, 0))
    add_box(col, "CanopyFrame", (0, 0.05, 0.58), (0.68, 0.66, 0.03), M["copper"], rot=(0.12, 0, 0))

    # Tall iconic Art Nouveau entrance arch + glowing gold/crimson 'M' roundel emblem!
    add_box(col, "SignBar", (0, -0.22, 0.68), (0.58, 0.05, 0.08), M["copper"])
    add_cyl(col, "SignDisc", (0, -0.24, 0.78), 0.12, 0.04, 16, M["awning"], rot=(math.pi / 2, 0, 0))
    add_cyl(col, "SignRim", (0, -0.23, 0.78), 0.135, 0.025, 16, M["gold"], rot=(math.pi / 2, 0, 0))
    # Twin glowing lantern globes flanking the entrance
    for sx in (-0.30, 0.30):
        add_cyl(col, f"Lantern_{sx}", (sx, -0.22, 0.68), 0.045, 0.08, 10, M["gold"])

    # Corner ornamental planters
    for sx in (-0.38, 0.38):
        add_box(col, f"Planter_{sx}", (sx, -0.35, 0.11), (0.14, 0.14, 0.12), M["trim"])
        add_cyl(col, f"Shrub_{sx}", (sx, -0.35, 0.22), 0.075, 0.12, 8, M["foliage"])

    export_glb("anno_metro_station.glb")


def build_train_loco():
    """Detailed European Express Locomotive (faces +X, scale ~1.25 tile length)."""
    clear_scene()
    M = init_mats()
    col = bpy.context.scene.collection

    # Heavy steel undercarriage & dual bogies
    add_box(col, "Chassis", (0, 0, 0.08), (1.06, 0.36, 0.09), M["train_steel"])
    for wx in (-0.38, -0.20, 0.20, 0.38):
        add_cyl(col, f"Axle_{wx}", (wx, 0, 0.05), 0.055, 0.40, 10, M["train_steel"], rot=(math.pi / 2, 0, 0))

    # Streamlined deep-navy locomotive body + gold trim band
    add_box(col, "MainBody", (-0.04, 0, 0.24), (0.94, 0.36, 0.24), M["loco_body"])
    add_box(col, "Nose", (0.45, 0, 0.21), (0.14, 0.33, 0.18), M["loco_body"])
    add_box(col, "GoldStripe", (0.0, 0, 0.18), (1.04, 0.375, 0.032), M["gold"])

    # Rounded roof + electric pantograph + brass headlight
    add_box(col, "Roof", (-0.02, 0, 0.38), (0.90, 0.32, 0.06), M["train_roof"])
    add_box(col, "CabWinF", (0.42, 0, 0.28), (0.06, 0.28, 0.10), M["train_win"])
    add_box(col, "SideWins", (-0.05, 0, 0.28), (0.68, 0.372, 0.08), M["train_win"])
    add_cyl(col, "Headlight", (0.52, 0, 0.20), 0.04, 0.03, 10, M["train_win"], rot=(0, math.pi / 2, 0))
    # Pantograph frame on roof
    add_box(col, "PantoBase", (-0.22, 0, 0.43), (0.16, 0.14, 0.04), M["train_steel"])
    add_box(col, "PantoTop", (-0.22, 0, 0.50), (0.04, 0.26, 0.02), M["train_steel"])
    add_box(col, "PantoArm1", (-0.26, 0, 0.465), (0.02, 0.02, 0.09), M["train_steel"], rot=(0, 0.45, 0))
    add_box(col, "PantoArm2", (-0.18, 0, 0.465), (0.02, 0.02, 0.09), M["train_steel"], rot=(0, -0.45, 0))

    export_glb("train_loco.glb")


def build_train_coach():
    """European Orient-Express style Passenger Coach (faces +X, couples behind locomotive)."""
    clear_scene()
    M = init_mats()
    col = bpy.context.scene.collection

    add_box(col, "Chassis", (0, 0, 0.08), (1.00, 0.35, 0.08), M["train_steel"])
    for wx in (-0.34, -0.18, 0.18, 0.34):
        add_cyl(col, f"Axle_{wx}", (wx, 0, 0.05), 0.05, 0.38, 10, M["train_steel"], rot=(math.pi / 2, 0, 0))

    # Lower crimson + upper cream classic European express livery
    add_box(col, "LowerBody", (0, 0, 0.18), (0.96, 0.35, 0.13), M["coach_body"])
    add_box(col, "UpperBody", (0, 0, 0.29), (0.96, 0.35, 0.11), M["coach_cream"])
    add_box(col, "GoldLine", (0, 0, 0.24), (0.97, 0.362, 0.022), M["gold"])
    add_box(col, "Roof", (0, 0, 0.375), (0.94, 0.33, 0.065), M["train_roof"])

    # Warm glowing passenger compartment windows
    for wx in (-0.32, -0.16, 0.0, 0.16, 0.32):
        add_box(col, f"Win_{wx}", (wx, 0, 0.29), (0.10, 0.362, 0.075), M["train_win"])

    # Couplers
    add_box(col, "CouplerF", (0.51, 0, 0.10), (0.08, 0.08, 0.05), M["train_steel"])
    add_box(col, "CouplerB", (-0.51, 0, 0.10), (0.08, 0.08, 0.05), M["train_steel"])

    export_glb("train_coach.glb")


if __name__ == "__main__":
    build_train_station()
    build_metro_station()
    build_train_loco()
    build_train_coach()
    print("ALL 4 TRANSIT MODELS GENERATED SUCCESSFULLY!")
