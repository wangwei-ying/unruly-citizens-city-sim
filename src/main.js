import { CitySim, MAP_W, MAP_H, ROAD_TYPES, BUILDING_SPECS } from './sim/CitySim.js';
import { AIMayor } from './sim/AIMayor.js';
import { CityRenderer3D, TILE } from './render/CityRenderer3D.js';

const sim = new CitySim();
const mayor = new AIMayor(sim, 'azhe');
const viewport = document.getElementById('viewport');
const renderer3d = new CityRenderer3D(viewport, sim);

let activeTool = 'inspect';
let simSpeed = 1;
let draggingRoadStart = null;
let inspectedObj = null;

function prewarmIfCity(preset, steps = 45) {
  if (preset !== 'blank_valley') {
    for (let i = 0; i < steps; i++) sim.step(0.1);
  }
}

function focusPresetCamera(preset) {
  if (preset === 'optimized_city') renderer3d.flyToTile(50, 23, 34);
  else if (preset === 'blank_valley') renderer3d.flyToTile(28, 22, 26);
  else renderer3d.flyToTile(28, 24, 28);
}

// ---------------- 顶部预设与 AI 市长控制 ----------------
document.querySelectorAll('[data-preset]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-preset]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const p = btn.dataset.preset;
    sim.reset(p);
    prewarmIfCity(p, 60);
    mayor.reset();
    inspectedObj = null;
    document.getElementById('inspector').style.display = 'none';
    focusPresetCamera(p);
    updateHUD();
  });
});

const aiToggleBtn = document.getElementById('btn-ai-toggle');
aiToggleBtn.addEventListener('click', () => {
  mayor.enabled = !mayor.enabled;
  aiToggleBtn.textContent = mayor.enabled ? '🤖 AI市长: 托管中' : '👤 手动建城中';
  aiToggleBtn.classList.toggle('ai-on', mayor.enabled);
});

document.getElementById('sel-mayor').addEventListener('change', (e) => {
  mayor.setProfile(e.target.value);
  mayor.reset();
  updateHUD();
});

document.getElementById('btn-focus-ai').addEventListener('click', () => {
  if (mayor.project && mayor.project.tiles[0]) {
    const t = mayor.project.tiles[Math.min(mayor.project.builtIdx, mayor.project.tiles.length - 1)] || mayor.project.tiles[0];
    renderer3d.flyToTile(t.x, t.y, 24);
  } else if (mayor.cursor) {
    renderer3d.flyToTile(mayor.cursor.x, mayor.cursor.y, 24);
  }
});

const utilBtn = document.getElementById('btn-utilities');
function setUtilitiesOverlay(on) {
  renderer3d.showUtilities = !!on;
  if (utilBtn) utilBtn.classList.toggle('active', renderer3d.showUtilities);
  renderer3d.syncUtilities();
  renderer3d.syncTrains();
}
if (utilBtn) {
  utilBtn.addEventListener('click', () => setUtilitiesOverlay(!renderer3d.showUtilities));
}

const atmoBtn = document.getElementById('btn-atmo');
const ATMO_CYCLE = [
  { id: 'day', label: '☀️ 晴天' },
  { id: 'sunset', label: '🌇 黄昏' },
  { id: 'night', label: '🌙 夜景' }
];
function applyAtmoUI(mode) {
  renderer3d.setAtmosphere(mode);
  const item = ATMO_CYCLE.find(i => i.id === mode) || ATMO_CYCLE[0];
  atmoBtn.textContent = item.label;
  atmoBtn.classList.toggle('active', mode !== 'day');
}
atmoBtn.addEventListener('click', () => {
  const idx = ATMO_CYCLE.findIndex(i => i.id === renderer3d.atmosphere);
  const next = ATMO_CYCLE[(idx + 1) % ATMO_CYCLE.length].id;
  applyAtmoUI(next);
});

const postFxBtn = document.getElementById('btn-postfx');
if (postFxBtn) {
  postFxBtn.addEventListener('click', () => {
    renderer3d.usePostFX = !renderer3d.usePostFX;
    postFxBtn.classList.toggle('active', renderer3d.usePostFX);
  });
}

