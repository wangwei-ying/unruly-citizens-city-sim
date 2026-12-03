import os, math
import bpy
import bmesh
from mathutils import Vector, Matrix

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


def get_anno_mats():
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
    # Organic displacement for foliage clusters (never geometric balls!)
    for i, v in enumerate(obj.data.vertices):
        f = 1.0 + 0.16 * math.sin(i * 3.7 + seed) * math.cos(i * 2.1 - seed)
        v.co.x *= scale[0] * f
        v.co.y *= scale[1] * f
        v.co.z *= scale[2] * f
    obj.data.materials.append(mat)
    return obj


def add_gable_roof(loc, sx, sy, sz, mat, rot_z=0.0):
    mesh = bpy.data.meshes.new("Gable")
    hx, hy = sx / 2, sy / 2
    verts = [
        (-hx, -hy, 0), (hx, -hy, 0), (hx, hy, 0), (-hx, hy, 0),
        (-hx, 0, sz), (hx, 0, sz)
    ]
    faces = [(0, 1, 5, 4), (2, 3, 4, 5), (0, 4, 3), (1, 2, 5), (0, 3, 2, 1)]
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new("Gable", mesh)
    obj.location = loc
    obj.rotation_euler = (0, 0, rot_z)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def add_mansard_roof(loc, sx, sy, sz, top_ratio, mat):
    """Authentic Parisian / Anno 1800 sloped mansard roof frustum."""
    mesh = bpy.data.meshes.new("Mansard")
    hx, hy = sx / 2, sy / 2
    tx, ty = hx * top_ratio, hy * top_ratio
    verts = [
        (-hx, -hy, 0), (hx, -hy, 0), (hx, hy, 0), (-hx, hy, 0),
        (-tx, -ty, sz), (tx, -ty, sz), (tx, ty, sz), (-tx, ty, sz)
    ]
    faces = [
        (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7),
        (4, 5, 6, 7), (0, 3, 2, 1)
    ]
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new("Mansard", mesh)
    obj.location = loc
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def add_dormer(loc, facing_rot_z, mat_wall, mat_roof, mat_glass, scale=1.0):
    """Sculpted projecting roof dormer window (老虎窗) — signature Anno 1800 detail!"""
    s = scale
    c, sn = math.cos(facing_rot_z), math.sin(facing_rot_z)
    def off(dx, dy, dz):
        return (loc[0] + dx * c - dy * sn, loc[1] + dx * sn + dy * c, loc[2] + dz)
    add_box(off(0, 0, 0.05 * s), (0.12 * s, 0.11 * s, 0.11 * s), mat_wall, rot=(0, 0, facing_rot_z))
    add_box(off(0.058 * s, 0, 0.05 * s), (0.015 * s, 0.068 * s, 0.072 * s), mat_glass, rot=(0, 0, facing_rot_z))
    add_gable_roof(off(0, 0, 0.105 * s), 0.15 * s, 0.14 * s, 0.065 * s, mat_roof, rot_z=facing_rot_z)


def add_window_row(x_face, y_list, z, normal_x, mat_glass, mat_trim, w=0.085, h=0.14, add_balcony=False, mat_iron=None):
    """3D recessed window frames with projecting stone sill + optional wrought-iron balcony."""
    sgn = 1.0 if normal_x > 0 else -1.0
    for y in y_list:
        # Stone frame surround
        add_box((x_face + sgn * 0.008, y, z), (0.022, w + 0.026, h + 0.026), mat_trim)
        # Glass pane
        add_box((x_face + sgn * 0.014, y, z), (0.016, w, h), mat_glass)
        # Projecting stone sill
        add_box((x_face + sgn * 0.020, y, z - h * 0.52), (0.036, w + 0.04, 0.018), mat_trim)
        if add_balcony and mat_iron:
            add_box((x_face + sgn * 0.045, y, z - h * 0.56), (0.075, w + 0.06, 0.020), mat_trim)
            add_box((x_face + sgn * 0.080, y, z - h * 0.28), (0.012, w + 0.06, 0.065), mat_iron)
            add_box((x_face + sgn * 0.045, y - (w + 0.05) * 0.5, z - h * 0.28), (0.072, 0.012, 0.065), mat_iron)
            add_box((x_face + sgn * 0.045, y + (w + 0.05) * 0.5, z - h * 0.28), (0.072, 0.012, 0.065), mat_iron)


