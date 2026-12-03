import * as THREE from 'three';

// ============================================================================
// Shaders.js — 写实城市级自定义 GLSL 着色器套件
// 包含：1) 瑞利/米氏大气散射天空穹顶 + 动态体积云 + 夜景星空
//       2) 物理菲涅尔水波纹河流 Shader（天空反射 + 太阳高光 + 岸边浪花）
//       3) 世界空间玻璃幕墙 Shader（室内景深视差 + 菲涅尔反射 + 黄昏/夜景自动亮灯）
//       4) 世界空间建筑立面 Shader（楼层腰线 + 底层环境光遮蔽 AO + 暖光窗户）
//       5) 三地貌防重复地形 Shader（双尺度噪点消除平铺感 + 陡坡岩石 + 湿润河岸）
//       6) 冷却塔/烟囱上升蒸汽粒子 Shader
// ============================================================================

export function createSkyDomeMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.55, 0.65, 0.45).normalize() },
      uZenithColor: { value: new THREE.Color(0x2563a8) },
      uHorizonColor: { value: new THREE.Color(0xaad6f5) },
      uSunColor: { value: new THREE.Color(0xfff5dc) },
      uNightFactor: { value: 0.0 },
      uSunsetFactor: { value: 0.0 }
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uZenithColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunColor;
      uniform float uNightFactor;
      uniform float uSunsetFactor;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.04;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);
        // 大气梯度（瑞利散射近似）
        vec3 col = mix(uHorizonColor, uZenithColor, pow(h, 0.55));

        // 太阳米氏散射光晕与日盘
        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        float mieGlow = pow(sunDot, 7.0) * (0.35 + uSunsetFactor * 0.65) * (1.0 - uNightFactor);
        float sunDisk = smoothstep(0.9965, 0.9992, sunDot) * (1.0 - uNightFactor);
        col += uSunColor * (mieGlow + sunDisk * 2.2);

        // 柔和程序化漂浮云层
        if (dir.y > 0.03) {
          vec2 uv = dir.xz / (dir.y + 0.18) * 1.45 + vec2(uTime * 0.008, uTime * 0.003);
          float c = fbm(uv);
          float cloudMask = smoothstep(0.50, 0.78, c) * smoothstep(0.03, 0.24, dir.y);
          vec3 cloudLit = mix(vec3(0.98, 0.99, 1.0), vec3(1.0, 0.72, 0.52), uSunsetFactor);
          cloudLit = mix(cloudLit, vec3(0.14, 0.19, 0.29), uNightFactor);
          vec3 cloudShade = mix(vec3(0.70, 0.79, 0.90), vec3(0.55, 0.36, 0.42), uSunsetFactor);
          cloudShade = mix(cloudShade, vec3(0.07, 0.10, 0.16), uNightFactor);
          float sunEdge = pow(sunDot, 3.0) * (1.0 - uNightFactor);
          vec3 cloudCol = mix(cloudShade, cloudLit, clamp(0.45 + sunEdge * 0.65, 0.0, 1.0));
          col = mix(col, cloudCol, cloudMask * 0.68);
        }

        // 夜景微闪烁星点
        if (uNightFactor > 0.15 && dir.y > 0.12) {
          vec2 starGrid = floor(dir.xz / (dir.y + 0.1) * 140.0);
          float s = hash(starGrid);
          if (s > 0.994) {
            float tw = 0.65 + 0.35 * sin(uTime * 2.4 + s * 60.0);
            col += vec3(0.85, 0.92, 1.0) * tw * uNightFactor * smoothstep(0.12, 0.4, dir.y);
          }
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `
  });
}

export function createWaterMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.55, 0.65, 0.45).normalize() },
      uSunColor: { value: new THREE.Color(0xfff4d8) },
      uSkyColor: { value: new THREE.Color(0x88c4ee) },
      uDeepColor: { value: new THREE.Color(0x0c3f66) },
      uShallowColor: { value: new THREE.Color(0x1f7ba3) },
      uFogColor: { value: new THREE.Color(0x9bd0f0) },
      uFogDensity: { value: 0.0021 }
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vWave;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float w1 = sin(wp.x * 0.55 + uTime * 1.4) * cos(wp.z * 0.32 - uTime * 1.1);
        float w2 = sin(wp.x * 1.3 - wp.z * 0.9 + uTime * 2.1) * 0.4;
        vWave = (w1 + w2) * 0.045;
        wp.y += vWave;
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyColor;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vWorldPos;
      varying float vWave;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }

      void main() {
        vec2 p = vWorldPos.xz;
        // 双层交错水流法线扰动（真实水面波光）
        float n1 = noise(p * 0.75 + vec2(0.0, uTime * 0.55));
        float n2 = noise(p * 1.65 - vec2(uTime * 0.25, -uTime * 0.85));
        float nx = (noise((p + vec2(0.12, 0.0)) * 1.2 + vec2(0.0, uTime * 0.7)) - n1) * 0.42;
        float nz = (noise((p + vec2(0.0, 0.12)) * 1.2 - vec2(0.0, uTime * 0.7)) - n2) * 0.42;
        vec3 N = normalize(vec3(nx, 1.0, nz));

        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);

        // Schlick 菲涅尔反射
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.6);
        fresnel = clamp(0.12 + fresnel * 0.82, 0.0, 0.95);

        // 河道中心深蓝、近岸浅青渐变
        float rc = (66.0 + sin((p.y * 0.5) * 0.068) * 4.5 + cos((p.y * 0.5) * 0.03) * 1.5) * 2.0;
        float edgeDist = clamp(abs(p.x - rc) / 6.2, 0.0, 1.0);
        vec3 waterBody = mix(uDeepColor, uShallowColor, pow(edgeDist, 1.5));

        // 天空倒影 + 锐利太阳镜面波光
        vec3 col = mix(waterBody, uSkyColor, fresnel * 0.78);
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 110.0) * 1.65 + pow(max(dot(N, H), 0.0), 22.0) * 0.22;
        col += uSunColor * spec;

        // 柔和岸边白色水沫
        float foam = smoothstep(0.78, 0.98, edgeDist) * smoothstep(0.35, 0.75, n1 * 0.6 + n2 * 0.5);
        col = mix(col, vec3(0.86, 0.94, 0.98), foam * 0.55);

        // 指数雾融合
        float dist = length(cameraPosition - vWorldPos);
        float fogFactor = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, 0.93);
      }
    `
  });
}

