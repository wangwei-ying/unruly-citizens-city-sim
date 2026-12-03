import os, math
import bpy
import bmesh

OUT_DIR = "/home/antigravity/city-sim-3d/public/models"
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, roughness=0.72, metallic=0.04):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    return mat


def get_mats():
    return {
        "stone":      make_mat("AnnoStone",      (0.84, 0.79, 0.71), 0.78, 0.03),
        "stone_trim": make_mat("AnnoStoneTrim",  (0.88, 0.84, 0.76), 0.72, 0.04),
        "haussmann":  make_mat("AnnoHaussmann",  (0.92, 0.88, 0.82), 0.72, 0.05),
        "brick":      make_mat("AnnoBrick",      (0.62, 0.34, 0.25), 0.84, 0.02),
        "brick_fac":  make_mat("AnnoBrickFac",   (0.72, 0.42, 0.32), 0.80, 0.04),
        "plaster":    make_mat("AnnoPlaster",    (0.87, 0.81, 0.70), 0.80, 0.02),
        "plaster_w":  make_mat("AnnoPlasterWarm",(0.84, 0.71, 0.56), 0.80, 0.02),
        "roof_terra": make_mat("AnnoRoofTerra",  (0.64, 0.30, 0.22), 0.78, 0.05),
        "roof_slate": make_mat("AnnoRoofSlate",  (0.24, 0.30, 0.37), 0.68, 0.14),
        "copper":     make_mat("AnnoRoofCopper", (0.31, 0.54, 0.47), 0.42, 0.55),
        "glass":      make_mat("AnnoGlass",      (0.22, 0.38, 0.50), 0.10, 0.65),
        "iron":       make_mat("AnnoIron",       (0.16, 0.18, 0.21), 0.36, 0.76),
        "cobble":     make_mat("AnnoCobble",     (0.66, 0.63, 0.58), 0.86, 0.03),
        "wood":       make_mat("AnnoWood",       (0.36, 0.24, 0.16), 0.82, 0.03),
        "awning":     make_mat("AnnoAwning",     (0.56, 0.18, 0.17), 0.85, 0.02),
        "foliage":    make_mat("AnnoFoliage",    (0.30, 0.43, 0.22), 0.84, 0.02),
        "foliage_lt": make_mat("AnnoFoliageLt",  (0.39, 0.50, 0.24), 0.84, 0.02),
        "water":      make_mat("AnnoWater",      (0.16, 0.46, 0.58), 0.10, 0.30),
        "gold":       make_mat("AnnoGold",       (0.84, 0.68, 0.32), 0.28, 0.82),
    }


