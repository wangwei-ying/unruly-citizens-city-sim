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
    this.showUtilities = false;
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
    this.cableGroup = new THREE.Group();
    this.transitGroup = new THREE.Group();
    this.trainGroup = new THREE.Group();
    this.metroTrainGroup = new THREE.Group();
    this.pedGroup = new THREE.Group();
    this.smokeGroup = new THREE.Group();
    this.vehicleGroup = new THREE.Group();
    this.heatGroup = new THREE.Group();
    this.utilityGroup = new THREE.Group();
    this.blueprintGroup = new THREE.Group();
    this.scene.add(
      this.terrainGroup, this.treeGroup, this.roadGroup,
      this.buildingGroup, this.cableGroup, this.transitGroup, this.trainGroup,
      this.metroTrainGroup, this.pedGroup, this.smokeGroup, this.vehicleGroup,
      this.heatGroup, this.utilityGroup, this.blueprintGroup
    );
    this._powerCableMat = new THREE.LineBasicMaterial({ color: 0x222933, transparent: true, opacity: 0.85 });
    this.tlMatEW = new THREE.MeshBasicMaterial({ color: 0x22c55e });
    this.tlMatNS = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    this.trainMeshes = new Map();
    this.metroMeshes = new Map();
    this._pedData = [];
    this._pedInst = null;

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
      ['road_highway', 'jpg', false], ['road_overpass', 'jpg', false], ['road_ped', 'jpg', false],
      ['road_intersection', 'jpg', false], ['road_t', 'jpg', false], ['road_corner', 'jpg', false],
      ['road_roundabout', 'jpg', false], ['road_rail', 'jpg', false]
    ];

    const archModels = [
      'anno_r1_a', 'anno_r1_b', 'anno_r1_c', 'anno_r1_d',
      'anno_r2_a', 'anno_r2_b', 'anno_r2_c', 'anno_r2_d',
      'anno_c1_a', 'anno_c1_b',
      'anno_c2_a', 'anno_c2_b', 'anno_c2_c',
      'anno_i1_a', 'anno_i1_b', 'anno_i1_c',
      'power_plant', 'anno_water_pump', 'anno_pylon',
      'anno_hospital', 'anno_fire', 'anno_police', 'anno_school',
      'anno_train_station', 'anno_metro_station',
      'depot_trash', 'depot_death', 'depot_bus', 'park',
      'anno_tree_oak', 'anno_tree_linden'
    ];
    const vehModels = ['car_sedan', 'truck_freight', 'bus_transit', 'truck_garbage', 'car_hearse', 'train_loco', 'train_coach'];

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

  // 生成平滑贴地/斜坡沥青道路带（带准确 UV 与两侧路缘厚度，彻底告别悬空扁管！）
  _buildRoadRibbon(points, width, thickness, mat) {
    const n = points.length;
    if (n < 2) return null;
    const hw = width * 0.5;
    const pos = [];
    const uvs = [];
    const idx = [];
    let accLen = 0;

    for (let i = 0; i < n; i++) {
      const p = points[i];
      if (i > 0) accLen += p.distanceTo(points[i - 1]);
      const pPrev = points[Math.max(0, i - 1)];
      const pNext = points[Math.min(n - 1, i + 1)];
      const tan = new THREE.Vector3().subVectors(pNext, pPrev);
      tan.y = 0;
      if (tan.lengthSq() < 1e-6) tan.set(1, 0, 0);
      tan.normalize();
      const side = new THREE.Vector3(-tan.z, 0, tan.x);

      const lx = p.x - side.x * hw, lz = p.z - side.z * hw;
      const rx = p.x + side.x * hw, rz = p.z + side.z * hw;
      const topY = p.y;
      const botY = p.y - thickness;
      const u = accLen / TILE;

      // 4 vertices per ring: 0:topL, 1:topR, 2:botL, 3:botR
      pos.push(
        lx, topY, lz,
        rx, topY, rz,
        lx, botY, lz,
        rx, botY, rz
      );
      uvs.push(u, 0, u, 1, u, 0, u, 1);

      if (i < n - 1) {
        const b = i * 4;
        const nb = (i + 1) * 4;
        // Top surface
        idx.push(b, b + 1, nb + 1, b, nb + 1, nb);
        // Left side wall
        idx.push(b + 2, b, nb, b + 2, nb, nb + 2);
        // Right side wall
        idx.push(b + 1, b + 3, nb + 3, b + 1, nb + 3, nb + 1);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  rebuildRoads() {
    this.roadGroup.clear();
    const groups = {
      road_ped_H: [], road_ped_V: [],
      road2_H: [], road2_V: [],
      road4_H: [], road4_V: [],
      road6_H: [], road6_V: [],
      overpass_H: [], overpass_V: [],
      highway_H: [], highway_V: [],
      corner: [],
      tjunc: [],
      inter: [],
      roundabout: []
    };
    const bridgePillars = [];
    const overpassPillars = [];
    const overpassRamps = [];
    const interchanges = [];
    const interchangeSkip = new Set();
    const highwayGantries = [];
    const trafficLights = [];
    const tlPlaced = new Set();
    const sidewalkStrips = [];
    const lampPosts = [];
    const boulevardTrees = [];
    const pedWalkTiles = [];

    // 预扫描 3D 高速互通立交，标记其左右紧邻的 1 格高速引坡格由立交统一连续起坡渲染！
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        if (this.sim.grid[y][x].isInterchange) {
          interchangeSkip.add(`${x},${y}`);
          if (x > 0 && this.sim.grid[y][x - 1].roadType === 'highway') interchangeSkip.add(`${x - 1},${y}`);
          if (x < MAP_W - 1 && this.sim.grid[y][x + 1].roadType === 'highway') interchangeSkip.add(`${x + 1},${y}`);
        }
      }
    }

    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const t = this.sim.grid[y][x];
        if (!t.roadType) continue;
        const hasW = this.sim.isRoad(x - 1, y);
        const hasE = this.sim.isRoad(x + 1, y);
        const hasN = this.sim.isRoad(x, y - 1);
        const hasS = this.sim.isRoad(x, y + 1);
        const h = hasW || hasE;
        const v = hasN || hasS;
        const deg = (hasW ? 1 : 0) + (hasE ? 1 : 0) + (hasN ? 1 : 0) + (hasS ? 1 : 0);
        const isV = v && !h;
        const isOver = t.roadType === 'overpass';
        const py = t.isInterchange ? 1.08 : isOver ? 1.05 : t.isBridge ? 0.42 : (t.roadType === 'highway' ? 0.14 : 0.05);

        if (t.isInterchange) {
          interchanges.push({ x, y, py: 1.08 });
          // 高架桥正下方铺设地面 6 车道主干道，与城市南北大道严丝合缝连通！
          groups.road6_V.push({ x, y, py: 0.05 });
          continue;
        }
        // 高速立交左右紧邻的 1 格引坡由立交连续曲面承担，避免平地贴片与斜坡重叠
        if (interchangeSkip.has(`${x},${y}`)) continue;

        if (t.isBridge && !isOver) bridgePillars.push({ x, y, isV });

        if (t.isRoundabout) {
          groups.roundabout.push({ x, y, py: py + 0.02 });
          pedWalkTiles.push({ x, y, py, isV: false, isInter: true });
        } else if (isOver) {
          // 自动识别市区高架桥起止端头，生成平滑混凝土上下桥引坡（告别悬崖断层！）
          const prevOver = isV
            ? (y > 0 && this.sim.grid[y - 1][x].roadType === 'overpass')
            : (x > 0 && this.sim.grid[y][x - 1].roadType === 'overpass');
          const nextOver = isV
            ? (y < MAP_H - 1 && this.sim.grid[y + 1][x].roadType === 'overpass')
            : (x < MAP_W - 1 && this.sim.grid[y][x + 1].roadType === 'overpass');
          if (!prevOver && nextOver) {
            overpassRamps.push({ x, y, isV, dir: 1 }); // 从地面 0.05 上坡至高架 1.05
          } else if (prevOver && !nextOver) {
            overpassRamps.push({ x, y, isV, dir: -1 }); // 从高架 1.05 下坡至地面 0.05
          } else {
            groups[isV ? 'overpass_V' : 'overpass_H'].push({ x, y, py });
            overpassPillars.push({ x, y, isV });
          }
        } else if (h && v && t.roadType !== 'highway') {
          if (deg === 2) {
            // 90° L 形弯道（如 S 形滨河大道拐弯）：使用圆弧弯道贴图，绝不放红绿灯、绝不画斑马线！
            let rot = 0;
            if (hasE && hasS) rot = 0;
            else if (hasN && hasE) rot = Math.PI / 2;
            else if (hasW && hasN) rot = Math.PI;
            else rot = -Math.PI / 2; // hasS && hasW
            groups.corner.push({ x, y, py, rot });
          } else if (deg === 3) {
            // T 字路口：封闭边保留连续石砌人行道，仅在 3 条通车方向画斑马线！
            let rot = 0;
            if (!hasN) rot = 0;
            else if (!hasW) rot = Math.PI / 2;
            else if (!hasS) rot = Math.PI;
            else rot = -Math.PI / 2; // !hasE
            groups.tjunc.push({ x, y, py, rot });
            const adjTL = tlPlaced.has(`${x - 1},${y}`) || tlPlaced.has(`${x + 1},${y}`) || tlPlaced.has(`${x},${y - 1}`) || tlPlaced.has(`${x},${y + 1}`);
            if (t.isIntersection && t.hasLight && !adjTL) {
              trafficLights.push({ x, y, py });
              tlPlaced.add(`${x},${y}`);
            }
            pedWalkTiles.push({ x, y, py, isV: false, isInter: true });
          } else {
            // 标准四向十字路口：四面斑马线 + 3D 同步红绿灯
            groups.inter.push({ x, y, py });
            const adjTL = tlPlaced.has(`${x - 1},${y}`) || tlPlaced.has(`${x + 1},${y}`) || tlPlaced.has(`${x},${y - 1}`) || tlPlaced.has(`${x},${y + 1}`);
            if (t.isIntersection && t.hasLight && !adjTL) {
              trafficLights.push({ x, y, py });
              tlPlaced.add(`${x},${y}`);
            }
            pedWalkTiles.push({ x, y, py, isV: false, isInter: true });
          }
        } else {
          const key = `${t.roadType}_${isV ? 'V' : 'H'}`;
          if (groups[key]) groups[key].push({ x, y, py });

          // 3D 立体凸起石砌人行道（贴在 2/4/6 车道道路两侧；立交匝道汇入口 (x, y-1为立交) 留空让沥青匝道无障碍并入！）
          const belowIc = y > 0 && this.sim.grid[y - 1][x].isInterchange;
          if (!t.isBridge && !belowIc && t.roadType !== 'highway' && t.roadType !== 'road_ped') {
            sidewalkStrips.push({ x, y, py, isV });
            if ((x + y) % 3 === 0) pedWalkTiles.push({ x, y, py, isV, isInter: false });
          } else if (t.roadType === 'road_ped') {
            pedWalkTiles.push({ x, y, py, isV, isInter: false, isPed: true });
          }

          // 洲际高速蓝底白字龙门架指示牌
          if (t.roadType === 'highway' && !t.isBridge && x % 18 === 10) {
            highwayGantries.push({ x, y, py });
          }

          // 主干道与跨河石桥：欧式复古路灯 + 林荫行道树！
          if ((t.lanes >= 2 || t.isBridge || t.roadType === 'road_ped') && !belowIc && ((x + y) % 4 === 0)) {
            lampPosts.push({ x, y, py, isV });
          } else if (!t.isBridge && !belowIc && t.roadType !== 'highway' && (t.lanes >= 2 || t.roadType === 'road_ped') && ((x + y) % 4 === 2)) {
            const off = TILE * 0.44;
            boulevardTrees.push({
              x: (x + 0.5) * TILE + (isV ? -off : 0),
              y: py + 0.08,
              z: (y + 0.5) * TILE + (isV ? 0 : -off),
              rotY: ((x * 13 + y * 29) % 10) * 0.6,
              s: TILE * 0.66
            });
          }
        }
      }
    }

    const rGeo = new THREE.BoxGeometry(TILE + 0.02, 0.11, TILE + 0.02);
    const dummy = new THREE.Object3D();
    const texMap = {
      road_ped: this.textures.road_ped,
      road2: this.textures.road_2lane,
      road4: this.textures.road_4lane,
      road6: this.textures.road_6lane,
      overpass: this.textures.road_overpass,
      highway: this.textures.road_highway,
      corner: this.textures.road_corner,
      tjunc: this.textures.road_t,
      inter: this.textures.road_intersection,
      roundabout: this.textures.road_roundabout
    };

    for (const [k, list] of Object.entries(groups)) {
      if (!list.length) continue;
      const base = (k === 'inter' || k === 'roundabout' || k === 'corner' || k === 'tjunc') ? k : k.replace(/_[HV]$/, '');
      const isV = k.endsWith('_V');
      const mat = enhanceRoadMaterial(new THREE.MeshStandardMaterial({ map: texMap[base] }), this.sharedUniforms);
      const inst = new THREE.InstancedMesh(rGeo, mat, list.length);
      inst.receiveShadow = true;
      inst.castShadow = (base === 'overpass');
      list.forEach((p, i) => {
        dummy.position.set((p.x + 0.5) * TILE, p.py, (p.y + 0.5) * TILE);
        dummy.rotation.set(0, p.rot !== undefined ? p.rot : (isV ? Math.PI / 2 : 0), 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      });
      this.roadGroup.add(inst);
    }

    // 1. 立体凸起欧式花岗岩人行道（每条城市道路双侧高出沥青路面！）
    if (sidewalkStrips.length) {
      const swGeo = new THREE.BoxGeometry(TILE + 0.02, 0.08, 0.22);
      const swInst = new THREE.InstancedMesh(swGeo, this.annoMatLib.AnnoStoneTrim, sidewalkStrips.length * 2);
      swInst.receiveShadow = true;
      const off = TILE * 0.445;
      sidewalkStrips.forEach((p, i) => {
        const wx = (p.x + 0.5) * TILE, wz = (p.y + 0.5) * TILE;
        dummy.scale.set(1, 1, 1);
        if (p.isV) {
          dummy.rotation.set(0, Math.PI / 2, 0);
          dummy.position.set(wx - off, p.py + 0.075, wz); dummy.updateMatrix(); swInst.setMatrixAt(i * 2, dummy.matrix);
          dummy.position.set(wx + off, p.py + 0.075, wz); dummy.updateMatrix(); swInst.setMatrixAt(i * 2 + 1, dummy.matrix);
        } else {
          dummy.rotation.set(0, 0, 0);
          dummy.position.set(wx, p.py + 0.075, wz - off); dummy.updateMatrix(); swInst.setMatrixAt(i * 2, dummy.matrix);
          dummy.position.set(wx, p.py + 0.075, wz + off); dummy.updateMatrix(); swInst.setMatrixAt(i * 2 + 1, dummy.matrix);
        }
      });
      this.roadGroup.add(swInst);
    }

    // 2. 真实 3D 悬臂式红绿灯柱 + 实时红绿同步发光灯珠！
    if (trafficLights.length) {
      const poleGeo = new THREE.CylinderGeometry(0.03, 0.045, 1.38, 6);
      const armGeo = new THREE.BoxGeometry(0.58, 0.045, 0.045);
      const boxGeo = new THREE.BoxGeometry(0.11, 0.26, 0.11);
      const bulbGeo = new THREE.SphereGeometry(0.055, 6, 6);

      const n = trafficLights.length;
      const poleInst = new THREE.InstancedMesh(poleGeo, this.annoMatLib.AnnoIron, n * 2);
      const armInst = new THREE.InstancedMesh(armGeo, this.annoMatLib.AnnoIron, n * 2);
      const boxInst = new THREE.InstancedMesh(boxGeo, this.annoMatLib.AnnoIron, n * 2);
      const bulbEW = new THREE.InstancedMesh(bulbGeo, this.tlMatEW, n);
      const bulbNS = new THREE.InstancedMesh(bulbGeo, this.tlMatNS, n);

      const cOff = TILE * 0.39;
      trafficLights.forEach((p, i) => {
        const wx = (p.x + 0.5) * TILE, wz = (p.y + 0.5) * TILE;
        dummy.scale.set(1, 1, 1);

        // 对角双灯杆：东南角控东西向，西北角控南北向
        dummy.rotation.set(0, 0, 0);
        dummy.position.set(wx + cOff, p.py + 0.72, wz + cOff); dummy.updateMatrix(); poleInst.setMatrixAt(i * 2, dummy.matrix);
        dummy.position.set(wx + cOff - 0.26, p.py + 1.36, wz + cOff); dummy.updateMatrix(); armInst.setMatrixAt(i * 2, dummy.matrix);
        dummy.position.set(wx + cOff - 0.48, p.py + 1.28, wz + cOff); dummy.updateMatrix(); boxInst.setMatrixAt(i * 2, dummy.matrix);
        dummy.position.set(wx + cOff - 0.48, p.py + 1.28, wz + cOff - 0.06); dummy.updateMatrix(); bulbEW.setMatrixAt(i, dummy.matrix);

        dummy.rotation.set(0, Math.PI / 2, 0);
        dummy.position.set(wx - cOff, p.py + 0.72, wz - cOff); dummy.updateMatrix(); poleInst.setMatrixAt(i * 2 + 1, dummy.matrix);
        dummy.position.set(wx - cOff, p.py + 1.36, wz - cOff + 0.26); dummy.updateMatrix(); armInst.setMatrixAt(i * 2 + 1, dummy.matrix);
        dummy.position.set(wx - cOff, p.py + 1.28, wz - cOff + 0.48); dummy.updateMatrix(); boxInst.setMatrixAt(i * 2 + 1, dummy.matrix);
        dummy.position.set(wx - cOff + 0.06, p.py + 1.28, wz - cOff + 0.48); dummy.updateMatrix(); bulbNS.setMatrixAt(i, dummy.matrix);
      });
      this.roadGroup.add(poleInst, armInst, boxInst, bulbEW, bulbNS);
    }

    // 3. 市区高架立交桥（混凝土高架墩柱 + 护栏 + 起止端平滑混凝土上下桥引坡！）
    if (overpassPillars.length) {
      const pierGeo = new THREE.CylinderGeometry(0.22, 0.28, 1.05, 8);
      const capGeo = new THREE.BoxGeometry(0.45, 0.18, TILE * 0.88);
      const wallGeo = new THREE.BoxGeometry(TILE + 0.02, 0.24, 0.12);
      const pierInst = new THREE.InstancedMesh(pierGeo, this.annoMatLib.AnnoStone, overpassPillars.length);
      const capInst = new THREE.InstancedMesh(capGeo, this.annoMatLib.AnnoStoneTrim, overpassPillars.length);
      const wallInst = new THREE.InstancedMesh(wallGeo, this.annoMatLib.AnnoStoneTrim, overpassPillars.length * 2);
      pierInst.castShadow = true; wallInst.castShadow = true;

      overpassPillars.forEach((p, i) => {
        const wx = (p.x + 0.5) * TILE, wz = (p.y + 0.5) * TILE;
        dummy.scale.set(1, 1, 1);
        dummy.rotation.set(0, p.isV ? Math.PI / 2 : 0, 0);
        dummy.position.set(wx, 0.48, wz); dummy.updateMatrix(); pierInst.setMatrixAt(i, dummy.matrix);
        dummy.position.set(wx, 0.96, wz); dummy.updateMatrix(); capInst.setMatrixAt(i, dummy.matrix);

        const off = TILE * 0.47;
        if (p.isV) {
          dummy.rotation.set(0, Math.PI / 2, 0);
          dummy.position.set(wx - off, 1.18, wz); dummy.updateMatrix(); wallInst.setMatrixAt(i * 2, dummy.matrix);
          dummy.position.set(wx + off, 1.18, wz); dummy.updateMatrix(); wallInst.setMatrixAt(i * 2 + 1, dummy.matrix);
        } else {
          dummy.rotation.set(0, 0, 0);
          dummy.position.set(wx, 1.18, wz - off); dummy.updateMatrix(); wallInst.setMatrixAt(i * 2, dummy.matrix);
          dummy.position.set(wx, 1.18, wz + off); dummy.updateMatrix(); wallInst.setMatrixAt(i * 2 + 1, dummy.matrix);
        }
      });
      this.roadGroup.add(pierInst, capInst, wallInst);
    }

    if (overpassRamps.length) {
      const rampDeckMat = enhanceRoadMaterial(new THREE.MeshStandardMaterial({ map: this.textures.road_overpass }), this.sharedUniforms);
      for (const r of overpassRamps) {
        const wx = (r.x + 0.5) * TILE, wz = (r.y + 0.5) * TILE;
        const pts = [];
        for (let k = 0; k <= 8; k++) {
          const u = k / 8;
          const s = (u - 0.5) * TILE;
          const ease = u * u * (3 - 2 * u);
          const yVal = r.dir > 0 ? (0.105 + ease * 1.00) : (1.105 - ease * 1.00);
          pts.push(new THREE.Vector3(r.isV ? wx : wx + s, yVal, r.isV ? wz + s : wz));
        }
        const mesh = this._buildRoadRibbon(pts, TILE + 0.02, 0.14, rampDeckMat);
        if (mesh) this.roadGroup.add(mesh);
      }
    }

    // 4. 3D 立体高速互通立交桥（3 格平滑起坡高架跨线桥 + 下穿 6 车道主干 + 双侧严丝合缝沥青上下匝道 + 蓝色龙门架！）
    if (interchanges.length) {
      const hwBridgeMat = enhanceRoadMaterial(new THREE.MeshStandardMaterial({ map: this.textures.road_highway }), this.sharedUniforms);
      const slipRampMat = enhanceRoadMaterial(new THREE.MeshStandardMaterial({ map: this.textures.road_2lane }), this.sharedUniforms);
      const signBlueMat = new THREE.MeshStandardMaterial({ color: 0x0369a1, roughness: 0.45, metalness: 0.25 });
      const signWhiteMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });

      for (const ic of interchanges) {
        const wx = (ic.x + 0.5) * TILE, wz = (ic.y + 0.5) * TILE;
        const g = new THREE.Group();
        g.position.set(wx, 0, wz);

        // 4A. 连续 3 格高速高架主线（-1.5 格地面 0.195 平滑上坡 -> 中心高架跨线 1.14 -> +1.5 格平滑下坡回地面 0.195！）
        const mainPts = [];
        const steps = 24;
        for (let k = 0; k <= steps; k++) {
          const u = k / steps; // 0..1 spanning [-1.5*TILE, +1.5*TILE]
          const lx = (u - 0.5) * TILE * 3.02;
          let ly = 0.195;
          if (u < 1 / 3) {
            const f = u * 3;
            ly = 0.195 + (f * f * (3 - 2 * f)) * 0.945;
          } else if (u > 2 / 3) {
            const f = (1 - u) * 3;
            ly = 0.195 + (f * f * (3 - 2 * f)) * 0.945;
          } else {
            ly = 1.14;
          }
          mainPts.push(new THREE.Vector3(lx, ly, 0));
        }
        const mainDeck = this._buildRoadRibbon(mainPts, TILE + 0.04, 0.15, hwBridgeMat);
        if (mainDeck) g.add(mainDeck);

        // 4B. 跨线下穿通道两侧混凝土桥台立柱（稳稳立在地面大道左右，不挡下穿车流！）
        for (const px of [-TILE * 0.62, TILE * 0.62]) {
          for (const pz of [-TILE * 0.42, TILE * 0.42]) {
            const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 1.04, 8), this.annoMatLib.AnnoStone);
            pier.position.set(px, 0.52, pz);
            pier.castShadow = true;
            g.add(pier);
          }
          const beam = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, TILE * 0.96), this.annoMatLib.AnnoStoneTrim);
          beam.position.set(px, 1.02, 0);
          g.add(beam);
        }

        // 4C. 左右双侧严丝合缝【贴地平滑沥青上下匝道】（从高速地面路肩平滑切出 -> 弧线汇入下穿城市 6 车道主干！）
        for (const sx of [-1, 1]) {
          const slipCurve = new THREE.CubicBezierCurve3(
            new THREE.Vector3(sx * TILE * 1.95, 0.18, TILE * 0.24),
            new THREE.Vector3(sx * TILE * 1.05, 0.14, TILE * 0.34),
            new THREE.Vector3(sx * TILE * 0.34, 0.11, TILE * 0.85),
            new THREE.Vector3(sx * TILE * 0.22, 0.105, TILE * 1.55)
          );
          const slipPts = slipCurve.getPoints(16);
          const slipMesh = this._buildRoadRibbon(slipPts, TILE * 0.46, 0.10, slipRampMat);
          if (slipMesh) g.add(slipMesh);
        }

        // 4D. 高速立交出口蓝色龙门架牌匾
        const gxPos = TILE * 1.52;
        const gantryL = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 2.05, 6), this.annoMatLib.AnnoIron);
        const gantryR = gantryL.clone();
        gantryL.position.set(gxPos, 1.10, -TILE * 0.56);
        gantryR.position.set(gxPos, 1.10, TILE * 0.56);
        const crossBar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.10, TILE * 1.24), this.annoMatLib.AnnoIron);
        crossBar.position.set(gxPos, 2.08, 0);
        const board = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.50, TILE * 0.72), signBlueMat);
        board.position.set(gxPos, 2.00, 0);
        const txtLine = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, TILE * 0.52), signWhiteMat);
        txtLine.position.set(gxPos, 2.04, 0);
        g.add(gantryL, gantryR, crossBar, board, txtLine);

        this.roadGroup.add(g);
      }
    }

    // 5. 高速公路沿线龙门指路牌
    if (highwayGantries.length) {
      const signBlueMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.42, metalness: 0.25 });
      const legGeo = new THREE.CylinderGeometry(0.045, 0.055, 1.9, 6);
      const barGeo = new THREE.BoxGeometry(0.08, 0.09, TILE * 1.15);
      const boardGeo = new THREE.BoxGeometry(0.09, 0.44, TILE * 0.62);

      const legInst = new THREE.InstancedMesh(legGeo, this.annoMatLib.AnnoIron, highwayGantries.length * 2);
      const barInst = new THREE.InstancedMesh(barGeo, this.annoMatLib.AnnoIron, highwayGantries.length);
      const boardInst = new THREE.InstancedMesh(boardGeo, signBlueMat, highwayGantries.length);

      highwayGantries.forEach((p, i) => {
        const wx = (p.x + 0.5) * TILE, wz = (p.y + 0.5) * TILE;
        dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
        dummy.position.set(wx, p.py + 0.95, wz - TILE * 0.52); dummy.updateMatrix(); legInst.setMatrixAt(i * 2, dummy.matrix);
        dummy.position.set(wx, p.py + 0.95, wz + TILE * 0.52); dummy.updateMatrix(); legInst.setMatrixAt(i * 2 + 1, dummy.matrix);
        dummy.position.set(wx, p.py + 1.85, wz); dummy.updateMatrix(); barInst.setMatrixAt(i, dummy.matrix);
        dummy.position.set(wx, p.py + 1.78, wz); dummy.updateMatrix(); boardInst.setMatrixAt(i, dummy.matrix);
      });
      this.roadGroup.add(legInst, barInst, boardInst);
    }

    // 6. 欧式大道林荫椴树
    if (boulevardTrees.length) {
      this._addInstancedGLB('anno_tree_linden', boulevardTrees, this.roadGroup);
    }

    // 7. 纪元风 3D 环岛中央石砌喷泉/方尖碑（比例精准契合外圈双车道沥青环路，车辆绕行绝不穿模！）
    if (groups.roundabout.length) {
      const curbGeo = new THREE.CylinderGeometry(0.36, 0.40, 0.20, 18);
      const waterGeo = new THREE.CylinderGeometry(0.30, 0.30, 0.08, 16);
      const bushGeo = new THREE.CylinderGeometry(0.22, 0.26, 0.16, 14);
      const obeliskGeo = new THREE.ConeGeometry(0.11, 0.90, 4);
      const finialGeo = new THREE.SphereGeometry(0.075, 8, 8);

      const curbInst = new THREE.InstancedMesh(curbGeo, this.annoMatLib.AnnoStoneTrim, groups.roundabout.length);
      const waterInst = new THREE.InstancedMesh(waterGeo, this.annoMatLib.AnnoWater, groups.roundabout.length);
      const bushInst = new THREE.InstancedMesh(bushGeo, this.annoMatLib.AnnoFoliage, groups.roundabout.length);
      const obeliskInst = new THREE.InstancedMesh(obeliskGeo, this.annoMatLib.AnnoStone, groups.roundabout.length);
      const finialInst = new THREE.InstancedMesh(finialGeo, this.annoMatLib.AnnoGold, groups.roundabout.length);
      curbInst.castShadow = true; bushInst.castShadow = true; obeliskInst.castShadow = true;

      groups.roundabout.forEach((p, i) => {
        const wx = (p.x + 0.5) * TILE, wz = (p.y + 0.5) * TILE;
        dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
        dummy.position.set(wx, p.py + 0.12, wz); dummy.updateMatrix(); curbInst.setMatrixAt(i, dummy.matrix);
        dummy.position.set(wx, p.py + 0.21, wz); dummy.updateMatrix(); waterInst.setMatrixAt(i, dummy.matrix);
        dummy.position.set(wx, p.py + 0.30, wz); dummy.updateMatrix(); bushInst.setMatrixAt(i, dummy.matrix);
        dummy.position.set(wx, p.py + 0.76, wz); dummy.updateMatrix(); obeliskInst.setMatrixAt(i, dummy.matrix);
        dummy.position.set(wx, p.py + 1.25, wz); dummy.updateMatrix(); finialInst.setMatrixAt(i, dummy.matrix);
      });
      this.roadGroup.add(curbInst, waterInst, bushInst, obeliskInst, finialInst);
    }

    // 8. 铸铁欧式复古路灯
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

    // 9. 欧式花岗岩石拱桥墩 + 铸铁护栏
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

    this._rebuildPedestrians(pedWalkTiles);
    if (this.showUtilities) this.syncUtilities();
    this.sim.dirtyRoads = false;
  }

  _rebuildPedestrians(walkTiles) {
    this.pedGroup.clear();
    this._pedData = [];
    this._pedInst = null;
    if (!walkTiles.length) return;

    const maxPeds = Math.min(260, walkTiles.length * 2);
    const step = Math.max(1, Math.floor(walkTiles.length / Math.max(1, maxPeds / 2)));
    for (let i = 0; i < walkTiles.length && this._pedData.length < maxPeds; i += step) {
      const p = walkTiles[i];
      for (const side of [-1, 1]) {
        if (this._pedData.length >= maxPeds) break;
        const r = seededRand(p.x, p.y, side + 40);
        this._pedData.push({
          cx: (p.x + 0.5) * TILE,
          cz: (p.y + 0.5) * TILE,
          py: p.py + 0.16,
          isV: p.isV,
          isPed: !!p.isPed,
          side: side * (p.isPed ? 0.25 * TILE : 0.44 * TILE),
          phase: r * Math.PI * 2,
          speed: 0.45 + r * 0.45
        });
      }
    }
    if (!this._pedData.length) return;
    const pedGeo = new THREE.CapsuleGeometry(0.055, 0.16, 4, 6);
    const pedMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.05 });
    const inst = new THREE.InstancedMesh(pedGeo, pedMat, this._pedData.length);
    const palette = [0x3b82f6, 0xef4444, 0xf59e0b, 0x10b981, 0xe2e8f0, 0x8b5cf6, 0x78350f];
    const col = new THREE.Color();
    for (let i = 0; i < this._pedData.length; i++) {
      col.setHex(palette[i % palette.length]);
      inst.setColorAt(i, col);
    }
    inst.instanceColor.needsUpdate = true;
    inst.castShadow = true;
    this._pedInst = inst;
    this.pedGroup.add(inst);
  }

  _updatePedestrians(t) {
    if (!this._pedInst || !this._pedData.length) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < this._pedData.length; i++) {
      const p = this._pedData[i];
      const walk = Math.sin(t * p.speed + p.phase) * 0.44 * TILE;
      const bob = Math.abs(Math.sin(t * p.speed * 6.0 + p.phase)) * 0.025;
      const wx = p.cx + (p.isV ? p.side : walk);
      const wz = p.cz + (p.isV ? walk : p.side);
      dummy.position.set(wx, p.py + bob, wz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this._pedInst.setMatrixAt(i, dummy.matrix);
    }
    this._pedInst.instanceMatrix.needsUpdate = true;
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

      if (b.kind === 'R1') {
        modelKey = r1 < 0.27 ? 'anno_r1_a' : r1 < 0.52 ? 'anno_r1_b' : r1 < 0.77 ? 'anno_r1_c' : 'anno_r1_d';
      } else if (b.kind === 'R2') {
        modelKey = r1 < 0.27 ? 'anno_r2_a' : r1 < 0.52 ? 'anno_r2_b' : r1 < 0.77 ? 'anno_r2_c' : 'anno_r2_d';
      } else if (b.kind === 'C1') {
        modelKey = r1 < 0.54 ? 'anno_c1_a' : 'anno_c1_b';
      } else if (b.kind === 'C2') {
        modelKey = r1 < 0.36 ? 'anno_c2_a' : r1 < 0.70 ? 'anno_c2_b' : 'anno_c2_c';
      } else if (b.kind === 'I1') {
        modelKey = r1 < 0.38 ? 'anno_i1_a' : r1 < 0.70 ? 'anno_i1_b' : 'anno_i1_c';
      } else if (b.kind === 'S_POWER') modelKey = 'power_plant';
      else if (b.kind === 'S_WATER') modelKey = 'anno_water_pump';
      else if (b.kind === 'S_PYLON') modelKey = 'anno_pylon';
      else if (b.kind === 'S_TRAIN') modelKey = 'anno_train_station';
      else if (b.kind === 'S_METRO') modelKey = 'anno_metro_station';
      else if (b.kind === 'S_HOSPITAL') modelKey = 'anno_hospital';
      else if (b.kind === 'S_FIRE') modelKey = 'anno_fire';
      else if (b.kind === 'S_POLICE') modelKey = 'anno_police';
      else if (b.kind === 'S_SCHOOL') modelKey = 'anno_school';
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

    this._rebuildPowerCables();
    this._rebuildSmokeMesh();
    if (this.showUtilities) this.syncUtilities();
    this.sim.dirtyBuildings = false;
  }

  // 真实 3D 架空悬链线高压输电线（连接电厂与高压输电铁塔，跨河跨林可见！）
  _rebuildPowerCables() {
    this.cableGroup.clear();
    const nodes = this.sim.buildings.filter(b => b.kind === 'S_POWER' || b.kind === 'S_PYLON');
    if (nodes.length < 2) return;

    const verts = [];
    const segs = 10;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist > 10.2) continue;
        // 避免相邻两座电厂之间重复拉乱线；主要连接 铁塔-铁塔 与 电厂-铁塔
        if (a.kind === 'S_POWER' && b.kind === 'S_POWER' && dist > 4.5) continue;

        const ax = (a.x + 0.5) * TILE, az = (a.y + 0.5) * TILE;
        const bx = (b.x + 0.5) * TILE, bz = (b.y + 0.5) * TILE;
        const ay = (a.kind === 'S_PYLON' ? 1.24 : 0.78) * TILE;
        const by = (b.kind === 'S_PYLON' ? 1.24 : 0.78) * TILE;

        // 垂直于连线方向的左右横担双导线
        const dx = bx - ax, dz = bz - az;
        const len = Math.max(0.01, Math.hypot(dx, dz));
        const px = (-dz / len) * 0.24 * TILE;
        const pz = (dx / len) * 0.24 * TILE;
        const sag = Math.min(1.6, 0.28 + dist * 0.11);

        for (const side of [-1, 1]) {
          const p0 = new THREE.Vector3(ax + px * side, ay, az + pz * side);
          const p2 = new THREE.Vector3(bx + px * side, by, bz + pz * side);
          const mid = new THREE.Vector3(
            (p0.x + p2.x) * 0.5,
            Math.min(p0.y, p2.y) - sag,
            (p0.z + p2.z) * 0.5
          );
          const curve = new THREE.QuadraticBezierCurve3(p0, mid, p2);
          const pts = curve.getPoints(segs);
          for (let k = 0; k < pts.length - 1; k++) {
            verts.push(pts[k].x, pts[k].y, pts[k].z, pts[k + 1].x, pts[k + 1].y, pts[k + 1].z);
          }
        }
      }
    }

    if (!verts.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    const lines = new THREE.LineSegments(geo, this._powerCableMat);
    this.cableGroup.add(lines);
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

  _dirFromNodes(a, b) {
    if (!a || !b) return null;
    if (b.x > a.x) return 'E';
    if (b.x < a.x) return 'W';
    if (b.y > a.y) return 'S';
    if (b.y < a.y) return 'N';
    return null;
  }

  // 计算车辆在格子 (nx, ny) 内任意时刻 t∈[0,1] 的 C1 连续平滑世界轨迹与朝向（彻底消除拐弯瞬移！）
  _evalVehicleCurve(nx, ny, inDir, outDir, s, t, isRoundabout) {
    const entryPt = (d) => {
      if (d === 'E') return { x: nx, z: ny + 0.5 + s, vx: 1, vz: 0 };
      if (d === 'W') return { x: nx + 1, z: ny + 0.5 - s, vx: -1, vz: 0 };
      if (d === 'S') return { x: nx + 0.5 - s, z: ny, vx: 0, vz: 1 };
      return { x: nx + 0.5 + s, z: ny + 1, vx: 0, vz: -1 }; // N
    };
    const exitPt = (d) => {
      if (d === 'E') return { x: nx + 1, z: ny + 0.5 + s, vx: 1, vz: 0 };
      if (d === 'W') return { x: nx, z: ny + 0.5 - s, vx: -1, vz: 0 };
      if (d === 'S') return { x: nx + 0.5 - s, z: ny + 1, vx: 0, vz: 1 };
      return { x: nx + 0.5 + s, z: ny, vx: 0, vz: -1 }; // N
    };

    const p0 = entryPt(inDir);
    const p2 = exitPt(outDir);

    // 1. 3D 环岛格：所有车（含直行/左转/右转）沿中央喷泉石台外圈逆时针丝滑绕行！
    if (isRoundabout) {
      const cx = nx + 0.5, cz = ny + 0.5;
      const a0 = Math.atan2(p0.z - cz, p0.x - cx);
      const a2 = Math.atan2(p2.z - cz, p2.x - cx);
      let dA = a2 - a0;
      while (dA > -0.15) dA -= Math.PI * 2;
      while (dA < -Math.PI * 2 - 0.15) dA += Math.PI * 2;
      const r0 = Math.hypot(p0.x - cx, p0.z - cz);
      const r2 = Math.hypot(p2.x - cx, p2.z - cz);
      const rMid = 0.35;
      const omt = 1 - t;
      const r = omt * omt * r0 + 2 * omt * t * rMid + t * t * r2;
      const dr = 2 * omt * (rMid - r0) + 2 * t * (r2 - rMid);
      const a = a0 + dA * t;
      const ca = Math.cos(a), sa = Math.sin(a);
      const gx = cx + r * ca;
      const gz = cz + r * sa;
      const dx = dr * ca - r * sa * dA;
      const dz = dr * sa + r * ca * dA;
      return { gx, gz, rotY: Math.atan2(-dz, dx) };
    }

    // 2. 直行格：精准线性平滑推进
    if (inDir === outDir) {
      const gx = p0.x + (p2.x - p0.x) * t;
      const gz = p0.z + (p2.z - p0.z) * t;
      return { gx, gz, rotY: Math.atan2(-p0.vz, p0.vx) };
    }

    // 3. 180° 掉头格：三次贝塞尔平滑圆弧掉头
    const isUTurn = (inDir === 'E' && outDir === 'W') || (inDir === 'W' && outDir === 'E')
      || (inDir === 'S' && outDir === 'N') || (inDir === 'N' && outDir === 'S');
    if (isUTurn) {
      const c1x = p0.x + p0.vx * 0.55, c1z = p0.z + p0.vz * 0.55;
      const c2x = p2.x - p2.vx * 0.55, c2z = p2.z - p2.vz * 0.55;
      const omt = 1 - t;
      const gx = omt * omt * omt * p0.x + 3 * omt * omt * t * c1x + 3 * omt * t * t * c2x + t * t * t * p2.x;
      const gz = omt * omt * omt * p0.z + 3 * omt * omt * t * c1z + 3 * omt * t * t * c2z + t * t * t * p2.z;
      const dx = 3 * omt * omt * (c1x - p0.x) + 6 * omt * t * (c2x - c1x) + 3 * t * t * (p2.x - c2x);
      const dz = 3 * omt * omt * (c1z - p0.z) + 6 * omt * t * (c2z - c1z) + 3 * t * t * (p2.z - c2z);
      return { gx, gz, rotY: Math.atan2(-dz, dx) };
    }

    // 4. 90° 左转/右转格：入线与出线交点作控制点的二次贝塞尔曲线（边界位置与切线 100% C1 连续！）
    const inHoriz = (inDir === 'E' || inDir === 'W');
    const c1x = inHoriz ? p2.x : p0.x;
    const c1z = inHoriz ? p0.z : p2.z;
    const omt = 1 - t;
    const gx = omt * omt * p0.x + 2 * omt * t * c1x + t * t * p2.x;
    const gz = omt * omt * p0.z + 2 * omt * t * c1z + t * t * p2.z;
    const dx = 2 * omt * (c1x - p0.x) + 2 * t * (p2.x - c1x);
    const dz = 2 * omt * (c1z - p0.z) + 2 * t * (p2.z - c1z);
    return { gx, gz, rotY: Math.atan2(-dz, dx) };
  }

  syncVehicles(dt = 0.016) {
    const alive = new Set();
    const headlightsOn = this.atmosphere !== 'day';
    const slotAlpha = Math.min(1, dt * 8.5);
    const yAlpha = Math.min(1, dt * 14.0);
    const rotAlpha = Math.min(1, dt * 16.0);

    for (const v of this.sim.vehicles) {
      alive.add(v.id);
      let g = this.vehMeshes.get(v.id);
      let isNew = false;
      if (!g) {
        isNew = true;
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
      const prevNode = v.idx > 0 ? v.path[v.idx - 1] : null;
      const nextNode = v.idx + 1 < v.path.length ? v.path[v.idx + 1] : null;
      const tile = this.sim.grid[node.y][node.x];
      const lanes = Math.max(1, tile.lanes || 1);
      const targetSlot = 0.10 + ((lanes - 1 - v.lane + 0.5) / lanes) * 0.34;

      const outDir = this._dirFromNodes(node, nextNode) || v.dir || 'E';
      const inDir = this._dirFromNodes(prevNode, node) || outDir;
      const t = Math.max(0, Math.min(1, v.progress));

      // 精准贴合立交跨线桥/斜坡引道/高架端坡与下穿地面的真实 3D 高程！
      let targetY = tile.isBridge ? 0.48 : (tile.roadType === 'highway' ? 0.21 : 0.11);
      if (tile.isInterchange) {
        const straightHW = (inDir === outDir) && (inDir === 'E' || inDir === 'W');
        targetY = straightHW ? 1.19 : 0.12;
      } else if (tile.roadType === 'highway') {
        const rightIc = node.x + 1 < MAP_W && this.sim.grid[node.y][node.x + 1].isInterchange;
        const leftIc = node.x - 1 >= 0 && this.sim.grid[node.y][node.x - 1].isInterchange;
        const prev2 = v.idx > 1 ? v.path[v.idx - 2] : null;
        const next2 = v.idx + 2 < v.path.length ? v.path[v.idx + 2] : null;
        const staysOnHW = (!prevNode || prevNode.y === node.y) && (!nextNode || nextNode.y === node.y)
          && (!prev2 || !this.sim.grid[prevNode.y][prevNode.x].isInterchange || prev2.y === node.y)
          && (!next2 || !this.sim.grid[nextNode.y][nextNode.x].isInterchange || next2.y === node.y);
        if (staysOnHW && rightIc && (inDir === 'E' || inDir === 'W')) {
          const u = inDir === 'E' ? t : (1 - t);
          targetY = 0.21 + (u * u * (3 - 2 * u)) * 0.98;
        } else if (staysOnHW && leftIc && (inDir === 'E' || inDir === 'W')) {
          const u = inDir === 'W' ? t : (1 - t);
          targetY = 0.21 + (u * u * (3 - 2 * u)) * 0.98;
        }
      } else if (tile.roadType === 'overpass') {
        const isV = (inDir === 'N' || inDir === 'S');
        const prevOver = isV
          ? (node.y > 0 && this.sim.grid[node.y - 1][node.x].roadType === 'overpass')
          : (node.x > 0 && this.sim.grid[node.y][node.x - 1].roadType === 'overpass');
        const nextOver = isV
          ? (node.y < MAP_H - 1 && this.sim.grid[node.y + 1][node.x].roadType === 'overpass')
          : (node.x < MAP_W - 1 && this.sim.grid[node.y][node.x + 1].roadType === 'overpass');
        if (!prevOver && nextOver) {
          const u = (inDir === 'E' || inDir === 'S') ? t : (1 - t);
          targetY = 0.11 + (u * u * (3 - 2 * u)) * 1.01;
        } else if (prevOver && !nextOver) {
          const u = (inDir === 'W' || inDir === 'N') ? t : (1 - t);
          targetY = 0.11 + (u * u * (3 - 2 * u)) * 1.01;
        } else {
          targetY = 1.12;
        }
      }

      // 变道偏移量与高架/桥梁坡度平滑插值，告别横移瞬移与上桥跳帧！
      const ud = g.userData;
      if (isNew || ud.visSlot === undefined) {
        ud.visSlot = targetSlot;
        ud.visY = targetY;
      } else {
        ud.visSlot += (targetSlot - ud.visSlot) * slotAlpha;
        ud.visY += (targetY - ud.visY) * yAlpha;
      }

      const pose = this._evalVehicleCurve(node.x, node.y, inDir, outDir, ud.visSlot, t, tile.isRoundabout);

      const wx = pose.gx * TILE;
      const wz = pose.gz * TILE;
      if (isNew) {
        g.position.set(wx, ud.visY, wz);
        g.rotation.y = pose.rotY;
      } else {
        g.position.set(wx, ud.visY, wz);
        // 最短弧角度平滑跟随（防止往返折返时车头生硬 180° 瞬切）
        let diff = pose.rotY - g.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        g.rotation.y += diff * rotAlpha;
      }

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

  // ---------------- 3D 铁路轨道 + 跨河钢铁桁架铁路大桥 + 平交道口 ----------------
  rebuildTransit() {
    this.transitGroup.clear();
    const railsH = [];
    const railsV = [];
    const steelBridges = [];
    const crossings = [];

    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const t = this.sim.grid[y][x];
        if (!t.hasRail) continue;
        const h = (x > 0 && this.sim.grid[y][x - 1].hasRail) || (x < MAP_W - 1 && this.sim.grid[y][x + 1].hasRail);
        const v = (y > 0 && this.sim.grid[y - 1][x].hasRail) || (y < MAP_H - 1 && this.sim.grid[y + 1][x].hasRail);
        const isV = v && !h;
        const isBridge = t.terrain === 'water';
        const py = isBridge ? 0.46 : (t.roadType ? 0.115 : 0.06);
        (isV ? railsV : railsH).push({ x, y, py });
        if (isBridge) steelBridges.push({ x, y, py, isV });
        if (t.roadType && !isBridge) crossings.push({ x, y, py, isV });
      }
    }

    const dummy = new THREE.Object3D();
    const trackGeo = new THREE.BoxGeometry(TILE + 0.02, 0.08, TILE * 0.86);
    const railMat = new THREE.MeshStandardMaterial({ map: this.textures.road_rail, roughness: 0.72, metalness: 0.25 });

    for (const [list, isV] of [[railsH, false], [railsV, true]]) {
      if (!list.length) continue;
      const inst = new THREE.InstancedMesh(trackGeo, railMat, list.length);
      inst.receiveShadow = true;
      list.forEach((p, i) => {
        dummy.position.set((p.x + 0.5) * TILE, p.py, (p.y + 0.5) * TILE);
        dummy.rotation.set(0, isV ? Math.PI / 2 : 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      });
      this.transitGroup.add(inst);
    }

    // 维多利亚纪元风格【跨河钢铁桁架铁路大桥】！
    if (steelBridges.length) {
      const pierGeo = new THREE.BoxGeometry(0.62, 1.35, 0.75);
      const colGeo = new THREE.BoxGeometry(0.11, 1.25, 0.11);
      const topGeo = new THREE.BoxGeometry(TILE + 0.04, 0.12, 0.12);
      const crossGeo = new THREE.BoxGeometry(0.10, 0.10, TILE * 0.92);
      const n = steelBridges.length;

      const pierInst = new THREE.InstancedMesh(pierGeo, this.annoMatLib.AnnoStone, n);
      const colInst = new THREE.InstancedMesh(colGeo, this.annoMatLib.AnnoIron, n * 4);
      const topInst = new THREE.InstancedMesh(topGeo, this.annoMatLib.AnnoIron, n * 2);
      const crossInst = new THREE.InstancedMesh(crossGeo, this.annoMatLib.AnnoIron, n);
      colInst.castShadow = true; topInst.castShadow = true;

      steelBridges.forEach((p, i) => {
        const wx = (p.x + 0.5) * TILE, wz = (p.y + 0.5) * TILE;
        const rot = p.isV ? Math.PI / 2 : 0;
        dummy.scale.set(1, 1, 1);
        dummy.rotation.set(0, rot, 0);
        dummy.position.set(wx, -0.22, wz); dummy.updateMatrix(); pierInst.setMatrixAt(i, dummy.matrix);

        const off = TILE * 0.44;
        for (let k = 0; k < 2; k++) {
          const s = k === 0 ? -off : off;
          dummy.position.set(wx + (p.isV ? s : -0.45 * TILE), p.py + 0.62, wz + (p.isV ? -0.45 * TILE : s));
          dummy.updateMatrix(); colInst.setMatrixAt(i * 4 + k * 2, dummy.matrix);
          dummy.position.set(wx + (p.isV ? s : 0.45 * TILE), p.py + 0.62, wz + (p.isV ? 0.45 * TILE : s));
          dummy.updateMatrix(); colInst.setMatrixAt(i * 4 + k * 2 + 1, dummy.matrix);
          dummy.position.set(wx + (p.isV ? s : 0), p.py + 1.24, wz + (p.isV ? 0 : s));
          dummy.updateMatrix(); topInst.setMatrixAt(i * 2 + k, dummy.matrix);
        }
        dummy.position.set(wx, p.py + 1.24, wz); dummy.updateMatrix(); crossInst.setMatrixAt(i, dummy.matrix);
      });
      this.transitGroup.add(pierInst, colInst, topInst, crossInst);
    }

    // 铁路与公路平交道口红白警示柱
    if (crossings.length) {
      const postGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.95, 6);
      const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4 });
      const postInst = new THREE.InstancedMesh(postGeo, redMat, crossings.length * 2);
      crossings.forEach((p, i) => {
        const wx = (p.x + 0.5) * TILE, wz = (p.y + 0.5) * TILE;
        dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1);
        dummy.position.set(wx - 0.42 * TILE, p.py + 0.45, wz - 0.42 * TILE); dummy.updateMatrix(); postInst.setMatrixAt(i * 2, dummy.matrix);
        dummy.position.set(wx + 0.42 * TILE, p.py + 0.45, wz + 0.42 * TILE); dummy.updateMatrix(); postInst.setMatrixAt(i * 2 + 1, dummy.matrix);
      });
      this.transitGroup.add(postInst);
    }

    if (this.showUtilities) this.syncUtilities();
    this.sim.dirtyTransit = false;
  }

  _sampleTrackPose(path, dist) {
    const clamped = Math.max(0, Math.min(path.length - 1.001, dist));
    const idx = Math.floor(clamped);
    const t = clamped - idx;
    const cur = path[idx];
    const prev = idx > 0 ? path[idx - 1] : null;
    const next = idx + 1 < path.length ? path[idx + 1] : null;
    // 以当前格入边中点 P0、格心 P1、出边中点 P2 构成二次贝塞尔圆弧（直轨为直线，拐弯处丝滑弧线！）
    const p1x = cur.x + 0.5, p1z = cur.y + 0.5;
    const p0x = prev ? (prev.x + cur.x) * 0.5 + 0.5 : (next ? p1x - (next.x - cur.x) * 0.5 : p1x);
    const p0z = prev ? (prev.y + cur.y) * 0.5 + 0.5 : (next ? p1z - (next.y - cur.y) * 0.5 : p1z);
    const p2x = next ? (cur.x + next.x) * 0.5 + 0.5 : (prev ? p1x + (cur.x - prev.x) * 0.5 : p1x);
    const p2z = next ? (cur.y + next.y) * 0.5 + 0.5 : (prev ? p1z + (cur.y - prev.y) * 0.5 : p1z);

    const omt = 1 - t;
    const gx = omt * omt * p0x + 2 * omt * t * p1x + t * t * p2x;
    const gz = omt * omt * p0z + 2 * omt * t * p1z + t * t * p2z;
    const dx = 2 * omt * (p1x - p0x) + 2 * t * (p2x - p1x);
    const dz = 2 * omt * (p1z - p0z) + 2 * t * (p2z - p1z);
    const rotY = Math.atan2(-dz, dx);
    const tile = this.sim.grid[cur.y][cur.x];
    return { x: gx * TILE, z: gz * TILE, rotY, isBridge: tile.terrain === 'water' };
  }

  // 实体 4 节编组 3D 城际火车 + 地下 3 节发光地铁列车！
  syncTrains() {
    // 1. 地面城际火车（1节机车头 + 3节欧式快车车厢，顺着铁轨丝滑转弯！）
    const aliveRail = new Set();
    for (const tr of this.sim.trains) {
      aliveRail.add(tr.id);
      let cars = this.trainMeshes.get(tr.id);
      if (!cars) {
        cars = [];
        for (let c = 0; c < tr.cars; c++) {
          const proto = c === 0 ? this.models.train_loco : this.models.train_coach;
          const m = proto ? proto.clone(true) : new THREE.Mesh(
            new THREE.BoxGeometry(1.1, 0.45, 0.45),
            new THREE.MeshStandardMaterial({ color: c === 0 ? 0x1e3a8a : 0x991b1b })
          );
          m.scale.setScalar(TILE * 0.96);
          this.trainGroup.add(m);
          cars.push(m);
        }
        this.trainMeshes.set(tr.id, cars);
      }
      for (let c = 0; c < cars.length; c++) {
        const pose = this._sampleTrackPose(tr.path, tr.dist - c * 1.12);
        cars[c].position.set(pose.x, pose.isBridge ? 0.54 : 0.14, pose.z);
        cars[c].rotation.y = pose.rotY;
      }
    }
    for (const [id, cars] of this.trainMeshes.entries()) {
      if (!aliveRail.has(id)) {
        cars.forEach(m => this.trainGroup.remove(m));
        this.trainMeshes.delete(id);
      }
    }

    // 2. 地下 3 节荧光地铁列车（仅在打开水电地铁透视模式时穿透城市显影！）
    this.metroTrainGroup.visible = this.showUtilities;
    if (!this.showUtilities) return;
    const aliveMetro = new Set();
    for (const tr of this.sim.metroTrains) {
      aliveMetro.add(tr.id);
      let cars = this.metroMeshes.get(tr.id);
      if (!cars) {
        cars = [];
        const mGeo = new THREE.BoxGeometry(TILE * 0.92, 0.46, TILE * 0.44);
        const mMat = new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.92, depthTest: false });
        for (let c = 0; c < tr.cars; c++) {
          const m = new THREE.Mesh(mGeo, mMat);
          m.renderOrder = 12;
          this.metroTrainGroup.add(m);
          cars.push(m);
        }
        this.metroMeshes.set(tr.id, cars);
      }
      for (let c = 0; c < cars.length; c++) {
        const pose = this._sampleTrackPose(tr.path, tr.dist - c * 1.05);
        cars[c].position.set(pose.x, 0.45, pose.z);
        cars[c].rotation.y = pose.rotY;
      }
    }
    for (const [id, cars] of this.metroMeshes.entries()) {
      if (!aliveMetro.has(id)) {
        cars.forEach(m => this.metroTrainGroup.remove(m));
        this.metroMeshes.delete(id);
      }
    }
  }

  // ---------------- 3D 水网 + 电网 + 地下地铁 X光透视层 ----------------
  syncUtilities() {
    this.utilityGroup.clear();
    if (this._powerCableMat) {
      this._powerCableMat.color.setHex(this.showUtilities ? 0xfde047 : 0x222933);
      this._powerCableMat.opacity = this.showUtilities ? 1.0 : 0.85;
    }
    if (!this.showUtilities) return;

    const waterPipes = [];
    const powerLines = [];
    const metroTunnels = [];
    const alertBlds = [];

    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const t = this.sim.grid[y][x];
        if (t.roadType) {
          if (t.hasWater) waterPipes.push({ x, y, py: t.isBridge ? 0.56 : 0.24 });
          if (t.hasPower) powerLines.push({ x, y, py: t.isBridge ? 0.60 : 0.28 });
        }
        if (t.hasMetro) metroTunnels.push({ x, y });
      }
    }
    for (const b of this.sim.buildings) {
      if (b.state === 'normal' && !b.kind.startsWith('S_') && b.kind !== 'P' && (!b.hasPower || !b.hasWater)) {
        alertBlds.push(b);
      }
    }

    const dummy = new THREE.Object3D();
    // 蓝色地下供水主管道
    if (waterPipes.length) {
      const geo = new THREE.BoxGeometry(TILE * 0.92, 0.14, 0.28);
      const mat = new THREE.MeshBasicMaterial({ color: 0x06b6d4, transparent: true, opacity: 0.78, depthWrite: false });
      const inst = new THREE.InstancedMesh(geo, mat, waterPipes.length);
      waterPipes.forEach((p, i) => {
        dummy.position.set((p.x + 0.5) * TILE, p.py, (p.y + 0.5) * TILE - 0.32);
        dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      });
      this.utilityGroup.add(inst);
    }
    // 金黄色城市配电网
    if (powerLines.length) {
      const geo = new THREE.BoxGeometry(TILE * 0.92, 0.14, 0.24);
      const mat = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.80, depthWrite: false });
      const inst = new THREE.InstancedMesh(geo, mat, powerLines.length);
      powerLines.forEach((p, i) => {
        dummy.position.set((p.x + 0.5) * TILE, p.py, (p.y + 0.5) * TILE + 0.32);
        dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      });
      this.utilityGroup.add(inst);
    }
    // 荧光绿【地下地铁穿城越河隧道网】（穿透地面建筑与河水 X光显影！）
    if (metroTunnels.length) {
      const geo = new THREE.BoxGeometry(TILE * 0.96, 0.34, TILE * 0.62);
      const mat = new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.62, depthTest: false });
      const inst = new THREE.InstancedMesh(geo, mat, metroTunnels.length);
      inst.renderOrder = 10;
      metroTunnels.forEach((p, i) => {
        const h = (p.x > 0 && this.sim.grid[p.y][p.x - 1].hasMetro) || (p.x < MAP_W - 1 && this.sim.grid[p.y][p.x + 1].hasMetro);
        const v = (p.y > 0 && this.sim.grid[p.y - 1][p.x].hasMetro) || (p.y < MAP_H - 1 && this.sim.grid[p.y + 1][p.x].hasMetro);
        dummy.position.set((p.x + 0.5) * TILE, 0.22, (p.y + 0.5) * TILE);
        dummy.rotation.set(0, (v && !h) ? Math.PI / 2 : 0, 0);
        dummy.scale.set(1, 1, 1); dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      });
      this.utilityGroup.add(inst);
    }

    // 电厂 / 水泵站 / 地铁站 / 火车站光环标示
    const ringGeo = new THREE.RingGeometry(1.1, 1.85, 20);
    ringGeo.rotateX(-Math.PI / 2);
    const matPowR = new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide, transparent: true, opacity: 0.72, depthTest: false });
    const matWatR = new THREE.MeshBasicMaterial({ color: 0x06b6d4, side: THREE.DoubleSide, transparent: true, opacity: 0.72, depthTest: false });
    const matMetR = new THREE.MeshBasicMaterial({ color: 0x34d399, side: THREE.DoubleSide, transparent: true, opacity: 0.85, depthTest: false });
    const beaconGeo = new THREE.CylinderGeometry(0.18, 0.45, 5.5, 10, 1, true);

    for (const b of this.sim.buildings) {
      if (b.kind === 'S_POWER' || b.kind === 'S_PYLON' || b.kind === 'S_WATER' || b.kind === 'S_METRO') {
        const mat = b.kind === 'S_WATER' ? matWatR : b.kind === 'S_METRO' ? matMetR : matPowR;
        const r = new THREE.Mesh(ringGeo, mat);
        r.position.set((b.x + 0.5) * TILE, 0.35, (b.y + 0.5) * TILE);
        r.renderOrder = 11;
        this.utilityGroup.add(r);
        if (b.kind === 'S_METRO') {
          const col = new THREE.Mesh(beaconGeo, matMetR);
          col.position.set((b.x + 0.5) * TILE, 2.8, (b.y + 0.5) * TILE);
          col.renderOrder = 11;
          this.utilityGroup.add(col);
        }
      }
    }

    // 断电/缺水红色告警光柱
    if (alertBlds.length) {
      const aGeo = new THREE.CylinderGeometry(0.22, 0.42, 4.8, 8);
      const aMat = new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.72 });
      const inst = new THREE.InstancedMesh(aGeo, aMat, alertBlds.length);
      alertBlds.forEach((b, i) => {
        dummy.position.set((b.x + 0.5) * TILE, 2.5, (b.y + 0.5) * TILE);
        dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      });
      this.utilityGroup.add(inst);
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

    // 同步 3D 红绿灯柱的红绿灯相位（与物理停车 100% 同步！）
    const ewGreen = Math.floor(this.sim.time / 4.0) % 2 === 0;
    this.tlMatEW.color.setHex(ewGreen ? 0x22c55e : 0xef4444);
    this.tlMatNS.color.setHex(ewGreen ? 0xef4444 : 0x22c55e);

    if (this.sim.dirtyRoads) this.rebuildRoads();
    if (this.sim.dirtyBuildings) this.rebuildBuildings();
    if (this.sim.dirtyTransit) this.rebuildTransit();
    if (this.sim.dirtyTerrain) this.rebuildZones();
    if (this.sim.dirtyTrees) this.rebuildTrees();

    this._updateSmoke(this.elapsed);
    this._updatePedestrians(this.elapsed);
    this.syncVehicles(dt);
    this.syncTrains();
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
