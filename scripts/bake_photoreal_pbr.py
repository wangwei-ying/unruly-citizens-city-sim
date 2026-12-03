import os, glob
import numpy as np
from PIL import Image, ImageEnhance, ImageFilter

ART_DIR = "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/02fc3858-cbd6-4bdb-b0fb-2a0b6e7acce2"
OUT_DIR = "/home/antigravity/city-sim-3d/public/textures"
os.makedirs(OUT_DIR, exist_ok=True)


def find_latest(prefix: str) -> str:
    matches = sorted(glob.glob(os.path.join(ART_DIR, f"{prefix}*.jpg")) + glob.glob(os.path.join(ART_DIR, f"{prefix}*.png")))
    if not matches:
        raise FileNotFoundError(f"Missing generated texture for prefix: {prefix}")
    return matches[-1]


def lum(arr: np.ndarray) -> np.ndarray:
    return (0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]) / 255.0


def height_to_normal(h: np.ndarray, strength: float = 3.2) -> Image.Image:
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * strength
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * strength
    nx, ny, nz = -dx, -dy, np.ones_like(h)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-8
    rgb = np.stack([(nx / ln * 0.5 + 0.5) * 255, (ny / ln * 0.5 + 0.5) * 255, (nz / ln * 0.5 + 0.5) * 255], axis=-1)
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8), mode="RGB")


def save_jpg(img: Image.Image, name: str, q: int = 88):
    path = os.path.join(OUT_DIR, f"{name}.jpg")
    img.convert("RGB").save(path, format="JPEG", quality=q, optimize=True)
    print(f"Baked photoreal PBR: {path} ({os.path.getsize(path)//1024} KB)")


def bake_facade(prefix: str, out_base: str, size: int = 512, norm_strength: float = 3.8, dark_thresh: float = 0.34):
    img = Image.open(find_latest(prefix)).convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
    arr = np.asarray(img, dtype=np.float32)
    h = lum(arr)

    # Normal map from high-detail architectural relief
    norm = height_to_normal(h, strength=norm_strength)

    # Roughness map: dark glass panes glossy (low roughness ~0.12), masonry matte (~0.84)
    is_glass = (h < dark_thresh).astype(np.float32)
    # Smooth mask slightly
    glass_img = Image.fromarray((is_glass * 255).astype(np.uint8), mode="L").filter(ImageFilter.GaussianBlur(1.2))
    gmask = np.asarray(glass_img, dtype=np.float32) / 255.0
    rough = np.clip((1.0 - gmask) * 0.84 + gmask * 0.14, 0.08, 0.95)
    rough_img = Image.fromarray((rough * 255).astype(np.uint8), mode="L")

    # Emissive night-window mask (warm amber glow ONLY inside glass panes!)
    em_r = gmask * 255.0
    em_g = gmask * 195.0
    em_b = gmask * 105.0
    em_img = Image.fromarray(np.clip(np.stack([em_r, em_g, em_b], axis=-1), 0, 255).astype(np.uint8), mode="RGB")

    save_jpg(img, f"{out_base}_albedo", 88)
    save_jpg(norm, f"{out_base}_normal", 86)
    save_jpg(rough_img, f"{out_base}_rough", 82)
    save_jpg(em_img, f"{out_base}_emissive", 80)


def bake_surface(prefix: str, out_base: str, size: int = 512, norm_strength: float = 4.0):
    img = Image.open(find_latest(prefix)).convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
    arr = np.asarray(img, dtype=np.float32)
    h = lum(arr)
    norm = height_to_normal(h, strength=norm_strength)
    save_jpg(img, f"{out_base}_albedo", 88)
    save_jpg(norm, f"{out_base}_normal", 86)
    return img, norm


def bake_slate_from_terracotta(terra_img: Image.Image, terra_norm: Image.Image):
    """Derive photorealistic Parisian blue-charcoal slate roof shingles from the terracotta tile map."""
    gray = terra_img.convert("L")
    g_arr = np.asarray(gray, dtype=np.float32) / 255.0
    # Cool Parisian zinc-slate grading
    r = np.clip(g_arr * 96 + 18, 0, 255)
    g = np.clip(g_arr * 114 + 24, 0, 255)
    b = np.clip(g_arr * 136 + 32, 0, 255)
    slate = Image.fromarray(np.stack([r, g, b], axis=-1).astype(np.uint8), mode="RGB")
    save_jpg(slate, "photo_slate_albedo", 88)
    save_jpg(terra_norm, "photo_slate_normal", 86)


if __name__ == "__main__":
    bake_facade("tex_haussmann_facade", "photo_haussmann", 512, norm_strength=3.6, dark_thresh=0.38)
    bake_facade("tex_brick_factory", "photo_brick_fac", 512, norm_strength=4.0, dark_thresh=0.30)
    t_img, t_norm = bake_surface("tex_roof_terracotta", "photo_terra", 512, norm_strength=4.5)
    bake_slate_from_terracotta(t_img, t_norm)
    bake_surface("tex_cobble_ground", "photo_cobble", 512, norm_strength=4.2)
    print("All photorealistic Anno 1800 PBR texture sets baked successfully!")
