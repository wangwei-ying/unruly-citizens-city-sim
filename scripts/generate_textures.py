import os, random, math
from PIL import Image, ImageDraw

OUT_DIR = "/home/antigravity/city-sim-3d/public/textures"
os.makedirs(OUT_DIR, exist_ok=True)
random.seed(108)

def save(img, name):
    path = os.path.join(OUT_DIR, name)
    img.save(path, "PNG", optimize=True)
    print(f"Generated texture: {path}")

# 1. Realistic multi-tone valley grass (512x512)
def make_grass():
    S = 512
    img = Image.new("RGB", (S, S), (96, 144, 78))
    px = img.load()
    for y in range(S):
        for x in range(S):
            n1 = math.sin(x * 0.049) * math.cos(y * 0.049) * 9
            n2 = math.sin((x * 1.4 - y * 0.8) * 0.025) * 6
            n3 = random.randint(-5, 5)
            d = n1 + n2 + n3
            px[x, y] = (
                max(0, min(255, int(94 + d * 0.9))),
                max(0, min(255, int(138 + d * 1.15))),
                max(0, min(255, int(74 + d * 0.6)))
            )
    save(img, "grass.png")

def asphalt_base(S=256, base=(52, 57, 65)):
    img = Image.new("RGB", (S, S), base)
    px = img.load()
    for y in range(S):
        # subtle tire-wear bands along horizontal lanes
        wear = -4 if (48 < y < 105 or 150 < y < 208) else 0
        for x in range(S):
            j = random.randint(-5, 5) + wear
            px[x, y] = (
                max(0, min(255, base[0] + j)),
                max(0, min(255, base[1] + j)),
                max(0, min(255, base[2] + j))
            )
    return img

