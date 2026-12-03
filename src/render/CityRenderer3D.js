import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { MAP_W, MAP_H } from '../sim/CitySim.js';
import {
  createSkyDomeMaterial,
  createWaterMaterial,
  createRealisticTerrainMaterial,
  applyAnnoMasonryShader,
  createAnnoGlassMaterial,
  enhanceRoadMaterial
} from './Shaders.js';

export const TILE = 2.0; // 每格 2.0 单位 -> 120×120 = 240×240 世界坐标

function seededRand(x, y, salt = 0) {
  const n = Math.sin(x * 127.1 + y * 311.7 + salt * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

export class CityRenderer3D {
  constructor(container, sim) {
    this.container = container;
    this.sim = sim;
    this.showHeatmap = false;
    this.atmosphere = 'day';
    this.usePostFX = true;
    this.elapsed = 0;

    // 全局 Shader 共享 Uniforms
    this.sharedUniforms = {
      uTime: { value: 0 },
      uNight: { value: 0.0 },
      uSunset: { value: 0.0 },
      uSunDir: { value: new THREE.Vector3(0.66, 0.48, 0.42).normalize() },
      uSkyTint: { value: new THREE.Color(0xc5dcf0) }
    };

    // 场景与纪元油画感大气雾效
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9bc4e2);
    this.scene.fog = new THREE.FogExp2(0xb8d4e6, 0.0018);

    // 相机
    const initW = Math.max(1, container.clientWidth || window.innerWidth || 1280);
    const initH = Math.max(1, container.clientHeight || window.innerHeight || 720);
    this.camera = new THREE.PerspectiveCamera(42, initW / initH, 0.5, 760);
    this.camera.position.set(58, 34, 78);

    // 渲染器（ACES 电影色调映射 + PBR IBL 环境反射）
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(initW, initH);
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    container.appendChild(this.renderer.domElement);

    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environmentIntensity = 0.55;
      pmrem.dispose();
    } catch (e) {
      // 降级忽略
    }

    // 电影级后处理管线：GTAO 实时环境光遮蔽 + 柔和高光泛光 Bloom + ACES 色彩输出
    this.composer = null;
    this.gtaoPass = null;
    this.bloomPass = null;
    try {
      const composer = new EffectComposer(this.renderer);
      composer.setSize(initW, initH);
      composer.addPass(new RenderPass(this.scene, this.camera));

      const gtao = new GTAOPass(this.scene, this.camera, initW, initH);
      gtao.output = GTAOPass.OUTPUT.Default;
      gtao.updateGtaoMaterial({ radius: 1.35, distanceExponent: 1.8, thickness: 1.4, scale: 1.15, samples: 12 });
      gtao.updatePdMaterial({ lumaPhi: 8, depthPhi: 2, normalPhi: 3, radius: 3, samples: 8 });
      composer.addPass(gtao);

      const bloom = new UnrealBloomPass(new THREE.Vector2(initW, initH), 0.22, 0.35, 0.90);
      composer.addPass(bloom);
      composer.addPass(new OutputPass());

      this.composer = composer;
      this.gtaoPass = gtao;
      this.bloomPass = bloom;
    } catch (err) {
      console.warn('PostFX fallback to direct render:', err);
      this.usePostFX = false;
    }

    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => this.onResize()).observe(container);
    }

    // OrbitControls（查验模式默认左键拖动旋转、右键平移、滚轮缩放；建造模式自动切为右键旋转、中键平移）
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.455;
    this.controls.minDistance = 7;
    this.controls.maxDistance = 240;
    this.controls.target.set(58, 0, 48);
    this.setControlMode(true);

    // 禁止画布右键弹出浏览器菜单，确保右键拖动旋转/平移顺滑无干扰
    this.renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());

    // GLSL 大气散射天空穹顶
    this.skyMat = createSkyDomeMaterial();
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(460, 32, 20), this.skyMat);
    this.scene.add(this.skyDome);

    // 纪元暖金午后侧逆光 + 相机跟随 4096×4096 超清锐利阴影视锥！
    this.hemi = new THREE.HemisphereLight(0xcbe2f8, 0x564c3d, 0.72);
    this.scene.add(this.hemi);

    this.sunOffset = new THREE.Vector3(78, 56, 48);
    const sun = new THREE.DirectionalLight(0xfff0d4, 2.35);
    sun.position.copy(this.controls.target).add(this.sunOffset);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 260;
    const d = 56;
    sun.shadow.camera.left = -d; sun.shadow.camera.right = d;
    sun.shadow.camera.top = d; sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.00028;
    sun.shadow.normalBias = 0.035;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sun = sun;

    // 场景分组
    this.terrainGroup = new THREE.Group();
    this.treeGroup = new THREE.Group();
    this.roadGroup = new THREE.Group();
    this.buildingGroup = new THREE.Group();
    this.smokeGroup = new THREE.Group();
    this.vehicleGroup = new THREE.Group();
    this.heatGroup = new THREE.Group();
    this.blueprintGroup = new THREE.Group();
    this.scene.add(
      this.terrainGroup, this.treeGroup, this.roadGroup,
      this.buildingGroup, this.smokeGroup, this.vehicleGroup,
      this.heatGroup, this.blueprintGroup
    );

    this.smokeSources = [];
    this.smokeInst = null;
    this.lampOrbMat = new THREE.MeshBasicMaterial({ color: 0xffd27d });

    // AI 市长 3D 施工光柱指示器
    this.mayorBeam = new THREE.Group();
    const beamMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.62, 9.0, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false })
    );
    beamMesh.position.y = 4.5;
    const ringMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 1.15, 20),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.y = 0.25;
    this.mayorBeam.add(beamMesh, ringMesh);
    this.mayorBeam.visible = false;
    this.scene.add(this.mayorBeam);

    this._bpGeo = new THREE.BoxGeometry(TILE * 0.94, 0.36, TILE * 0.94);
    this._bpMatPending = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.44, depthWrite: false });
    this._bpMatDone = new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.48, depthWrite: false });
    this._lastBpKey = '';

    // 悬停预览框
    const hg = new THREE.PlaneGeometry(TILE, TILE);
    hg.rotateX(-Math.PI / 2);
    this.hoverMesh = new THREE.Mesh(hg, new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.42, depthWrite: false }));
    this.hoverMesh.position.y = 0.18;
    this.hoverMesh.visible = false;
    this.scene.add(this.hoverMesh);

    // 资源池
    this.textures = {};
    this.models = {};          // name -> THREE.Group (for vehicles)
    this.modelParts = {};      // name -> [{ geometry, materialName, baseMaterial }] (for InstancedMesh!)
    this.annoMatLib = {};
    this.abandonedMat = new THREE.MeshStandardMaterial({ color: 0x454a52, roughness: 0.96, metalness: 0.04 });

    this.vehMeshes = new Map();
    this.brakeGeo = new THREE.BoxGeometry(0.08, 0.11, 0.36);
    this.brakeMat = new THREE.MeshBasicMaterial({ color: 0xff1e42 });
    this.headGeo = new THREE.BoxGeometry(0.08, 0.09, 0.34);
    this.headMat = new THREE.MeshBasicMaterial({ color: 0xfff5cc });

    // 射线与键盘平移
    this.raycaster = new THREE.Raycaster();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.keys = {};
    window.addEventListener('keydown', e => { this.keys[e.code] = true; });
    window.addEventListener('keyup', e => { this.keys[e.code] = false; });
    window.addEventListener('resize', () => this.onResize());
  }

  setAtmosphere(mode) {
    this.atmosphere = (mode === 'sunset' || mode === 'night') ? mode : 'day';
    const isSunset = this.atmosphere === 'sunset';
    const isNight = this.atmosphere === 'night';

    this.sharedUniforms.uSunset.value = isSunset ? 1.0 : 0.0;
    this.sharedUniforms.uNight.value = isNight ? 1.0 : 0.0;

    if (isNight) {
      this.scene.background.setHex(0x0b1528);
      this.scene.fog.color.setHex(0x0b1528);
      this.scene.fog.density = 0.0026;
      this.scene.environmentIntensity = 0.12;
      this.sun.color.setHex(0x6d99e0);
      this.sun.intensity = 0.45;
      this.sunOffset.set(-68, 66, -48);
      this.hemi.color.setHex(0x28406b);
      this.hemi.groundColor.setHex(0x0e1320);
      this.hemi.intensity = 0.28;
      this.renderer.toneMappingExposure = 1.15;

      this.skyMat.uniforms.uZenithColor.value.setHex(0x040814);
      this.skyMat.uniforms.uHorizonColor.value.setHex(0x112240);
      this.skyMat.uniforms.uSunColor.value.setHex(0x9ec5ff);
      this.skyMat.uniforms.uNightFactor.value = 1.0;
      this.skyMat.uniforms.uSunsetFactor.value = 0.0;

      this.sharedUniforms.uSkyTint.value.setHex(0x243b66);
      this.lampOrbMat.color.setHex(0xffd27d);
      if (this.bloomPass) { this.bloomPass.strength = 0.36; this.bloomPass.threshold = 0.72; }
    } else if (isSunset) {
      this.scene.background.setHex(0xdf8c60);
      this.scene.fog.color.setHex(0xd4825b);
      this.scene.fog.density = 0.0022;
      this.scene.environmentIntensity = 0.36;
      this.sun.color.setHex(0xff9444);
      this.sun.intensity = 2.55;
      this.sunOffset.set(96, 28, 52);
      this.hemi.color.setHex(0xffb882);
      this.hemi.groundColor.setHex(0x3a2e42);
      this.hemi.intensity = 0.48;
      this.renderer.toneMappingExposure = 1.08;

      this.skyMat.uniforms.uZenithColor.value.setHex(0x2d3f73);
      this.skyMat.uniforms.uHorizonColor.value.setHex(0xf4945e);
      this.skyMat.uniforms.uSunColor.value.setHex(0xffbe72);
      this.skyMat.uniforms.uNightFactor.value = 0.0;
      this.skyMat.uniforms.uSunsetFactor.value = 1.0;

      this.sharedUniforms.uSkyTint.value.setHex(0xffb480);
      this.lampOrbMat.color.setHex(0xffc966);
      if (this.bloomPass) { this.bloomPass.strength = 0.28; this.bloomPass.threshold = 0.84; }
    } else {
      this.scene.background.setHex(0x9bc4e2);
      this.scene.fog.color.setHex(0xbcd6e6);
      this.scene.fog.density = 0.00175;
      this.scene.environmentIntensity = 0.50;
      this.sun.color.setHex(0xfff0d4);
      this.sun.intensity = 2.35;
      this.sunOffset.set(78, 56, 48);
      this.hemi.color.setHex(0xcbe2f8);
      this.hemi.groundColor.setHex(0x564c3d);
      this.hemi.intensity = 0.65;
      this.renderer.toneMappingExposure = 1.05;

      this.skyMat.uniforms.uZenithColor.value.setHex(0x2f68a6);
      this.skyMat.uniforms.uHorizonColor.value.setHex(0xc6dff0);
      this.skyMat.uniforms.uSunColor.value.setHex(0xfff4d8);
      this.skyMat.uniforms.uNightFactor.value = 0.0;
      this.skyMat.uniforms.uSunsetFactor.value = 0.0;

      this.sharedUniforms.uSkyTint.value.setHex(0xc6dff0);
      this.lampOrbMat.color.setHex(0xd8d3c8);
      if (this.bloomPass) { this.bloomPass.strength = 0.16; this.bloomPass.threshold = 0.94; }
    }

    // 同步切换照片级立面窗格的黄昏/夜景暖光强度
    const emInt = isNight ? 1.45 : isSunset ? 0.55 : 0.0;
    if (this.annoMatLib.AnnoHaussmann) this.annoMatLib.AnnoHaussmann.emissiveIntensity = emInt;
    if (this.annoMatLib.AnnoBrickFac) this.annoMatLib.AnnoBrickFac.emissiveIntensity = emInt;

    const sunDir = this.sunOffset.clone().normalize();
    this.sharedUniforms.uSunDir.value.copy(sunDir);
    this.skyMat.uniforms.uSunDir.value.copy(sunDir);

    if (this.waterMat) {
      this.waterMat.uniforms.uSunDir.value.copy(sunDir);
      this.waterMat.uniforms.uSunColor.value.copy(this.sun.color);
      this.waterMat.uniforms.uSkyColor.value.copy(this.skyMat.uniforms.uHorizonColor.value);
      this.waterMat.uniforms.uFogColor.value.copy(this.scene.fog.color);
      this.waterMat.uniforms.uFogDensity.value = this.scene.fog.density;
      this.waterMat.uniforms.uDeepColor.value.setHex(isNight ? 0x051529 : isSunset ? 0x1a3554 : 0x0d455e);
      this.waterMat.uniforms.uShallowColor.value.setHex(isNight ? 0x0e2a4a : isSunset ? 0x3b5875 : 0x26798e);
    }
  }

  _makeFallbackTexture(hex) {
    const c = document.createElement('canvas');
    c.width = 16; c.height = 16;
    const ctx = c.getContext('2d');
    ctx.fillStyle = hex;
    ctx.fillRect(0, 0, 16, 16);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    return t;
  }

  _loadImageTexture(src, isLinear = false, fallbackHex = '#64748b', onTick = null) {
    // 创建持久化 THREE.Texture：即使慢网超时先进入场景，图片下载完成后也会自动原地热更新！
    const c = document.createElement('canvas');
    c.width = 16; c.height = 16;
    const ctx = c.getContext('2d');
    ctx.fillStyle = fallbackHex;
    ctx.fillRect(0, 0, 16, 16);

    const tex = new THREE.Texture(c);
    tex.colorSpace = isLinear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    tex.flipY = true;
    tex.needsUpdate = true;

    return new Promise((resolve) => {
      let resolved = false;
      let attempts = 0;
      const finish = () => {
        if (!resolved) {
          resolved = true;
          if (onTick) onTick();
          resolve(tex);
        }
      };
      // 宽松 25 秒上限防慢网误判，超时仅放行进入画面、绝不丢弃后续到达的真实贴图！
      const timer = setTimeout(finish, 25000);

      const startLoad = () => {
        attempts++;
        const img = new Image();
        img.decoding = 'async';
        if (!src.startsWith('data:')) img.crossOrigin = 'anonymous';
        img.onload = () => {
          clearTimeout(timer);
          tex.image = img;
          tex.needsUpdate = true;
          finish();
        };
        img.onerror = () => {
          if (attempts < 3 && !src.startsWith('data:')) {
            setTimeout(startLoad, 600 * attempts);
          } else {
            clearTimeout(timer);
            finish();
          }
        };
        img.src = attempts > 1 && !src.startsWith('data:') ? `${src}?r=${attempts}` : src;
      };
      startLoad();
    });
  }

  _buildAnnoMaterialLibrary() {
    const T = this.textures;
    const makeMasonry = (opts) => applyAnnoMasonryShader(new THREE.MeshStandardMaterial(opts));

    this.annoMatLib = {
      AnnoHaussmann: makeMasonry({
        color: 0xffffff,
        map: T.photo_haussmann_albedo,
        normalMap: T.photo_haussmann_normal,
        normalScale: new THREE.Vector2(1.45, 1.45),
        roughnessMap: T.photo_haussmann_rough,
        roughness: 1.0,
        metalness: 0.12,
        emissive: new THREE.Color(0xffb85c),
        emissiveMap: T.photo_haussmann_emissive,
        emissiveIntensity: 0.0,
        envMapIntensity: 1.15
      }),
      AnnoBrickFac: makeMasonry({
        color: 0xffffff,
        map: T.photo_brick_fac_albedo,
        normalMap: T.photo_brick_fac_normal,
        normalScale: new THREE.Vector2(1.55, 1.55),
        roughnessMap: T.photo_brick_fac_rough,
        roughness: 1.0,
        metalness: 0.10,
        emissive: new THREE.Color(0xffae4a),
        emissiveMap: T.photo_brick_fac_emissive,
        emissiveIntensity: 0.0,
        envMapIntensity: 1.05
      }),
      AnnoStone: makeMasonry({
        color: 0xf4eee4,
        map: T.pbr_stone_albedo,
        normalMap: T.pbr_stone_normal,
        normalScale: new THREE.Vector2(1.25, 1.25),
        roughness: 0.78,
        metalness: 0.03
      }),
      AnnoStoneTrim: makeMasonry({
        color: 0xfaf5eb,
        map: T.pbr_stone_albedo,
        normalMap: T.pbr_stone_normal,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.72,
        metalness: 0.04
      }),
      AnnoBrick: makeMasonry({
        color: 0xebd7cc,
        map: T.pbr_brick_albedo,
        normalMap: T.pbr_brick_normal,
        normalScale: new THREE.Vector2(1.45, 1.45),
        roughness: 0.86,
        metalness: 0.02
      }),
      AnnoPlaster: makeMasonry({
        color: 0xeadfce,
        normalMap: T.pbr_stone_normal,
        normalScale: new THREE.Vector2(0.35, 0.35),
        roughness: 0.82,
        metalness: 0.02
      }),
      AnnoPlasterWarm: makeMasonry({
        color: 0xe2c39e,
        normalMap: T.pbr_stone_normal,
        normalScale: new THREE.Vector2(0.35, 0.35),
        roughness: 0.82,
        metalness: 0.02
      }),
      AnnoRoofTerra: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: T.photo_terra_albedo,
        normalMap: T.photo_terra_normal,
        normalScale: new THREE.Vector2(1.85, 1.85),
        roughness: 0.78,
        metalness: 0.05
      }),
      AnnoRoofSlate: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: T.photo_slate_albedo,
        normalMap: T.photo_slate_normal,
        normalScale: new THREE.Vector2(1.75, 1.75),
        roughness: 0.62,
        metalness: 0.18
      }),
      AnnoRoofCopper: new THREE.MeshStandardMaterial({
        color: 0x4a8979,
        normalMap: T.photo_slate_normal,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughness: 0.38,
        metalness: 0.56,
        envMapIntensity: 1.35
      }),
      AnnoGlass: createAnnoGlassMaterial(this.sharedUniforms),
      AnnoIron: new THREE.MeshStandardMaterial({
        color: 0x252b33,
        roughness: 0.36,
        metalness: 0.78,
        envMapIntensity: 1.15
      }),
      AnnoCobble: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: T.photo_cobble_albedo,
        normalMap: T.photo_cobble_normal,
        normalScale: new THREE.Vector2(1.6, 1.6),
        roughness: 0.88,
        metalness: 0.03
      }),
      AnnoWood: new THREE.MeshStandardMaterial({
        color: 0x62432c,
        normalMap: T.pbr_brick_normal,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughness: 0.84,
        metalness: 0.03
      }),
      AnnoAwning: new THREE.MeshStandardMaterial({
        color: 0x942f2d,
        roughness: 0.86,
        metalness: 0.02
      }),
      AnnoFoliage: new THREE.MeshStandardMaterial({
        color: 0x4b6e34,
        normalMap: T.grass_normal,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughness: 0.86,
        metalness: 0.02
      }),
      AnnoFoliageLt: new THREE.MeshStandardMaterial({
        color: 0x67853b,
        normalMap: T.grass_normal,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughness: 0.84,
        metalness: 0.02
      }),
      AnnoWater: new THREE.MeshStandardMaterial({
        color: 0x287b99,
        roughness: 0.08,
        metalness: 0.35,
        envMapIntensity: 1.4
      }),
      AnnoGold: new THREE.MeshStandardMaterial({
        color: 0xe6ba52,
        roughness: 0.24,
        metalness: 0.88,
        envMapIntensity: 1.45
      })
    };
  }

  async loadAssets(onProgress) {
    const gltfLoader = new GLTFLoader();

    // 全部采用轻量化 512px JPEG（总下载体积骤降 3.4 倍，跨国 CDN 极速完整加载！）
    const texSpecs = [
      ['grass', 'jpg', false], ['grass_normal', 'jpg', true],
      ['pbr_brick_albedo', 'jpg', false], ['pbr_brick_normal', 'jpg', true],
      ['pbr_stone_albedo', 'jpg', false], ['pbr_stone_normal', 'jpg', true],
      ['photo_haussmann_albedo', 'jpg', false], ['photo_haussmann_normal', 'jpg', true],
      ['photo_haussmann_rough', 'jpg', true], ['photo_haussmann_emissive', 'jpg', false],
      ['photo_brick_fac_albedo', 'jpg', false], ['photo_brick_fac_normal', 'jpg', true],
      ['photo_brick_fac_rough', 'jpg', true], ['photo_brick_fac_emissive', 'jpg', false],
      ['photo_terra_albedo', 'jpg', false], ['photo_terra_normal', 'jpg', true],
      ['photo_slate_albedo', 'jpg', false], ['photo_slate_normal', 'jpg', true],
      ['photo_cobble_albedo', 'jpg', false], ['photo_cobble_normal', 'jpg', true],
      ['road_2lane', 'jpg', false], ['road_4lane', 'jpg', false], ['road_6lane', 'jpg', false],
      ['road_highway', 'jpg', false], ['road_intersection', 'jpg', false], ['road_roundabout', 'jpg', false]
    ];

    const archModels = [
      'anno_r1_a', 'anno_r1_b', 'anno_r2_a', 'anno_r2_b',
      'anno_c1_a', 'anno_c2_a', 'anno_c2_b',
      'anno_i1_a', 'anno_i1_b',
      'power_plant', 'depot_trash', 'depot_death', 'depot_bus', 'park',
      'anno_tree_oak', 'anno_tree_linden'
    ];
    const vehModels = ['car_sedan', 'truck_freight', 'bus_transit', 'truck_garbage', 'car_hearse'];

    const totalAssets = texSpecs.length + archModels.length + vehModels.length;
    let loadedCount = 0;
    const tickProgress = () => {
      loadedCount++;
      if (onProgress) onProgress(`正在加载照片级 PBR 贴图与 3D 模型 (${loadedCount} / ${totalAssets})...`);
    };
    if (onProgress) onProgress(`正在连接 CDN 加载 ${totalAssets} 项照片级 3D 资产...`);

    await Promise.all(texSpecs.map(async ([name, ext, isLin]) => {
      const src = (window.__EMBEDDED_TEXTURES__ && window.__EMBEDDED_TEXTURES__[name]) || `./textures/${name}.${ext}`;
      this.textures[name] = await this._loadImageTexture(src, isLin, isLin ? '#8080ff' : '#585a5e', tickProgress);
    }));

    this.textures.grass.repeat.set(32, 32);
    this.textures.grass_normal.repeat.set(32, 32);
    this._buildAnnoMaterialLibrary();

    const loadOneGLB = async (name) => {
      let gltf;
      if (window.__EMBEDDED_MODELS__ && window.__EMBEDDED_MODELS__[name]) {
        const binStr = atob(window.__EMBEDDED_MODELS__[name]);
        const bytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
        gltf = await gltfLoader.parseAsync(bytes.buffer, '');
      } else {
        gltf = await gltfLoader.loadAsync(`./models/${name}.glb`);
      }
      tickProgress();
      return gltf;
    };

    await Promise.all([
      ...archModels.map(async name => {
        try {
          const gltf = await loadOneGLB(name);
          const parts = [];
          gltf.scene.updateMatrixWorld(true);
          gltf.scene.traverse(obj => {
            if (obj.isMesh) {
              const geo = obj.geometry.clone();
              geo.applyMatrix4(obj.matrixWorld);
              const mName = (obj.material && obj.material.name) || obj.name || '';
              const pbrMat = this.annoMatLib[mName] || obj.material;
              parts.push({ geometry: geo, material: pbrMat, matName: mName });
            }
          });
          this.modelParts[name] = parts;
        } catch (err) {
          console.warn('Model load fallback:', name, err);
          this.modelParts[name] = [];
        }
      }),
      ...vehModels.map(async name => {
        try {
          const gltf = await loadOneGLB(name);
          const root = gltf.scene;
          root.traverse(obj => {
            if (obj.isMesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
              if (obj.material && obj.material.isMeshStandardMaterial) {
                obj.material.envMapIntensity = 1.2;
              }
            }
          });
          this.models[name] = root;
        } catch (err) {
          const g = new THREE.Group();
          const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.3), new THREE.MeshStandardMaterial({ color: 0x94a3b8 }));
          g.add(box);
          this.models[name] = g;
        }
      })
    ]);

    this._initBaseWorld();
    this.setAtmosphere(this.atmosphere);
  }

  // 多材质 Blender 精雕模型 InstancedMesh 合批渲染核心方法（零重复开销，60FPS！）
  _addInstancedGLB(modelKey, items, targetGroup, forceMat = null) {
    const parts = this.modelParts[modelKey];
    if (!parts || !parts.length || !items.length) return;
    const dummy = new THREE.Object3D();

    for (const part of parts) {
      const mat = forceMat || part.material;
      const inst = new THREE.InstancedMesh(part.geometry, mat, items.length);
      inst.castShadow = (part.matName !== 'AnnoCobble' && part.matName !== 'AnnoWater');
      inst.receiveShadow = true;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(0, it.rotY || 0, 0);
        dummy.scale.set(it.sx ?? it.s ?? 1, it.sy ?? it.s ?? 1, it.sz ?? it.s ?? 1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      targetGroup.add(inst);
    }
  }

  _initBaseWorld() {
    this.terrainGroup.clear();
    const worldW = MAP_W * TILE, worldH = MAP_H * TILE;

    // 1. 120×120 真实雕刻起伏地形 + 512px 草地法线 + 纪元三地貌着色器
    const groundGeo = new THREE.PlaneGeometry(worldW, worldH, MAP_W, MAP_H);
    groundGeo.rotateX(-Math.PI / 2);
    const pos = groundGeo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cGrass = new THREE.Color(0xffffff);
    const cSand = new THREE.Color(0xcab998);
    const cHill = new THREE.Color(0x9ca886);
    const cPeak = new THREE.Color(0xa6a39a);
    const cTmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i) + worldW / 2;
      const vz = pos.getZ(i) + worldH / 2;
      const gx = Math.max(0, Math.min(MAP_W - 1, Math.floor(vx / TILE)));
      const gy = Math.max(0, Math.min(MAP_H - 1, Math.floor(vz / TILE)));

      let eSum = 0, cnt = 0, nearWater = false;
      for (let dy = -1; dy <= 0; dy++) {
        for (let dx = -1; dx <= 0; dx++) {
          const sx = Math.max(0, Math.min(MAP_W - 1, gx + dx));
          const sy = Math.max(0, Math.min(MAP_H - 1, gy + dy));
          const t = this.sim.grid[sy][sx];
          eSum += t.elev;
          if (t.terrain === 'water') nearWater = true;
          cnt++;
        }
      }
      const elev = eSum / cnt;
      let wy = 0;
      if (elev < -0.1) wy = elev * 1.25;
      else if (elev > 0.2) wy = elev * 1.42;
      pos.setY(i, wy);

      if (wy < -0.08 || (nearWater && wy < 0.08)) cTmp.copy(cSand);
      else if (wy > 3.6) cTmp.copy(cHill).lerp(cPeak, Math.min(1, (wy - 3.6) / 3.2));
      else if (wy > 0.3) cTmp.copy(cGrass).lerp(cHill, Math.min(1, wy / 3.2));
      else cTmp.copy(cGrass);

      colors[i * 3] = cTmp.r;
      colors[i * 3 + 1] = cTmp.g;
      colors[i * 3 + 2] = cTmp.b;
    }
    groundGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    groundGeo.computeVertexNormals();

    const groundMat = createRealisticTerrainMaterial(this.textures.grass, this.textures.grass_normal);
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.position.set(worldW / 2, 0, worldH / 2);
    ground.receiveShadow = true;
    this.terrainGroup.add(ground);

    // 2. 整片连续 GLSL 物理菲涅尔河流
    const waterGeo = new THREE.PlaneGeometry(worldW, worldH, 96, 96);
    waterGeo.rotateX(-Math.PI / 2);
    this.waterMat = createWaterMaterial();
    const waterMesh = new THREE.Mesh(waterGeo, this.waterMat);
    waterMesh.position.set(worldW / 2, -0.22, worldH / 2);
    this.terrainGroup.add(waterMesh);

    this.zoneGroup = new THREE.Group();
    this.terrainGroup.add(this.zoneGroup);

    this.rebuildTrees();
  }

  rebuildTrees() {
    this.treeGroup.clear();
    const oakItems = [];
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const t = this.sim.grid[y][x];
        if (t.hasTree && !t.roadType && !this.sim.buildingMap.has(`${x},${y}`)) {
          const r1 = seededRand(x, y, 31);
          const r2 = seededRand(x, y, 32);
          const r3 = seededRand(x, y, 33);
          const ox = (r1 - 0.5) * 0.8;
          const oz = (r2 - 0.5) * 0.8;
          const sc = (0.95 + r3 * 0.55) * TILE;
          const baseY = t.elev > 0.2 ? t.elev * 1.32 : 0.0;
          oakItems.push({
            x: (x + 0.5) * TILE + ox,
            y: baseY,
            z: (y + 0.5) * TILE + oz,
            rotY: r1 * Math.PI * 2,
            sx: sc, sy: sc * (0.9 + r2 * 0.25), sz: sc
          });
        }
      }
    }
    // 使用真实精雕阔叶橡树（告别圆锥体树！）
    this._addInstancedGLB('anno_tree_oak', oakItems, this.treeGroup);
    this.sim.dirtyTrees = false;
  }

  rebuildZones() {
    this.zoneGroup.clear();
    const zGeo = new THREE.PlaneGeometry(TILE * 0.92, TILE * 0.92);
    zGeo.rotateX(-Math.PI / 2);
    const mats = {
      R: new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.30 }),
      C: new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.30 }),
      I: new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.30 })
    };
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const t = this.sim.grid[y][x];
        if (t.zone && !this.sim.buildingMap.has(`${x},${y}`)) {
          const m = new THREE.Mesh(zGeo, mats[t.zone]);
          m.position.set((x + 0.5) * TILE, 0.04, (y + 0.5) * TILE);
          this.zoneGroup.add(m);
        }
      }
    }
    this.sim.dirtyTerrain = false;
  }

  rebuildRoads() {
    this.roadGroup.clear();
    const groups = {
      road2_H: [], road2_V: [],
      road4_H: [], road4_V: [],
      road6_H: [], road6_V: [],
      highway_H: [], highway_V: [],
      inter: [],
      roundabout: []
    };
    const bridgePillars = [];
    const lampPosts = [];
    const boulevardTrees = [];

    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const t = this.sim.grid[y][x];
        if (!t.roadType) continue;
        const h = this.sim.isRoad(x - 1, y) || this.sim.isRoad(x + 1, y);
        const v = this.sim.isRoad(x, y - 1) || this.sim.isRoad(x, y + 1);
        const py = t.isBridge ? 0.42 : (t.roadType === 'highway' ? 0.14 : 0.05);
        if (t.isBridge) bridgePillars.push({ x, y, isV: v && !h });

        if (t.isRoundabout) {
          groups.roundabout.push({ x, y, py: py + 0.02 });
        } else if (h && v && t.roadType !== 'highway') {
          groups.inter.push({ x, y, py });
        } else {
          const key = `${t.roadType}_${v && !h ? 'V' : 'H'}`;
          if (groups[key]) groups[key].push({ x, y, py });
          // 主干道与跨河石桥：欧式复古路灯 + 林荫行道树！
          if ((t.lanes >= 2 || t.isBridge) && ((x + y) % 4 === 0)) {
            lampPosts.push({ x, y, py, isV: v && !h });
          } else if (!t.isBridge && t.roadType !== 'highway' && t.lanes >= 2 && ((x + y) % 4 === 2)) {
            const off = TILE * 0.44;
            const isV = v && !h;
            boulevardTrees.push({
              x: (x + 0.5) * TILE + (isV ? -off : 0),
              y: py + 0.06,
              z: (y + 0.5) * TILE + (isV ? 0 : -off),
              rotY: ((x * 13 + y * 29) % 10) * 0.6,
              s: TILE * 0.68
            });
          }
        }
      }
    }

    const rGeo = new THREE.BoxGeometry(TILE + 0.02, 0.11, TILE + 0.02);
    const dummy = new THREE.Object3D();
    const texMap = {
      road2: this.textures.road_2lane,
      road4: this.textures.road_4lane,
      road6: this.textures.road_6lane,
      highway: this.textures.road_highway,
      inter: this.textures.road_intersection,
      roundabout: this.textures.road_roundabout
    };

    for (const [k, list] of Object.entries(groups)) {
      if (!list.length) continue;
      const base = (k === 'inter' || k === 'roundabout') ? k : k.split('_')[0];
      const isV = k.endsWith('_V');
      const mat = enhanceRoadMaterial(new THREE.MeshStandardMaterial({ map: texMap[base] }), this.sharedUniforms);
      const inst = new THREE.InstancedMesh(rGeo, mat, list.length);
      inst.receiveShadow = true;
      list.forEach((p, i) => {
        dummy.position.set((p.x + 0.5) * TILE, p.py, (p.y + 0.5) * TILE);
        dummy.rotation.set(0, isV ? Math.PI / 2 : 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      });
      this.roadGroup.add(inst);
    }

    // 欧式大道林荫椴树
    if (boulevardTrees.length) {
      this._addInstancedGLB('anno_tree_linden', boulevardTrees, this.roadGroup);
    }

    // 纪元风 3D 环岛中央石砌喷泉/方尖碑广场！
    if (groups.roundabout.length) {
      const curbGeo = new THREE.CylinderGeometry(0.48, 0.54, 0.22, 16);
      const bushGeo = new THREE.CylinderGeometry(0.38, 0.44, 0.14, 14);
      const obeliskGeo = new THREE.ConeGeometry(0.14, 0.92, 4);
      const finialGeo = new THREE.SphereGeometry(0.08, 8, 8);

      const curbInst = new THREE.InstancedMesh(curbGeo, this.annoMatLib.AnnoStoneTrim, groups.roundabout.length);
      const bushInst = new THREE.InstancedMesh(bushGeo, this.annoMatLib.AnnoFoliage, groups.roundabout.length);
      const obeliskInst = new THREE.InstancedMesh(obeliskGeo, this.annoMatLib.AnnoStone, groups.roundabout.length);
      const finialInst = new THREE.InstancedMesh(finialGeo, this.annoMatLib.AnnoGold, groups.roundabout.length);
      curbInst.castShadow = true; bushInst.castShadow = true; obeliskInst.castShadow = true;

      groups.roundabout.forEach((p, i) => {
        const wx = (p.x + 0.5) * TILE, wz = (p.y + 0.5) * TILE;
        dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
        dummy.position.set(wx, p.py + 0.14, wz); dummy.updateMatrix(); curbInst.setMatrixAt(i, dummy.matrix);
        dummy.position.set(wx, p.py + 0.27, wz); dummy.updateMatrix(); bushInst.setMatrixAt(i, dummy.matrix);
        dummy.position.set(wx, p.py + 0.72, wz); dummy.updateMatrix(); obeliskInst.setMatrixAt(i, dummy.matrix);
        dummy.position.set(wx, p.py + 1.22, wz); dummy.updateMatrix(); finialInst.setMatrixAt(i, dummy.matrix);
      });
      this.roadGroup.add(curbInst, bushInst, obeliskInst, finialInst);
    }

    // 铸铁欧式复古路灯
    if (lampPosts.length) {
      const poleGeo = new THREE.CylinderGeometry(0.025, 0.045, 1.4, 6);
      const orbGeo = new THREE.SphereGeometry(0.085, 6, 6);
      const poleInst = new THREE.InstancedMesh(poleGeo, this.annoMatLib.AnnoIron, lampPosts.length);
      const orbInst = new THREE.InstancedMesh(orbGeo, this.lampOrbMat, lampPosts.length);

      lampPosts.forEach((p, i) => {
        const off = TILE * 0.45;
        const wx = (p.x + 0.5) * TILE + (p.isV ? off : 0);
        const wz = (p.y + 0.5) * TILE + (p.isV ? 0 : off);
        dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
        dummy.position.set(wx, p.py + 0.72, wz); dummy.updateMatrix(); poleInst.setMatrixAt(i, dummy.matrix);
        dummy.position.set(wx, p.py + 1.44, wz); dummy.updateMatrix(); orbInst.setMatrixAt(i, dummy.matrix);
      });
      this.roadGroup.add(poleInst, orbInst);
    }

    // 欧式花岗岩石拱桥墩 + 铸铁护栏
    if (bridgePillars.length) {
      const pGeo = new THREE.BoxGeometry(0.68, 1.30, 0.68);
      const pInst = new THREE.InstancedMesh(pGeo, this.annoMatLib.AnnoStone, bridgePillars.length);
      const railGeo = new THREE.BoxGeometry(TILE + 0.02, 0.22, 0.12);
      const railInst = new THREE.InstancedMesh(railGeo, this.annoMatLib.AnnoStoneTrim, bridgePillars.length * 2);

      bridgePillars.forEach((p, i) => {
        const wx = (p.x + 0.5) * TILE, wz = (p.y + 0.5) * TILE;
        dummy.position.set(wx, -0.22, wz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        pInst.setMatrixAt(i, dummy.matrix);

        const off = TILE * 0.47;
        if (p.isV) {
          dummy.rotation.set(0, Math.PI / 2, 0);
          dummy.position.set(wx - off, 0.54, wz); dummy.updateMatrix(); railInst.setMatrixAt(i * 2, dummy.matrix);
          dummy.position.set(wx + off, 0.54, wz); dummy.updateMatrix(); railInst.setMatrixAt(i * 2 + 1, dummy.matrix);
        } else {
          dummy.rotation.set(0, 0, 0);
          dummy.position.set(wx, 0.54, wz - off); dummy.updateMatrix(); railInst.setMatrixAt(i * 2, dummy.matrix);
          dummy.position.set(wx, 0.54, wz + off); dummy.updateMatrix(); railInst.setMatrixAt(i * 2 + 1, dummy.matrix);
        }
      });
      this.roadGroup.add(pInst, railInst);
    }

    this.sim.dirtyRoads = false;
  }

  rebuildBuildings() {
    this.buildingGroup.clear();
    this.smokeSources = [];

    const normalBuckets = {};
    const abandonedBuckets = {};
    const pushItem = (map, key, item) => {
      if (!map[key]) map[key] = [];
      map[key].push(item);
    };

    for (const b of this.sim.buildings) {
      const r1 = seededRand(b.x, b.y, 1);
      const r2 = seededRand(b.x, b.y, 2);
      let modelKey = 'anno_r1_a';

      if (b.kind === 'R1') modelKey = r1 < 0.55 ? 'anno_r1_a' : 'anno_r1_b';
      else if (b.kind === 'R2') modelKey = r1 < 0.55 ? 'anno_r2_a' : 'anno_r2_b';
      else if (b.kind === 'C1') modelKey = 'anno_c1_a';
      else if (b.kind === 'C2') modelKey = r1 < 0.46 ? 'anno_c2_a' : 'anno_c2_b';
      else if (b.kind === 'I1') modelKey = r1 < 0.58 ? 'anno_i1_a' : 'anno_i1_b';
      else if (b.kind === 'S_POWER') modelKey = 'power_plant';
      else if (b.kind === 'S_TRASH') modelKey = 'depot_trash';
      else if (b.kind === 'S_DEATH') modelKey = 'depot_death';
      else if (b.kind === 'S_BUS') modelKey = 'depot_bus';
      else if (b.kind === 'P') modelKey = 'park';

      const cx = (b.x + 0.5) * TILE;
      const cz = (b.y + 0.5) * TILE;
      const rot = b.rotation || 0;
      // 自然的楼高微起伏（0.94~1.12），让天际线错落有致而非机械齐平
      const hVar = b.kind.startsWith('S_') || b.kind === 'P' ? 1.0 : (0.94 + r2 * 0.18);
      const item = { x: cx, y: 0.01, z: cz, rotY: rot, sx: TILE, sy: TILE * hVar, sz: TILE };

      if (b.state === 'abandoned') pushItem(abandonedBuckets, modelKey, item);
      else pushItem(normalBuckets, modelKey, item);

      if (b.state !== 'abandoned') {
        const cosR = Math.cos(rot), sinR = Math.sin(rot);
        if (b.kind === 'S_POWER') {
          this.smokeSources.push({ x: cx + (-0.18 * cosR + 0.18 * sinR) * TILE, y: 1.02 * TILE, z: cz + (0.18 * sinR + 0.18 * cosR) * TILE, scale: 1.25 });
          this.smokeSources.push({ x: cx + (0.20 * cosR + 0.18 * sinR) * TILE, y: 0.90 * TILE, z: cz + (-0.20 * sinR + 0.18 * cosR) * TILE, scale: 1.05 });
        } else if (b.kind === 'I1' && modelKey === 'anno_i1_a') {
          this.smokeSources.push({ x: cx + (0.32 * cosR - 0.28 * sinR) * TILE, y: 1.25 * TILE * hVar, z: cz + (-0.32 * sinR - 0.28 * cosR) * TILE, scale: 0.75 });
        }
      }
    }

    for (const [k, items] of Object.entries(normalBuckets)) {
      this._addInstancedGLB(k, items, this.buildingGroup, null);
    }
    for (const [k, items] of Object.entries(abandonedBuckets)) {
      this._addInstancedGLB(k, items, this.buildingGroup, this.abandonedMat);
    }

    this._rebuildSmokeMesh();
    this.sim.dirtyBuildings = false;
  }

  _rebuildSmokeMesh() {
    this.smokeGroup.clear();
    this.smokeInst = null;
    if (!this.smokeSources.length) return;
    const total = Math.min(180, this.smokeSources.length * 3);
    const geo = new THREE.IcosahedronGeometry(0.45, 1);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xeae6dc,
      transparent: true,
      opacity: 0.42,
      roughness: 1.0,
      depthWrite: false
    });
    this.smokeInst = new THREE.InstancedMesh(geo, mat, total);
    this.smokeGroup.add(this.smokeInst);
  }

  _updateSmoke(t) {
    if (!this.smokeInst || !this.smokeSources.length) return;
    const dummy = new THREE.Object3D();
    let idx = 0;
    const maxCount = this.smokeInst.count;
    for (let s = 0; s < this.smokeSources.length && idx < maxCount; s++) {
      const src = this.smokeSources[s];
      for (let k = 0; k < 3 && idx < maxCount; k++) {
        const phase = (t * 0.26 + k / 3 + s * 0.17) % 1.0;
        const rise = phase * 4.0 * src.scale;
        const driftX = Math.sin(t * 0.55 + s) * 0.35 + phase * 1.5;
        const sc = (0.45 + phase * 1.35) * src.scale * (1.0 - Math.max(0, (phase - 0.72) / 0.28));
        dummy.position.set(src.x + driftX, src.y + rise, src.z + phase * 0.45);
        dummy.rotation.set(phase * 1.2, phase * 1.8, 0);
        dummy.scale.setScalar(Math.max(0.01, sc));
        dummy.updateMatrix();
        this.smokeInst.setMatrixAt(idx++, dummy.matrix);
      }
    }
    this.smokeInst.instanceMatrix.needsUpdate = true;
  }

  syncVehicles() {
    const alive = new Set();
    const headlightsOn = this.atmosphere !== 'day';

    for (const v of this.sim.vehicles) {
      alive.add(v.id);
      let g = this.vehMeshes.get(v.id);
      if (!g) {
        const proto = this.models[v.model] || this.models.car_sedan;
        g = new THREE.Group();
        const body = proto.clone(true);
        if (v.model === 'car_sedan') {
          body.traverse(o => {
            if (o.isMesh && (o.name === 'Chassis' || o.name === 'Cube')) {
              o.material = o.material.clone();
              o.material.color.setHex(v.color);
              o.material.roughness = 0.22;
              o.material.metalness = 0.48;
            }
          });
        }
        g.add(body);
        const brake = new THREE.Mesh(this.brakeGeo, this.brakeMat);
        brake.position.set(v.model === 'bus_transit' ? -0.38 : (v.isHeavy ? -0.32 : -0.22), 0.12, 0);
        brake.visible = false;
        brake.name = 'BrakeLight';
        g.add(brake);

        const head = new THREE.Mesh(this.headGeo, this.headMat);
        head.position.set(v.model === 'bus_transit' ? 0.38 : (v.isHeavy ? 0.32 : 0.22), 0.11, 0);
        head.visible = headlightsOn;
        head.name = 'HeadLight';
        g.add(head);

        g.scale.setScalar(TILE * (v.model === 'bus_transit' ? 0.96 : 0.92));
        this.vehicleGroup.add(g);
        this.vehMeshes.set(v.id, g);
      }

      const node = v.path[v.idx];
      if (!node) continue;
      const tile = this.sim.grid[node.y][node.x];
      const lanes = Math.max(1, tile.lanes || 1);
      const slot = 0.10 + ((lanes - 1 - v.lane + 0.5) / lanes) * 0.34;
      let gx = node.x + 0.5, gz = node.y + 0.5, rotY = 0;
      if (v.dir === 'E') { gx = node.x + v.progress; gz = node.y + 0.5 + slot; rotY = 0; }
      else if (v.dir === 'W') { gx = node.x + (1 - v.progress); gz = node.y + 0.5 - slot; rotY = Math.PI; }
      else if (v.dir === 'S') { gx = node.x + 0.5 - slot; gz = node.y + v.progress; rotY = -Math.PI / 2; }
      else if (v.dir === 'N') { gx = node.x + 0.5 + slot; gz = node.y + (1 - v.progress); rotY = Math.PI / 2; }

      const py = tile.isBridge ? 0.48 : (tile.roadType === 'highway' ? 0.21 : 0.11);
      g.position.set(gx * TILE, py, gz * TILE);
      g.rotation.y = rotY;
      const br = g.getObjectByName('BrakeLight');
      if (br) br.visible = v.stopped;
      const hd = g.getObjectByName('HeadLight');
      if (hd) hd.visible = headlightsOn;
    }

    for (const [id, mesh] of this.vehMeshes.entries()) {
      if (!alive.has(id)) {
        this.vehicleGroup.remove(mesh);
        this.vehMeshes.delete(id);
      }
    }
  }

  syncHeatmap() {
    this.heatGroup.clear();
    if (!this.showHeatmap) return;
    const hGeo = new THREE.PlaneGeometry(TILE * 0.96, TILE * 0.96);
    hGeo.rotateX(-Math.PI / 2);
    const matRed = new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.58, depthWrite: false });
    const matAmb = new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.45, depthWrite: false });
    const matGrn = new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.22, depthWrite: false });

    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const t = this.sim.grid[y][x];
        if (!t.roadType) continue;
        const m = new THREE.Mesh(hGeo, t.jammedCount >= 2 ? matRed : t.vehCount >= 2 ? matAmb : matGrn);
        m.position.set((x + 0.5) * TILE, t.isBridge ? 0.50 : 0.19, (y + 0.5) * TILE);
        this.heatGroup.add(m);
      }
    }
  }

  flyToTile(tx, ty, height = 22) {
    const wx = (tx + 0.5) * TILE, wz = (ty + 0.5) * TILE;
    this.controls.target.set(wx, 0, wz);
    this.camera.position.set(wx + height * 0.65, height, wz + height * 1.05);
  }

  getCameraFocusTile() {
    return {
      tx: Math.max(0, Math.min(MAP_W - 1, Math.floor(this.controls.target.x / TILE))),
      ty: Math.max(0, Math.min(MAP_H - 1, Math.floor(this.controls.target.z / TILE)))
    };
  }

  pickTile(clientX, clientY) {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - r.left) / r.width) * 2 - 1,
      -((clientY - r.top) / r.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.groundPlane, hit)) return null;
    const tx = Math.floor(hit.x / TILE);
    const ty = Math.floor(hit.z / TILE);
    if (!this.sim.inBounds(tx, ty)) return null;
    return { tx, ty, wx: hit.x, wz: hit.z };
  }

  setControlMode(isInspect) {
    if (isInspect) {
      this.controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.ROTATE,
        RIGHT: THREE.MOUSE.PAN
      };
    } else {
      this.controls.mouseButtons = {
        LEFT: null,
        MIDDLE: THREE.MOUSE.PAN,
        RIGHT: THREE.MOUSE.ROTATE
      };
    }
  }

  updateCameraKeyboard(dt) {
    const speed = (34 + this.camera.position.y * 0.72) * dt;
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    forward.y = 0; forward.normalize();
    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
    const delta = new THREE.Vector3();
    if (this.keys.KeyW || this.keys.ArrowUp) delta.add(forward);
    if (this.keys.KeyS || this.keys.ArrowDown) delta.sub(forward);
    if (this.keys.KeyD || this.keys.ArrowRight) delta.add(right);
    if (this.keys.KeyA || this.keys.ArrowLeft) delta.sub(right);
    if (delta.lengthSq() > 0) {
      delta.normalize().multiplyScalar(speed);
      this.camera.position.add(delta);
      this.controls.target.add(delta);
    }

    // Q / E 键平滑 360° 水平旋转视角（笔记本触控板也能丝滑转镜头！）
    let yaw = 0;
    if (this.keys.KeyQ) yaw += 1.45 * dt;
    if (this.keys.KeyE) yaw -= 1.45 * dt;
    if (yaw !== 0) {
      const offset = this.camera.position.clone().sub(this.controls.target);
      offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      this.camera.position.copy(this.controls.target).add(offset);
    }
  }

  syncAiMayor(mayor, dt) {
    if (!mayor || !mayor.enabled) {
      this.mayorBeam.visible = false;
      if (this._lastBpKey !== '') { this.blueprintGroup.clear(); this._lastBpKey = ''; }
      return;
    }

    const p = mayor.project;
    const bpKey = p ? `${p.id}_${mayor.phase}_${p.builtIdx}` : '';
    if (bpKey !== this._lastBpKey) {
      this._lastBpKey = bpKey;
      this.blueprintGroup.clear();
      if (p && p.tiles) {
        for (let i = 0; i < p.tiles.length; i++) {
          const t = p.tiles[i];
          const done = mayor.phase === 'building' && i < p.builtIdx;
          const m = new THREE.Mesh(this._bpGeo, done ? this._bpMatDone : this._bpMatPending);
          m.position.set((t.x + 0.5) * TILE, 0.25, (t.y + 0.5) * TILE);
          this.blueprintGroup.add(m);
        }
      }
    }

    if (mayor.cursor && mayor.cursor.active) {
      this.mayorBeam.visible = true;
      const tx = (mayor.cursor.x + 0.5) * TILE;
      const tz = (mayor.cursor.y + 0.5) * TILE;
      const alpha = Math.min(1, dt * 10);
      this.mayorBeam.position.x += (tx - this.mayorBeam.position.x) * alpha;
      this.mayorBeam.position.z += (tz - this.mayorBeam.position.z) * alpha;
      this.mayorBeam.rotation.y += dt * 1.8;
    } else {
      this.mayorBeam.visible = false;
    }
  }

  render(dt, mayor = null) {
    this.elapsed += dt;
    this.sharedUniforms.uTime.value = this.elapsed;
    this.skyMat.uniforms.uTime.value = this.elapsed;
    if (this.waterMat) this.waterMat.uniforms.uTime.value = this.elapsed;

    if (this.sim.dirtyRoads) this.rebuildRoads();
    if (this.sim.dirtyBuildings) this.rebuildBuildings();
    if (this.sim.dirtyTerrain) this.rebuildZones();
    if (this.sim.dirtyTrees) this.rebuildTrees();

    this._updateSmoke(this.elapsed);
    this.syncVehicles();
    if (this.showHeatmap) this.syncHeatmap();
    this.syncAiMayor(mayor, dt);
    this.updateCameraKeyboard(dt);
    this.controls.update();

    this.skyDome.position.copy(this.camera.position);
    // 相机跟随 4096×4096 锐利阴影视锥（按 2 格对齐防止阴影闪烁！）
    const stx = Math.round(this.controls.target.x / 2) * 2;
    const stz = Math.round(this.controls.target.z / 2) * 2;
    this.sun.target.position.set(stx, 0, stz);
    this.sun.position.set(stx + this.sunOffset.x, this.sunOffset.y, stz + this.sunOffset.z);

    if (this.usePostFX && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  onResize() {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth || 1280);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight || 720);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) this.composer.setSize(w, h);
    if (this.gtaoPass) this.gtaoPass.setSize(w, h);
    if (this.bloomPass) this.bloomPass.setSize(w, h);
  }
}