def add_window_row_y(y_face, x_list, z, normal_y, mat_glass, mat_trim, w=0.085, h=0.14, add_balcony=False, mat_iron=None):
    sgn = 1.0 if normal_y > 0 else -1.0
    for x in x_list:
        add_box((x, y_face + sgn * 0.008, z), (w + 0.026, 0.022, h + 0.026), mat_trim)
        add_box((x, y_face + sgn * 0.014, z), (w, 0.016, h), mat_glass)
        add_box((x, y_face + sgn * 0.020, z - h * 0.52), (w + 0.04, 0.036, 0.018), mat_trim)
        if add_balcony and mat_iron:
            add_box((x, y_face + sgn * 0.045, z - h * 0.56), (w + 0.06, 0.075, 0.020), mat_trim)
            add_box((x, y_face + sgn * 0.080, z - h * 0.28), (w + 0.06, 0.012, 0.065), mat_iron)


def finalize_and_export(filename):
    """Apply transforms, merge meshes by material (for ultra-fast InstancedMesh), compute world-scale box UVs, and export pure-geometry GLB."""
    # Group objects by their first material
    by_mat = {}
    for obj in list(bpy.context.scene.objects):
        if obj.type != 'MESH' or not obj.data.materials:
            continue
        mname = obj.data.materials[0].name
        by_mat.setdefault(mname, []).append(obj)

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

        # Compute clean tri-planar architectural UVs (exact 1:1 floor alignment for photoreal facades!)
        bm = bmesh.new()
        bm.from_mesh(merged.data)
        uv_layer = bm.loops.layers.uv.verify()
        if mname in ("AnnoHaussmann", "AnnoBrickFac"):
            scale_u, scale_v = 1.05, 1.05
        elif mname in ("AnnoRoofTerra", "AnnoRoofSlate"):
            scale_u, scale_v = 1.85, 1.85
        elif mname == "AnnoCobble":
            scale_u, scale_v = 1.45, 1.45
        else:
            scale_u, scale_v = 1.65, 1.65

        for face in bm.faces:
            n = face.normal
            ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
            for loop in face.loops:
                co = loop.vert.co
                if az >= ax and az >= ay:
                    u, v = (co.x + 0.5) * scale_u, (co.y + 0.5) * scale_v
                elif ax >= ay:
                    u, v = (co.y + 0.5) * scale_u, co.z * scale_v
                else:
                    u, v = (co.x + 0.5) * scale_u, co.z * scale_v
                loop[uv_layer].uv = (u, v)
        bm.to_mesh(merged.data)
        bm.free()

    path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        export_yup=True,
        export_materials='EXPORT',
        export_texcoords=True,
        export_normals=True
    )
    print(f"Exported Anno-grade Blender GLB: {path}")


# ============================================================================
# 14 SCULPTED ANNO-STYLE ARCHITECTURAL & ORGANIC TREE MODELS
# ============================================================================

