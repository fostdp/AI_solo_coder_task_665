(function(root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.ThermalFramework = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function() {

  const G = 9.81;
  const CP = 1005;
  const R_GAS = 287;
  const T0 = 288.15;
  const P0 = 101325;
  const ETA_COLLECTOR = 0.6;
  const CHIMNEY_RADIUS = 5;

  function collectorThermalBalance(irradiance, collectorRadius) {
    const collectorArea = Math.PI * collectorRadius * collectorRadius;
    const solarPowerInput = irradiance * collectorArea;
    const QUseful = solarPowerInput * ETA_COLLECTOR;
    return {
      collectorArea,
      solarPowerInput,
      QUseful,
      etaCollector: ETA_COLLECTOR
    };
  }

  function chimneyDraft(chimneyHeight, T_ambient, QUseful, ambientPressure) {
    const chimneyArea = Math.PI * CHIMNEY_RADIUS * CHIMNEY_RADIUS;
    const rhoAmbient = ambientPressure / (R_GAS * T_ambient);

    const draftFactor = rhoAmbient * chimneyArea * CP * Math.sqrt(2 * G * chimneyHeight / T_ambient);
    const deltaT = Math.pow(QUseful / draftFactor, 2 / 3);

    const TOutlet = T_ambient + deltaT;
    const rhoHot = ambientPressure / (R_GAS * TOutlet);
    const densityDiff = rhoAmbient - rhoHot;

    const buoyancyPressure = rhoAmbient * G * chimneyHeight * deltaT / T_ambient;

    const velocity = Math.sqrt(2 * G * chimneyHeight * deltaT / T_ambient);

    const massFlowRate = rhoAmbient * chimneyArea * velocity;

    return {
      chimneyArea,
      deltaT,
      TOutlet,
      rhoAmbient,
      rhoHot,
      densityDiff,
      buoyancyPressure,
      velocity,
      massFlowRate
    };
  }

  function turbineExtract(draft, turbineEfficiency) {
    const powerOutput = draft.buoyancyPressure * draft.chimneyArea * draft.velocity * turbineEfficiency;
    return { powerOutput };
  }

  function systemEfficiency(powerOutput, solarPowerInput, QUseful) {
    const sysEff = solarPowerInput > 0 ? (powerOutput / solarPowerInput) * 100 : 0;
    const thermEff = QUseful > 0 ? (powerOutput / QUseful) * 100 : 0;
    return { systemEfficiency: sysEff, thermalEfficiency: thermEff };
  }

  function solve(irradiance, chimneyHeight, ambientTemp, ambientPressure, collectorRadius, turbineEfficiency) {
    const T_ambient = ambientTemp + 273.15;

    const collector = collectorThermalBalance(irradiance, collectorRadius);
    const draft = chimneyDraft(chimneyHeight, T_ambient, collector.QUseful, ambientPressure);
    const turbine = turbineExtract(draft, turbineEfficiency);
    const eff = systemEfficiency(turbine.powerOutput, collector.solarPowerInput, collector.QUseful);

    return {
      velocity: draft.velocity,
      deltaT: draft.deltaT,
      TOutlet: draft.TOutlet,
      densityDiff: draft.densityDiff,
      rhoAmbient: draft.rhoAmbient,
      rhoHot: draft.rhoHot,
      massFlowRate: draft.massFlowRate,
      buoyancyPressure: draft.buoyancyPressure,
      powerOutput: turbine.powerOutput,
      solarPowerInput: collector.solarPowerInput,
      QUseful: collector.QUseful,
      collectorArea: collector.collectorArea,
      chimneyArea: draft.chimneyArea,
      etaCollector: collector.etaCollector,
      systemEfficiency: eff.systemEfficiency,
      thermalEfficiency: eff.thermalEfficiency,
      T_ambient
    };
  }

  function predictPower(baseParams, irradianceSteps) {
    const results = [];
    for (const G_val of irradianceSteps) {
      const r = solve(
        G_val,
        baseParams.chimneyHeight,
        baseParams.ambientTemp,
        baseParams.ambientPressure,
        baseParams.collectorRadius,
        baseParams.turbineEfficiency
      );
      results.push({
        irradiance: G_val,
        powerOutput: r.powerOutput,
        deltaT: r.deltaT,
        velocity: r.velocity,
        systemEfficiency: r.systemEfficiency,
        TOutlet: r.TOutlet
      });
    }
    return results;
  }

  function optimizeLayout(targetPower, ambientTemp, ambientPressure, turbineEfficiency, constraints) {
    const minH = (constraints && constraints.minChimneyHeight) || 50;
    const maxH = (constraints && constraints.maxChimneyHeight) || 1000;
    const minR = (constraints && constraints.minCollectorRadius) || 50;
    const maxR = (constraints && constraints.maxCollectorRadius) || 500;
    const irradiance = (constraints && constraints.designIrradiance) || 800;

    let bestConfig = null;
    let bestError = Infinity;

    for (let H = minH; H <= maxH; H += 10) {
      for (let R = minR; R <= maxR; R += 10) {
        const r = solve(irradiance, H, ambientTemp, ambientPressure, R, turbineEfficiency);
        const err = Math.abs(r.powerOutput - targetPower);
        if (err < bestError) {
          bestError = err;
          bestConfig = { chimneyHeight: H, collectorRadius: R, result: r, error: err };
        }
        if (err / targetPower < 0.005) break;
      }
      if (bestConfig && bestConfig.error / targetPower < 0.005) break;
    }

    return bestConfig;
  }

  function chimneyTempProfile(chimneyHeight, T_ambient, deltaT, steps) {
    const n = steps || 20;
    const profile = [];
    for (let i = 0; i <= n; i++) {
      const h = (chimneyHeight / n) * i;
      const frac = h / chimneyHeight;
      const T_local = T_ambient + deltaT * (1 - frac * 0.15);
      const rho_local = 101325 / (R_GAS * T_local);
      profile.push({ height: h, temperature: T_local, rhoLocal: rho_local, fraction: frac });
    }
    return profile;
  }

  function collectorTempField(collectorRadius, ambientTemp, deltaT, gridRes) {
    const res = gridRes || 30;
    const field = [];
    for (let i = 0; i < res; i++) {
      const row = [];
      for (let j = 0; j < res; j++) {
        const x = (j / (res - 1) - 0.5) * 2 * collectorRadius;
        const y = (i / (res - 1) - 0.5) * 2 * collectorRadius;
        const dist = Math.sqrt(x * x + y * y);
        if (dist <= collectorRadius) {
          const normDist = dist / collectorRadius;
          const T = ambientTemp + deltaT * Math.pow(1 - normDist, 0.6);
          row.push({ x, y, dist, temperature: T, normDist });
        } else {
          row.push(null);
        }
      }
      field.push(row);
    }
    return field;
  }

  return {
    G, CP, R_GAS, T0, P0, ETA_COLLECTOR, CHIMNEY_RADIUS,
    collectorThermalBalance,
    chimneyDraft,
    turbineExtract,
    systemEfficiency,
    solve,
    predictPower,
    optimizeLayout,
    chimneyTempProfile,
    collectorTempField
  };
}));