// 底部 5 分组建造标签页切换（天际线风格紧凑工具栏）
document.querySelectorAll('[data-tab]').forEach(tabBtn => {
  tabBtn.addEventListener('click', () => {
    document.querySelectorAll('[data-tab]').forEach(b => b.classList.remove('active'));
    tabBtn.classList.add('active');
    const target = tabBtn.dataset.tab;
    document.querySelectorAll('.tool-group').forEach(g => {
      g.style.display = (g.id === `tab-${target}`) ? 'flex' : 'none';
    });
  });
});

document.querySelectorAll('[data-tool]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-tool]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    activeTool = btn.dataset.tool;
    renderer3d.setControlMode(activeTool === 'inspect');
    // 选中地铁工具或水电工具时，自动开启水电地铁透视方便施工！
    if (activeTool === 'metro' || activeTool === 'S_METRO' || activeTool === 'S_WATER' || activeTool === 'S_PYLON') {
      if (!renderer3d.showUtilities) setUtilitiesOverlay(true);
    }
  });
});

const speedBtns = { 0: 'btn-sp0', 1: 'btn-sp1', 2: 'btn-sp2', 4: 'btn-sp4' };
Object.entries(speedBtns).forEach(([sp, id]) => {
  document.getElementById(id).addEventListener('click', () => {
    simSpeed = Number(sp);
    Object.values(speedBtns).forEach(bid => document.getElementById(bid).classList.remove('active'));
    document.getElementById(id).classList.add('active');
  });
});

document.getElementById('btn-heatmap').addEventListener('click', (e) => {
  renderer3d.showHeatmap = !renderer3d.showHeatmap;
  e.target.classList.toggle('active', renderer3d.showHeatmap);
  renderer3d.syncHeatmap();
});

document.getElementById('insp-close').addEventListener('click', () => {
  inspectedObj = null;
  document.getElementById('inspector').style.display = 'none';
});

// ---------------- 120×120 交互小地图雷达 ----------------
const mmCanvas = document.getElementById('minimap');
const mmCtx = mmCanvas.getContext('2d');
const mmImg = mmCtx.createImageData(MAP_W, MAP_H);
let mmDragging = false;

function flyFromMiniMap(e) {
  const rect = mmCanvas.getBoundingClientRect();
  const tx = Math.max(0, Math.min(MAP_W - 1, Math.floor(((e.clientX - rect.left) / rect.width) * MAP_W)));
  const ty = Math.max(0, Math.min(MAP_H - 1, Math.floor(((e.clientY - rect.top) / rect.height) * MAP_H)));
  renderer3d.flyToTile(tx, ty, Math.max(22, Math.min(55, renderer3d.camera.position.y)));
}

mmCanvas.addEventListener('mousedown', (e) => { mmDragging = true; flyFromMiniMap(e); });
window.addEventListener('mousemove', (e) => { if (mmDragging) flyFromMiniMap(e); });
window.addEventListener('mouseup', () => { mmDragging = false; });