def build_anno_r1_a():
    """Artisan European Cottage with terracotta gable roof, dormers, stone yard wall & chimney."""
    clear_scene()
    M = get_anno_mats()
    # Grounded cobblestone courtyard plinth + low stone garden walls
    add_box((0, 0, 0.025), (0.94, 0.94, 0.05), M["cobble"])
    add_box((-0.44, 0, 0.09), (0.04, 0.92, 0.11), M["stone_trim"])
    add_box((0, -0.44, 0.09), (0.92, 0.04, 0.11), M["stone_trim"])
    add_box((0, 0.44, 0.09), (0.92, 0.04, 0.11), M["stone_trim"])

    # Stone foundation + plaster main house + brick side wing
    add_box((-0.05, 0.06, 0.08), (0.58, 0.50, 0.09), M["stone_trim"])
    add_box((-0.05, 0.06, 0.28), (0.54, 0.46, 0.34), M["plaster"])
    add_gable_roof((-0.05, 0.06, 0.45), 0.62, 0.56, 0.28, M["roof_terra"])
    # Sculpted roof dormers front & back
    add_dormer((0.12, 0.06, 0.49), 0.0, M["plaster"], M["roof_terra"], M["glass"], 0.95)
    add_dormer((-0.22, 0.06, 0.49), math.pi, M["plaster"], M["roof_terra"], M["glass"], 0.95)
    # Brick side annex + pitched roof
    add_box((0.08, -0.24, 0.19), (0.34, 0.26, 0.28), M["brick"])
    add_gable_roof((0.08, -0.24, 0.33), 0.38, 0.30, 0.14, M["roof_terra"], rot_z=math.pi / 2)
    # Recessed 3D windows + timber porch + brick chimney
    add_window_row(0.22, [-0.06, 0.18], 0.29, 1, M["glass"], M["stone_trim"], 0.09, 0.13)
    add_window_row(-0.32, [-0.06, 0.18], 0.29, -1, M["glass"], M["stone_trim"], 0.09, 0.13)
    add_box((0.26, 0.06, 0.07), (0.12, 0.24, 0.05), M["stone_trim"])
    add_box((0.27, 0.06, 0.25), (0.14, 0.26, 0.03), M["wood"], rot=(0, 0.22, 0))
    add_cyl((0.31, -0.04, 0.16), 0.015, 0.18, M["wood"], 6)
    add_cyl((0.31, 0.16, 0.16), 0.015, 0.18, M["wood"], 6)
    add_box((-0.18, 0.20, 0.62), (0.09, 0.09, 0.34), M["brick"])
    add_box((-0.18, 0.20, 0.80), (0.11, 0.11, 0.03), M["stone_trim"])
    # Organic garden bush/tree in courtyard
    add_cyl((-0.30, -0.28, 0.14), 0.025, 0.18, M["wood"], 6)
    add_ico((-0.30, -0.28, 0.28), 0.12, M["foliage"], 1, (1.1, 1.1, 0.9), 1)
    add_ico((-0.24, -0.32, 0.22), 0.08, M["foliage_lt"], 1, (1.0, 1.0, 0.9), 2)
    finalize_and_export("anno_r1_a.glb")


def build_anno_r1_b():
    """European Slate-Roof Manor Villa with corner turret, bay window & courtyard."""
    clear_scene()
    M = get_anno_mats()
    add_box((0, 0, 0.025), (0.94, 0.94, 0.05), M["cobble"])
    add_box((-0.02, 0.02, 0.09), (0.64, 0.58, 0.10), M["stone_trim"])
    add_box((-0.02, 0.02, 0.34), (0.60, 0.54, 0.42), M["plaster_w"])
    # Projecting cornice + steep slate mansard roof
    add_box((-0.02, 0.02, 0.56), (0.65, 0.59, 0.04), M["stone_trim"])
    add_mansard_roof((-0.02, 0.02, 0.58), 0.64, 0.58, 0.24, 0.62, M["roof_slate"])
    add_dormer((0.23, 0.02, 0.60), 0.0, M["stone_trim"], M["roof_slate"], M["glass"], 0.9)
    add_dormer((-0.27, 0.02, 0.60), math.pi, M["stone_trim"], M["roof_slate"], M["glass"], 0.9)
    # Corner octagonal turret with slate spire!
    add_cyl((0.24, 0.24, 0.36), 0.14, 0.60, M["stone"], 8)
    add_cone((0.24, 0.24, 0.80), 0.17, 0.01, 0.30, M["roof_slate"], 8)
    # 3D windows + wrought-iron entry
    add_window_row(0.28, [-0.14, 0.04], 0.26, 1, M["glass"], M["stone_trim"], 0.09, 0.13)
    add_window_row(0.28, [-0.14, 0.04], 0.44, 1, M["glass"], M["stone_trim"], 0.09, 0.12, True, M["iron"])
    add_window_row_y(-0.25, [-0.16, 0.02, 0.16], 0.26, -1, M["glass"], M["stone_trim"], 0.08, 0.13)
    add_window_row_y(-0.25, [-0.16, 0.02, 0.16], 0.44, -1, M["glass"], M["stone_trim"], 0.08, 0.12)
    add_box((-0.18, -0.14, 0.80), (0.09, 0.09, 0.22), M["brick"])
    # Courtyard greenery
    add_ico((-0.34, 0.30, 0.14), 0.09, M["foliage"], 1, (1.2, 1.0, 0.8), 3)
    add_ico((0.34, -0.32, 0.14), 0.09, M["foliage_lt"], 1, (1.0, 1.2, 0.8), 4)
    finalize_and_export("anno_r1_b.glb")


