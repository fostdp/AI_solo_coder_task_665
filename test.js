const http = require('http');
const TF = require('./thermalFramework');

const BASE_URL = 'http://localhost:3001';

function postCalculate(params) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(params);
    const url = new URL('/api/calculate', BASE_URL);
    const options = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data)
      }
    };
    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (e) { reject(new Error(`Parse error: ${body}`)); }
      });
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

function getSnapshots(limit) {
  return new Promise((resolve, reject) => {
    const url = new URL(`/api/snapshots?limit=${limit}`, BASE_URL);
    http.get(url.toString(), (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (e) { reject(new Error(`Parse error: ${body}`)); }
      });
    }).on('error', reject);
  });
}

const testResults = [];
let passed = 0;
let failed = 0;

function assert(condition, testName, details) {
  if (condition) {
    passed++;
    testResults.push({ name: testName, status: 'PASS', details: details || '' });
  } else {
    failed++;
    testResults.push({ name: testName, status: 'FAIL', details: details || '' });
  }
}

function padRight(str, len) {
  str = String(str);
  while (str.length < len) str += ' ';
  return str.substring(0, len);
}

async function runTests() {
  console.log('='.repeat(80));
  console.log('  Solar Chimney Thermal Framework Refactoring Verification');
  console.log('='.repeat(80));

  console.log('\n--- Group 1: Framework Module Internal Consistency ---\n');

  const r = TF.solve(800, 500, 25, 101325, 250, 0.6);
  console.log(`  solve(800,500,25,101325,250,0.6):`);
  console.log(`    velocity=${r.velocity.toFixed(2)} m/s  deltaT=${r.deltaT.toFixed(2)} K  TOutlet=${(r.TOutlet-273.15).toFixed(1)} C`);
  console.log(`    powerOutput=${(r.powerOutput/1000).toFixed(2)} kW  massFlowRate=${r.massFlowRate.toFixed(2)} kg/s`);
  console.log(`    buoyancyPressure=${r.buoyancyPressure.toFixed(1)} Pa  QUseful=${(r.QUseful/1000).toFixed(2)} kW`);
  console.log(`    systemEfficiency=${r.systemEfficiency.toFixed(4)}%  thermalEfficiency=${r.thermalEfficiency.toFixed(4)}%`);

  assert(r.velocity > 0, 'T1.1: velocity > 0', `v=${r.velocity.toFixed(2)}`);
  assert(r.deltaT > 0, 'T1.2: deltaT > 0', `dT=${r.deltaT.toFixed(2)}`);
  assert(r.buoyancyPressure > 0, 'T1.3: buoyancyPressure > 0', `dP=${r.buoyancyPressure.toFixed(1)} Pa`);
  assert(r.powerOutput > 0, 'T1.4: powerOutput > 0', `P=${(r.powerOutput/1000).toFixed(2)} kW`);
  assert(r.TOutlet > r.T_ambient, 'T1.5: TOutlet > T_ambient', `T_out=${(r.TOutlet-273.15).toFixed(1)}C > T_amb=25C`);
  assert(r.rhoHot < r.rhoAmbient, 'T1.6: rhoHot < rhoAmbient', `rhoHot=${r.rhoHot.toFixed(4)} < rhoAmb=${r.rhoAmbient.toFixed(4)}`);

  const Q_check = r.QUseful;
  const mCpdT_check = r.massFlowRate * TF.CP * r.deltaT;
  const energyBalanceErr = Math.abs(Q_check - mCpdT_check) / Q_check;
  assert(energyBalanceErr < 0.02, 'T1.7: Energy balance Q_useful ~ m*cp*dT (err<2%)',
    `Q=${Q_check.toFixed(0)} m*Cp*dT=${mCpdT_check.toFixed(0)} err=${(energyBalanceErr*100).toFixed(2)}%`);

  const P_buoyancyCheck = r.buoyancyPressure * r.chimneyArea * r.velocity;
  const buoyPowerErr = Math.abs(P_buoyancyCheck - r.powerOutput / 0.6) / P_buoyancyCheck;
  assert(buoyPowerErr < 0.02, 'T1.8: P = dP_buoy * A_ch * v * eta_t (err<2%)',
    `dP*A*v=${P_buoyancyCheck.toFixed(0)} P/eta=${(r.powerOutput/0.6).toFixed(0)} err=${(buoyPowerErr*100).toFixed(2)}%`);

  console.log('\n--- Group 2: Height-Dependent Buoyancy Scaling ---\n');

  const heights = [100, 200, 500, 1000];
  const hResults = heights.map(h => {
    const res = TF.solve(800, h, 25, 101325, 250, 0.6);
    console.log(`  H=${h}m: P=${(res.powerOutput/1000).toFixed(1)}kW  dP=${res.buoyancyPressure.toFixed(0)}Pa  v=${res.velocity.toFixed(1)}m/s  dT=${res.deltaT.toFixed(1)}K  sysEff=${res.systemEfficiency.toFixed(3)}%`);
    return { h, ...res };
  });

  for (let i = 1; i < hResults.length; i++) {
    assert(hResults[i].powerOutput > hResults[i-1].powerOutput,
      `T2.${i}: H=${hResults[i-1].h}->${hResults[i].h}m power increases`,
      `P(${hResults[i-1].h})=${(hResults[i-1].powerOutput/1000).toFixed(1)}kW -> P(${hResults[i].h})=${(hResults[i].powerOutput/1000).toFixed(1)}kW`);
  }

  for (let i = 1; i < hResults.length; i++) {
    assert(hResults[i].buoyancyPressure > hResults[i-1].buoyancyPressure,
      `T2.${i+4}: H=${hResults[i-1].h}->${hResults[i].h}m buoyancy increases`,
      `dP(${hResults[i-1].h})=${hResults[i-1].buoyancyPressure.toFixed(0)}Pa -> dP(${hResults[i].h})=${hResults[i].buoyancyPressure.toFixed(0)}Pa`);
  }

  const h100 = hResults[0], h1000 = hResults[3];
  assert(Math.abs(h1000.powerOutput / h100.powerOutput - 10) < 1.5,
    'T2.9: P(1000)/P(100) ~ 10 (linear in H)',
    `ratio=${(h1000.powerOutput / h100.powerOutput).toFixed(2)}`);

  console.log('\n--- Group 3: Irradiance-Driven Thermal Balance ---\n');

  const irrValues = [200, 400, 800, 1200];
  const irrResults = irrValues.map(g => {
    const res = TF.solve(g, 500, 25, 101325, 250, 0.6);
    console.log(`  G=${g}W/m2: dT=${res.deltaT.toFixed(1)}K  T_out=${(res.TOutlet-273.15).toFixed(1)}C  P=${(res.powerOutput/1000).toFixed(1)}kW  QUseful=${(res.QUseful/1000).toFixed(1)}kW`);
    return { g, ...res };
  });

  for (let i = 1; i < irrResults.length; i++) {
    assert(irrResults[i].deltaT > irrResults[i-1].deltaT,
      `T3.${i}: G=${irrResults[i-1].g}->${irrResults[i].g} dT increases`,
      `dT(${irrResults[i-1].g})=${irrResults[i-1].deltaT.toFixed(1)}K -> dT(${irrResults[i].g})=${irrResults[i].deltaT.toFixed(1)}K`);
  }

  for (let i = 1; i < irrResults.length; i++) {
    assert(irrResults[i].TOutlet > irrResults[i-1].TOutlet,
      `T3.${i+4}: G=${irrResults[i-1].g}->${irrResults[i].g} TOutlet increases`,
      `T_out(${irrResults[i-1].g})=${(irrResults[i-1].TOutlet-273.15).toFixed(1)}C -> T_out(${irrResults[i].g})=${(irrResults[i].TOutlet-273.15).toFixed(1)}C`);
  }

  const dT_ratio = irrResults[3].deltaT / irrResults[1].deltaT;
  const expected_ratio = Math.pow(1200/400, 2/3);
  assert(Math.abs(dT_ratio - expected_ratio) / expected_ratio < 0.01,
    'T3.9: dT ratio ~ Q^(2/3) scaling',
    `dT(1200)/dT(400)=${dT_ratio.toFixed(3)} expected=${expected_ratio.toFixed(3)}`);

  console.log('\n--- Group 4: Backend API + DB Snapshot Integrity ---\n');

  try {
    const apiR = await postCalculate({
      irradiance: 800, chimneyHeight: 500, ambientTemp: 25,
      ambientPressure: 101325, collectorRadius: 250, turbineEfficiency: 0.6
    });
    console.log(`  API response fields: ${Object.keys(apiR).join(', ')}`);

    assert(apiR.buoyancyPressure !== undefined, 'T4.1: API has buoyancyPressure', `dP=${apiR.buoyancyPressure} Pa`);
    assert(apiR.quseful !== undefined, 'T4.2: API has quseful', `Q_u=${apiR.quseful} W`);
    assert(apiR.tOutlet !== undefined, 'T4.3: API has tOutlet', `T_out=${apiR.tOutlet} K`);
    assert(apiR.systemEfficiency !== undefined, 'T4.4: API has systemEfficiency', `eta_sys=${apiR.systemEfficiency}%`);
    assert(apiR.thermalEfficiency !== undefined, 'T4.5: API has thermalEfficiency', `eta_th=${apiR.thermalEfficiency}%`);

    const apiVelocity = parseFloat(apiR.velocity);
    const tfVelocity = r.velocity;
    assert(Math.abs(apiVelocity - tfVelocity) / tfVelocity < 0.01,
      'T4.6: API velocity matches framework (err<1%)',
      `API=${apiVelocity} TF=${tfVelocity.toFixed(2)}`);

    const apiPower = parseFloat(apiR.powerOutput);
    const tfPower = r.powerOutput;
    assert(Math.abs(apiPower - tfPower) / tfPower < 0.01,
      'T4.7: API power matches framework (err<1%)',
      `API=${apiPower} TF=${tfPower.toFixed(2)}`);

  } catch (e) {
    failed++;
    testResults.push({ name: 'T4-API', status: 'FAIL', details: `API call failed: ${e.message}` });
  }

  try {
    const snaps = await getSnapshots(3);
    if (snaps.length > 0) {
      const s = snaps[0];
      const snapCols = Object.keys(s);
      console.log(`  Snapshot columns: ${snapCols.join(', ')}`);

      assert(snapCols.includes('buoyancy_pressure'), 'T4.8: Snapshot has buoyancy_pressure', `val=${s.buoyancy_pressure}`);
      assert(snapCols.includes('q_useful'), 'T4.9: Snapshot has q_useful', `val=${s.q_useful}`);
      assert(snapCols.includes('t_outlet'), 'T4.10: Snapshot has t_outlet', `val=${s.t_outlet}`);
      assert(snapCols.includes('system_efficiency'), 'T4.11: Snapshot has system_efficiency', `val=${s.system_efficiency}`);

      const snap_dP = parseFloat(s.buoyancy_pressure);
      const snap_P = parseFloat(s.power_output);
      const snap_Q = parseFloat(s.q_useful);
      const snap_Solar = parseFloat(s.solar_power_input);

      assert(snap_dP > 0, 'T4.12: buoyancy_pressure > 0', `dP=${snap_dP.toFixed(1)} Pa`);
      assert(snap_Q > 0, 'T4.13: q_useful > 0', `Q_u=${(snap_Q/1000).toFixed(1)} kW`);
      assert(Math.abs(snap_Q / snap_Solar - TF.ETA_COLLECTOR) < 0.01,
        'T4.14: q_useful/solar = eta_collector',
        `Q/S=${(snap_Q/snap_Solar).toFixed(4)} eta_c=${TF.ETA_COLLECTOR}`);
    }
  } catch (e) {
    failed++;
    testResults.push({ name: 'T4-Snap', status: 'FAIL', details: `Snapshot query failed: ${e.message}` });
  }

  console.log('\n--- Group 5: Framework Subsystem Isolation ---\n');

  const col = TF.collectorThermalBalance(800, 250);
  console.log(`  collector: area=${(col.collectorArea/1e4).toFixed(1)}wan m2  solar=${(col.solarPowerInput/1e6).toFixed(1)}MW  QUseful=${(col.QUseful/1e6).toFixed(1)}MW`);
  assert(col.QUseful === col.solarPowerInput * TF.ETA_COLLECTOR,
    'T5.1: QUseful = solar * eta_c', `${col.QUseful.toFixed(0)} = ${col.solarPowerInput.toFixed(0)} * ${TF.ETA_COLLECTOR}`);

  const T_amb = 298.15;
  const drft = TF.chimneyDraft(500, T_amb, col.QUseful, 101325);
  console.log(`  draft: v=${drft.velocity.toFixed(2)} dT=${drft.deltaT.toFixed(2)} dP=${drft.buoyancyPressure.toFixed(1)}Pa`);
  assert(drft.buoyancyPressure === drft.rhoAmbient * TF.G * 500 * drft.deltaT / T_amb,
    'T5.2: dP_buoy = rho*G*H*dT/T', `calc=${(drft.rhoAmbient * TF.G * 500 * drft.deltaT / T_amb).toFixed(1)}Pa = ${drft.buoyancyPressure.toFixed(1)}Pa`);

  const turb = TF.turbineExtract(drft, 0.6);
  assert(turb.powerOutput === drft.buoyancyPressure * drft.chimneyArea * drft.velocity * 0.6,
    'T5.3: P_turb = dP * A * v * eta_t', `P=${turb.powerOutput.toFixed(0)}W`);

  const eff = TF.systemEfficiency(turb.powerOutput, col.solarPowerInput, col.QUseful);
  assert(Math.abs(eff.systemEfficiency - eff.thermalEfficiency * TF.ETA_COLLECTOR) < 0.001,
    'T5.4: sysEff = thermEff * eta_c', `sys=${eff.systemEfficiency.toFixed(4)} therm*eta_c=${(eff.thermalEfficiency*TF.ETA_COLLECTOR).toFixed(4)}`);

  console.log('\n' + '='.repeat(80));
  console.log('  Test Results Summary');
  console.log('='.repeat(80));
  console.log('\n  ' + '-'.repeat(76));
  console.log('  ' + padRight('ID', 10) + padRight('Result', 6) + 'Details');
  console.log('  ' + '-'.repeat(76));

  for (const t of testResults) {
    const statusStr = t.status === 'PASS' ? 'PASS' : 'FAIL';
    console.log('  ' + padRight(t.name, 10) + padRight(statusStr, 6) + t.details);
  }
  console.log('  ' + '-'.repeat(76));

  const failList = testResults.filter(t => t.status === 'FAIL');
  if (failList.length > 0) {
    console.log('\n  ** FAILED CASES **\n');
    for (const f of failList) {
      console.log(`    [${f.name}] ${f.details}`);
    }
  }

  console.log(`\n  Total: ${passed + failed}  Passed: ${passed}  Failed: ${failed}`);
  console.log('='.repeat(80));

  process.exit(failed > 0 ? 1 : 0);
}

runTests().catch(e => {
  console.error('Test runner failed:', e);
  process.exit(2);
});
