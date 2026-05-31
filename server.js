const express = require('express');
const cors = require('cors');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const { open } = require('sqlite');
const TF = require('./thermalFramework');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let db;

async function initDatabase() {
  db = await open({
    filename: './solar_chimney.db',
    driver: sqlite3.Database
  });

  await db.exec(`
    CREATE TABLE IF NOT EXISTS env_params (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      irradiance REAL NOT NULL,
      chimney_height REAL NOT NULL,
      ambient_temp REAL NOT NULL,
      ambient_pressure REAL NOT NULL,
      collector_radius REAL NOT NULL,
      turbine_efficiency REAL NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS power_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      env_params_id INTEGER,
      air_velocity REAL NOT NULL,
      air_temp_rise REAL NOT NULL,
      density_diff REAL NOT NULL,
      power_output REAL NOT NULL,
      mass_flow_rate REAL NOT NULL,
      solar_power_input REAL NOT NULL DEFAULT 0,
      thermal_efficiency REAL NOT NULL DEFAULT 0,
      system_efficiency REAL NOT NULL DEFAULT 0,
      buoyancy_pressure REAL NOT NULL DEFAULT 0,
      q_useful REAL NOT NULL DEFAULT 0,
      t_outlet REAL NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (env_params_id) REFERENCES env_params(id)
    );
  `);

  const columns = await db.all("PRAGMA table_info(power_snapshots)");
  const columnNames = columns.map(c => c.name);

  const migrations = [
    ['solar_power_input', 'REAL NOT NULL DEFAULT 0'],
    ['thermal_efficiency', 'REAL NOT NULL DEFAULT 0'],
    ['system_efficiency', 'REAL NOT NULL DEFAULT 0'],
    ['buoyancy_pressure', 'REAL NOT NULL DEFAULT 0'],
    ['q_useful', 'REAL NOT NULL DEFAULT 0'],
    ['t_outlet', 'REAL NOT NULL DEFAULT 0']
  ];

  for (const [col, def] of migrations) {
    if (!columnNames.includes(col)) {
      await db.exec(`ALTER TABLE power_snapshots ADD COLUMN ${col} ${def}`);
    }
  }

  console.log('Database initialized successfully');
}

app.post('/api/calculate', async (req, res) => {
  try {
    const {
      irradiance,
      chimneyHeight,
      ambientTemp,
      ambientPressure,
      collectorRadius,
      turbineEfficiency
    } = req.body;

    const r = TF.solve(irradiance, chimneyHeight, ambientTemp, ambientPressure, collectorRadius, turbineEfficiency);

    const result = await db.run(
      `INSERT INTO env_params 
       (irradiance, chimney_height, ambient_temp, ambient_pressure, collector_radius, turbine_efficiency)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [irradiance, chimneyHeight, ambientTemp, ambientPressure, collectorRadius, turbineEfficiency]
    );

    await db.run(
      `INSERT INTO power_snapshots 
       (env_params_id, air_velocity, air_temp_rise, density_diff, power_output, mass_flow_rate,
        solar_power_input, thermal_efficiency, system_efficiency, buoyancy_pressure, q_useful, t_outlet)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [result.lastID, r.velocity, r.deltaT, r.densityDiff, r.powerOutput, r.massFlowRate,
       r.solarPowerInput, r.thermalEfficiency, r.systemEfficiency, r.buoyancyPressure, r.QUseful, r.TOutlet]
    );

    res.json({
      velocity: r.velocity.toFixed(2),
      deltaT: r.deltaT.toFixed(2),
      densityDiff: r.densityDiff.toFixed(4),
      powerOutput: r.powerOutput.toFixed(2),
      massFlowRate: r.massFlowRate.toFixed(2),
      solarPower: r.solarPowerInput.toFixed(2),
      systemEfficiency: r.systemEfficiency.toFixed(4),
      thermalEfficiency: r.thermalEfficiency.toFixed(4),
      buoyancyPressure: r.buoyancyPressure.toFixed(1),
      quseful: r.QUseful.toFixed(2),
      tOutlet: r.TOutlet.toFixed(2)
    });
  } catch (error) {
    console.error('Calculate error:', error);
    res.status(500).json({ error: '计算失败: ' + error.message });
  }
});

app.get('/api/snapshots', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const snapshots = await db.all(
      `SELECT ps.*, ep.irradiance, ep.chimney_height, ep.ambient_temp
       FROM power_snapshots ps
       JOIN env_params ep ON ps.env_params_id = ep.id
       ORDER BY ps.created_at DESC
       LIMIT ?`,
      [limit]
    );

    res.json(snapshots);
  } catch (error) {
    console.error('Get snapshots error:', error);
    res.status(500).json({ error: '获取快照失败' });
  }
});