def add_box(loc, scale, mat, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.scale = scale
    obj.data.materials.append(mat)
    return obj


def add_cyl(loc, radius, depth, mat, verts=14, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.data.materials.append(mat)
    return obj


def add_cone(loc, r1, r2, depth, mat, verts=12, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.data.materials.append(mat)
    return obj


def add_ico(loc, radius, mat, subdiv=1, scale=(1, 1, 1), seed=0):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdiv, radius=radius, location=loc)
    obj = bpy.context.active_object
    for i, v in enumerate(obj.data.vertices):
        f = 1.0 + 0.14 * math.sin(i * 3.7 + seed) * math.cos(i * 2.1 - seed)
        v.co.x *= scale[0] * f
        v.co.y *= scale[1] * f
        v.co.z *= scale[2] * f
    obj.data.materials.append(mat)
    return obj


def add_gable(loc, sx, sy, sz, mat, rot_z=0.0):
    mesh = bpy.data.meshes.new("Gable")
    hx, hy = sx / 2, sy / 2
    verts = [(-hx, -hy, 0), (hx, -hy, 0), (hx, hy, 0), (-hx, hy, 0), (-hx, 0, sz), (hx, 0, sz)]
    faces = [(0, 1, 5, 4), (2, 3, 4, 5), (0, 4, 3), (1, 2, 5), (0, 3, 2, 1)]
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new("Gable", mesh)
    obj.location = loc
    obj.rotation_euler = (0, 0, rot_z)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def add_mansard(loc, sx, sy, sz, top_ratio, mat):
    mesh = bpy.data.meshes.new("Mansard")
    hx, hy = sx / 2, sy / 2
    tx, ty = hx * top_ratio, hy * top_ratio
    verts = [
        (-hx, -hy, 0), (hx, -hy, 0), (hx, hy, 0), (-hx, hy, 0),
        (-tx, -ty, sz), (tx, -ty, sz), (tx, ty, sz), (-tx, ty, sz)
    ]
    faces = [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7), (0, 3, 2, 1)]
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new("Mansard", mesh)
    obj.location = loc
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def finalize_and_export(filename):
    by_mat = {}
    for obj in list(bpy.context.scene.objects):
        if obj.type != 'MESH' or not obj.data.materials:
            continue
        by_mat.setdefault(obj.data.materials[0].name, []).append(obj)

    for mname, objs in by_mat.items():
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        if len(objs) > 1:
            bpy.ops.object.join()
        merged = bpy.context.active_object
        merged.name = mname
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

        bm = bmesh.new()
        bm.from_mesh(merged.data)
        uv_layer = bm.loops.layers.uv.verify()
        if mname in ("AnnoHaussmann", "AnnoBrickFac"):
            su, sv = 1.05, 1.05
        elif mname in ("AnnoRoofTerra", "AnnoRoofSlate"):
            su, sv = 1.85, 1.85
        elif mname == "AnnoCobble":
            su, sv = 1.45, 1.45
        else:
            su, sv = 1.65, 1.65
        for face in bm.faces:
            n = face.normal
            ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
            for loop in face.loops:
                co = loop.vert.co
                if az >= ax and az >= ay:
                    u, v = (co.x + 0.5) * su, (co.y + 0.5) * sv
                elif ax >= ay:
                    u, v = (co.y + 0.5) * su, co.z * sv
                else:
                    u, v = (co.x + 0.5) * su, co.z * sv
                loop[uv_layer].uv = (u, v)
        bm.to_mesh(merged.data)
        bm.free()

    path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', export_yup=True,
        export_materials='EXPORT', export_texcoords=True, export_normals=True
    )
    print(f"Exported new Anno GLB: {path}")


# ---------------- 8 NEW RESIDENTIAL / COMMERCIAL / INDUSTRIAL ARCHETYPES ----------------

def build_r1_c():
    """Half-Timbered Tudor / Alpine Cottage with exposed oak beams & steep terracotta gable."""
    clear_scene(); M = get_mats()
    add_box((0, 0, 0.025), (0.98, 0.98, 0.05), M["cobble"])
    add_box((-0.02, 0.0, 0.14), (0.58, 0.52, 0.20), M["stone"])
    add_box((-0.02, 0.0, 0.36), (0.62, 0.56, 0.26), M["plaster"])
    # Exposed dark oak Tudor timber framing!
    for z in [0.24, 0.48]:
        add_box((-0.02, 0.0, z), (0.64, 0.58, 0.03), M["wood"])
    for sx in [-0.31, -0.10, 0.10, 0.29]:
        add_box((sx, 0.285, 0.36), (0.03, 0.02, 0.26), M["wood"])
        add_box((sx, -0.285, 0.36), (0.03, 0.02, 0.26), M["wood"])
    add_box((0.30, 0, 0.36), (0.02, 0.20, 0.14), M["glass"])
    add_box((0.31, 0, 0.28), (0.04, 0.24, 0.03), M["awning"])
    add_gable((-0.02, 0.0, 0.49), 0.70, 0.64, 0.34, M["roof_terra"])
    add_box((-0.18, -0.18, 0.72), (0.09, 0.09, 0.28), M["brick"])
    add_ico((0.34, 0.32, 0.15), 0.11, M["foliage"], 1, (1.1, 1.1, 0.8), 1)
    add_ico((-0.36, -0.32, 0.16), 0.12, M["foliage_lt"], 1, (1.0, 1.1, 0.9), 2)
    finalize_and_export("anno_r1_c.glb")


