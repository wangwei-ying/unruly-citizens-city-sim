// ============================================================================
// AIMayor.js — 120×120 3D 城市模拟器进阶自主 AI 市长
// 升级：1) 跨河架设 6 车道大桥并开发东岸新城 + 东岸高速互通
//       2) 高阶治堵：3D 环岛改造 + 建公交总站上线实体公交大巴
//       3) 3 种性格差异 + 透明诊断评分队列 + 15秒完工复盘
// ============================================================================

import { HIGHWAY_Y, ROAD_TYPES, BUILDING_SPECS } from './CitySim.js';

export const MAYOR_PROFILES = {
  azhe: {
    id: 'azhe', name: '严谨规划师「阿哲」', emoji: '🤓',
    diagInterval: 2.6, buildStepTime: 0.14, prefersHierarchy: true, blockSpacing: 6,
    desc: '严谨分层规划：拓宽6车道、改建3D环岛、建公交总站、增开工业高速口，并跨河开发东岸新城！'
  },
  xiaowang: {
    id: 'xiaowang', name: '萌新新手「小王」', emoji: '👦',
    diagInterval: 3.4, buildStepTime: 0.22, prefersHierarchy: false, blockSpacing: 4,
    desc: '爱铺便宜窄网格 2 车道、不懂环岛与客货分离，极易在西岸就把自己玩堵。'
  },
  laozhou: {
    id: 'laozhou', name: '扩张狂魔「老周」', emoji: '💼',
    diagInterval: 2.0, buildStepTime: 0.11, prefersHierarchy: true, blockSpacing: 6,
    desc: '激进扩张双岸大都市，疯狂划区赚钱、大面积升级6车道与双公交枢纽。'
  }
};

export class AIMayor {
  constructor(sim, profileId = 'azhe') {
    this.sim = sim;
    this.enabled = true;
    this.setProfile(profileId);
    this.reset();
  }

  setProfile(profileId) {
    this.profile = MAYOR_PROFILES[profileId] || MAYOR_PROFILES.azhe;
  }

  reset() {
    this.phase = 'diagnose';
    this.diagTimer = 1.0;
    this.diagQueue = [];
    this.project = null;
    this.pendingAudits = [];
    this.lastAudit = '📊 工程复盘：尚无已完工项目';
    this.logs = [];
    this.cursor = { x: 28, y: 22, active: false, tool: '' };
    this.quote = `“${this.profile.name}就位！俯瞰 120×120 双河谷地，开始全局规划！”`;
    this.buildsDone = 0;
    this.auditSuccess = 0;
    this.auditFail = 0;
    this.demand = { R: 65, C: 40, I: 40 };
    this.cooldowns = new Map();
    this.eastBridgeBuilt = false;
  }

  _log(msg, kind = 'ai') {
    this.logs.unshift({ t: this.sim.time, msg, kind });
    if (this.logs.length > 24) this.logs.pop();
  }

  _updateDemand() {
    let rCnt = 0, cCnt = 0, iCnt = 0;
    for (const b of this.sim.buildings) {
      if (b.state !== 'normal') continue;
      if (b.kind.startsWith('R')) rCnt += b.kind === 'R2' ? 2 : 1;
      else if (b.kind.startsWith('C')) cCnt += b.kind === 'C2' ? 2 : 1;
      else if (b.kind.startsWith('I')) iCnt += 1;
    }
    const jobs = cCnt * 1.1 + iCnt * 1.4;
    this.demand.R = Math.max(0, Math.min(100, Math.round(55 + (jobs - rCnt) * 2.0 + (rCnt < 16 ? 35 : 0))));
    this.demand.C = Math.max(0, Math.min(100, Math.round(35 + (rCnt * 0.55 - cCnt) * 2.8)));
    this.demand.I = Math.max(0, Math.min(100, Math.round(35 + (cCnt * 0.85 - iCnt) * 3.0 + this.sim.stats.outOfGoodsShops * 5)));
  }

  _hasEastBridge() {
    for (let y = 16; y < 80; y++) {
      const rc = Math.round(this.sim.riverCenterAt(y));
      if (this.sim.isRoad(rc, y)) return true;
    }
    return false;
  }

