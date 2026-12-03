import { CitySim, HIGHWAY_Y } from '../src/sim/CitySim.js';
import { AIMayor } from '../src/sim/AIMayor.js';

function summarizeUpgrades(sim) {
  let roundabouts = 0, eastBuildings = 0, eastBridge = false;
  for (let y = 0; y < sim.H; y++) {
    const rc = Math.round(sim.riverCenterAt(y));
    if (y > HIGHWAY_Y + 4 && sim.isRoad(rc, y)) eastBridge = true;
    for (let x = 0; x < sim.W; x++) {
      if (sim.grid[y][x].isRoundabout) roundabouts++;
    }
  }
  let busHubs = 0, trashDepots = 0, deathDepots = 0;
  for (const b of sim.buildings) {
    if (b.x >= 74) eastBuildings++;
    if (b.kind === 'S_BUS') busHubs++;
    if (b.kind === 'S_TRASH') trashDepots++;
    if (b.kind === 'S_DEATH') deathDepots++;
  }
  return `环岛:${roundabouts}座 | 公交总站:${busHubs}(累发大巴${sim.tripCounters.transit_bus}趟) | 跨河大桥:${eastBridge ? '✅已通' : '❌未通'} | 东岸建筑:${eastBuildings}栋 | 垃圾厂:${trashDepots} 火葬场:${deathDepots}`;
}

function testMayor(title, preset, profileId, seconds) {
  const sim = new CitySim();
  sim.reset(preset);
  if (preset === 'classic_jam') {
    for (let i = 0; i < 450; i++) sim.step(0.1);
  }
  const mayor = new AIMayor(sim, profileId);

  console.log(`\n================ 120×120 AI 市长实测：${title} ================`);
  console.log(`初始状态 -> 人口:${sim.population} | 建筑:${sim.buildings.length} | 流畅度:${Math.round(sim.trafficFlow)}% | 资金:¥${Math.round(sim.treasury)}`);

  const steps = seconds * 10;
  const milestones = new Set([600, 1800, 6000, 18000, 36000]);
  for (let i = 1; i <= steps; i++) {
    sim.step(0.1);
    mayor.step(0.1);
    if (milestones.has(i)) {
      const jammed = sim.vehicles.filter(v => v.waitTime >= 2.6).length;
      const hwJammed = sim.vehicles.filter(v => v.waitTime >= 2.6 && v.path[v.idx]?.y === HIGHWAY_Y).length;
      console.log(
        `  t=${String(i / 10).padStart(4)}s | 人口:${String(sim.population).padStart(5)} | 建筑:${String(sim.buildings.length).padStart(4)}(废${String(sim.stats.abandonedBuildings).padStart(3)}) | 车:${String(sim.vehicles.length).padStart(3)}(堵${String(jammed).padStart(3)} 高速${hwJammed}) | 流畅:${String(Math.round(sim.trafficFlow)).padStart(3)}% | 资金:¥${Math.round(sim.treasury)} (净¥${sim.lastCashflow}) | 完工:${mayor.buildsDone}`
      );
    }
  }
  console.log(`核心升级验收 -> ${summarizeUpgrades(sim)}`);
  console.log(`复盘统计: 成功 ${mayor.auditSuccess} 次 / 未达预期 ${mayor.auditFail} 次 | 最新: ${mayor.lastAudit}`);
}

testMayor('1. 阿哲拯救单口堵车城 + 跨河东进 (classic_jam)', 'classic_jam', 'azhe', 3600);
testMayor('2. 阿哲从零开荒 + 环岛/公交/东岸新城 (blank_valley)', 'blank_valley', 'azhe', 3600);

{
  const sim = new CitySim();
  sim.reset('optimized_city');
  for (let i = 1; i <= 36000; i++) sim.step(0.1);
  console.log(`\n================ 实验3：120×120 双岸跨河示范城无AI挂机 1 小时 (3600s) ================`);
  console.log(`最终 -> 人口:${sim.population} | 建筑:${sim.buildings.length}(废${sim.stats.abandonedBuildings}) | 流畅度:${Math.round(sim.trafficFlow)}% | 资金:¥${Math.round(sim.treasury)} | 净收:¥${sim.lastCashflow}`);
  console.log(`配置核验 -> ${summarizeUpgrades(sim)}`);
}
