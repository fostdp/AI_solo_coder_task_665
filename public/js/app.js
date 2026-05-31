const canvas = document.getElementById('simulationCanvas');
const ctx = canvas.getContext('2d');

let animationId = null;
let isAnimating = true;
let airParticles = [];
let streamLines = [];
let lastTime = 0;

let currentView = '3d';
let showParticles = true;
let showIsotherms = true;

let powerChart = null;
let tempChart = null;
let yearlyChart = null;

const state = {
  irradiance: 800,
  chimneyHeight: 500,
  ambientTemp: 25,
  ambientPressure: 101325,
  collectorRadius: 250,
  turbineEfficiency: 0.6,
  velocity: 0,
  deltaT: 0,
  TOutlet: 0,
  densityDiff: 0,
  powerOutput: 0,
  massFlowRate: 0,
  solarPower: 0,
  systemEfficiency: 0,
  thermalEfficiency: 0,
  buoyancyPressure: 0,
  QUseful: 0,
  etaCollector: 0,
  rhoAmbient: 0,
  rhoHot: 0
};

function resizeCanvas() {
  const wrapper = canvas.parentElement;
  canvas.width = wrapper.clientWidth;
  canvas.height = wrapper.clientHeight;
}

function init() {
  resizeCanvas();
  window.addEventListener('resize', () => {
    resizeCanvas();
    initStreamLines();
  });
  
  calculatePhysics();
  initAirParticles();
  initStreamLines();
  setupEventListeners();
  updateUI(state);
  updateCollectorArea();
  loadCharts();
  loadSnapshots();
  animate();
}

function calculatePhysics() {
  const r = ThermalFramework.solve(
    state.irradiance,
    state.chimneyHeight,
    state.ambientTemp,
    state.ambientPressure,
    state.collectorRadius,
    state.turbineEfficiency
  );

  state.velocity = r.velocity;
  state.deltaT = r.deltaT;
  state.TOutlet = r.TOutlet;
  state.densityDiff = r.densityDiff;
  state.powerOutput = r.powerOutput;
  state.massFlowRate = r.massFlowRate;
  state.solarPower = r.solarPowerInput;
  state.systemEfficiency = r.systemEfficiency;
  state.thermalEfficiency = r.thermalEfficiency;
  state.buoyancyPressure = r.buoyancyPressure;
  state.QUseful = r.QUseful;
  state.etaCollector = r.etaCollector;
  state.rhoAmbient = r.rhoAmbient;
  state.rhoHot = r.rhoHot;

  return r;
}

function updateUI(r) {
  document.getElementById('powerDisplay').textContent = Math.round(r.powerOutput / 1000);
  document.getElementById('velocityDisplay').textContent = r.velocity.toFixed(1);
  document.getElementById('deltaTDisplay').textContent = r.deltaT.toFixed(1);
  document.getElementById('systemEfficiencyDisplay').textContent = r.systemEfficiency.toFixed(3);
  document.getElementById('buoyancyPressureDisplay').textContent = Math.round(r.buoyancyPressure);
  document.getElementById('tOutletDisplay').textContent = (r.TOutlet - 273.15).toFixed(1);
  
  document.getElementById('massFlowDisplay').textContent = r.massFlowRate.toFixed(1);
  document.getElementById('densityDiffDisplay').textContent = r.densityDiff.toFixed(4);
  document.getElementById('solarPowerDisplay').textContent = Math.round(r.solarPowerInput / 1000);
  document.getElementById('qusefulDisplay').textContent = Math.round(r.QUseful / 1000);
  document.getElementById('thermalEfficiencyDisplay').textContent = r.thermalEfficiency.toFixed(3);
}

function updateCollectorArea() {
  const area = Math.PI * state.collectorRadius * state.collectorRadius / 10000;
  document.getElementById('collectorAreaDisplay').textContent = area.toFixed(1) + ' 万m²';
}

function initAirParticles() {
  airParticles = [];
  const particleCount = 60;

  for (let i = 0; i < particleCount; i++) {
    airParticles.push(createParticle());
  }
}

function createParticle() {
  const angle = Math.random() * Math.PI * 2;
  const radius = 0.3 + Math.random() * 0.7;
  
  return {
    angle: angle,
    radiusRatio: radius,
    z: Math.random(),
    temp: state.ambientTemp + Math.random() * 2,
    size: 2 + Math.random() * 2,
    alpha: 0.5 + Math.random() * 0.4,
    speed: 0.002 + Math.random() * 0.003
  };
}