def build_anno_r2_a():
    """Anno 1800 Investor / Parisian Haussmann 4-story Apartment with photorealistic facade, mansard & dormers!"""
    clear_scene()
    M = get_anno_mats()
    add_box((0, 0, 0.03), (1.00, 1.00, 0.06), M["cobble"])
    # Continuous Parisian Haussmann limestone block (tight 0.94 footprint eliminates chessboard gaps!)
    add_box((0, 0, 0.16), (0.92, 0.90, 0.24), M["stone"])
    add_box((0, 0, 0.29), (0.96, 0.94, 0.045), M["stone_trim"])
    add_box((0, 0, 0.77), (0.90, 0.88, 0.92), M["haussmann"])
    add_box((0, 0, 1.24), (0.97, 0.95, 0.065), M["stone_trim"])
    # Corner stone pilasters for sculptural depth
    for sx in [-0.45, 0.45]:
        for sy in [-0.44, 0.44]:
            add_box((sx, sy, 0.77), (0.055, 0.055, 0.94), M["stone_trim"])
    # Sculpted Parisian Mansard Slate Roof + iron roof cresting
    add_mansard_roof((0, 0, 1.27), 0.94, 0.92, 0.34, 0.66, M["roof_slate"])
    add_box((0, 0, 1.62), (0.62, 0.60, 0.035), M["iron"])
    for dy in [-0.26, 0.0, 0.26]:
        add_dormer((0.40, dy, 1.30), 0.0, M["stone_trim"], M["roof_slate"], M["glass"], 1.05)
        add_dormer((-0.40, dy, 1.30), math.pi, M["stone_trim"], M["roof_slate"], M["glass"], 1.05)
    for dx in [-0.22, 0.22]:
        add_dormer((dx, 0.39, 1.30), math.pi / 2, M["stone_trim"], M["roof_slate"], M["glass"], 1.05)
        add_dormer((dx, -0.39, 1.30), -math.pi / 2, M["stone_trim"], M["roof_slate"], M["glass"], 1.05)
    add_box((-0.20, -0.18, 1.68), (0.11, 0.13, 0.24), M["brick"])
    add_box((0.20, 0.18, 1.68), (0.11, 0.13, 0.24), M["brick"])
    finalize_and_export("anno_r2_a.glb")


def build_anno_r2_b():
    """Grand Red-Brick & Limestone European 4.5-story Residential Block with photorealistic brick facade & terracotta roof."""
    clear_scene()
    M = get_anno_mats()
    add_box((0, 0, 0.03), (1.00, 1.00, 0.06), M["cobble"])
    add_box((0, 0, 0.18), (0.92, 0.88, 0.28), M["stone"])
    add_box((0, 0, 0.33), (0.96, 0.92, 0.045), M["stone_trim"])
    add_box((0, 0, 0.84), (0.90, 0.86, 0.98), M["brick_fac"])
    for sx in [-0.45, 0.45]:
        for sy in [-0.43, 0.43]:
            add_box((sx, sy, 0.84), (0.065, 0.065, 1.00), M["stone_trim"])
    add_box((0, 0, 1.34), (0.96, 0.92, 0.065), M["stone_trim"])
    add_mansard_roof((0, 0, 1.37), 0.94, 0.90, 0.36, 0.54, M["roof_terra"])
    add_gable_roof((0.36, 0, 1.37), 0.30, 0.38, 0.28, M["roof_terra"], rot_z=0.0)
    add_box((0.46, 0, 1.46), (0.04, 0.28, 0.18), M["stone_trim"])
    add_box((0.48, 0, 1.46), (0.02, 0.13, 0.12), M["glass"])
    add_box((-0.16, 0.16, 1.76), (0.11, 0.11, 0.24), M["brick"])
    finalize_and_export("anno_r2_b.glb")


