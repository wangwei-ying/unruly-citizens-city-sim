// ============================================================================
// CitySim.js — 120×120 (14,400格) 《都市：天际线》风格大型真实城市与交通引擎
// 新增：120×120 双河超大谷地、森林植被、3D 环岛(零红绿灯分流)、公交总站与实体公交车
// ============================================================================

export const MAP_W = 120;
export const MAP_H = 120;
export const HIGHWAY_Y = 8; // 东西向洲际 6 车道高速公路

export const DIR_VEC = {
  E: { dx: 1, dy: 0 },
  W: { dx: -1, dy: 0 },
  S: { dx: 0, dy: 1 },
  N: { dx: 0, dy: -1 }
};
export const DIRS = ['E', 'W', 'S', 'N'];

export const ROAD_TYPES = {
  road_ped: { name: '欧式石板步行街', lanes: 1, speed: 1.5, cost: 35,  upkeep: 0.25, hasLight: false, isPedestrian: true },
  road2:    { name: '双向2车道街路',  lanes: 1, speed: 2.0, cost: 25,  upkeep: 0.35, hasLight: true },
  road4:    { name: '双向4车道林荫道', lanes: 2, speed: 2.6, cost: 55,  upkeep: 0.8,  hasLight: true },
  road6:    { name: '双向6车道主干道', lanes: 3, speed: 3.1, cost: 95,  upkeep: 1.35, hasLight: true },
  overpass: { name: '高架立交桥',     lanes: 3, speed: 3.9, cost: 140, upkeep: 1.65, hasLight: false, isElevated: true },
  highway:  { name: '洲际高速公路',   lanes: 3, speed: 4.6, cost: 130, upkeep: 1.8,  hasLight: false }
};

export const BUILDING_SPECS = {
  R1:         { name: '欧式别墅',   zone: 'R', cost: 0,    upkeep: 0,  mw: 0.8,  water: 0.9,  pop: 12, model: 'anno_r1_a' },
  R2:         { name: '巴黎公寓',   zone: 'R', cost: 0,    upkeep: 0,  mw: 1.8,  water: 2.1,  pop: 36, model: 'anno_r2_a' },
  C1:         { name: '欧式商铺',   zone: 'C', cost: 0,    upkeep: 0,  mw: 1.2,  water: 1.1,  pop: 0,  model: 'anno_c1_a' },
  C2:         { name: '地标大厦',   zone: 'C', cost: 0,    upkeep: 0,  mw: 2.8,  water: 2.4,  pop: 0,  model: 'anno_c2_a' },
  I1:         { name: '红砖工厂',   zone: 'I', cost: 0,    upkeep: 0,  mw: 2.4,  water: 2.6,  pop: 0,  model: 'anno_i1_a' },
  S_POWER:    { name: '发电厂',     zone: 'S', cost: 1200, upkeep: 45, mw: -200, water: 6.0,  pop: 0,  model: 'power_plant' },
  S_WATER:    { name: '河岸水泵站', zone: 'S', cost: 1100, upkeep: 34, mw: 4.0,  water: -260, pop: 0,  model: 'anno_water_pump' },
  S_PYLON:    { name: '高压输电塔', zone: 'S', cost: 120,  upkeep: 2,  mw: 0,    water: 0,    pop: 0,  model: 'anno_pylon' },
  S_TRASH:    { name: '垃圾处理厂', zone: 'S', cost: 1100, upkeep: 38, mw: 3.0,  water: 2.0,  pop: 0,  model: 'depot_trash' },
  S_DEATH:    { name: '火葬场',     zone: 'S', cost: 1100, upkeep: 35, mw: 2.0,  water: 1.5,  pop: 0,  model: 'depot_death' },
  S_BUS:      { name: '公交总站',   zone: 'S', cost: 1800, upkeep: 52, mw: 3.5,  water: 2.0,  pop: 0,  model: 'depot_bus' },
  S_TRAIN:    { name: '中央火车站', zone: 'S', cost: 2800, upkeep: 62, mw: 6.0,  water: 4.0,  pop: 0,  model: 'anno_train_station' },
  S_METRO:    { name: '城市地铁站', zone: 'S', cost: 2400, upkeep: 54, mw: 5.0,  water: 2.0,  pop: 0,  model: 'anno_metro_station' },
  S_HOSPITAL: { name: '市立医院',   zone: 'S', cost: 2200, upkeep: 58, mw: 4.5,  water: 5.5,  pop: 0,  model: 'anno_hospital' },
  S_FIRE:     { name: '消防总局',   zone: 'S', cost: 1600, upkeep: 42, mw: 2.5,  water: 4.5,  pop: 0,  model: 'anno_fire' },
  S_POLICE:   { name: '市政警署',   zone: 'S', cost: 1600, upkeep: 44, mw: 2.5,  water: 3.0,  pop: 0,  model: 'anno_police' },
  S_SCHOOL:   { name: '皇家学院',   zone: 'S', cost: 1900, upkeep: 48, mw: 3.0,  water: 4.0,  pop: 0,  model: 'anno_school' },
  P:          { name: '喷泉广场',   zone: 'P', cost: 450,  upkeep: 14, mw: 0.5,  water: 1.5,  pop: 0,  model: 'park' }
};

function turnType(dirA, dirB) {
  if (dirA === dirB) return 'straight';
  const r = { E: 'S', S: 'W', W: 'N', N: 'E' };
  const l = { E: 'N', N: 'W', W: 'S', S: 'E' };
  if (r[dirA] === dirB) return 'right';
  if (l[dirA] === dirB) return 'left';
  return 'uturn';
}

function dirBetween(a, b) {
  if (b.x > a.x) return 'E';
  if (b.x < a.x) return 'W';
  if (b.y > a.y) return 'S';
  return 'N';
}

export class CitySim {
  constructor() {
    this.W = MAP_W;
    this.H = MAP_H;
    this.reset('optimized_city');
  }

  reset(preset = 'optimized_city') {
    this.preset = preset;
    this.time = 0;
    this.dayTime = 8.0;
    this.treasury = 42000;
    this.taxRate = 9;
    this.lastCashflow = 0;
    this.fiscalTimer = 4.0;
    this.population = 0;
    this.powerLoad = 0;
    this.powerCap = 0;
    this.waterLoad = 0;
    this.waterCap = 0;
    this.unpoweredCount = 0;
    this.unwateredCount = 0;
    this.avgHappiness = 80;
    this.trafficFlow = 100;

    this.params = {
      turnLookahead: 5,
      laneStubbornness: 0.72,
      detourBias: 0.0,
      deathSync: 0.0,
      freightMult: 1.0
    };

    this.grid = [];
    this.buildings = [];
    this.buildingMap = new Map();
    this.vehicles = [];
    this.trains = [];
    this.metroTrains = [];
    this.nextVehId = 1;
    this.nextTrainId = 1;
    this.dirtyTerrain = true;
    this.dirtyRoads = true;
    this.dirtyBuildings = true;
    this.dirtyTrees = true;
    this.dirtyUtilities = true;
    this.dirtyTransit = true;

    this.tripCounters = {
      outside_freight: 0,
      outside_tourist: 0,
      supply_freight: 0,
      commute_work: 0,
      commute_shop: 0,
      transit_bus: 0,
      transit_train: 0,
      transit_metro: 0,
      service_garbage: 0,
      service_hearse: 0
    };
    this.jamHotspots = [];
    this.spawnTimers = { commute: 0.25, freight: 0.45, outside: 0.55, bus: 3.0, rail: 1.2, metro: 1.0, zoneGrow: 1.2 };
    this.stats = {
      totalCompletedTrips: 0,
      despawnedJammed: 0,
      outOfGoodsShops: 0,
      abandonedBuildings: 0,
      peakVehicles: 0,
      peakJammed: 0
    };

    this._buildBaseTerrain();

    if (preset === 'classic_jam') this._buildPresetClassicJam();
    else if (preset === 'optimized_city') this._buildPresetOptimizedCity();
    else this._buildPresetBlankValley();

    this._recomputeIntersections();
    this._recomputeCityStats();
  }

  riverCenterAt(y) {
    return 66 + Math.sin(y * 0.068) * 4.5 + Math.cos(y * 0.03) * 1.5;
  }

  _buildBaseTerrain() {
    for (let y = 0; y < this.H; y++) {
      const row = [];
      const rc = this.riverCenterAt(y);
      for (let x = 0; x < this.W; x++) {
        const distRiver = Math.abs(x - rc);
        const edgeDist = Math.min(x, this.W - 1 - x, y, this.H - 1 - y);
        let terrain = 'grass';
        let elev = 0;
        let hasTree = false;

        if (distRiver < 3.0) {
          terrain = 'water';
          elev = -0.65;
        } else if (edgeDist < 5 || (y > 108 && edgeDist < 12)) {
          terrain = 'hill';
          const hFactor = Math.max(0, (6 - edgeDist) / 6);
          elev = 1.4 + hFactor * 3.8 + Math.sin(x * 0.22) * Math.cos(y * 0.22) * 1.1;
          hasTree = ((x * 17 + y * 31) % 5 === 0);
        } else {
          const forestNoise = Math.sin(x * 0.12) * Math.cos(y * 0.14) + Math.sin((x + y) * 0.07);
          if (forestNoise > 0.72 && distRiver > 4.5 && Math.abs(y - HIGHWAY_Y) > 2 && ((x * 13 + y * 29) % 4 === 0)) {
            hasTree = true;
          }
        }

        row.push({
          x, y, terrain, elev, hasTree,
          roadType: null, lanes: 0, isBridge: false, isRoundabout: false, isInterchange: false,
          hasLight: false, isIntersection: false, zone: null,
          hasPower: false, hasWater: false, hasRail: false, hasMetro: false,
          vehCount: 0, jammedCount: 0, laneCounts: [0, 0, 0]
        });
      }
      this.grid.push(row);
    }

    for (let x = 0; x < this.W; x++) {
      this.setRoad(x, HIGHWAY_Y, 'highway', true);
    }
  }