function drawMiniMap() {
  const data = mmImg.data;
  for (let y = 0; y < MAP_H; y++) {
    const row = sim.grid[y];
    for (let x = 0; x < MAP_W; x++) {
      const t = row[x];
      const idx = (y * MAP_W + x) * 4;
      let r = 68, g = 114, b = 62;
      if (t.terrain === 'water') { r = 34; g = 118; b = 178; }
      else if (t.terrain === 'hill') { r = 88; g = 104; b = 78; }
      else if (t.hasTree) { r = 46; g = 92; b = 50; }

      if (t.roadType) {
        if (t.isInterchange) { r = 250; g = 204; b = 21; }
        else if (t.isRoundabout) { r = 56; g = 189; b = 248; }
        else if (t.roadType === 'highway' || t.roadType === 'overpass') { r = 203; g = 213; b = 225; }
        else if (t.lanes >= 3) { r = 148; g = 163; b = 184; }
        else { r = 100; g = 116; b = 139; }
      }
      if (t.hasRail) { r = 244; g = 114; b = 182; }
      if (renderer3d.showUtilities && t.hasMetro) { r = 16; g = 185; b = 129; }

      const bld = sim.buildingMap.get(`${x},${y}`);
      if (bld) {
        if (bld.state === 'abandoned') { r = 71; g = 85; b = 105; }
        else if (bld.kind.startsWith('R')) { r = 34; g = 197; b = 94; }
        else if (bld.kind.startsWith('C')) { r = 56; g = 189; b = 248; }
        else if (bld.kind.startsWith('I')) { r = 245; g = 158; b = 11; }
        else if (bld.kind === 'S_TRAIN' || bld.kind === 'S_METRO' || bld.kind === 'S_BUS') { r = 14; g = 165; b = 233; }
        else if (bld.kind === 'S_WATER') { r = 6; g = 182; b = 212; }
        else if (bld.kind.startsWith('S_')) { r = 232; g = 121; b = 249; }
        else { r = 74; g = 222; b = 128; }
      }

      if (t.jammedCount >= 2) { r = 239; g = 68; b = 68; }

      data[idx] = r; data[idx + 1] = g; data[idx + 2] = b; data[idx + 3] = 255;
    }
  }
  mmCtx.putImageData(mmImg, 0, 0);

  // 绘制 AI 市长当前蓝图与光标
  if (mayor.enabled && mayor.project && mayor.project.tiles) {
    mmCtx.fillStyle = '#38bdf8';
    for (const pt of mayor.project.tiles) {
      mmCtx.fillRect(pt.x, pt.y, 2, 2);
    }
  }
  if (mayor.enabled && mayor.cursor && mayor.cursor.active) {
    mmCtx.strokeStyle = '#38bdf8';
    mmCtx.lineWidth = 1.5;
    mmCtx.strokeRect(mayor.cursor.x - 3, mayor.cursor.y - 3, 7, 7);
  }

  // 绘制当前相机焦点十字框
  const focus = renderer3d.getCameraFocusTile();
  mmCtx.strokeStyle = '#ffffff';
  mmCtx.lineWidth = 1.2;
  mmCtx.strokeRect(focus.tx - 6, focus.ty - 6, 12, 12);
  document.getElementById('mm-coord').textContent = `(${focus.tx},${focus.ty}) ${focus.tx > 66 ? '东岸' : '西岸'}`;
}

// ---------------- 左键建城 / 查验（查验模式左键拖动直接旋转视角，短按查验！） ----------------
const domEl = renderer3d.renderer.domElement;
let pointerDownPos = null;

domEl.addEventListener('mousemove', (e) => {
  const hit = renderer3d.pickTile(e.clientX, e.clientY);
  if (!hit) { renderer3d.hoverMesh.visible = false; return; }
  renderer3d.hoverMesh.visible = activeTool !== 'inspect';
  renderer3d.hoverMesh.position.set((hit.tx + 0.5) * TILE, 0.22, (hit.ty + 0.5) * TILE);
  renderer3d.hoverMesh.material.color.setHex(activeTool === 'bulldoze' ? 0xef4444 : 0x38bdf8);

  if (e.buttons === 1 && (activeTool.startsWith('zone') || activeTool === 'bulldoze')) {
    applySingleTool(hit.tx, hit.ty);
  }
});

domEl.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  pointerDownPos = { x: e.clientX, y: e.clientY };
  const hit = renderer3d.pickTile(e.clientX, e.clientY);
  if (!hit) return;
  if (activeTool === 'inspect') {
    return; // 留待 mouseup 区分“短按查验”与“拖动旋转视角”
  } else if (ROAD_TYPES[activeTool] || activeTool === 'rail' || activeTool === 'metro') {
    draggingRoadStart = { x: hit.tx, y: hit.ty };
  } else {
    applySingleTool(hit.tx, hit.ty);
  }
});

window.addEventListener('mouseup', (e) => {
  if (e.button !== 0) return;
  if (activeTool === 'inspect' && pointerDownPos) {
    const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
    if (moved < 5) {
      const hit = renderer3d.pickTile(e.clientX, e.clientY);
      if (hit) inspectAt(hit.tx, hit.ty, hit.wx, hit.wz);
    }
  }
  pointerDownPos = null;
  if (!draggingRoadStart) return;
  const hit = renderer3d.pickTile(e.clientX, e.clientY);
  if (hit) {
    if (activeTool === 'rail') sim.buildRailLine(draggingRoadStart.x, draggingRoadStart.y, hit.tx, hit.ty, false);
    else if (activeTool === 'metro') sim.buildMetroLine(draggingRoadStart.x, draggingRoadStart.y, hit.tx, hit.ty, false);
    else sim.buildRoadLine(draggingRoadStart.x, draggingRoadStart.y, hit.tx, hit.ty, activeTool, false);
  }
  draggingRoadStart = null;
});