def build_anno_c1_a():
    """European Arcaded Corner Department Store with photorealistic Haussmann gallery, awnings & gilded clock."""
    clear_scene()
    M = get_anno_mats()
    add_box((0, 0, 0.03), (1.00, 1.00, 0.06), M["cobble"])
    add_box((0, 0, 0.24), (0.84, 0.84, 0.38), M["glass"])
    for p in [-0.40, -0.13, 0.13, 0.40]:
        add_box((0.44, p, 0.24), (0.065, 0.065, 0.40), M["stone_trim"])
        add_box((-0.44, p, 0.24), (0.065, 0.065, 0.40), M["stone_trim"])
        add_box((p, 0.44, 0.24), (0.065, 0.065, 0.40), M["stone_trim"])
        add_box((p, -0.44, 0.24), (0.065, 0.065, 0.40), M["stone_trim"])
    add_box((0.48, 0, 0.40), (0.14, 0.84, 0.03), M["awning"], rot=(0, 0.35, 0))
    add_box((0, 0.48, 0.40), (0.84, 0.14, 0.03), M["awning"], rot=(-0.35, 0, 0))
    add_box((0, 0, 0.45), (0.96, 0.96, 0.055), M["stone_trim"])
    add_box((0, 0, 0.78), (0.88, 0.88, 0.62), M["haussmann"])
    add_box((0, 0, 1.10), (0.96, 0.96, 0.065), M["stone_trim"])
    add_mansard_roof((0, 0, 1.13), 0.92, 0.92, 0.32, 0.62, M["roof_slate"])
    add_box((0.43, 0, 1.25), (0.06, 0.30, 0.24), M["stone_trim"])
    add_cyl((0.47, 0, 1.27), 0.07, 0.025, M["gold"], 12, rot=(0, math.pi / 2, 0))
    finalize_and_export("anno_c1_a.glb")


def build_anno_c2_a():
    """Beaux-Arts Grand Exchange / Domed Landmark Skyscraper (verdigris copper dome + Haussmann limestone shaft!)."""
    clear_scene()
    M = get_anno_mats()
    add_box((0, 0, 0.035), (1.00, 1.00, 0.07), M["cobble"])
    add_box((0, 0, 0.30), (0.90, 0.90, 0.48), M["stone"])
    add_box((0, 0, 0.30), (0.92, 0.68, 0.34), M["glass"])
    add_box((0, 0, 0.30), (0.68, 0.92, 0.34), M["glass"])
    add_box((0, 0, 0.56), (0.96, 0.96, 0.075), M["stone_trim"])
    add_box((0, 0, 1.40), (0.76, 0.76, 1.62), M["haussmann"])
    for sx in [-0.38, 0.38]:
        for sy in [-0.38, 0.38]:
            add_box((sx, sy, 1.40), (0.12, 0.12, 1.66), M["stone_trim"])
    for z in [1.05, 1.72, 2.22]:
        add_box((0, 0, z), (0.84, 0.84, 0.06), M["stone_trim"])
    add_box((0, 0, 2.52), (0.58, 0.58, 0.56), M["haussmann"])
    add_box((0, 0, 2.82), (0.64, 0.64, 0.065), M["stone_trim"])
    add_cyl((0, 0, 2.98), 0.27, 0.30, M["stone_trim"], 14)
    add_ico((0, 0, 3.16), 0.28, M["copper"], 2, (1.0, 1.0, 1.15), 5)
    add_cyl((0, 0, 3.50), 0.075, 0.18, M["gold"], 10)
    add_cone((0, 0, 3.80), 0.04, 0.005, 0.46, M["gold"], 10)
    finalize_and_export("anno_c2_a.glb")