  // ---------------- 公共城建 API（供玩家 & AI 市长共用） ----------------

  inBounds(x, y) { return x >= 0 && x < this.W && y >= 0 && y < this.H; }
  isRoad(x, y) { return this.inBounds(x, y) && this.grid[y][x].roadType !== null; }

  setRoad(x, y, roadType, free = false) {
    if (!this.inBounds(x, y)) return false;
    const t = this.grid[y][x];
    if (t.terrain === 'hill' && !free) return false;
    if (this.buildingMap.has(`${x},${y}`)) return false;
    const spec = ROAD_TYPES[roadType];
    if (!spec) return false;
    const isBridge = t.terrain === 'water';
    const cost = free ? 0 : (isBridge ? spec.cost * 2.2 : spec.cost);
    if (!free && this.treasury < cost) return false;

    this.treasury -= cost;
    t.roadType = roadType;
    t.lanes = spec.lanes;
    t.isBridge = isBridge;
    t.hasLight = t.isRoundabout ? false : spec.hasLight;
    t.zone = null;
    if (t.hasTree) { t.hasTree = false; this.dirtyTrees = true; }
    this.dirtyRoads = true;
    return true;
  }

  buildRoadLine(x0, y0, x1, y1, roadType, free = false) {
    let built = 0;
    const dx = Math.sign(x1 - x0), dy = Math.sign(y1 - y0);
    let x = x0, y = y0;
    if (dx !== 0) {
      while (true) {
        if (this.setRoad(x, y, roadType, free)) built++;
        if (x === x1) break;
        x += dx;
      }
    }
    if (dy !== 0) {
      while (true) {
        if (this.setRoad(x, y, roadType, free)) built++;
        if (y === y1) break;
        y += dy;
      }
    }
    if (built > 0) this._recomputeIntersections();
    return built;
  }

  // 真实 3D 环岛改造：消除红绿灯停启，将交叉口升级为高速无灯环岛枢纽！
  buildRoundabout(cx, cy, free = false) {
    if (!this.isRoad(cx, cy)) return false;
    const t = this.grid[cy][cx];
    if (t.roadType === 'highway' || t.isBridge || t.isRoundabout) return false;
    const cost = free ? 0 : 420;
    if (!free && this.treasury < cost) return false;
    this.treasury -= cost;
    t.roadType = 'road6';
    t.lanes = 3;
    t.isRoundabout = true;
    t.hasLight = false;
    this.dirtyRoads = true;
    this._recomputeIntersections();
    return true;
  }

  // 真实 3D 立体互通立交桥：在高速或主干道节点修建高架双层立交+四象限匝道，彻底无红灯分流！
  buildInterchange(cx, cy, free = false) {
    if (!this.inBounds(cx, cy)) return false;
    const t = this.grid[cy][cx];
    if (t.terrain === 'water' || t.terrain === 'hill') return false;
    if (t.isInterchange) return false;
    const cost = free ? 0 : 1200;
    if (!free && this.treasury < cost) return false;
    if (!free) this.treasury -= cost;
    if (!t.roadType) this.setRoad(cx, cy, cy === HIGHWAY_Y ? 'highway' : 'overpass', true);
    t.lanes = 3;
    t.isInterchange = true;
    t.hasLight = false;
    // 确保下方引道连通
    if (cy === HIGHWAY_Y && this.inBounds(cx, cy + 1) && !this.buildingMap.has(`${cx},${cy + 1}`)) {
      if (!this.grid[cy + 1][cx].roadType) this.setRoad(cx, cy + 1, 'road6', true);
    }
    this.dirtyRoads = true;
    this._recomputeIntersections();
    return true;
  }

  // 铺设城际铁路铁轨（支持跨河钢桁架铁路桥 & 与地面道路平交道口！）
  setRail(x, y, free = false) {
    if (!this.inBounds(x, y)) return false;
    const t = this.grid[y][x];
    if (t.terrain === 'hill' && !free) return false;
    if (this.buildingMap.has(`${x},${y}`)) return false;
    if (t.hasRail) return true;
    const cost = free ? 0 : (t.terrain === 'water' ? 120 : 55);
    if (!free && this.treasury < cost) return false;
    if (!free) this.treasury -= cost;
    t.hasRail = true;
    if (t.hasTree) { t.hasTree = false; this.dirtyTrees = true; }
    this.dirtyTransit = true;
    return true;
  }

  buildRailLine(x0, y0, x1, y1, free = false) {
    let built = 0;
    const dx = Math.sign(x1 - x0), dy = Math.sign(y1 - y0);
    let x = x0, y = y0;
    if (dx !== 0) {
      while (true) {
        if (this.setRail(x, y, free)) built++;
        if (x === x1) break;
        x += dx;
      }
    }
    if (dy !== 0) {
      while (true) {
        if (this.setRail(x, y, free)) built++;
        if (y === y1) break;
        y += dy;
      }
    }
    return built;
  }

  // 挖掘地下地铁隧道（可自由穿越建筑下方、道路下方与河底！）
  setMetroTunnel(x, y, free = false) {
    if (!this.inBounds(x, y)) return false;
    const t = this.grid[y][x];
    if (t.hasMetro) return true;
    const cost = free ? 0 : (t.terrain === 'water' ? 130 : 75);
    if (!free && this.treasury < cost) return false;
    if (!free) this.treasury -= cost;
    t.hasMetro = true;
    this.dirtyTransit = true;
    this.dirtyUtilities = true;
    return true;
  }

  buildMetroLine(x0, y0, x1, y1, free = false) {
    let built = 0;
    const dx = Math.sign(x1 - x0), dy = Math.sign(y1 - y0);
    let x = x0, y = y0;
    if (dx !== 0) {
      while (true) {
        if (this.setMetroTunnel(x, y, free)) built++;
        if (x === x1) break;
        x += dx;
      }
    }
    if (dy !== 0) {
      while (true) {
        if (this.setMetroTunnel(x, y, free)) built++;
        if (y === y1) break;
        y += dy;
      }
    }
    return built;
  }

  setZone(x, y, zoneType) {
    if (!this.inBounds(x, y)) return false;
    const t = this.grid[y][x];
    if (t.terrain !== 'grass' || t.roadType !== null || t.hasRail) return false;
    if (!this._findAdjRoad(x, y)) return false;
    t.zone = zoneType;
    if (t.hasTree) { t.hasTree = false; this.dirtyTrees = true; }
    this.dirtyTerrain = true;
    return true;
  }

  placeBuilding(x, y, kind, free = false) {
    if (!this.inBounds(x, y)) return false;
    const t = this.grid[y][x];
    if (t.terrain !== 'grass' || t.roadType !== null || t.hasRail) return false;
    const key = `${x},${y}`;
    if (this.buildingMap.has(key)) return false;
    const spec = BUILDING_SPECS[kind];
    if (!spec) return false;
    const road = this._findAdjRoad(x, y);
    if (!road && kind !== 'S_POWER' && kind !== 'S_WATER' && kind !== 'S_PYLON' && kind !== 'S_TRAIN' && kind !== 'S_METRO' && kind !== 'P') return false;
    if (!free && this.treasury < spec.cost) return false;

    if (!free) this.treasury -= spec.cost;
    if (t.hasTree) { t.hasTree = false; this.dirtyTrees = true; }
    if (kind === 'S_METRO') { t.hasMetro = true; this.dirtyTransit = true; }
    const b = {
      id: key, x, y, kind, road,
      state: 'normal',
      pop: spec.pop,
      goods: kind.startsWith('C') ? 80 : 0,
      outOfGoodsTimer: 0,
      trash: Math.random() * 20,
      trashOverTimer: 0,
      deceased: 0,
      deathTimer: 0,
      ageClock: Math.random() * 140,
      happiness: 80,
      hasPower: true,
      hasWater: true,
      trashDispatched: false,
      hearseDispatched: false,
      rotation: this._faceRoadRotation(x, y, road)
    };
    this.buildings.push(b);
    this.buildingMap.set(key, b);
    t.zone = (spec.zone === 'R' || spec.zone === 'C' || spec.zone === 'I') ? spec.zone : null;
    this.dirtyBuildings = true;
    this.dirtyUtilities = true;
    if (kind === 'S_TRAIN' || kind === 'S_METRO') this.dirtyTransit = true;
    return b;
  }