def build_r1_d():
    """Mediterranean Ochre Courtyard Villa with arched veranda & cypress trees."""
    clear_scene(); M = get_mats()
    add_box((0, 0, 0.025), (0.98, 0.98, 0.05), M["cobble"])
    # U-shaped warm ochre villa enclosing sunny patio
    add_box((-0.12, 0.0, 0.24), (0.44, 0.68, 0.40), M["plaster_w"])
    add_box((0.18, -0.22, 0.20), (0.28, 0.24, 0.32), M["plaster_w"])
    add_box((0.18, 0.22, 0.20), (0.28, 0.24, 0.32), M["plaster_w"])
    add_mansard((-0.12, 0.0, 0.44), 0.50, 0.74, 0.16, 0.45, M["roof_terra"])
    add_mansard((0.18, -0.22, 0.36), 0.32, 0.28, 0.12, 0.45, M["roof_terra"])
    add_mansard((0.18, 0.22, 0.36), 0.32, 0.28, 0.12, 0.45, M["roof_terra"])
    add_box((0.11, 0.0, 0.24), (0.04, 0.24, 0.22), M["glass"])
    # Tall Mediterranean cypresses flanking courtyard
    for cy in [-0.36, 0.36]:
        add_cyl((0.36, cy, 0.14), 0.02, 0.16, M["wood"], 6)
        add_cone((0.36, cy, 0.36), 0.08, 0.015, 0.38, M["foliage"], 8)
    finalize_and_export("anno_r1_d.glb")


def build_r2_c():
    """Art Nouveau Grand Corner Rotunda Apartment with oxidized copper dome!"""
    clear_scene(); M = get_mats()
    add_box((0, 0, 0.03), (1.00, 1.00, 0.06), M["cobble"])
    add_box((-0.06, -0.06, 0.64), (0.80, 0.80, 1.18), M["haussmann"])
    add_box((-0.06, -0.06, 1.24), (0.86, 0.86, 0.06), M["stone_trim"])
    add_mansard((-0.06, -0.06, 1.27), 0.84, 0.84, 0.28, 0.65, M["roof_slate"])
    # Grand cylindrical corner rotunda tower + copper dome!
    add_cyl((0.26, 0.26, 0.72), 0.22, 1.34, M["stone"], 14)
    add_cyl((0.26, 0.26, 0.72), 0.23, 0.90, M["glass"], 14)
    add_cyl((0.26, 0.26, 1.40), 0.25, 0.06, M["stone_trim"], 14)
    add_ico((0.26, 0.26, 1.56), 0.23, M["copper"], 2, (1.0, 1.0, 1.1), 7)
    add_cone((0.26, 0.26, 1.88), 0.03, 0.005, 0.26, M["gold"], 8)
    finalize_and_export("anno_r2_c.glb")


def build_r2_d():
    """U-Shaped Parisian Grand Courtyard Apartment enclosing a leafy garden square."""
    clear_scene(); M = get_mats()
    add_box((0, 0, 0.03), (1.00, 1.00, 0.06), M["cobble"])
    # Back wing + two side wings framing private courtyard
    add_box((-0.26, 0, 0.64), (0.40, 0.90, 1.16), M["haussmann"])
    add_box((0.12, -0.30, 0.56), (0.56, 0.30, 1.00), M["haussmann"])
    add_box((0.12, 0.30, 0.56), (0.56, 0.30, 1.00), M["haussmann"])
    add_mansard((-0.26, 0, 1.22), 0.44, 0.94, 0.26, 0.6, M["roof_slate"])
    add_mansard((0.12, -0.30, 1.06), 0.60, 0.34, 0.22, 0.6, M["roof_terra"])
    add_mansard((0.12, 0.30, 1.06), 0.60, 0.34, 0.22, 0.6, M["roof_terra"])
    # Private courtyard tree & fountain
    add_cyl((0.18, 0.0, 0.16), 0.025, 0.22, M["wood"], 6)
    add_ico((0.18, 0.0, 0.32), 0.13, M["foliage_lt"], 1, (1.1, 1.1, 0.85), 9)
    finalize_and_export("anno_r2_d.glb")