def build_anno_c2_b():
    """Realistic European Stone-and-Glass High-Rise with stepped setbacks & mullion fins."""
    clear_scene()
    M = get_anno_mats()
    add_box((0, 0, 0.035), (1.00, 1.00, 0.07), M["cobble"])
    add_box((0, 0, 0.28), (0.88, 0.88, 0.44), M["glass"])
    for p in [-0.40, -0.20, 0.0, 0.20, 0.40]:
        add_box((0.44, p, 0.28), (0.055, 0.055, 0.46), M["stone_trim"])
        add_box((-0.44, p, 0.28), (0.055, 0.055, 0.46), M["stone_trim"])
        add_box((p, 0.44, 0.28), (0.055, 0.055, 0.46), M["stone_trim"])
        add_box((p, -0.44, 0.28), (0.055, 0.055, 0.46), M["stone_trim"])
    add_box((0, 0, 0.52), (0.94, 0.94, 0.065), M["stone_trim"])

    add_box((0, 0, 1.32), (0.76, 0.76, 1.54), M["glass"])
    for p in [-0.37, -0.18, 0.18, 0.37]:
        add_box((0.38, p, 1.32), (0.05, 0.05, 1.56), M["stone_trim"])
        add_box((-0.38, p, 1.32), (0.05, 0.05, 1.56), M["stone_trim"])
        add_box((p, 0.38, 1.32), (0.05, 0.05, 1.56), M["stone_trim"])
        add_box((p, -0.38, 1.32), (0.05, 0.05, 1.56), M["stone_trim"])
    for z in [0.90, 1.32, 1.72, 2.10]:
        add_box((0, 0, z), (0.82, 0.82, 0.055), M["iron"])

    add_box((0, 0, 2.66), (0.58, 0.58, 1.06), M["glass"])
    for sx in [-0.29, 0.29]:
        for sy in [-0.29, 0.29]:
            add_box((sx, sy, 2.66), (0.085, 0.085, 1.10), M["stone_trim"])
    add_box((0, 0, 3.22), (0.62, 0.62, 0.07), M["iron"])
    add_box((0, 0, 3.36), (0.38, 0.38, 0.22), M["stone"])
    add_cyl((-0.10, 0, 3.74), 0.016, 0.56, M["iron"], 6)
    add_cyl((0.10, 0, 3.68), 0.013, 0.44, M["iron"], 6)
    add_ico((0.32, 0.32, 2.16), 0.065, M["foliage"], 1, (1, 1, 0.8), 6)
    add_ico((-0.32, -0.32, 2.16), 0.065, M["foliage_lt"], 1, (1, 1, 0.8), 7)
    finalize_and_export("anno_c2_b.glb")


def build_anno_i1_a():
    """Classic Anno 1800 Red-Brick Industrial Factory with photorealistic arched brick windows & chimney!"""
    clear_scene()
    M = get_anno_mats()
    add_box((0, 0, 0.03), (1.00, 1.00, 0.06), M["cobble"])
    add_box((-0.08, 0.02, 0.34), (0.72, 0.72, 0.58), M["brick_fac"])
    for p in [-0.34, 0.0, 0.34]:
        add_box((0.29, p, 0.34), (0.05, 0.06, 0.60), M["brick"])
        add_box((-0.45, p, 0.34), (0.05, 0.06, 0.60), M["brick"])
    for dx in [-0.28, -0.08, 0.12]:
        add_gable_roof((dx, 0.02, 0.63), 0.21, 0.74, 0.18, M["roof_slate"], rot_z=math.pi / 2)
        add_box((dx + 0.05, 0.02, 0.70), (0.02, 0.64, 0.09), M["glass"])
    add_box((0.34, -0.28, 0.16), (0.18, 0.18, 0.26), M["stone"])
    add_cone((0.34, -0.28, 0.74), 0.085, 0.052, 0.98, M["brick"], 8)
    add_cyl((0.34, -0.28, 1.24), 0.066, 0.05, M["stone_trim"], 8)
    add_cyl((0.35, 0.24, 0.48), 0.10, 0.18, M["wood"], 10)
    add_cone((0.35, 0.24, 0.62), 0.115, 0.01, 0.11, M["roof_slate"], 10)
    for lx in [-0.05, 0.05]:
        for ly in [-0.05, 0.05]:
            add_cyl((0.35 + lx, 0.24 + ly, 0.22), 0.012, 0.36, M["iron"], 5)
    finalize_and_export("anno_i1_a.glb")