  bulldoze(x, y) {
    if (!this.inBounds(x, y) || y === HIGHWAY_Y) return false;
    const key = `${x},${y}`;
    if (this.buildingMap.has(key)) {
      this.buildingMap.delete(key);
      this.buildings = this.buildings.filter(i => i.id !== key);
      this.dirtyBuildings = true;
      this.dirtyUtilities = true;
      this.dirtyTransit = true;
      return true;
    }
    const t = this.grid[y][x];
    if (t.roadType) {
      t.roadType = null; t.lanes = 0; t.isBridge = false; t.isRoundabout = false; t.isInterchange = false; t.hasLight = false; t.isIntersection = false;
      this.dirtyRoads = true;
      this.dirtyUtilities = true;
      this._recomputeIntersections();
      return true;
    }
    if (t.hasRail) { t.hasRail = false; this.dirtyTransit = true; return true; }
    if (t.hasMetro) { t.hasMetro = false; this.dirtyTransit = true; return true; }
    if (t.zone) { t.zone = null; this.dirtyTerrain = true; return true; }
    return false;
  }

  toggleTrafficLight(x, y) {
    if (!this.isRoad(x, y)) return false;
    const t = this.grid[y][x];
    if (!t.isIntersection || t.isRoundabout) return false;
    t.hasLight = !t.hasLight;
    return true;
  }

  _findAdjRoad(x, y) {
    for (const d of DIRS) {
      const nx = x + DIR_VEC[d].dx, ny = y + DIR_VEC[d].dy;
      if (this.isRoad(nx, ny) && this.grid[ny][nx].roadType !== 'highway') return { x: nx, y: ny };
    }
    return null;
  }

  _faceRoadRotation(x, y, road) {
    if (!road) return 0;
    if (road.x > x) return 0;
    if (road.x < x) return Math.PI;
    if (road.y > y) return -Math.PI / 2;
    return Math.PI / 2;
  }

  _recomputeIntersections() {
    for (let y = 0; y < this.H; y++) {
      for (let x = 0; x < this.W; x++) {
        const t = this.grid[y][x];
        if (!t.roadType) { t.isIntersection = false; continue; }
        let deg = 0;
        for (const d of DIRS) if (this.isRoad(x + DIR_VEC[d].dx, y + DIR_VEC[d].dy)) deg++;
        t.isIntersection = deg >= 3;
      }
    }
    this.dirtyUtilities = true;
  }

  // 沿弯曲河岸自动修筑一条顺应 S 形地貌的滨河景观大道（彻底打破呆板方格！）
  _buildCurvedRiverPromenade(yStart, yEnd, offsetFromCenter, roadType) {
    let prevX = null;
    for (let y = yStart; y <= yEnd; y++) {
      const x = Math.round(this.riverCenterAt(y) + offsetFromCenter);
      this.setRoad(x, y, roadType, true);
      if (prevX !== null && prevX !== x) {
        const step = Math.sign(x - prevX);
        for (let cx = prevX; cx !== x; cx += step) {
          this.setRoad(cx, y, roadType, true);
        }
      }
      prevX = x;
    }
  }

  // ---------------- 3 套 120×120 欧式非方格化大城预设 ----------------

  _buildPresetBlankValley() {
    // 120×120 空白开荒谷地：高速引道 + 河岸水泵 + 远郊电厂高压铁塔连线
    this.buildRoadLine(28, HIGHWAY_Y + 1, 28, 22, 'road4', true);
    this.buildRoadLine(20, 22, 38, 22, 'road2', true);
    this.placeBuilding(14, 21, 'S_POWER', true);
    this.placeBuilding(18, 21, 'S_PYLON', true);
    this.placeBuilding(23, 21, 'S_PYLON', true);
    this.placeBuilding(19, 23, 'S_TRASH', true);
    this.placeBuilding(37, 23, 'S_WATER', true);
  }

  _buildPresetClassicJam() {
    // 单口堵车城：保留经典单高速口交通瓶颈，同时升级为带市政广场、林荫公园、水网与高压电塔的真实欧式老城！
    this.buildRoadLine(28, HIGHWAY_Y + 1, 28, 50, 'road2', true);
    // 错落街区骨架（打破千篇一律的纯均分网格）
    this.buildRoadLine(14, 16, 46, 16, 'road2', true);
    this.buildRoadLine(14, 21, 35, 21, 'road2', true);
    this.buildRoadLine(28, 23, 48, 23, 'road2', true);
    this.buildRoadLine(14, 28, 48, 28, 'road2', true);
    this.buildRoadLine(14, 34, 44, 34, 'road2', true);
    this.buildRoadLine(18, 40, 48, 40, 'road2', true);
    this.buildRoadLine(14, 46, 46, 46, 'road2', true);

    this.buildRoadLine(14, 16, 14, 46, 'road2', true);
    this.buildRoadLine(21, 16, 21, 40, 'road2', true);
    this.buildRoadLine(35, 16, 35, 34, 'road2', true);
    this.buildRoadLine(44, 23, 44, 46, 'road2', true);
    this.buildRoadLine(48, 23, 48, 40, 'road2', true);

    // 远郊电厂 + 高压输电铁塔走廊入城！
    this.placeBuilding(8, 20, 'S_POWER', true);
    this.placeBuilding(8, 24, 'S_POWER', true);
    this.placeBuilding(8, 28, 'S_POWER', true);
    this.placeBuilding(8, 32, 'S_POWER', true);
    this.placeBuilding(11, 22, 'S_PYLON', true);
    this.placeBuilding(11, 28, 'S_PYLON', true);

    // 滨河水泵站 + 引水管网连入东街
    const rwY = 28;
    const rwX = Math.round(this.riverCenterAt(rwY) - 5);
    this.buildRoadLine(48, rwY, rwX - 1, rwY, 'road2', true);
    this.placeBuilding(rwX, rwY - 1, 'S_WATER', true);
    this.placeBuilding(rwX, rwY + 1, 'S_WATER', true);
    this.placeBuilding(rwX, rwY - 3, 'S_WATER', true);

    // 核心市政公共设施 + 绿地广场（医院/消防/警署/学院/公园）
    this.placeBuilding(13, 25, 'S_TRASH', true);
    this.placeBuilding(13, 31, 'S_DEATH', true);
    this.placeBuilding(27, 29, 'S_HOSPITAL', true);
    this.placeBuilding(29, 27, 'S_FIRE', true);
    this.placeBuilding(27, 22, 'S_POLICE', true);
    this.placeBuilding(20, 27, 'S_SCHOOL', true);
    for (const [px, py] of [[22, 27], [23, 27], [24, 27], [34, 27], [36, 27], [22, 33], [36, 39]]) {
      this.placeBuilding(px, py, 'P', true);
    }

    // 西部居住区（别墅 + 巴黎公寓错落分布）
    for (let y = 17; y <= 45; y++) {
      for (let x = 15; x <= 27; x++) {
        if (this.grid[y][x].roadType || this.buildingMap.has(`${x},${y}`) || !this._findAdjRoad(x, y)) continue;
        if ((x + y) % 5 === 0) continue;
        const isCore = (x >= 20 && y >= 22 && y <= 34);
        this.placeBuilding(x, y, isCore ? 'R2' : ((x + y) % 3 === 0 ? 'R2' : 'R1'), true);
      }
    }
    // 东北商业与金融地标
    for (let y = 17; y <= 33; y++) {
      for (let x = 29; x <= 47; x++) {
        if (this.grid[y][x].roadType || this.buildingMap.has(`${x},${y}`) || !this._findAdjRoad(x, y)) continue;
        if ((x + y) % 4 === 0) continue;
        this.placeBuilding(x, y, (x <= 38 && y <= 27) ? 'C2' : 'C1', true);
      }
    }
    // 南部维多利亚红砖工业区
    for (let y = 35; y <= 45; y++) {
      for (let x = 29; x <= 47; x++) {
        if (this.grid[y][x].roadType || this.buildingMap.has(`${x},${y}`) || !this._findAdjRoad(x, y)) continue;
        if ((x + y) % 4 === 0) continue;
        this.placeBuilding(x, y, 'I1', true);
      }
    }
  }