def build_c1_b():
    """Anno 1800 Grand Covered Market Hall (Brick + Iron-Glass Skylight Clerestory + Vendor Stalls)."""
    clear_scene(); M = get_mats()
    add_box((0, 0, 0.03), (1.00, 1.00, 0.06), M["cobble"])
    add_box((0, 0, 0.26), (0.86, 0.72, 0.42), M["brick_fac"])
    add_gable((0, 0, 0.47), 0.90, 0.76, 0.24, M["roof_slate"])
    # Raised glass & iron skylight monitor running full length
    add_box((0, 0, 0.66), (0.76, 0.24, 0.16), M["glass"])
    add_gable((0, 0, 0.74), 0.80, 0.28, 0.10, M["copper"])
    # Front striped market awnings & gilded sign
    add_box((0, 0.41, 0.24), (0.76, 0.14, 0.03), M["awning"], rot=(-0.35, 0, 0))
    add_box((0, -0.41, 0.24), (0.76, 0.14, 0.03), M["awning"], rot=(0.35, 0, 0))
    add_cyl((0.44, 0, 0.56), 0.065, 0.02, M["gold"], 12, rot=(0, math.pi / 2, 0))
    finalize_and_export("anno_c1_b.glb")


def build_c2_c():
    """Cathedral-Inspired Neo-Gothic / Art-Deco Limestone Spire Tower."""
    clear_scene(); M = get_mats()
    add_box((0, 0, 0.035), (1.00, 1.00, 0.07), M["cobble"])
    add_box((0, 0, 0.34), (0.90, 0.90, 0.56), M["stone"])
    add_box((0, 0, 1.24), (0.76, 0.76, 1.28), M["haussmann"])
    # Stepped buttress setbacks
    add_box((0, 0, 2.26), (0.58, 0.58, 0.82), M["haussmann"])
    add_box((0, 0, 2.94), (0.40, 0.40, 0.58), M["stone"])
    add_box((0, 0, 2.94), (0.42, 0.22, 0.36), M["glass"])
    add_box((0, 0, 2.94), (0.22, 0.42, 0.36), M["glass"])
    # Dramatic pointed slate-and-gold spire + 4 corner pinnacles!
    add_cone((0, 0, 3.66), 0.25, 0.01, 0.90, M["roof_slate"], 4, rot=(0, 0, math.pi / 4))
    for sx in [-0.24, 0.24]:
        for sy in [-0.24, 0.24]:
            add_cone((sx, sy, 3.36), 0.06, 0.005, 0.36, M["copper"], 4)
    add_cyl((0, 0, 4.18), 0.015, 0.28, M["gold"], 6)
    finalize_and_export("anno_c2_c.glb")


def build_i1_c():
    """Riverside Grain Mill & Brick Hoist Warehouse."""
    clear_scene(); M = get_mats()
    add_box((0, 0, 0.03), (1.00, 1.00, 0.06), M["cobble"])
    add_box((-0.06, 0, 0.42), (0.70, 0.74, 0.74), M["brick_fac"])
    add_gable((-0.06, 0, 0.79), 0.76, 0.78, 0.28, M["roof_terra"])
    # Projecting timber hoist gable & crane beam
    add_box((0.30, 0, 0.66), (0.14, 0.22, 0.24), M["wood"])
    add_box((0.40, 0, 0.74), (0.16, 0.04, 0.04), M["iron"])
    add_box((0.36, -0.26, 0.14), (0.16, 0.16, 0.16), M["wood"])
    add_box((0.36, 0.24, 0.14), (0.16, 0.18, 0.14), M["wood"])
    finalize_and_export("anno_i1_c.glb")


# ---------------- 6 NEW CIVIC & UTILITY LANDMARKS ----------------