  diagnose() {
    const sim = this.sim;
    this._updateDemand();
    const candidates = [];
    const onCd = (id) => (this.cooldowns.get(id) || 0) > 0;
    const hasEastBridge = this._hasEastBridge();

    // ========== 1. 电力诊断 ==========
    const mwPct = sim.powerCap > 0 ? (sim.powerLoad / sim.powerCap) * 100 : 200;
    if ((mwPct >= 85 || sim.powerCap < 100) && !onCd('build_power')) {
      const spot = this._findServiceSpot('power');
      if (spot) {
        candidates.push({
          score: mwPct >= 100 ? 99 : 84,
          category: 'power',
          label: `⚡ 电网负荷 ${Math.round(mwPct)}% (${sim.powerLoad}/${sim.powerCap}MW)`,
          project: {
            id: 'build_power', name: '新建发电厂 (+200MW)', tool: '⚡建电厂',
            reason: `当前负荷 ${sim.powerLoad}/${sim.powerCap}MW 逼近上限`,
            cost: BUILDING_SPECS.S_POWER.cost,
            tiles: [{ x: spot.x, y: spot.y, action: 'building', kind: 'S_POWER' }],
            auditKind: 'power'
          }
        });
      }
    }

    // ========== 1B. 供水水网诊断 ==========
    const waterPct = sim.waterCap > 0 ? (sim.waterLoad / sim.waterCap) * 100 : 200;
    if ((waterPct >= 85 || sim.waterCap < 120 || sim.unwateredCount >= 8) && !onCd('build_water')) {
      const spot = this._findServiceSpot('water');
      if (spot) {
        candidates.push({
          score: waterPct >= 100 ? 98 : 83,
          category: 'water',
          label: `💧 水网负荷 ${Math.round(waterPct)}% (${sim.waterLoad}/${sim.waterCap}m³)`,
          project: {
            id: 'build_water', name: '新建河岸水泵站 (+260m³)', tool: '💧建水泵',
            reason: `当前供水 ${sim.waterLoad}/${sim.waterCap}m³ 紧张，沿河增设取水泵站`,
            cost: BUILDING_SPECS.S_WATER.cost,
            tiles: [{ x: spot.x, y: spot.y, action: 'building', kind: 'S_WATER' }],
            auditKind: 'water'
          }
        });
      }
    }

    // ========== 2. 真实交通分层治堵（6车道 + 3D环岛 + 公交总站 + 第二高速口） ==========
    const hwJammed = sim.vehicles.filter(v => v.waitTime >= 2.6 && v.path[v.idx]?.y === HIGHWAY_Y).length;
    const totalJammed = sim.vehicles.filter(v => v.waitTime >= 2.6).length;
    const flow = sim.trafficFlow;

    if (flow < 78 || hwJammed >= 4 || totalJammed >= 32) {
      const jamScore = Math.min(96, Math.round((88 - flow) * 1.35 + hwJammed * 1.8));

      // 2A. 改建 3D 环岛（针对最堵的十字路口直接升级无灯环岛枢纽！）
      if (this.profile.prefersHierarchy && !onCd('build_roundabout')) {
        const worstInter = this._findWorstIntersection();
        if (worstInter) {
          candidates.push({
            score: Math.min(95, jamScore + 11),
            category: 'traffic',
            label: `🔄 路口(${worstInter.x},${worstInter.y}) 顶牛积压`,
            project: {
              id: 'build_roundabout',
              name: `将路口(${worstInter.x},${worstInter.y})改建为 3D 环岛`,
              tool: '🔄建环岛',
              reason: '消除红绿灯停启，将瓶颈路口升级为无灯环岛枢纽',
              cost: 420,
              tiles: [{ x: worstInter.x, y: worstInter.y, action: 'roundabout' }],
              auditKind: 'traffic'
            }
          });
        }
      }

      // 2B. 建设【公交总站】上线实体 3D 公交大巴，直接削减 28%~44% 私家车！
      const busHubs = sim.buildings.filter(b => b.kind === 'S_BUS').length;
      if (this.profile.prefersHierarchy && busHubs < 2 && sim.population >= 1000 && !onCd('build_bus')) {
        const spot = this._findServiceSpot('service', { x: busHubs === 0 ? 28 : 84, y: 28 });
        if (spot) {
          candidates.push({
            score: Math.min(94, jamScore + 10),
            category: 'traffic',
            label: `🚌 私家车过多(${sim.vehicles.length}辆)，亟需公共交通`,
            project: {
              id: 'build_bus', name: '新建【公交总站】(削减30%私家车)', tool: '🚌建公交',
              reason: '上线实体公交车环线，显著降低通勤私家车密度',
              cost: BUILDING_SPECS.S_BUS.cost,
              tiles: [{ x: spot.x, y: spot.y, action: 'building', kind: 'S_BUS' }],
              auditKind: 'traffic'
            }
          });
        }
      }

      // 2C. 拓宽最堵主干走廊至 6 车道
      const corridor = this._findWorstRoadCorridor();
      if (corridor && !onCd(`upgrade_${corridor.id}`)) {
        const targetType = this.profile.prefersHierarchy ? 'road6' : (corridor.avgLanes < 2 ? 'road4' : 'road6');
        const upTiles = corridor.tiles.filter(t => sim.grid[t.y][t.x].lanes < ROAD_TYPES[targetType].lanes);
        if (upTiles.length >= 2) {
          const cost = upTiles.reduce((s, t) => s + ROAD_TYPES[targetType].cost * (sim.grid[t.y][t.x].isBridge ? 2.2 : 1), 0);
          candidates.push({
            score: Math.min(96, jamScore + 13),
            category: 'traffic',
            label: `🚦 ${corridor.name} 堵死 (${corridor.jammed}辆)`,
            project: {
              id: `upgrade_${corridor.id}`,
              name: `拓宽${corridor.name}至${ROAD_TYPES[targetType].name}`,
              tool: '🛣️拓宽6道',
              reason: `走廊积压 ${corridor.jammed} 辆车（高速回堵 ${hwJammed} 辆）`,
              cost: Math.round(cost),
              tiles: upTiles.map(t => ({ x: t.x, y: t.y, action: 'road', roadType: targetType })),
              auditKind: 'traffic'
            }
          });
        }
      }

      // 2D. 增开第二高速出入口（客货分离）
      if (this.profile.prefersHierarchy && this._countWestHighwayExits() < 2 && (hwJammed >= 4 || flow < 68) && !onCd('second_exit')) {
        const exitX = this._pickNewWestExitX();
        if (exitX !== null) {
          const tiles = [];
          for (let y = HIGHWAY_Y + 1; y <= 46; y++) {
            if (!sim.buildingMap.has(`${exitX},${y}`) && sim.grid[y][exitX].terrain !== 'hill' && sim.grid[y][exitX].lanes < 3) {
              tiles.push({ x: exitX, y, action: 'road', roadType: 'road6' });
            }
          }
          for (const cy of [20, 32, 44]) {
            for (let x = Math.min(exitX, 38); x <= Math.max(exitX, 38); x++) {
              if (!sim.isRoad(x, cy) && !sim.buildingMap.has(`${x},${cy}`)) tiles.push({ x, y: cy, action: 'road', roadType: 'road4' });
            }
          }
          if (tiles.length >= 6) {
            const cost = tiles.reduce((s, t) => s + ROAD_TYPES[t.roadType].cost, 0);
            candidates.push({
              score: Math.min(97, jamScore + 15),
              category: 'traffic',
              label: `🛣️ 西岸单高速口过载 (回堵${hwJammed}辆)`,
              project: {
                id: 'second_exit', name: `增开 x=${exitX} 第二高速口(客货分离)`, tool: '🌉新高速口',
                reason: '西岸单高速口承载极限，增开工业货运专用通道',
                cost: Math.round(cost), tiles, auditKind: 'traffic'
              }
            });
          }
        }
      }
    }

    // ========== 3. 废弃建筑清理 ==========
    const abandoned = sim.buildings.filter(b => b.state === 'abandoned');
    if (abandoned.length >= 3 && !onCd('clear_abandoned')) {
      const batch = abandoned.slice(0, 8);
      candidates.push({
        score: Math.min(86, 46 + abandoned.length * 2.5),
        category: 'renewal',
        label: `🏚️ 清理 ${abandoned.length} 栋废弃建筑`,
        project: {
          id: 'clear_abandoned', name: `推土机清理 ${batch.length} 栋废楼`, tool: '🚜清废楼',
          reason: '清理废弃建筑恢复税基与美观',
          cost: batch.length * 20,
          tiles: batch.map(b => ({ x: b.x, y: b.y, action: 'bulldoze' })),
          auditKind: 'renewal'
        }
      });
    }

    // ========== 4. 垃圾厂 / 火葬场 / 主动公交总站 ==========
    const busHubsAll = sim.buildings.filter(b => b.kind === 'S_BUS').length;
    if (this.profile.prefersHierarchy && busHubsAll < 2 && sim.population >= 1300 && !onCd('build_bus') && !candidates.some(c => c.project.id === 'build_bus')) {
      const spot = this._findServiceSpot('service', { x: busHubsAll === 0 ? 28 : (hasEastBridge ? 86 : 38), y: 28 });
      if (spot) {
        candidates.push({
          score: 79,
          category: 'traffic',
          label: `🚌 人口破 ${sim.population}，筹建城市公交总站`,
          project: {
            id: 'build_bus', name: `新建第${busHubsAll + 1}座【公交总站】(削减私家车)`, tool: '🚌建公交',
            reason: '人口攀升，提前上线公交大巴环线降低道路负荷',
            cost: BUILDING_SPECS.S_BUS.cost,
            tiles: [{ x: spot.x, y: spot.y, action: 'building', kind: 'S_BUS' }],
            auditKind: 'traffic'
          }
        });
      }
    }

    const trashAlerts = sim.buildings.filter(b => b.state === 'normal' && b.trash >= 72);
    const trashDepots = sim.buildings.filter(b => b.kind === 'S_TRASH').length;
    if ((trashAlerts.length >= 6 || (sim.buildings.length > 18 && trashDepots === 0)) && trashDepots < 10 && !onCd('build_trash')) {
      const spot = this._findServiceSpot('service', trashAlerts[0] || sim.buildings[0]);
      if (spot) {
        candidates.push({
          score: Math.min(90, 58 + trashAlerts.length * 3),
          category: 'service',
          label: `🗑️ ${trashAlerts.length} 栋垃圾告急`,
          project: {
            id: 'build_trash', name: '新建垃圾处理厂 (+6垃圾车)', tool: '🗑️垃圾厂',
            reason: `当前 ${trashAlerts.length} 栋积压`,
            cost: BUILDING_SPECS.S_TRASH.cost,
            tiles: [{ x: spot.x, y: spot.y, action: 'building', kind: 'S_TRASH' }],
            auditKind: 'service'
          }
        });
      }
    }

    const deathAlerts = sim.buildings.filter(b => b.state === 'normal' && b.deceased > 0);
    const deathDepots = sim.buildings.filter(b => b.kind === 'S_DEATH').length;
    if ((deathAlerts.length >= 4 || (sim.population >= 320 && deathDepots === 0)) && deathDepots < 8 && !onCd('build_death')) {
      const spot = this._findServiceSpot('service', deathAlerts[0] || sim.buildings[0]);
      if (spot) {
        candidates.push({
          score: Math.min(91, 60 + deathAlerts.length * 4),
          category: 'service',
          label: `⚰️ ${deathAlerts.length} 栋等待灵车`,
          project: {
            id: 'build_death', name: '新建火葬场 (+6灵车)', tool: '⚰️火葬场',
            reason: `${deathAlerts.length} 处遗体等待接运`,
            cost: BUILDING_SPECS.S_DEATH.cost,
            tiles: [{ x: spot.x, y: spot.y, action: 'building', kind: 'S_DEATH' }],
            auditKind: 'service'
          }
        });
      }
    }

    // ========== 4B. 市政公共设施（医院、消防、警署、皇家学院，按人口阶梯建设并严控财政盈余） ==========
    if (sim.lastCashflow >= 40) {
      const civicDefs = [
        { kind: 'S_HOSPITAL', id: 'build_hospital', minPop: 900,  stepPop: 2400, tool: '🏥建医院', name: '新建市立医院',   score: 76 },
        { kind: 'S_FIRE',     id: 'build_fire',     minPop: 1100, stepPop: 2600, tool: '🚒建消防', name: '新建消防总局',   score: 75 },
        { kind: 'S_POLICE',   id: 'build_police',   minPop: 1300, stepPop: 2800, tool: '🚓建警署', name: '新建市政警署',   score: 74 },
        { kind: 'S_SCHOOL',   id: 'build_school',   minPop: 1500, stepPop: 2800, tool: '🎓建学院', name: '新建皇家学院',   score: 73 }
      ];
      for (const cd of civicDefs) {
        const have = sim.buildings.filter(b => b.kind === cd.kind).length;
        const need = sim.population >= cd.minPop ? Math.min(3, Math.floor(sim.population / cd.stepPop) + 1) : 0;
        const spec = BUILDING_SPECS[cd.kind];
        if (have < need && sim.treasury >= spec.cost + 800 && !onCd(cd.id)) {
          const anchor = { x: (have % 2 === 1 && hasEastBridge) ? 88 : 30, y: 28 };
          const spot = this._findServiceSpot('service', anchor);
          if (spot) {
            candidates.push({
              score: cd.score,
              category: 'civic',
              label: `${cd.tool} 人口达 ${sim.population}，配套${spec.name}`,
              project: {
                id: cd.id, name: `${cd.name} (提升全市幸福度)`, tool: cd.tool,
                reason: `人口突破 ${cd.minPop}，完善欧式市政公共服务配套`,
                cost: spec.cost,
                tiles: [{ x: spot.x, y: spot.y, action: 'building', kind: cd.kind }],
                auditKind: 'service'
              }
            });
            break;
          }
        }
      }
    }

    // ========== 5. 跨河东进战略：西岸成型后架设跨河 6 车道大桥 + 东岸高速互通！ ==========
    if (!hasEastBridge && sim.population >= 1400 && sim.treasury >= 2600 && flow >= 62 && !onCd('east_bridge')) {
      const bridgeY = 28;
      // 从西岸现有路网最东端一直修跨河 6 车道大桥到东岸 x=86，再连上东岸高速口 x=86!
      let startX = 44;
      for (let x = 58; x >= 28; x--) { if (sim.isRoad(x, bridgeY)) { startX = x; break; } }
      const tiles = [];
      for (let x = startX; x <= 86; x++) {
        if (!sim.buildingMap.has(`${x},${bridgeY}`) && sim.grid[bridgeY][x].lanes < 3) {
          tiles.push({ x, y: bridgeY, action: 'road', roadType: 'road6' });
        }
      }
      // 连接东岸高速互通 x=86 (y=9..28)
      for (let y = HIGHWAY_Y + 1; y < bridgeY; y++) {
        if (!sim.buildingMap.has(`86,${y}`) && sim.grid[y][86].lanes < 3) {
          tiles.push({ x: 86, y, action: 'road', roadType: 'road6' });
        }
      }
      if (tiles.length >= 10) {
        const cost = tiles.reduce((s, t) => s + ROAD_TYPES[t.roadType].cost * (sim.grid[t.y][t.x].terrain === 'water' ? 2.2 : 1), 0);
        candidates.push({
          score: 83,
          category: 'megaproject',
          label: `🌉 启动跨河东进战略：架设东岸大桥 + 东高速互通`,
          project: {
            id: 'east_bridge',
            name: '跨河东进大工程：6车道跨河大桥 + 东岸高速口',
            tool: '🌉跨河大桥',
            reason: `西岸人口突破 ${sim.population}，开辟广阔东岸新城！`,
            cost: Math.round(cost),
            tiles,
            auditKind: 'expand'
          }
        });
      }
    }

    // ========== 6. 持续扩城（西岸 + 跨河后自动延伸至东岸新区！） ==========
    const maxDemand = Math.max(this.demand.R, this.demand.C, this.demand.I);
    if (maxDemand >= 32 && sim.treasury >= 1200 && (flow >= 58 || sim.population < 500)) {
      const exp = this._planNextDistrictBlock(hasEastBridge);
      if (exp) {
        candidates.push({
          score: sim.population < 500 ? 79 : Math.min(73, Math.round(maxDemand * 0.72)),
          category: 'expand',
          label: `🏗️ RCI需求旺盛 (R:${this.demand.R} C:${this.demand.C} I:${this.demand.I})`,
          project: exp
        });
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    return candidates;
  }

  _countWestHighwayExits() {
    let cnt = 0;
    for (let x = 6; x < 60; x++) if (this.sim.isRoad(x, HIGHWAY_Y + 1)) cnt++;
    return cnt;
  }

  _pickNewWestExitX() {
    const ex = [];
    for (let x = 6; x < 60; x++) if (this.sim.isRoad(x, HIGHWAY_Y + 1)) ex.push(x);
    for (const c of [44, 16, 38, 52]) {
      if (ex.every(e => Math.abs(e - c) >= 12) && this.sim.grid[HIGHWAY_Y + 1][c].terrain === 'grass') return c;
    }
    return null;
  }

  _findWorstIntersection() {
    const sim = this.sim;
    let best = null, bestScore = 3;
    for (let y = HIGHWAY_Y + 2; y < sim.H - 8; y++) {
      for (let x = 8; x < sim.W - 8; x++) {
        const t = sim.grid[y][x];
        if (!t.isIntersection || t.isRoundabout || t.roadType === 'highway' || t.isBridge) continue;
        // 统计路口及四周 1 格总堵车数
        const around = t.jammedCount
          + (sim.grid[y][x - 1].jammedCount || 0) + (sim.grid[y][x + 1].jammedCount || 0)
          + (sim.grid[y - 1][x].jammedCount || 0) + (sim.grid[y + 1][x].jammedCount || 0);
        if (around > bestScore) { bestScore = around; best = t; }
      }
    }
    return best;
  }

  _findWorstRoadCorridor() {
    const sim = this.sim;
    let best = null;
    for (let x = 8; x < sim.W - 8; x++) {
      let jammed = 0, tiles = [], lanesSum = 0;
      for (let y = HIGHWAY_Y + 1; y < sim.H - 10; y++) {
        const t = sim.grid[y][x];
        if (t.roadType && t.roadType !== 'highway') { tiles.push(t); jammed += t.jammedCount; lanesSum += t.lanes; }
      }
      if (tiles.length >= 6 && jammed >= 4 && (lanesSum / tiles.length) < 2.9 && (!best || jammed > best.jammed)) {
        best = { id: `col_${x}`, name: `南北主干(x=${x})`, jammed, tiles, avgLanes: lanesSum / tiles.length };
      }
    }
    for (let y = HIGHWAY_Y + 2; y < sim.H - 10; y++) {
      let jammed = 0, tiles = [], lanesSum = 0;
      for (let x = 8; x < sim.W - 8; x++) {
        const t = sim.grid[y][x];
        if (t.roadType && t.roadType !== 'highway') { tiles.push(t); jammed += t.jammedCount; lanesSum += t.lanes; }
      }
      if (tiles.length >= 6 && jammed >= 5 && (lanesSum / tiles.length) < 2.9 && (!best || jammed > best.jammed)) {
        best = { id: `row_${y}`, name: `东西干道(y=${y})`, jammed, tiles, avgLanes: lanesSum / tiles.length };
      }
    }
    return best;
  }

  _findServiceSpot(kind, anchor = null) {
    const sim = this.sim;
    let best = null, bestSc = -1e9;
    for (let y = 12; y < 86; y++) {
      for (let x = 8; x < 108; x++) {
        const t = sim.grid[y][x];
        if (t.terrain !== 'grass' || t.roadType || sim.buildingMap.has(`${x},${y}`)) continue;
        const adj = sim._findAdjRoad(x, y);
        if (kind !== 'power' && !adj) continue;
        let sc = anchor ? -Math.hypot(x - anchor.x, y - anchor.y) * 2.5 : -Math.hypot(x - 28, y - 28);
        if (kind === 'power') {
          sc += (x < 16 || x > 44) ? 12 : -15;
          if (adj) sc += 25; // 优先贴近道路确保自动并入主电网！
        } else if (kind === 'water') {
          const riverDist = Math.abs(x - sim.riverCenterAt(y));
          sc = -riverDist * 4.5 + (riverDist <= 8.5 ? 40 : 0) - Math.abs(y - 30) * 0.4;
        }
        if (sc > bestSc) { bestSc = sc; best = { x, y }; }
      }
    }
    return best;
  }

  _planNextDistrictBlock(hasEastBridge) {
    const sim = this.sim;
    const step = this.profile.blockSpacing;
    let zoneType = 'R';
    if (this.demand.I >= this.demand.R && this.demand.I >= this.demand.C) zoneType = 'I';
    else if (this.demand.C >= this.demand.R) zoneType = 'C';

    // 西岸规划区 + 跨河后的东岸新城规划区！
    const westRanges = this.profile.prefersHierarchy
      ? (zoneType === 'R' ? [16, 22, 10] : zoneType === 'C' ? [28, 34] : [40, 46])
      : [16, 20, 24, 28, 32, 36, 40];
    const eastRanges = hasEastBridge ? (zoneType === 'R' ? [76, 82] : zoneType === 'C' ? [88, 94] : [100]) : [];
    // 若跨河已通，优先先在东岸铺几块新城展现双岸联动！
    const xRanges = hasEastBridge ? [...eastRanges, ...westRanges] : westRanges;

    for (let by = 22; by <= 64; by += step) {
      for (const bx of xRanges) {
        const blockId = `expand_${bx}_${by}`;
        if (this.cooldowns.has(blockId)) continue;
        let emptyEdge = 0;
        for (let y = by + 1; y < by + step; y++) {
          for (let x = bx + 1; x < bx + step; x++) {
            const onEdge = (x === bx + 1 || x === bx + step - 1 || y === by + 1 || y === by + step - 1);
            if (onEdge && sim.inBounds(x, y) && sim.grid[y][x].terrain === 'grass' && !sim.grid[y][x].roadType && !sim.grid[y][x].zone && !sim.buildingMap.has(`${x},${y}`)) {
              emptyEdge++;
            }
          }
        }
        if (emptyEdge < 4) continue;

        const isEast = bx >= 74;
        const anchorX = isEast ? 86 : 28;
        const anchorY = isEast ? 28 : 22;
        const roadType = this.profile.prefersHierarchy ? (bx === anchorX ? 'road4' : 'road2') : 'road2';
        const tiles = [];
        const seen = new Set();
        const addTile = (t) => { const k = `${t.x},${t.y}`; if (!seen.has(k) && sim.inBounds(t.x, t.y)) { seen.add(k); tiles.push(t); } };

        for (let x = Math.min(bx, anchorX); x <= Math.max(bx + step, anchorX); x++) {
          if (!sim.isRoad(x, by) && !sim.buildingMap.has(`${x},${by}`) && sim.grid[by][x].terrain === 'grass') {
            addTile({ x, y: by, action: 'road', roadType });
          }
        }
        for (let y = Math.min(by, anchorY); y <= Math.max(by + step, anchorY); y++) {
          if (!sim.isRoad(bx, y) && !sim.buildingMap.has(`${bx},${y}`) && sim.grid[y][bx].terrain === 'grass') {
            addTile({ x: bx, y, action: 'road', roadType });
          }
          if (!sim.isRoad(bx + step, y) && !sim.buildingMap.has(`${bx + step},${y}`) && sim.grid[y][bx + step].terrain === 'grass') {
            addTile({ x: bx + step, y, action: 'road', roadType });
          }
        }
        for (let x = bx; x <= bx + step; x++) {
          if (!sim.isRoad(x, by + step) && !sim.buildingMap.has(`${x},${by + step}`) && sim.grid[by + step][x].terrain === 'grass') {
            addTile({ x, y: by + step, action: 'road', roadType: 'road2' });
          }
        }
        let placedPocketPark = false;
        for (let y = by + 1; y < by + step; y++) {
          for (let x = bx + 1; x < bx + step; x++) {
            const onEdge = (x === bx + 1 || x === bx + step - 1 || y === by + 1 || y === by + step - 1);
            if (onEdge && sim.grid[y][x].terrain === 'grass' && !sim.grid[y][x].zone && !sim.buildingMap.has(`${x},${y}`)) {
              // 住宅街区配 1 格口袋喷泉广场，告别纯混凝土密格子！
              if (zoneType === 'R' && this.profile.prefersHierarchy && !placedPocketPark && x === bx + Math.floor(step / 2) && y === by + 1) {
                addTile({ x, y, action: 'building', kind: 'P' });
                placedPocketPark = true;
              } else {
                addTile({ x, y, action: 'zone', zone: zoneType });
              }
            }
          }
        }
        if (!tiles.length) continue;

        const roadCost = tiles.filter(t => t.action === 'road').reduce((s, t) => s + ROAD_TYPES[t.roadType].cost, 0)
          + (placedPocketPark ? BUILDING_SPECS.P.cost : 0);
        const zName = zoneType === 'R' ? '住宅' : zoneType === 'C' ? '商业' : '工业';
        return {
          id: blockId,
          name: `开拓${isEast ? '东岸新城' : '西岸'}【${zName}街区】(${bx},${by})`,
          tool: zoneType === 'R' ? '🏠划住宅' : zoneType === 'C' ? '🏪划商业' : '🏭划工业',
          reason: `${zName}需求 ${this.demand[zoneType]}%，${isEast ? '跨河拓展东岸新区' : '有序扩城并配口袋广场'}`,
          cost: Math.max(80, Math.round(roadCost)),
          tiles, auditKind: 'expand'
        };
      }
    }
    return null;
  }

  step(dt) {
    if (!this.enabled) { this.cursor.active = false; return; }
    for (const [k, v] of this.cooldowns.entries()) {
      if (v - dt <= 0) this.cooldowns.delete(k); else this.cooldowns.set(k, v - dt);
    }

    for (let i = this.pendingAudits.length - 1; i >= 0; i--) {
      const a = this.pendingAudits[i];
      a.timer -= dt;
      if (a.timer <= 0) {
        this.pendingAudits.splice(i, 1);
        if (a.kind === 'traffic') {
          const cur = Math.round(this.sim.trafficFlow);
          if (cur - a.beforeFlow >= 7 || cur >= 76) {
            this.auditSuccess++;
            this.lastAudit = `✅ 复盘有效：【${a.name}】流畅度 ${a.beforeFlow}% → ${cur}%`;
            this.quote = `“漂亮！【${a.name}】立竿见影，流畅度达到 ${cur}%！”`;
            this._log(this.lastAudit, 'ok');
          } else {
            this.auditFail++;
            this.lastAudit = `❌ 复盘未达预期：【${a.name}】流畅度仍仅 ${cur}%，准备加码方案！`;
            this.quote = `“花钱改造完居然还只有 ${cur}% 流畅？！必须上更大招！”`;
            this._log(this.lastAudit, 'warn');
          }
        } else if (a.kind === 'power') {
          const ok = this.sim.powerLoad <= this.sim.powerCap;
          this.lastAudit = ok ? `✅ 复盘有效：【${a.name}】供电恢复充裕` : `❌ 电网仍在过载！`;
          this._log(this.lastAudit, ok ? 'ok' : 'warn');
        } else if (a.kind === 'water') {
          const ok = this.sim.waterLoad <= this.sim.waterCap;
          this.lastAudit = ok ? `✅ 复盘有效：【${a.name}】供水水压恢复充裕` : `❌ 水网供水仍紧张！`;
          this._log(this.lastAudit, ok ? 'ok' : 'warn');
        }
      }
    }

    if (this.phase === 'building' && this.project) {
      const p = this.project;
      const cur = p.tiles[p.builtIdx];
      if (cur) this.cursor = { x: cur.x, y: cur.y, active: true, tool: p.tool };
      p.stepTimer -= dt;
      if (p.stepTimer <= 0) {
        p.stepTimer = this.profile.buildStepTime;
        if (cur) { this._executeTile(cur); p.builtIdx++; }
        if (p.builtIdx >= p.tiles.length) {
          this.sim._recomputeIntersections();
          this.sim._recomputeCityStats();
          this.buildsDone++;
          this.cooldowns.set(p.id, p.id.startsWith('expand') ? 8 : 26);
          this._log(`🏗️ AI完工：【${p.name}】`, 'ai');
          if (p.auditKind === 'traffic' || p.auditKind === 'power' || p.auditKind === 'water') {
            this.pendingAudits.push({ name: p.name, kind: p.auditKind, timer: 15.0, beforeFlow: Math.round(this.sim.trafficFlow) });
          }
          this.project = null; this.phase = 'diagnose'; this.cursor.active = false; this.diagTimer = 1.0;
        }
      }
      return;
    }

    this.diagTimer -= dt;
    if (this.diagTimer <= 0) {
      this.diagTimer = this.profile.diagInterval;
      this.diagQueue = this.diagnose();
      if (this.sim.treasury < 800 && this.sim.taxRate < 12) this.sim.taxRate++;
      else if (this.sim.treasury > 14000 && this.sim.taxRate > 8) this.sim.taxRate--;

      const top = this.diagQueue[0];
      if (top) {
        if (!this.project || top.project.id !== this.project.id) {
          this.project = { ...top.project, builtIdx: 0, stepTimer: 0.15 };
          this.phase = 'saving';
          this.quote = `“立项【${this.project.name}】：${this.project.reason}”`;
          if (this.project.tiles[0]) this.cursor = { x: this.project.tiles[0].x, y: this.project.tiles[0].y, active: true, tool: '📐蓝图' };
        }
      } else {
        this.project = null; this.phase = 'diagnose'; this.cursor.active = false;
      }
    }

    if (this.phase === 'saving' && this.project && this.sim.treasury >= this.project.cost) {
      this.phase = 'building';
      this.project.builtIdx = 0;
      this.project.stepTimer = 0.10;
      this._log(`💰 预算到位，动工【${this.project.name}】(-¥${this.project.cost})`, 'ai');
    }
  }

  _executeTile(t) {
    const sim = this.sim;
    if (t.action === 'road') sim.setRoad(t.x, t.y, t.roadType, false);
    else if (t.action === 'zone') sim.setZone(t.x, t.y, t.zone);
    else if (t.action === 'building') sim.placeBuilding(t.x, t.y, t.kind, false);
    else if (t.action === 'roundabout') sim.buildRoundabout(t.x, t.y, false);
    else if (t.action === 'lightOff') { if (sim.isRoad(t.x, t.y)) sim.grid[t.y][t.x].hasLight = false; }
    else if (t.action === 'bulldoze') sim.bulldoze(t.x, t.y);
  }
}