  _buildPresetOptimizedCity() {
    // 120×120 欧式滨河名城示范（告别格子城 + 3D高速互通立交 + 高架桥 + 步行街 + 4座环岛 + 跨河铁路火车 + 地下地铁网 + 水电双网！）
    // 1. 两条西岸高速入口 + 一条东岸高速入口 + 3 座 3D 立体高速互通立交桥！
    this.buildRoadLine(22, HIGHWAY_Y + 1, 22, 54, 'road6', true);
    this.buildRoadLine(44, HIGHWAY_Y + 1, 44, 54, 'road6', true);
    this.buildRoadLine(88, HIGHWAY_Y + 1, 88, 48, 'road6', true);
    this.buildInterchange(22, HIGHWAY_Y, true);
    this.buildInterchange(44, HIGHWAY_Y, true);
    this.buildInterchange(88, HIGHWAY_Y, true);

    // 2. 顺应自然 S 形河岸弯曲的【西岸滨河观景大道】与【东岸滨河大道】！
    this._buildCurvedRiverPromenade(14, 56, -5.5, 'road4');
    this._buildCurvedRiverPromenade(16, 48, 5.5, 'road4');

    // 3. 错落阶梯式环城干道与多尺度街区 + 高架立交桥 + 欧式石板步行街！
    this.buildRoadLine(12, 17, 56, 17, 'road4', true);
    this.buildRoadLine(12, 28, 98, 28, 'road6', true); // 横贯双岸的 6 车道石拱跨河主轴！
    this.buildRoadLine(14, 39, 58, 39, 'road4', true);
    this.buildRoadLine(18, 50, 56, 50, 'road4', true);

    // 西岸非对称生活支路 + 东西向【高架立交快速桥】 + 【欧式石板步行街】
    this.buildRoadLine(12, 17, 12, 44, 'road4', true);
    this.buildRoadLine(12, 44, 22, 44, 'road2', true);
    this.buildRoadLine(31, 17, 31, 39, 'road4', true);
    this.buildRoadLine(37, 22, 37, 50, 'road2', true);
    this.buildRoadLine(23, 22, 43, 22, 'overpass', true); // 真正的市区高架立交桥！
    this.buildRoadLine(23, 34, 36, 34, 'road_ped', true); // 欧式石板商业步行街！
    this.buildRoadLine(37, 34, 44, 34, 'road2', true);
    this.buildRoadLine(44, 45, 58, 45, 'road2', true);

    // 东岸新城环状干道（顺接东岸滨河曲路）
    this.buildRoadLine(76, 18, 98, 18, 'road4', true);
    this.buildRoadLine(76, 38, 98, 38, 'road4', true);
    this.buildRoadLine(78, 46, 94, 46, 'road2', true);
    this.buildRoadLine(98, 18, 98, 38, 'road4', true);
    this.buildRoadLine(82, 28, 82, 46, 'road2', true);
    this.buildRoadLine(94, 18, 94, 46, 'road2', true);

    // 4. 4 座欧式纪念碑 3D 环岛枢纽
    this.buildRoundabout(22, 28, true);
    this.buildRoundabout(44, 28, true);
    this.buildRoundabout(88, 28, true);
    this.buildRoundabout(31, 39, true);
    for (const ry of [17, 39, 50]) {
      if (this.grid[ry][22].roadType) this.grid[ry][22].hasLight = false;
      if (this.grid[ry][44].roadType) this.grid[ry][44].hasLight = false;
    }

    // 4B. 贯穿东西双岸的【城际跨河铁路干线 + 钢桁架铁路桥】与两座【欧式中央火车站】！
    this.buildRailLine(1, 14, 118, 14, true);
    this.buildRoadLine(27, 16, 27, 17, 'road4', true);
    this.buildRoadLine(85, 16, 85, 18, 'road4', true);
    this.placeBuilding(27, 15, 'S_TRAIN', true);
    this.placeBuilding(85, 15, 'S_TRAIN', true);

    // 4C. 【城市地下地铁一号线】（穿城越河隧道 + 4 座巴黎铁艺地铁站！）
    this.buildMetroLine(21, 35, 21, 29, true);
    this.buildMetroLine(21, 29, 87, 29, true);
    this.buildMetroLine(87, 29, 87, 39, true);
    this.placeBuilding(21, 35, 'S_METRO', true);
    this.placeBuilding(30, 29, 'S_METRO', true);
    this.placeBuilding(55, 29, 'S_METRO', true);
    this.placeBuilding(87, 37, 'S_METRO', true);

    // 5. 远郊发电园区 + 高压输电铁塔走廊跨越林地入城 & 跨河高压铁塔！
    this.placeBuilding(7, 17, 'S_POWER', true);
    this.placeBuilding(7, 21, 'S_POWER', true);
    this.placeBuilding(7, 25, 'S_POWER', true);
    this.placeBuilding(7, 29, 'S_POWER', true);
    this.placeBuilding(7, 33, 'S_POWER', true);
    this.placeBuilding(7, 37, 'S_POWER', true);
    this.placeBuilding(7, 41, 'S_POWER', true);
    this.placeBuilding(10, 19, 'S_PYLON', true);
    this.placeBuilding(10, 25, 'S_PYLON', true);
    this.placeBuilding(10, 31, 'S_PYLON', true);
    this.placeBuilding(10, 38, 'S_PYLON', true);
    const pyRc = this.riverCenterAt(25);
    const pyWest = Math.round(pyRc - 4.0);
    const pyEast = Math.round(pyRc + 4.0);
    if (!this.grid[25][pyWest].roadType && this.grid[25][pyWest].terrain === 'grass') this.placeBuilding(pyWest, 25, 'S_PYLON', true);
    if (!this.grid[25][pyEast].roadType && this.grid[25][pyEast].terrain === 'grass') this.placeBuilding(pyEast, 25, 'S_PYLON', true);

    // 6. 沿河取水泵站（西岸 3 座 + 东岸 2 座，充沛供水！）
    for (const wy of [22, 34, 44]) {
      const wx = Math.round(this.riverCenterAt(wy) - 4.2);
      if (!this.grid[wy][wx].roadType && this.grid[wy][wx].terrain === 'grass') this.placeBuilding(wx, wy, 'S_WATER', true);
    }
    for (const wy of [22, 34]) {
      const ex = Math.round(this.riverCenterAt(wy) + 4.2);
      if (!this.grid[wy][ex].roadType && this.grid[wy][ex].terrain === 'grass') this.placeBuilding(ex, wy, 'S_WATER', true);
    }

    // 7. 完整市政公共设施（医院、消防、警署、皇家学院、双岸公交总站、垃圾/火葬场）
    this.placeBuilding(11, 29, 'S_TRASH', true);
    this.placeBuilding(11, 32, 'S_TRASH', true);
    this.placeBuilding(75, 29, 'S_TRASH', true);
    this.placeBuilding(11, 36, 'S_DEATH', true);
    this.placeBuilding(75, 33, 'S_DEATH', true);
    this.placeBuilding(23, 29, 'S_BUS', true);
    this.placeBuilding(87, 29, 'S_BUS', true);

    // 中央林荫市政广场轴线（医院/学院/消防/警署 + 成片喷泉广场绿带！）
    this.placeBuilding(32, 27, 'S_HOSPITAL', true);
    this.placeBuilding(30, 27, 'S_SCHOOL', true);
    this.placeBuilding(32, 29, 'S_POLICE', true);
    this.placeBuilding(43, 29, 'S_FIRE', true);
    this.placeBuilding(89, 27, 'S_HOSPITAL', true);
    this.placeBuilding(87, 27, 'S_SCHOOL', true);
    this.placeBuilding(89, 29, 'S_FIRE', true);

    for (const [px, py] of [
      [29, 27], [31, 29], [33, 27], [33, 29],
      [21, 27], [21, 29], [23, 27], [17, 27], [17, 29],
      [30, 38], [32, 38], [86, 27], [86, 29], [90, 27]
    ]) {
      this.placeBuilding(px, py, 'P', true);
    }

    // 8. 滨河老城别墅带 + 巴黎林荫公寓区 + 铜绿穹顶商业金融中心 + 南区红砖工业港
    for (let y = 18; y <= 49; y++) {
      for (let x = 13; x <= 30; x++) {
        if (this.grid[y][x].roadType || this.buildingMap.has(`${x},${y}`) || !this._findAdjRoad(x, y)) continue;
        if ((x + y) % 5 === 0) continue;
        const isInner = (x >= 21 && y >= 22 && y <= 38);
        this.placeBuilding(x, y, isInner ? 'R2' : ((x + y) % 3 === 0 ? 'R2' : 'R1'), true);
      }
    }
    for (let y = 18; y <= 38; y++) {
      for (let x = 32; x <= 43; x++) {
        if (this.grid[y][x].roadType || this.buildingMap.has(`${x},${y}`) || !this._findAdjRoad(x, y)) continue;
        if ((x + y) % 4 === 0) continue;
        this.placeBuilding(x, y, (x >= 35 && y <= 33) ? 'C2' : 'C1', true);
      }
    }
    // 滨河曲路风情区（靠河边错落分布欧式别墅、咖啡馆与公园）
    for (let y = 18; y <= 50; y++) {
      const rx = Math.round(this.riverCenterAt(y) - 6.5);
      for (let x = 45; x <= rx + 1; x++) {
        if (!this.inBounds(x, y) || this.grid[y][x].roadType || this.buildingMap.has(`${x},${y}`) || !this._findAdjRoad(x, y)) continue;
        if ((x + y) % 4 === 0) continue;
        if (y >= 40) this.placeBuilding(x, y, 'I1', true);
        else if (x >= rx - 1) this.placeBuilding(x, y, (y % 3 === 0) ? 'P' : 'R1', true);
        else this.placeBuilding(x, y, 'I1', true);
      }
    }
    // 东岸新城（欧式花园公寓 + 河景地标大厦）
    for (let y = 19; y <= 45; y++) {
      for (let x = 76; x <= 97; x++) {
        if (this.grid[y][x].roadType || this.buildingMap.has(`${x},${y}`) || !this._findAdjRoad(x, y)) continue;
        if ((x + y) % 4 === 0) continue;
        if (x <= 82) this.placeBuilding(x, y, (y % 2 === 0) ? 'R1' : 'R2', true);
        else if (x <= 90) this.placeBuilding(x, y, 'R2', true);
        else this.placeBuilding(x, y, (y <= 34) ? 'C2' : 'C1', true);
      }
    }
  }

  // ---------------- A* 寻路 ----------------

