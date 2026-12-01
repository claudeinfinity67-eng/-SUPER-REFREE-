(() => {
  "use strict";

  const canvas = document.querySelector("#rink");
  const gl = canvas.getContext("webgl", { alpha: false, antialias: true, powerPreference: "high-performance" });
  const frame = document.querySelector("#rink-frame");
  const ui = {
    homeScore: document.querySelector("#home-score"),
    awayScore: document.querySelector("#away-score"),
    clock: document.querySelector("#game-clock"),
    period: document.querySelector("#period-label"),
    clockState: document.querySelector("#clock-state"),
    liveLabel: document.querySelector("#live-label"),
    incidentCard: document.querySelector("#incident-card"),
    incidentTitle: document.querySelector("#incident-title"),
    incidentCopy: document.querySelector("#incident-copy"),
    incidentCount: document.querySelector("#incident-count"),
    incidentIcon: document.querySelector("#incident-icon"),
    toast: document.querySelector("#toast"),
    callout: document.querySelector("#callout"),
    accuracy: document.querySelector("#accuracy-value"),
    accuracyBar: document.querySelector("#accuracy-bar"),
    refPosition: document.querySelector("#ref-position"),
    level: document.querySelector("#career-level"),
    xp: document.querySelector("#career-xp"),
    progress: document.querySelector("#xp-progress"),
    nextLevel: document.querySelector("#next-level"),
    uniform: document.querySelector("#uniform-color"),
    settings: document.querySelector("#settings-dialog"),
    periodDialog: document.querySelector("#period-dialog"),
    whistleDialog: document.querySelector("#whistle-dialog"),
    whistleContext: document.querySelector("#whistle-context"),
    resultTitle: document.querySelector("#result-title"),
    resultEyebrow: document.querySelector("#result-eyebrow"),
    resultCopy: document.querySelector("#result-copy"),
    resultStats: document.querySelector("#result-stats"),
  };
  const WORLD = { width: 1400, height: 720, left: 80, right: 1320, top: 55, bottom: 665, centerX: 700, centerY: 360 };
  const RINK = { left: 102, right: 1298, top: 78, bottom: 642, blueLeft: 450, blueRight: 950, goalLeft: 145, goalRight: 1255 };
  const defaults = { up: "w", down: "s", left: "a", right: "d", whistle: " " };
  const stored = readStore();
  const state = {
    players: [],
    puck: { x: 700, y: 360, vx: 0, vy: 0, carrier: null, passTarget: null, lastTouch: null, fromX: 700, fromY: 360, shot: false },
    refs: [],
    userRef: null,
    camera: { x: 700, y: 360, yaw: Math.PI / 2, distanceOffset: 0 },
    score: [0, 0],
    period: 1,
    attackToRight: true,
    remaining: 1200,
    gameSecondsPerRealSecond: 30,
    running: true,
    pending: null,
    penalty: null,
    decisions: 0,
    correct: 0,
    points: 0,
    incidents: 0,
    crowdCheerUntil: 0,
    career: stored.career,
    uniform: stored.uniform,
    bindings: stored.bindings,
    pressed: new Set(),
    touch: { x: 0, y: 0, active: false, pointer: null },
    facingX: 1,
    facingZ: 0,
    lastFrame: 0,
    lastIncidentAt: -100,
    toastTimer: 0,
    gameOver: false,
  };
  const renderer = gl ? createRenderer(gl) : null;

  function readStore() {
    try {
      const saved = JSON.parse(localStorage.getItem("super-referee-save") || "{}");
      return {
        career: { xp: Math.max(0, Number(saved.career?.xp) || 0), matches: Math.max(0, Number(saved.career?.matches) || 0), correct: Math.max(0, Number(saved.career?.correct) || 0) },
        uniform: typeof saved.uniform === "string" ? saved.uniform : "#f4f4f0",
        bindings: { ...defaults, ...(saved.bindings && typeof saved.bindings === "object" ? saved.bindings : {}) },
      };
    } catch (error) {
      console.warn("La sauvegarde locale n'a pas pu être lue.", error);
      return { career: { xp: 0, matches: 0, correct: 0 }, uniform: "#f4f4f0", bindings: { ...defaults } };
    }

  }

  function formatClock(seconds) {
    return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
  }

  function save() {
    try {
      localStorage.setItem("super-referee-save", JSON.stringify({
        career: state.career,
        uniform: state.uniform,
        bindings: state.bindings,
      }));
    } catch (error) {
      console.warn("La progression ne peut pas être enregistrée sur cet appareil.", error);
      toast("Sauvegarde indisponible sur cet appareil");
    }
  }

  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const approachAngle = (current, target, maxStep) => {
    const difference = Math.atan2(Math.sin(target - current), Math.cos(target - current));
    return current + clamp(difference, -maxStep, maxStep);
  };
  function turnUserRef(amount) {
    state.userRef.yaw += amount;
    state.facingX = Math.sin(state.userRef.yaw);
    state.facingZ = Math.cos(state.userRef.yaw);
  }
  const random = (min, max) => min + Math.random() * (max - min);
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const attackDir = team => (team === 0) === state.attackToRight ? 1 : -1;
  const opponentGoalX = team => attackDir(team) > 0 ? RINK.goalRight : RINK.goalLeft;
  const cameraBaseDistance = () => canvas.width / canvas.height < 1 ? 28 : 32;
  const currentCameraDistance = () => Math.round(clamp(cameraBaseDistance() + state.camera.distanceOffset, 8, 60));
  function adjustCameraDistance(direction) {
    const baseDistance = cameraBaseDistance();
    const currentDistance = currentCameraDistance();
    const nextDistance = clamp(currentDistance + direction * 4, 8, 60);
    state.camera.distanceOffset = nextDistance - baseDistance;
    document.querySelector("#camera-distance").textContent = `${nextDistance} m`;
    toast(`Caméra ${direction < 0 ? "rapprochée" : "éloignée"} · ${nextDistance} m`);
  }

  function createPlayer(team, role, x, y, number, positionRole = role) {
    return { team, role, positionRole, x, y, vx: 0, vy: 0, yaw: Math.PI / 2, homeX: x, homeY: y, number, speed: role === "goalie" ? 65 : 104 + Math.random() * 18, radius: role === "goalie" ? 16 : 12, nextMove: 0, target: null };
  }

  function resetPlayers() {
    state.players = [];
    for (let team = 0; team < 2; team++) {
      const direction = attackDir(team);
      const coords = [
        [WORLD.centerX - 165 * direction, WORLD.centerY - 82, "defender"],
        [WORLD.centerX - 165 * direction, WORLD.centerY + 82, "defender"],
        [WORLD.centerX - 35 * direction, WORLD.centerY, "center"],
        [WORLD.centerX + 55 * direction, WORLD.centerY - 115, "winger"],
        [WORLD.centerX + 55 * direction, WORLD.centerY + 115, "winger"],
        [direction > 0 ? RINK.goalLeft + 30 : RINK.goalRight - 30, WORLD.centerY, "goalie"],
      ];
      coords.forEach(([x, y, positionRole], i) => {
        const player = createPlayer(team, i === 5 ? "goalie" : "skater", x, y, i + 1, positionRole);
        player.yaw = Math.atan2(direction, 0);
        state.players.push(player);
      });
    }
    state.refs = [
      { x: 700, y: 295, vx: 0, vy: 0, role: "user", radius: 13, speed: 142, yaw: Math.PI / 2 },
      { x: 700, y: 425, vx: 0, vy: 0, role: "assistant", radius: 12, speed: 115, target: null, think: 0, yaw: -Math.PI / 2 },
    ];
    state.userRef = state.refs[0];
    state.facingX = attackDir(0);
    state.facingZ = 0;
    state.userRef.yaw = Math.atan2(state.facingX, state.facingZ);
    state.camera.yaw = state.userRef.yaw;
    state.camera.x = state.userRef.x;
    state.camera.y = state.userRef.y;
    state.puck = { x: 700, y: 360, vx: 0, vy: 0, carrier: null, passTarget: null, lastTouch: null, fromX: 700, fromY: 360, shot: false };
    giveFaceoff(700, 360);
  }

  function giveFaceoff(x, y) {
    state.puck.x = x; state.puck.y = y; state.puck.vx = 0; state.puck.vy = 0;
    state.puck.carrier = null; state.puck.passTarget = null; state.puck.shot = false; state.puck.fromX = x; state.puck.fromY = y;
    const nearest = state.players.filter(p => p.role === "skater").sort((a, b) => Math.abs(a.x - x) + Math.abs(a.y - y) - (Math.abs(b.x - x) + Math.abs(b.y - y)));
    if (nearest.length >= 2) {
      nearest[0].x = x - 24; nearest[0].y = y;
      nearest[1].x = x + 24; nearest[1].y = y;
    }
  }

  function updateScoreboard() {
    ui.homeScore.textContent = state.score[0];
    ui.awayScore.textContent = state.score[1];
    ui.clock.textContent = `${String(Math.floor(state.remaining / 60)).padStart(2, "0")}:${String(Math.floor(state.remaining % 60)).padStart(2, "0")}`;
    ui.period.textContent = `${state.period}${state.period === 1 ? "re" : "e"} PÉRIODE`;
    ui.clockState.textContent = state.pending ? "DÉCISION REQUISE" : state.penalty ? `PÉNALITÉ · ${state.penalty.team === 0 ? "DOM." : "VIS."} ${formatClock(state.penalty.remaining)}` : state.running ? "MATCH EN DIRECT" : state.gameOver ? "MATCH TERMINÉ" : "MATCH EN PAUSE";
    ui.liveLabel.textContent = state.pending ? "DÉCISION À PRENDRE" : state.running ? "MATCH EN DIRECT" : state.gameOver ? "MATCH TERMINÉ" : "MATCH EN PAUSE";
    ui.accuracy.textContent = state.decisions ? `${Math.round(state.correct / state.decisions * 100)}%` : "—";
    ui.accuracyBar.style.width = `${state.decisions ? state.correct / state.decisions * 100 : 0}%`;
    const level = Math.floor(state.career.xp / 100) + 1;
    const inLevel = state.career.xp % 100;
    ui.level.textContent = `Niveau ${level}`;
    ui.xp.textContent = `${state.career.xp} XP`;
    ui.progress.style.width = `${inLevel}%`;
    ui.nextLevel.textContent = `Encore ${100 - inLevel} XP pour le niveau suivant`;
    const side = state.userRef.x < 450 ? "Zone défensive" : state.userRef.x > 950 ? "Zone offensive" : "Zone neutre";
    ui.refPosition.textContent = side;
  }

  function resize() {
    const rect = frame.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;
    document.querySelector("#camera-distance").textContent = `${currentCameraDistance()} m`;
    if (gl) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      if (renderer) renderer.resize(canvas.width, canvas.height);
    }
  }

  function movePlayerToward(player, x, y, dt, speed = player.speed) {
    const dx = x - player.x, dy = y - player.y;
    const len = Math.hypot(dx, dy);
    const velocity = len > 0.5 ? Math.min(speed, len * 1.8) : 0;
    const response = 1 - Math.exp(-7.5 * dt);
    player.vx += (len ? dx / len * velocity : -player.vx) * response;
    player.vy += (len ? dy / len * velocity : -player.vy) * response;
    player.x += player.vx * dt;
    player.y += player.vy * dt;
    if (Math.hypot(player.vx, player.vy) > 3) {
      player.yaw = approachAngle(player.yaw, Math.atan2(player.vx, player.vy), dt * 8);
    }
    player.x = clamp(player.x, RINK.left + 18, RINK.right - 18);
    player.y = clamp(player.y, RINK.top + 18, RINK.bottom - 18);
  }

  function activeSkaters(team) {
    return state.players.filter(p => p.team === team && p.role === "skater"
      && !(state.penalty && p.team === state.penalty.team && p.number === 5));
  }

  function forwards(team) {
    return activeSkaters(team).filter(p => p.positionRole !== "defender");
  }

  function closestSkater(team, target) {
    return activeSkaters(team).sort((a, b) => distance(a, target) - distance(b, target))[0] || null;
  }

  function closestForward(team, target) {
    return forwards(team).sort((a, b) => distance(a, target) - distance(b, target))[0] || null;
  }

  function defensivePosition(player, threat) {
    const dir = attackDir(player.team);
    const threatProgress = (threat.x - WORLD.centerX) * dir;
    const lineX = WORLD.centerX - dir * 165
      + dir * clamp(threatProgress * 0.22, -45, 115);
    const lane = player.number === 1 ? -1 : 1;
    const laneY = WORLD.centerY + lane * 82
      + clamp((threat.y - WORLD.centerY) * 0.14, -32, 32);
    return {
      x: clamp(lineX, RINK.left + 75, RINK.right - 75),
      y: clamp(laneY, RINK.top + 45, RINK.bottom - 45),
    };
  }

  function distanceToSegment(point, start, end) {
    const dx = end.x - start.x, dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    const t = lengthSquared ? clamp(((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared, 0, 1) : 0;
    return Math.hypot(point.x - (start.x + dx * t), point.y - (start.y + dy * t));
  }

  function findOpenPassTarget(player) {
    const dir = attackDir(player.team);
    const defenders = activeSkaters(1 - player.team);
    return forwards(player.team)
      .filter(mate => mate !== player && distance(player, mate) > 65 && distance(player, mate) < 390
        && (mate.x - player.x) * dir > -45)
      .map(mate => {
        const lanePressure = defenders.reduce((pressure, defender) =>
          Math.min(pressure, distanceToSegment(defender, player, mate)), Infinity);
        const receiverPressure = defenders.reduce((pressure, defender) =>
          Math.min(pressure, distance(defender, mate)), Infinity);
        const forwardGain = (mate.x - player.x) * dir;
        const score = Math.min(receiverPressure, 120) * 0.8
          + Math.min(lanePressure, 100) * 0.65
          + forwardGain * 0.35
          - distance(player, mate) * 0.22;
        return { mate, score, lanePressure };
      })
      .filter(candidate => candidate.lanePressure > 18)
      .sort((a, b) => b.score - a.score)[0]?.mate || null;
  }

  function playerAI(dt, now) {
    const puck = state.puck;
    const eligible = [0, 1].flatMap(team => activeSkaters(team));
    const loosePuckChasers = [0, 1].map(team => closestForward(team, puck));
    state.players.forEach(p => {
      p.previousX = p.x;
      const dir = attackDir(p.team);
      if (state.penalty && p.team === state.penalty.team && p.role === "skater" && p.number === 5) {
        p.vx = 0; p.vy = 0;
        return;
      }
      if (p.role === "goalie") {
        const x = dir > 0 ? 175 : 1225;
        movePlayerToward(p, x, clamp(puck.y, 290, 430), dt, p.speed);
        return;
      }
      let tx, ty;
      const carrier = puck.carrier;
      if (p.positionRole === "defender") {
        if (carrier === p && now > p.nextMove) {
          const passTarget = findOpenPassTarget(p);
          if (!pass(p, passTarget, now)) p.nextMove = now + 0.6;
        }
        const threat = carrier && carrier.team !== p.team ? carrier : puck;
        const position = defensivePosition(p, threat);
        tx = position.x;
        ty = position.y;
      } else if (!carrier) {
        if (p === loosePuckChasers[p.team]) {
          tx = puck.x; ty = puck.y;
        } else if (puck.passTarget === p) {
          tx = clamp(puck.x + puck.vx * 0.22, RINK.left + 30, RINK.right - 30);
          ty = clamp(puck.y + puck.vy * 0.22, RINK.top + 30, RINK.bottom - 30);
        } else {
          const slot = p.positionRole === "center" ? 0 : p.number;
          tx = clamp(puck.x + dir * (65 + slot * 28), RINK.left + 45, RINK.right - 45);
          ty = clamp(puck.y + (p.number % 2 ? -1 : 1) * (92 + slot * 12), RINK.top + 42, RINK.bottom - 42);
        }
      } else if (carrier === p) {
        const goalX = opponentGoalX(p.team);
        const distToGoal = Math.abs(goalX - p.x);
        const nearestDefender = closestSkater(1 - p.team, p);
        const pressured = nearestDefender && distance(nearestDefender, p) < 82;
        const inOwnHalf = (p.x - WORLD.centerX) * dir < 0;
        if (now > p.nextMove) {
          const passTarget = findOpenPassTarget(p);
          const inScoringRange = distToGoal < 350 && Math.abs(p.y - WORLD.centerY) < 185;
          let released = false;
          if (passTarget && ((pressured && Math.random() < 0.76) || (!inScoringRange && Math.random() < 0.12))) {
            released = pass(p, passTarget, now);
          } else if (inScoringRange && (!pressured || distToGoal < 210) && Math.random() < 0.42) {
            shoot(p, false);
            released = true;
          } else if (inOwnHalf && pressured && passTarget) {
            released = pass(p, passTarget, now);
          }
          if (!released) p.nextMove = now + random(0.45, 0.8);
        }
        tx = clamp(p.x + dir * 155, RINK.left + 35, RINK.right - 35);
        ty = clamp(p.y + (WORLD.centerY - p.y) * .35, RINK.top + 48, RINK.bottom - 48);
      } else if (p.team === carrier.team) {
        const slot = p.positionRole === "center" ? 0 : p.number;
        tx = clamp(carrier.x + dir * (88 + slot * 24), RINK.left + 40, RINK.right - 40);
        ty = clamp(carrier.y + (p.number % 2 ? -1 : 1) * (88 + slot * 12), RINK.top + 42, RINK.bottom - 42);
      } else {
        const primaryDefender = closestForward(p.team, carrier);
        if (p === primaryDefender && distance(p, carrier) < 220) {
          tx = carrier.x; ty = carrier.y;
        } else {
          const slot = p.positionRole === "center" ? 0 : p.number;
          tx = clamp(carrier.x - dir * (95 + slot * 20), RINK.left + 50, RINK.right - 50);
          ty = clamp(carrier.y + (p.number % 2 ? -1 : 1) * (92 + slot * 15), RINK.top + 35, RINK.bottom - 35);
        }
      }
      movePlayerToward(p, tx, ty, dt);
    });

    const currentCarrier = puck.carrier;
    if (currentCarrier && currentCarrier.role === "skater") {
      puck.x = currentCarrier.x + attackDir(currentCarrier.team) * 13;
      puck.y = currentCarrier.y + 5;
      checkRinkEvents();
    }

    if (!puck.carrier) {
      const puckSpeed = Math.hypot(puck.vx, puck.vy);
      const nearbySkaters = eligible
        .filter(player => distance(player, puck) < player.radius + 10)
        .sort((a, b) => distance(a, puck) - distance(b, puck));
      const receiver = nearbySkaters.includes(puck.passTarget)
        ? puck.passTarget
        : nearbySkaters.find(player => player.positionRole !== "defender") || nearbySkaters[0];
      if (receiver && (puck.passTarget || puckSpeed < 90)) {
        puck.carrier = receiver;
        puck.passTarget = null;
        puck.lastTouch = receiver.team;
        puck.vx = 0; puck.vy = 0;
        puck.shot = false;
      }
    }

    if (puck.vx || puck.vy) {
      puck.x += puck.vx * dt;
      puck.y += puck.vy * dt;
      const drag = Math.pow(.987, dt * 60);
      puck.vx *= drag; puck.vy *= drag;
      if (puck.y < RINK.top + 8 || puck.y > RINK.bottom - 8) { puck.vy *= -.8; puck.y = clamp(puck.y, RINK.top + 8, RINK.bottom - 8); }
      checkRinkEvents();
    }

    const assist = state.refs[1];
    assist.think -= dt;
    if (assist.think <= 0) {
      assist.think = .6;
      assist.target = { x: clamp(puck.x - 25, RINK.left + 45, RINK.right - 45), y: clamp(puck.y + (puck.y < WORLD.centerY ? 75 : -75), RINK.top + 35, RINK.bottom - 35) };
    }
    movePlayerToward(assist, assist.target.x, assist.target.y, dt, assist.speed);
  }

  function pass(player, target = findOpenPassTarget(player), now = performance.now() / 1000) {
    if (!target) return false;
    const leadTime = clamp(distance(player, target) / 360, 0.18, 0.55);
    const targetX = clamp(target.x + target.vx * leadTime, RINK.left + 25, RINK.right - 25);
    const targetY = clamp(target.y + target.vy * leadTime, RINK.top + 25, RINK.bottom - 25);
    const dx = targetX - player.x, dy = targetY - player.y, len = Math.hypot(dx, dy) || 1;
    const passSpeed = clamp(len * 0.8, 75, 320);
    state.puck.carrier = null;
    state.puck.passTarget = target;
    state.puck.lastTouch = player.team;
    state.puck.vx = dx / len * passSpeed;
    state.puck.vy = dy / len * passSpeed;
    state.puck.fromX = player.x; state.puck.fromY = player.y;
    state.puck.shot = false;
    player.nextMove = now + random(1.5, 2.4);
    return true;
  }

  function shoot(player, userShot) {
    const targetX = opponentGoalX(player.team);
    const goalie = state.players.find(p => p.team !== player.team && p.role === "goalie");
    const targetY = goalie ? goalie.y + random(-39, 39) : WORLD.centerY;
    const dx = targetX - player.x, dy = targetY - player.y, len = Math.hypot(dx, dy) || 1;
    state.puck.carrier = null;
    state.puck.passTarget = null;
    state.puck.lastTouch = player.team;
    state.puck.vx = dx / len * (userShot ? 530 : 425);
    state.puck.vy = dy / len * (userShot ? 530 : 425);
    state.puck.fromX = player.x; state.puck.fromY = player.y;
    state.puck.shot = true;
    player.nextMove = performance.now() / 1000 + random(1.6, 3.2);
  }

  function checkRinkEvents() {
    const puck = state.puck;
    if (state.pending) return;
    const carrier = puck.carrier;
    if (puck.shot && puck.carrier === null) {
      const goalie = state.players.find(p => p.team !== puck.lastTouch && p.role === "goalie");
      if (goalie && distance(goalie, puck) < goalie.radius + 6) {
        raiseIncident("save", "Arrêt du gardien", "Le gardien semble avoir bloqué le tir. Décide si le but est refusé.");
        return;
      }
    }
    if (puck.x > RINK.goalRight + 5 || puck.x < RINK.goalLeft - 5) {
      if (Math.abs(puck.y - WORLD.centerY) < 49 && puck.shot) {
        raiseIncident("goal", "But à confirmer", "Le palet vient de franchir la ligne de but. Valide ou refuse le but.");
      } else if (puck.shot && puck.lastTouch !== null) {
        const direction = attackDir(puck.lastTouch);
        const startOnOwnHalf = direction > 0 ? puck.fromX < WORLD.centerX : puck.fromX > WORLD.centerX;
        const beyondOpponentGoal = direction > 0 ? puck.x > RINK.goalRight : puck.x < RINK.goalLeft;
        if (startOnOwnHalf && beyondOpponentGoal) raiseIncident("icing", "Dégagement interdit ?", "Le palet a traversé la patinoire sans être touché.");
        else restartAtEnd();
      } else restartAtEnd();
      return;
    }
    for (const player of state.players) {
      if (player.role !== "skater" || player === carrier || player.team !== puck.lastTouch) continue;
      const crossedBeforePuck = attackDir(player.team) > 0
        ? player.previousX <= RINK.blueRight && player.x > RINK.blueRight && puck.x < RINK.blueRight
        : player.previousX >= RINK.blueLeft && player.x < RINK.blueLeft && puck.x > RINK.blueLeft;
      if (crossedBeforePuck) {
        raiseIncident("offside", "Hors-jeu ?", "Un attaquant a franchi la ligne bleue avant le palet.");
        break;
      }
    }
  }

  function restartAtEnd() {
    const zoneX = state.puck.x < WORLD.centerX ? 320 : 1080;
    giveFaceoff(zoneX, WORLD.centerY + random(-70, 70));
  }

  function raiseIncident(type, title, copy, team = null) {
    const now = performance.now() / 1000;
    if (state.pending || now - state.lastIncidentAt < 7) return;
    state.lastIncidentAt = now;
    if (type === "goal") state.crowdCheerUntil = now + 8;
    state.incidents++;
    state.pending = { type, title, copy, team, started: now, duration: 6 };
    ui.incidentCard.hidden = false;
    ui.incidentTitle.textContent = title;
    ui.incidentCopy.textContent = copy;
    ui.incidentIcon.textContent = type === "offside" ? "⇥" : type === "icing" ? "➤" : type === "penalty" ? "✦" : "✓";
    ui.callout.innerHTML = `<span class="callout-icon">!</span><p><strong>${escapeHTML(title)}</strong><br>${escapeHTML(copy)}</p>`;
    updateScoreboard();
    toast(type === "goal" ? "Palet dans le filet — décision !" : "Situation à arbitrer !");
  }

  function escapeHTML(text) { return text.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]); }

  const actions = {
    offside: { label: "Hors-jeu", matches: ["offside"] },
    icing: { label: "Dégagement interdit", matches: ["icing"] },
    penalty: { label: "Faute / pénalité", matches: ["penalty"] },
    goal: { label: "But validé", matches: ["goal"] },
    "no-goal": { label: "But refusé", matches: ["save"] },
    "play-on": { label: "Laisser jouer", matches: [] },
  };

  function makeCall(action) {
    const pending = state.pending;
    const decision = actions[action];
    if (!decision) return;
    if (ui.whistleDialog?.open) ui.whistleDialog.close();
    if (!pending && action === "play-on") {
      toast("Pas d'infraction, le jeu continue.");
      return;
    }
    state.decisions++;
    const correct = pending ? decision.matches.includes(pending.type) : decision.matches.length === 0;
    if (correct) {
      state.correct++;
      state.points += pending ? 15 : 2;
      state.career.xp += pending ? 15 : 2;
      if (pending?.type === "goal") {
        const team = state.puck.lastTouch === 0 ? 0 : 1;
        state.score[team]++;
        toast(`BUT ${team === 0 ? "DOMICILE" : "VISITEURS"} ! +15 XP`);
        giveFaceoff(WORLD.centerX, WORLD.centerY);
      } else if (pending) {
        if (pending.type === "penalty" && pending.team !== null) {
          state.penalty = { team: pending.team, remaining: 120 };
        }
        toast(`Bonne décision : ${decision.label} · +15 XP`);
        restartForIncident(pending.type);
      } else {
        toast("Bonne lecture du jeu · +2 XP");
      }
      ui.callout.innerHTML = `<span class="callout-icon">✓</span><p><strong>${pending ? "Bonne décision !" : "Jeu laissé en cours."}</strong><br>${pending ? `${escapeHTML(decision.label)} — les joueurs reprennent le jeu.` : "Pas d'infraction, le jeu continue."}</p>`;
    } else {
      state.points = Math.max(0, state.points - 5);
      toast(pending ? `Erreur de jugement : ${pending.type === "goal" ? "but à confirmer" : pending.type}` : "Mauvais coup de sifflet · −5 points");
      const correctDecision = pending ? ({ goal: "valider le but", save: "refuser le but", offside: "hors-jeu", icing: "dégagement interdit", penalty: "pénalité" }[pending.type] || "laisser jouer") : "";
      ui.callout.innerHTML = `<span class="callout-icon">!</span><p><strong>Décision incorrecte.</strong><br>${pending ? `La bonne décision était : ${correctDecision}.` : "Aucune infraction à signaler."}</p>`;
      if (pending) restartForIncident(pending.type);
    }
    state.pending = null;
    ui.incidentCard.hidden = true;
    save();
    updateScoreboard();
  }

  function expireIncident() {
    if (!state.pending) return;
    const pending = state.pending;
    state.decisions++;
    const missed = ({ offside: "hors-jeu", icing: "dégagement interdit", penalty: "pénalité", goal: "but à confirmer", save: "arrêt du gardien" })[pending.type];
    ui.callout.innerHTML = `<span class="callout-icon">⌛</span><p><strong>Temps écoulé.</strong><br>Situation manquée : ${escapeHTML(missed)}.</p>`;
    state.pending = null;
    ui.incidentCard.hidden = true;
    restartForIncident(pending.type);
    updateScoreboard();
  }

  function restartForIncident(type) {
    if (type === "icing" && state.puck.lastTouch !== null) {
      giveFaceoff(attackDir(state.puck.lastTouch) > 0 ? 320 : 1080, WORLD.centerY);
    } else if (type === "offside") {
      const offenseDirection = state.puck.lastTouch === null ? 1 : attackDir(state.puck.lastTouch);
      giveFaceoff(offenseDirection > 0 ? RINK.blueRight - 35 : RINK.blueLeft + 35, WORLD.centerY);
    } else {
      restartAtEnd();
    }
  }

  function tick(dt, now) {
    if (!state.running || state.gameOver) return;
    if (state.pending) {
      const left = Math.max(0, state.pending.duration - (now - state.pending.started));
      ui.incidentCount.textContent = left.toFixed(1);
      if (left <= 0) expireIncident();
      return;
    }
    state.remaining -= dt * state.gameSecondsPerRealSecond;
    if (state.penalty) {
      state.penalty.remaining -= dt * state.gameSecondsPerRealSecond;
      if (state.penalty.remaining <= 0) {
        state.penalty = null;
        toast("Fin de pénalité : équipes au complet");
      }
    }
    if (state.remaining <= 0) { state.remaining = 0; endPeriod(); return; }
    playerAI(dt, now);
    const side = Number(state.pressed.has(state.bindings.right)) - Number(state.pressed.has(state.bindings.left)) + state.touch.x;
    const forward = Number(state.pressed.has(state.bindings.up) || state.pressed.has("arrowup")) - Number(state.pressed.has(state.bindings.down) || state.pressed.has("arrowdown")) - state.touch.y;
    const turn = Number(state.pressed.has("arrowright")) - Number(state.pressed.has("arrowleft"));
    if (turn !== 0) turnUserRef(turn * dt * 2.8);
    const forwardX = state.facingX, forwardZ = state.facingZ;
    const moveX = forwardX * forward + forwardZ * side;
    const moveY = forwardZ * forward - forwardX * side;
    const length = Math.hypot(moveX, moveY);
    if (length > 0) {
      const dx = moveX / Math.max(1, length), dy = moveY / Math.max(1, length);
      state.userRef.vx = dx * state.userRef.speed;
      state.userRef.vy = dy * state.userRef.speed;
      if (forward >= 0) {
        state.facingX = dx;
        state.facingZ = dy;
        state.userRef.yaw = approachAngle(state.userRef.yaw, Math.atan2(dx, dy), dt * 2.2);
      }
      state.userRef.x = clamp(state.userRef.x + state.userRef.vx * dt, RINK.left + 24, RINK.right - 24);
      state.userRef.y = clamp(state.userRef.y + state.userRef.vy * dt, RINK.top + 24, RINK.bottom - 24);
    } else {
      state.userRef.vx *= .72; state.userRef.vy *= .72;
    }
    const cameraBlend = 1 - Math.exp(-7 * dt);
    state.camera.x += (state.userRef.x - state.camera.x) * cameraBlend;
    state.camera.y += (state.userRef.y - state.camera.y) * cameraBlend;
    state.camera.yaw = approachAngle(state.camera.yaw, state.userRef.yaw, dt * 7);
    updateScoreboard();
  }

  function endPeriod() {
    state.running = false;
    const final = state.period >= 3;
    if (final) {
      state.gameOver = true;
      state.career.matches++;
      state.career.correct += state.correct;
      state.career.xp += 30;
      save();
    }
    ui.resultEyebrow.textContent = final ? "FIN DU MATCH" : `FIN DE LA ${state.period}${state.period === 1 ? "re" : "e"} PÉRIODE`;
    ui.resultTitle.textContent = final ? "Coup de sifflet final !" : "Belle période !";
    ui.resultCopy.textContent = final
      ? `Match terminé : ${state.score[0]} — ${state.score[1]}. Tu as gagné ${state.points + 30} XP et ta carrière est sauvegardée.`
      : `Score actuel : ${state.score[0]} — ${state.score[1]}. Prépare-toi pour la période suivante.`;
    ui.resultStats.innerHTML = `<div><b>${state.decisions ? Math.round(state.correct / state.decisions * 100) : "—"}${state.decisions ? "%" : ""}</b><small>PRÉCISION</small></div><div><b>${state.correct}/${state.decisions}</b><small>BONNES DÉCISIONS</small></div><div><b>+${state.points + (final ? 30 : 0)}</b><small>XP DU MATCH</small></div>`;
    document.querySelector("#period-continue").textContent = final ? "Rejouer le match →" : "Période suivante →";
    ui.periodDialog.showModal();
    updateScoreboard();
  }

  function continueAfterPeriod() {
    ui.periodDialog.close();
    if (state.gameOver) {
      state.score = [0, 0]; state.period = 1; state.remaining = 1200;
      state.gameOver = false; state.decisions = 0; state.correct = 0; state.points = 0; state.incidents = 0; state.lastIncidentAt = -100;
      state.attackToRight = true;
      resetPlayers();
    } else {
      state.period++;
      state.remaining = 1200;
      state.attackToRight = !state.attackToRight;
      state.players.forEach(p => { p.x = WORLD.width - p.x; p.y = WORLD.height - p.y; p.homeX = p.x; p.homeY = p.y; });
      state.refs.forEach(r => { r.x = WORLD.width - r.x; r.y = WORLD.height - r.y; r.yaw += Math.PI; });
      state.facingX *= -1;
      state.facingZ *= -1;
      state.camera.x = state.userRef.x; state.camera.y = state.userRef.y;
      giveFaceoff(WORLD.centerX, WORLD.centerY);
    }
    state.running = true;
    updateScoreboard();
  }

  function togglePause() {
    if (state.gameOver || state.pending) return;
    state.running = !state.running;
    document.querySelector("#pause-button").innerHTML = state.running ? "<span>Ⅱ</span> Pause" : "<span>▶</span> Reprendre";
    updateScoreboard();
  }

  function toast(message) {
    ui.toast.textContent = message;
    ui.toast.classList.add("show");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => ui.toast.classList.remove("show"), 1800);
  }

  function createRenderer(context) {
    const vertexSource = `
      attribute vec3 aPosition;
      attribute vec3 aNormal;
      uniform mat4 uViewProjection;
      uniform mat4 uModel;
      uniform float uSkating;
      uniform float uSkatePhase;
      varying float vLight;
      void main() {
        vec3 position = aPosition;
        vec3 animatedNormal = aNormal;
        float side = sign(aPosition.x);
        float sideWeight = smoothstep(0.035, 0.12, abs(aPosition.x));
        float stridePhase = uSkatePhase + side * 3.14159265;
        float push = max(sin(stridePhase), 0.0);
        float recovery = max(-sin(stridePhase), 0.0);

        float legWeight = (1.0 - smoothstep(0.55, 0.78, aPosition.y)) * sideWeight * uSkating;
        float hipAngle = push * 0.32 - recovery * 0.12;
        vec3 hipOffset = position - vec3(0.0, 0.62, 0.0);
        vec3 hipPose = vec3(
          position.x + side * (push * 0.09 - recovery * 0.025),
          0.62 + hipOffset.y * cos(hipAngle) - hipOffset.z * sin(hipAngle),
          hipOffset.y * sin(hipAngle) + hipOffset.z * cos(hipAngle)
        );
        position = mix(position, hipPose, legWeight);

        float kneeWeight = (1.0 - smoothstep(0.28, 0.43, aPosition.y)) * sideWeight * uSkating;
        float kneeAngle = push * 0.08 - recovery * 0.48;
        vec3 kneeOffset = position - vec3(0.0, 0.34, 0.0);
        vec3 kneePose = vec3(
          position.x,
          0.34 + kneeOffset.y * cos(kneeAngle) - kneeOffset.z * sin(kneeAngle),
          kneeOffset.y * sin(kneeAngle) + kneeOffset.z * cos(kneeAngle)
        );
        position = mix(position, kneePose, kneeWeight);
        position.z -= push * 0.045 * legWeight;

        float torsoWeight = smoothstep(0.62, 0.82, aPosition.y)
          * (1.0 - smoothstep(1.48, 1.68, aPosition.y))
          * (1.0 - smoothstep(0.2, 0.34, abs(aPosition.x)))
          * uSkating;
        float leanAngle = 0.08 * uSkating;
        vec3 torsoOffset = position - vec3(0.0, 0.72, 0.0);
        vec3 torsoPose = vec3(
          position.x,
          0.72 + torsoOffset.y * cos(leanAngle) - torsoOffset.z * sin(leanAngle),
          torsoOffset.y * sin(leanAngle) + torsoOffset.z * cos(leanAngle)
        );
        position = mix(position, torsoPose, torsoWeight);
        position.x += sin(uSkatePhase) * 0.018 * uSkating * smoothstep(0.62, 0.82, aPosition.y);
        float normalAngle = hipAngle * legWeight + kneeAngle * kneeWeight + leanAngle * torsoWeight;
        float normalY = animatedNormal.y * cos(normalAngle) - animatedNormal.z * sin(normalAngle);
        animatedNormal.z = animatedNormal.y * sin(normalAngle) + animatedNormal.z * cos(normalAngle);
        animatedNormal.y = normalY;

        vec3 normal = normalize(mat3(uModel) * animatedNormal);
        vLight = 0.4 + 0.6 * max(dot(normal, normalize(vec3(-0.45, 0.82, 0.36))), 0.0);
        gl_Position = uViewProjection * uModel * vec4(position, 1.0);
      }
    `;
    const fragmentSource = `
      precision mediump float;
      uniform vec3 uColor;
      varying float vLight;
      void main() {
        gl_FragColor = vec4(uColor * vLight, 1.0);
      }
    `;
    const program = linkProgram(context, vertexSource, fragmentSource);
    const crowdProgram = linkProgram(context, `
      attribute vec3 aPosition;
      attribute vec3 aNormal;
      attribute vec3 aColor;
      attribute vec3 aPivot;
      attribute vec4 aMotion;
      uniform mat4 uViewProjection;
      uniform mat4 uModel;
      uniform float uCrowdTime;
      uniform float uCrowdCheer;
      varying float vLight;
      varying vec3 vColor;
      void main() {
        vec3 position = aPosition;
        float phase = aMotion.x;
        float part = aMotion.y;
        float gesture = aMotion.z;
        float yaw = aMotion.w;
        float cycle = uCrowdTime * (0.65 + fract(phase * 0.137) * 0.5) + phase;

        if (part > 1.5 && part < 3.5) {
          float isLeft = 1.0 - step(2.5, part);
          float angle = -0.22 + sin(cycle * 0.7 + isLeft) * 0.06;
          float clap = step(1.5, gesture) * (1.0 - step(2.5, gesture));
          float waveLeft = step(2.5, gesture) * (1.0 - step(3.5, gesture)) * isLeft;
          float waveRight = step(3.5, gesture) * (1.0 - step(4.5, gesture)) * (1.0 - isLeft);
          float waveBoth = step(4.5, gesture);
          float eventWave = uCrowdCheer * step(0.76, fract(phase * 0.15915494));
          float eventHand = step(0.5, fract(phase * 0.61803399));
          float waving = max(waveLeft + waveRight + waveBoth, eventWave * mix(1.0 - isLeft, isLeft, eventHand));
          angle = mix(angle, -0.95 + sin(cycle * 5.0) * 0.12, clap);
          angle = mix(angle, 2.72 + sin(cycle * 2.2) * 0.18, clamp(waving, 0.0, 1.0));

          vec3 axis = vec3(cos(yaw), 0.0, -sin(yaw));
          vec3 offset = position - aPivot;
          position = aPivot + offset * cos(angle) + cross(axis, offset) * sin(angle)
            + axis * dot(axis, offset) * (1.0 - cos(angle));
        } else if (part > 0.5 && part < 1.5) {
          position.y += sin(cycle * 0.8) * 0.006;
        } else if (part < 0.5) {
          position.y += sin(cycle * 0.8) * 0.01;
          position.x += sin(cycle * 0.55) * 0.005;
        }

        vec3 normal = normalize(mat3(uModel) * aNormal);
        vLight = 0.42 + 0.58 * max(dot(normal, normalize(vec3(-0.45, 0.82, 0.36))), 0.0);
        vColor = aColor;
        gl_Position = uViewProjection * uModel * vec4(position, 1.0);
      }
    `, `
      precision mediump float;
      varying float vLight;
      varying vec3 vColor;
      void main() {
        gl_FragColor = vec4(vColor * vLight, 1.0);
      }
    `);
    const crowdLoc = {
      position: context.getAttribLocation(crowdProgram, "aPosition"),
      normal: context.getAttribLocation(crowdProgram, "aNormal"),
      color: context.getAttribLocation(crowdProgram, "aColor"),
      pivot: context.getAttribLocation(crowdProgram, "aPivot"),
      motion: context.getAttribLocation(crowdProgram, "aMotion"),
      viewProjection: context.getUniformLocation(crowdProgram, "uViewProjection"),
      model: context.getUniformLocation(crowdProgram, "uModel"),
      time: context.getUniformLocation(crowdProgram, "uCrowdTime"),
      cheer: context.getUniformLocation(crowdProgram, "uCrowdCheer"),
    };
    const loc = {
      position: context.getAttribLocation(program, "aPosition"),
      normal: context.getAttribLocation(program, "aNormal"),
      viewProjection: context.getUniformLocation(program, "uViewProjection"),
      model: context.getUniformLocation(program, "uModel"),
      color: context.getUniformLocation(program, "uColor"),
      skating: context.getUniformLocation(program, "uSkating"),
      skatePhase: context.getUniformLocation(program, "uSkatePhase"),
    };
    const meshes = {
      box: uploadGeometry(context, makeBox()),
      sphere: uploadGeometry(context, makeSphere()),
      cylinder: uploadGeometry(context, makeCylinder(false)),
      ring: uploadGeometry(context, makeRing()),
    };
    const viewProjection = new Float32Array(16);
    context.enable(context.DEPTH_TEST);
    context.depthFunc(context.LEQUAL);
    context.disable(context.CULL_FACE);

    function resize(width, height) { context.viewport(0, 0, width, height); }

    function modelMatrix(x, y, z, sx, sy, sz, yaw = 0) {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      return new Float32Array([
        c*sx, 0, -s*sx, 0,
        0, sy, 0, 0,
        s*sz, 0, c*sz, 0,
        x, y, z, 1,
      ]);
    }

    function draw(mesh, x, y, z, sx, sy, sz, color, yaw = 0, customMatrix = null) {
      const model = customMatrix || modelMatrix(x, y, z, sx, sy, sz, yaw);
      context.bindBuffer(context.ARRAY_BUFFER, mesh.vertices);
      context.enableVertexAttribArray(loc.position);
      context.vertexAttribPointer(loc.position, 3, context.FLOAT, false, mesh.stride || 24, 0);
      context.enableVertexAttribArray(loc.normal);
      context.vertexAttribPointer(loc.normal, 3, context.FLOAT, false, mesh.stride || 24, 12);
      context.uniformMatrix4fv(loc.model, false, model);
      context.uniform3fv(loc.color, color);
      if (mesh.indices) {
        context.bindBuffer(context.ELEMENT_ARRAY_BUFFER, mesh.indices);
        context.drawElements(context.TRIANGLES, mesh.count, context.UNSIGNED_SHORT, 0);
      } else {
        context.drawArrays(context.TRIANGLES, 0, mesh.count);
      }
    }

    function box(x, y, z, sx, sy, sz, color, yaw = 0) {
      draw(meshes.box, x, y, z, sx, sy, sz, color, yaw);
    }

    function sphere(x, y, z, sx, sy, sz, color) {
      draw(meshes.sphere, x, y, z, sx, sy, sz, color);
    }

    function cylinder(x, y, z, radius, height, color) {
      draw(meshes.cylinder, x, y, z, radius, height, radius, color);
    }

    function beam(a, b, width, depth, color) {
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
      const length = Math.hypot(dx, dy, dz) || 1;
      const up = [dx / length, dy / length, dz / length];
      let right = [up[2], 0, -up[0]];
      let rightLength = Math.hypot(right[0], right[2]);
      if (rightLength < .001) { right = [1, 0, 0]; rightLength = 1; }
      right = [right[0] / rightLength, 0, right[2] / rightLength];
      const forward = [
        right[1] * up[2] - right[2] * up[1],
        right[2] * up[0] - right[0] * up[2],
        right[0] * up[1] - right[1] * up[0],
      ];
      const matrix = new Float32Array([
        right[0] * width, right[1] * width, right[2] * width, 0,
        up[0] * length, up[1] * length, up[2] * length, 0,
        forward[0] * depth, forward[1] * depth, forward[2] * depth, 0,
        (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, 1,
      ]);
      draw(meshes.box, 0, 0, 0, 1, 1, 1, color, 0, matrix);
    }

    function world(x, z, height = 0) {
      return [(x - WORLD.centerX) * .05, height, (z - WORLD.centerY) * .05];
    }

    function rinkLine(x1, z1, x2, z2, thickness, color) {
      beam(world(x1, z1, -.008), world(x2, z2, -.008), thickness, .018, color);
    }

    function rinkCircle(x, z, radius, color) {
      const p = world(x, z, -.006);
      draw(meshes.ring, p[0], p[1], p[2], radius * .05, .02, radius * .05, color);
    }

    function buildStandBatches() {
      const boxGeometry = makeBox();
      const crowdBoxGeometry = {
        vertices: [
          -0.5, -0.5, 0.5, 0, 0, 1,
          0.5, -0.5, 0.5, 0, 0, 1,
          0.5, 0.5, 0.5, 0, 0, 1,
          -0.5, 0.5, 0.5, 0, 0, 1,
        ],
        indices: [0, 1, 2, 0, 2, 3],
      };
      const batches = new Map();
      const crowdBatches = [];
      let crowdVertices = [];
      let crowdIndices = [];
      const crowdStride = 16 * Float32Array.BYTES_PER_ELEMENT;
      const headGeometry = (() => {
        const vertices = [], indices = [];
        const slices = 8;
        const center = vertices.length / 6;
        vertices.push(0, 0, 0.5, 0, 0, 1);
        for (let slice = 0; slice < slices; slice++) {
          const theta = slice / slices * Math.PI * 2;
          vertices.push(
            Math.cos(theta) * 0.5,
            Math.sin(theta) * 0.5,
            0.5,
            0, 0, 1,
          );
        }
        for (let slice = 0; slice < slices; slice++) {
          const next = (slice + 1) % slices;
          indices.push(center, center + 1 + slice, center + 1 + next);
        }
        return { vertices, indices };
      })();
      const randomValue = (seed, salt = 0) => {
        const value = Math.sin(seed * 127.1 + salt * 311.7) * 43758.5453;
        return value - Math.floor(value);
      };
      const transformCrowdPoint = (center, x, y, z, yaw) => {
        const cos = Math.cos(yaw), sin = Math.sin(yaw);
        return [
          center[0] + x * cos + z * sin,
          center[1] + y,
          center[2] - x * sin + z * cos,
        ];
      };
      const flushCrowd = () => {
        if (!crowdVertices.length) return;
        crowdBatches.push(uploadGeometry(context, {
          vertices: new Float32Array(crowdVertices),
          indices: crowdIndices,
          stride: crowdStride,
        }));
        crowdVertices = [];
        crowdIndices = [];
      };
      const addCrowdPart = (geometry, center, size, color, pivot, yaw, phase, part, gesture) => {
        const vertexCount = geometry.vertices.length / 6;
        if (crowdVertices.length / 16 + vertexCount > 60000) flushCrowd();
        const start = crowdVertices.length / 16;
        const worldPivot = transformCrowdPoint(center, pivot[0], pivot[1], pivot[2], yaw);
        const cos = Math.cos(yaw), sin = Math.sin(yaw);
        for (let i = 0; i < geometry.vertices.length; i += 6) {
          const localX = geometry.vertices[i] * size[0] + center[3];
          const localY = geometry.vertices[i + 1] * size[1] + center[4];
          const localZ = geometry.vertices[i + 2] * size[2] + center[5];
          const position = transformCrowdPoint(center, localX, localY, localZ, yaw);
          const normalX = geometry.vertices[i + 3] * cos + geometry.vertices[i + 5] * sin;
          const normalY = geometry.vertices[i + 4];
          const normalZ = geometry.vertices[i + 5] * cos - geometry.vertices[i + 3] * sin;
          crowdVertices.push(
            ...position,
            normalX, normalY, normalZ,
            ...color,
            ...worldPivot,
            phase, part, gesture, yaw,
          );
        }
        for (const index of geometry.indices) crowdIndices.push(start + index);
      };
      const addBox = (x, y, z, sx, sy, sz, color, yaw = 0) => {
        const key = color.join(",");
        if (!batches.has(key)) batches.set(key, []);
        const vertices = batches.get(key);
        const angleCos = Math.cos(yaw), angleSin = Math.sin(yaw);
        const position = world(x, z, y);
        for (const index of boxGeometry.indices) {
          const offset = index * 6;
          const localX = boxGeometry.vertices[offset] * sx * 0.05;
          const localY = boxGeometry.vertices[offset + 1] * sy;
          const localZ = boxGeometry.vertices[offset + 2] * sz * 0.05;
          const normalX = boxGeometry.vertices[offset + 3];
          const normalY = boxGeometry.vertices[offset + 4];
          const normalZ = boxGeometry.vertices[offset + 5];
          vertices.push(
            position[0] + localX * angleCos + localZ * angleSin,
            position[1] + localY,
            position[2] - localX * angleSin + localZ * angleCos,
            normalX * angleCos + normalZ * angleSin,
            normalY,
            normalZ * angleCos - normalX * angleSin,
          );
        }
      };
      const colors = {
        home: [0.78, 0.13, 0.19],
        away: [0.08, 0.34, 0.67],
        dark: [0.075, 0.095, 0.14],
        structure: [0.2, 0.24, 0.3],
        concrete: [0.38, 0.41, 0.43],
        skin: [0.65, 0.44, 0.32],
        glass: [0.3, 0.48, 0.55],
        rail: [0.72, 0.78, 0.78],
        roof: [0.12, 0.15, 0.2],
      };
      const lowerRows = 6;
      const upperRows = 7;
      const rowPitch = 19;
      const lowerStart = 20;
      const concourseOffset = lowerStart + lowerRows * rowPitch + 28;
      const upperStart = concourseOffset + 38;
      const addSpectator = (x, y, z, color, facingYaw = 0, seed = 0) => {
        const center = world(x, z, y);
        const sizeFactor = 0.88 + randomValue(seed, 1) * 0.23;
        const skinColors = [
          [0.88, 0.68, 0.51], [0.72, 0.47, 0.32], [0.48, 0.31, 0.23],
          [0.93, 0.77, 0.63], [0.62, 0.39, 0.28],
        ];
        const hairColors = [
          [0.08, 0.07, 0.08], [0.24, 0.15, 0.1], [0.48, 0.32, 0.18],
          [0.73, 0.68, 0.52], [0.12, 0.16, 0.19],
        ];
        const neutralJerseys = [
          [0.83, 0.84, 0.8], [0.19, 0.22, 0.26], [0.58, 0.61, 0.59],
        ];
        const jerseyChoice = randomValue(seed, 2);
        const jerseyColor = jerseyChoice < 0.64
          ? color.map(channel => Math.min(1, channel * (0.82 + randomValue(seed, 3) * 0.34)))
          : jerseyChoice < 0.79 ? colors.dark
            : jerseyChoice < 0.9 ? neutralJerseys[Math.floor(randomValue(seed, 4) * neutralJerseys.length)]
              : color.map((channel, index) => Math.min(1, channel * 0.55 + [0.24, 0.22, 0.18][index]));
        const pantsColors = [
          [0.075, 0.09, 0.13], [0.15, 0.17, 0.2], [0.28, 0.29, 0.28],
        ];
        const skin = skinColors[Math.floor(randomValue(seed, 5) * skinColors.length)];
        const hair = hairColors[Math.floor(randomValue(seed, 6) * hairColors.length)];
        const pants = pantsColors[Math.floor(randomValue(seed, 7) * pantsColors.length)];
        const phase = randomValue(seed, 8) * Math.PI * 2;
        const motionChoice = randomValue(seed, 9);
        const gesture = motionChoice < 0.28 ? 0
          : motionChoice < 0.56 ? 1
            : motionChoice < 0.8 ? 2
              : motionChoice < 0.88 ? 3
                : motionChoice < 0.96 ? 4 : 5;
        const personScale = sizeFactor;
        const boxPart = (localX, localY, localZ, width, height, depth, part, partColor, pivot = [0, 0, 0]) => {
          addCrowdPart(
            crowdBoxGeometry,
            [center[0], center[1], center[2], localX * personScale, localY * personScale, localZ * personScale],
            [width * personScale, height * personScale, depth * personScale],
            partColor,
            pivot.map(value => value * personScale),
            facingYaw,
            phase,
            part,
            gesture,
          );
        };
        boxPart(0, 0, 0, 0.4, 0.43, 0.25, 0, jerseyColor);
        boxPart(0, -0.12, 0.13, 0.34, 0.11, 0.32, 4, pants);
        for (const side of [-1, 1]) {
          const armPart = side < 0 ? 2 : 3;
          boxPart(side * 0.2, -0.025, 0.045, 0.13, 0.28, 0.14, armPart, jerseyColor, [side * 0.16, 0.16, 0]);
          boxPart(side * 0.09, -0.17, 0.2, 0.105, 0.18, 0.12, 4, pants);
          boxPart(side * 0.09, -0.245, 0.29, 0.13, 0.07, 0.19, 4, [0.1, 0.12, 0.13]);
        }
        addCrowdPart(
          headGeometry,
          [center[0], center[1], center[2], 0, 0.31 * personScale, 0],
          [0.18 * personScale, 0.21 * personScale, 0.17 * personScale],
          skin,
          [0, 0.31 * personScale, 0],
          facingYaw,
          phase,
          1,
          gesture,
        );
        if (randomValue(seed, 10) < 0.42) {
          boxPart(0, 0.405, -0.005, 0.17, 0.045, 0.16, 1, hair);
        }
      };
      const addAisleSteps = (outward, edge, centerAlong, horizontal) => {
        const aisleWidth = 28;
        for (let row = 0; row < lowerRows + upperRows; row++) {
          const upper = row >= lowerRows;
          const rowInTier = upper ? row - lowerRows : row;
          const offset = upper
            ? upperStart + rowInTier * rowPitch
            : lowerStart + row * rowPitch;
          const baseY = upper ? 3.05 + rowInTier * 0.3 : 0.18 + row * 0.3;
          if (horizontal) {
            addBox(centerAlong, baseY + 0.07, edge + outward * offset, aisleWidth, 0.14, rowPitch * 0.8, colors.concrete);
          } else {
            addBox(edge + outward * offset, baseY + 0.07, centerAlong, rowPitch * 0.8, 0.14, aisleWidth, colors.concrete);
          }
        }
      };
      const addLongStands = side => {
        const edge = side < 0 ? RINK.top : RINK.bottom;
        const outward = side < 0 ? -1 : 1;
        const sideIndex = side < 0 ? 0 : 1;
        const startX = RINK.left;
        const endX = RINK.right;
        const midpoint = (startX + endX) / 2;
        const standWidth = endX - startX;
        const aisleSeats = [startX + 250, midpoint, endX - 250];
        const addTier = (rowCount, firstOffset, baseHeight, tierIndex) => {
          for (let row = 0; row < rowCount; row++) {
            const offset = firstOffset + row * rowPitch;
            const platformY = baseHeight + row * 0.3;
            const rowZ = edge + outward * offset;
            const facingYaw = outward < 0 ? 0 : Math.PI;

            addBox(midpoint, platformY, rowZ + outward * 5, standWidth, 0.18, rowPitch * 0.9, colors.concrete);

            for (let x = startX, seat = 0; x <= endX; x += 24, seat++) {
              const inAisle = aisleSeats.some(aisle => Math.abs(x - aisle) < 22);
              if (inAisle) continue;

              const seatZ = rowZ - outward * 5;
              const homeSection = x < midpoint;
              const jersey = (seat + row * 3 + tierIndex + sideIndex) % 7 === 0
                ? colors.dark
                : homeSection ? colors.home : colors.away;
              const seed = seat + row * 101 + tierIndex * 1009 + sideIndex * 10007 + Math.round(x);
              const seatColor = homeSection ? colors.home : colors.away;

              addBox(x, platformY + 0.17, seatZ, 18, 0.12, 13, seatColor);
              addBox(x, platformY + 0.35, seatZ + outward * 7, 18, 0.3, 4, seatColor, facingYaw);
              addSpectator(x, platformY + 0.47, seatZ + outward * 2, jersey, facingYaw, seed);
            }
          }
          for (const aisle of aisleSeats) addAisleSteps(outward, edge, aisle, true);
        };

        addTier(lowerRows, lowerStart, 0.18, 0);

        const concourseZ = edge + outward * concourseOffset;
        addBox(midpoint, 2.25, concourseZ, standWidth, 0.28, 35, colors.structure);
        addBox(midpoint, 2.48, concourseZ - outward * 14, standWidth, 0.08, 22, colors.glass);
        for (let section = 0; section <= 12; section++) {
          const x = startX + section * (standWidth / 12);
          addBox(x, 2.4, concourseZ - outward * 15, 3, 0.82, 2, colors.dark);
          addBox(x, 2.42, concourseZ - outward * 16.2, 2.5, 0.48, 1, section % 2 ? colors.home : colors.away);
        }
        addBox(midpoint, 2.85, concourseZ + outward * 14, standWidth, 0.07, 0.07, colors.rail);
        addBox(midpoint, 2.5, concourseZ + outward * 14, 0.08, 0.66, 0.08, colors.rail);

        addTier(upperRows, upperStart, 3.05, 1);

        const roofDepth = (upperRows - 1) * rowPitch + 55;
        const roofOffset = upperStart + (upperRows - 1) * rowPitch * 0.5;
        const roofZ = edge + outward * roofOffset;
        addBox(midpoint, 6.5, roofZ, standWidth + 55, 0.5, roofDepth, colors.roof);
        for (let beamIndex = 0; beamIndex <= 8; beamIndex++) {
          const x = startX - 20 + beamIndex * ((standWidth + 40) / 8);
          addBox(x, 6.2, roofZ, 5, 0.65, roofDepth, colors.structure);
        }
        addBox(midpoint, 2.45, concourseZ - outward * 18, standWidth, 1.35, 10, colors.structure);
        for (let section = 0; section < 16; section++) {
          const x = startX + section * (standWidth / 15);
          addBox(x, 2.5, concourseZ - outward * 18.9, 25, 0.72, 2.5, section % 2 ? colors.dark : colors.glass);
        }
      };
      const addEndStands = side => {
        const edge = side < 0 ? RINK.left : RINK.right;
        const outward = side < 0 ? -1 : 1;
        const startZ = RINK.top;
        const endZ = RINK.bottom;
        const midpoint = (startZ + endZ) / 2;
        const standLength = endZ - startZ;
        const aisleSeats = [startZ + 115, midpoint, endZ - 115];
        const addEndTier = (rowCount, firstOffset, baseHeight, tierIndex) => {
          for (let row = 0; row < rowCount; row++) {
            const offset = firstOffset + row * rowPitch;
            const platformY = baseHeight + row * 0.3;
            const rowX = edge + outward * offset;
            const facingYaw = outward < 0 ? Math.PI / 2 : -Math.PI / 2;

            addBox(rowX + outward * 5, platformY, midpoint, rowPitch * 0.9, 0.18, standLength, colors.concrete);

            for (let z = startZ, seat = 0; z <= endZ; z += 24, seat++) {
              if (aisleSeats.some(aisle => Math.abs(z - aisle) < 18)) continue;
              const seatX = rowX - outward * 5;
              const homeSection = (z < midpoint) === (side < 0);
              const jersey = (seat + row * 3 + tierIndex + side) % 7 === 0
                ? colors.dark
                : homeSection ? colors.home : colors.away;
              const seed = seat + row * 101 + tierIndex * 1009 + side * 10007 + Math.round(z);
              const seatColor = homeSection ? colors.home : colors.away;

              addBox(seatX, platformY + 0.17, z, 13, 0.12, 18, seatColor);
              addBox(seatX + outward * 7, platformY + 0.35, z, 4, 0.3, 18, seatColor, facingYaw);
              addSpectator(seatX + outward * 2, platformY + 0.47, z, jersey, facingYaw, seed);
            }
          }
          for (const aisle of aisleSeats) addAisleSteps(outward, edge, aisle, false);
        };

        addEndTier(lowerRows, lowerStart, 0.18, 0);
        const concourseX = edge + outward * concourseOffset;
        addBox(concourseX, 2.25, midpoint, 35, 0.28, standLength, colors.structure);
        addBox(concourseX - outward * 14, 2.48, midpoint, 22, 0.08, standLength, colors.glass);
        addBox(concourseX + outward * 14, 2.85, midpoint, 0.07, 0.07, standLength, colors.rail);
        addEndTier(upperRows, upperStart, 3.05, 1);
        const roofDepth = (upperRows - 1) * rowPitch + 55;
        const roofX = edge + outward * (upperStart + (upperRows - 1) * rowPitch * 0.5);
        addBox(roofX, 6.5, midpoint, roofDepth, 0.5, standLength + 55, colors.roof);
        for (let beamIndex = 0; beamIndex <= 4; beamIndex++) {
          const z = startZ - 20 + beamIndex * ((standLength + 40) / 4);
          addBox(roofX, 6.2, z, roofDepth, 0.65, 5, colors.structure);
        }
      };
      const addCornerStands = (xSide, zSide) => {
        const cornerX = xSide < 0 ? RINK.left : RINK.right;
        const cornerZ = zSide < 0 ? RINK.top : RINK.bottom;
        const outwardX = xSide < 0 ? -1 : 1;
        const outwardZ = zSide < 0 ? -1 : 1;
        const firstAngle = 0.02;
        const lastAngle = Math.PI / 2 - firstAngle;
        const tiers = [
          { rows: lowerRows, firstRadius: lowerStart, baseHeight: 0.18, tierIndex: 0 },
          { rows: upperRows, firstRadius: upperStart, baseHeight: 3.05, tierIndex: 1 },
        ];

        for (const tier of tiers) {
          for (let row = 0; row < tier.rows; row++) {
            const radius = tier.firstRadius + row * rowPitch;
            const platformY = tier.baseHeight + row * 0.3;
            const seatCount = Math.max(1, Math.floor(radius * (lastAngle - firstAngle) / 24));

            for (let seat = 0; seat < seatCount; seat++) {
              const angle = firstAngle + (seat + 0.5) * (lastAngle - firstAngle) / seatCount;
              const x = cornerX + outwardX * radius * Math.cos(angle);
              const z = cornerZ + outwardZ * radius * Math.sin(angle);
              const facingYaw = Math.atan2(-outwardX * Math.cos(angle), -outwardZ * Math.sin(angle));
              const teamColor = (seat + row + xSide + zSide) % 2 === 0 ? colors.home : colors.away;
              const jersey = (seat + row * 3 + tier.tierIndex) % 7 === 0 ? colors.dark : teamColor;
              const seed = seat + row * 101 + tier.tierIndex * 1009 + xSide * 10007 + zSide * 100000 + radius;

              addBox(x, platformY, z, 22, 0.18, 18, colors.concrete, facingYaw);
              addBox(x, platformY + 0.17, z, 18, 0.12, 13, teamColor, facingYaw);
              addBox(x, platformY + 0.35, z, 18, 0.3, 4, teamColor, facingYaw);
              addSpectator(x, platformY + 0.47, z, jersey, facingYaw, seed);
            }
          }
        }

        const frameRadius = upperStart + (upperRows - 1) * rowPitch + 24;
        const frameX = cornerX + outwardX * frameRadius * Math.SQRT1_2;
        const frameZ = cornerZ + outwardZ * frameRadius * Math.SQRT1_2;
        addBox(frameX, 2.45, frameZ, 34, 1.35, 10, colors.structure, Math.atan2(-outwardX, -outwardZ));
        addBox(frameX, 6.2, frameZ, 48, 0.65, 12, colors.roof, Math.atan2(-outwardX, -outwardZ));
      };
      addLongStands(-1);
      addLongStands(1);
      addEndStands(-1);
      addEndStands(1);
      for (const xSide of [-1, 1]) {
        for (const zSide of [-1, 1]) addCornerStands(xSide, zSide);
      }
      flushCrowd();
      return {
        stands: [...batches].map(([key, vertices]) => ({
          mesh: uploadGeometry(context, { vertices: new Float32Array(vertices) }),
          color: key.split(",").map(Number),
        })),
        crowd: crowdBatches,
      };
    }
    const { stands: standBatches, crowd: crowdBatches } = buildStandBatches();

    function drawStands() {
      for (const batch of standBatches) {
        draw(batch.mesh, 0, 0, 0, 1, 1, 1, batch.color);
      }
    }

    function drawCrowd(time, cheer) {
      context.useProgram(crowdProgram);
      context.uniformMatrix4fv(crowdLoc.viewProjection, false, viewProjection);
      context.uniformMatrix4fv(crowdLoc.model, false, modelMatrix(0, 0, 0, 1, 1, 1));
      context.uniform1f(crowdLoc.time, time);
      context.uniform1f(crowdLoc.cheer, cheer);
      for (const batch of crowdBatches) {
        context.bindBuffer(context.ARRAY_BUFFER, batch.vertices);
        context.enableVertexAttribArray(crowdLoc.position);
        context.vertexAttribPointer(crowdLoc.position, 3, context.FLOAT, false, batch.stride, 0);
        context.enableVertexAttribArray(crowdLoc.normal);
        context.vertexAttribPointer(crowdLoc.normal, 3, context.FLOAT, false, batch.stride, 12);
        context.enableVertexAttribArray(crowdLoc.color);
        context.vertexAttribPointer(crowdLoc.color, 3, context.FLOAT, false, batch.stride, 24);
        context.enableVertexAttribArray(crowdLoc.pivot);
        context.vertexAttribPointer(crowdLoc.pivot, 3, context.FLOAT, false, batch.stride, 36);
        context.enableVertexAttribArray(crowdLoc.motion);
        context.vertexAttribPointer(crowdLoc.motion, 4, context.FLOAT, false, batch.stride, 48);
        context.bindBuffer(context.ELEMENT_ARRAY_BUFFER, batch.indices);
        context.drawElements(context.TRIANGLES, batch.count, context.UNSIGNED_SHORT, 0);
      }
      context.useProgram(program);
    }

    function drawGoal(x, direction) {
      const gx = (x - WORLD.centerX) * .05;
      const depth = direction * .95;
      const red = [0.88, 0.2, 0.17];
      box(gx + depth * .5, .47, -.92, .055, .95, .055, red);
      box(gx + depth * .5, .47, .92, .055, .95, .055, red);
      box(gx + depth, .94, 0, .055, .055, 1.88, red);
      box(gx, .47, 0, .12, .035, 1.88, [0.95, 0.96, 0.92]);
      box(gx + depth, .45, -.91, .055, .8, .055, [0.82, 0.87, 0.84]);
      box(gx + depth, .45, .91, .055, .8, .055, [0.82, 0.87, 0.84]);
    }

    function drawRink() {
      const width = (RINK.right - RINK.left) * .05;
      const depth = (RINK.bottom - RINK.top) * .05;
      const centerX = ((RINK.left + RINK.right) / 2 - WORLD.centerX) * .05;
      const centerZ = ((RINK.top + RINK.bottom) / 2 - WORLD.centerY) * .05;
      box(centerX, -.18, centerZ, width, .32, depth, [0.73, 0.88, 0.9]);
      box(centerX, .16, centerZ - depth / 2 - .18, width + .5, .68, .34, [0.88, 0.91, 0.88]);
      box(centerX, .52, centerZ - depth / 2 - .18, width + .5, .07, .35, [0.87, 0.19, 0.16]);
      box(centerX, .16, centerZ + depth / 2 + .18, width + .5, .68, .34, [0.88, 0.91, 0.88]);
      box(centerX, .52, centerZ + depth / 2 + .18, width + .5, .07, .35, [0.87, 0.19, 0.16]);
      box(centerX - width / 2 - .18, .16, centerZ, .34, .68, depth, [0.88, 0.91, 0.88]);
      box(centerX - width / 2 - .18, .52, centerZ, .35, .07, depth, [0.87, 0.19, 0.16]);
      box(centerX + width / 2 + .18, .16, centerZ, .34, .68, depth, [0.88, 0.91, 0.88]);
      box(centerX + width / 2 + .18, .52, centerZ, .35, .07, depth, [0.87, 0.19, 0.16]);

      const blue = [0.11, 0.37, 0.64];
      const red = [0.79, 0.18, 0.16];
      rinkLine(RINK.blueLeft, RINK.top, RINK.blueLeft, RINK.bottom, .16, blue);
      rinkLine(RINK.blueRight, RINK.top, RINK.blueRight, RINK.bottom, .16, blue);
      rinkLine(WORLD.centerX, RINK.top, WORLD.centerX, RINK.bottom, .13, red);
      rinkLine(RINK.goalLeft, RINK.top, RINK.goalLeft, RINK.bottom, .07, red);
      rinkLine(RINK.goalRight, RINK.top, RINK.goalRight, RINK.bottom, .07, red);
      rinkCircle(WORLD.centerX, WORLD.centerY, 65, red);
      rinkCircle(RINK.goalLeft + 15, WORLD.centerY, 62, [0.13, 0.36, 0.55]);
      rinkCircle(RINK.goalRight - 15, WORLD.centerY, 62, [0.13, 0.36, 0.55]);
      [[RINK.goalLeft + 135, RINK.top + 113], [RINK.goalLeft + 135, RINK.bottom - 113], [RINK.goalRight - 135, RINK.top + 113], [RINK.goalRight - 135, RINK.bottom - 113]].forEach(([x, z]) => {
        rinkCircle(x, z, 42, [0.74, 0.25, 0.22]);
        const dot = world(x, z, .01);
        cylinder(dot[0], dot[1], dot[2], .095, .028, red);
      });
      cylinder(0, .01, 0, .105, .02, red);
      drawGoal(RINK.goalLeft, -1);
      drawGoal(RINK.goalRight, 1);
    }

    function localWorld(entity, x, z, height) {
      const yaw = entity.yaw || 0;
      const cos = Math.cos(yaw), sin = Math.sin(yaw);
      return world(entity.x + x * cos + z * sin, entity.y - x * sin + z * cos, height);
    }

    function localBox(entity, x, y, z, sx, sy, sz, color) {
      const p = localWorld(entity, x, z, y);
      box(p[0], p[1], p[2], sx, sy, sz, color, entity.yaw || 0);
    }

    function localSphere(entity, x, y, z, sx, sy, sz, color) {
      const p = localWorld(entity, x, z, y);
      sphere(p[0], p[1], p[2], sx, sy, sz, color);
    }

    function localBeam(entity, a, b, width, depth, color) {
      beam(localWorld(entity, a[0], a[2], a[1]), localWorld(entity, b[0], b[2], b[1]), width, depth, color);
    }

    function drawHockeyPlayer(player, time, referee = false, assistant = false) {
      const jersey = assistant ? [0.76, 0.96, 0.42] : referee ? hexColor(state.uniform) : player.team === 0 ? [0.08, 0.42, 0.69] : [0.78, 0.13, 0.19];
      const black = [0.075, 0.085, 0.11];
      const skin = [0.8, 0.54, 0.37];
      const gloves = [0.1, 0.12, 0.15];
      const number = Number(player.number) || 0;
      const phase = time * 8 + number * 1.7;
      const skating = Math.min(1, Math.hypot(player.vx || 0, player.vy || 0) / 70);
      const leftStride = Math.sin(phase) * .13 * skating;
      const rightStride = Math.sin(phase + Math.PI) * .13 * skating;

      localBox(player, 0, .86, -.02, .53, .59, .34, jersey);
      localBox(player, 0, 1.12, -.005, .67, .18, .37, jersey);
      localBox(player, -.36, 1.07, .015, .18, .45, .29, referee ? black : jersey);
      localBox(player, .36, 1.07, .015, .18, .45, .29, referee ? black : jersey);
      localBox(player, 0, 1.13, .205, .24, .055, .018, referee ? [0.16, 0.19, 0.21] : [0.95, 0.96, 0.91]);
      localBox(player, -.31, 1.03, .19, .11, .26, .018, referee ? [0.9, 0.82, 0.25] : [0.96, 0.96, 0.92]);
      localBox(player, .31, 1.03, .19, .11, .26, .018, referee ? [0.9, 0.82, 0.25] : [0.96, 0.96, 0.92]);
      if (referee) {
        [-.2, -.065, .065, .2].forEach(x => {
          localBox(player, x, .88, .156, .063, .5, .022, black);
          localBox(player, x, .88, -.196, .063, .5, .022, black);
        });
        localBox(player, -.36, 1.2, .02, .19, .09, .3, [0.84, 0.15, 0.12]);
        localBox(player, .36, 1.2, .02, .19, .09, .3, [0.84, 0.15, 0.12]);
      } else {
        localBox(player, -.36, .98, .02, .19, .1, .31, [0.92, 0.91, 0.86]);
        localBox(player, .36, .98, .02, .19, .1, .31, [0.92, 0.91, 0.86]);
        localBox(player, 0, .69, .2, .31, .035, .018, [0.94, 0.92, 0.85]);
      }

      localSphere(player, -.39, .78, .08, .14, .13, .14, gloves);
      localSphere(player, .39, .78, .08, .14, .13, .14, gloves);
      localBox(player, 0, .57, -.035, .48, .17, .39, [0.075, 0.085, 0.12]);
      localBox(player, -.14, .44, -.045 + leftStride * .35, .19, .27, .23, [0.075, 0.085, 0.12]);
      localBox(player, .14, .44, -.045 + rightStride * .35, .19, .27, .23, [0.075, 0.085, 0.12]);
      localBox(player, -.15, .235, -.03 + leftStride, .16, .29, .17, referee ? black : jersey);
      localBox(player, .15, .235, -.03 + rightStride, .16, .29, .17, referee ? black : jersey);
      localBox(player, -.15, .075, .085 + leftStride, .24, .12, .4, [0.12, 0.15, 0.17]);
      localBox(player, .15, .075, .085 + rightStride, .24, .12, .4, [0.12, 0.15, 0.17]);
      localBox(player, -.15, .012, .1 + leftStride, .25, .035, .45, [0.76, 0.79, 0.76]);
      localBox(player, .15, .012, .1 + rightStride, .25, .035, .45, [0.76, 0.79, 0.76]);

      localBox(player, 0, 1.25, .005, .22, .12, .2, skin);
      localSphere(player, 0, 1.48, .035, .245, .27, .22, skin);
      localSphere(player, 0, 1.62, -.01, .29, .2, .29, black);
      localBox(player, 0, 1.70, -.01, .34, .035, .31, black);
      localBox(player, 0, 1.58, -.28, .30, .045, .055, [0.04, 0.055, 0.07]);
      localBox(player, 0, 1.51, .245, .43, .055, .035, [0.57, 0.76, 0.79]);
      localSphere(player, -.075, 1.51, .238, .026, .035, .025, [0.1, 0.12, 0.13]);
      localSphere(player, .075, 1.51, .238, .026, .035, .025, [0.1, 0.12, 0.13]);
      localBox(player, 0, 1.385, .242, .31, .026, .025, black);
      [-.11, 0, .11].forEach(x => localBox(player, x, 1.46, .264, .018, .14, .018, [0.68, 0.73, 0.73]));

      if (player.role !== "goalie") {
        localBeam(player, [-.33, .77, .12], [-.56, .42, .68], .052, .052, [0.25, 0.2, 0.16]);
        localBeam(player, [-.56, .42, .68], [-.15, .08, .98], .045, .045, [0.27, 0.22, 0.17]);
        localBeam(player, [-.15, .08, .98], [.17, .08, .99], .085, .06, [0.12, 0.14, 0.15]);
      } else {
        localBox(player, -.34, .44, .1, .3, .46, .26, [0.91, 0.9, 0.86]);
        localBox(player, .34, .44, .1, .3, .46, .26, [0.91, 0.9, 0.86]);
      }
    }

    function drawPuck() {
      const p = world(state.puck.x, state.puck.y, .075);
      cylinder(p[0], p[1], p[2], .16, .12, [0.08, 0.095, 0.1]);
    }

    function render(time) {
      if (!context.canvas.width || !context.canvas.height) return;
      context.clearColor(0.035, 0.09, 0.13, 1);
      context.clear(context.COLOR_BUFFER_BIT | context.DEPTH_BUFFER_BIT);
      context.useProgram(program);
      const user = world(state.userRef.x, state.userRef.y, 0);
      const fx = Math.sin(state.camera.yaw), fz = Math.cos(state.camera.yaw);
      const portrait = context.canvas.width / context.canvas.height < 1;
      const baseDistance = portrait ? 28 : 32;
      const baseHeight = portrait ? 4.5 : 5;
      const baseLookAhead = portrait ? 8 : 9;
      const distance = currentCameraDistance();
      const zoom = distance / baseDistance;
      const height = 0.8 + (baseHeight - 0.8) * zoom;
      const lookAhead = baseLookAhead * zoom;
      const eye = [user[0] - fx * distance, height, user[2] - fz * distance];
      const target = [user[0] + fx * lookAhead, .8, user[2] + fz * lookAhead];
      const up = [0, 1, 0];
      const view = lookAt(eye, target, up);
      const projection = perspective(Math.PI / 3.2, context.canvas.width / context.canvas.height, .1, 140);
      multiplyMatrix(viewProjection, projection, view);
      context.uniformMatrix4fv(loc.viewProjection, false, viewProjection);

      drawRink();
      drawStands();
      const seconds = time / 1000;
      const cheerTimeLeft = state.crowdCheerUntil - seconds;
      drawCrowd(seconds, cheerTimeLeft > 0 ? Math.min(1, cheerTimeLeft / 1.5) : 0);
      if (window.skinnedReferees) {
        window.skinnedReferees.sync({ eye, target, up }, {
          userRef: state.userRef,
          assistantRef: state.refs[1],
          players: state.players.filter(player => player.role !== "goalie"),
        });
      }
      if (!window.skinnedReferees?.playersReady) {
        state.players.forEach(player => drawHockeyPlayer(player, seconds));
      } else {
        state.players.filter(player => player.role === "goalie")
          .forEach(player => drawHockeyPlayer(player, seconds));
      }
      if (!window.skinnedReferees?.ready) {
        drawHockeyPlayer(state.refs[1], seconds, true, true);
        drawHockeyPlayer(state.userRef, seconds, true, false);
      }
      drawPuck();
    }

    return { resize, render };
  }

  function linkProgram(context, vertexSource, fragmentSource) {
    const compile = (type, source) => {
      const shader = context.createShader(type);
      context.shaderSource(shader, source);
      context.compileShader(shader);
      if (!context.getShaderParameter(shader, context.COMPILE_STATUS)) {
        const message = context.getShaderInfoLog(shader);
        context.deleteShader(shader);
        throw new Error(`Impossible de compiler le rendu 3D : ${message}`);
      }
      return shader;
    };
    const program = context.createProgram();
    context.attachShader(program, compile(context.VERTEX_SHADER, vertexSource));
    context.attachShader(program, compile(context.FRAGMENT_SHADER, fragmentSource));
    context.linkProgram(program);
    if (!context.getProgramParameter(program, context.LINK_STATUS)) {
      const message = context.getProgramInfoLog(program);
      context.deleteProgram(program);
      throw new Error(`Impossible de démarrer le rendu 3D : ${message}`);
    }
    return program;
  }

  function uploadGeometry(context, data) {
    const vertices = context.createBuffer();
    context.bindBuffer(context.ARRAY_BUFFER, vertices);
    context.bufferData(context.ARRAY_BUFFER, data.vertices instanceof Float32Array ? data.vertices : new Float32Array(data.vertices), context.STATIC_DRAW);
    const indices = data.indices && context.createBuffer();
    if (indices) {
      context.bindBuffer(context.ELEMENT_ARRAY_BUFFER, indices);
      context.bufferData(context.ELEMENT_ARRAY_BUFFER, new Uint16Array(data.indices), context.STATIC_DRAW);
    }
    return {
      vertices,
      indices,
      count: data.indices ? data.indices.length : data.vertices.length / ((data.stride || 24) / 4),
      stride: data.stride || 24,
    };
  }

  function makeBox() {
    const vertices = [], indices = [];
    const faces = [
      [[-.5,-.5,.5],[.5,-.5,.5],[.5,.5,.5],[-.5,.5,.5],[0,0,1]],
      [[.5,-.5,-.5],[-.5,-.5,-.5],[-.5,.5,-.5],[.5,.5,-.5],[0,0,-1]],
      [[.5,-.5,.5],[.5,-.5,-.5],[.5,.5,-.5],[.5,.5,.5],[1,0,0]],
      [[-.5,-.5,-.5],[-.5,-.5,.5],[-.5,.5,.5],[-.5,.5,-.5],[-1,0,0]],
      [[-.5,.5,.5],[.5,.5,.5],[.5,.5,-.5],[-.5,.5,-.5],[0,1,0]],
      [[-.5,-.5,-.5],[.5,-.5,-.5],[.5,-.5,.5],[-.5,-.5,.5],[0,-1,0]],
    ];
    faces.forEach((face, index) => {
      const start = index * 4;
      face.slice(0, 4).forEach(point => vertices.push(...point, ...face[4]));
      indices.push(start,start+1,start+2,start,start+2,start+3);
    });
    return { vertices, indices };
  }

  function makeSphere() {
    const vertices = [], indices = [];
    const slices = 12, stacks = 8;
    for (let y = 0; y <= stacks; y++) {
      const phi = y / stacks * Math.PI;
      for (let x = 0; x <= slices; x++) {
        const theta = x / slices * Math.PI * 2;
        const nx = Math.sin(phi) * Math.cos(theta), ny = Math.cos(phi), nz = Math.sin(phi) * Math.sin(theta);
        vertices.push(nx, ny, nz, nx, ny, nz);
      }
    }
    for (let y = 0; y < stacks; y++) {
      for (let x = 0; x < slices; x++) {
        const a = y * (slices + 1) + x, b = a + slices + 1;
        indices.push(a,a+1,b,a+1,b+1,b);
      }
    }
    return { vertices, indices };
  }

  function makeCylinder() {
    const vertices = [], indices = [];
    const segments = 12;
    for (let i = 0; i <= segments; i++) {
      const angle = i / segments * Math.PI * 2, x = Math.cos(angle), z = Math.sin(angle);
      vertices.push(x * .5, -.5, z * .5, x, 0, z);
      vertices.push(x * .5, .5, z * .5, x, 0, z);
    }
    for (let i = 0; i < segments; i++) {
      const a = i * 2;
      indices.push(a,a+2,a+1,a+1,a+2,a+3);
    }
    const topCenter = vertices.length / 6;
    vertices.push(0,.5,0,0,1,0);
    const bottomCenter = topCenter + 1;
    vertices.push(0,-.5,0,0,-1,0);
    for (let i = 0; i <= segments; i++) {
      const angle = i / segments * Math.PI * 2, x = Math.cos(angle), z = Math.sin(angle);
      vertices.push(x * .5,.5,z * .5,0,1,0);
      vertices.push(x * .5,-.5,z * .5,0,-1,0);
    }
    for (let i = 0; i < segments; i++) {
      const topA = topCenter + 2 + i * 2;
      const bottomA = topCenter + 3 + i * 2;
      indices.push(topCenter,topA,topA+2,bottomCenter,bottomA+2,bottomA);
    }
    return { vertices, indices };
  }

  function makeRing() {
    const vertices = [], indices = [];
    const segments = 48;
    for (let i = 0; i <= segments; i++) {
      const angle = i / segments * Math.PI * 2, c = Math.cos(angle), s = Math.sin(angle);
      vertices.push(c, 0, s, 0, 1, 0, c * .94, 0, s * .94, 0, 1, 0);
    }
    for (let i = 0; i < segments; i++) {
      const a = i * 2;
      indices.push(a,a+1,a+2,a+1,a+3,a+2);
    }
    return { vertices, indices };
  }

  function perspective(fov, aspect, near, far) {
    const f = 1 / Math.tan(fov / 2), nf = 1 / (near - far);
    return new Float32Array([
      f / aspect,0,0,0,
      0,f,0,0,
      0,0,(far + near) * nf,-1,
      0,0,2 * far * near * nf,0,
    ]);
  }

  function lookAt(eye, center, up) {
    let zx = eye[0] - center[0], zy = eye[1] - center[1], zz = eye[2] - center[2];
    let length = Math.hypot(zx, zy, zz) || 1;
    zx /= length; zy /= length; zz /= length;
    let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
    length = Math.hypot(xx, xy, xz) || 1;
    xx /= length; xy /= length; xz /= length;
    const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
    return new Float32Array([
      xx,yx,zx,0,
      xy,yy,zy,0,
      xz,yz,zz,0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
      -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
      -(zx * eye[0] + zy * eye[1] + zz * eye[2]),1,
    ]);
  }

  function multiplyMatrix(out, a, b) {
    for (let column = 0; column < 4; column++) {
      for (let row = 0; row < 4; row++) {
        out[column * 4 + row] =
          a[row] * b[column * 4] +
          a[4 + row] * b[column * 4 + 1] +
          a[8 + row] * b[column * 4 + 2] +
          a[12 + row] * b[column * 4 + 3];
      }
    }
    return out;
  }

  function hexColor(hex) {
    const value = /^#[\da-f]{6}$/i.test(hex) ? hex : "#f4f4f0";
    return [1, 3, 5].map(index => parseInt(value.slice(index, index + 2), 16) / 255);
  }

  function loop(timestamp) {
    requestAnimationFrame(loop);
    const now = timestamp / 1000;
    state.dt = Math.min(.04, state.lastFrame ? now - state.lastFrame : 0);
    state.lastFrame = now;
    tick(state.dt, now);
    if (renderer) renderer.render(timestamp);
  }

  function isEditable(target) { return ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName); }
  function codeToKey(event) { return event.key === " " ? " " : event.key.toLowerCase(); }
  function openWhistle() {
    if (ui.whistleDialog.open) return;
    ui.whistleContext.textContent = state.pending
      ? `${state.pending.title} — choisis la règle que tu appliques.`
      : "Justifie ton sifflet : indique si une infraction est observée.";
    ui.whistleDialog.showModal();
  }

  window.addEventListener("keydown", event => {
    const key = codeToKey(event);
    if (state.listeningFor) {
      event.preventDefault();
      if (key === "escape") { state.listeningFor = null; renderBindings(); return; }
      if (Object.entries(state.bindings).some(([action, value]) => action !== state.listeningFor && value === key)) {
        toast("Cette touche est déjà attribuée");
        return;
      }
      if (key === "i" || key === "o") {
        toast("I et O sont réservées au réglage de la caméra");
        return;
      }
      state.bindings[state.listeningFor] = key;
      state.listeningFor = null;
      save(); renderBindings();
      return;
    }
    if (isEditable(event.target)) return;
    const cameraDirection = key === "i" || event.code === "KeyI" ? -1 : key === "o" || event.code === "KeyO" ? 1 : 0;
    if (cameraDirection && !ui.settings.open) {
      adjustCameraDistance(cameraDirection);
      event.preventDefault();
      return;
    }
    if (ui.whistleDialog.open) {
      if (!event.repeat && ["1","2","3","4","5","0"].includes(key)) {
        const map = { "1":"offside", "2":"icing", "3":"penalty", "4":"goal", "5":"no-goal", "0":"play-on" };
        makeCall(map[key]);
      }
      if (key === "escape") ui.whistleDialog.close();
      event.preventDefault();
      return;
    }
    state.pressed.add(key);
    if (!event.repeat && (key === "arrowleft" || key === "arrowright") && state.running && !state.pending && !state.gameOver) {
      turnUserRef((key === "arrowright" ? 1 : -1) * Math.PI / 8);
    }
    if (Object.keys(state.bindings).some(action => action !== "whistle" && state.bindings[action] === key) || key === "arrowup" || key === "arrowdown" || key === "arrowleft" || key === "arrowright") event.preventDefault();
    if (key === state.bindings.whistle && !event.repeat) openWhistle();
    if (!event.repeat && ["1","2","3","4","5","0"].includes(key)) {
      const map = { "1":"offside", "2":"icing", "3":"penalty", "4":"goal", "5":"no-goal", "0":"play-on" };
      makeCall(map[key]);
    }
    if (!event.repeat && key === "escape") togglePause();
  });
  window.addEventListener("keyup", event => state.pressed.delete(codeToKey(event)));
  window.addEventListener("blur", () => state.pressed.clear());
  document.querySelector("#camera-closer").addEventListener("click", () => adjustCameraDistance(-1));
  document.querySelector("#camera-farther").addEventListener("click", () => adjustCameraDistance(1));
  document.querySelectorAll(".decision-button").forEach(button => button.addEventListener("click", () => makeCall(button.dataset.call)));
  document.querySelector("#pause-button").addEventListener("click", togglePause);
  document.querySelector("#period-continue").addEventListener("click", continueAfterPeriod);
  document.querySelector("#settings-open").addEventListener("click", () => ui.settings.showModal());
  document.querySelector("#uniform-color").addEventListener("change", event => { state.uniform = event.target.value; save(); });
  document.querySelector("#reset-bindings").addEventListener("click", () => { state.bindings = { ...defaults }; state.listeningFor = null; save(); renderBindings(); });
  document.querySelector("#mobile-help").addEventListener("click", () => toast("Déplace-toi avec le joystick dans la patinoire."));
  document.querySelector("#touch-whistle").addEventListener("click", openWhistle);
  document.querySelectorAll("[data-bind]").forEach(button => button.addEventListener("click", () => {
    state.listeningFor = button.dataset.bind;
    renderBindings();
  }));
  window.addEventListener("resize", resize);

  function renderBindings() {
    document.querySelectorAll("[data-bind]").forEach(button => {
      const action = button.dataset.bind;
      const labels = { up: "Avancer", down: "Reculer", left: "Aller à gauche", right: "Aller à droite", whistle: "Siffler" };
      const display = state.bindings[action] === " " ? "Espace" : state.bindings[action].length === 1 ? state.bindings[action].toUpperCase() : state.bindings[action];
      const listening = state.listeningFor === action;
      button.classList.toggle("listening", listening);
      button.innerHTML = `${labels[action]} <kbd>${listening ? "Appuie…" : display}</kbd>`;
    });
    document.querySelectorAll("[data-keyhint]").forEach(keyHint => {
      const key = state.bindings[keyHint.dataset.keyhint];
      keyHint.textContent = key === " " ? "Espace" : key.length === 1 ? key.toUpperCase() : key;
    });
  }

  const joystick = document.querySelector("#joystick");
  const knob = document.querySelector("#joystick-knob");
  function joystickMove(event) {
    const rect = joystick.getBoundingClientRect();
    const max = rect.width * .32;
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    const len = Math.hypot(dx, dy) || 1;
    const scale = Math.min(1, max / len);
    const x = dx * scale, y = dy * scale;
    knob.style.transform = `translate(${x}px,${y}px)`;
    state.touch.x = x / max; state.touch.y = y / max; state.touch.active = true;
  }
  joystick.addEventListener("pointerdown", event => { joystick.setPointerCapture(event.pointerId); state.touch.pointer = event.pointerId; joystickMove(event); });
  joystick.addEventListener("pointermove", event => { if (state.touch.pointer === event.pointerId) joystickMove(event); });
  const resetJoystick = () => { state.touch.pointer = null; state.touch.x = 0; state.touch.y = 0; state.touch.active = false; knob.style.transform = "translate(0,0)"; };
  joystick.addEventListener("pointerup", resetJoystick);
  joystick.addEventListener("pointercancel", resetJoystick);

  state.uniform = state.uniform;
  ui.uniform.value = state.uniform;
  if (!gl) {
    console.error("Ce navigateur n'a pas activé WebGL; le rendu 3D ne peut pas démarrer.");
    toast("Active WebGL dans ton navigateur pour afficher le match 3D.");
  }
  resetPlayers();
  renderBindings();
  resize();
  updateScoreboard();
  requestAnimationFrame(loop);
})();