// 世界空间玻璃幕墙 PBR Shader：自动生成摩天楼/商业立面格栅、室内纵深感、菲涅尔天空反射与夜景暖光！
export function createGlassCurtainMaterial(sharedUniforms) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.12,
    metalness: 0.72,
    envMapIntensity: 1.45
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = sharedUniforms.uNight;
    shader.uniforms.uSunset = sharedUniforms.uSunset;
    shader.uniforms.uSunDir = sharedUniforms.uSunDir;
    shader.uniforms.uSkyTint = sharedUniforms.uSkyTint;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vArchWorldPos;
        varying vec3 vArchWorldNormal;
      `)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 archWp = modelMatrix * vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          archWp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        #endif
        vArchWorldPos = archWp.xyz;
        mat3 archNm = mat3(modelMatrix);
        #ifdef USE_INSTANCING
          archNm = mat3(modelMatrix * instanceMatrix);
        #endif
        vArchWorldNormal = normalize(archNm * objectNormal);
      `);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uNight;
        uniform float uSunset;
        uniform vec3 uSunDir;
        uniform vec3 uSkyTint;
        varying vec3 vArchWorldPos;
        varying vec3 vArchWorldNormal;

        float archHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 nAbs = abs(vArchWorldNormal);
        // 只在建筑侧墙绘制玻璃幕墙格栅，屋顶保持深灰金属
        if (nAbs.y < 0.7) {
          float horiz = nAbs.x > nAbs.z ? vArchWorldPos.z : vArchWorldPos.x;
          vec2 cell = vec2(horiz * 2.15, vArchWorldPos.y * 1.55);
          vec2 f = fract(cell);
          vec2 id = floor(cell);

          float frameX = step(0.08, f.x) * step(f.x, 0.92);
          float frameY = step(0.14, f.y) * step(f.y, 0.88);
          float isGlass = frameX * frameY;

          // 每扇窗随机百叶窗/室内明暗深度
          float rnd = archHash(id + floor(vArchWorldPos.xz * 0.25) * 13.7);
          float blind = smoothstep(0.2, 0.85, f.y + (rnd - 0.5) * 0.55);
          vec3 glassCol = mix(diffuseColor.rgb * 0.52, diffuseColor.rgb * 1.15, blind);
          // 顶部越靠近天空越亮（微弱垂直 AO）
          float ao = clamp(0.68 + vArchWorldPos.y * 0.055, 0.68, 1.08);
          vec3 frameCol = vec3(0.18, 0.22, 0.27);
          diffuseColor.rgb = mix(frameCol, glassCol, isGlass) * ao;
        } else {
          diffuseColor.rgb = vec3(0.24, 0.27, 0.31);
        }
      `)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 nAbsE = abs(vArchWorldNormal);
        if (nAbsE.y < 0.7) {
          float horizE = nAbsE.x > nAbsE.z ? vArchWorldPos.z : vArchWorldPos.x;
          vec2 cellE = vec2(horizE * 2.15, vArchWorldPos.y * 1.55);
          vec2 fE = fract(cellE);
          vec2 idE = floor(cellE);
          float isGlassE = step(0.09, fE.x) * step(fE.x, 0.91) * step(0.15, fE.y) * step(fE.y, 0.87);
          float rRoom = archHash(idE + floor(vArchWorldPos.xz * 0.5) * 7.3);

          // 菲涅尔天空高光反射
          vec3 V = normalize(cameraPosition - vArchWorldPos);
          float fres = pow(1.0 - max(dot(normalize(vArchWorldNormal), V), 0.0), 3.0);
          totalEmissiveRadiance += uSkyTint * fres * isGlassE * (0.28 + uSunset * 0.35) * (1.0 - uNight * 0.75);

          // 黄昏/夜景室内随机亮灯（暖金写字楼 + 柔白办公光）
          float dusk = clamp(uSunset * 0.55 + uNight * 1.15, 0.0, 1.0);
          float litProb = step(0.36, rRoom);
          vec3 warmCol = mix(vec3(1.0, 0.78, 0.42), vec3(0.76, 0.89, 1.0), step(0.76, rRoom));
          totalEmissiveRadiance += warmCol * isGlassE * litProb * dusk * (0.55 + rRoom * 0.65);
        }
      `);
  };
  return mat;
}