def make_road_textures():
    S = 256
    # 2-lane street
    img = asphalt_base(S, (58, 63, 72))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, S, 26], fill=(176, 178, 182))
    d.rectangle([0, S - 26, S, S], fill=(176, 178, 182))
    for x in range(0, S, 32):
        d.line([(x, 0), (x, 26)], fill=(154, 158, 164), width=1)
        d.line([(x, S - 26), (x, S)], fill=(154, 158, 164), width=1)
    d.rectangle([0, 26, S, 30], fill=(112, 118, 126))
    d.rectangle([0, S - 30, S, S - 26], fill=(112, 118, 126))
    for x in range(10, S, 44):
        d.rectangle([x, S // 2 - 3, x + 22, S // 2 + 3], fill=(240, 194, 52))
    save(img, "road_2lane.png")

    # 4-lane avenue
    img = asphalt_base(S, (50, 56, 65))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, S, 18], fill=(176, 180, 186))
    d.rectangle([0, S - 18, S, S], fill=(176, 180, 186))
    d.rectangle([0, 18, S, 21], fill=(108, 114, 124))
    d.rectangle([0, S - 21, S, S - 18], fill=(108, 114, 124))
    d.rectangle([0, S // 2 - 5, S, S // 2 - 2], fill=(242, 192, 42))
    d.rectangle([0, S // 2 + 2, S, S // 2 + 5], fill=(242, 192, 42))
    for ly in (72, S - 72):
        for x in range(8, S, 42):
            d.rectangle([x, ly - 2, x + 22, ly + 2], fill=(230, 236, 242))
    save(img, "road_4lane.png")

    # 6-lane boulevard with landscaped median
    img = asphalt_base(S, (46, 52, 61))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, S, 13], fill=(176, 180, 186))
    d.rectangle([0, S - 13, S, S], fill=(176, 180, 186))
    d.rectangle([0, S // 2 - 10, S, S // 2 + 10], fill=(78, 136, 72))
    d.rectangle([0, S // 2 - 12, S, S // 2 - 10], fill=(186, 190, 196))
    d.rectangle([0, S // 2 + 10, S, S // 2 + 12], fill=(186, 190, 196))
    for ly in (46, 80, S - 80, S - 46):
        for x in range(6, S, 36):
            d.rectangle([x, ly - 1, x + 18, ly + 1], fill=(232, 238, 245))
    save(img, "road_6lane.png")

    # Interstate Highway
    img = asphalt_base(S, (42, 47, 56))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, S, 10], fill=(142, 148, 156))
    d.rectangle([0, S - 10, S, S], fill=(142, 148, 156))
    d.rectangle([0, 14, S, 18], fill=(240, 244, 248))
    d.rectangle([0, S - 18, S, S - 14], fill=(240, 244, 248))
    d.rectangle([0, S // 2 - 6, S, S // 2 + 6], fill=(192, 198, 206))
    for ly in (50, 84, S - 84, S - 50):
        for x in range(8, S, 44):
            d.rectangle([x, ly - 1, x + 22, ly + 1], fill=(232, 238, 246))
    save(img, "road_highway.png")

    # Intersection with crosswalks + stop bars
    img = asphalt_base(S, (52, 58, 67))
    d = ImageDraw.Draw(img)
    c = 22
    for (x0, y0) in [(0, 0), (S - c, 0), (0, S - c), (S - c, S - c)]:
        d.rectangle([x0, y0, x0 + c, y0 + c], fill=(174, 178, 184))
    for i in range(32, S - 32, 20):
        d.rectangle([i, 8, i + 10, 28], fill=(236, 240, 246))
        d.rectangle([i, S - 28, i + 10, S - 8], fill=(236, 240, 246))
        d.rectangle([8, i, 28, i + 10], fill=(236, 240, 246))
        d.rectangle([S - 28, i, S - 8, i + 10], fill=(236, 240, 246))
    save(img, "road_intersection.png")

    # Roundabout curved asphalt ring tile
    img = asphalt_base(S, (48, 54, 63))
    d = ImageDraw.Draw(img)
    d.ellipse([28, 28, S - 28, S - 28], outline=(232, 238, 246), width=3)
    d.ellipse([54, 54, S - 54, S - 54], fill=(82, 142, 76), outline=(188, 192, 198), width=5)
    save(img, "road_roundabout.png")

# High-detail architectural facades (512x512)
def make_facades():
    S = 512
    # Residential brick/stucco + framed windows with blinds
    img = Image.new("RGB", (S, S), (218, 204, 186))
    d = ImageDraw.Draw(img)
    for y in range(0, S, 16):
        d.line([(0, y), (S, y)], fill=(206, 192, 174), width=1)
    for row in range(24, S - 24, 84):
        d.rectangle([0, row - 10, S, row - 4], fill=(196, 184, 168))
        for col in range(28, S - 28, 78):
            lit = random.random() < 0.38
            glass = (248, 224, 152) if lit else (66, 94, 122)
            d.rectangle([col, row, col + 42, row + 50], fill=glass)
            d.rectangle([col, row, col + 42, row + 12], fill=(232, 226, 214)) # blinds
            d.rectangle([col, row, col + 42, row + 50], outline=(244, 242, 238), width=3)
            d.line([(col + 21, row), (col + 21, row + 50)], fill=(244, 242, 238), width=2)
            d.rectangle([col - 4, row + 50, col + 46, row + 56], fill=(176, 170, 162)) # sill
    save(img, "facade_res.png")

    # Modern apartment terracotta & concrete facade
    img = Image.new("RGB", (S, S), (194, 156, 134))
    d = ImageDraw.Draw(img)
    for row in range(18, S - 18, 64):
        d.rectangle([0, row + 44, S, row + 54], fill=(224, 222, 218)) # concrete slab
        for col in range(20, S - 20, 64):
            lit = random.random() < 0.42
            d.rectangle([col, row, col + 44, row + 42], fill=(248, 224, 158) if lit else (56, 82, 108))
            d.rectangle([col, row, col + 44, row + 42], outline=(62, 68, 76), width=2)
    save(img, "facade_apt.png")

    # Sleek reflective glass skyscraper curtain wall
    img = Image.new("RGB", (S, S), (32, 58, 84))
    d = ImageDraw.Draw(img)
    for row in range(0, S, 42):
        d.rectangle([0, row, S, row + 8], fill=(42, 54, 68)) # spandrel beam
        for col in range(0, S, 36):
            sky_grad = int((row / S) * 28)
            v = random.randint(-12, 18)
            lit = random.random() < 0.24
            colr = (210, 236, 250) if lit else (
                max(0, min(255, 58 + sky_grad + v)),
                max(0, min(255, 118 + sky_grad + v)),
                max(0, min(255, 162 + sky_grad + v))
            )
            d.rectangle([col + 3, row + 9, col + 33, row + 40], fill=colr)
            # diagonal glass reflection streak
            if (col + row) % 126 == 0:
                d.line([(col + 4, row + 10), (col + 32, row + 38)], fill=(180, 220, 245), width=2)
    save(img, "facade_com.png")

    # Realistic industrial warehouse cladding + safety trim
    img = Image.new("RGB", (S, S), (132, 130, 126))
    d = ImageDraw.Draw(img)
    for x in range(0, S, 16):
        d.line([(x, 0), (x, S)], fill=(108, 106, 104), width=3)
        d.line([(x + 4, 0), (x + 4, S)], fill=(148, 146, 142), width=1)
    for col in range(28, S - 28, 96):
        d.rectangle([col, 56, col + 64, 120], fill=(56, 72, 88), outline=(78, 82, 88), width=4)
        d.line([(col + 32, 56), (col + 32, 120)], fill=(78, 82, 88), width=3)
    d.rectangle([0, S - 40, S, S], fill=(214, 154, 34))
    for x in range(-40, S, 40):
        d.polygon([(x, S), (x + 20, S), (x + 40, S - 40), (x + 20, S - 40)], fill=(42, 44, 48))
    save(img, "facade_ind.png")

def make_water():
    S = 256
    img = Image.new("RGB", (S, S), (30, 106, 166))
    px = img.load()
    for y in range(S):
        for x in range(S):
            w = math.sin(x * 0.098 + math.sin(y * 0.07) * 2.2) * 11 + math.cos(y * 0.16) * 7
            px[x, y] = (
                max(0, min(255, int(28 + w * 0.65))),
                max(0, min(255, int(108 + w))),
                max(0, min(255, int(172 + w * 0.95)))
            )
    save(img, "water.png")

if __name__ == "__main__":
    make_grass()
    make_road_textures()
    make_facades()
    make_water()
    print("All high-detail PBR textures generated!")