app.get('/api/snapshots/:id', async (req, res) => {
  try {
    const snapshot = await db.get(
      `SELECT ps.*, ep.*
       FROM power_snapshots ps
       JOIN env_params ep ON ps.env_params_id = ep.id
       WHERE ps.id = ?`,
      [req.params.id]
    );

    if (snapshot) {
      res.json(snapshot);
    } else {
      res.status(404).json({ error: 'Snapshot not found' });
    }
  } catch (error) {
    console.error('Get snapshot error:', error);
    res.status(500).json({ error: '获取快照失败' });
  }
});

app.delete('/api/snapshots/:id', async (req, res) => {
  try {
    const snapshot = await db.get(
      'SELECT * FROM power_snapshots WHERE id = ?',
      [req.params.id]
    );

    if (!snapshot) {
      return res.status(404).json({ error: 'Snapshot not found' });
    }

    await db.run('DELETE FROM power_snapshots WHERE id = ?', [req.params.id]);
    await db.run('DELETE FROM env_params WHERE id = ?', [snapshot.env_params_id]);

    res.json({ message: 'Snapshot deleted successfully' });
  } catch (error) {
    console.error('Delete snapshot error:', error);
    res.status(500).json({ error: '删除失败' });
  }
});

app.get('/api/stats', async (req, res) => {
  try {
    const stats = await db.get(`
      SELECT 
        COUNT(*) as total_snapshots,
        AVG(power_output) as avg_power,
        MAX(power_output) as max_power,
        AVG(air_velocity) as avg_velocity,
        AVG(air_temp_rise) as avg_temp_rise,
        AVG(system_efficiency) as avg_system_efficiency,
        AVG(thermal_efficiency) as avg_thermal_efficiency,
        AVG(buoyancy_pressure) as avg_buoyancy_pressure
      FROM power_snapshots
      WHERE system_efficiency > 0
    `);

    res.json(stats);
  } catch (error) {
    console.error('Get stats error:', error);
    res.status(500).json({ error: '获取统计失败' });
  }
});

app.post('/api/predict/curve', async (req, res) => {
  try {
    const {
      chimneyHeight,
      ambientTemp,
      ambientPressure,
      collectorRadius,
      turbineEfficiency,
      irradianceMin,
      irradianceMax,
      points
    } = req.body;

    const G_min = irradianceMin || 100;
    const G_max = irradianceMax || 1200;
    const numPoints = points || 50;

    const curveData = [];
    for (let i = 0; i < numPoints; i++) {
      const irradiance = G_min + (G_max - G_min) * (i / (numPoints - 1));
      const r = TF.solve(irradiance, chimneyHeight, ambientTemp, ambientPressure, collectorRadius, turbineEfficiency);
      curveData.push({
        irradiance,
        powerOutput: r.powerOutput,
        velocity: r.velocity,
        deltaT: r.deltaT,
        systemEfficiency: r.systemEfficiency,
        thermalEfficiency: r.thermalEfficiency,
        buoyancyPressure: r.buoyancyPressure
      });
    }

    res.json({
      irradianceMin: G_min,
      irradianceMax: G_max,
      points: numPoints,
      curve: curveData,
      maxPower: Math.max(...curveData.map(d => d.powerOutput)),
      efficiencyCurve: curveData.map(d => d.systemEfficiency)
    });
  } catch (error) {
    console.error('Predict curve error:', error);
    res.status(500).json({ error: '曲线生成失败: ' + error.message });
  }
});

app.get('/api/temperature/profile', async (req, res) => {
  try {
    const {
      irradiance,
      chimneyHeight,
      ambientTemp,
      ambientPressure,
      collectorRadius,
      turbineEfficiency
    } = req.query;

    const r = TF.solve(
      parseFloat(irradiance),
      parseFloat(chimneyHeight),
      parseFloat(ambientTemp),
      parseFloat(ambientPressure),
      parseFloat(collectorRadius),
      parseFloat(turbineEfficiency)
    );

    const radialPoints = 30;
    const radialProfile = [];
    const T_amb = parseFloat(ambientTemp) + 273.15;

    for (let i = 0; i < radialPoints; i++) {
      const r_norm = i / (radialPoints - 1);
      const r_m = r_norm * parseFloat(collectorRadius);
      const T_local = T_amb + r.deltaT * (1 - Math.pow(r_norm, 1.5));
      radialProfile.push({
        r: r_m,
        rNorm: r_norm,
        temperature: T_local - 273.15,
        temperatureK: T_local
      });
    }

    const heightPoints = 20;
    const heightProfile = [];
    for (let i = 0; i < heightPoints; i++) {
      const h_norm = i / (heightPoints - 1);
      const h_m = h_norm * parseFloat(chimneyHeight);
      const T_local = r.TOutlet - r.deltaT * h_norm * 0.3;
      heightProfile.push({
        h: h_m,
        hNorm: h_norm,
        temperature: T_local - 273.15,
        temperatureK: T_local
      });
    }

    res.json({
      radial: radialProfile,
      height: heightProfile,
      centerTemperature: r.TOutlet - 273.15,
      deltaT: r.deltaT
    });
  } catch (error) {
    console.error('Temperature profile error:', error);
    res.status(500).json({ error: '温度剖面生成失败: ' + error.message });
  }
});