def build_water_pump():
    """Anno Riverside Waterworks & Elevated Water Tower (💧 河岸水泵站)."""
    clear_scene(); M = get_mats()
    add_box((0, 0, 0.03), (1.00, 1.00, 0.06), M["cobble"])
    # Brick & stone pump house with arched intake
    add_box((-0.14, 0, 0.26), (0.52, 0.64, 0.42), M["brick_fac"])
    add_gable((-0.14, 0, 0.47), 0.58, 0.68, 0.18, M["roof_slate"])
    # Filtration settling basin with shimmering blue water!
    add_box((0.24, -0.20, 0.14), (0.34, 0.34, 0.18), M["stone_trim"])
    add_box((0.24, -0.20, 0.22), (0.28, 0.28, 0.04), M["water"])
    # Grand brick-and-iron elevated city water tower!
    add_cone((0.22, 0.22, 0.38), 0.16, 0.12, 0.64, M["stone"], 10)
    add_cyl((0.22, 0.22, 0.80), 0.19, 0.26, M["copper"], 14)
    add_cone((0.22, 0.22, 1.03), 0.21, 0.01, 0.22, M["roof_slate"], 14)
    # Thick iron water intake pipes
    add_cyl((0.12, 0.0, 0.16), 0.045, 0.45, M["iron"], 8, rot=(0, math.pi / 2, 0))
    finalize_and_export("anno_water_pump.glb")


def build_hospital():
    """Grand Neoclassical Municipal Hospital (🏥 市立医院) with copper dome & courtyard."""
    clear_scene(); M = get_mats()
    add_box((0, 0, 0.03), (1.00, 1.00, 0.06), M["cobble"])
    # H-shaped grand limestone hospital complex
    add_box((0, 0, 0.44), (0.48, 0.86, 0.78), M["haussmann"])
    add_box((0, -0.32, 0.40), (0.86, 0.24, 0.70), M["haussmann"])
    add_box((0, 0.32, 0.40), (0.86, 0.24, 0.70), M["haussmann"])
    add_mansard((0, 0, 0.83), 0.52, 0.90, 0.22, 0.62, M["roof_slate"])
    add_mansard((0, -0.32, 0.75), 0.90, 0.28, 0.18, 0.62, M["roof_slate"])
    add_mansard((0, 0.32, 0.75), 0.90, 0.28, 0.18, 0.62, M["roof_slate"])
    # Central copper dome + red cross hospital emblem on front pediment!
    add_ico((0, 0, 1.12), 0.18, M["copper"], 2, (1, 1, 1.1), 3)
    add_box((0.26, 0, 0.82), (0.04, 0.18, 0.05), M["awning"])
    add_box((0.26, 0, 0.82), (0.04, 0.05, 0.18), M["awning"])
    finalize_and_export("anno_hospital.glb")


def build_fire_station():
    """Classic Anno 1800 Red-Brick Firehouse with tall bell/hose tower (🚒 消防总局)."""
    clear_scene(); M = get_mats()
    add_box((0, 0, 0.03), (1.00, 1.00, 0.06), M["cobble"])
    add_box((-0.06, 0.06, 0.34), (0.76, 0.68, 0.58), M["brick_fac"])
    add_mansard((-0.06, 0.06, 0.63), 0.80, 0.72, 0.20, 0.65, M["roof_slate"])
    # Twin bright red arched fire-engine bay doors
    add_box((0.33, -0.10, 0.18), (0.04, 0.22, 0.26), M["awning"])
    add_box((0.33, 0.20, 0.18), (0.04, 0.22, 0.26), M["awning"])
    # Iconic tall brick fire lookout & hose-drying bell tower!
    add_box((-0.26, -0.26, 0.68), (0.24, 0.24, 1.26), M["brick"])
    add_box((-0.26, -0.26, 1.32), (0.28, 0.28, 0.05), M["stone_trim"])
    add_cone((-0.26, -0.26, 1.54), 0.20, 0.01, 0.40, M["roof_terra"], 4, rot=(0, 0, math.pi / 4))
    add_cyl((-0.26, -0.26, 1.24), 0.05, 0.08, M["gold"], 10)
    finalize_and_export("anno_fire.glb")