// 世界空间住宅/公寓/商业实体墙 Shader：自动带微颗粒墙面质感、层间腰线、底层环境光遮蔽与暖光窗户！
export function createArchitecturalWallMaterial(sharedUniforms, opts = {}) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: opts.roughness ?? 0.74,
    metalness: opts.metalness ?? 0.06,
    envMapIntensity: 0.75
  });
  const winFreqX = opts.winFreqX ?? 2.3;
  const winFreqY = opts.winFreqY ?? 1.45;
  const hasWindows = opts.hasWindows !== false;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = sharedUniforms.uNight;
    shader.uniforms.uSunset = sharedUniforms.uSunset;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWallWorldPos;
        varying vec3 vWallWorldNormal;
      `)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 wallWp = modelMatrix * vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wallWp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        #endif
        vWallWorldPos = wallWp.xyz;
        mat3 wallNm = mat3(modelMatrix);
        #ifdef USE_INSTANCING
          wallNm = mat3(modelMatrix * instanceMatrix);
        #endif
        vWallWorldNormal = normalize(wallNm * objectNormal);
      `);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uNight;
        uniform float uSunset;
        varying vec3 vWallWorldPos;
        varying vec3 vWallWorldNormal;
        float wHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 nA = abs(vWallWorldNormal);
        // 建筑近地环境光遮蔽 AO + 轻微石材/灰泥纹理噪点
        float streetAO = clamp(0.74 + vWallWorldPos.y * 0.085, 0.74, 1.04);
        float grain = (wHash(floor(vWallWorldPos.xz * 8.0 + vWallWorldPos.y * 8.0)) - 0.5) * 0.06;
        vec3 baseCol = diffuseColor.rgb * streetAO + grain;

        if (${hasWindows ? 'true' : 'false'} && nA.y < 0.7 && vWallWorldPos.y > 0.25) {
          float hx = nA.x > nA.z ? vWallWorldPos.z : vWallWorldPos.x;
          vec2 cell = vec2(hx * ${winFreqX.toFixed(2)}, vWallWorldPos.y * ${winFreqY.toFixed(2)});
          vec2 f = fract(cell);
          vec2 id = floor(cell);
          // 浅色楼层腰线
          float ledge = 1.0 - smoothstep(0.0, 0.08, f.y);
          baseCol = mix(baseCol, baseCol * 0.84, ledge * 0.65);

          // 凹陷玻璃窗框
          float win = step(0.24, f.x) * step(f.x, 0.76) * step(0.24, f.y) * step(f.y, 0.78);
          float sill = step(0.20, f.x) * step(f.x, 0.80) * step(0.18, f.y) * step(f.y, 0.25);
          float rW = wHash(id + floor(vWallWorldPos.xz * 0.5) * 9.1);
          vec3 glassDark = mix(vec3(0.13, 0.22, 0.30), vec3(0.22, 0.34, 0.44), rW * 0.6);
          baseCol = mix(baseCol, vec3(0.88, 0.87, 0.85), sill * 0.7);
          baseCol = mix(baseCol, glassDark, win);
        }
        diffuseColor.rgb = baseCol;
      `)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (${hasWindows ? 'true' : 'false'}) {
          vec3 nAE = abs(vWallWorldNormal);
          if (nAE.y < 0.7 && vWallWorldPos.y > 0.25) {
            float hxE = nAE.x > nAE.z ? vWallWorldPos.z : vWallWorldPos.x;
            vec2 cellE = vec2(hxE * ${winFreqX.toFixed(2)}, vWallWorldPos.y * ${winFreqY.toFixed(2)});
            vec2 fE = fract(cellE);
            vec2 idE = floor(cellE);
            float winE = step(0.26, fE.x) * step(fE.x, 0.74) * step(0.26, fE.y) * step(fE.y, 0.76);
            float rRoom = wHash(idE + floor(vWallWorldPos.xz * 0.5) * 11.3);
            float dusk = clamp(uSunset * 0.5 + uNight * 1.15, 0.0, 1.0);
            float isLit = step(0.42, rRoom);
            vec3 homeGlow = mix(vec3(1.0, 0.72, 0.34), vec3(1.0, 0.88, 0.64), rRoom);
            totalEmissiveRadiance += homeGlow * winE * isLit * dusk * 0.95;
          }
        }
      `);
  };
  return mat;
}

