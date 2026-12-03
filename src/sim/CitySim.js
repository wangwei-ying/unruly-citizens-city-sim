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
  road2:   { name: '双向2车道街路', lanes: 1, speed: 2.0, cost: 25,  upkeep: 0.35, hasLight: true },
  road4:   { name: '双向4车道大道', lanes: 2, speed: 2.6, cost: 55,  upkeep: 0.8,  hasLight: true },
  road6:   { name: '双向6车道主干', lanes: 3, speed: 3.1, cost: 95,  upkeep: 1.35, hasLight: true },
  highway: { name: '洲际高速/匝道', lanes: 3, speed: 4.5, cost: 130, upkeep: 1.8,  hasLight: false }
};

export const BUILDING_SPECS = {
  R1:      { name: '低密别墅',   zone: 'R', cost: 0,    upkeep: 0,  mw: 0.8,  pop: 12, model: 'house_r1' },
  R2:      { name: '现代公寓',   zone: 'R', cost: 0,    upkeep: 0,  mw: 1.8,  pop: 36, model: 'apartment_r2' },
  C1:      { name: '沿街商铺',   zone: 'C', cost: 0,    upkeep: 0,  mw: 1.2,  pop: 0,  model: 'shop_c1' },
  C2:      { name: 'CBD摩天楼',  zone: 'C', cost: 0,    upkeep: 0,  mw: 2.8,  pop: 0,  model: 'tower_c2' },
  I1:      { name: '工业厂房',   zone: 'I', cost: 0,    upkeep: 0,  mw: 2.4,  pop: 0,  model: 'factory_i1' },
  S_POWER: { name: '发电厂',     zone: 'S', cost: 1200, upkeep: 45, mw: -180, pop: 0,  model: 'power_plant' },
  S_TRASH: { name: '垃圾处理厂', zone: 'S', cost: 1100, upkeep: 38, mw: 3.0,  pop: 0,  model: 'depot_trash' },
  S_DEATH: { name: '火葬场',     zone: 'S', cost: 1100, upkeep: 35, mw: 2.0,  pop: 0,  model: 'depot_death' },
  S_BUS:   { name: '公交总站',   zone: 'S', cost: 1800, upkeep: 52, mw: 3.5,  pop: 0,  model: 'depot_bus' },
  P:       { name: '市民公园',   zone: 'P', cost: 450,  upkeep: 14, mw: 0.5,  pop: 0,  model: 'park' }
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
    this.reset('classic_jam');
  }

  reset(preset = 'classic_jam') {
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
    this.nextVehId = 1;
    this.dirtyTerrain = true;
    this.dirtyRoads = true;
    this.dirtyBuildings = true;
    this.dirtyTrees = true;

    this.tripCounters = {
      outside_freight: 0,
      outside_tourist: 0,
      supply_freight: 0,
      commute_work: 0,
      commute_shop: 0,
      transit_bus: 0,
      service_garbage: 0,
      service_hearse: 0
    };
    this.jamHotspots = [];
    this.spawnTimers = { commute: 0.25, freight: 0.45, outside: 0.55, bus: 3.0, zoneGrow: 1.2 };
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
          // 柔和的谷地微起伏 + 自然森林片区（开发时自动砍伐）
          const forestNoise = Math.sin(x * 0.12) * Math.cos(y * 0.14) + Math.sin((x + y) * 0.07);
          if (forestNoise > 0.72 && distRiver > 4.5 && Math.abs(y - HIGHWAY_Y) > 2 && ((x * 13 + y * 29) % 4 === 0)) {
            hasTree = true;
          }
        }

        row.push({
          x, y, terrain, elev, hasTree,
          roadType: null, lanes: 0, isBridge: false, isRoundabout: false,
          hasLight: false, isIntersection: false, zone: null,
          vehCount: 0, jammedCount: 0, laneCounts: [0, 0, 0]
        });
      }
      this.grid.push(row);
    }

    // 铺设横贯 120 格的东西向洲际 6 车道高速公路（含跨河高速大桥！）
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

  setZone(x, y, zoneType) {
    if (!this.inBounds(x, y)) return false;
    const t = this.grid[y][x];
    if (t.terrain !== 'grass' || t.roadType !== null) return false;
    if (!this._findAdjRoad(x, y)) return false;
    t.zone = zoneType;
    if (t.hasTree) { t.hasTree = false; this.dirtyTrees = true; }
    this.dirtyTerrain = true;
    return true;
  }

  placeBuilding(x, y, kind, free = false) {
    if (!this.inBounds(x, y)) return false;
    const t = this.grid[y][x];
    if (t.terrain !== 'grass' || t.roadType !== null) return false;
    const key = `${x},${y}`;
    if (this.buildingMap.has(key)) return false;
    const spec = BUILDING_SPECS[kind];
    if (!spec) return false;
    const road = this._findAdjRoad(x, y);
    if (!road && kind !== 'S_POWER' && kind !== 'P') return false;
    if (!free && this.treasury < spec.cost) return false;

    if (!free) this.treasury -= spec.cost;
    if (t.hasTree) { t.hasTree = false; this.dirtyTrees = true; }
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
      trashDispatched: false,
      hearseDispatched: false,
      rotation: this._faceRoadRotation(x, y, road)
    };
    this.buildings.push(b);
    this.buildingMap.set(key, b);
    t.zone = (spec.zone === 'R' || spec.zone === 'C' || spec.zone === 'I') ? spec.zone : null;
    this.dirtyBuildings = true;
    return b;
  }

  bulldoze(x, y) {
    if (!this.inBounds(x, y) || y === HIGHWAY_Y) return false;
    const key = `${x},${y}`;
    if (this.buildingMap.has(key)) {
      this.buildingMap.delete(key);
      this.buildings = this.buildings.filter(i => i.id !== key);
      this.dirtyBuildings = true;
      return true;
    }
    const t = this.grid[y][x];
    if (t.roadType) {
      t.roadType = null; t.lanes = 0; t.isBridge = false; t.isRoundabout = false; t.hasLight = false; t.isIntersection = false;
      this.dirtyRoads = true;
      this._recomputeIntersections();
      return true;
    }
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
  }

  // ---------------- 3 套 120×120 预设场景 ----------------

  _buildPresetBlankValley() {
    // 超大 120×120 空白双河谷地，仅保留西岸高速引道 + 初始配套（超 12,000 空地可自由建设！）
    this.buildRoadLine(28, HIGHWAY_Y + 1, 28, 22, 'road4', true);
    this.buildRoadLine(20, 22, 36, 22, 'road2', true);
    this.placeBuilding(18, 21, 'S_POWER', true);
    this.placeBuilding(18, 23, 'S_TRASH', true);
  }

  _buildPresetClassicJam() {
    // 经典单高速口堵车城（西岸核心区，东岸整片 40×90 大平原完全空着等待 AI 跨河开发！）
    this.buildRoadLine(28, HIGHWAY_Y + 1, 28, 52, 'road2', true);
    for (const ry of [16, 20, 24, 28, 32, 36, 40, 44, 48]) {
      this.buildRoadLine(14, ry, 44, ry, 'road2', true);
    }
    for (const cx of [14, 21, 36, 44]) {
      this.buildRoadLine(cx, 16, cx, 48, 'road2', true);
    }

    for (let y = 17; y <= 47; y++) {
      for (let x = 15; x <= 27; x++) {
        if (this.grid[y][x].roadType || !this._findAdjRoad(x, y)) continue;
        if ((x + y) % 5 === 0) continue;
        this.placeBuilding(x, y, (x + y) % 3 === 0 ? 'R2' : 'R1', true);
      }
    }
    for (let y = 17; y <= 31; y++) {
      for (let x = 29; x <= 43; x++) {
        if (this.grid[y][x].roadType || !this._findAdjRoad(x, y)) continue;
        if ((x + y) % 4 === 0) continue;
        this.placeBuilding(x, y, (x + y) % 2 === 0 ? 'C2' : 'C1', true);
      }
    }
    for (let y = 33; y <= 47; y++) {
      for (let x = 29; x <= 43; x++) {
        if (this.grid[y][x].roadType || !this._findAdjRoad(x, y)) continue;
        if ((x + y) % 4 === 0) continue;
        this.placeBuilding(x, y, 'I1', true);
      }
    }

    this.placeBuilding(13, 17, 'S_POWER', true);
    this.placeBuilding(13, 19, 'S_POWER', true);
    this.placeBuilding(13, 21, 'S_POWER', true);
    this.placeBuilding(13, 25, 'S_TRASH', true);
    this.placeBuilding(13, 29, 'S_DEATH', true);
    this.placeBuilding(20, 25, 'P', true);
    this.placeBuilding(35, 25, 'P', true);
  }

  _buildPresetOptimizedCity() {
    // 120×120 双岸跨河大都市示范城（双高速口 + 环岛 + 公交总站 + 跨河大桥连通东岸新区！）
    this.buildRoadLine(24, HIGHWAY_Y + 1, 24, 52, 'road6', true);
    this.buildRoadLine(44, HIGHWAY_Y + 1, 44, 52, 'road6', true);
    this.buildRoadLine(88, HIGHWAY_Y + 1, 88, 44, 'road6', true); // 东岸高速口！

    for (const ry of [18, 28, 38, 48]) {
      this.buildRoadLine(12, ry, 52, ry, 'road4', true);
    }
    for (const cx of [12, 18, 30, 38, 52]) {
      this.buildRoadLine(cx, 18, cx, 48, 'road4', true);
    }
    // 跨河 6 车道大桥直通东岸新城！
    this.buildRoadLine(52, 28, 96, 28, 'road6', true);
    this.buildRoadLine(78, 18, 96, 18, 'road4', true);
    this.buildRoadLine(78, 38, 96, 38, 'road4', true);
    this.buildRoadLine(78, 18, 78, 38, 'road4', true);
    this.buildRoadLine(96, 18, 96, 38, 'road4', true);

    // 关键枢纽改建 3D 环岛！
    this.buildRoundabout(24, 28, true);
    this.buildRoundabout(44, 28, true);
    this.buildRoundabout(88, 28, true);
    for (const ry of [18, 38, 48]) {
      this.grid[ry][24].hasLight = false;
      this.grid[ry][44].hasLight = false;
    }

    // 优先落位市政枢纽、双岸公交总站与公园（避免被后续 R/C/I 填充占用）
    this.placeBuilding(11, 19, 'S_POWER', true);
    this.placeBuilding(11, 21, 'S_POWER', true);
    this.placeBuilding(11, 23, 'S_POWER', true);
    this.placeBuilding(11, 25, 'S_POWER', true);
    this.placeBuilding(11, 29, 'S_TRASH', true);
    this.placeBuilding(11, 31, 'S_TRASH', true);
    this.placeBuilding(77, 29, 'S_TRASH', true);
    this.placeBuilding(11, 33, 'S_DEATH', true);
    this.placeBuilding(77, 33, 'S_DEATH', true);
    this.placeBuilding(23, 29, 'S_BUS', true);
    this.placeBuilding(87, 29, 'S_BUS', true);
    this.placeBuilding(17, 27, 'P', true);
    this.placeBuilding(83, 27, 'P', true);

    for (let y = 19; y <= 47; y++) {
      for (let x = 13; x <= 29; x++) {
        if (this.grid[y][x].roadType || this.buildingMap.has(`${x},${y}`) || !this._findAdjRoad(x, y)) continue;
        if ((x + y) % 5 === 0) continue;
        this.placeBuilding(x, y, (x + y) % 3 === 0 ? 'R2' : 'R1', true);
      }
    }
    for (let y = 19; y <= 37; y++) {
      for (let x = 31; x <= 43; x++) {
        if (this.grid[y][x].roadType || this.buildingMap.has(`${x},${y}`) || !this._findAdjRoad(x, y)) continue;
        if ((x + y) % 4 === 0) continue;
        this.placeBuilding(x, y, (x + y) % 2 === 0 ? 'C2' : 'C1', true);
      }
    }
    for (let y = 19; y <= 47; y++) {
      for (let x = 45; x <= 51; x++) {
        if (this.grid[y][x].roadType || this.buildingMap.has(`${x},${y}`) || !this._findAdjRoad(x, y)) continue;
        if ((x + y) % 4 === 0) continue;
        this.placeBuilding(x, y, 'I1', true);
      }
    }
    // 东岸新区住宅与CBD
    for (let y = 19; y <= 37; y++) {
      for (let x = 79; x <= 95; x++) {
        if (this.grid[y][x].roadType || this.buildingMap.has(`${x},${y}`) || !this._findAdjRoad(x, y)) continue;
        if ((x + y) % 3 === 0) continue;
        this.placeBuilding(x, y, x < 88 ? 'R2' : 'C2', true);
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

  // ---------------- 主步进 ----------------

  step(dt) {
    const sdt = Math.min(0.1, dt);
    this.time += sdt;
    this.dayTime = (this.dayTime + sdt * 0.12) % 24;

    const isRush = (this.dayTime >= 7 && this.dayTime <= 10) || (this.dayTime >= 17 && this.dayTime <= 20);
    const rushMult = isRush ? 1.32 : 1.0;

    // 公交总站真实削减私家车通勤（1站 -28%，2站及以上 -44%！）
    const busHubs = this.buildings.filter(b => b.kind === 'S_BUS').length;
    const transitCut = busHubs >= 2 ? 0.56 : busHubs === 1 ? 0.72 : 1.0;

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

    this.spawnTimers.outside -= sdt * Math.max(0.5, popScale);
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

  _recomputeCityStats() {
    let pop = 0, load = 0, cap = 0, sumH = 0, cnt = 0;
    for (const b of this.buildings) {
      const spec = BUILDING_SPECS[b.kind];
      if (spec.mw < 0) cap += -spec.mw;
      else if (b.state === 'normal') load += spec.mw;
      if (b.state === 'normal' && b.kind.startsWith('R')) pop += b.pop;
      if (b.state === 'normal' && !b.kind.startsWith('S_') && b.kind !== 'P') {
        let h = 82;
        if (b.kind.startsWith('C') && b.goods <= 5) h -= 32;
        if (b.trash >= 65) h -= 14;
        if (b.deceased > 0) h -= 22;
        h -= (100 - this.trafficFlow) * 0.25;
        b.happiness = Math.max(10, Math.min(99, h));
        sumH += b.happiness; cnt++;
      }
    }
    this.population = pop;
    this.powerLoad = Math.round(load);
    this.powerCap = Math.round(cap);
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