def build_police():
    """Grand Ashlar-Stone European Police Precinct with portico & blue-slate cupola (🚓 市政警署)."""
    clear_scene(); M = get_mats()
    add_box((0, 0, 0.03), (1.00, 1.00, 0.06), M["cobble"])
    add_box((-0.04, 0, 0.42), (0.76, 0.80, 0.74), M["stone"])
    add_box((-0.04, 0, 0.42), (0.78, 0.72, 0.54), M["haussmann"])
    # Columned front portico
    add_box((0.38, 0, 0.09), (0.14, 0.48, 0.08), M["stone_trim"])
    for cy in [-0.18, -0.06, 0.06, 0.18]:
        add_cyl((0.40, cy, 0.28), 0.025, 0.34, M["stone_trim"], 8)
    add_box((0.38, 0, 0.47), (0.16, 0.52, 0.06), M["stone_trim"])
    add_mansard((-0.04, 0, 0.79), 0.82, 0.86, 0.24, 0.64, M["roof_slate"])
    add_cyl((0.0, 0, 1.08), 0.14, 0.18, M["stone_trim"], 10)
    add_ico((0.0, 0, 1.20), 0.15, M["roof_slate"], 2, (1, 1, 1.0), 4)
    add_cyl((0.0, 0, 1.38), 0.02, 0.18, M["gold"], 6)
    finalize_and_export("anno_police.glb")


def build_school():
    """Royal Academy / Collegiate Quadrangle with clocktower & green courtyard (🎓 皇家学院)."""
    clear_scene(); M = get_mats()
    add_box((0, 0, 0.03), (1.00, 1.00, 0.06), M["cobble"])
    # Main collegiate red-brick & stone hall
    add_box((-0.12, 0, 0.38), (0.52, 0.86, 0.66), M["brick_fac"])
    add_gable((-0.12, 0, 0.71), 0.58, 0.90, 0.24, M["roof_terra"])
    # Central stone clocktower rising from roof ridge!
    add_box((0.08, 0, 0.64), (0.24, 0.24, 1.18), M["stone"])
    add_cyl((0.21, 0, 1.08), 0.065, 0.02, M["gold"], 12, rot=(0, math.pi / 2, 0))
    add_cone((0.08, 0, 1.42), 0.18, 0.01, 0.42, M["copper"], 4, rot=(0, 0, math.pi / 4))
    # Front manicured campus lawn + 2 trees
    add_box((0.30, 0, 0.065), (0.26, 0.64, 0.03), M["foliage"])
    for cy in [-0.26, 0.26]:
        add_cyl((0.32, cy, 0.16), 0.022, 0.18, M["wood"], 6)
        add_ico((0.32, cy, 0.30), 0.10, M["foliage_lt"], 1, (1, 1, 0.9), 5)
    finalize_and_export("anno_school.glb")


def build_pylon():
    """High-Voltage Steel Lattice Power Transmission Tower (🗼 高压输电铁塔)."""
    clear_scene(); M = get_mats()
    add_box((0, 0, 0.03), (0.44, 0.44, 0.06), M["stone_trim"])
    # 4 tapered steel corner legs
    for sx in [-1, 1]:
        for sy in [-1, 1]:
            add_cyl((sx * 0.10, sy * 0.10, 0.78), 0.018, 1.54, M["iron"], 5, rot=(sy * 0.08, -sx * 0.08, 0))
    # Horizontal cross-bracing & dual insulator arms
    for z, w in [(0.45, 0.24), (0.85, 0.18), (1.18, 0.56), (1.42, 0.42)]:
        add_box((0, 0, z), (w, 0.04, 0.04), M["iron"])
        add_box((0, 0, z), (0.04, w, 0.04), M["iron"])
    # Ceramic insulators at cross-arm tips
    for x in [-0.26, 0.26]:
        add_cyl((x, 0, 1.13), 0.022, 0.09, M["glass"], 8)
    for x in [-0.19, 0.19]:
        add_cyl((x, 0, 1.37), 0.022, 0.09, M["glass"], 8)
    add_cone((0, 0, 1.62), 0.05, 0.005, 0.22, M["iron"], 4)
    finalize_and_export("anno_pylon.glb")


if __name__ == "__main__":
    build_r1_c()
    build_r1_d()
    build_r2_c()
    build_r2_d()
    build_c1_b()
    build_c2_c()
    build_i1_c()
    build_water_pump()
    build_hospital()
    build_fire_station()
    build_police()
    build_school()
    build_pylon()
    print("All 13 new Anno buildings, civic landmarks & power pylon exported successfully!")