function initStreamLines() {
  streamLines = [];
  const lineCount = 12;
  
  for (let i = 0; i < lineCount; i++) {
    const points = [];
    const angle = (i / lineCount) * Math.PI * 2;
    const startRadius = 0.8;
    
    for (let j = 0; j < 20; j++) {
      const t = j / 19;
      const r = startRadius * (1 - t * 0.9);
      points.push({
        angle: angle,
        radius: r,
        height: t
      });
    }
    
    streamLines.push({
      points: points,
      progress: Math.random()
    });
  }
}

function updateParticles(deltaTime) {
  const speedFactor = Math.max(state.velocity / 20, 0.5);
  
  airParticles.forEach(p => {
    p.radiusRatio -= p.speed * speedFactor * deltaTime * 60;
    
    if (p.radiusRatio < 0.1) {
      p.z += p.speed * 2 * speedFactor * deltaTime * 60;
    }
    
    if (p.z > 1 || p.radiusRatio < 0.01) {
      const np = createParticle();
      Object.assign(p, np);
    }
    
    const tempFactor = 1 - p.radiusRatio;
    p.temp = state.ambientTemp + state.deltaT * tempFactor * (1 - p.z * 0.3);
  });
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  
  if (currentView === '3d') {
    draw3DView();
  } else if (currentView === 'heatmap') {
    drawHeatmapView();
  } else if (currentView === 'streamline') {
    drawStreamlineView();
  }
}

function draw3DView() {
  const centerX = canvas.width / 2;
  const groundY = canvas.height - 60;
  const scale = Math.min(canvas.width, canvas.height) / 700;
  
  drawBackground(centerX, groundY, scale);
  drawCollector(centerX, groundY, scale);
  drawChimney(centerX, groundY, scale);
  
  if (showParticles) {
    drawParticles3D(centerX, groundY, scale);
  }
  
  if (showIsotherms) {
    drawIsotherms3D(centerX, groundY, scale);
  }
}

function drawBackground(centerX, groundY, scale) {
  const skyGradient = ctx.createLinearGradient(0, 0, 0, groundY);
  skyGradient.addColorStop(0, '#0a1628');
  skyGradient.addColorStop(0.5, '#1a3a5c');
  skyGradient.addColorStop(1, '#2d5a7c');
  ctx.fillStyle = skyGradient;
  ctx.fillRect(0, 0, canvas.width, groundY);
  
  const sunX = canvas.width * 0.85;
  const sunY = 80;
  const sunGlow = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, 60 * scale);
  sunGlow.addColorStop(0, 'rgba(255, 200, 100, 0.8)');
  sunGlow.addColorStop(0.3, 'rgba(255, 150, 50, 0.4)');
  sunGlow.addColorStop(1, 'rgba(255, 100, 0, 0)');
  ctx.fillStyle = sunGlow;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 60 * scale, 0, Math.PI * 2);
  ctx.fill();
  
  ctx.fillStyle = '#ffcc00';
  ctx.beginPath();
  ctx.arc(sunX, sunY, 20 * scale, 0, Math.PI * 2);
  ctx.fill();
  
  const sunHeight = Math.max(0, (state.irradiance - 100) / 1100);
  const rayCount = Math.floor(6 + sunHeight * 10);
  ctx.strokeStyle = `rgba(255, 200, 100, ${0.2 + sunHeight * 0.4})`;
  ctx.lineWidth = 2;
  for (let i = 0; i < rayCount; i++) {
    const angle = (i / rayCount) * Math.PI + Math.PI;
    const len = 30 + sunHeight * 30;
    ctx.beginPath();
    ctx.moveTo(sunX + Math.cos(angle) * 25 * scale, sunY + Math.sin(angle) * 25 * scale);
    ctx.lineTo(sunX + Math.cos(angle) * len * scale, sunY + Math.sin(angle) * len * scale);
    ctx.stroke();
  }
  
  const groundGradient = ctx.createLinearGradient(0, groundY, 0, canvas.height);
  groundGradient.addColorStop(0, '#3d5a3d');
  groundGradient.addColorStop(1, '#2a3a2a');
  ctx.fillStyle = groundGradient;
  ctx.fillRect(0, groundY, canvas.width, canvas.height - groundY);
}