  findPath(start, goal) {
    if (!start || !goal) return null;
    if (start.x === goal.x && start.y === goal.y) return [start];
    const key = (x, y) => (y << 7) | x;
    const open = [{ x: start.x, y: start.y, g: 0, f: Math.abs(start.x - goal.x) + Math.abs(start.y - goal.y) }];
    const came = new Map();
    const gMap = new Map([[key(start.x, start.y), 0]]);
    const closed = new Set();

    let iter = 0;
    while (open.length && iter++ < 3600) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
      const cur = open.splice(bi, 1)[0];
      const ck = key(cur.x, cur.y);
      if (cur.x === goal.x && cur.y === goal.y) {
        const path = [];
        let p = cur;
        while (p) { path.unshift({ x: p.x, y: p.y }); p = came.get(key(p.x, p.y)); }
        return path;
      }
      closed.add(ck);
      for (const d of DIRS) {
        const nx = cur.x + DIR_VEC[d].dx, ny = cur.y + DIR_VEC[d].dy;
        if (!this.isRoad(nx, ny)) continue;
        const nk = key(nx, ny);
        if (closed.has(nk)) continue;
        const t = this.grid[ny][nx];
        const rt = ROAD_TYPES[t.roadType];
        const stepCost = (2.0 / rt.speed) * (t.isRoundabout ? 0.8 : 1.0);
        const ng = cur.g + stepCost;
        if (!gMap.has(nk) || ng < gMap.get(nk)) {
          gMap.set(nk, ng);
          came.set(nk, cur);
          open.push({ x: nx, y: ny, g: ng, f: ng + (Math.abs(nx - goal.x) + Math.abs(ny - goal.y)) * 0.44 });
        }
      }
    }
    return null;
  }

  computeDesiredLane(v) {
    const curNode = v.path[v.idx];
    if (!curNode) return { lane: 0, reason: '正常行驶' };
    const tile = this.grid[curNode.y][curNode.x];
    if (tile.lanes <= 1) return { lane: 0, reason: '单向仅1车道' };

    const look = Math.min(this.params.turnLookahead, v.path.length - 2 - v.idx);
    for (let k = 0; k < look; k++) {
      const d1 = dirBetween(v.path[v.idx + k], v.path[v.idx + k + 1]);
      const d2 = dirBetween(v.path[v.idx + k + 1], v.path[v.idx + k + 2]);
      const turn = turnType(d1, d2);
      if (turn === 'right') return { lane: 0, reason: `前方 ${k + 1} 格右转，提前锁死最右车道` };
      if (turn === 'left') return { lane: tile.lanes - 1, reason: `前方 ${k + 1} 格左转，提前锁死最左车道` };
    }
    if (v.path.length - 1 - v.idx <= 3) return { lane: 0, reason: '即将抵达目的地，靠右车道行驶' };
    return { lane: Math.min(tile.lanes - 1, v.defaultLane), reason: '直行巡航' };
  }

  // ---------------- 车辆生成（含实体公交大巴） ----------------

  _spawnVehicle({ model, tripType, originLabel, destLabel, startRoad, goalRoad, destBuilding = null, originBuilding = null, color = null }) {
    const isPriority = (
      tripType === 'service_garbage' || tripType === 'service_hearse' ||
      tripType === 'supply_freight' || tripType === 'transit_bus'
    );
    const maxCap = isPriority ? 460 : 340;
    if (this.vehicles.length >= maxCap) return false;
    const path = this.findPath(startRoad, goalRoad);
    if (!path || path.length < 2) return false;

    const isHeavy = (model === 'truck_freight' || model === 'truck_garbage' || model === 'bus_transit');
    const firstTile = this.grid[path[0].y][path[0].x];
    const defaultLane = Math.floor(Math.random() * Math.max(1, firstTile.lanes));
    const sedanColors = [0x38bdf8, 0xf59e0b, 0xa78bfa, 0x34d399, 0xf43f5e, 0xe2e8f0, 0xfb923c];

    const v = {
      id: this.nextVehId++,
      model, tripType, originLabel, destLabel,
      isHeavy,
      gapNeeded: isHeavy ? 0.62 : 0.44,
      speedMult: model === 'bus_transit' ? 0.88 : isHeavy ? 0.78 : (0.92 + Math.random() * 0.16),
      color: color ?? sedanColors[Math.floor(Math.random() * sedanColors.length)],
      path, idx: 0, progress: Math.random() * 0.15,
      dir: dirBetween(path[0], path[1]),
      lane: 0, defaultLane, laneReason: '刚出发',
      stopped: false, waitTime: 0, mergeBrake: 0,
      destBuilding, originBuilding, returning: false
    };
    const desired = this.computeDesiredLane(v);
    v.lane = desired.lane;
    v.laneReason = desired.reason;

    this.vehicles.push(v);
    if (this.tripCounters[tripType] !== undefined) this.tripCounters[tripType]++;
    return true;
  }

  _spawnCommuteTrip() {
    const R = this.buildings.filter(b => b.kind.startsWith('R') && b.state === 'normal' && b.road);
    const C = this.buildings.filter(b => b.kind.startsWith('C') && b.state === 'normal' && b.road);
    const I = this.buildings.filter(b => b.kind.startsWith('I') && b.state === 'normal' && b.road);
    if (!R.length || (!C.length && !I.length)) return;
    const home = R[Math.floor(Math.random() * R.length)];
    const isShop = C.length > 0 && (I.length === 0 || Math.random() < 0.52);
    const pool = isShop ? C : I;
    const dest = pool[Math.floor(Math.random() * pool.length)];

    this._spawnVehicle({
      model: 'car_sedan',
      tripType: isShop ? 'commute_shop' : 'commute_work',
      originLabel: `住宅(${home.x},${home.y})`,
      destLabel: `${isShop ? '商业' : '工厂'}(${dest.x},${dest.y})`,
      startRoad: home.road, goalRoad: dest.road,
      destBuilding: dest, originBuilding: home
    });
  }

  _spawnSupplyFreightTrip() {
    const I = this.buildings.filter(b => b.kind.startsWith('I') && b.state === 'normal' && b.road);
    const C = this.buildings.filter(b => b.kind.startsWith('C') && b.state === 'normal' && b.road);
    if (!I.length || !C.length) return;
    const factory = I[Math.floor(Math.random() * I.length)];
    const needy = [...C].sort((a, b) => a.goods - b.goods);
    const shop = needy[Math.floor(Math.random() * Math.min(8, needy.length))];
    this._spawnVehicle({
      model: 'truck_freight', tripType: 'supply_freight',
      originLabel: `工厂(${factory.x},${factory.y})`,
      destLabel: `商铺补货(${shop.x},${shop.y})`,
      startRoad: factory.road, goalRoad: shop.road,
      destBuilding: shop, originBuilding: factory, color: 0xf97316
    });
  }

  _spawnOutsideHighwayTrip() {
    const fromWest = Math.random() < 0.5;
    const hwEntry = { x: fromWest ? 0 : this.W - 1, y: HIGHWAY_Y };
    const I = this.buildings.filter(b => b.kind.startsWith('I') && b.state === 'normal' && b.road);
    const C = this.buildings.filter(b => b.kind.startsWith('C') && b.state === 'normal' && b.road);
    if (I.length && Math.random() < 0.62) {
      const fact = I[Math.floor(Math.random() * I.length)];
      const isImport = Math.random() < 0.55;
      this._spawnVehicle({
        model: 'truck_freight', tripType: 'outside_freight',
        originLabel: isImport ? `州际高速${fromWest ? '西' : '东'}入口` : `工厂出口(${fact.x},${fact.y})`,
        destLabel: isImport ? `工厂进货(${fact.x},${fact.y})` : `州际高速${fromWest ? '东' : '西'}出口`,
        startRoad: isImport ? hwEntry : fact.road,
        goalRoad: isImport ? fact.road : { x: fromWest ? this.W - 1 : 0, y: HIGHWAY_Y },
        destBuilding: isImport ? fact : null, color: 0xea580c
      });
    } else if (C.length) {
      const shop = C[Math.floor(Math.random() * C.length)];
      this._spawnVehicle({
        model: 'car_sedan', tripType: 'outside_tourist',
        originLabel: '州际高速游客', destLabel: `CBD观光(${shop.x},${shop.y})`,
        startRoad: hwEntry, goalRoad: shop.road, destBuilding: shop, color: 0x22d3ee
      });
    }
  }

  _spawnTransitBus() {
    const hubs = this.buildings.filter(b => b.kind === 'S_BUS' && b.road);
    if (!hubs.length) return;
    if (this.vehicles.filter(v => v.tripType === 'transit_bus').length >= hubs.length * 4) return;
    const hub = hubs[Math.floor(Math.random() * hubs.length)];
    const targets = this.buildings.filter(b => (b.kind.startsWith('C') || b.kind.startsWith('R')) && b.state === 'normal' && b.road);
    if (!targets.length) return;
    const dest = targets[Math.floor(Math.random() * targets.length)];
    this._spawnVehicle({
      model: 'bus_transit', tripType: 'transit_bus',
      originLabel: `公交总站(${hub.x},${hub.y})`,
      destLabel: `公交环线(${dest.x},${dest.y})`,
      startRoad: hub.road, goalRoad: dest.road,
      destBuilding: dest, originBuilding: hub, color: 0x06b6d4
    });
  }

  _dispatchService(kind, target) {
    const depotKind = kind === 'service_garbage' ? 'S_TRASH' : 'S_DEATH';
    const depots = this.buildings.filter(b => b.kind === depotKind && b.road);
    if (!depots.length || !target.road) return false;
    if (this.vehicles.filter(v => v.tripType === kind).length >= depots.length * 6) return false;
    const depot = [...depots].sort((a, b) =>
      (Math.abs(a.x - target.x) + Math.abs(a.y - target.y)) - (Math.abs(b.x - target.x) + Math.abs(b.y - target.y))
    )[0];
    const ok = this._spawnVehicle({
      model: kind === 'service_garbage' ? 'truck_garbage' : 'car_hearse',
      tripType: kind,
      originLabel: `${kind === 'service_garbage' ? '垃圾厂' : '火葬场'}(${depot.x},${depot.y})`,
      destLabel: `服务目标(${target.x},${target.y})`,
      startRoad: depot.road, goalRoad: target.road,
      destBuilding: target, originBuilding: depot,
      color: kind === 'service_garbage' ? 0xeab308 : 0x1e293b
    });
    if (ok) {
      if (kind === 'service_garbage') target.trashDispatched = true;
      else target.hearseDispatched = true;
    }
    return ok;
  }

  // ---------------- 铁路火车与地下地铁仿真引擎 ----------------

  _findTrackPath(start, goal, isMetro = false) {
    if (!start || !goal) return null;
    const key = (x, y) => (y << 7) | x;
    const sk = key(start.x, start.y), gk = key(goal.x, goal.y);
    if (sk === gk) return [start];
    const q = [start];
    const came = new Map([[sk, null]]);
    let qi = 0;
    while (qi < q.length) {
      const cur = q[qi++];
      for (const d of DIRS) {
        const nx = cur.x + DIR_VEC[d].dx, ny = cur.y + DIR_VEC[d].dy;
        if (!this.inBounds(nx, ny)) continue;
        const t = this.grid[ny][nx];
        if (isMetro ? !t.hasMetro : !t.hasRail) continue;
        const nk = key(nx, ny);
        if (came.has(nk)) continue;
        came.set(nk, cur);
        if (nk === gk) {
          const path = [];
          let p = { x: nx, y: ny };
          while (p) { path.push(p); p = came.get(key(p.x, p.y)); }
          return path.reverse();
        }
        q.push({ x: nx, y: ny });
      }
    }
    return null;
  }

  _findAdjRail(x, y) {
    for (const d of DIRS) {
      const nx = x + DIR_VEC[d].dx, ny = y + DIR_VEC[d].dy;
      if (this.inBounds(nx, ny) && this.grid[ny][nx].hasRail) return { x: nx, y: ny };
    }
    return null;
  }

  _spawnRailTrain() {
    if (this.trains.length >= 3) return;
    // 查找所有铁路端点或火车站相邻铁轨
    const railStations = this.buildings
      .filter(b => b.kind === 'S_TRAIN')
      .map(b => this._findAdjRail(b.x, b.y))
      .filter(Boolean);
    const edgeRails = [];
    for (let y = 2; y < this.H - 2; y++) {
      if (this.grid[y][1].hasRail) edgeRails.push({ x: 1, y });
      if (this.grid[y][this.W - 2].hasRail) edgeRails.push({ x: this.W - 2, y });
    }
    const ends = edgeRails.length >= 2 ? edgeRails : railStations;
    if (ends.length < 2) return;
    const goEast = this.trains.length % 2 === 0;
    const s = goEast ? ends[0] : ends[ends.length - 1];
    const g = goEast ? ends[ends.length - 1] : ends[0];
    const path = this._findTrackPath(s, g, false);
    if (!path || path.length < 6) return;
    const stopSet = new Set(railStations.map(r => `${r.x},${r.y}`));
    this.trains.push({
      id: this.nextTrainId++,
      kind: 'rail',
      path,
      dist: 3.5, // 以格为单位的连续里程（允许4节编组沿曲线平滑插值！）
      speed: 4.8,
      stopTimer: 0,
      stoppedAt: new Set(),
      stopSet,
      cars: 4
    });
    this.tripCounters.transit_train++;
  }

  _spawnMetroTrain() {
    if (this.metroTrains.length >= 3) return;
    const stations = this.buildings.filter(b => b.kind === 'S_METRO' && this.grid[b.y][b.x].hasMetro);
    if (stations.length < 2) return;
    const rev = this.metroTrains.length % 2 === 1;
    const s = rev ? stations[stations.length - 1] : stations[0];
    const g = rev ? stations[0] : stations[stations.length - 1];
    const path = this._findTrackPath({ x: s.x, y: s.y }, { x: g.x, y: g.y }, true);
    if (!path || path.length < 4) return;
    const stopSet = new Set(stations.map(st => `${st.x},${st.y}`));
    this.metroTrains.push({
      id: this.nextTrainId++,
      kind: 'metro',
      path,
      dist: 1.5,
      speed: 5.6,
      stopTimer: 0,
      stoppedAt: new Set(),
      stopSet,
      cars: 3
    });
    this.tripCounters.transit_metro++;
  }

  _stepTrackTrains(list, sdt) {
    for (let i = list.length - 1; i >= 0; i--) {
      const tr = list[i];
      if (tr.stopTimer > 0) {
        tr.stopTimer -= sdt;
        continue;
      }
      tr.dist += tr.speed * sdt;
      const idx = Math.floor(tr.dist);
      if (idx >= tr.path.length - 1) {
        // 往返折返运行（像真实铁路/地铁一样不间断往返！）
        tr.path = [...tr.path].reverse();
        tr.dist = 1.5;
        tr.stoppedAt.clear();
        tr.stopTimer = 1.6;
        this.stats.totalCompletedTrips++;
        if (tr.kind === 'rail') this.tripCounters.transit_train++;
        else this.tripCounters.transit_metro++;
        continue;
      }
      const node = tr.path[idx];
      const nk = `${node.x},${node.y}`;
      if (tr.stopSet.has(nk) && !tr.stoppedAt.has(nk) && idx > 2 && idx < tr.path.length - 3) {
        tr.stoppedAt.add(nk);
        tr.stopTimer = 2.0; // 到站停靠上下客 2 秒！
      }
    }
  }

  // ---------------- 主步进 ----------------

  step(dt) {
    const sdt = Math.min(0.1, dt);
    this.time += sdt;
    this.dayTime = (this.dayTime + sdt * 0.12) % 24;

    const isRush = (this.dayTime >= 7 && this.dayTime <= 10) || (this.dayTime >= 17 && this.dayTime <= 20);
    const rushMult = isRush ? 1.32 : 1.0;

    // 立体公共交通（公交总站 + 城市地铁 + 城际火车）真实大幅削减私家车通勤！
    const busHubs = this.buildings.filter(b => b.kind === 'S_BUS').length;
    const metroStations = this.buildings.filter(b => b.kind === 'S_METRO').length;
    const trainStations = this.buildings.filter(b => b.kind === 'S_TRAIN').length;
    const busCut = busHubs >= 2 ? 0.64 : busHubs === 1 ? 0.78 : 1.0;
    const metroCut = Math.max(0.55, 1.0 - Math.min(4, metroStations) * 0.11);
    const transitCut = Math.max(0.42, busCut * metroCut);

    const popScale = Math.max(0.35, this.population / 1500);
    this.spawnTimers.commute -= sdt * popScale * rushMult * transitCut;
    if (this.spawnTimers.commute <= 0) {
      this.spawnTimers.commute = 0.56;
      this._spawnCommuteTrip();
    }

    this.spawnTimers.freight -= sdt * this.params.freightMult * Math.max(0.45, popScale);
    if (this.spawnTimers.freight <= 0) {
      this.spawnTimers.freight = 0.85;
      this._spawnSupplyFreightTrip();
    }

    const railCut = trainStations >= 2 ? 0.72 : trainStations === 1 ? 0.86 : 1.0;
    this.spawnTimers.outside -= sdt * Math.max(0.5, popScale) * railCut;
    if (this.spawnTimers.outside <= 0) {
      this.spawnTimers.outside = 0.74;
      this._spawnOutsideHighwayTrip();
    }

    if (busHubs > 0) {
      this.spawnTimers.bus -= sdt;
      if (this.spawnTimers.bus <= 0) {
        this.spawnTimers.bus = 3.2;
        this._spawnTransitBus();
      }
    }

    // 城际火车 & 地下地铁定时发车与运行
    this.spawnTimers.rail -= sdt;
    if (this.spawnTimers.rail <= 0) {
      this.spawnTimers.rail = 4.5;
      this._spawnRailTrain();
    }
    this.spawnTimers.metro -= sdt;
    if (this.spawnTimers.metro <= 0) {
      this.spawnTimers.metro = 3.8;
      this._spawnMetroTrain();
    }
    this._stepTrackTrains(this.trains, sdt);
    this._stepTrackTrains(this.metroTrains, sdt);

    this.spawnTimers.zoneGrow -= sdt;
    if (this.spawnTimers.zoneGrow <= 0) {
      this.spawnTimers.zoneGrow = 1.1;
      this._tryGrowZonedTile();
    }

    this._stepVehiclesPhysics(sdt);
    this._stepBuildings(sdt);

    this.fiscalTimer -= sdt;
    if (this.fiscalTimer <= 0) {
      this.fiscalTimer = 4.0;
      this._stepEconomy();
    }
  }

  _tryGrowZonedTile() {
    const cands = [];
    for (let y = 2; y < this.H - 2; y++) {
      for (let x = 2; x < this.W - 2; x++) {
        const t = this.grid[y][x];
        if (t.zone && !this.buildingMap.has(`${x},${y}`) && this._findAdjRoad(x, y)) cands.push(t);
      }
    }
    if (!cands.length) return;
    // 每次生长最多 2 栋，让 120×120 大城发育更明快
    for (let k = 0; k < Math.min(2, cands.length); k++) {
      const idx = Math.floor(Math.random() * cands.length);
      const t = cands.splice(idx, 1)[0];
      const kind = t.zone === 'R' ? (Math.random() < 0.38 ? 'R2' : 'R1')
        : t.zone === 'C' ? (Math.random() < 0.45 ? 'C2' : 'C1') : 'I1';
      this.placeBuilding(t.x, t.y, kind, true);
    }
  }

  _stepVehiclesPhysics(sdt) {
    for (let y = 0; y < this.H; y++) {
      for (let x = 0; x < this.W; x++) {
        const t = this.grid[y][x];
        if (t.roadType) {
          t.vehCount = 0; t.jammedCount = 0;
          t.laneCounts[0] = 0; t.laneCounts[1] = 0; t.laneCounts[2] = 0;
        }
      }
    }

    const buckets = new Map();
    const bKey = (x, y, dir, lane) => `${x},${y},${dir},${lane}`;
    for (const v of this.vehicles) {
      const node = v.path[v.idx];
      if (!node) continue;
      const k = bKey(node.x, node.y, v.dir, v.lane);
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(v);
      const t = this.grid[node.y][node.x];
      t.vehCount++;
      if (v.lane < 3) t.laneCounts[v.lane]++;
    }
    for (const arr of buckets.values()) arr.sort((a, b) => a.progress - b.progress);

    const ewGreen = Math.floor(this.time / 4.0) % 2 === 0;
    let jammedTotal = 0;

    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      const curNode = v.path[v.idx], nextNode = v.path[v.idx + 1];
      if (!curNode) { this.vehicles.splice(i, 1); continue; }
      const tile = this.grid[curNode.y][curNode.x];
      if (!tile.roadType) { this.vehicles.splice(i, 1); continue; }
      if (v.lane >= tile.lanes) v.lane = tile.lanes - 1;
      if (v.mergeBrake > 0) v.mergeBrake = Math.max(0, v.mergeBrake - sdt);

      const desired = this.computeDesiredLane(v);
      v.laneReason = desired.reason;

      if (tile.lanes > 1) {
        if (v.lane !== desired.lane) {
          const stepLane = v.lane + Math.sign(desired.lane - v.lane);
          const targetArr = buckets.get(bKey(curNode.x, curNode.y, v.dir, stepLane)) || [];
          const clear = !targetArr.some(o => Math.abs(o.progress - v.progress) < v.gapNeeded * 0.85);
          if (clear && Math.random() < 3.6 * sdt) {
            v.lane = stepLane;
            v.mergeBrake = tile.isRoundabout ? 0.15 : 0.55;
          }
        } else if (v.stopped && v.laneReason === '直行巡航') {
          const overtakeProb = (1 - this.params.laneStubbornness) * 2.5 * sdt;
          if (Math.random() < overtakeProb) {
            const alt = v.lane + 1 < tile.lanes ? v.lane + 1 : v.lane - 1;
            const altArr = buckets.get(bKey(curNode.x, curNode.y, v.dir, alt)) || [];
            if (!altArr.some(o => Math.abs(o.progress - v.progress) < v.gapNeeded)) v.lane = alt;
          }
        }
      }

      let blocked = v.mergeBrake > 0;
      const myB = buckets.get(bKey(curNode.x, curNode.y, v.dir, v.lane)) || [];
      if (!blocked) {
        for (const o of myB) {
          if (o.id !== v.id && o.progress > v.progress && (o.progress - v.progress) < Math.max(v.gapNeeded, o.gapNeeded)) {
            blocked = true;
            if (v.waitTime > 2) v.laneReason = `被前方${o.isHeavy ? '重型车' : '车辆'}物理堵住(${v.waitTime.toFixed(1)}s)`;
            break;
          }
        }
      }

      if (!blocked && v.progress > 0.62 && nextNode) {
        const nt = this.grid[nextNode.y][nextNode.x];
        if (nt.isIntersection && nt.hasLight && !nt.isRoundabout) {
          const goingEW = (v.dir === 'E' || v.dir === 'W');
          if ((goingEW && !ewGreen) || (!goingEW && ewGreen)) {
            blocked = true;
            v.laneReason = '路口红灯排队等待';
          }
        }
        if (!blocked) {
          const nDir = (v.idx + 2 < v.path.length) ? dirBetween(nextNode, v.path[v.idx + 2]) : v.dir;
          const tLane = Math.min(v.lane, Math.max(0, nt.lanes - 1));
          const nArr = buckets.get(bKey(nextNode.x, nextNode.y, nDir, tLane)) || [];
          if (nArr.some(o => o.progress < v.gapNeeded * 1.12)) {
            blocked = true;
            v.laneReason = '前方路口塞满，跨格回堵停滞';
          }
        }
      }

      if (blocked) {
        v.stopped = true;
        v.waitTime += sdt;
        if (v.waitTime >= 2.6) { jammedTotal++; tile.jammedCount++; }
        if (v.waitTime >= 40) {
          this.stats.despawnedJammed++;
          if (v.tripType === 'service_garbage' && v.destBuilding) v.destBuilding.trashDispatched = false;
          if (v.tripType === 'service_hearse' && v.destBuilding) v.destBuilding.hearseDispatched = false;
          this.vehicles.splice(i, 1);
          continue;
        }
      } else {
        const roadSpec = ROAD_TYPES[tile.roadType];
        v.stopped = false;
        v.waitTime = Math.max(0, v.waitTime - sdt * 2.2);
        v.progress += roadSpec.speed * v.speedMult * sdt;

        if (v.progress >= 1.0) {
          v.progress -= 1.0;
          v.idx++;
          if ((v.tripType === 'service_garbage' || v.tripType === 'service_hearse') && v.path[v.idx]) {
            const cap = v.tripType === 'service_garbage' ? 10 : 5;
            if ((v.collected || 0) < cap) {
              const rn = v.path[v.idx];
              for (const d of DIRS) {
                const b = this.buildingMap.get(`${rn.x + DIR_VEC[d].dx},${rn.y + DIR_VEC[d].dy}`);
                if (!b || b.state !== 'normal') continue;
                if (v.tripType === 'service_garbage' && b.trash >= 30) {
                  b.trash = 0; b.trashOverTimer = 0; b.trashDispatched = false; v.collected = (v.collected || 0) + 1;
                } else if (v.tripType === 'service_hearse' && b.deceased > 0) {
                  b.deceased = 0; b.deathTimer = 0; b.hearseDispatched = false; v.collected = (v.collected || 0) + 1;
                }
                if ((v.collected || 0) >= cap) break;
              }
            }
          }
          if (v.idx >= v.path.length - 1) {
            this._onVehicleArrive(v, i);
          } else {
            v.dir = dirBetween(v.path[v.idx], v.path[v.idx + 1]);
            const nt = this.grid[v.path[v.idx].y][v.path[v.idx].x];
            if (v.lane >= nt.lanes) {
              v.lane = nt.lanes - 1;
              if (tile.lanes > nt.lanes) v.mergeBrake = 0.65;
            }
          }
        }
      }
    }

    const total = this.vehicles.length;
    const flowNow = total > 0 ? Math.round(((total - jammedTotal) / total) * 100) : 100;
    this.trafficFlow += (flowNow - this.trafficFlow) * Math.min(1, sdt * 1.5);
    this.stats.peakVehicles = Math.max(this.stats.peakVehicles, total);
    this.stats.peakJammed = Math.max(this.stats.peakJammed, jammedTotal);
  }

  _onVehicleArrive(v, idx) {
    this.stats.totalCompletedTrips++;
    if (v.tripType === 'supply_freight' && v.destBuilding && v.destBuilding.state === 'normal') {
      v.destBuilding.goods = Math.min(100, v.destBuilding.goods + 85);
      v.destBuilding.outOfGoodsTimer = 0;
      for (const d of DIRS) {
        const nb = this.buildingMap.get(`${v.destBuilding.x + DIR_VEC[d].dx},${v.destBuilding.y + DIR_VEC[d].dy}`);
        if (nb && nb.state === 'normal' && nb.kind.startsWith('C') && nb.goods < 75) {
          nb.goods = Math.min(100, nb.goods + 55); nb.outOfGoodsTimer = 0;
        }
      }
    }
    if ((v.tripType === 'service_garbage' || v.tripType === 'service_hearse' || v.tripType === 'transit_bus') && !v.returning) {
      const b = v.destBuilding;
      if (b && b.state === 'normal') {
        if (v.tripType === 'service_garbage') { b.trash = 0; b.trashOverTimer = 0; b.trashDispatched = false; }
        else if (v.tripType === 'service_hearse') { b.deceased = 0; b.deathTimer = 0; b.hearseDispatched = false; }
      }
      if (v.originBuilding && v.originBuilding.road) {
        const back = this.findPath(v.path[v.path.length - 1], v.originBuilding.road);
        if (back && back.length >= 2) {
          v.returning = true; v.path = back; v.idx = 0; v.progress = 0.05; v.dir = dirBetween(back[0], back[1]);
          v.destLabel = `返回${v.originLabel}`;
          return;
        }
      }
    }
    this.vehicles.splice(idx, 1);
  }

  _stepBuildings(sdt) {
    let outOfGoods = 0, abandoned = 0;
    for (const b of this.buildings) {
      if (b.kind.startsWith('S_') || b.kind === 'P') continue;
      if (b.state === 'abandoned') { abandoned++; continue; }

      if (b.kind.startsWith('C')) {
        b.goods = Math.max(0, b.goods - 0.16 * sdt);
        if (b.goods <= 5) { outOfGoods++; b.outOfGoodsTimer += sdt; }
        else b.outOfGoodsTimer = Math.max(0, b.outOfGoodsTimer - sdt * 2);
      }

      b.trash = Math.min(100, b.trash + 0.11 * sdt);
      if (b.trash >= 65 && !b.trashDispatched) this._dispatchService('service_garbage', b);
      if (b.trash >= 98) b.trashOverTimer += sdt; else b.trashOverTimer = Math.max(0, b.trashOverTimer - sdt);

      if (b.kind.startsWith('R')) {
        if (this.params.deathSync > 0.1) {
          const targetAge = (this.time * (1.5 + this.params.deathSync * 2.0)) % 120;
          b.ageClock += (targetAge - b.ageClock) * Math.min(1, sdt * this.params.deathSync * 1.4);
          if (b.ageClock > 116 && b.deceased === 0 && Math.random() < sdt * 0.35) b.deceased = 1;
        } else {
          b.ageClock += sdt;
          if (b.ageClock >= 280) { b.ageClock = 0; b.deceased = 1; }
        }
        if (b.deceased > 0) {
          if (!b.hearseDispatched) this._dispatchService('service_hearse', b);
          b.deathTimer += sdt;
        } else b.deathTimer = Math.max(0, b.deathTimer - sdt);
      }

      if (b.outOfGoodsTimer >= 65 || b.trashOverTimer >= 65 || b.deathTimer >= 80) {
        b.state = 'abandoned';
        b.trashDispatched = false; b.hearseDispatched = false;
        this.dirtyBuildings = true;
      }
    }
    this.stats.outOfGoodsShops = outOfGoods;
    this.stats.abandonedBuildings = abandoned;
  }

  _recomputeUtilityGrids() {
    for (let y = 0; y < this.H; y++) {
      for (let x = 0; x < this.W; x++) {
        this.grid[y][x].hasPower = false;
        this.grid[y][x].hasWater = false;
      }
    }

    // 1. 真实电网连通性 BFS（电厂 -> 周边建筑/道路地下电缆 + 高压输电塔 8 格远程跨河输电！）
    const pQueue = [];
    const pVis = new Set();
    const pylons = [];
    for (const b of this.buildings) {
      if (b.kind === 'S_POWER') {
        const k = (b.y << 7) | b.x;
        pVis.add(k); pQueue.push({ x: b.x, y: b.y, isPylon: true });
        this.grid[b.y][b.x].hasPower = true;
      } else if (b.kind === 'S_PYLON') {
        pylons.push(b);
      }
    }
    const pushP = (nx, ny, isPylon = false) => {
      if (!this.inBounds(nx, ny)) return;
      const k = (ny << 7) | nx;
      if (pVis.has(k)) return;
      pVis.add(k);
      this.grid[ny][nx].hasPower = true;
      pQueue.push({ x: nx, y: ny, isPylon });
    };
    while (pQueue.length) {
      const cur = pQueue.shift();
      // 周围 2 格内所有道路与建筑均可传导城市配电网
      const rad = cur.isPylon ? 3 : 2;
      for (let dy = -rad; dy <= rad; dy++) {
        for (let dx = -rad; dx <= rad; dx++) {
          const nx = cur.x + dx, ny = cur.y + dy;
          if (!this.inBounds(nx, ny)) continue;
          const t = this.grid[ny][nx];
          if (t.roadType || this.buildingMap.has(`${nx},${ny}`)) {
            pushP(nx, ny, this.buildingMap.get(`${nx},${ny}`)?.kind === 'S_PYLON');
          }
        }
      }
      // 高压输电铁塔/电厂支持 9 格远距离架空输电跳跃（可跨河、跨森林输电！）
      if (cur.isPylon) {
        for (const py of pylons) {
          if (Math.hypot(py.x - cur.x, py.y - cur.y) <= 9.5) pushP(py.x, py.y, true);
        }
      }
    }

    // 2. 真实水网连通性 BFS（河岸水泵站 -> 沿所有道路地下供水主管道传导至沿街建筑！）
    const wQueue = [];
    const wVis = new Set();
    const pushW = (nx, ny) => {
      if (!this.inBounds(nx, ny)) return;
      const k = (ny << 7) | nx;
      if (wVis.has(k)) return;
      wVis.add(k);
      this.grid[ny][nx].hasWater = true;
      wQueue.push({ x: nx, y: ny });
    };
    for (const b of this.buildings) {
      if (b.kind === 'S_WATER') pushW(b.x, b.y);
    }
    while (wQueue.length) {
      const cur = wQueue.shift();
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (Math.abs(dx) + Math.abs(dy) > 2) continue;
          const nx = cur.x + dx, ny = cur.y + dy;
          if (!this.inBounds(nx, ny)) continue;
          const t = this.grid[ny][nx];
          if (t.roadType || this.buildingMap.has(`${nx},${ny}`)) pushW(nx, ny);
        }
      }
    }
    this.dirtyUtilities = false;
  }

  _recomputeCityStats() {
    if (this.dirtyUtilities) this._recomputeUtilityGrids();
    let pop = 0, pLoad = 0, pCap = 0, wLoad = 0, wCap = 0, sumH = 0, cnt = 0;
    let unpow = 0, unwat = 0;
    let hospitals = 0, fires = 0, polices = 0, schools = 0, parks = 0;

    for (const b of this.buildings) {
      const spec = BUILDING_SPECS[b.kind];
      if (!spec) continue;
      if (spec.mw < 0) pCap += -spec.mw;
      else if (b.state === 'normal') pLoad += spec.mw;
      if ((spec.water || 0) < 0) {
        const nearRiver = Math.abs(b.x - this.riverCenterAt(b.y)) <= 8.5;
        wCap += nearRiver ? -spec.water : Math.round(-spec.water * 0.65);
      } else if (b.state === 'normal') {
        wLoad += (spec.water || 0);
      }

      if (b.kind === 'S_HOSPITAL') hospitals++;
      else if (b.kind === 'S_FIRE') fires++;
      else if (b.kind === 'S_POLICE') polices++;
      else if (b.kind === 'S_SCHOOL') schools++;
      else if (b.kind === 'P') parks++;

      b.hasPower = this.grid[b.y][b.x].hasPower && pCap > 0;
      b.hasWater = this.grid[b.y][b.x].hasWater && wCap > 0;
      if (b.state === 'normal' && !b.kind.startsWith('S_') && b.kind !== 'P') {
        if (!b.hasPower) unpow++;
        if (!b.hasWater) unwat++;
      }
    }

    const civicBonus = Math.min(18, hospitals * 4 + fires * 3 + polices * 3 + schools * 4 + Math.min(4, parks * 0.5));
    for (const b of this.buildings) {
      if (b.state === 'normal' && b.kind.startsWith('R')) pop += b.pop;
      if (b.state === 'normal' && !b.kind.startsWith('S_') && b.kind !== 'P') {
        let h = 76 + civicBonus;
        if (!b.hasPower) h -= 22;
        if (!b.hasWater) h -= 22;
        if (b.kind.startsWith('C') && b.goods <= 5) h -= 30;
        if (b.trash >= 65) h -= 14;
        if (b.deceased > 0) h -= 20;
        h -= (100 - this.trafficFlow) * 0.25;
        b.happiness = Math.max(10, Math.min(99, h));
        sumH += b.happiness; cnt++;
      }
    }
    this.population = pop;
    this.powerLoad = Math.round(pLoad);
    this.powerCap = Math.round(pCap);
    this.waterLoad = Math.round(wLoad);
    this.waterCap = Math.round(wCap);
    this.unpoweredCount = unpow;
    this.unwateredCount = unwat;
    this.avgHappiness = cnt ? Math.round(sumH / cnt) : 80;
  }

  _stepEconomy() {
    this._recomputeCityStats();
    let rev = 0, upkeep = 0;
    for (const b of this.buildings) {
      const spec = BUILDING_SPECS[b.kind];
      upkeep += spec.upkeep;
      if (b.state !== 'normal') continue;
      if (b.kind.startsWith('R')) rev += b.pop * 0.45 * (this.taxRate / 9);
      if (b.kind.startsWith('C')) rev += (b.goods > 5 ? 16 : 3) * (this.taxRate / 9);
      if (b.kind.startsWith('I')) rev += 14 * (this.taxRate / 9);
    }
    for (let y = 0; y < this.H; y++)
      for (let x = 0; x < this.W; x++)
        if (this.grid[y][x].roadType) upkeep += ROAD_TYPES[this.grid[y][x].roadType].upkeep;

    this.lastCashflow = Math.round(rev - upkeep);
    this.treasury += this.lastCashflow;

    const spots = [];
    for (let y = 0; y < this.H; y++) {
      for (let x = 0; x < this.W; x++) {
        const t = this.grid[y][x];
        if (t.roadType && t.jammedCount >= 2) {
          spots.push({ x, y, roadType: t.roadType, lanes: t.lanes, veh: t.vehCount, jammed: t.jammedCount, laneCounts: [...t.laneCounts] });
        }
      }
    }
    spots.sort((a, b) => b.jammed - a.jammed);
    this.jamHotspots = spots.slice(0, 5);
  }
}