// 写实三地貌防平铺地形 PBR Shader（512px 草地微法线 + 双尺度草甸变化 + 陡坡岩壁 + 湿润河岸）
export function createRealisticTerrainMaterial(grassTex, grassNormalTex = null) {
  const mat = new THREE.MeshStandardMaterial({
    map: grassTex,
    normalMap: grassNormalTex || null,
    normalScale: new THREE.Vector2(0.85, 0.85),
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.02
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vTerPos;
        varying vec3 vTerNormal;
      `)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vTerPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vTerNormal = normalize(mat3(modelMatrix) * objectNormal);
      `);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vTerPos;
        varying vec3 vTerNormal;
        float tHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float tNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(tHash(i), tHash(i + vec2(1.0, 0.0)), f.x),
                     mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // 纪元风格油画感田园草甸宏观色差（彻底消除平铺重复）
        float macro = tNoise(vTerPos.xz * 0.028);
        float med = tNoise(vTerPos.xz * 0.12);
        float micro = tNoise(vTerPos.xz * 0.55);
        vec3 lushShift = mix(vec3(0.82, 0.89, 0.78), vec3(1.10, 1.01, 0.82), macro * 0.7 + med * 0.3);
        diffuseColor.rgb *= lushShift * (0.92 + micro * 0.16);

        // 陡峭山坡自然露出风化灰褐岩壁
        float slope = 1.0 - clamp(vTerNormal.y, 0.0, 1.0);
        float rockMask = smoothstep(0.12, 0.34, slope) * smoothstep(0.35, 1.6, vTerPos.y);
        vec3 rockCol = mix(vec3(0.35, 0.34, 0.31), vec3(0.50, 0.47, 0.42), micro);
        diffuseColor.rgb = mix(diffuseColor.rgb, rockCol, rockMask * 0.88);

        // 近水面潮湿鹅卵石与泥沙岸线
        float wetMask = 1.0 - smoothstep(-0.35, 0.22, vTerPos.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.38, 0.31), wetMask * 0.65);
      `);
  };
  return mat;
}

// 纪元建筑砌体 Shader 增强：增加接地环境光遮蔽（AO）、建筑底部风化微暗与跨楼微色差
export function applyAnnoMasonryShader(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vAnnoWPos;
      `)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 aWp = modelMatrix * vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          aWp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        #endif
        vAnnoWPos = aWp.xyz;
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vAnnoWPos;
        float aHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        // 建筑近地环境光遮蔽（贴近地面略沉稳，顶部迎天略通透，彻底消除“飘在地上”的塑料感）
        float groundAO = smoothstep(0.0, 1.3, vAnnoWPos.y) * 0.24 + 0.76;
        // 细微岁月风化斑驳感
        float stain = (aHash(floor(vAnnoWPos.xz * 3.0 + vAnnoWPos.y * 2.0)) - 0.5) * 0.05;
        diffuseColor.rgb = diffuseColor.rgb * groundAO + stain;
      `);
  };
  return mat;
}

// 纪元雕花窗格与摩天楼玻璃 Shader：白天呈现清晰天空菲涅尔反射与窗棂层次，黄昏/夜景自动亮起温暖室光！
export function createAnnoGlassMaterial(sharedUniforms) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0x264458,
    roughness: 0.09,
    metalness: 0.70,
    envMapIntensity: 1.55
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = sharedUniforms.uNight;
    shader.uniforms.uSunset = sharedUniforms.uSunset;
    shader.uniforms.uSkyTint = sharedUniforms.uSkyTint;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vGlassWPos;
        varying vec3 vGlassWNorm;
      `)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 gWp = modelMatrix * vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          gWp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        #endif
        vGlassWPos = gWp.xyz;
        mat3 gNm = mat3(modelMatrix);
        #ifdef USE_INSTANCING
          gNm = mat3(modelMatrix * instanceMatrix);
        #endif
        vGlassWNorm = normalize(gNm * objectNormal);
      `);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uNight;
        uniform float uSunset;
        uniform vec3 uSkyTint;
        varying vec3 vGlassWPos;
        varying vec3 vGlassWNorm;
        float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 nA = abs(vGlassWNorm);
        float hx = nA.x > nA.z ? vGlassWPos.z : vGlassWPos.x;
        vec2 cell = vec2(hx * 2.8, vGlassWPos.y * 2.1);
        vec2 f = fract(cell);
        vec2 id = floor(cell);
        float mullion = step(0.08, f.x) * step(f.x, 0.92) * step(0.11, f.y) * step(f.y, 0.89);
        float rnd = gHash(id + floor(vGlassWPos.xz * 0.5) * 17.3);
        vec3 depthTint = mix(vec3(0.10, 0.19, 0.27), vec3(0.24, 0.36, 0.46), rnd * 0.75);
        diffuseColor.rgb = mix(vec3(0.16, 0.18, 0.20), depthTint, mullion);
      `)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 nAE = abs(vGlassWNorm);
        float hxE = nAE.x > nAE.z ? vGlassWPos.z : vGlassWPos.x;
        vec2 cellE = vec2(hxE * 2.8, vGlassWPos.y * 2.1);
        vec2 fE = fract(cellE);
        vec2 idE = floor(cellE);
        float isPane = step(0.09, fE.x) * step(fE.x, 0.91) * step(0.12, fE.y) * step(fE.y, 0.88);
        float rRoom = gHash(idE + floor(vGlassWPos.xz * 0.5) * 19.7);

        // 真实菲涅尔天空高光
        vec3 V = normalize(cameraPosition - vGlassWPos);
        float fres = pow(1.0 - max(dot(normalize(vGlassWNorm), V), 0.0), 3.2);
        totalEmissiveRadiance += uSkyTint * fres * isPane * (0.28 + uSunset * 0.42) * (1.0 - uNight * 0.78);

        // 纪元经典暖琥珀色室内灯光（黄昏半亮、夜景璀璨！）
        float dusk = clamp(uSunset * 0.60 + uNight * 1.25, 0.0, 1.0);
        float lit = step(0.32, rRoom);
        vec3 warmGlow = mix(vec3(1.0, 0.68, 0.28), vec3(1.0, 0.88, 0.58), rRoom);
        totalEmissiveRadiance += warmGlow * isPane * lit * dusk * (0.62 + rRoom * 0.68);
      `);
  };
  return mat;
}

// 写实沥青路面微颗粒 + 黄昏湿润镜面高光 Shader
export function enhanceRoadMaterial(mat, sharedUniforms) {
  mat.roughness = 0.80;
  mat.metalness = 0.06;
  mat.envMapIntensity = 0.55;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSunset = sharedUniforms.uSunset;
    shader.uniforms.uNight = sharedUniforms.uNight;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRoadWPos;
      `)
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 rWp = modelMatrix * vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          rWp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        #endif
        vRoadWPos = rWp.xyz;
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uSunset;
        uniform float uNight;
        varying vec3 vRoadWPos;
        float rHash(vec2 p) { return fract(sin(dot(p, vec2(41.1, 289.7))) * 43758.5453); }
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float wear = rHash(floor(vRoadWPos.xz * 2.5));
        roughnessFactor = clamp(roughnessFactor - (uSunset * 0.16 + uNight * 0.22) + (wear - 0.5) * 0.12, 0.30, 0.95);
      `);
  };
  return mat;
}