def build_anno_i1_b():
    """Foundry & Riveted Silo Logistics Complex."""
    clear_scene()
    M = get_anno_mats()
    add_box((0, 0, 0.03), (1.00, 1.00, 0.06), M["cobble"])
    add_box((-0.14, 0.04, 0.30), (0.58, 0.68, 0.50), M["brick_fac"])
    add_gable_roof((-0.14, 0.04, 0.55), 0.62, 0.72, 0.21, M["roof_slate"])
    for sy in [-0.24, 0.04, 0.30]:
        add_cyl((0.27, sy, 0.40), 0.115, 0.68, M["iron"], 12)
        add_cone((0.27, sy, 0.79), 0.12, 0.02, 0.10, M["roof_slate"], 12)
    add_box((0.06, 0.04, 0.60), (0.42, 0.07, 0.07), M["iron"])
    add_box((-0.26, -0.36, 0.12), (0.16, 0.12, 0.12), M["wood"])
    add_box((-0.06, -0.36, 0.12), (0.14, 0.12, 0.12), M["wood"])
    add_cone((0.29, -0.36, 0.60), 0.065, 0.042, 0.90, M["brick"], 8)
    finalize_and_export("anno_i1_b.glb")


def build_anno_power():
    """Monumental Victorian-Modern Power Station with brick turbine hall + hyperbolic cooling towers."""
    clear_scene()
    M = get_anno_mats()
    add_box((0, 0, 0.03), (0.96, 0.96, 0.06), M["cobble"])
    # Brick turbine hall with clerestory glass monitor
    add_box((-0.12, -0.22, 0.28), (0.64, 0.38, 0.46), M["brick"])
    add_gable_roof((-0.12, -0.22, 0.51), 0.68, 0.42, 0.16, M["roof_slate"])
    add_box((-0.12, -0.22, 0.62), (0.48, 0.12, 0.12), M["glass"])
    add_window_row_y(-0.41, [-0.30, -0.12, 0.06], 0.28, -1, M["glass"], M["iron"], 0.12, 0.28)
    # Twin hyperbolic cooling towers
    for cx, sc in [(-0.18, 1.0), (0.20, 0.88)]:
        add_cone((cx, 0.18, 0.28 * sc), 0.20 * sc, 0.13 * sc, 0.48 * sc, M["stone"], 16)
        add_cone((cx, 0.18, 0.72 * sc), 0.13 * sc, 0.165 * sc, 0.42 * sc, M["stone_trim"], 16)
        add_cyl((cx, 0.18, 0.94 * sc), 0.17 * sc, 0.035, M["iron"], 16)
    finalize_and_export("power_plant.glb")


def build_anno_bus():
    """Grand European Glass-and-Iron Barrel-Vault Transit Station!"""
    clear_scene()
    M = get_anno_mats()
    add_box((0, 0, 0.03), (0.96, 0.96, 0.06), M["cobble"])
    # Neoclassical stone headhouse with clock pediment
    add_box((-0.26, 0, 0.26), (0.28, 0.76, 0.44), M["stone"])
    add_mansard_roof((-0.26, 0, 0.48), 0.32, 0.80, 0.18, 0.65, M["roof_slate"])
    add_box((-0.11, 0, 0.56), (0.04, 0.22, 0.18), M["stone_trim"])
    add_cyl((-0.08, 0, 0.58), 0.055, 0.02, M["gold"], 12, rot=(0, math.pi / 2, 0))
    # Sweeping curved glass-and-iron transit shed vault
    add_cyl((0.16, 0, 0.34), 0.28, 0.58, M["glass"], 14, rot=(0, math.pi / 2, 0))
    for rx in [-0.08, 0.16, 0.40]:
        add_cyl((rx, 0, 0.34), 0.29, 0.03, M["iron"], 14, rot=(0, math.pi / 2, 0))
        add_cyl((rx, -0.28, 0.18), 0.022, 0.30, M["iron"], 6)
        add_cyl((rx, 0.28, 0.18), 0.022, 0.30, M["iron"], 6)
    finalize_and_export("depot_bus.glb")