app.post('/api/optimize/layout', async (req, res) => {
  try {
    const {
      budget,
      landArea,
      ambientTemp,
      ambientPressure,
      avgIrradiance,
      turbineEfficiency
    } = req.body;

    const COST_PER_M_CHIMNEY = 500;
    const COST_PER_M2_COLLECTOR = 50;
    const COST_TURBINE = 100000;

    const results = [];
    const landRadius = Math.sqrt(landArea / Math.PI) * 0.9;

    for (let h = 100; h <= 1000; h += 50) {
      const remainingBudget = budget - h * COST_PER_M_CHIMNEY - COST_TURBINE;
      if (remainingBudget <= 0) continue;
      
      const maxAreaFromBudget = remainingBudget / COST_PER_M2_COLLECTOR;
      const maxRFromBudget = Math.sqrt(maxAreaFromBudget / Math.PI);
      const maxRFromLand = landRadius;
      const collectorR = Math.min(maxRFromBudget, maxRFromLand);

      if (collectorR > 50) {
        const r = TF.solve(avgIrradiance, h, ambientTemp, ambientPressure, collectorR, turbineEfficiency);
        const totalCost = h * COST_PER_M_CHIMNEY + Math.PI * collectorR * collectorR * COST_PER_M2_COLLECTOR + COST_TURBINE;
        const costPerKW = totalCost / (r.powerOutput / 1000);
        results.push({
          chimneyHeight: h,
          collectorRadius: collectorR,
          powerOutput: r.powerOutput,
          systemEfficiency: r.systemEfficiency,
          totalCost: totalCost,
          costPerKW: costPerKW,
          landUse: Math.PI * collectorR * collectorR
        });
      }
    }

    results.sort((a, b) => a.costPerKW - b.costPerKW);

    const optimal = results.reduce((best, curr) =>
      curr.powerOutput > best.powerOutput ? curr : best, results[0]);
    const cheapest = results[0];
    const balanced = results[Math.floor(results.length / 2)];

    res.json({
      scenarios: results.slice(0, 20),
      optimalPower: optimal,
      cheapest: cheapest,
      balanced: balanced,
      paretoFront: results.filter((_, i) => i % 3 === 0)
    });
  } catch (error) {
    console.error('Optimize layout error:', error);
    res.status(500).json({ error: '布局优化失败: ' + error.message });
  }
});

app.get('/api/yearly/forecast', async (req, res) => {
  try {
    const {
      chimneyHeight,
      ambientTemp,
      ambientPressure,
      collectorRadius,
      turbineEfficiency
    } = req.query;

    const monthlyIrradiance = [
      { month: 0, irradiance: 150, hours: 100
    },
    { month: 1, irradiance: 250, hours: 120
    },
    { month: 2, irradiance: 400, hours: 150
    },
    { month: 3, irradiance: 600, hours: 180
    },
    { month: 4, irradiance: 750, hours: 200
    },
    { month: 5, irradiance: 850, hours: 220
    },
    { month: 6, irradiance: 900, hours: 230
    },
    { month: 7, irradiance: 850, hours: 220
    },
    { month: 8, irradiance: 700, hours: 200
    },
    { month: 9, irradiance: 500, hours: 170
    },
    { month: 10, irradiance: 300, hours: 130
    },
    { month: 11, irradiance: 150, hours: 100
    }];

    const forecast = monthlyIrradiance.map(m => {
      const r = TF.solve(
        m.irradiance,
        parseFloat(chimneyHeight),
        parseFloat(ambientTemp),
        parseFloat(ambientPressure),
        parseFloat(collectorRadius),
        parseFloat(turbineEfficiency)
      );
      const energyMWh = (r.powerOutput / 1000) * m.hours;
      return {
        month: m.month,
        irradiance: m.irradiance,
        hours: m.hours,
        powerKW: r.powerOutput / 1000,
        energyMWh: energyMWh,
        efficiency: r.systemEfficiency
      };
    });

    const totalEnergy = forecast.reduce((sum, f) => sum + f.energyMWh, 0);
    const avgPower = forecast.reduce((sum, f) => sum + f.powerKW, 0) / 12;

    res.json({
      monthly: forecast,
      totalYearlyMWh: totalEnergy,
      avgPowerKW: avgPower,
      capacityFactor: totalEnergy / (avgPower * 8760) * 100
    });
  } catch (error) {
    console.error('Yearly forecast error:', error);
    res.status(500).json({ error: '年度预测失败: ' + error.message });
  }
});

initDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Solar Chimney Simulator running on http://localhost:${PORT}`);
    });
  })
  .catch(err => {
    console.error('Failed to initialize database:', err);
    process.exit(1);
  });
