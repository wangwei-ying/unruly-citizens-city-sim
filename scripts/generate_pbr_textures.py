import os, math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT_DIR = "/home/antigravity/city-sim-3d/public/textures"
os.makedirs(OUT_DIR, exist_ok=True)


def height_to_normal(height: np.ndarray, strength: float = 2.5) -> Image.Image:
    """Convert a 2D float heightfield [0..1] into a crisp tangent-space RGB normal map."""
    # Wrap-around Sobel gradients for seamless tiling
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * strength
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * strength
    nx = -dx
    ny = -dy
    nz = np.ones_like(height)
    length = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-8
    nx /= length
    ny /= length
    nz /= length
    rgb = np.stack([(nx * 0.5 + 0.5) * 255.0, (ny * 0.5 + 0.5) * 255.0, (nz * 0.5 + 0.5) * 255.0], axis=-1)
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), mode="RGB")


def tileable_noise(size: int, scale: int, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    grid = rng.random((scale, scale), dtype=np.float32)
    img = Image.fromarray((grid * 255).astype(np.uint8), mode="L")
    img = img.resize((size, size), Image.Resampling.BICUBIC)
    return np.asarray(img, dtype=np.float32) / 255.0


def fbm(size: int, seed: int) -> np.ndarray:
    acc = np.zeros((size, size), dtype=np.float32)
    amp = 0.5
    for i, sc in enumerate([8, 16, 32, 64]):
        acc += tileable_noise(size, sc, seed + i * 17) * amp
        amp *= 0.5
    return acc / (acc.max() + 1e-6)


def save_tex(img: Image.Image, name: str):
    path = os.path.join(OUT_DIR, f"{name}.png")
    img.save(path, format="PNG", optimize=True)
    print(f"Saved PBR texture: {path}")


def make_brick_pbr(size=512):
    """Anno 1800 weathered European red/ochre brick + recessed mortar normal map."""
    y, x = np.mgrid[0:size, 0:size]
    rows, cols = 16, 8
    rh, cw = size / rows, size / cols
    row_idx = (y // rh).astype(int)
    offset = (row_idx % 2) * (cw * 0.5)
    bx = (x + offset) % cw
    by = y % rh

    mortar_x = np.minimum(bx, cw - bx)
    mortar_y = np.minimum(by, rh - by)
    mortar = (mortar_x < 1.8) | (mortar_y < 1.6)

    rng = np.random.default_rng(42)
    brick_id = row_idx * 31 + (((x + offset) // cw).astype(int) % cols)
    # Per-brick color variation
    var_table = rng.uniform(-0.14, 0.14, size=600)
    bvar = var_table[brick_id % 600]
    n = fbm(size, 101)

    r = np.where(mortar, 178 + n * 18, 146 + bvar * 120 + (n - 0.5) * 28)
    g = np.where(mortar, 170 + n * 16, 82 + bvar * 75 + (n - 0.5) * 22)
    b = np.where(mortar, 156 + n * 15, 62 + bvar * 55 + (n - 0.5) * 18)
    # Subtle grime/weathering streaks
    albedo = Image.fromarray(np.clip(np.stack([r, g, b], axis=-1), 0, 255).astype(np.uint8))

    # Heightfield: bricks raised, mortar recessed, surface micro-roughness
    edge_bevel = np.clip(np.minimum(mortar_x / 3.0, mortar_y / 2.6), 0.0, 1.0)
    height = np.where(mortar, 0.18 + n * 0.08, 0.65 + edge_bevel * 0.25 + (n - 0.5) * 0.14)
    normal = height_to_normal(height, strength=3.4)

    save_tex(albedo, "pbr_brick_albedo")
    save_tex(normal, "pbr_brick_normal")


def make_limestone_pbr(size=256):
    """Warm Parisian / Anno Haussmann carved ashlar limestone blocks + bevel normal map."""
    y, x = np.mgrid[0:size, 0:size]
    rows, cols = 8, 4
    rh, cw = size / rows, size / cols
    row_idx = (y // rh).astype(int)
    offset = (row_idx % 2) * (cw * 0.5)
    bx = (x + offset) % cw
    by = y % rh
    seam_x = np.minimum(bx, cw - bx)
    seam_y = np.minimum(by, rh - by)
    seam = (seam_x < 1.6) | (seam_y < 1.8)

    rng = np.random.default_rng(77)
    bid = row_idx * 17 + (((x + offset) // cw).astype(int) % cols)
    vt = rng.uniform(-0.06, 0.06, size=300)
    bv = vt[bid % 300]
    n = fbm(size, 202)

    r = np.where(seam, 152 + n * 14, 214 + bv * 120 + (n - 0.5) * 20)
    g = np.where(seam, 144 + n * 14, 202 + bv * 110 + (n - 0.5) * 18)
    b = np.where(seam, 130 + n * 12, 182 + bv * 95 + (n - 0.5) * 16)
    albedo = Image.fromarray(np.clip(np.stack([r, g, b], axis=-1), 0, 255).astype(np.uint8))

    bevel = np.clip(np.minimum(seam_x / 3.5, seam_y / 3.5), 0.0, 1.0)
    height = np.where(seam, 0.20, 0.65 + bevel * 0.25 + (n - 0.5) * 0.12)
    normal = height_to_normal(height, strength=3.0)

    save_tex(albedo, "pbr_stone_albedo")
    save_tex(normal, "pbr_stone_normal")


def make_roof_tile_pbr(size=256):
    """Overlapping scalloped terracotta & slate roof tiles (white-tinted albedo so instance color tints cleanly!)."""
    y, x = np.mgrid[0:size, 0:size]
    rows, cols = 12, 14
    rh, cw = size / rows, size / cols
    row_idx = (y // rh).astype(int)
    offset = (row_idx % 2) * (cw * 0.5)
    u = ((x + offset) % cw) / cw  # 0..1 across tile width
    v = (y % rh) / rh             # 0..1 down tile height

    # Curved barrel/scallop tile profile
    arch = np.sin(u * math.pi)
    overlap = v * 0.72 + arch * 0.32
    shadow = np.clip(0.68 + arch * 0.24 + v * 0.14 - (v > 0.90) * 0.35, 0.35, 1.05)

    n = fbm(size, 303)
    rng = np.random.default_rng(91)
    tid = row_idx * 29 + (((x + offset) // cw).astype(int) % cols)
    tv = rng.uniform(-0.08, 0.08, size=600)[tid % 600]

    # Neutral warm-light base so Three.js material color can tint terracotta OR slate blue-grey!
    val = np.clip((shadow + tv + (n - 0.5) * 0.10) * 228.0, 50, 245)
    albedo = Image.fromarray(np.stack([val, val * 0.98, val * 0.95], axis=-1).astype(np.uint8))
    height = np.clip(overlap + (n - 0.5) * 0.08, 0.0, 1.0)
    normal = height_to_normal(height, strength=4.2)

    save_tex(albedo, "pbr_roof_albedo")
    save_tex(normal, "pbr_roof_normal")


def make_cobble_pbr(size=256):
    """European stone plaza & cobblestone courtyard paving."""
    y, x = np.mgrid[0:size, 0:size]
    rows, cols = 16, 12
    rh, cw = size / rows, size / cols
    row_idx = (y // rh).astype(int)
    offset = (row_idx % 2) * (cw * 0.5)
    u = ((x + offset) % cw) / cw
    v = (y % rh) / rh
    dx = np.abs(u - 0.5) * 2.0
    dy = np.abs(v - 0.5) * 2.0
    dome = np.clip(1.0 - (dx * dx * 0.65 + dy * dy * 0.65), 0.0, 1.0)
    grout = dome < 0.22

    n = fbm(size, 404)
    rng = np.random.default_rng(123)
    cid = row_idx * 23 + (((x + offset) // cw).astype(int) % cols)
    cv = rng.uniform(-0.10, 0.10, size=600)[cid % 600]

    r = np.where(grout, 108 + n * 16, 168 + cv * 100 + dome * 24 + (n - 0.5) * 18)
    g = np.where(grout, 104 + n * 16, 162 + cv * 95 + dome * 22 + (n - 0.5) * 16)
    b = np.where(grout, 98 + n * 14, 152 + cv * 85 + dome * 20 + (n - 0.5) * 16)
    albedo = Image.fromarray(np.clip(np.stack([r, g, b], axis=-1), 0, 255).astype(np.uint8))
    normal = height_to_normal(dome * 0.8 + n * 0.2, strength=3.6)

    save_tex(albedo, "pbr_cobble_albedo")
    save_tex(normal, "pbr_cobble_normal")


def make_meadow_pbr(size=256):
    """Painterly grounded Anno olive-sage European meadow grass + micro-normal map (no neon green!)."""
    n1 = fbm(size, 505)
    n2 = tileable_noise(size, 128, 606)
    n3 = tileable_noise(size, 64, 707)

    # Rich painterly olive/mossy European countryside palette
    r = 84 + n1 * 34 + (n2 - 0.5) * 18 + (n3 - 0.5) * 14
    g = 108 + n1 * 32 + (n2 - 0.5) * 16 + (n3 - 0.5) * 12
    b = 62 + n1 * 18 + (n2 - 0.5) * 12
    albedo = Image.fromarray(np.clip(np.stack([r, g, b], axis=-1), 0, 255).astype(np.uint8))
    normal = height_to_normal(n1 * 0.4 + n2 * 0.6, strength=2.2)

    save_tex(albedo, "grass")
    save_tex(normal, "grass_normal")


def make_realistic_roads(size=256):
    """Grounded weathered warm-grey European asphalt with wide stone sidewalks, curbs & tire tracks."""
    n = fbm(size, 808)
    grain = tileable_noise(size, 128, 909)
    base_val = 82 + (n - 0.5) * 18 + (grain - 0.5) * 14
    asphalt = np.stack([base_val + 2, base_val + 1, base_val - 2], axis=-1)

    def build_road(name, lanes_per_dir, is_hw=False, is_inter=False, is_roundabout=False):
        arr = asphalt.copy()
        img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), mode="RGB")
        dr = ImageDraw.Draw(img)

        sidewalk_w = 10 if is_hw else (26 if lanes_per_dir == 1 else 20 if lanes_per_dir == 2 else 14)

        if is_roundabout:
            # Stone-curbed roundabout plaza with clean asphalt ring & cobblestone apron
            dr.rectangle([0, 0, size, size], fill=(168, 162, 150))
            dr.ellipse([12, 12, size - 12, size - 12], fill=(82, 81, 79), outline=(196, 190, 178), width=4)
            # Dashed ring lane divider
            for deg in range(0, 360, 20):
                dr.arc([42, 42, size - 42, size - 42], deg, deg + 10, fill=(215, 210, 196), width=2)
            # Central cobbled apron + stone curb
            dr.ellipse([74, 74, size - 74, size - 74], fill=(156, 149, 138), outline=(212, 206, 194), width=5)
            save_tex(img, name)
            return

        if is_inter:
            # Paved stone sidewalk corners + subtle worn crosswalk bars
            sw = 24
            for cx, cy in [(0, 0), (size - sw, 0), (0, size - sw), (size - sw, size - sw)]:
                dr.rectangle([cx, cy, cx + sw, cy + sw], fill=(176, 170, 158), outline=(204, 198, 186), width=2)
            # Muted warm-white crosswalk stripes
            for i in range(sw + 10, size - sw - 10, 16):
                dr.rectangle([i, 6, i + 8, 22], fill=(208, 204, 194))
                dr.rectangle([i, size - 22, i + 8, size - 6], fill=(208, 204, 194))
                dr.rectangle([6, i, 22, i + 8], fill=(208, 204, 194))
                dr.rectangle([size - 22, i, size - 6, i + 8], fill=(208, 204, 194))
            save_tex(img, name)
            return

        # Wide European limestone sidewalks + granite curb highlight (or highway concrete barrier)
        if is_hw:
            dr.rectangle([0, 0, size, sidewalk_w], fill=(152, 150, 146))
            dr.rectangle([0, size - sidewalk_w, size, size], fill=(152, 150, 146))
            dr.line([(0, sidewalk_w), (size, sidewalk_w)], fill=(212, 208, 198), width=3)
            dr.line([(0, size - sidewalk_w), (size, size - sidewalk_w)], fill=(212, 208, 198), width=3)
            # Center concrete median barrier
            dr.rectangle([0, size // 2 - 5, size, size // 2 + 5], fill=(168, 166, 160))
            dr.line([(0, size // 2 - 6), (size, size // 2 - 6)], fill=(214, 178, 92), width=2)
            dr.line([(0, size // 2 + 6), (size, size // 2 + 6)], fill=(214, 178, 92), width=2)
        else:
            # Stone paver sidewalks with joint lines
            dr.rectangle([0, 0, size, sidewalk_w], fill=(176, 170, 158))
            dr.rectangle([0, size - sidewalk_w, size, size], fill=(176, 170, 158))
            for sx in range(0, size, 24):
                dr.line([(sx, 0), (sx, sidewalk_w)], fill=(152, 146, 134), width=1)
                dr.line([(sx, size - sidewalk_w), (sx, size)], fill=(152, 146, 134), width=1)
            # Raised granite curb edge
            dr.line([(0, sidewalk_w), (size, sidewalk_w)], fill=(208, 202, 190), width=3)
            dr.line([(0, size - sidewalk_w), (size, size - sidewalk_w)], fill=(208, 202, 190), width=3)
            # Subtle curb gutter shadow
            dr.line([(0, sidewalk_w + 3), (size, sidewalk_w + 3)], fill=(60, 60, 58), width=2)
            dr.line([(0, size - sidewalk_w - 3), (size, size - sidewalk_w - 3)], fill=(60, 60, 58), width=2)

            # Muted realistic center divider (double warm-ochre line or planted median for 6-lane!)
            if lanes_per_dir >= 3:
                dr.rectangle([0, size // 2 - 6, size, size // 2 + 6], fill=(154, 148, 136))
                dr.rectangle([8, size // 2 - 3, size - 8, size // 2 + 3], fill=(82, 108, 66))
            else:
                dr.line([(0, size // 2 - 2), (size, size // 2 - 2)], fill=(206, 174, 96), width=2)
                dr.line([(0, size // 2 + 2), (size, size // 2 + 2)], fill=(206, 174, 96), width=2)

        # Dashed lane markings
        road_half = (size // 2) - sidewalk_w - 6
        if lanes_per_dir > 1:
            step = road_half / lanes_per_dir
            for k in range(1, lanes_per_dir):
                y_top = int(sidewalk_w + 4 + k * step)
                y_bot = int(size - sidewalk_w - 4 - k * step)
                for sx in range(6, size, 28):
                    dr.line([(sx, y_top), (sx + 14, y_top)], fill=(206, 204, 196), width=2)
                    dr.line([(sx, y_bot), (sx + 14, y_bot)], fill=(206, 204, 196), width=2)

        save_tex(img, name)

    build_road("road_2lane", 1)
    build_road("road_4lane", 2)
    build_road("road_6lane", 3)
    build_road("road_highway", 3, is_hw=True)
    build_road("road_intersection", 2, is_inter=True)
    build_road("road_roundabout", 3, is_roundabout=True)


if __name__ == "__main__":
    make_brick_pbr(512)
    make_limestone_pbr(512)
    make_roof_tile_pbr(512)
    make_cobble_pbr(512)
    make_meadow_pbr(512)
    make_realistic_roads(512)
    print("All 512px Anno-grade PBR Albedo + Normal maps generated successfully!")
