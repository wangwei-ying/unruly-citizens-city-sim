import os
import math
import numpy as np
from PIL import Image, ImageDraw

OUT_DIR = "/home/antigravity/city-sim-3d/public/textures"
os.makedirs(OUT_DIR, exist_ok=True)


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


def save_jpg(img: Image.Image, name: str, quality: int = 88):
    path = os.path.join(OUT_DIR, f"{name}.jpg")
    img.convert("RGB").save(path, format="JPEG", quality=quality, optimize=True)
    print(f"Saved {path} ({os.path.getsize(path) // 1024} KB)")


def generate_upgraded_roads_and_rails(size=512):
    n = fbm(size, 808)
    grain = tileable_noise(size, 128, 909)
    base_val = 74 + (n - 0.5) * 18 + (grain - 0.5) * 14
    asphalt = np.stack([base_val + 2, base_val + 2, base_val + 5], axis=-1)

    def make_road(name, lanes_per_dir, is_hw=False, is_inter=False, is_roundabout=False, is_overpass=False):
        img = Image.fromarray(np.clip(asphalt, 0, 255).astype(np.uint8), mode="RGB")
        dr = ImageDraw.Draw(img)

        if is_roundabout:
            # 1. Start with warm European limestone sidewalk corners
            dr.rectangle([0, 0, size, size], fill=(184, 178, 166))
            for i in range(0, size, 32):
                dr.line([(i, 0), (i, size)], fill=(158, 152, 140), width=1)
                dr.line([(0, i), (size, i)], fill=(158, 152, 140), width=1)

            # 2. Seamless 4-way asphalt approaches matching road_6lane/road_4lane width (sw = 34px)!
            sw_r = 34
            # Curb highlight borders along the 4 approach mouths
            dr.rectangle([sw_r - 6, 0, size - sw_r + 6, size], fill=(220, 214, 202))
            dr.rectangle([0, sw_r - 6, size, size - sw_r + 6], fill=(220, 214, 202))
            # Outer circular curb ring blending smoothly with the 4 mouths
            dr.ellipse([16, 16, size - 16, size - 16], fill=(220, 214, 202))
            # Continuous dark asphalt across ALL 4 approaches + circular ring (ZERO blocking walls!)
            dr.rectangle([sw_r, 0, size - sw_r, size], fill=(74, 76, 80))
            dr.rectangle([0, sw_r, size, size - sw_r], fill=(74, 76, 80))
            dr.ellipse([24, 24, size - 24, size - 24], fill=(74, 76, 80))

            # 3. Crisp zebra crosswalks at all 4 roundabout entrances
            for pos in range(sw_r + 22, size - sw_r - 22, 34):
                dr.rectangle([pos, 6, pos + 16, 36], fill=(238, 236, 228))
                dr.rectangle([pos, size - 36, pos + 16, size - 6], fill=(238, 236, 228))
                dr.rectangle([6, pos, 36, pos + 16], fill=(238, 236, 228))
                dr.rectangle([size - 36, pos, size - 6, pos + 16], fill=(238, 236, 228))

            # 4. Crisp dashed concentric ring lane divider around the wide asphalt loop
            for deg in range(0, 360, 18):
                dr.arc([94, 94, size - 94, size - 94], deg, deg + 10, fill=(238, 235, 224), width=4)

            # 5. Compact central cobbled island apron + granite curb (leaves wide 2-lane ring outside!)
            dr.ellipse([162, 162, size - 162, size - 162], fill=(162, 155, 144), outline=(224, 218, 206), width=8)
            save_jpg(img, name)
            return

        if is_inter:
            # High-contrast European Intersection: wide stone corner sidewalks + BOLD ZEBRA CROSSWALKS + stop lines!
            sw = 52
            for cx, cy in [(0, 0), (size - sw, 0), (0, size - sw), (size - sw, size - sw)]:
                dr.rectangle([cx, cy, cx + sw, cy + sw], fill=(182, 176, 164), outline=(216, 210, 198), width=4)
            # Crisp bright white zebra crosswalks on all 4 approaches
            zebra_w = 18
            zebra_gap = 16
            zebra_len = 46
            for pos in range(sw + 18, size - sw - 18, zebra_w + zebra_gap):
                # Top & Bottom crosswalks
                dr.rectangle([pos, 10, pos + zebra_w, 10 + zebra_len], fill=(242, 240, 234))
                dr.rectangle([pos, size - 10 - zebra_len, pos + zebra_w, size - 10], fill=(242, 240, 234))
                # Left & Right crosswalks
                dr.rectangle([10, pos, 10 + zebra_len, pos + zebra_w], fill=(242, 240, 234))
                dr.rectangle([size - 10 - zebra_len, pos, size - 10, pos + zebra_w], fill=(242, 240, 234))
            # White stop bars just inside crosswalks
            dr.line([(sw + 10, zebra_len + 22), (size - sw - 10, zebra_len + 22)], fill=(230, 228, 220), width=5)
            dr.line([(sw + 10, size - zebra_len - 22), (size - sw - 10, size - zebra_len - 22)], fill=(230, 228, 220), width=5)
            dr.line([(zebra_len + 22, sw + 10), (zebra_len + 22, size - sw - 10)], fill=(230, 228, 220), width=5)
            dr.line([(size - zebra_len - 22, sw + 10), (size - zebra_len - 22, size - sw - 10)], fill=(230, 228, 220), width=5)
            save_jpg(img, name)
            return

        sw = 22 if (is_hw or is_overpass) else (56 if lanes_per_dir == 1 else 44 if lanes_per_dir == 2 else 34)

        if is_hw or is_overpass:
            # Concrete highway / viaduct edge parapets + yellow median barrier
            parapet_col = (164, 166, 168) if is_overpass else (152, 154, 156)
            dr.rectangle([0, 0, size, sw], fill=parapet_col)
            dr.rectangle([0, size - sw, size, size], fill=parapet_col)
            dr.line([(0, sw), (size, sw)], fill=(235, 232, 224), width=5)
            dr.line([(0, size - sw), (size, size - sw)], fill=(235, 232, 224), width=5)
            # Expansion joint seams on elevated viaducts
            if is_overpass:
                for jx in (128, 384):
                    dr.line([(jx, sw), (jx, size - sw)], fill=(54, 56, 60), width=4)
            # Center Jersey concrete barrier + double amber safety lines
            dr.rectangle([0, size // 2 - 10, size, size // 2 + 10], fill=(176, 174, 168))
            dr.line([(0, size // 2 - 13), (size, size // 2 - 13)], fill=(238, 192, 68), width=4)
            dr.line([(0, size // 2 + 13), (size, size // 2 + 13)], fill=(238, 192, 68), width=4)
        else:
            # Crisp European limestone paver sidewalks + granite curbstones + gutter shadow
            dr.rectangle([0, 0, size, sw], fill=(184, 178, 166))
            dr.rectangle([0, size - sw, size, size], fill=(184, 178, 166))
            for sx in range(0, size, 36):
                dr.line([(sx, 0), (sx, sw)], fill=(154, 148, 136), width=2)
                dr.line([(sx, size - sw), (sx, size)], fill=(154, 148, 136), width=2)
            # Raised bright granite curbstone
            dr.line([(0, sw), (size, sw)], fill=(222, 216, 204), width=6)
            dr.line([(0, size - sw), (size, size - sw)], fill=(222, 216, 204), width=6)
            dr.line([(0, sw + 5), (size, sw + 5)], fill=(48, 48, 50), width=4)
            dr.line([(0, size - sw - 5), (size, size - sw - 5)], fill=(48, 48, 50), width=4)

            if lanes_per_dir >= 3:
                # Planted European grand boulevard median
                dr.rectangle([0, size // 2 - 13, size, size // 2 + 13], fill=(166, 160, 148))
                dr.rectangle([16, size // 2 - 7, size - 16, size // 2 + 7], fill=(80, 114, 62))
            else:
                # Double amber center divider
                dr.line([(0, size // 2 - 4), (size, size // 2 - 4)], fill=(232, 186, 68), width=4)
                dr.line([(0, size // 2 + 4), (size, size // 2 + 4)], fill=(232, 186, 68), width=4)

        # Crisp white dashed lane dividers
        road_half = (size // 2) - sw - (14 if (is_hw or is_overpass or lanes_per_dir >= 3) else 6)
        if lanes_per_dir >= 2:
            for lane_i in range(1, lanes_per_dir):
                off = int((lane_i / lanes_per_dir) * road_half)
                for y_line in (sw + off, size - sw - off):
                    for dx in range(20, size, 72):
                        dr.line([(dx, y_line), (dx + 38, y_line)], fill=(236, 234, 226), width=4)

        save_jpg(img, name)

    # Generate all 7 road types + smooth 90-deg corner & 3-way T-junction!
    make_road("road_2lane", 1)
    make_road("road_4lane", 2)
    make_road("road_6lane", 3)
    make_road("road_highway", 3, is_hw=True)
    make_road("road_overpass", 3, is_overpass=True)
    make_road("road_intersection", 2, is_inter=True)
    make_road("road_roundabout", 2, is_roundabout=True)

    # Smooth 90-degree Curved Boulevard Corner (canonical: East + South open, North + West curved sidewalk!)
    sw_c = 44
    c_img = Image.fromarray(np.clip(asphalt, 0, 255).astype(np.uint8), mode="RGB")
    dr = ImageDraw.Draw(c_img)
    # Fill base with limestone sidewalk
    dr.rectangle([0, 0, size, size], fill=(184, 178, 166))
    for i in range(0, size, 36):
        dr.line([(i, 0), (i, size)], fill=(156, 150, 138), width=1)
        dr.line([(0, i), (size, i)], fill=(156, 150, 138), width=1)
    # Outer curved arc centered at bottom-right corner (size, size) with radius = size - sw_c
    r_out = size - sw_c
    r_in = sw_c
    # Raised outer granite curb + curved asphalt roadway
    dr.ellipse([size - r_out - 6, size - r_out - 6, size + r_out + 6, size + r_out + 6], fill=(222, 216, 204))
    dr.ellipse([size - r_out, size - r_out, size + r_out, size + r_out], fill=(74, 76, 80))
    # Curved lane markings (dashed white + double amber centerline!)
    r_mid = size // 2
    r_lane_out = int((r_out + r_mid) * 0.5)
    r_lane_in = int((r_in + r_mid) * 0.5)
    for deg in range(180, 270, 14):
        dr.arc([size - r_lane_out, size - r_lane_out, size + r_lane_out, size + r_lane_out], deg, deg + 7, fill=(236, 234, 226), width=4)
        dr.arc([size - r_lane_in, size - r_lane_in, size + r_lane_in, size + r_lane_in], deg, deg + 7, fill=(236, 234, 226), width=4)
    dr.arc([size - r_mid - 5, size - r_mid - 5, size + r_mid + 5, size + r_mid + 5], 180, 270, fill=(232, 186, 68), width=4)
    dr.arc([size - r_mid + 5, size - r_mid + 5, size + r_mid - 5, size + r_mid - 5], 180, 270, fill=(232, 186, 68), width=4)
    # Inner rounded sidewalk corner at bottom-right (size, size)
    dr.ellipse([size - r_in - 6, size - r_in - 6, size + r_in + 6, size + r_in + 6], fill=(222, 216, 204))
    dr.ellipse([size - r_in, size - r_in, size + r_in, size + r_in], fill=(184, 178, 166))
    save_jpg(c_img, "road_corner")

    # 3-Way T-Junction (canonical: North edge CLOSED continuous sidewalk; West, East, South open with crosswalks!)
    t_img = Image.fromarray(np.clip(asphalt, 0, 255).astype(np.uint8), mode="RGB")
    dr = ImageDraw.Draw(t_img)
    sw_t = 44
    # Continuous North sidewalk strip + curb along top edge
    dr.rectangle([0, 0, size, sw_t], fill=(184, 178, 166))
    for sx in range(0, size, 36):
        dr.line([(sx, 0), (sx, sw_t)], fill=(154, 148, 136), width=2)
    dr.line([(0, sw_t), (size, sw_t)], fill=(222, 216, 204), width=6)
    dr.line([(0, sw_t + 5), (size, sw_t + 5)], fill=(48, 48, 50), width=4)
    # Bottom-left & bottom-right stone sidewalk corners
    for cx in (0, size - sw_t):
        dr.rectangle([cx, size - sw_t, cx + sw_t, size], fill=(184, 178, 166), outline=(222, 216, 204), width=4)
    # Crisp white zebra crosswalks ONLY on the 3 open sides (West, East, South — NOT North!)
    zebra_w, zebra_gap, zebra_len = 18, 16, 42
    for pos in range(sw_t + 18, size - sw_t - 18, zebra_w + zebra_gap):
        dr.rectangle([pos, size - 10 - zebra_len, pos + zebra_w, size - 10], fill=(242, 240, 234))  # South
        dr.rectangle([10, pos, 10 + zebra_len, pos + zebra_w], fill=(242, 240, 234))              # West
        dr.rectangle([size - 10 - zebra_len, pos, size - 10, pos + zebra_w], fill=(242, 240, 234))  # East
    dr.line([(sw_t + 10, size - zebra_len - 20), (size - sw_t - 10, size - zebra_len - 20)], fill=(230, 228, 220), width=5)
    dr.line([(zebra_len + 20, sw_t + 10), (zebra_len + 20, size - sw_t - 10)], fill=(230, 228, 220), width=5)
    dr.line([(size - zebra_len - 20, sw_t + 10), (size - zebra_len - 20, size - sw_t - 10)], fill=(230, 228, 220), width=5)
    save_jpg(t_img, "road_t")

    # European Cobblestone Pedestrian Plaza Street (石板步行街)
    ped_val = 158 + (n - 0.5) * 24 + (grain - 0.5) * 18
    ped_arr = np.stack([ped_val + 8, ped_val + 2, ped_val - 10], axis=-1)
    ped_img = Image.fromarray(np.clip(ped_arr, 0, 255).astype(np.uint8), mode="RGB")
    dr = ImageDraw.Draw(ped_img)
    # Stone brick paving courses
    for row in range(0, size, 24):
        dr.line([(0, row), (size, row)], fill=(122, 116, 106), width=2)
        off = 20 if (row // 24) % 2 else 0
        for col in range(off, size, 40):
            dr.line([(col, row), (col, row + 24)], fill=(122, 116, 106), width=2)
    # Decorative granite border runner strips
    for by in (48, size - 48):
        dr.rectangle([0, by - 10, size, by + 10], fill=(196, 188, 174))
        dr.line([(0, by - 10), (size, by - 10)], fill=(128, 120, 110), width=3)
        dr.line([(0, by + 10), (size, by + 10)], fill=(128, 120, 110), width=3)
    save_jpg(ped_img, "road_ped")

    # Railway Ballast + Wooden Sleepers + Twin Steel Rails (铁路铁轨)
    bal_val = 112 + (n - 0.5) * 26 + (grain - 0.5) * 42
    rail_arr = np.stack([bal_val + 4, bal_val, bal_val - 6], axis=-1)
    rail_img = Image.fromarray(np.clip(rail_arr, 0, 255).astype(np.uint8), mode="RGB")
    dr = ImageDraw.Draw(rail_img)
    # Dark gravel shoulder embankments
    dr.rectangle([0, 0, size, 52], fill=(92, 96, 82))
    dr.rectangle([0, size - 52, size, size], fill=(92, 96, 82))
    # Wooden sleepers (cross-ties) across the ballast
    for sx in range(14, size, 32):
        dr.rectangle([sx, 110, sx + 14, size - 110], fill=(82, 58, 40), outline=(56, 40, 28), width=2)
    # Twin gleaming steel rails + dark shadow flange
    for ry in (156, size - 156):
        dr.rectangle([0, ry - 9, size, ry + 9], fill=(58, 62, 68))
        dr.rectangle([0, ry - 5, size, ry + 5], fill=(198, 206, 214))
        dr.line([(0, ry - 2), (size, ry - 2)], fill=(240, 244, 248), width=2)
    save_jpg(rail_img, "road_rail")


if __name__ == "__main__":
    generate_upgraded_roads_and_rails(512)
    print("ALL ROAD, CROSSWALK, PEDESTRIAN, OVERPASS & RAIL TEXTURES BAKED!")