function applySingleTool(tx, ty) {
  if (activeTool === 'zoneR') sim.setZone(tx, ty, 'R');
  else if (activeTool === 'zoneC') sim.setZone(tx, ty, 'C');
  else if (activeTool === 'zoneI') sim.setZone(tx, ty, 'I');
  else if (activeTool === 'bulldoze') sim.bulldoze(tx, ty);
  else if (activeTool === 'interchange') sim.buildInterchange(tx, ty, false);
  else if (activeTool === 'roundabout') sim.buildRoundabout(tx, ty, false);
  else if (activeTool === 'light') sim.toggleTrafficLight(tx, ty);
  else if (BUILDING_SPECS[activeTool]) sim.placeBuilding(tx, ty, activeTool, false);
}

function inspectAt(tx, ty, wx, wz) {
  let bestVeh = null, bestD = 1.6;
  for (const v of sim.vehicles) {
    const n = v.path[v.idx];
    if (!n) continue;
    const d = Math.hypot((n.x + 0.5) * TILE - wx, (n.y + 0.5) * TILE - wz);
    if (d < bestD) { bestD = d; bestVeh = v; }
  }
  inspectedObj = bestVeh ? { type: 'vehicle', id: bestVeh.id } : { type: 'tile', x: tx, y: ty };
  renderInspector();
}