function drawCollector(centerX, groundY, scale) {
  const collectorRadius = state.collectorRadius * scale * 0.5;
  const collectorHeight = 15 * scale;
  
  const collectorGradient = ctx.createRadialGradient(
    centerX, groundY - collectorHeight / 2, 0,
    centerX, groundY - collectorHeight / 2, collectorRadius
  );
  
  const deltaT = state.deltaT;
  const heatIntensity = Math.min(deltaT / 50, 1);
  collectorGradient.addColorStop(0, `rgba(255, ${150 + heatIntensity * 50}, ${100 - heatIntensity * 50}, 0.6)`);
  collectorGradient.addColorStop(0.5, `rgba(255, ${180 + heatIntensity * 30}, ${120 - heatIntensity * 40}, 0.4)`);
  collectorGradient.addColorStop(1, 'rgba(200, 220, 255, 0.2)');
  
  ctx.beginPath();
  ctx.ellipse(centerX, groundY - collectorHeight / 2, collectorRadius, collectorHeight, 0, 0, Math.PI * 2);
  ctx.fillStyle = collectorGradient;
  ctx.fill();
  
  ctx.strokeStyle = 'rgba(100, 150, 200, 0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(centerX, groundY - collectorHeight / 2, collectorRadius, collectorHeight, 0, 0, Math.PI * 2);
  ctx.stroke();
  
  ctx.beginPath();
  ctx.ellipse(centerX, groundY, collectorRadius, collectorHeight * 0.3, 0, 0, Math.PI);
  ctx.strokeStyle = 'rgba(100, 150, 200, 0.3)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawChimney(centerX, groundY, scale) {
  const chimneyWidth = 40 * scale;
  const chimneyHeight = Math.min(state.chimneyHeight * scale * 0.4, canvas.height - 150);
  const chimneyBaseY = groundY - 20;
  const chimneyTopY = chimneyBaseY - chimneyHeight;
  
  const chimneyGradient = ctx.createLinearGradient(
    centerX - chimneyWidth / 2, 0,
    centerX + chimneyWidth / 2, 0
  );
  chimneyGradient.addColorStop(0, '#4a5568');
  chimneyGradient.addColorStop(0.3, '#718096');
  chimneyGradient.addColorStop(0.5, '#a0aec0');
  chimneyGradient.addColorStop(0.7, '#718096');
  chimneyGradient.addColorStop(1, '#4a5568');
  
  ctx.fillStyle = chimneyGradient;
  ctx.beginPath();
  ctx.moveTo(centerX - chimneyWidth / 2, chimneyBaseY);
  ctx.lineTo(centerX - chimneyWidth / 2 * 0.9, chimneyTopY);
  ctx.lineTo(centerX + chimneyWidth / 2 * 0.9, chimneyTopY);
  ctx.lineTo(centerX + chimneyWidth / 2, chimneyBaseY);
  ctx.closePath();
  ctx.fill();
  
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 10; i++) {
    const y = chimneyBaseY - (chimneyHeight * i / 10);
    const wRatio = 1 - 0.1 * i / 10;
    ctx.beginPath();
    ctx.moveTo(centerX - chimneyWidth / 2 * wRatio, y);
    ctx.lineTo(centerX + chimneyWidth / 2 * wRatio, y);
    ctx.stroke();
  }
  
  const turbineY = chimneyBaseY - chimneyHeight * 0.15;
  drawTurbine(centerX, turbineY, scale);
  
  const flowSpeed = state.velocity / 10;
  for (let i = 0; i < 5; i++) {
    const progress = ((Date.now() / 1000 * flowSpeed + i * 0.2) % 1);
    const y = chimneyBaseY - chimneyHeight * progress;
    const wRatio = 1 - 0.1 * progress;
    const alpha = progress < 0.3 ? progress / 0.3 : (1 - progress) / 0.7;
    
    ctx.fillStyle = `rgba(255, 150, 100, ${alpha * 0.3})`;
    ctx.beginPath();
    ctx.ellipse(centerX, y, chimneyWidth / 2 * wRatio * 0.8, 5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawTurbine(x, y, scale) {
  const time = Date.now() / 1000;
  const rotationSpeed = state.velocity / 50;
  const bladeCount = 5;
  
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(time * rotationSpeed);
  
  for (let i = 0; i < bladeCount; i++) {
    ctx.rotate(Math.PI * 2 / bladeCount);
    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-5 * scale, 25 * scale);
    ctx.lineTo(5 * scale, 25 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  
  ctx.restore();
  
  ctx.fillStyle = '#475569';
  ctx.beginPath();
  ctx.arc(x, y, 8 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2;
  ctx.stroke();
}

function drawParticles3D(centerX, groundY, scale) {
  const collectorRadius = state.collectorRadius * scale * 0.5;
  const chimneyWidth = 40 * scale;
  const chimneyHeight = Math.min(state.chimneyHeight * scale * 0.4, canvas.height - 150);
  const chimneyBaseY = groundY - 20;
  
  airParticles.forEach(p => {
    let x, y;
    
    if (p.radiusRatio > 0.1) {
      x = centerX + Math.cos(p.angle) * p.radiusRatio * collectorRadius;
      y = groundY - 30 - Math.random() * 10;
    } else {
      x = centerX + (Math.random() - 0.5) * chimneyWidth * 0.5;
      y = chimneyBaseY - chimneyHeight * p.z;
    }
    
    const tempRatio = (p.temp - state.ambientTemp) / Math.max(state.deltaT, 1);
    const color = tempToColor(tempRatio);
    
    ctx.fillStyle = `rgba(${color.r}, ${color.g}, ${color.b}, ${p.alpha})`;
    ctx.beginPath();
    ctx.arc(x, y, p.size * scale, 0, Math.PI * 2);
    ctx.fill();
  });
}

function drawIsotherms3D(centerX, groundY, scale) {
  const collectorRadius = state.collectorRadius * scale * 0.5;
  const levels = [0.2, 0.4, 0.6, 0.8];
  
  levels.forEach((level, i) => {
    const r = collectorRadius * Math.pow(1 - level, 1/1.5);
    const alpha = 0.3 - i * 0.05;
    
    ctx.strokeStyle = `rgba(255, ${150 - i * 20}, ${100 + i * 30}, ${alpha})`;
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.ellipse(centerX, groundY - 15, r, r * 0.15, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  });
}

function drawHeatmapView() {
  const centerX = canvas.width / 2;
  const centerY = canvas.height / 2;
  const radius = Math.min(canvas.width, canvas.height) * 0.4;
  
  const heatmapData = [];
  const resolution = 100;
  
  for (let i = 0; i < resolution; i++) {
    for (let j = 0; j < resolution; j++) {
      const x = (i / resolution - 0.5) * 2;
      const y = (j / resolution - 0.5) * 2;
      const r = Math.sqrt(x * x + y * y);
      
      if (r <= 1) {
        const tempRatio = 1 - Math.pow(r, 1.5);
        heatmapData.push({
          x: centerX + x * radius,
          y: centerY + y * radius,
          tempRatio: tempRatio
        });
      }
    }
  }
  
  const imageData = ctx.createImageData(canvas.width, canvas.height);
  const data = imageData.data;
  
  for (let py = 0; py < canvas.height; py++) {
    for (let px = 0; px < canvas.width; px++) {
      const dx = (px - centerX) / radius;
      const dy = (py - centerY) / radius;
      const r = Math.sqrt(dx * dx + dy * dy);
      
      const idx = (py * canvas.width + px) * 4;
      
      if (r <= 1) {
        const tempRatio = 1 - Math.pow(r, 1.5);
        const color = tempToColor(tempRatio);
        data[idx] = color.r;
        data[idx + 1] = color.g;
        data[idx + 2] = color.b;
        data[idx + 3] = 200;
      } else {
        data[idx] = 15;
        data[idx + 1] = 23;
        data[idx + 2] = 41;
        data[idx + 3] = 255;
      }
    }
  }
  
  ctx.putImageData(imageData, 0, 0);
  
  if (showIsotherms) {
    const levels = [0.2, 0.4, 0.6, 0.8];
    levels.forEach((level, i) => {
      const r = radius * Math.pow(1 - level, 1/1.5);
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.3 + i * 0.1})`;
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(centerX, centerY, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      
      const temp = state.ambientTemp + state.deltaT * level;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.font = '12px monospace';
      ctx.fillText(`${temp.toFixed(0)}°C`, centerX + r + 5, centerY - 5);
    });
  }
  
  ctx.strokeStyle = 'rgba(100, 150, 255, 0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
  ctx.stroke();
  
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`集热棚温度场 (中心最高: ${(state.ambientTemp + state.deltaT).toFixed(1)}°C)`, centerX, 40);
  ctx.textAlign = 'left';
}

function drawStreamlineView() {
  const centerX = canvas.width / 2;
  const groundY = canvas.height - 100;
  const scale = Math.min(canvas.width, canvas.height) / 700;
  const collectorRadius = state.collectorRadius * scale * 0.5;
  const chimneyWidth = 40 * scale;
  const chimneyHeight = Math.min(state.chimneyHeight * scale * 0.4, canvas.height - 200);
  const chimneyBaseY = groundY - 20;
  const chimneyTopY = chimneyBaseY - chimneyHeight;
  
  ctx.fillStyle = '#0f1729';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  
  ctx.strokeStyle = 'rgba(100, 150, 255, 0.2)';
  ctx.lineWidth = 1;
  for (let i = 0; i < canvas.width; i += 50) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, canvas.height);
    ctx.stroke();
  }
  for (let i = 0; i < canvas.height; i += 50) {
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(canvas.width, i);
    ctx.stroke();
  }
  
  ctx.strokeStyle = 'rgba(100, 150, 255, 0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(centerX, groundY - 10, collectorRadius, collectorRadius * 0.15, 0, 0, Math.PI * 2);
  ctx.stroke();
  
  ctx.fillStyle = 'rgba(74, 85, 104, 0.8)';
  ctx.fillRect(centerX - chimneyWidth / 2, chimneyTopY, chimneyWidth, chimneyHeight);
  
  const time = Date.now() / 1000;
  const flowSpeed = state.velocity / 30;
  
  const lineCount = 16;
  for (let i = 0; i < lineCount; i++) {
    const angle = (i / lineCount) * Math.PI * 2;
    const startX = centerX + Math.cos(angle) * collectorRadius;
    const startY = groundY - 10;
    
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    
    const steps = 30;
    for (let j = 1; j <= steps; j++) {
      const t = j / steps;
      const progress = (t + time * flowSpeed * 0.1) % 1;
      
      const spiralRadius = collectorRadius * (1 - t * 0.9);
      const spiralAngle = angle + t * 2;
      
      let px, py;
      if (t < 0.3) {
        px = centerX + Math.cos(spiralAngle) * spiralRadius;
        py = startY - t / 0.3 * 20;
      } else {
        const chimneyT = (t - 0.3) / 0.7;
        px = centerX + (Math.random() - 0.5) * chimneyWidth * 0.3;
        py = chimneyBaseY - chimneyT * chimneyHeight;
      }
      
      ctx.lineTo(px, py);
    }
    
    const gradient = ctx.createLinearGradient(startX, startY, centerX, chimneyTopY);
    gradient.addColorStop(0, 'rgba(100, 200, 255, 0.1)');
    gradient.addColorStop(0.5, 'rgba(255, 200, 100, 0.3)');
    gradient.addColorStop(1, 'rgba(255, 150, 50, 0.1)');
    
    ctx.strokeStyle = gradient;
    ctx.lineWidth = 2;
    ctx.stroke();
    
    const headT = ((time * flowSpeed + i * 0.05) % 1);
    let headX, headY;
    if (headT < 0.3) {
      const hr = collectorRadius * (1 - headT * 0.9);
      headX = centerX + Math.cos(angle + headT * 2) * hr;
      headY = startY - headT / 0.3 * 20;
    } else {
      const ct = (headT - 0.3) / 0.7;
      headX = centerX;
      headY = chimneyBaseY - ct * chimneyHeight;
    }
    
    ctx.fillStyle = 'rgba(255, 180, 100, 0.8)';
    ctx.beginPath();
    ctx.arc(headX, headY, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  
  if (showParticles) {
    airParticles.forEach(p => {
      let x, y;
      if (p.radiusRatio > 0.1) {
        x = centerX + Math.cos(p.angle) * p.radiusRatio * collectorRadius;
        y = groundY - 10;
      } else {
        x = centerX;
        y = chimneyBaseY - chimneyHeight * p.z;
      }
      
      const tempRatio = (p.temp - state.ambientTemp) / Math.max(state.deltaT, 1);
      const color = tempToColor(tempRatio);
      ctx.fillStyle = `rgba(${color.r}, ${color.g}, ${color.b}, ${p.alpha})`;
      ctx.beginPath();
      ctx.arc(x, y, p.size * scale, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`气流动画 (流速: ${state.velocity.toFixed(1)} m/s)`, centerX, 40);
  ctx.textAlign = 'left';
}

function tempToColor(ratio) {
  ratio = Math.max(0, Math.min(1, ratio));
  
  if (ratio < 0.5) {
    const t = ratio * 2;
    return {
      r: Math.round(100 + t * 155),
      g: Math.round(150 + t * 50),
      b: Math.round(255 - t * 155)
    };
  } else {
    const t = (ratio - 0.5) * 2;
    return {
      r: 255,
      g: Math.round(200 - t * 100),
      b: Math.round(100 - t * 80)
    };
  }
}

function animate(currentTime) {
  if (!lastTime) lastTime = currentTime;
  const deltaTime = (currentTime - lastTime) / 1000;
  lastTime = currentTime;
  
  if (isAnimating) {
    updateParticles(deltaTime);
  }
  
  draw();
  animationId = requestAnimationFrame(animate);
}

function setupEventListeners() {
  const controls = ['irradiance', 'chimneyHeight', 'ambientTemp', 'collectorRadius', 'turbineEfficiency'];
  
  controls.forEach(id => {
    const el = document.getElementById(id);
    const valueEl = document.getElementById(id + 'Value');
    
    el.addEventListener('input', () => {
      let val = parseFloat(el.value);
      if (id === 'turbineEfficiency') val = val / 100;
      
      state[id] = val;
      if (valueEl) {
        if (id === 'turbineEfficiency') {
          valueEl.textContent = el.value;
        } else {
          valueEl.textContent = val;
        }
      }
      
      calculatePhysics();
      updateUI(state);
      updateCollectorArea();
    });
  });
  
  document.getElementById('calcBtn').addEventListener('click', calculateAndSave);
  
  document.getElementById('animateBtn').addEventListener('click', () => {
    isAnimating = !isAnimating;
    document.getElementById('animateBtn').textContent = isAnimating ? '⏸ 暂停动画' : '▶ 继续动画';
  });
  
  document.getElementById('optimizeBtn').addEventListener('click', runOptimization);
  
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentView = btn.dataset.view;
    });
  });
  
  document.querySelectorAll('.chart-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.chart-tab').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      
      document.querySelectorAll('.chart-container').forEach(c => c.classList.add('hidden'));
      const chartType = btn.dataset.chart;
      if (chartType === 'power') {
        document.getElementById('powerCurveChart').parentElement.classList.remove('hidden');
      } else if (chartType === 'temp') {
        document.getElementById('tempChartContainer').classList.remove('hidden');
      } else if (chartType === 'yearly') {
        document.getElementById('yearlyChartContainer').classList.remove('hidden');
      }
    });
  });
  
  document.getElementById('showParticles').addEventListener('change', (e) => {
    showParticles = e.target.checked;
  });
  
  document.getElementById('showIsotherms').addEventListener('change', (e) => {
    showIsotherms = e.target.checked;
  });
}

async function calculateAndSave() {
  try {
    const response = await fetch('/api/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        irradiance: state.irradiance,
        chimneyHeight: state.chimneyHeight,
        ambientTemp: state.ambientTemp,
        ambientPressure: state.ambientPressure,
        collectorRadius: state.collectorRadius,
        turbineEfficiency: state.turbineEfficiency
      })
    });

    const data = await response.json();

    state.velocity = parseFloat(data.velocity);
    state.deltaT = parseFloat(data.deltaT);
    state.densityDiff = parseFloat(data.densityDiff);
    state.powerOutput = parseFloat(data.powerOutput);
    state.massFlowRate = parseFloat(data.massFlowRate);
    state.solarPower = parseFloat(data.solarPower);
    state.systemEfficiency = parseFloat(data.systemEfficiency);
    state.thermalEfficiency = parseFloat(data.thermalEfficiency);
    state.buoyancyPressure = parseFloat(data.buoyancyPressure);
    state.QUseful = parseFloat(data.quseful);
    state.TOutlet = parseFloat(data.tOutlet);

    updateUI(state);
    loadSnapshots();
    loadCharts();
  } catch (error) {
    console.error('Save error:', error);
  }
}

async function runOptimization() {
  const budget = parseFloat(document.getElementById('budget').value) * 10000;
  const landArea = parseFloat(document.getElementById('landArea').value) * 10000;
  const avgIrradiance = parseFloat(document.getElementById('avgIrradiance').value);
  
  const resultsEl = document.getElementById('optimizeResults');
  resultsEl.innerHTML = '<p style="color: #60a5fa; text-align: center;">优化计算中...</p>';
  resultsEl.classList.add('visible');
  
  try {
    const response = await fetch('/api/optimize/layout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        budget,
        landArea,
        ambientTemp: state.ambientTemp,
        ambientPressure: state.ambientPressure,
        avgIrradiance,
        turbineEfficiency: state.turbineEfficiency
      })
    });

    const data = await response.json();
    
    let html = `
      <div class="optimize-summary">
        <h4>🎯 最优方案</h4>
        <p>烟囱高度: <strong>${data.optimalPower.chimneyHeight}m</strong></p>
        <p>集热棚半径: <strong>${data.optimalPower.collectorRadius.toFixed(0)}m</strong></p>
        <p>预计功率: <strong>${(data.optimalPower.powerOutput / 1000).toFixed(1)} kW</strong></p>
        <p>系统效率: <strong>${data.optimalPower.systemEfficiency.toFixed(3)}%</strong></p>
        <p>单位成本: <strong>${data.optimalPower.costPerKW.toFixed(0)} 元/kW</strong></p>
      </div>
      <div class="optimize-scenarios">
    `;
    
    data.scenarios.slice(0, 5).forEach((s, i) => {
      html += `
        <div class="scenario-card" onclick="applyOptimization(${s.chimneyHeight}, ${s.collectorRadius.toFixed(0)})">
          <div class="scenario-power">${(s.powerOutput / 1000).toFixed(0)} kW</div>
          <div class="scenario-dims">H=${s.chimneyHeight}m R=${s.collectorRadius.toFixed(0)}m 成本=${s.costPerKW.toFixed(0)}元/kW</div>
        </div>
      `;
    });
    
    html += '</div>';
    resultsEl.innerHTML = html;
  } catch (error) {
    resultsEl.innerHTML = '<p style="color: #ef4444; text-align: center;">优化失败</p>';
    console.error('Optimization error:', error);
  }
}

function applyOptimization(height, radius) {
  state.chimneyHeight = parseFloat(height);
  state.collectorRadius = parseFloat(radius);
  
  document.getElementById('chimneyHeight').value = height;
  document.getElementById('chimneyHeightValue').textContent = height;
  document.getElementById('collectorRadius').value = radius;
  document.getElementById('collectorRadiusValue').textContent = radius;
  
  calculatePhysics();
  updateUI(state);
  updateCollectorArea();
  loadCharts();
}

async function loadCharts() {
  await Promise.all([
    loadPowerCurve(),
    loadTempProfile(),
    loadYearlyForecast()
  ]);
}

async function loadPowerCurve() {
  try {
    const response = await fetch('/api/predict/curve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chimneyHeight: state.chimneyHeight,
        ambientTemp: state.ambientTemp,
        ambientPressure: state.ambientPressure,
        collectorRadius: state.collectorRadius,
        turbineEfficiency: state.turbineEfficiency,
        irradianceMin: 100,
        irradianceMax: 1200,
        points: 50
      })
    });

    const data = await response.json();
    
    const ctx = document.getElementById('powerCurveChart').getContext('2d');
    
    if (powerChart) {
      powerChart.destroy();
    }
    
    powerChart = new Chart(ctx, {
      type: 'line',
      data: {
        labels: data.curve.map(d => d.irradiance),
        datasets: [
          {
            label: '发电功率 (kW)',
            data: data.curve.map(d => d.powerOutput / 1000),
            borderColor: '#3b82f6',
            backgroundColor: 'rgba(59, 130, 246, 0.1)',
            fill: true,
            yAxisID: 'y'
          },
          {
            label: '系统效率 (%)',
            data: data.curve.map(d => d.systemEfficiency),
            borderColor: '#10b981',
            backgroundColor: 'transparent',
            borderDash: [5, 5],
            yAxisID: 'y1'
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { labels: { color: '#94a3b8', font: { size: 10 } } }
        },
        scales: {
          x: {
            title: { display: true, text: '辐照度 (W/m²)', color: '#64748b', font: { size: 10 } },
            ticks: { color: '#64748b', font: { size: 9 } },
            grid: { color: 'rgba(100, 150, 255, 0.1)' }
          },
          y: {
            type: 'linear',
            position: 'left',
            title: { display: true, text: '功率 (kW)', color: '#60a5fa', font: { size: 10 } },
            ticks: { color: '#64748b', font: { size: 9 } },
            grid: { color: 'rgba(100, 150, 255, 0.1)' }
          },
          y1: {
            type: 'linear',
            position: 'right',
            title: { display: true, text: '效率 (%)', color: '#10b981', font: { size: 10 } },
            ticks: { color: '#64748b', font: { size: 9 } },
            grid: { display: false }
          }
        }
      }
    });
  } catch (e) {
    console.error('Power curve error:', e);
  }
}

async function loadTempProfile() {
  try {
    const response = await fetch(`/api/temperature/profile?irradiance=${state.irradiance}&chimneyHeight=${state.chimneyHeight}&ambientTemp=${state.ambientTemp}&ambientPressure=${state.ambientPressure}&collectorRadius=${state.collectorRadius}&turbineEfficiency=${state.turbineEfficiency}`);

    const data = await response.json();
    
    const ctx = document.getElementById('tempProfileChart').getContext('2d');
    
    if (tempChart) {
      tempChart.destroy();
    }
    
    tempChart = new Chart(ctx, {
      type: 'line',
      data: {
        labels: data.radial.map(d => d.r.toFixed(0)),
        datasets: [{
          label: '径向温度分布 (°C)',
          data: data.radial.map(d => d.temperature),
          borderColor: '#f59e0b',
          backgroundColor: 'rgba(245, 158, 11, 0.2)',
          fill: true,
          tension: 0.4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: '#94a3b8', font: { size: 10 } } }
        },
        scales: {
          x: {
            title: { display: true, text: '距中心距离 (m)', color: '#64748b', font: { size: 10 } },
            ticks: { color: '#64748b', font: { size: 9 } },
            grid: { color: 'rgba(100, 150, 255, 0.1)' }
          },
          y: {
            title: { display: true, text: '温度 (°C)', color: '#64748b', font: { size: 10 } },
            ticks: { color: '#64748b', font: { size: 9 } },
            grid: { color: 'rgba(100, 150, 255, 0.1)' }
          }
        }
      }
    });
  } catch (e) {
    console.error('Temp profile error:', e);
  }
}

async function loadYearlyForecast() {
  try {
    const response = await fetch(`/api/yearly/forecast?chimneyHeight=${state.chimneyHeight}&ambientTemp=${state.ambientTemp}&ambientPressure=${state.ambientPressure}&collectorRadius=${state.collectorRadius}&turbineEfficiency=${state.turbineEfficiency}`);

    const data = await response.json();
    
    const ctx = document.getElementById('yearlyForecastChart').getContext('2d');
    
    if (yearlyChart) {
      yearlyChart.destroy();
    }
    
    const months = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
    
    yearlyChart = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: months,
        datasets: [
          {
            label: '月发电量 (MWh)',
            data: data.monthly.map(d => d.energyMWh / 1000),
            backgroundColor: 'rgba(59, 130, 246, 0.6)',
            borderColor: '#3b82f6',
            borderWidth: 1,
            yAxisID: 'y'
          },
          {
            label: '月均辐照 (W/m²)',
            data: data.monthly.map(d => d.irradiance),
            type: 'line',
            borderColor: '#f59e0b',
            backgroundColor: 'transparent',
            yAxisID: 'y1'
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: '#94a3b8', font: { size: 10 } } },
          title: {
            display: true,
            text: `年发电量: ${(data.totalYearlyMWh / 1000).toFixed(1)} GWh | 容量因子: ${data.capacityFactor.toFixed(1)}%`,
            color: '#94a3b8',
            font: { size: 11 }
          }
        },
        scales: {
          x: {
            ticks: { color: '#64748b', font: { size: 9 } },
            grid: { color: 'rgba(100, 150, 255, 0.1)' }
          },
          y: {
            type: 'linear',
            position: 'left',
            title: { display: true, text: '发电量 (MWh)', color: '#60a5fa', font: { size: 10 } },
            ticks: { color: '#64748b', font: { size: 9 } },
            grid: { color: 'rgba(100, 150, 255, 0.1)' }
          },
          y1: {
            type: 'linear',
            position: 'right',
            title: { display: true, text: '辐照 (W/m²)', color: '#f59e0b', font: { size: 10 } },
            ticks: { color: '#64748b', font: { size: 9 } },
            grid: { display: false }
          }
        }
      }
    });
  } catch (e) {
    console.error('Yearly forecast error:', e);
  }
}

async function loadSnapshots() {
  try {
    const statsResponse = await fetch('/api/stats');
    const stats = await statsResponse.json();
    
    document.getElementById('totalSnapshots').textContent = stats.total_snapshots || 0;
    document.getElementById('avgPower').textContent = stats.avg_power ? (stats.avg_power / 1000).toFixed(0) : 0;
    document.getElementById('maxPower').textContent = stats.max_power ? (stats.max_power / 1000).toFixed(0) : 0;

    const snapshotsResponse = await fetch('/api/snapshots?limit=10');
    const snapshots = await snapshotsResponse.json();

    const listEl = document.getElementById('snapshotsList');
    
    if (snapshots.length === 0) {
      listEl.innerHTML = '<p class="empty-message">暂无记录</p>';
      return;
    }

    listEl.innerHTML = snapshots.map(s => `
      <div class="snapshot-item">
        <div class="snapshot-info">
          <div class="snapshot-time">${new Date(s.created_at).toLocaleDateString('zh-CN')}</div>
          <div class="snapshot-params">
            <span>${s.irradiance}W/m²</span>
            <span>${s.chimney_height}m</span>
          </div>
        </div>
        <div class="snapshot-power">${(s.power_output / 1000).toFixed(0)}</div>
        <button class="delete-btn" onclick="deleteSnapshot(${s.id})">×</button>
      </div>
    `).join('');
  } catch (error) {
    console.error('Load snapshots error:', error);
  }
}

async function deleteSnapshot(id) {
  try {
    await fetch(`/api/snapshots/${id}`, { method: 'DELETE' });
    loadSnapshots();
  } catch (error) {
    console.error('Delete error:', error);
  }
}

window.applyOptimization = applyOptimization;
window.deleteSnapshot = deleteSnapshot;

document.addEventListener('DOMContentLoaded', init);
