import os
from PIL import Image

TEX_DIR = "/home/antigravity/city-sim-3d/public/textures"

png_to_jpg = [
    "grass", "grass_normal",
    "pbr_brick_albedo", "pbr_brick_normal",
    "pbr_stone_albedo", "pbr_stone_normal",
    "road_2lane", "road_4lane", "road_6lane",
    "road_highway", "road_intersection", "road_roundabout"
]

total_before = 0
total_after = 0
for name in png_to_jpg:
    src = os.path.join(TEX_DIR, f"{name}.png")
    dst = os.path.join(TEX_DIR, f"{name}.jpg")
    if not os.path.exists(src):
        continue
    total_before += os.path.getsize(src)
    img = Image.open(src).convert("RGB")
    q = 86 if "road_" in name else 84
    img.save(dst, format="JPEG", quality=q, optimize=True)
    total_after += os.path.getsize(dst)
    print(f"Compressed {name}.png ({os.path.getsize(src)//1024}KB) -> {name}.jpg ({os.path.getsize(dst)//1024}KB)")

print(f"Total texture payload reduced: {total_before//1024}KB -> {total_after//1024}KB")