function renderInspector() {
  const box = document.getElementById('inspector');
  const title = document.getElementById('insp-title');
  const body = document.getElementById('insp-body');
  if (!inspectedObj) { box.style.display = 'none'; return; }
  box.style.display = 'block';

  if (inspectedObj.type === 'vehicle') {
    const v = sim.vehicles.find(i => i.id === inspectedObj.id);
    if (!v) { title.textContent = '车辆已抵达目的地'; body.textContent = '点击其他车辆或路段查验。'; return; }
    const labels = {
      outside_freight: '外部高速货运重卡', outside_tourist: '外部高速游客',
      supply_freight: '工业→商业补货重卡', commute_work: '市民通勤车',
      commute_shop: '市民购物轿车', transit_bus: '城市公交大巴',
      service_garbage: '市政垃圾车', service_hearse: '市政灵车'
    };
    title.textContent = `🚗 车辆 #${v.id} · ${labels[v.tripType] || v.tripType}`;
    body.innerHTML = `
      <div>来源: <b style="color:#fff;">${v.originLabel}</b> → 目标: <b style="color:#fff;">${v.destLabel}</b></div>
      <div>车道: <b>第 ${v.lane + 1} 车道 (1=最右)</b> · 剩余 ${Math.max(0, v.path.length - 1 - v.idx)} 格</div>
      <div>状态: <b style="color:${v.stopped ? '#f87171' : '#34d399'};">${v.stopped ? `物理停滞 (${v.waitTime.toFixed(1)}s)` : '正常行驶'}</b></div>
      <div style="margin-top:4px;padding:4px 6px;border-radius:6px;background:rgba(56,189,248,0.12);color:#bae6fd;">选道因果：${v.laneReason}</div>`;
    return;
  }

  const { x, y } = inspectedObj;
  const t = sim.grid[y][x];
  const b = sim.buildingMap.get(`${x},${y}`);
  if (b) {
    const spec = BUILDING_SPECS[b.kind];
    title.textContent = `🏢 ${spec.name} (${x},${y}) ${b.state === 'abandoned' ? '【已废弃】' : ''}`;
    body.innerHTML = `
      <div>满意度: <b>${Math.round(b.happiness)}%</b> ${b.pop ? `| 居民: ${b.pop}人` : ''}</div>
      <div>水电接入: <b style="color:${b.hasPower ? '#34d399' : '#f87171'};">${b.hasPower ? '⚡供电正常' : '⚡断电'}</b> | <b style="color:${b.hasWater ? '#38bdf8' : '#f87171'};">${b.hasWater ? '💧供水正常' : '💧缺水'}</b></div>
      ${b.kind.startsWith('C') ? `<div>商品库存: <b style="color:${b.goods<=5?'#f87171':'#34d399'};">${Math.round(b.goods)}%</b></div>` : ''}
      <div>垃圾: <b>${Math.round(b.trash)}%</b> ${b.trashDispatched ? '(🚚垃圾车在途)' : ''}</div>
      ${b.kind.startsWith('R') ? `<div>待接遗体: <b>${b.deceased}</b> ${b.hearseDispatched ? '(⚰️灵车在途)' : ''}</div>` : ''}`;
  } else if (t.roadType) {
    const spec = ROAD_TYPES[t.roadType];
    const dist = t.laneCounts.slice(0, t.lanes).map((c, i) => `道${i + 1}:${c}`).join(' | ');
    const tag = t.isInterchange ? '【3D立交桥】' : t.isRoundabout ? '【3D环岛】' : t.isBridge ? '【跨河桥】' : '';
    title.textContent = `🛣️ ${spec.name} (${x},${y}) ${tag}`;
    body.innerHTML = `
      <div>规格: <b>双向 ${t.lanes * 2} 车道</b> | 在格: <b>${t.vehCount}辆</b> (堵${t.jammedCount})</div>
      <div>分车道分布: <b>${dist}</b></div>
      <div>管网/轨交: ${t.hasPower ? '⚡电网' : '无电'} · ${t.hasWater ? '💧水网' : '无水'} ${t.hasRail ? '· 🛤️铁路平交' : ''} ${t.hasMetro ? '· 🚇地下地铁' : ''}</div>
      <div>通行控制: <b>${t.isInterchange ? '🔀 立体互通无灯畅行' : t.isRoundabout ? '🔄 3D无灯环岛畅行' : t.isIntersection ? (t.hasLight ? '🚥 3D红绿灯控制' : '已拆除畅行') : '路段畅行'}</b></div>`;
  } else if (t.hasRail || t.hasMetro) {
    title.textContent = `${t.hasRail ? '🛤️ 城际铁路' : '🚇 地下地铁隧道'} (${x},${y})`;
    body.innerHTML = `<div>地面铁轨: ${t.hasRail ? '✅ 已铺设' : '无'} | 地下隧道: ${t.hasMetro ? '✅ 已贯通' : '无'}</div>`;
  } else {
    title.textContent = `🌱 空地 (${x},${y})`;
    body.innerHTML = `<div>地形: ${t.terrain} ${t.hasTree ? '🌲自然森林' : ''} | 规划区: ${t.zone || '未划区'}</div>`;
  }
}

