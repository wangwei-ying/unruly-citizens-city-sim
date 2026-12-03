import * as THREE from 'three';
import {
  createGlassCurtainMaterial,
  createArchitecturalWallMaterial
} from './Shaders.js';

// ============================================================================
// ModularCityBuilder.js — 模块化 3D 建筑拼装与 InstancedMesh 合批渲染引擎
// 每栋 R1/R2/C1/C2/I1 建筑按地块坐标确定性拼装底座/主楼/退台/幕墙/屋顶/阳台/女儿墙/尖塔/庭院，
// 1,500+ 栋复杂模块化建筑仅需 ~10 次 WebGL DrawCall，60FPS 满帧运行！
// ============================================================================

function makeGableRoofGeometry() {
  // 单位尺寸 (1×1×1) 人字坡屋顶（底面 y=-0.5，屋脊 y=+0.5，沿 X 轴延展）
  const g = new THREE.BufferGeometry();
  const v = new Float32Array([
    // 前坡
    -0.5, -0.5,  0.5,   0.5, -0.5,  0.5,   0.5,  0.5, 0.0,
    -0.5, -0.5,  0.5,   0.5,  0.5,  0.0,  -0.5,  0.5, 0.0,
    // 后坡
     0.5, -0.5, -0.5,  -0.5, -0.5, -0.5,  -0.5,  0.5, 0.0,
     0.5, -0.5, -0.5,  -0.5,  0.5,  0.0,   0.5,  0.5, 0.0,
    // 左山墙
    -0.5, -0.5, -0.5,  -0.5, -0.5,  0.5,  -0.5,  0.5, 0.0,
    // 右山墙
     0.5, -0.5,  0.5,   0.5, -0.5, -0.5,   0.5,  0.5, 0.0
  ]);
  g.setAttribute('position', new THREE.BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

function seededRand(x, y, salt = 0) {
  let n = Math.sin(x * 127.1 + y * 311.7 + salt * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

const PALETTES = {
  resWall:   [0xeadfce, 0xe3d2bc, 0xd8c3a5, 0xf2ece1, 0xdcb89d, 0xcfd6d9],
  resRoof:   [0xa64434, 0x7c362c, 0x454e59, 0x5c4738, 0x3b4d5e, 0x8d4a34],
  aptWall:   [0xd6c7b4, 0xc7b39e, 0xdbe0e4, 0xc9b8a8, 0xbec7ce, 0xd4c1aa],
  comWall:   [0xdce2e8, 0xcfd7de, 0xe4ddd2, 0xc3ccd4],
  comGlass:  [0x3c7ea6, 0x2c6891, 0x4e8da8, 0x356484, 0x528299, 0x295678],
  comSign:   [0x38bdf8, 0xf59e0b, 0x10b981, 0xf43f5e, 0xa855f7, 0x06b6d4],
  indWall:   [0x8b8e90, 0x998c7c, 0x7a848c, 0x887f74],
  metalTrim: [0x334155, 0x475569, 0x64748b, 0x27303f, 0x94a3b8],
  lawn:      [0x4f8442, 0x44773b, 0x568b48]
};

function pick(arr, r) {
  return arr[Math.floor(r * arr.length) % arr.length];
}

export class ModularCityBuilder {
  constructor(sharedUniforms, tileSize = 2.0) {
    this.TILE = tileSize;
    this.sharedUniforms = sharedUniforms;

    // 共享几何体（每个模块化大类仅需 1 份基础几何）
    this.geos = {
      box: new THREE.BoxGeometry(1, 1, 1),
      gable: makeGableRoofGeometry(),
      hip: (() => {
        const g = new THREE.ConeGeometry(0.7071, 1, 4);
        g.rotateY(Math.PI / 4);
        return g;
      })(),
      cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
      cone: new THREE.ConeGeometry(0.5, 1, 8)
    };

    // 共享自定义 GLSL PBR 材质
    this.mats = {
      glass: createGlassCurtainMaterial(sharedUniforms),
      wallRes: createArchitecturalWallMaterial(sharedUniforms, { roughness: 0.78, winFreqX: 2.35, winFreqY: 1.5 }),
      wallApt: createArchitecturalWallMaterial(sharedUniforms, { roughness: 0.70, winFreqX: 2.55, winFreqY: 1.6 }),
      solid: createArchitecturalWallMaterial(sharedUniforms, { roughness: 0.72, metalness: 0.14, hasWindows: false }),
      metal: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0.72, envMapIntensity: 1.25 }),
      roof: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.08 }),
      emissive: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xffffff,
        emissiveIntensity: 0.9,
        roughness: 0.3
      })
    };
  }

  build(buildings, civicModels, targetGroup) {
    targetGroup.clear();
    const smokeSources = [];

    // 收集所有模块化实例：{ bucketName -> [{ pos, scale, rotY, color }] }
    const buckets = {
      glass: [],
      wallRes: [],
      wallApt: [],
      solid: [],
      metal: [],
      roofGable: [],
      roofHip: [],
      cyl: [],
      cone: [],
      emissive: []
    };

    const TILE = this.TILE;

    for (const b of buildings) {
      const cx = (b.x + 0.5) * TILE;
      const cz = (b.y + 0.5) * TILE;
      const rot = b.rotation || 0;
      const cosR = Math.cos(rot), sinR = Math.sin(rot);
      const isAb = b.state === 'abandoned';

      // 局部坐标 -> 世界坐标（自动按朝向旋转并按 TILE 缩放）
      const pushPart = (bucket, lx, ly, lz, sx, sy, sz, colorHex, extraRotY = 0) => {
        const wx = cx + (lx * cosR + lz * sinR) * TILE;
        const wz = cz + (-lx * sinR + lz * cosR) * TILE;
        const wy = ly * TILE;
        buckets[bucket].push({
          x: wx, y: wy, z: wz,
          sx: sx * TILE, sy: sy * TILE, sz: sz * TILE,
          rotY: rot + extraRotY,
          color: isAb ? 0x3b4452 : colorHex
        });
      };

      // 市政与公园：保留 Blender 雕刻地标模型 + 增强环境反射 + 发电厂蒸汽源
      if (b.kind.startsWith('S_') || b.kind === 'P') {
        const mapModel = {
          S_POWER: 'power_plant',
          S_TRASH: 'depot_trash',
          S_DEATH: 'depot_death',
          S_BUS: 'depot_bus',
          P: 'park'
        };
        const proto = civicModels[mapModel[b.kind]];
        if (proto) {
          const m = proto.clone(true);
          m.position.set(cx, 0.01, cz);
          m.scale.setScalar(TILE);
          m.rotation.y = rot;
          targetGroup.add(m);
        }
        if (b.kind === 'S_POWER') {
          smokeSources.push({ x: cx - 0.16 * TILE, y: 1.05 * TILE, z: cz + 0.12 * TILE, scale: 1.25 });
          smokeSources.push({ x: cx + 0.18 * TILE, y: 0.95 * TILE, z: cz + 0.12 * TILE, scale: 1.05 });
          // 顶部红色航空障碍灯
          pushPart('emissive', -0.16, 1.04, 0.12, 0.05, 0.05, 0.05, 0xff2a44);
        } else if (b.kind === 'S_BUS') {
          pushPart('emissive', 0.0, 0.44, 0.28, 0.46, 0.07, 0.04, 0x38bdf8);
        }
        continue;
      }

      const r1 = seededRand(b.x, b.y, 1);
      const r2 = seededRand(b.x, b.y, 2);
      const r3 = seededRand(b.x, b.y, 3);
      const r4 = seededRand(b.x, b.y, 4);

      if (b.kind === 'R1') {
        this._assembleHouseR1(pushPart, r1, r2, r3, r4);
      } else if (b.kind === 'R2') {
        this._assembleApartmentR2(pushPart, r1, r2, r3, r4);
      } else if (b.kind === 'C1') {
        this._assembleShopC1(pushPart, r1, r2, r3, r4);
      } else if (b.kind === 'C2') {
        this._assembleSkyscraperC2(pushPart, r1, r2, r3, r4);
      } else if (b.kind === 'I1') {
        this._assembleFactoryI1(pushPart, r1, r2, r3, r4, cx, cz, cosR, sinR, smokeSources, isAb);
      }
    }

    // 批量生成所有 InstancedMesh（总计最多 10 个 DrawCall！）
    const specs = [
      ['glass',     this.geos.box,   this.mats.glass,   true],
      ['wallRes',   this.geos.box,   this.mats.wallRes, true],
      ['wallApt',   this.geos.box,   this.mats.wallApt, true],
      ['solid',     this.geos.box,   this.mats.solid,   true],
      ['metal',     this.geos.box,   this.mats.metal,   true],
      ['roofGable', this.geos.gable, this.mats.roof,    true],
      ['roofHip',   this.geos.hip,   this.mats.roof,    true],
      ['cyl',       this.geos.cyl,   this.mats.metal,   true],
      ['cone',      this.geos.cone,  this.mats.roof,    true],
      ['emissive',  this.geos.box,   this.mats.emissive, false]
    ];

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    for (const [key, geo, mat, castShadow] of specs) {
      const list = buckets[key];
      if (!list.length) continue;
      const inst = new THREE.InstancedMesh(geo, mat, list.length);
      inst.castShadow = castShadow;
      inst.receiveShadow = true;
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(0, it.rotY, 0);
        dummy.scale.set(it.sx, it.sy, it.sz);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        col.setHex(it.color);
        inst.setColorAt(i, col);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      targetGroup.add(inst);
    }

    return smokeSources;
  }

  // ---------------- R1：4 种模块化独栋别墅 ----------------
  _assembleHouseR1(push, r1, r2, r3, r4) {
    const wall = pick(PALETTES.resWall, r1);
    const roof = pick(PALETTES.resRoof, r2);
    const lawn = pick(PALETTES.lawn, r3);
    const arch = Math.floor(r4 * 4);

    // 庭院草坪 + 混凝土车道
    push('solid', 0, 0.025, 0, 0.90, 0.05, 0.90, lawn);
    push('solid', 0.25, 0.052, -0.22, 0.36, 0.015, 0.24, 0x9ca3af);

    if (arch === 0) {
      // L型坡屋顶+车库+烟囱
      push('wallRes', -0.06, 0.29, 0.06, 0.56, 0.48, 0.46, wall);
      push('roofGable', -0.06, 0.65, 0.06, 0.62, 0.25, 0.52, roof);
      push('wallRes', 0.14, 0.18, -0.22, 0.34, 0.26, 0.26, wall);
      push('roofGable', 0.14, 0.37, -0.22, 0.38, 0.13, 0.30, roof, Math.PI / 2);
      push('solid', 0.315, 0.15, -0.22, 0.02, 0.18, 0.18, 0xe2e8f0);
      push('solid', -0.18, 0.68, 0.16, 0.08, 0.32, 0.08, 0x7c726b);
    } else if (arch === 1) {
      // 两层四坡顶洋房
      push('wallRes', -0.04, 0.36, 0.02, 0.58, 0.62, 0.54, wall);
      push('roofHip', -0.04, 0.80, 0.02, 0.66, 0.26, 0.62, roof);
      push('solid', 0.27, 0.08, 0.02, 0.12, 0.06, 0.30, 0xd6d3d1);
      push('solid', 0.27, 0.32, 0.02, 0.14, 0.04, 0.34, roof);
    } else if (arch === 2) {
      // 现代极简平顶落地窗别墅
      push('wallRes', -0.06, 0.24, 0.04, 0.60, 0.38, 0.56, wall);
      push('wallRes', 0.02, 0.54, -0.04, 0.46, 0.28, 0.46, 0xf1f5f9);
      push('glass', 0.25, 0.53, -0.04, 0.04, 0.20, 0.34, 0x3b7ca5);
      push('solid', 0.02, 0.70, -0.04, 0.52, 0.04, 0.52, 0x334155);
    } else {
      // 双拼人字屋顶联排小墅
      push('wallRes', -0.05, 0.32, -0.18, 0.54, 0.54, 0.32, wall);
      push('roofGable', -0.05, 0.70, -0.18, 0.58, 0.22, 0.36, roof);
      push('wallRes', -0.05, 0.30, 0.18, 0.50, 0.50, 0.32, pick(PALETTES.resWall, (r1 + 0.37) % 1));
      push('roofGable', -0.05, 0.65, 0.18, 0.54, 0.20, 0.36, roof);
    }

    // 庭院绿化树 + 暖色玄关灯
    push('cyl', -0.33, 0.15, -0.29, 0.05, 0.20, 0.05, 0x5d4037);
    push('cone', -0.33, 0.34, -0.29, 0.22, 0.30, 0.22, 0x2d6a3e);
    push('emissive', 0.24, 0.22, 0.12, 0.04, 0.04, 0.04, 0xffd27d);
  }

  // ---------------- R2：4 种模块化现代中高层公寓（3~6层） ----------------
  _assembleApartmentR2(push, r1, r2, r3, r4) {
    const wall = pick(PALETTES.aptWall, r1);
    const trim = pick(PALETTES.metalTrim, r2);
    const h = 1.05 + r3 * 0.85;
    const arch = Math.floor(r4 * 4);

    // 石材底座广场
    push('solid', 0, 0.04, 0, 0.90, 0.08, 0.90, 0x94a3b8);
    // 底层玻璃大堂裙房
    push('glass', 0, 0.20, 0, 0.76, 0.24, 0.74, 0x3b6f8f);

    if (arch === 0) {
      // L型退台公寓 + 屋顶光伏阵列
      push('wallApt', -0.08, 0.24 + h * 0.5, 0.06, 0.62, h, 0.64, wall);
      push('wallApt', 0.22, 0.24 + h * 0.36, -0.14, 0.26, h * 0.72, 0.40, 0xe2e8f0);
      push('solid', -0.08, 0.24 + h + 0.03, 0.06, 0.66, 0.06, 0.68, trim);
      push('metal', -0.12, 0.24 + h + 0.10, 0.06, 0.36, 0.04, 0.42, 0x1e3a6d);
    } else if (arch === 1) {
      // 双翼板式现代公寓 + 层间遮阳挑板
      push('wallApt', 0, 0.24 + h * 0.5, 0, 0.74, h, 0.54, wall);
      push('solid', 0, 0.24 + h * 0.33, 0, 0.79, 0.04, 0.59, 0xe2e8f0);
      push('solid', 0, 0.24 + h * 0.66, 0, 0.79, 0.04, 0.59, 0xe2e8f0);
      push('solid', 0, 0.24 + h + 0.03, 0, 0.78, 0.06, 0.58, trim);
      push('solid', -0.18, 0.24 + h + 0.13, 0.02, 0.22, 0.18, 0.22, 0x64748b);
    } else if (arch === 2) {
      // 砖石+顶层玻璃跃层公寓
      push('wallApt', 0, 0.24 + h * 0.42, 0, 0.72, h * 0.84, 0.70, wall);
      push('glass', 0, 0.24 + h * 0.94, 0, 0.54, h * 0.24, 0.52, 0x457d9c);
      push('solid', 0, 0.24 + h * 1.07, 0, 0.58, 0.05, 0.56, trim);
    } else {
      // 转角玻璃电梯井塔楼公寓
      push('wallApt', -0.04, 0.24 + h * 0.5, -0.04, 0.68, h, 0.68, wall);
      push('glass', 0.26, 0.24 + h * 0.52, 0.26, 0.20, h * 1.04, 0.20, 0x4f90b3);
      push('solid', -0.04, 0.24 + h + 0.03, -0.04, 0.72, 0.06, 0.72, trim);
      push('cyl', -0.16, 0.24 + h + 0.15, -0.12, 0.14, 0.22, 0.14, 0x94a3b8);
    }
  }

  // ---------------- C1：3 种沿街商业综合体 ----------------
  _assembleShopC1(push, r1, r2, r3, r4) {
    const wall = pick(PALETTES.comWall, r1);
    const sign = pick(PALETTES.comSign, r2);
    const glass = pick(PALETTES.comGlass, r3);
    const h = 0.72 + r4 * 0.55;

    push('solid', 0, 0.035, 0, 0.92, 0.07, 0.92, 0x94a3b8);
    // 底层通透玻璃橱窗
    push('glass', 0.02, 0.24, 0, 0.80, 0.34, 0.78, glass);
    // 上层商办体量
    push('wallApt', -0.02, 0.41 + h * 0.5, 0, 0.74, h, 0.74, wall);
    // 临街挑檐雨棚 + 发光店招灯箱
    push('solid', 0.38, 0.41, 0, 0.18, 0.05, 0.80, 0x334155);
    push('emissive', 0.44, 0.47, 0, 0.05, 0.09, 0.62, sign);
    // 屋顶女儿墙 + 空调外机
    push('solid', -0.02, 0.41 + h + 0.03, 0, 0.78, 0.06, 0.78, 0x475569);
    push('metal', -0.14, 0.41 + h + 0.10, -0.12, 0.22, 0.12, 0.20, 0x94a3b8);
  }

  // ---------------- C2：5 种 CBD 玻璃幕墙摩天楼（6~14层） ----------------
  _assembleSkyscraperC2(push, r1, r2, r3, r4) {
    const glass = pick(PALETTES.comGlass, r1);
    const trim = pick(PALETTES.metalTrim, r2);
    const accent = pick(PALETTES.comSign, r3);
    const h = 1.95 + r3 * 1.65;
    const arch = Math.floor(r4 * 5);

    // 大理石广场裙楼底座
    push('solid', 0, 0.05, 0, 0.92, 0.10, 0.92, 0x64748b);
    push('glass', 0, 0.28, 0, 0.82, 0.38, 0.82, glass);
    push('solid', 0, 0.48, 0, 0.86, 0.06, 0.86, trim);

    if (arch === 0) {
      // 三段式阶梯退台摩天楼 + 针尖天线 + 航空警示灯
      const h1 = h * 0.52, h2 = h * 0.30, h3 = h * 0.18;
      push('glass', 0, 0.50 + h1 * 0.5, 0, 0.68, h1, 0.68, glass);
      push('metal', 0.34, 0.50 + h1 * 0.5, 0.34, 0.06, h1, 0.06, trim);
      push('metal', -0.34, 0.50 + h1 * 0.5, -0.34, 0.06, h1, 0.06, trim);
      push('metal', 0.34, 0.50 + h1 * 0.5, -0.34, 0.06, h1, 0.06, trim);
      push('metal', -0.34, 0.50 + h1 * 0.5, 0.34, 0.06, h1, 0.06, trim);

      push('glass', 0, 0.50 + h1 + h2 * 0.5, 0, 0.52, h2, 0.52, glass);
      push('glass', 0, 0.50 + h1 + h2 + h3 * 0.5, 0, 0.34, h3, 0.34, glass);
      push('solid', 0, 0.50 + h + 0.04, 0, 0.38, 0.07, 0.38, trim);
      push('cone', 0, 0.50 + h + 0.38, 0, 0.08, 0.68, 0.08, 0xdbeafe);
      push('emissive', 0, 0.50 + h + 0.72, 0, 0.05, 0.05, 0.05, 0xff2a44);
    } else if (arch === 1) {
      // 双子塔 + 空中连廊 + 发光天际冠
      push('glass', -0.18, 0.50 + h * 0.5, 0, 0.30, h, 0.56, glass);
      push('glass', 0.18, 0.50 + h * 0.45, 0, 0.30, h * 0.90, 0.56, glass);
      push('glass', 0, 0.50 + h * 0.62, 0, 0.22, 0.24, 0.34, 0x7dd3fc);
      push('emissive', -0.18, 0.50 + h + 0.03, 0, 0.32, 0.05, 0.58, accent);
      push('solid', 0.18, 0.50 + h * 0.90 + 0.03, 0, 0.32, 0.05, 0.58, trim);
    } else if (arch === 2) {
      // 现代错层悬挑玻璃地标 + 屋顶停机坪
      push('glass', -0.05, 0.50 + h * 0.30, 0, 0.64, h * 0.60, 0.62, glass);
      push('glass', 0.08, 0.50 + h * 0.78, 0.05, 0.58, h * 0.44, 0.56, glass);
      push('solid', 0.08, 0.50 + h + 0.04, 0.05, 0.62, 0.07, 0.60, trim);
      push('emissive', 0.08, 0.50 + h + 0.08, 0.05, 0.26, 0.02, 0.26, 0xfbbf24);
    } else if (arch === 3) {
      // 圆柱玻璃塔身 + 侧翼核心筒
      push('cyl', 0.06, 0.50 + h * 0.5, 0, 0.56, h, 0.56, glass);
      push('wallApt', -0.22, 0.50 + h * 0.54, 0, 0.26, h * 1.08, 0.46, 0xdbe2ea);
      push('emissive', -0.22, 0.50 + h * 1.09, 0, 0.28, 0.05, 0.48, accent);
      push('cyl', -0.22, 0.50 + h * 1.08 + 0.26, 0, 0.03, 0.52, 0.03, 0xe2e8f0);
    } else {
      // 钢骨外框金融中心大厦 + 亮光冠环
      push('glass', 0, 0.50 + h * 0.5, 0, 0.62, h, 0.62, glass);
      push('metal', 0, 0.50 + h * 0.33, 0, 0.67, 0.06, 0.67, trim);
      push('metal', 0, 0.50 + h * 0.66, 0, 0.67, 0.06, 0.67, trim);
      push('emissive', 0, 0.50 + h + 0.04, 0, 0.65, 0.07, 0.65, accent);
      push('solid', 0, 0.50 + h + 0.14, 0, 0.40, 0.14, 0.40, trim);
    }
  }

  // ---------------- I1：3 种工业厂房与筒仓（带排烟口） ----------------
  _assembleFactoryI1(push, r1, r2, r3, r4, cx, cz, cosR, sinR, smokeSources, isAb) {
    const wall = pick(PALETTES.indWall, r1);
    const metal = pick(PALETTES.metalTrim, r2);
    const arch = Math.floor(r4 * 3);
    const TILE = this.TILE;

    push('solid', 0, 0.035, 0, 0.92, 0.07, 0.92, 0x64748b);

    if (arch === 0) {
      // 经典锯齿天窗厂房 + 双钢制烟囱
      push('solid', -0.06, 0.32, 0, 0.68, 0.52, 0.72, wall);
      push('roofGable', -0.24, 0.66, 0, 0.24, 0.18, 0.70, metal, Math.PI / 2);
      push('roofGable', 0.02, 0.66, 0, 0.24, 0.18, 0.70, metal, Math.PI / 2);
      push('cyl', 0.28, 0.60, -0.22, 0.11, 1.12, 0.11, 0x475569);
      push('cyl', 0.28, 0.52, -0.02, 0.10, 0.96, 0.10, 0x475569);
      push('emissive', 0.28, 1.14, -0.22, 0.12, 0.04, 0.12, 0xf97316);
      if (!isAb) {
        const sx = cx + (0.28 * cosR - 0.22 * sinR) * TILE;
        const sz = cz + (-0.28 * sinR - 0.22 * cosR) * TILE;
        smokeSources.push({ x: sx, y: 1.2 * TILE, z: sz, scale: 0.72 });
      }
    } else if (arch === 1) {
      // 工业筒仓群 + 输送管廊 + 装卸厂棚
      push('solid', -0.14, 0.28, 0.06, 0.52, 0.44, 0.64, wall);
      push('cyl', 0.24, 0.42, -0.22, 0.24, 0.74, 0.24, 0xb8c2cc);
      push('cyl', 0.24, 0.42, 0.06, 0.24, 0.74, 0.24, 0xb8c2cc);
      push('cyl', 0.24, 0.36, 0.30, 0.20, 0.62, 0.20, 0x94a3b8);
      push('metal', 0.05, 0.58, -0.06, 0.42, 0.07, 0.07, 0x64748b);
    } else {
      // 现代物流与重工装配厂 + 集装箱堆场
      push('solid', -0.08, 0.30, -0.06, 0.68, 0.48, 0.60, wall);
      push('roofGable', -0.08, 0.62, -0.06, 0.72, 0.18, 0.64, 0x475569);
      push('solid', 0.14, 0.15, 0.32, 0.32, 0.16, 0.14, 0xd97706);
      push('solid', -0.22, 0.15, 0.32, 0.30, 0.16, 0.14, 0x0284c7);
      push('cyl', 0.32, 0.54, -0.24, 0.10, 0.98, 0.10, 0x334155);
    }
  }
}
