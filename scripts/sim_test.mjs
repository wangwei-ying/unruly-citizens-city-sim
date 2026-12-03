import { CitySim, HIGHWAY_Y } from '../src/sim/CitySim.js';

function runScenario(name, preset, seconds, midAction = null) {
  const sim = new CitySim();
  sim.reset(preset);
  const steps = Math.round(seconds * 10);
  const snapshots = [];

  for (let i = 1; i <= steps; i++) {
    sim.step(0.1);
    if (midAction && i === Math.round(midAction.at * 10)) {
      midAction.fn(sim);
    }
    if (i % 300 === 0) {
      const jammedNow = sim.vehicles.filter(v => v.waitTime >= 2.6).length;
      const hwJammed = sim.vehicles.filter(v => v.waitTime >= 2.6 && v.path[v.idx]?.y === HIGHWAY_Y).length;
      snapshots.push({
        t: i / 10,
        veh: sim.vehicles.length,
        jammed: jammedNow,
        hwJammed,
        flow: Math.round(sim.trafficFlow),
        outGoods: sim.stats.outOfGoodsShops,
        abandoned: sim.stats.abandonedBuildings,
        despawn: sim.stats.despawnedJammed,
        cashflow: sim.lastCashflow
      });
    }
  }

  console.log(`\n================ 实验：${name} (${preset}) ================`);
  console.log(`地图规模: ${sim.W}×${sim.H} (${sim.W * sim.H}格) | 建筑数: ${sim.buildings.length} | 人口: ${sim.population}`);
  console.log('5大车流来源累计发车:', sim.tripCounters);
  for (const s of snapshots) {
    console.log(
      `  t=${String(s.t).padStart(3)}s | 实体车:${String(s.veh).padStart(3)} | 堵死:${String(s.jammed).padStart(3)} (高速回堵:${s.hwJammed}) | 流畅度:${String(s.flow).padStart(3)}% | 缺货商铺:${s.outGoods} | 废弃:${s.abandoned} | 堵死消失:${s.despawn} | 净收:¥${s.cashflow}`
    );
  }
  if (sim.jamHotspots.length) {
    console.log('Top 堵车热点:', sim.jamHotspots.slice(0, 3).map(h => `(${h.x},${h.y}) ${h.roadType} 堵${h.jammed}辆 车道分布[${h.laneCounts.slice(0,h.lanes).join('/')}]`).join(' | '));
  }
}

// 实验1：经典天际线单高速口堵车城（120秒）
runScenario('A. 经典单高速口堵车城（不干预）', 'classic_jam', 120);

// 实验2：同体量路网分级 + 双高速口客货分离示范城（120秒）
runScenario('B. 双高速口客货分离示范城', 'optimized_city', 120);

// 实验3：从堵车城开局，60秒时像真玩家一样修路拓宽+增开工业高速口，看堵车是否真实消散！
runScenario('C. 动态治堵实证（60s时升级6车道+增开东高速口）', 'classic_jam', 150, {
  at: 60,
  fn(sim) {
    console.log('  >>> [t=60s 玩家动工] 升级 x=24 主干至6车道 + 增开 x=38 工业专用高速口 + 拆主干红绿灯！');
    sim.buildRoadLine(24, HIGHWAY_Y + 1, 24, 42, 'road6', true);
    sim.buildRoadLine(38, HIGHWAY_Y + 1, 38, 40, 'road6', true);
    for (const ry of [12, 16, 20, 24, 28, 32, 36, 40]) {
      sim.grid[ry][24].hasLight = false;
      sim.grid[ry][38].hasLight = false;
    }
  }
});