// ---------------- HUD 刷新 ----------------
function updateHUD() {
  document.getElementById('st-pop').textContent = sim.population.toLocaleString();
  document.getElementById('st-cash').textContent = `¥${Math.round(sim.treasury).toLocaleString()}`;
  const cf = document.getElementById('st-cf');
  cf.textContent = `${sim.lastCashflow >= 0 ? '+' : ''}¥${sim.lastCashflow}`;
  cf.style.color = sim.lastCashflow >= 0 ? '#34d399' : '#f87171';

  const fl = Math.round(sim.trafficFlow);
  const flEl = document.getElementById('st-flow');
  flEl.textContent = `${fl}%`;
  flEl.style.background = fl >= 75 ? '#059669' : fl >= 50 ? '#d97706' : '#dc2626';

  const jammed = sim.vehicles.filter(v => v.waitTime >= 2.6).length;
  document.getElementById('st-veh').textContent = sim.vehicles.length;
  document.getElementById('st-jam').textContent = `堵${jammed}`;
  const mwEl = document.getElementById('st-mw');
  mwEl.textContent = `${sim.powerLoad}/${sim.powerCap}MW`;
  mwEl.style.color = sim.powerLoad > sim.powerCap ? '#f87171' : '#fde047';
  const watEl = document.getElementById('st-water');
  if (watEl) {
    watEl.textContent = `${sim.waterLoad}/${sim.waterCap}m³`;
    watEl.style.color = sim.waterLoad > sim.waterCap ? '#f87171' : '#38bdf8';
  }
  document.getElementById('st-ab').textContent = sim.stats.abandonedBuildings;
  const hh = Math.floor(sim.dayTime), mm = Math.floor((sim.dayTime % 1) * 60);
  document.getElementById('st-clock').textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  document.getElementById('st-despawn').textContent = `消失:${sim.stats.despawnedJammed}`;

  // 更新 AI 市长透明决策大脑面板
  const phaseEl = document.getElementById('ai-phase');
  if (!mayor.enabled) {
    phaseEl.textContent = '手动接管'; phaseEl.style.background = '#475569';
  } else if (mayor.phase === 'building') {
    phaseEl.textContent = '🔨 逐格施工'; phaseEl.style.background = '#059669';
  } else if (mayor.phase === 'saving') {
    phaseEl.textContent = '💰 筹备资金'; phaseEl.style.background = '#0284c7';
  } else {
    phaseEl.textContent = '🔍 全城诊断'; phaseEl.style.background = '#4f46e5';
  }

  document.getElementById('ai-quote').textContent = mayor.quote;
  document.getElementById('dem-r').textContent = mayor.demand.R;
  document.getElementById('bar-dr').style.width = `${mayor.demand.R}%`;
  document.getElementById('dem-c').textContent = mayor.demand.C;
  document.getElementById('bar-dc').style.width = `${mayor.demand.C}%`;
  document.getElementById('dem-i').textContent = mayor.demand.I;
  document.getElementById('bar-di').style.width = `${mayor.demand.I}%`;

  if (mayor.project) {
    const p = mayor.project;
    document.getElementById('ai-proj-name').textContent = `${p.tool} ${p.name}`;
    document.getElementById('ai-proj-reason').textContent = p.reason;
    if (mayor.phase === 'building') {
      document.getElementById('ai-proj-prog').textContent = `${p.builtIdx}/${p.tiles.length}格`;
      document.getElementById('ai-proj-bar').style.width = `${Math.round((p.builtIdx / Math.max(1, p.tiles.length)) * 100)}%`;
      document.getElementById('ai-proj-bar').style.background = '#10b981';
    } else {
      document.getElementById('ai-proj-prog').textContent = `¥${Math.round(sim.treasury)} / ¥${p.cost}`;
      document.getElementById('ai-proj-bar').style.width = `${Math.min(100, Math.max(0, (sim.treasury / Math.max(1, p.cost)) * 100))}%`;
      document.getElementById('ai-proj-bar').style.background = '#38bdf8';
    }
  } else {
    document.getElementById('ai-proj-name').textContent = mayor.enabled ? '巡查中（当前无紧迫立项）' : 'AI 市长已暂停';
    document.getElementById('ai-proj-prog').textContent = '--';
    document.getElementById('ai-proj-reason').textContent = mayor.profile.desc;
    document.getElementById('ai-proj-bar').style.width = '0%';
  }

  const dl = document.getElementById('ai-diag-list');
  dl.innerHTML = mayor.diagQueue.length
    ? mayor.diagQueue.slice(0, 3).map((d, i) => `
      <div class="row" style="padding:3px 6px;border-radius:6px;background:rgba(2,6,23,0.45);border:1px solid rgba(148,163,184,0.16);">
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${i + 1}. ${d.label}</span>
        <b style="color:${d.score >= 85 ? '#f87171' : d.score >= 65 ? '#fbbf24' : '#38bdf8'};">${d.score}分</b>
      </div>`).join('')
    : '<div style="color:#64748b;">城市健康，无紧急告警</div>';

  document.getElementById('ai-audit').textContent = mayor.lastAudit;
  document.getElementById('ai-builds-cnt').textContent = `AI完工:${mayor.buildsDone}项 (胜${mayor.auditSuccess}/败${mayor.auditFail})`;
  document.getElementById('ai-log-list').innerHTML = mayor.logs.slice(0, 3)
    .map(l => `<div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">• [${Math.floor(l.t)}s] ${l.msg}</div>`).join('');

  // 车流与立体轨交统计（火车 + 地铁 + 公交）
  const tc = sim.tripCounters;
  const live = {};
  for (const v of sim.vehicles) live[v.tripType] = (live[v.tripType] || 0) + 1;
  const busHubs = sim.buildings.filter(b => b.kind === 'S_BUS').length;
  const trainSt = sim.buildings.filter(b => b.kind === 'S_TRAIN').length;
  const metroSt = sim.buildings.filter(b => b.kind === 'S_METRO').length;
  document.getElementById('source-list').innerHTML = `
    <div class="row"><span>🚂 城际火车(${trainSt}站) / 🚇 地铁(${metroSt}站)</span><b style="color:#34d399;">${sim.trains.length}列 / ${sim.metroTrains.length}列</b></div>
    <div class="row"><span>🚌 城市公交(${busHubs}总站)</span><b style="color:#38bdf8;">${live.transit_bus || 0}辆 (累${tc.transit_bus})</b></div>
    <div class="row"><span>🟠 高速重卡 / 🚚 货运补给</span><b>${live.outside_freight || 0} / ${live.supply_freight || 0}在途</b></div>
    <div class="row"><span>🔵 住宅通勤 / 🩵 外部游客</span><b>${(live.commute_work || 0) + (live.commute_shop || 0)} / ${live.outside_tourist || 0}在途</b></div>
  `;

  // 热点列表
  const hl = document.getElementById('hotspot-list');
  if (!sim.jamHotspots.length) {
    hl.innerHTML = '<div style="color:#34d399;font-size:11px;">✅ 暂无严重堵车热点</div>';
  } else {
    hl.innerHTML = sim.jamHotspots.slice(0, 3).map(h => `
      <button class="hotspot-btn" data-fx="${h.x}" data-fy="${h.y}">
        🚨 (${h.x},${h.y}) ${ROAD_TYPES[h.roadType].name} · <b>堵${h.jammed}辆</b> · 道[${h.laneCounts.slice(0, h.lanes).join('/')}]
      </button>`).join('');
    hl.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      renderer3d.flyToTile(Number(b.dataset.fx), Number(b.dataset.fy), 22);
    }));
  }

  drawMiniMap();
  if (inspectedObj) renderInspector();
}

