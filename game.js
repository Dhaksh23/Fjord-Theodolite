(() => {
  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  // UI elements
  const hudTop = document.getElementById("hud-top");
  const hudChecklist = document.getElementById("hud-checklist");
  const hudTelemetry = document.getElementById("hud-telemetry");
  const hudSector = document.getElementById("hud-sector");
  const hudScore = document.getElementById("hud-score");
  const hudTime = document.getElementById("hud-time");
  const hudZoom = document.getElementById("hud-zoom");
  const telAz = document.getElementById("tel-az");
  const telEl = document.getElementById("tel-el");
  const targetListEl = document.getElementById("target-list");
  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlayDesc = document.getElementById("overlay-desc");
  const overlayStats = document.getElementById("overlay-stats");
  const btnStart = document.getElementById("btn-start");
  const btnMute = document.getElementById("btn-mute");

  // Logical canvas resolution
  const W = 1280;
  const H = 760;
  canvas.width = W;
  canvas.height = H;

  // Game states
  const STATE = {
    TITLE: "TITLE",
    PLAYING: "PLAYING",
    SECTOR_COMPLETE: "SECTOR_COMPLETE",
    GAME_OVER: "GAME_OVER",
  };

  let gameState = STATE.TITLE;
  let sector = 1;
  let score = 0;
  let timeLeft = 60;
  let combo = 0;
  let muted = false;

  // Theodolite camera & aim state
  const aim = {
    x: W / 2,
    y: H / 2,
    targetX: W / 2,
    targetY: H / 2,
    zoom: 1.0,
    targetZoom: 1.0,
    swayTime: 0,
  };

  const keys = {};
  let targets = [];
  let bridges = [];
  let activeBridgeStart = null;
  let tempTime = 0;
  let glacierShift = 0;
  let fogBanks = [];
  let particles = [];
  let floatingTexts = [];
  let lastTime = 0;

  // Simple Web Audio synthesizer for tactile feedback
  const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  function playTone(freq, duration, type = "sine", vol = 0.12) {
    if (muted) return;
    if (audioCtx.state === "suspended") audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(vol, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  }

  function playLockSound(perfect) {
    playTone(perfect ? 880 : 620, 0.1, "triangle", 0.14);
    setTimeout(() => playTone(perfect ? 1320 : 880, 0.16, "sine", 0.12), 70);
  }

  function playMissSound() {
    playTone(180, 0.18, "sawtooth", 0.08);
  }

  // Landmark definitions
  const LANDMARK_POOL = [
    { name: "Skarv Lighthouse", type: "lighthouse", baseX: 210, baseY: 410, radius: 22 },
    { name: "Trolltunga Peak", type: "peak", baseX: 640, baseY: 225, radius: 24 },
    { name: "Glacier Falls", type: "waterfall", baseX: 980, baseY: 320, radius: 24 },
    { name: "Red Boathouse", type: "cabin", baseX: 430, baseY: 495, radius: 20 },
    { name: "Fjord Ferry", type: "ferry", baseX: 760, baseY: 535, radius: 24, moving: true },
    { name: "Channel Buoy", type: "buoy", baseX: 310, baseY: 585, radius: 18 },
    { name: "Eagle Crag", type: "peak", baseX: 1090, baseY: 240, radius: 22 },
    { name: "Skerry Beacon", type: "lighthouse", baseX: 890, baseY: 465, radius: 20 },
  ];

  function initSector(sec) {
    sector = sec;
    timeLeft = sec === 1 ? 90 : Math.max(35, 65 - (sec - 1) * 6);
    combo = 0;

    if (sec === 1) {
      // Level 1: Beginner tutorial with one chasm and two target markers
      targets = [
        {
          name: "West Glacier Anchor",
          type: "buoy",
          baseX: 410,
          baseY: 545,
          x: 410,
          y: 545,
          vx: 0,
          radius: 28,
          surveyed: false,
          pulse: 0,
        },
        {
          name: "East Glacier Anchor",
          type: "buoy",
          baseX: 830,
          baseY: 530,
          x: 830,
          y: 530,
          vx: 0,
          radius: 28,
          surveyed: false,
          pulse: Math.PI,
        },
      ];
    } else {
      // Pick targets for higher sectors
      const count = Math.min(4 + sec, LANDMARK_POOL.length);
      const shuffled = [...LANDMARK_POOL].sort(() => Math.random() - 0.5);
      targets = shuffled.slice(0, count).map((t, idx) => ({
        ...t,
        id: idx,
        x: t.baseX + (Math.random() * 40 - 20),
        y: t.baseY + (Math.random() * 14 - 7),
        vx: t.moving ? (45 + sec * 12) * (Math.random() < 0.5 ? 1 : -1) : 0,
        surveyed: false,
        pulse: Math.random() * Math.PI * 2,
      }));
    }
    bridges = [];
    activeBridgeStart = null;

    // Create drifting fog banks
    fogBanks = Array.from({ length: 4 + sec }, (_, i) => ({
      x: Math.random() * W,
      y: 260 + Math.random() * 300,
      w: 220 + Math.random() * 200,
      h: 45 + Math.random() * 40,
      vx: (12 + Math.random() * 18) * (i % 2 === 0 ? 1 : -1),
      alpha: 0.16 + Math.min(0.2, sec * 0.03),
    }));

    updateChecklistUI();
    updateHUD();
  }

  function updateChecklistUI() {
    targetListEl.innerHTML = "";
    targets.forEach((t) => {
      const li = document.createElement("li");
      li.className = t.surveyed ? "done" : "";
      li.textContent = (t.surveyed ? "✓ " : "○ ") + t.name;
      targetListEl.appendChild(li);
    });
  }

  function updateHUD() {
    hudSector.textContent = sector;
    hudScore.textContent = score;
    hudTime.textContent = `${Math.ceil(timeLeft)}s`;
    hudZoom.textContent = `${aim.zoom.toFixed(1)}x`;
  }

  function showOverlay(title, desc, btnText, statsHtml = "") {
    overlayTitle.textContent = title;
    overlayDesc.textContent = desc;
    btnStart.textContent = btnText;
    if (statsHtml) {
      overlayStats.innerHTML = statsHtml;
      overlayStats.classList.remove("hidden");
    } else {
      overlayStats.classList.add("hidden");
    }
    overlay.classList.remove("hidden");
    hudTop.classList.add("hidden");
    hudChecklist.classList.add("hidden");
    hudTelemetry.classList.add("hidden");
  }

  function hideOverlay() {
    overlay.classList.add("hidden");
    hudTop.classList.remove("hidden");
    hudChecklist.classList.remove("hidden");
    hudTelemetry.classList.remove("hidden");
  }

  function startGame(resetAll = true) {
    if (resetAll) {
      score = 0;
      sector = 1;
    }
    initSector(sector);
    gameState = STATE.PLAYING;
    hideOverlay();
    playTone(520, 0.12, "sine", 0.1);
  }

  // Input listeners
  canvas.addEventListener("mousemove", (e) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = W / rect.width;
    const scaleY = H / rect.height;
    aim.targetX = (e.clientX - rect.left) * scaleX;
    aim.targetY = (e.clientY - rect.top) * scaleY;
  });

  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (gameState !== STATE.PLAYING) return;
    const delta = e.deltaY < 0 ? 0.5 : -0.5;
    aim.targetZoom = Math.min(4.0, Math.max(1.0, aim.targetZoom + delta));
  }, { passive: false });

  canvas.addEventListener("mousedown", (e) => {
    if (e.button === 0 && gameState === STATE.PLAYING) {
      attemptMeasurement();
    }
  });

  window.addEventListener("keydown", (e) => {
    keys[e.code] = true;
    if (gameState === STATE.PLAYING) {
      if (e.code === "Space") {
        e.preventDefault();
        attemptMeasurement();
      } else if (e.code === "KeyE" || e.code === "Equal") {
        aim.targetZoom = Math.min(4.0, aim.targetZoom + 0.5);
      } else if (e.code === "KeyQ" || e.code === "Minus") {
        aim.targetZoom = Math.max(1.0, aim.targetZoom - 0.5);
      }
    }
  });

  window.addEventListener("keyup", (e) => {
    keys[e.code] = false;
  });

  btnStart.addEventListener("click", () => {
    if (gameState === STATE.SECTOR_COMPLETE) {
      sector += 1;
      startGame(false);
    } else {
      startGame(true);
    }
  });

  btnMute.addEventListener("click", () => {
    muted = !muted;
    btnMute.textContent = muted ? "🔇" : "🔊";
  });

  function verifyLaserBridgeConnection(t1, t2) {
    const dx = t2.x - t1.x;
    const dy = t2.y - t1.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 10) return { valid: false, angleDeg: 0 };

    const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
    // Sample points along the bridge segment to check for cliff/terrain collision
    const steps = 12;
    for (let i = 1; i < steps; i++) {
      const px = t1.x + (dx * i) / steps;
      const py = t1.y + (dy * i) / steps;
      // Check if bridge dips below the glacier platform top ledges into solid ice walls
      if ((px < 450 && py > 562) || (px > 790 && py > 547)) {
        return { valid: false, angleDeg };
      }
    }
    return { valid: true, angleDeg };
  }

  function attemptMeasurement() {
    // Check closest unsurveyed target to current aim
    let bestTarget = null;
    let bestDist = Infinity;

    for (const t of targets) {
      if (t.surveyed) continue;
      const d = Math.hypot(t.x - aim.x, t.y - aim.y);
      if (d < bestDist) {
        bestDist = d;
        bestTarget = t;
      }
    }

    const hitRadius = bestTarget ? bestTarget.radius + 10 / aim.zoom : 0;

    if (bestTarget && bestDist <= hitRadius) {
      bestTarget.surveyed = true;
      if (!activeBridgeStart) {
        activeBridgeStart = bestTarget;
      } else {
        const check = verifyLaserBridgeConnection(activeBridgeStart, bestTarget);
        if (check.valid) {
          bridges.push({
            x1: activeBridgeStart.x,
            y1: activeBridgeStart.y,
            x2: bestTarget.x,
            y2: bestTarget.y,
            progress: 0,
            angleDeg: check.angleDeg,
          });
          activeBridgeStart = bestTarget;
        } else {
          floatingTexts.push({
            x: bestTarget.x,
            y: bestTarget.y - 42,
            text: "PATH OBSTRUCTED",
            color: "#fbbf24",
            life: 1.0,
          });
        }
      }
      combo += 1;
      const accuracy = Math.max(0, 1 - bestDist / hitRadius);
      const isExact = accuracy > 0.72;
      const pts = Math.round((100 + accuracy * 150) * (1 + (combo - 1) * 0.2));
      score += pts;

      playLockSound(isExact);
      spawnBurst(bestTarget.x, bestTarget.y, isExact ? "#5eead4" : "#38bdf8");
      floatingTexts.push({
        x: bestTarget.x,
        y: bestTarget.y - 24,
        text: `${isExact ? "EXACT" : "LOCKED"} +${pts}`,
        color: isExact ? "#5eead4" : "#bae6fd",
        life: 1.1,
      });

      updateChecklistUI();
      updateHUD();

      if (targets.every((t) => t.surveyed)) {
        const timeBonus = Math.round(timeLeft * 15);
        score += timeBonus;
        gameState = STATE.SECTOR_COMPLETE;
        showOverlay(
          `SECTOR ${sector} MAPPED`,
          "All fjord landmarks triangulated with precision.",
          "NEXT SECTOR",
          `Time Bonus: +${timeBonus}<br>Total Score: <strong>${score}</strong>`
        );
      }
    } else {
      combo = 0;
      playMissSound();
      floatingTexts.push({
        x: aim.x,
        y: aim.y - 20,
        text: "NO LOCK",
        color: "#f87171",
        life: 0.7,
      });
    }
  }

  function spawnBurst(x, y, color) {
    for (let i = 0; i < 16; i++) {
      const angle = (Math.PI * 2 * i) / 16;
      const speed = 40 + Math.random() * 80;
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color,
        life: 0.6 + Math.random() * 0.3,
      });
    }
  }

  function update(dt) {
    if (gameState !== STATE.PLAYING) return;

    timeLeft -= dt;
    if (timeLeft <= 0) {
      timeLeft = 0;
      gameState = STATE.GAME_OVER;
      showOverlay(
        "FOG ROLLED IN",
        "Visibility dropped to zero before the survey could be completed.",
        "RETRY SURVEY",
        `Reached Sector: ${sector}<br>Final Score: <strong>${score}</strong>`
      );
      return;
    }

    // Keyboard fine-aim
    const moveSpeed = 320 / aim.zoom;
    if (keys["KeyA"] || keys["ArrowLeft"]) aim.targetX -= moveSpeed * dt;
    if (keys["KeyD"] || keys["ArrowRight"]) aim.targetX += moveSpeed * dt;
    if (keys["KeyW"] || keys["ArrowUp"]) aim.targetY -= moveSpeed * dt;
    if (keys["KeyS"] || keys["ArrowDown"]) aim.targetY += moveSpeed * dt;

    aim.targetX = Math.max(20, Math.min(W - 20, aim.targetX));
    aim.targetY = Math.max(20, Math.min(H - 20, aim.targetY));

    // Smooth camera & zoom interpolation + subtle wind sway when zoomed
    aim.swayTime += dt;
    const swayAmt = (aim.zoom - 1.0) * (1.8 + sector * 0.4);
    const swayX = Math.sin(aim.swayTime * 1.7) * swayAmt;
    const swayY = Math.cos(aim.swayTime * 1.3) * swayAmt * 0.7;

    aim.x += (aim.targetX + swayX - aim.x) * Math.min(1, dt * 14);
    aim.y += (aim.targetY + swayY - aim.y) * Math.min(1, dt * 14);
    aim.zoom += (aim.targetZoom - aim.zoom) * Math.min(1, dt * 10);

    // Temperature cycle: expansion and contraction phases shifting glacier platforms & targets
    tempTime += dt;
    glacierShift = Math.sin(tempTime * 0.45) * 12;

    // Update moving targets & thermal shift
    for (const t of targets) {
      t.pulse += dt * 3;
      if (t.moving && !t.surveyed) {
        t.x += t.vx * dt;
        if (t.x < 120 || t.x > W - 120) t.vx *= -1;
      } else if (!t.surveyed) {
        const dir = t.baseX < W / 2 ? -1 : 1;
        t.x = t.baseX + dir * glacierShift;
      }
    }

    // Update fog
    for (const f of fogBanks) {
      f.x += f.vx * dt;
      if (f.x > W + f.w) f.x = -f.w;
      if (f.x < -f.w) f.x = W + f.w;
    }

    // Animate laser viaducts
    for (const b of bridges) {
      if (b.progress < 1) b.progress = Math.min(1, b.progress + dt * 2.5);
    }

    // Update particles & floating text
    particles = particles.filter((p) => {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      return p.life > 0;
    });

    floatingTexts = floatingTexts.filter((ft) => {
      ft.y -= 28 * dt;
      ft.life -= dt;
      return ft.life > 0;
    });

    // Update telemetry
    const az = ((aim.x / W) * 120 + 280).toFixed(1);
    const el = (((H * 0.62 - aim.y) / H) * 45).toFixed(1);
    telAz.textContent = `${az}°`;
    telEl.textContent = `${el >= 0 ? "+" : ""}${el}°`;
    updateHUD();
  }

  function drawFjordScene(time) {
    // Arctic twilight sky gradient
    const sky = ctx.createLinearGradient(0, 0, 0, H * 0.62);
    sky.addColorStop(0, "#061121");
    sky.addColorStop(0.5, "#153252");
    sky.addColorStop(1, "#6ea1c4");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H * 0.62);

    // Subtle aurora borealis ribbons
    ctx.save();
    for (let a = 0; a < 2; a++) {
      const grad = ctx.createLinearGradient(0, 40 + a * 35, W, 150 + a * 30);
      grad.addColorStop(0, "rgba(94, 234, 212, 0)");
      grad.addColorStop(0.35, "rgba(94, 234, 212, 0.08)");
      grad.addColorStop(0.65, "rgba(56, 189, 248, 0.07)");
      grad.addColorStop(1, "rgba(94, 234, 212, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, 90 + a * 40);
      for (let x = 0; x <= W; x += 80) {
        const y = 85 + a * 38 + Math.sin(x * 0.006 + time * 0.4 + a) * 22;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W, 180 + a * 30);
      ctx.lineTo(0, 180 + a * 30);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Distant snowy mountains
    const peaks = [
      [0, 440], [160, 230], [310, 340], [490, 250], [640, 195],
      [810, 320], [950, 245], [1100, 210], [W, 360], [W, 470], [0, 470],
    ];
    ctx.fillStyle = "#1a2f4a";
    ctx.beginPath();
    peaks.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.closePath();
    ctx.fill();

    // Snow caps on distant peaks
    ctx.fillStyle = "#d9ecfa";
    const snowCaps = [
      [[160, 230], [115, 295], [155, 285], [205, 300]],
      [[490, 250], [445, 305], [495, 295], [535, 310]],
      [[640, 195], [580, 275], [635, 260], [695, 280]],
      [[1100, 210], [1045, 275], [1095, 265], [1150, 285]],
    ];
    for (const cap of snowCaps) {
      ctx.beginPath();
      cap.forEach(([cx, cy], i) => (i === 0 ? ctx.moveTo(cx, cy) : ctx.lineTo(cx, cy)));
      ctx.closePath();
      ctx.fill();
    }

    // Cascading glaciers
    const glaciers = [
      { x1: 310, y1: 340, x2: 430, y2: 472 },
      { x1: 810, y1: 320, x2: 960, y2: 472 },
    ];
    for (const g of glaciers) {
      const gGrad = ctx.createLinearGradient(g.x1, g.y1, g.x2, g.y2);
      gGrad.addColorStop(0, "#e0f2fe");
      gGrad.addColorStop(0.6, "#7dd3fc");
      gGrad.addColorStop(1, "#38bdf8");
      ctx.fillStyle = gGrad;
      ctx.beginPath();
      ctx.moveTo(g.x1 - 35, g.y1 + 25);
      ctx.lineTo(g.x1 + 40, g.y1);
      ctx.lineTo(g.x2 + 65, g.y2);
      ctx.lineTo(g.x2 - 55, g.y2);
      ctx.closePath();
      ctx.fill();

      // Glacier crevasse lines
      ctx.strokeStyle = "rgba(12, 74, 110, 0.35)";
      ctx.lineWidth = 1.5;
      for (let c = 1; c <= 4; c++) {
        const t = c / 5;
        const cx = g.x1 + (g.x2 - g.x1) * t;
        const cy = g.y1 + (g.y2 - g.y1) * t;
        ctx.beginPath();
        ctx.moveTo(cx - 22, cy);
        ctx.lineTo(cx + 26, cy + 8);
        ctx.stroke();
      }
    }

    // Midground fjord cliffs & deep chasms
    ctx.fillStyle = "#0e1d30";
    ctx.beginPath();
    ctx.moveTo(0, 480);
    ctx.lineTo(230, 385);
    ctx.lineTo(360, 475);
    ctx.lineTo(490, 485);
    ctx.lineTo(680, 495);
    ctx.lineTo(840, 470);
    ctx.lineTo(1040, 355);
    ctx.lineTo(W, 430);
    ctx.lineTo(W, 510);
    ctx.lineTo(0, 510);
    ctx.closePath();
    ctx.fill();

    // Deep chasm shadows
    ctx.fillStyle = "#050c17";
    ctx.beginPath();
    ctx.moveTo(360, 475);
    ctx.lineTo(420, 425);
    ctx.lineTo(490, 485);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(740, 485);
    ctx.lineTo(815, 420);
    ctx.lineTo(870, 475);
    ctx.closePath();
    ctx.fill();

    // Icy fjord water
    const water = ctx.createLinearGradient(0, 470, 0, H);
    water.addColorStop(0, "#12344d");
    water.addColorStop(0.5, "#0b2236");
    water.addColorStop(1, "#06111d");
    ctx.fillStyle = water;
    ctx.fillRect(0, 470, W, H - 470);

    // Icy water shimmer lines
    ctx.strokeStyle = "rgba(186, 230, 253, 0.16)";
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 18; i++) {
      const wy = 490 + i * 15;
      const wx = ((i * 173 + time * 16) % (W + 120)) - 60;
      ctx.beginPath();
      ctx.moveTo(wx, wy);
      ctx.lineTo(wx + 55 + (i % 3) * 20, wy);
      ctx.stroke();
    }

    // Floating ice platforms / floes
    const floes = [
      { x: 165, y: 545, w: 95, h: 16, phase: 0 },
      { x: 480, y: 615, w: 130, h: 20, phase: 1.4 },
      { x: 860, y: 575, w: 110, h: 18, phase: 2.7 },
      { x: 1120, y: 645, w: 140, h: 22, phase: 4.1 },
    ];
    for (const floe of floes) {
      const bob = Math.sin(time * 1.4 + floe.phase) * 2.5;
      const fy = floe.y + bob;
      // Submerged ice edge
      ctx.fillStyle = "#38bdf8";
      ctx.beginPath();
      ctx.ellipse(floe.x, fy + 4, floe.w * 0.5, floe.h * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
      // Top snow/ice surface
      ctx.fillStyle = "#e0f2fe";
      ctx.beginPath();
      ctx.ellipse(floe.x, fy, floe.w * 0.48, floe.h * 0.4, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Two main glacier platforms separated by a dangerous chasm gap
    const drawGlacierPlatform = (x, y, w, h) => {
      // Deep ice wall
      const wallGrad = ctx.createLinearGradient(x, y, x, y + h);
      wallGrad.addColorStop(0, "#7dd3fc");
      wallGrad.addColorStop(0.45, "#0284c7");
      wallGrad.addColorStop(1, "#082f49");
      ctx.fillStyle = wallGrad;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + w, y);
      ctx.lineTo(x + w - 18, y + h);
      ctx.lineTo(x + 12, y + h);
      ctx.closePath();
      ctx.fill();

      // Snow-covered top ledge
      ctx.fillStyle = "#f0f9ff";
      ctx.beginPath();
      ctx.roundRect(x - 4, y - 8, w + 8, 16, 6);
      ctx.fill();
    };

    // Left glacier platform (stationed with theodolite) & Right glacier platform (with thermal shift)
    drawGlacierPlatform(40 - glacierShift, 560, 410, 175);
    drawGlacierPlatform(790 + glacierShift, 545, 450, 190);

    // Dangerous chasm/gap warning glow between platforms
    const chasmGrad = ctx.createLinearGradient(450, 545, 450, H);
    chasmGrad.addColorStop(0, "rgba(2, 6, 23, 0.2)");
    chasmGrad.addColorStop(1, "rgba(2, 6, 23, 0.95)");
    ctx.fillStyle = chasmGrad;
    ctx.fillRect(450, 545, 340, H - 545);

    // Theodolite instrument mounted on the left glacier platform
    drawTheodoliteInstrument(215, 552);

    // Draw constructed straight laser viaducts
    for (const b of bridges) {
      const ex = b.x1 + (b.x2 - b.x1) * b.progress;
      const ey = b.y1 + (b.y2 - b.y1) * b.progress;
      ctx.save();
      ctx.strokeStyle = "#5eead4";
      ctx.lineWidth = 4;
      ctx.shadowColor = "#2dd4bf";
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(ex, ey);
      ctx.stroke();

      // Structural support nodes along the viaduct
      ctx.fillStyle = "#e0f2fe";
      ctx.beginPath();
      ctx.arc(b.x1, b.y1, 5, 0, Math.PI * 2);
      ctx.arc(ex, ey, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Draw targets/landmarks
    for (const t of targets) {
      drawLandmark(t, time);
    }

    // Drifting fog banks
    for (const f of fogBanks) {
      const grad = ctx.createRadialGradient(f.x, f.y, 10, f.x, f.y, f.w * 0.5);
      grad.addColorStop(0, `rgba(210, 235, 252, ${f.alpha})`);
      grad.addColorStop(1, "rgba(210, 235, 252, 0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(f.x, f.y, f.w * 0.5, f.h, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawTheodoliteInstrument(baseX, baseY) {
    ctx.save();
    ctx.translate(baseX, baseY);

    // Tripod legs
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -48);
    ctx.lineTo(-26, 2);
    ctx.moveTo(0, -48);
    ctx.lineTo(0, 4);
    ctx.moveTo(0, -48);
    ctx.lineTo(26, 2);
    ctx.stroke();

    // Leveling base plate
    ctx.fillStyle = "#f59e0b";
    ctx.fillRect(-14, -54, 28, 7);

    // Yoke / standards
    ctx.fillStyle = "#334155";
    ctx.fillRect(-10, -76, 20, 22);

    // Rotating optical telescope barrel tracking aim
    const pivotY = baseY - 72;
    const angle = Math.atan2(aim.y - pivotY, aim.x - baseX);
    const angleDeg = (-angle * (180 / Math.PI)).toFixed(1);

    // Check alignment with nearest unsurveyed target for laser feedback
    let nearest = null;
    let nearestDist = Infinity;
    for (const t of targets) {
      if (t.surveyed) continue;
      const d = Math.hypot(t.x - aim.x, t.y - aim.y);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = t;
      }
    }
    const hitRadius = nearest ? nearest.radius + 10 / aim.zoom : 0;
    const inRange = nearest && nearestDist <= hitRadius;
    const isExact = inRange && (1 - nearestDist / hitRadius) > 0.72;
    const beamColor = isExact ? "#5eead4" : inRange ? "#fbbf24" : "#38bdf8";

    ctx.save();
    ctx.translate(0, -72);

    // Elevation angle arc & degree indicator
    ctx.strokeStyle = isExact ? "rgba(94, 234, 212, 0.75)" : "rgba(94, 234, 212, 0.4)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 32, Math.min(0, angle), Math.max(0, angle));
    ctx.stroke();

    ctx.font = "bold 11px Consolas, monospace";
    ctx.fillStyle = beamColor;
    ctx.textAlign = "left";
    ctx.fillText(`${angleDeg >= 0 ? "+" : ""}${angleDeg}°`, 36, -6);

    // Visible laser beam projection from objective lens to aim point
    const beamLen = Math.hypot(aim.x - baseX, aim.y - pivotY);
    const beamGrad = ctx.createLinearGradient(0, 0, Math.cos(angle) * beamLen, Math.sin(angle) * beamLen);
    beamGrad.addColorStop(0, beamColor);
    beamGrad.addColorStop(1, inRange ? beamColor : "rgba(56, 189, 248, 0.15)");

    ctx.save();
    ctx.strokeStyle = beamGrad;
    ctx.lineWidth = isExact ? 3 : 2;
    ctx.shadowColor = beamColor;
    ctx.shadowBlur = isExact ? 12 : 6;
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * 24, Math.sin(angle) * 24);
    ctx.lineTo(Math.cos(angle) * beamLen, Math.sin(angle) * beamLen);
    ctx.stroke();

    // Laser impact dot when aligned
    if (inRange) {
      ctx.fillStyle = beamColor;
      ctx.beginPath();
      ctx.arc(Math.cos(angle) * beamLen, Math.sin(angle) * beamLen, isExact ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    ctx.rotate(angle);
    ctx.fillStyle = "#e2e8f0";
    ctx.fillRect(-16, -6, 38, 12);
    // Objective lens
    ctx.fillStyle = beamColor;
    ctx.fillRect(20, -7, 5, 14);
    // Eyepiece
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(-20, -4, 5, 8);
    ctx.restore();

    ctx.restore();
  }

  function drawLandmark(t, time) {
    ctx.save();
    ctx.translate(t.x, t.y);

    if (t.type === "lighthouse") {
      ctx.fillStyle = "#e2e8f0";
      ctx.fillRect(-6, -24, 12, 26);
      ctx.fillStyle = "#ef4444";
      ctx.fillRect(-7, -28, 14, 6);
      // Sweeping light
      ctx.fillStyle = `rgba(253, 224, 71, ${0.35 + Math.sin(time * 4) * 0.25})`;
      ctx.beginPath();
      ctx.arc(0, -25, 8, 0, Math.PI * 2);
      ctx.fill();
    } else if (t.type === "ferry") {
      ctx.fillStyle = "#f8fafc";
      ctx.beginPath();
      ctx.moveTo(-22, 0);
      ctx.lineTo(22, 0);
      ctx.lineTo(16, 10);
      ctx.lineTo(-16, 10);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#0284c7";
      ctx.fillRect(-10, -8, 20, 8);
    } else if (t.type === "cabin") {
      ctx.fillStyle = "#dc2626";
      ctx.fillRect(-12, -10, 24, 14);
      ctx.fillStyle = "#1e293b";
      ctx.beginPath();
      ctx.moveTo(-15, -10);
      ctx.lineTo(0, -22);
      ctx.lineTo(15, -10);
      ctx.closePath();
      ctx.fill();
    } else if (t.type === "buoy") {
      ctx.fillStyle = "#f59e0b";
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.fill();
    } else if (t.type === "waterfall") {
      ctx.fillStyle = "rgba(186, 230, 253, 0.75)";
      ctx.fillRect(-5, -22, 10, 38);
    } else {
      // Peak marker
      ctx.fillStyle = "#94a3b8";
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.lineTo(10, 6);
      ctx.lineTo(-10, 6);
      ctx.closePath();
      ctx.fill();
    }

    // Survey target ring
    if (!t.surveyed) {
      const r = t.radius + Math.sin(t.pulse) * 3;
      ctx.strokeStyle = "rgba(94, 234, 212, 0.7)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.strokeStyle = "rgba(94, 234, 212, 0.9)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawReticle() {
    const cx = W / 2;
    const cy = H / 2;

    // Precision sighting check against unsurveyed targets
    let nearest = null;
    let nearestDist = Infinity;
    for (const t of targets) {
      if (t.surveyed) continue;
      const d = Math.hypot(t.x - aim.x, t.y - aim.y);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = t;
      }
    }
    const hitRadius = nearest ? nearest.radius + 10 / aim.zoom : 0;
    const inRange = nearest && nearestDist <= hitRadius;
    const accuracy = inRange ? Math.max(0, 1 - nearestDist / hitRadius) : 0;
    const isExact = accuracy > 0.72;

    // Optical scope vignette when zoomed
    if (aim.zoom > 1.05) {
      const scopeR = Math.max(210, 360 - (aim.zoom - 1) * 45);
      const vig = ctx.createRadialGradient(cx, cy, scopeR * 0.75, cx, cy, scopeR * 1.35);
      vig.addColorStop(0, "rgba(0,0,0,0)");
      vig.addColorStop(1, "rgba(4, 9, 16, 0.88)");
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, W, H);

      ctx.strokeStyle = isExact ? "rgba(94, 234, 212, 0.8)" : "rgba(125, 211, 252, 0.45)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, scopeR, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Crosshair lines (color-coded by sighting precision)
    const reticleColor = isExact
      ? "#5eead4"
      : inRange
        ? "#fbbf24"
        : "rgba(94, 234, 212, 0.85)";
    ctx.strokeStyle = reticleColor;
    ctx.lineWidth = isExact ? 2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - 40, cy);
    ctx.lineTo(cx - 10, cy);
    ctx.moveTo(cx + 10, cy);
    ctx.lineTo(cx + 40, cy);
    ctx.moveTo(cx, cy - 40);
    ctx.lineTo(cx, cy - 10);
    ctx.moveTo(cx, cy + 10);
    ctx.lineTo(cx, cy + 40);
    ctx.stroke();

    // Precision alignment ring when sighting a target
    if (inRange) {
      ctx.strokeStyle = reticleColor;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 18, 0, Math.PI * 2);
      ctx.stroke();

      ctx.font = "bold 11px Consolas, monospace";
      ctx.fillStyle = reticleColor;
      ctx.textAlign = "center";
      ctx.fillText(
        `${nearest.name.toUpperCase()} • ${isExact ? "EXACT LOCK" : "ALIGNING"}`,
        cx,
        cy + 56
      );
    }

    // Center dot
    ctx.fillStyle = reticleColor;
    ctx.beginPath();
    ctx.arc(cx, cy, isExact ? 3.5 : 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawTutorialBanner() {
    if (sector !== 1 || gameState !== STATE.PLAYING) return;
    const doneCount = targets.filter((t) => t.surveyed).length;
    let msg = "";
    if (doneCount === 0) {
      msg = "TUTORIAL 1/3 — Rotate scope (Mouse / WASD) to sight West Glacier Anchor, align laser, then Click / Space.";
    } else if (doneCount === 1) {
      msg = "TUTORIAL 2/3 — Great! Now sight & lock East Glacier Anchor to build the laser viaduct across the chasm.";
    } else {
      msg = "TUTORIAL 3/3 — Laser viaduct constructed! Sector complete.";
    }

    ctx.save();
    ctx.fillStyle = "rgba(11, 20, 32, 0.82)";
    ctx.strokeStyle = "rgba(94, 234, 212, 0.45)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(W / 2 - 360, 72, 720, 34, 8);
    ctx.fill();
    ctx.stroke();

    ctx.font = "600 13px Segoe UI, sans-serif";
    ctx.fillStyle = "#e0f2fe";
    ctx.textAlign = "center";
    ctx.fillText(msg, W / 2, 94);
    ctx.restore();
  }

  function render(timeSec) {
    ctx.clearRect(0, 0, W, H);

    ctx.save();
    // Apply camera zoom centered on aim
    ctx.translate(W / 2, H / 2);
    ctx.scale(aim.zoom, aim.zoom);
    ctx.translate(-aim.x, -aim.y);

    drawFjordScene(timeSec);

    // Particles
    for (const p of particles) {
      ctx.fillStyle = p.color;
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Floating feedback text
    ctx.font = "bold 14px Consolas, monospace";
    ctx.textAlign = "center";
    for (const ft of floatingTexts) {
      ctx.fillStyle = ft.color;
      ctx.globalAlpha = Math.min(1, ft.life);
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.globalAlpha = 1;

    ctx.restore();

    if (gameState === STATE.PLAYING) {
      drawReticle();
      drawTutorialBanner();

      // Temperature cycle indicator
      const isExpanding = glacierShift >= 0;
      const tempC = (-6 + Math.sin(tempTime * 0.45) * 8).toFixed(1);
      ctx.save();
      ctx.font = "bold 12px Consolas, monospace";
      ctx.fillStyle = isExpanding ? "#fbbf24" : "#7dd3fc";
      ctx.textAlign = "right";
      ctx.fillText(
        `THERMAL CYCLE: ${isExpanding ? "EXPANSION" : "CONTRACTION"} (${tempC}°C)`,
        W - 18,
        H - 18
      );
      ctx.restore();
    }
  }

  function gameLoop(timestamp) {
    const dt = Math.min(0.05, (timestamp - lastTime) / 1000 || 0);
    lastTime = timestamp;

    update(dt);
    render(timestamp / 1000);

    requestAnimationFrame(gameLoop);
  }

  // Start the functional game loop
  requestAnimationFrame(gameLoop);
})();
