import os, math
import bpy

OUT_DIR = "/home/antigravity/city-sim-3d/public/models"
TEX_DIR = "/home/antigravity/city-sim-3d/public/textures"
os.makedirs(OUT_DIR, exist_ok=True)

def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def make_mat(name, color, roughness=0.6, metallic=0.05, tex_name=None, emission=None, em_str=1.5):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    # Pure PBR base color + clean UVs; facade PBR textures are bound in Three.js
    # via Image data: URIs (zero blob:/fetch() calls, 100% strict-CSP safe!)
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = em_str
    return mat

def add_box(name, loc, scale, mat, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    obj.data.materials.append(mat)
    return obj

def add_cyl(name, loc, radius, depth, mat, verts=14, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    return obj

def add_cone(name, loc, r1, r2, depth, mat, verts=10, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    return obj

def add_gable_roof(name, loc, sx, sy, sz, mat):
    # Realistic pitched prism roof (wedge/gable)
    mesh = bpy.data.meshes.new(name)
    hx, hy = sx / 2, sy / 2
    verts = [
        (-hx, -hy, 0), (hx, -hy, 0), (hx, hy, 0), (-hx, hy, 0),
        (-hx, 0, sz), (hx, 0, sz)
    ]
    faces = [
        (0, 1, 5, 4), (2, 3, 4, 5), (0, 4, 3), (1, 2, 5), (0, 3, 2, 1)
    ]
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj

def export_glb(filename):
    path = os.path.join(OUT_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        export_yup=True,
        export_materials='EXPORT',
        export_texcoords=True,
        export_normals=True
    )
    print(f"Exported realistic Blender GLB: {path}")

# ---------------- REALISTIC BUILDINGS ----------------

def build_house_r1():
    clear_scene()
    m_wall = make_mat("Wall", (0.90, 0.85, 0.77), 0.72, tex_name="facade_res.png")
    m_roof = make_mat("Roof", (0.64, 0.25, 0.20), 0.78)
    m_trim = make_mat("Trim", (0.94, 0.94, 0.96), 0.6)
    m_conc = make_mat("Conc", (0.66, 0.68, 0.70), 0.85)
    m_gar = make_mat("Garage", (0.82, 0.84, 0.86), 0.5)
    m_leaf = make_mat("Leaf", (0.20, 0.50, 0.22), 0.85)
    m_trunk = make_mat("Trunk", (0.38, 0.25, 0.14), 0.9)

    add_box("Yard", (0, 0, 0.025), (0.86, 0.86, 0.05), make_mat("Lawn", (0.30, 0.56, 0.28), 0.9))
    add_box("Driveway", (0.24, -0.22, 0.055), (0.34, 0.24, 0.015), m_conc)
    add_box("MainHouse", (-0.06, 0.04, 0.28), (0.56, 0.46, 0.46), m_wall)
    add_gable_roof("MainRoof", (-0.06, 0.04, 0.51), 0.64, 0.54, 0.26, m_roof)
    # Side garage wing
    add_box("GarageWing", (0.14, -0.22, 0.17), (0.34, 0.26, 0.24), m_wall)
    add_gable_roof("GarageRoof", (0.14, -0.22, 0.29), 0.38, 0.30, 0.12, m_roof)
    add_box("GarageDoor", (0.315, -0.22, 0.14), (0.02, 0.18, 0.17), m_gar)
    # Front porch + chimney
    add_box("PorchDeck", (0.25, 0.10, 0.07), (0.12, 0.22, 0.05), m_conc)
    add_box("PorchRoof", (0.26, 0.10, 0.27), (0.14, 0.24, 0.03), m_roof, rot=(0, 0.2, 0))
    add_cyl("Pillar1", (0.30, 0.01, 0.17), 0.015, 0.18, m_trim, verts=8)
    add_cyl("Pillar2", (0.30, 0.19, 0.17), 0.015, 0.18, m_trim, verts=8)
    add_box("Chimney", (-0.20, 0.18, 0.64), (0.09, 0.09, 0.32), m_conc)
    # Yard tree
    add_cyl("TreeT", (-0.32, -0.30, 0.13), 0.028, 0.16, m_trunk, verts=6)
    add_cone("TreeL1", (-0.32, -0.30, 0.28), 0.12, 0.02, 0.22, m_leaf, verts=8)
    add_cone("TreeL2", (-0.32, -0.30, 0.39), 0.09, 0.01, 0.18, m_leaf, verts=8)
    export_glb("house_r1.glb")

def build_apartment_r2():
    clear_scene()
    m_wall = make_mat("AptWall", (0.80, 0.66, 0.56), 0.68, tex_name="facade_apt.png")
    m_conc = make_mat("Conc", (0.82, 0.83, 0.85), 0.65)
    m_dark = make_mat("Roof", (0.26, 0.29, 0.34), 0.8)
    m_glass = make_mat("Lobby", (0.24, 0.46, 0.64), 0.2, 0.4)
    m_solar = make_mat("Solar", (0.10, 0.20, 0.42), 0.22, 0.55)

    add_box("Plinth", (0, 0, 0.04), (0.86, 0.86, 0.08), m_conc)
    add_box("Lobby", (0, 0, 0.18), (0.76, 0.72, 0.22), m_glass)
    # L-shaped modern apartment block
    add_box("WingA", (-0.06, 0.06, 0.82), (0.68, 0.56, 1.08), m_wall)
    add_box("WingB", (0.16, -0.18, 0.68), (0.40, 0.34, 0.80), m_wall)
    for z in (0.45, 0.72, 0.99, 1.26):
        add_box(f"Slab_{z}", (-0.06, 0.06, z), (0.74, 0.62, 0.04), m_conc)
    add_box("RoofA", (-0.06, 0.06, 1.38), (0.70, 0.58, 0.05), m_dark)
    add_box("Core", (-0.18, 0.14, 1.50), (0.22, 0.20, 0.20), m_conc)
    add_box("Solar1", (0.08, 0.06, 1.44), (0.22, 0.34, 0.025), m_solar, rot=(0, 0.22, 0))
    export_glb("apartment_r2.glb")

def build_shop_c1():
    clear_scene()
    m_glass = make_mat("Glass", (0.22, 0.54, 0.74), 0.2, 0.35, tex_name="facade_com.png")
    m_stone = make_mat("Stone", (0.86, 0.87, 0.90), 0.55)
    m_awn = make_mat("Awning", (0.12, 0.64, 0.58), 0.5)
    m_sign = make_mat("Sign", (0.98, 0.72, 0.22), 0.25, emission=(0.95, 0.65, 0.18), em_str=1.2)
    m_dark = make_mat("HVAC", (0.34, 0.38, 0.44), 0.7)

    add_box("Sidewalk", (0, 0, 0.03), (0.88, 0.88, 0.06), m_stone)
    add_box("GroundStore", (0, 0, 0.24), (0.78, 0.76, 0.36), m_glass)
    add_box("UpperFloor", (-0.04, 0, 0.64), (0.70, 0.70, 0.44), m_glass)
    add_box("Cornice", (-0.04, 0, 0.88), (0.76, 0.76, 0.06), m_stone)
    add_box("Canopy", (0.42, 0, 0.38), (0.14, 0.72, 0.04), m_awn, rot=(0, 0.18, 0))
    add_box("SignBoard", (0.34, 0, 0.98), (0.08, 0.56, 0.16), m_sign)
    add_box("HVAC1", (-0.18, -0.16, 0.96), (0.18, 0.18, 0.10), m_dark)
    add_box("HVAC2", (-0.18, 0.12, 0.96), (0.16, 0.14, 0.09), m_dark)
    export_glb("shop_c1.glb")

def build_tower_c2():
    clear_scene()
    m_glass = make_mat("CurtainGlass", (0.18, 0.48, 0.72), 0.14, 0.55, tex_name="facade_com.png")
    m_steel = make_mat("Steel", (0.72, 0.78, 0.85), 0.32, 0.65)
    m_mech = make_mat("Mech", (0.20, 0.24, 0.30), 0.65, 0.4)
    m_glow = make_mat("CrownGlow", (0.55, 0.88, 1.0), 0.1, emission=(0.45, 0.82, 1.0), em_str=1.8)
    m_red = make_mat("Beacon", (1.0, 0.2, 0.2), 0.1, emission=(1.0, 0.15, 0.15), em_str=2.5)

    add_box("Plaza", (0, 0, 0.04), (0.88, 0.88, 0.08), m_steel)
    add_box("Podium", (0, 0, 0.28), (0.80, 0.80, 0.40), m_glass)
    add_box("PodiumCap", (0, 0, 0.50), (0.84, 0.84, 0.05), m_steel)
    add_box("Shaft1", (0, 0, 1.25), (0.68, 0.68, 1.46), m_glass)
    # Recessed mechanical floor
    add_box("MechBand", (0, 0, 2.02), (0.62, 0.62, 0.10), m_mech)
    add_box("Shaft2", (0, 0, 2.52), (0.56, 0.56, 0.90), m_glass)
    # Vertical architectural fins
    for s in (-0.28, 0.28):
        add_box(f"FinX_{s}", (s, 0, 1.72), (0.04, 0.71, 2.45), m_steel)
        add_box(f"FinY_{s}", (0, s, 1.72), (0.71, 0.04, 2.45), m_steel)
    add_box("Crown", (0, 0, 3.02), (0.58, 0.58, 0.08), m_glow)
    add_box("TopCap", (0, 0, 3.16), (0.36, 0.36, 0.20), m_steel)
    add_cyl("Spire1", (0.06, 0, 3.55), 0.022, 0.62, m_steel, verts=8)
    add_cyl("Spire2", (-0.06, 0, 3.45), 0.016, 0.42, m_steel, verts=8)
    add_box("RedLight", (0.06, 0, 3.88), (0.05, 0.05, 0.05), m_red)
    export_glb("tower_c2.glb")

def build_factory_i1():
    clear_scene()
    m_clad = make_mat("Clad", (0.58, 0.56, 0.52), 0.65, 0.35, tex_name="facade_ind.png")
    m_dark = make_mat("DarkSteel", (0.24, 0.27, 0.31), 0.72, 0.45)
    m_silo = make_mat("Silo", (0.76, 0.78, 0.80), 0.4, 0.55)
    m_red = make_mat("Stripe", (0.86, 0.24, 0.18), 0.5)
    m_conc = make_mat("Pad", (0.52, 0.54, 0.56), 0.88)

    add_box("Pad", (0, 0, 0.03), (0.88, 0.88, 0.06), m_conc)
    add_box("MainHall", (-0.10, 0.02, 0.30), (0.62, 0.74, 0.48), m_clad)
    # Sawtooth skylights
    for x in (-0.28, -0.10, 0.08):
        add_box(f"Tooth_{x}", (x, 0.02, 0.58), (0.16, 0.72, 0.12), m_dark, rot=(0, 0.32, 0))
    # Silos + overhead pipe bridge
    add_cyl("Silo1", (0.28, -0.24, 0.38), 0.13, 0.70, m_silo, verts=14)
    add_cyl("Silo2", (0.28, 0.02, 0.34), 0.11, 0.62, m_silo, verts=14)
    add_cyl("Pipe", (0.12, -0.10, 0.52), 0.035, 0.38, m_dark, verts=8, rot=(0, math.pi / 2, 0))
    # Twin tall smokestacks
    add_cyl("Stack1", (0.26, 0.26, 0.76), 0.068, 1.46, m_dark, verts=12)
    add_cyl("Band1", (0.26, 0.26, 1.32), 0.072, 0.12, m_red, verts=12)
    add_cyl("Stack2", (0.10, 0.28, 0.64), 0.056, 1.22, m_dark, verts=12)
    add_cyl("Band2", (0.10, 0.28, 1.10), 0.060, 0.10, m_red, verts=12)
    export_glb("factory_i1.glb")

def build_power_plant():
    clear_scene()
    m_conc = make_mat("Concrete", (0.76, 0.78, 0.80), 0.8)
    m_blue = make_mat("Turbine", (0.24, 0.38, 0.58), 0.5, 0.35, tex_name="facade_ind.png")
    m_dark = make_mat("Dark", (0.22, 0.25, 0.28), 0.7, 0.5)
    m_glow = make_mat("Glow", (1.0, 0.84, 0.22), 0.2, emission=(1.0, 0.82, 0.18), em_str=1.6)

    add_box("Pad", (0, 0, 0.03), (0.88, 0.88, 0.06), m_dark)
    add_box("TurbineHall", (-0.18, 0, 0.28), (0.44, 0.74, 0.48), m_blue)
    # Hyperbolic-style double cone cooling tower
    add_cone("CoolBot", (0.20, 0, 0.36), 0.25, 0.17, 0.64, m_conc, verts=18)
    add_cone("CoolTop", (0.20, 0, 0.90), 0.17, 0.21, 0.44, m_conc, verts=18)
    add_box("PowerMark", (-0.18, 0, 0.56), (0.16, 0.16, 0.08), m_glow)
    export_glb("power_plant.glb")

def build_depot_trash():
    clear_scene()
    m_base = make_mat("Base", (0.34, 0.44, 0.38), 0.7, tex_name="facade_ind.png")
    m_yel = make_mat("Yellow", (0.92, 0.72, 0.12), 0.45)
    m_dark = make_mat("Dark", (0.24, 0.26, 0.28), 0.8)
    add_box("Pad", (0, 0, 0.03), (0.88, 0.88, 0.06), m_dark)
    add_box("Hall", (-0.06, 0, 0.26), (0.68, 0.74, 0.44), m_base)
    add_box("RoofTrim", (-0.06, 0, 0.50), (0.72, 0.78, 0.06), m_yel)
    add_box("BayDoor1", (0.29, -0.18, 0.16), (0.04, 0.20, 0.24), m_dark)
    add_box("BayDoor2", (0.29, 0.18, 0.16), (0.04, 0.20, 0.24), m_dark)
    export_glb("depot_trash.glb")

def build_depot_death():
    clear_scene()
    m_stone = make_mat("Stone", (0.68, 0.70, 0.75), 0.78)
    m_roof = make_mat("Roof", (0.24, 0.22, 0.34), 0.65)
    m_tree = make_mat("Cypress", (0.14, 0.36, 0.20), 0.85)
    m_lawn = make_mat("Lawn", (0.24, 0.50, 0.26), 0.9)

    add_box("Ground", (0, 0, 0.03), (0.88, 0.88, 0.06), m_lawn)
    add_box("Chapel", (0, 0, 0.28), (0.50, 0.62, 0.48), m_stone)
    add_gable_roof("ChapelRoof", (0, 0, 0.52), 0.56, 0.68, 0.26, m_roof)
    add_cone("Spire", (-0.14, 0, 0.96), 0.12, 0.01, 0.42, m_roof, verts=4)
    for (tx, ty) in [(-0.34, -0.32), (0.34, -0.32), (-0.34, 0.32), (0.34, 0.32)]:
        add_cone(f"Cyp_{tx}_{ty}", (tx, ty, 0.30), 0.075, 0.01, 0.54, m_tree, verts=8)
    export_glb("depot_death.glb")

def build_depot_bus():
    clear_scene()
    m_glass = make_mat("Glass", (0.20, 0.68, 0.84), 0.18, 0.45)
    m_steel = make_mat("Steel", (0.86, 0.90, 0.94), 0.35, 0.5)
    m_pad = make_mat("Asphalt", (0.24, 0.27, 0.32), 0.85)
    m_sign = make_mat("BusSign", (0.14, 0.82, 0.96), 0.2, emission=(0.12, 0.78, 0.96), em_str=1.6)

    add_box("Pad", (0, 0, 0.03), (0.88, 0.88, 0.06), m_pad)
    add_box("Terminal", (-0.18, 0, 0.24), (0.38, 0.74, 0.38), m_glass)
    add_box("Canopy", (0.04, 0, 0.46), (0.78, 0.80, 0.06), m_steel, rot=(0, -0.08, 0))
    for y in (-0.30, 0.30):
        add_cyl(f"Col_{y}", (0.34, y, 0.25), 0.03, 0.42, m_steel, verts=8)
    add_box("Sign", (0.04, 0, 0.55), (0.14, 0.54, 0.12), m_sign)
    export_glb("depot_bus.glb")

def build_park():
    clear_scene()
    m_grass = make_mat("Lawn", (0.26, 0.62, 0.30), 0.88)
    m_path = make_mat("Path", (0.84, 0.82, 0.76), 0.8)
    m_water = make_mat("Water", (0.20, 0.68, 0.94), 0.12)
    m_trunk = make_mat("Trunk", (0.40, 0.26, 0.15), 0.88)
    m_leaf1 = make_mat("Leaf1", (0.18, 0.54, 0.24), 0.82)
    m_leaf2 = make_mat("Leaf2", (0.24, 0.62, 0.28), 0.82)

    add_box("Lawn", (0, 0, 0.03), (0.88, 0.88, 0.06), m_grass)
    add_box("PathX", (0, 0, 0.065), (0.88, 0.14, 0.02), m_path)
    add_box("PathY", (0, 0, 0.065), (0.14, 0.88, 0.02), m_path)
    add_cyl("FountainRim", (0, 0, 0.10), 0.20, 0.08, m_path, verts=16)
    add_cyl("FountainWater", (0, 0, 0.12), 0.16, 0.06, m_water, verts=16)
    add_cyl("FountainJet", (0, 0, 0.22), 0.03, 0.18, m_water, verts=10)
    for (tx, ty) in [(-0.28, -0.28), (0.28, -0.28), (-0.28, 0.28), (0.28, 0.28)]:
        add_cyl(f"Tr_{tx}_{ty}", (tx, ty, 0.15), 0.032, 0.20, m_trunk, verts=7)
        add_cone(f"Lf1_{tx}_{ty}", (tx, ty, 0.32), 0.15, 0.03, 0.26, m_leaf1, verts=8)
        add_cone(f"Lf2_{tx}_{ty}", (tx, ty, 0.46), 0.11, 0.01, 0.22, m_leaf2, verts=8)
    export_glb("park.glb")

# ---------------- REALISTIC VEHICLES (facing +X) ----------------

def build_car_sedan():
    clear_scene()
    m_body = make_mat("Body", (0.94, 0.95, 0.98), 0.25, 0.45)
    m_glass = make_mat("CabinGlass", (0.14, 0.22, 0.32), 0.12, 0.55)
    m_wheel = make_mat("Wheel", (0.10, 0.10, 0.12), 0.85)
    m_head = make_mat("Head", (1.0, 0.97, 0.80), 0.1, emission=(1.0, 0.95, 0.78), em_str=1.8)

    add_box("Chassis", (0, 0, 0.085), (0.44, 0.20, 0.10), m_body)
    add_box("Cabin", (-0.02, 0, 0.165), (0.22, 0.175, 0.085), m_glass)
    add_box("Roof", (-0.02, 0, 0.21), (0.18, 0.165, 0.015), m_body)
    for (wx, wy) in [(0.14, 0.10), (0.14, -0.10), (-0.14, 0.10), (-0.14, -0.10)]:
        add_cyl(f"W_{wx}_{wy}", (wx, wy, 0.045), 0.045, 0.032, m_wheel, verts=12, rot=(math.pi / 2, 0, 0))
    add_box("HeadL", (0.222, 0.06, 0.09), (0.014, 0.045, 0.035), m_head)
    add_box("HeadR", (0.222, -0.06, 0.09), (0.014, 0.045, 0.035), m_head)
    export_glb("car_sedan.glb")

def build_truck_freight():
    clear_scene()
    m_cab = make_mat("Cab", (0.88, 0.36, 0.12), 0.35, 0.3)
    m_win = make_mat("Win", (0.14, 0.22, 0.32), 0.15, 0.5)
    m_cargo = make_mat("Cargo", (0.93, 0.94, 0.96), 0.5)
    m_stripe = make_mat("Stripe", (0.18, 0.44, 0.76), 0.45)
    m_wheel = make_mat("Wheel", (0.10, 0.10, 0.12), 0.85)
    m_head = make_mat("Head", (1.0, 0.96, 0.8), 0.1, emission=(1.0, 0.94, 0.76), em_str=1.6)

    add_box("Cab", (0.22, 0, 0.14), (0.16, 0.22, 0.22), m_cab)
    add_box("Windshield", (0.295, 0, 0.18), (0.02, 0.19, 0.09), m_win)
    add_box("Cargo", (-0.10, 0, 0.185), (0.44, 0.23, 0.27), m_cargo)
    add_box("Stripe", (-0.10, 0, 0.185), (0.445, 0.236, 0.06), m_stripe)
    add_box("Head", (0.305, 0, 0.09), (0.015, 0.18, 0.035), m_head)
    for (wx, wy) in [(0.23, 0.115), (0.23, -0.115), (-0.06, 0.115), (-0.06, -0.115), (-0.24, 0.115), (-0.24, -0.115)]:
        add_cyl(f"W_{wx}_{wy}", (wx, wy, 0.052), 0.052, 0.034, m_wheel, verts=12, rot=(math.pi / 2, 0, 0))
    export_glb("truck_freight.glb")

def build_bus_transit():
    clear_scene()
    m_body = make_mat("BusWhite", (0.94, 0.96, 0.98), 0.3, 0.25)
    m_cyan = make_mat("BusCyan", (0.06, 0.64, 0.86), 0.3, 0.3)
    m_win = make_mat("BusWin", (0.14, 0.24, 0.36), 0.12, 0.55)
    m_wheel = make_mat("Wheel", (0.10, 0.10, 0.12), 0.85)
    m_head = make_mat("Head", (1.0, 0.96, 0.8), 0.1, emission=(1.0, 0.94, 0.76), em_str=1.6)

    add_box("Lower", (0, 0, 0.11), (0.58, 0.22, 0.12), m_cyan)
    add_box("Upper", (0, 0, 0.21), (0.57, 0.215, 0.10), m_win)
    add_box("Roof", (0, 0, 0.27), (0.56, 0.21, 0.025), m_body)
    add_box("ACPod", (-0.05, 0, 0.295), (0.24, 0.14, 0.03), m_body)
    add_box("Head", (0.295, 0, 0.095), (0.015, 0.17, 0.035), m_head)
    for (wx, wy) in [(0.19, 0.11), (0.19, -0.11), (-0.18, 0.11), (-0.18, -0.11)]:
        add_cyl(f"W_{wx}_{wy}", (wx, wy, 0.05), 0.05, 0.032, m_wheel, verts=12, rot=(math.pi / 2, 0, 0))
    export_glb("bus_transit.glb")

def build_truck_garbage():
    clear_scene()
    m_cab = make_mat("Cab", (0.95, 0.74, 0.10), 0.38, 0.2)
    m_bin = make_mat("Bin", (0.24, 0.52, 0.32), 0.6)
    m_wheel = make_mat("Wheel", (0.10, 0.10, 0.12), 0.85)
    add_box("Cab", (0.19, 0, 0.13), (0.15, 0.21, 0.20), m_cab)
    add_box("Compactor", (-0.08, 0, 0.165), (0.35, 0.22, 0.24), m_bin)
    for (wx, wy) in [(0.19, 0.11), (0.19, -0.11), (-0.17, 0.11), (-0.17, -0.11)]:
        add_cyl(f"W_{wx}_{wy}", (wx, wy, 0.05), 0.05, 0.032, m_wheel, verts=12, rot=(math.pi / 2, 0, 0))
    export_glb("truck_garbage.glb")

def build_car_hearse():
    clear_scene()
    m_body = make_mat("Hearse", (0.12, 0.12, 0.16), 0.2, 0.55)
    m_trim = make_mat("Silver", (0.84, 0.86, 0.90), 0.22, 0.8)
    m_wheel = make_mat("Wheel", (0.08, 0.08, 0.10), 0.85)
    add_box("Body", (0, 0, 0.09), (0.48, 0.21, 0.11), m_body)
    add_box("Top", (-0.05, 0, 0.175), (0.32, 0.18, 0.09), m_body)
    add_box("Trim", (-0.05, 0, 0.225), (0.30, 0.12, 0.015), m_trim)
    for (wx, wy) in [(0.16, 0.105), (0.16, -0.105), (-0.16, 0.105), (-0.16, -0.105)]:
        add_cyl(f"W_{wx}_{wy}", (wx, wy, 0.045), 0.045, 0.03, m_wheel, verts=12, rot=(math.pi / 2, 0, 0))
    export_glb("car_hearse.glb")

if __name__ == "__main__":
    build_house_r1()
    build_apartment_r2()
    build_shop_c1()
    build_tower_c2()
    build_factory_i1()
    build_power_plant()
    build_depot_trash()
    build_depot_death()
    build_depot_bus()
    build_park()
    build_car_sedan()
    build_truck_freight()
    build_bus_transit()
    build_truck_garbage()
    build_car_hearse()
    print("All 15 realistic Blender GLB models exported successfully!")