// ---------------- 主循环 ----------------
let lastTime = performance.now();
let hudAcc = 0;

function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  if (simSpeed > 0) {
    for (let s = 0; s < simSpeed; s++) {
      sim.step(dt);
      mayor.step(dt);
    }
  }
  renderer3d.render(dt, mayor);

  hudAcc += dt;
  if (hudAcc >= 0.25) { hudAcc = 0; updateHUD(); }
}

(async () => {
  const statusEl = document.getElementById('load-status');
  const loadingEl = document.getElementById('loading');
  try {
    await renderer3d.loadAssets(msg => { if (statusEl) statusEl.textContent = msg; });
    const qp = new URLSearchParams(window.location.search || '');
    const initPreset = qp.get('preset') || 'optimized_city';
    if (initPreset !== 'optimized_city') {
      sim.reset(initPreset);
      mayor.reset();
    }
    document.querySelectorAll('[data-preset]').forEach(b => b.classList.toggle('active', b.dataset.preset === initPreset));
    const qAtmo = qp.get('atmo');
    if (qAtmo === 'sunset' || qAtmo === 'night') {
      applyAtmoUI(qAtmo);
    }
    if (statusEl) statusEl.textContent = '构建 120×120 欧式滨河大城与立体轨交网...';
    prewarmIfCity(initPreset, 75);
    renderer3d.rebuildRoads();
    renderer3d.rebuildBuildings();
    renderer3d.rebuildTransit();
    renderer3d.rebuildZones();
    renderer3d.rebuildTrees();
    if (qp.get('utilities') === '1') setUtilitiesOverlay(true);
    const qFocus = qp.get('focus');
    if (qFocus) {
      const [fx, fy, fh] = qFocus.split(',').map(Number);
      if (Number.isFinite(fx) && Number.isFinite(fy)) renderer3d.flyToTile(fx, fy, Number.isFinite(fh) ? fh : 24);
    } else {
      focusPresetCamera(initPreset);
    }
    if (loadingEl) loadingEl.style.display = 'none';
    updateHUD();
    requestAnimationFrame(animate);
  } catch (err) {
    console.error('Boot failed:', err);
    if (statusEl) {
      statusEl.style.color = '#f87171';
      statusEl.textContent = `加载异常：${err && err.message ? err.message : String(err)}`;
    }
  }
})();