def build_anno_park():
    """Formal European Cobblestone Plaza with tiered stone fountain, boxwood hedges & 4 sculpted oaks."""
    clear_scene()
    M = get_anno_mats()
    add_box((0, 0, 0.025), (0.96, 0.96, 0.05), M["cobble"])
    # 4 neat lawn quadrants with low boxwood borders
    for sx in [-0.26, 0.26]:
        for sy in [-0.26, 0.26]:
            add_box((sx, sy, 0.06), (0.34, 0.34, 0.04), M["foliage"])
            # Sculpted corner oak tree
            add_cyl((sx * 1.15, sy * 1.15, 0.18), 0.028, 0.24, M["wood"], 6)
            add_ico((sx * 1.15, sy * 1.15, 0.35), 0.13, M["foliage"], 1, (1.1, 1.1, 0.85), int((sx + sy) * 10))
            add_ico((sx * 1.05, sy * 1.22, 0.30), 0.09, M["foliage_lt"], 1, (1.0, 1.0, 0.85), int((sx - sy) * 10))
    # Grand central 2-tier European stone fountain
    add_cyl((0, 0, 0.09), 0.21, 0.09, M["stone_trim"], 16)
    add_cyl((0, 0, 0.115), 0.175, 0.05, M["water"], 16)
    add_cyl((0, 0, 0.22), 0.045, 0.22, M["stone_trim"], 10)
    add_cyl((0, 0, 0.28), 0.11, 0.04, M["stone_trim"], 14)
    add_cyl((0, 0, 0.35), 0.025, 0.10, M["gold"], 8)
    finalize_and_export("park.glb")


def build_anno_tree_oak():
    """Sculpted Organic Broadleaf Oak Tree (multi-cluster leafy canopy, ZERO cones!)."""
    clear_scene()
    M = get_anno_mats()
    # Tapered organic trunk + 3 spreading limbs
    add_cone((0, 0, 0.34), 0.11, 0.055, 0.68, M["wood"], 7)
    add_cyl((0.08, 0.04, 0.60), 0.032, 0.34, M["wood"], 6, rot=(0.35, -0.45, 0))
    add_cyl((-0.08, -0.05, 0.58), 0.032, 0.34, M["wood"], 6, rot=(-0.35, 0.45, 0))
    add_cyl((0.02, -0.09, 0.62), 0.028, 0.30, M["wood"], 6, rot=(-0.45, -0.15, 0))
    # 7 overlapping sculpted organic foliage clusters (dappled olive-emerald + sunlit crown)
    add_ico((0.0, 0.0, 0.96), 0.34, M["foliage"], 1, (1.18, 1.12, 0.82), 11)
    add_ico((0.24, 0.12, 0.82), 0.25, M["foliage"], 1, (1.1, 1.0, 0.85), 12)
    add_ico((-0.24, -0.10, 0.80), 0.26, M["foliage"], 1, (1.05, 1.15, 0.85), 13)
    add_ico((0.08, -0.24, 0.84), 0.23, M["foliage_lt"], 1, (1.0, 1.0, 0.88), 14)
    add_ico((-0.14, 0.22, 0.86), 0.24, M["foliage_lt"], 1, (1.1, 1.0, 0.82), 15)
    add_ico((0.04, 0.04, 1.16), 0.22, M["foliage_lt"], 1, (1.15, 1.05, 0.78), 16)
    finalize_and_export("anno_tree_oak.glb")


def build_anno_tree_linden():
    """Tall Sculpted Mediterranean / European Avenue Linden Tree."""
    clear_scene()
    M = get_anno_mats()
    add_box((0, 0, 0.02), (0.28, 0.28, 0.04), M["iron"])
    add_cone((0, 0, 0.36), 0.065, 0.035, 0.72, M["wood"], 6)
    add_ico((0, 0, 0.82), 0.25, M["foliage"], 1, (0.95, 0.95, 1.15), 21)
    add_ico((0.14, 0.08, 0.74), 0.17, M["foliage"], 1, (1.0, 1.0, 1.0), 22)
    add_ico((-0.13, -0.09, 0.76), 0.17, M["foliage_lt"], 1, (1.0, 1.0, 1.0), 23)
    add_ico((0.0, 0.02, 1.04), 0.16, M["foliage_lt"], 1, (0.9, 0.9, 1.05), 24)
    finalize_and_export("anno_tree_linden.glb")


if __name__ == "__main__":
    build_anno_r1_a()
    build_anno_r1_b()
    build_anno_r2_a()
    build_anno_r2_b()
    build_anno_c1_a()
    build_anno_c2_a()
    build_anno_c2_b()
    build_anno_i1_a()
    build_anno_i1_b()
    build_anno_power()
    build_anno_bus()
    build_anno_park()
    build_anno_tree_oak()
    build_anno_tree_linden()
    print("All 14 Anno-grade sculpted Blender GLB models exported successfully!")
