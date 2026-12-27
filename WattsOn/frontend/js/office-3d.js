/**
 * ============================================================================
 * WattsOn — Interactive 3D Two-Room Office Digital Twin (Three.js)
 * ============================================================================
 * Architectural cutaway 2-room office with 6 clickable/hoverable loads:
 *   0: B1-Socket1 (C0 | R5) -> Room 1 Workstation & Monitor
 *   1: B1-Socket2 (C1 | R8) -> Room 1 Standing Fan (spinning blades!)
 *   2: B2-Socket1 (C2 | R3) -> Room 2 Studio Workstation
 *   3: B2-Socket2 (C3 | R4) -> Room 2 Air Purifier / Appliance Station
 *   4: B1-Lampu   (C4 | R1) -> Room 1 Overhead Ceiling Pendant Lamp
 *   5: B2-Lampu   (C5 | R2) -> Room 2 Overhead Ceiling Pendant Lamp
 * ============================================================================
 */

(function () {
  "use strict";

  const CAMERA_PRESETS = {
    overview: { theta: 0.30, phi: 1.16, radius: 15.6, target: [0, 1.35, 0.0] },
    room1:    { theta: -0.26, phi: 1.12, radius: 9.8,  target: [-2.55, 1.25, -0.35] },
    room2:    { theta: 0.26,  phi: 1.12, radius: 9.8,  target: [2.55, 1.25, -0.35] },
    top:      { theta: 0.0,   phi: 0.16, radius: 13.6, target: [0, 0.3, -0.25] }
  };

  let container = null;
  let scene, camera, renderer, raycaster;
  let animFrameId = null;
  let clock = null;
  let isDarkTheme = true;

  // Camera orbit state
  const camState = {
    theta: CAMERA_PRESETS.overview.theta,
    phi: CAMERA_PRESETS.overview.phi,
    radius: CAMERA_PRESETS.overview.radius,
    target: { x: 0, y: 0.95, z: 0.1 },
    goalTheta: CAMERA_PRESETS.overview.theta,
    goalPhi: CAMERA_PRESETS.overview.phi,
    goalRadius: CAMERA_PRESETS.overview.radius,
    goalTarget: { x: 0, y: 0.95, z: 0.1 }
  };

  let isDragging = false;
  let pointerDownPos = { x: 0, y: 0 };
  let lastPointer = { x: 0, y: 0 };
  let hoveredLoadIdx = -1;
  let hoveredRoomIdx = 0;
  let selectedLoadIdx = 0;
  let selectedRoomIdx = 0; // 0 = circuit mode, 1 = Room 1 selected, 2 = Room 2 selected
  let cinemaMode = false;
  let cinemaPaused = false;

  // Callbacks to app.js
  let callbacks = {
    onSelect: () => {},
    onSelectRoom: () => {},
    onToggle: () => {},
    onHover: () => {}
  };

  // Interactive 3D load handles (indexed 0..5) + clickable room surfaces
  const loadObjects = [];
  const clickableMeshes = [];
  const roomClickableMeshes = [];
  const roomHighlightMats = { 1: null, 2: null };
  const energyPulses = [];
  let pinLayerEl = null;
  const pinElements = [];

  // Dynamic theme & skyscraper sky references
  const themeRefs = {
    ambient: null,
    hemiLight: null,
    keyLight: null,
    rimLight: null,
    skyMat: null,
    daySkyTex: null,
    nightSkyTex: null,
    sunGroup: null,
    moonGroup: null,
    stars: null,
    clouds: [],
    cloudMat: null,
    skylineTowerMats: [],
    skylineDayTex: null,
    skylineNightTex: null,
    skylineBeacons: [],
    lowerTowerGlassMat: null,
    lowerTowerConcreteMat: null,
    upperTowerGroup: null,
    windowGlassMat: null,
    wallMats: [],
    wallEdgeMat: null,
    plinthMat: null,
    room1FloorMat: null,
    room2FloorMat: null,
    r1DayTex: null,
    r1NightTex: null,
    r2DayTex: null,
    r2NightTex: null
  };

  // Dynamic swappable 3D appliance slots for the 4 wall sockets (indices 0..3)
  const SOCKET_SLOTS = [
    { idx: 0, x: -3.55, z: -1.65, isDesk: true,  surfaceY: 0.92 },
    { idx: 1, x: -1.25, z: -1.65, isDesk: false, surfaceY: 0.06 },
    { idx: 2, x:  1.55, z: -1.65, isDesk: true,  surfaceY: 0.92 },
    { idx: 3, x:  3.85, z: -1.65, isDesk: false, surfaceY: 0.06 }
  ];
  const slotAnchors = [null, null, null, null];
  const slotAppliances = [null, null, null, null];

  const appliances = {
    dbStatusBar: null
  };

  // Current telemetry mirror (100% English)
  let liveLoads = [
    { id: 0, shortLabel: "R1 Sock 1", name: "Room 1 · Socket 1",     room: 1, type: "socket", isOn: false, current: 0, power: 0 },
    { id: 1, shortLabel: "R1 Sock 2", name: "Room 1 · Socket 2",     room: 1, type: "socket", isOn: false, current: 0, power: 0 },
    { id: 2, shortLabel: "R2 Sock 1", name: "Room 2 · Socket 1",     room: 2, type: "socket", isOn: false, current: 0, power: 0 },
    { id: 3, shortLabel: "R2 Sock 2", name: "Room 2 · Socket 2",     room: 2, type: "socket", isOn: false, current: 0, power: 0 },
    { id: 4, shortLabel: "R1 Lamp",   name: "Room 1 · Ceiling Lamp", room: 1, type: "lamp",   isOn: false, current: 0, power: 0 },
    { id: 5, shortLabel: "R2 Lamp",   name: "Room 2 · Ceiling Lamp", room: 2, type: "lamp",   isOn: false, current: 0, power: 0 }
  ];

  // ===================== MATERIAL HELPERS =====================

  function makeWoodTexture(baseHex, grainHex) {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle plank joints & fine grain
    ctx.strokeStyle = grainHex;
    ctx.globalAlpha = 0.22;
    for (let y = 0; y < 512; y += 64) {
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.08;
    for (let i = 0; i < 180; i++) {
      const y = (i * 29) % 512;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y + ((i % 3) - 1) * 2);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 3);
    return tex;
  }

  function tagClickable(mesh, loadIdx) {
    mesh.userData.loadIdx = loadIdx;
    clickableMeshes.push(mesh);
    return mesh;
  }

  function tagRoomArea(mesh, roomIdx) {
    mesh.userData.roomIdx = roomIdx;
    roomClickableMeshes.push(mesh);
    return mesh;
  }

  function makeSkyTexture(dark) {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 512;
    const ctx = canvas.getContext("2d");
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    if (dark) {
      grad.addColorStop(0.0, "#040814");
      grad.addColorStop(0.32, "#0a1630");
      grad.addColorStop(0.55, "#152b52");
      grad.addColorStop(0.72, "#1e3761");
      grad.addColorStop(1.0, "#0c1526");
    } else {
      grad.addColorStop(0.0, "#1d63dc");
      grad.addColorStop(0.28, "#4f9cf9");
      grad.addColorStop(0.54, "#a6dafc");
      grad.addColorStop(0.70, "#e5f4ff");
      grad.addColorStop(1.0, "#cbe6fb");
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 512);
    const tex = new THREE.CanvasTexture(canvas);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function makeSkylineFacadeTexture(dark) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 512;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = dark ? "#111a2c" : "#8da9c4";
    ctx.fillRect(0, 0, 256, 512);

    const cols = 8;
    const rows = 28;
    const cw = 256 / cols;
    const rh = 512 / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const seed = Math.sin(r * 12.9898 + c * 78.233) * 43758.5453;
        const rnd = seed - Math.floor(seed);
        if (dark) {
          if (rnd > 0.62) {
            ctx.fillStyle = rnd > 0.85 ? "#ffe3a3" : "#9dc3ff";
            ctx.globalAlpha = 0.55 + (rnd - 0.6) * 0.9;
          } else {
            ctx.fillStyle = "#1c2a44";
            ctx.globalAlpha = 0.7;
          }
        } else {
          ctx.fillStyle = rnd > 0.5 ? "#dbeeff" : "#b8d7f5";
          ctx.globalAlpha = 0.78;
        }
        ctx.fillRect(c * cw + 4, r * rh + 4, cw - 8, rh - 7);
      }
    }
    ctx.globalAlpha = 1.0;
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  // ===================== SCENE BUILDERS =====================

  function buildEnvironment() {
    // Atmospheric Sky Fog (no more dark Matrix void!)
    scene.fog = new THREE.FogExp2(isDarkTheme ? 0x101f3d : 0xd0e9fc, isDarkTheme ? 0.0115 : 0.0095);

    // 1. Procedural Full Sky Dome (radius 180 << camera.far 360 -> ZERO circular clipping!)
    themeRefs.daySkyTex = makeSkyTexture(false);
    themeRefs.nightSkyTex = makeSkyTexture(true);
    const skyGeo = new THREE.SphereGeometry(180, 36, 24);
    const skyMat = new THREE.MeshBasicMaterial({
      map: isDarkTheme ? themeRefs.nightSkyTex : themeRefs.daySkyTex,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false
    });
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    scene.add(skyDome);
    themeRefs.skyMat = skyMat;

    // 2. Day Sun + Golden Halo
    const sunGroup = new THREE.Group();
    sunGroup.position.set(24, 24, -36);
    const sunCore = new THREE.Mesh(
      new THREE.SphereGeometry(2.6, 24, 24),
      new THREE.MeshBasicMaterial({ color: 0xfff7d6, fog: false })
    );
    const sunHalo = new THREE.Mesh(
      new THREE.SphereGeometry(4.6, 24, 24),
      new THREE.MeshBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.28, fog: false })
    );
    sunGroup.add(sunCore, sunHalo);
    sunGroup.visible = !isDarkTheme;
    scene.add(sunGroup);
    themeRefs.sunGroup = sunGroup;

    // 3. Night Moon + Halo + Starfield
    const moonGroup = new THREE.Group();
    moonGroup.position.set(-22, 23, -38);
    const moonCore = new THREE.Mesh(
      new THREE.SphereGeometry(1.9, 24, 24),
      new THREE.MeshBasicMaterial({ color: 0xeaf2ff, fog: false })
    );
    const moonHalo = new THREE.Mesh(
      new THREE.SphereGeometry(3.7, 24, 24),
      new THREE.MeshBasicMaterial({ color: 0x93b4ff, transparent: true, opacity: 0.18, fog: false })
    );
    moonGroup.add(moonCore, moonHalo);
    moonGroup.visible = isDarkTheme;
    scene.add(moonGroup);
    themeRefs.moonGroup = moonGroup;

    // Twinkling Upper-Sky Starfield (Night Mode)
    const starCount = 460;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(0.12 + v * 0.88);
      const r = 74 + Math.random() * 14;
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi) - 2;
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xe6f0ff,
      size: 0.42,
      transparent: true,
      opacity: 0.85,
      fog: false
    });
    const stars = new THREE.Points(starGeo, starMat);
    stars.visible = isDarkTheme;
    scene.add(stars);
    themeRefs.stars = stars;

    // 4. Volumetric 3D Drifting Cloud Deck (above horizon & softly beneath tower)
    const cloudMat = new THREE.MeshStandardMaterial({
      color: isDarkTheme ? 0x26395c : 0xffffff,
      emissive: isDarkTheme ? 0x101c33 : 0xdfefff,
      emissiveIntensity: isDarkTheme ? 0.35 : 0.42,
      roughness: 0.95,
      metalness: 0.0,
      transparent: true,
      opacity: isDarkTheme ? 0.52 : 0.88
    });
    themeRefs.cloudMat = cloudMat;

    const cloudPuffGeo = new THREE.IcosahedronGeometry(1.0, 2);
    for (let i = 0; i < 28; i++) {
      const cloud = new THREE.Group();
      const puffs = 3 + (i % 4);
      for (let p = 0; p < puffs; p++) {
        const mesh = new THREE.Mesh(cloudPuffGeo, cloudMat);
        const sx = 1.6 + ((i + p * 3) % 4) * 0.55;
        const sy = 0.65 + (p % 2) * 0.35;
        const sz = 1.2 + ((i + p) % 3) * 0.45;
        mesh.scale.set(sx, sy, sz);
        mesh.position.set((p - (puffs - 1) / 2) * 1.45, (p % 2) * 0.35, ((p % 3) - 1) * 0.45);
        cloud.add(mesh);
      }

      const isLowerCloud = i < 12;
      const angle = (i / (isLowerCloud ? 12 : 16)) * Math.PI * 2 + (i % 3) * 0.25;
      const dist = isLowerCloud ? (16 + (i % 4) * 5.5) : (26 + (i % 5) * 6.5);
      cloud.position.set(
        Math.cos(angle) * dist,
        isLowerCloud ? (-4.5 - (i % 4) * 2.2) : (3.5 + (i % 5) * 2.6),
        Math.sin(angle) * dist - 6
      );
      cloud.userData = {
        speed: 0.22 + (i % 5) * 0.08,
        baseY: cloud.position.y,
        phase: i * 0.7
      };
      scene.add(cloud);
      themeRefs.clouds.push(cloud);
    }

    // 5. Distant High-Rise City Skyline Silhouettes
    themeRefs.skylineDayTex = makeSkylineFacadeTexture(false);
    themeRefs.skylineNightTex = makeSkylineFacadeTexture(true);

    const skylineGroup = new THREE.Group();
    for (let i = 0; i < 26; i++) {
      const angle = (i / 26) * Math.PI * 2;
      // Keep front camera viewing lane slightly lower/wider so office stays unobstructed
      const isFrontLane = Math.sin(angle) > 0.55 && Math.abs(Math.cos(angle)) < 0.6;
      const dist = isFrontLane ? 36 + (i % 3) * 5 : 22 + (i % 5) * 5.2;
      const width = 2.6 + (i % 4) * 1.1;
      const depth = 2.6 + ((i + 2) % 3) * 1.1;
      const height = isFrontLane ? (10 + (i % 4) * 2.5) : (16 + (i % 6) * 4.2);

      const mat = new THREE.MeshStandardMaterial({
        map: isDarkTheme ? themeRefs.skylineNightTex : themeRefs.skylineDayTex,
        emissiveMap: isDarkTheme ? themeRefs.skylineNightTex : null,
        emissive: isDarkTheme ? 0xffe4b5 : 0x000000,
        emissiveIntensity: isDarkTheme ? 0.58 : 0.0,
        color: isDarkTheme ? 0x3b4d70 : 0xdce8f5,
        roughness: 0.42,
        metalness: 0.28
      });
      themeRefs.skylineTowerMats.push(mat);

      const bldg = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), mat);
      const baseFloorY = -22;
      bldg.position.set(Math.cos(angle) * dist, baseFloorY + height / 2, Math.sin(angle) * dist - 4);
      skylineGroup.add(bldg);

      // Rooftop spire + red aviation beacon on taller distant towers
      if (height > 26) {
        const spire = new THREE.Mesh(
          new THREE.CylinderGeometry(0.05, 0.09, 2.6, 8),
          new THREE.MeshStandardMaterial({ color: 0x6b7280, metalness: 0.7, roughness: 0.3 })
        );
        spire.position.set(bldg.position.x, baseFloorY + height + 1.3, bldg.position.z);
        skylineGroup.add(spire);

        const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff453a, fog: false });
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), beaconMat);
        beacon.position.set(bldg.position.x, baseFloorY + height + 2.65, bldg.position.z);
        beacon.userData.phase = i * 1.1;
        beacon.visible = isDarkTheme;
        skylineGroup.add(beacon);
        themeRefs.skylineBeacons.push(beacon);
      }
    }
    scene.add(skylineGroup);

    // 6. Authentic Day vs Night Sky & Sun/Moon Lighting (balanced architectural contrast)
    const hemiLight = new THREE.HemisphereLight(
      isDarkTheme ? 0x2a457a : 0x8bc9ff,
      isDarkTheme ? 0x0d1220 : 0xb8a890,
      isDarkTheme ? 0.42 : 0.64
    );
    scene.add(hemiLight);

    const ambient = new THREE.AmbientLight(isDarkTheme ? 0x8ea9d8 : 0xfffdf8, isDarkTheme ? 0.24 : 0.26);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(isDarkTheme ? 0x9ec5ff : 0xfff5e0, isDarkTheme ? 0.56 : 0.98);
    keyLight.position.set(10, 14, 10);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 36;
    keyLight.shadow.camera.left = -9;
    keyLight.shadow.camera.right = 9;
    keyLight.shadow.camera.top = 8;
    keyLight.shadow.camera.bottom = -8;
    keyLight.shadow.bias = -0.0008;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(isDarkTheme ? 0x4d74cc : 0xbae6fd, isDarkTheme ? 0.38 : 0.32);
    rimLight.position.set(-10, 7, -8);
    scene.add(rimLight);

    themeRefs.hemiLight = hemiLight;
    themeRefs.ambient = ambient;
    themeRefs.keyLight = keyLight;
    themeRefs.rimLight = rimLight;
  }

  function buildOfficeArchitecture() {
    const officeGroup = new THREE.Group();

    // 1. High-Rise Skyscraper Floor Slab & Lower Tower Shaft (Penthouse Level 28)
    const plinthGeo = new THREE.BoxGeometry(11.2, 0.38, 6.6);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: isDarkTheme ? 0x1e222b : 0xe5e9f0,
      roughness: 0.65,
      metalness: 0.22
    });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.set(0, -0.19, 0);
    plinth.receiveShadow = true;
    officeGroup.add(plinth);
    themeRefs.plinthMat = plinthMat;

    // Skyscraper Lower Storeys descending beneath our 2-room floor
    const lowerConcreteMat = new THREE.MeshStandardMaterial({
      color: isDarkTheme ? 0x1b202b : 0xd7dee8,
      roughness: 0.68,
      metalness: 0.24
    });
    const lowerGlassMat = new THREE.MeshStandardMaterial({
      color: isDarkTheme ? 0x1d3154 : 0x7cb3e8,
      emissive: isDarkTheme ? 0x264478 : 0x1e40af,
      emissiveIntensity: isDarkTheme ? 0.42 : 0.08,
      roughness: 0.18,
      metalness: 0.65
    });
    themeRefs.lowerTowerConcreteMat = lowerConcreteMat;
    themeRefs.lowerTowerGlassMat = lowerGlassMat;

    const towerShaft = new THREE.Mesh(new THREE.BoxGeometry(10.85, 18.0, 6.25), lowerGlassMat);
    towerShaft.position.set(0, -9.38, 0);
    officeGroup.add(towerShaft);

    // 6 Concrete horizontal floor spandrel bands + structural corner columns below
    for (let f = 1; f <= 6; f++) {
      const band = new THREE.Mesh(new THREE.BoxGeometry(11.18, 0.32, 6.56), lowerConcreteMat);
      band.position.set(0, -0.2 - f * 2.8, 0);
      officeGroup.add(band);
    }
    [[-5.45, -3.15], [5.45, -3.15], [-5.45, 3.15], [5.45, 3.15]].forEach(([cx, cz]) => {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.36, 18.4, 0.36), lowerConcreteMat);
      col.position.set(cx, -9.2, cz);
      officeGroup.add(col);
    });

    // Upper Skyscraper Floors rising ABOVE our mid-tower office suite (Level 19–25)
    // Auto-hides smoothly in Top Plan bird's-eye camera so you can still see inside from straight above!
    const upperTowerGroup = new THREE.Group();
    const ceilingSlab = new THREE.Mesh(new THREE.BoxGeometry(11.2, 0.34, 6.6), plinthMat);
    ceilingSlab.position.set(0, 3.32, 0);
    ceilingSlab.castShadow = true;
    ceilingSlab.receiveShadow = true;
    upperTowerGroup.add(ceilingSlab);

    const upperTrim = new THREE.Mesh(
      new THREE.BoxGeometry(11.24, 0.05, 0.06),
      new THREE.MeshStandardMaterial({ color: 0x3d63dd, emissive: 0x3d63dd, emissiveIntensity: 0.75, roughness: 0.25 })
    );
    upperTrim.position.set(0, 3.16, 3.31);
    upperTowerGroup.add(upperTrim);

    const upperShaftHeight = 16.8; // 6 upper floors above us
    const upperShaft = new THREE.Mesh(new THREE.BoxGeometry(10.85, upperShaftHeight, 6.25), lowerGlassMat);
    upperShaft.position.set(0, 3.49 + upperShaftHeight / 2, 0);
    upperTowerGroup.add(upperShaft);

    // Horizontal concrete spandrel bands + glass vertical facade mullions on upper floors
    for (let f = 1; f <= 6; f++) {
      const uBand = new THREE.Mesh(new THREE.BoxGeometry(11.18, 0.32, 6.56), lowerConcreteMat);
      uBand.position.set(0, 3.32 + f * 2.8, 0);
      upperTowerGroup.add(uBand);
    }
    [[-5.45, -3.15], [5.45, -3.15], [-5.45, 3.15], [5.45, 3.15]].forEach(([cx, cz]) => {
      const uCol = new THREE.Mesh(new THREE.BoxGeometry(0.36, upperShaftHeight + 0.5, 0.36), lowerConcreteMat);
      uCol.position.set(cx, 3.45 + upperShaftHeight / 2, cz);
      upperTowerGroup.add(uCol);
    });
    // Vertical architectural curtain-wall ribs on front & back of upper + lower tower
    [-3.6, -1.8, 0, 1.8, 3.6].forEach((rx) => {
      const upperRibFront = new THREE.Mesh(new THREE.BoxGeometry(0.10, upperShaftHeight, 0.12), lowerConcreteMat);
      upperRibFront.position.set(rx, 3.49 + upperShaftHeight / 2, 3.14);
      upperTowerGroup.add(upperRibFront);

      const lowerRibFront = new THREE.Mesh(new THREE.BoxGeometry(0.10, 18.0, 0.12), lowerConcreteMat);
      lowerRibFront.position.set(rx, -9.38, 3.14);
      officeGroup.add(lowerRibFront);
    });
    officeGroup.add(upperTowerGroup);
    themeRefs.upperTowerGroup = upperTowerGroup;

    // Subtle Royal Blue architectural cornice trim along front edge of our mid-tower floor
    const trimMesh = new THREE.Mesh(
      new THREE.BoxGeometry(11.24, 0.05, 0.06),
      new THREE.MeshStandardMaterial({ color: 0x3d63dd, emissive: 0x3d63dd, emissiveIntensity: 0.75, roughness: 0.25 })
    );
    trimMesh.position.set(0, -0.02, 3.31);
    officeGroup.add(trimMesh);

    // 2. Room Floors (Warm Oak Room 1 + Modern Slate Room 2, rich Day & Night contrast)
    themeRefs.r1DayTex = makeWoodTexture("#c6a47e", "#9b7b57");
    themeRefs.r1NightTex = makeWoodTexture("#56483b", "#332a22");
    themeRefs.r2DayTex = makeWoodTexture("#9aa7b8", "#788598");
    themeRefs.r2NightTex = makeWoodTexture("#3c424d", "#252931");

    const r1FloorMat = new THREE.MeshStandardMaterial({
      map: isDarkTheme ? themeRefs.r1NightTex : themeRefs.r1DayTex,
      roughness: 0.72,
      metalness: 0.05
    });
    const r2FloorMat = new THREE.MeshStandardMaterial({
      map: isDarkTheme ? themeRefs.r2NightTex : themeRefs.r2DayTex,
      roughness: 0.68,
      metalness: 0.08
    });
    themeRefs.room1FloorMat = r1FloorMat;
    themeRefs.room2FloorMat = r2FloorMat;

    const r1Floor = new THREE.Mesh(new THREE.BoxGeometry(5.25, 0.06, 6.0), r1FloorMat);
    r1Floor.position.set(-2.65, 0.03, 0);
    r1Floor.receiveShadow = true;
    tagRoomArea(r1Floor, 1);
    officeGroup.add(r1Floor);

    const r2Floor = new THREE.Mesh(new THREE.BoxGeometry(5.25, 0.06, 6.0), r2FloorMat);
    r2Floor.position.set(2.65, 0.03, 0);
    r2Floor.receiveShadow = true;
    tagRoomArea(r2Floor, 2);
    officeGroup.add(r2Floor);

    // Subtle Royal Blue glowing floor outline for Room 1 & Room 2 selection feedback
    [1, 2].forEach((rm) => {
      const cx = rm === 1 ? -2.65 : 2.65;
      const frameMat = new THREE.MeshBasicMaterial({
        color: 0x3d63dd,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide
      });
      const borderGrp = new THREE.Group();
      borderGrp.position.set(cx, 0.068, 0);
      const tW = 0.09;
      const topBar = new THREE.Mesh(new THREE.PlaneGeometry(5.12, tW), frameMat);
      topBar.rotation.x = -Math.PI / 2; topBar.position.z = -2.90;
      const botBar = new THREE.Mesh(new THREE.PlaneGeometry(5.12, tW), frameMat);
      botBar.rotation.x = -Math.PI / 2; botBar.position.z = 2.90;
      const lBar = new THREE.Mesh(new THREE.PlaneGeometry(tW, 5.88), frameMat);
      lBar.rotation.x = -Math.PI / 2; lBar.position.x = -2.52;
      const rBar = new THREE.Mesh(new THREE.PlaneGeometry(tW, 5.88), frameMat);
      rBar.rotation.x = -Math.PI / 2; rBar.position.x = 2.52;
      borderGrp.add(topBar, botBar, lBar, rBar);
      officeGroup.add(borderGrp);
      roomHighlightMats[rm] = frameMat;
    });

    // 3. Architectural High-Rise Walls with Panoramic Skyscraper Windows!
    const wallMat = new THREE.MeshStandardMaterial({
      color: isDarkTheme ? 0x262a33 : 0xf6f8fc,
      roughness: 0.82,
      metalness: 0.04
    });
    const wallEdgeMat = new THREE.MeshStandardMaterial({
      color: isDarkTheme ? 0x393e4a : 0xd2dae6,
      roughness: 0.52,
      metalness: 0.25
    });
    const windowGlassMat = new THREE.MeshPhysicalMaterial({
      color: isDarkTheme ? 0x7aa2f7 : 0xdbeeff,
      transparent: true,
      opacity: isDarkTheme ? 0.16 : 0.22,
      roughness: 0.08,
      metalness: 0.15
    });
    themeRefs.wallMats.push(wallMat);
    themeRefs.wallEdgeMat = wallEdgeMat;
    themeRefs.windowGlassMat = windowGlassMat;

    const mullionMat = new THREE.MeshStandardMaterial({ color: 0x242832, roughness: 0.35, metalness: 0.72 });

    // Back wall: Solid lower utility wall (y=0..2.38) for DB box & 4 sockets + Panoramic clerestory glass strip above (y=2.38..3.12)!
    const backWallLower = new THREE.Mesh(new THREE.BoxGeometry(10.7, 2.38, 0.18), wallMat);
    backWallLower.position.set(0, 1.19, -3.0);
    backWallLower.receiveShadow = true;
    backWallLower.castShadow = true;
    officeGroup.add(backWallLower);

    const backClerestory = new THREE.Mesh(new THREE.BoxGeometry(10.4, 0.68, 0.06), windowGlassMat);
    backClerestory.position.set(0, 2.74, -3.0);
    officeGroup.add(backClerestory);

    [-5.26, -2.65, 0, 2.65, 5.26].forEach((mx) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.76, 0.14), mullionMat);
      post.position.set(mx, 2.74, -3.0);
      officeGroup.add(post);
    });

    // Left outer wall (Room 1): Low sill + Giant Panoramic Skyscraper Window looking out at sky & clouds!
    const leftSill = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.56, 6.18), wallMat);
    leftSill.position.set(-5.26, 0.28, 0);
    leftSill.receiveShadow = true;
    officeGroup.add(leftSill);

    const leftWindow = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.52, 5.9), windowGlassMat);
    leftWindow.position.set(-5.26, 1.82, 0);
    officeGroup.add(leftWindow);

    [-3.0, -1.0, 1.0, 3.0].forEach((mz) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.12, 0.10), mullionMat);
      m.position.set(-5.26, 1.56, mz);
      officeGroup.add(m);
    });

    // Right outer wall (Room 2): Low sill + Giant Panoramic Skyscraper Window!
    const rightSill = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.56, 6.18), wallMat);
    rightSill.position.set(5.26, 0.28, 0);
    rightSill.receiveShadow = true;
    officeGroup.add(rightSill);

    const rightWindow = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.52, 5.9), windowGlassMat);
    rightWindow.position.set(5.26, 1.82, 0);
    officeGroup.add(rightWindow);

    [-3.0, -1.0, 1.0, 3.0].forEach((mz) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.12, 0.10), mullionMat);
      m.position.set(5.26, 1.56, mz);
      officeGroup.add(m);
    });

    // Sleek rooftop perimeter frame cap strips
    const backCap = new THREE.Mesh(new THREE.BoxGeometry(10.74, 0.08, 0.22), wallEdgeMat);
    backCap.position.set(0, 3.12, -3.0);
    officeGroup.add(backCap);
    const leftCap = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.08, 6.20), wallEdgeMat);
    leftCap.position.set(-5.26, 3.12, 0);
    officeGroup.add(leftCap);
    const rightCap = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.08, 6.20), wallEdgeMat);
    rightCap.position.set(5.26, 3.12, 0);
    officeGroup.add(rightCap);

    // 4. Center Frosted-Glass Partition Wall (Separating Room 1 & Room 2)
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x2a2d35, roughness: 0.35, metalness: 0.72 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xbdd1ff,
      transparent: true,
      opacity: 0.18,
      roughness: 0.18,
      metalness: 0.05,
      transmission: 0.35
    });

    // Partition glass (from z = -2.9 to z = 1.2, leaving clean open passage in front)
    const glassPane = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.85, 4.1), glassMat);
    glassPane.position.set(0, 1.5, -0.85);
    officeGroup.add(glassPane);

    // Aluminum mullions for partition
    const mullionPositions = [-2.88, -1.5, -0.1, 1.2];
    mullionPositions.forEach((zPos) => {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 3.05, 0.08), frameMat);
      post.position.set(0, 1.52, zPos);
      officeGroup.add(post);
    });
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 4.18), frameMat);
    topRail.position.set(0, 3.02, -0.85);
    officeGroup.add(topRail);

    // Subtle Ceiling Rail Beams holding the 2 overhead lamps
    const beamMat = new THREE.MeshStandardMaterial({ color: 0x2c2f38, roughness: 0.45, metalness: 0.65 });
    const ceilingRail = new THREE.Mesh(new THREE.BoxGeometry(10.4, 0.07, 0.12), beamMat);
    ceilingRail.position.set(0, 3.08, -0.25);
    officeGroup.add(ceilingRail);

    // 5. Central WattsOn Smart Distribution Board (DB Box) on Back Wall
    const dbGroup = new THREE.Group();
    dbGroup.position.set(0, 2.05, -2.84);

    const dbBody = new THREE.Mesh(
      new THREE.BoxGeometry(0.92, 0.62, 0.16),
      new THREE.MeshStandardMaterial({ color: 0x1a1c22, roughness: 0.35, metalness: 0.55 })
    );
    dbGroup.add(dbBody);

    const dbFace = new THREE.Mesh(
      new THREE.BoxGeometry(0.84, 0.52, 0.02),
      new THREE.MeshStandardMaterial({ color: 0x111216, roughness: 0.25, metalness: 0.4 })
    );
    dbFace.position.z = 0.082;
    dbGroup.add(dbFace);

    const dbBarMat = new THREE.MeshStandardMaterial({
      color: 0x3d63dd,
      emissive: 0x3d63dd,
      emissiveIntensity: 1.2,
      roughness: 0.2
    });
    const dbBar = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.06, 0.025), dbBarMat);
    dbBar.position.set(0, 0.14, 0.09);
    dbGroup.add(dbBar);
    appliances.dbStatusBar = dbBarMat;

    // 6 miniature breaker LEDs on DB box
    for (let i = 0; i < 6; i++) {
      const led = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.12, 0.025),
        new THREE.MeshStandardMaterial({ color: 0x393a40, roughness: 0.4 })
      );
      led.position.set(-0.28 + i * 0.112, -0.06, 0.09);
      dbGroup.add(led);
    }
    officeGroup.add(dbGroup);

    // 6. Clean Room 1 & Room 2 Desks + Chairs + Dynamic Appliance Anchors
    buildRoom1Furniture(officeGroup);
    buildRoom2Furniture(officeGroup);

    // Mount 4 dynamic swappable appliance anchors (one per wall socket)
    SOCKET_SLOTS.forEach((slot) => {
      const anchor = new THREE.Group();
      anchor.position.set(slot.x, 0, slot.z);
      officeGroup.add(anchor);
      slotAnchors[slot.idx] = anchor;
    });

    scene.add(officeGroup);
  }

  function untagDynamicClickables(loadIdx) {
    for (let i = clickableMeshes.length - 1; i >= 0; i--) {
      if (clickableMeshes[i].userData.loadIdx === loadIdx && clickableMeshes[i].userData.isDynamicAppliance) {
        clickableMeshes.splice(i, 1);
      }
    }
  }

  function tagDynamicClickable(mesh, loadIdx) {
    mesh.userData.loadIdx = loadIdx;
    mesh.userData.isDynamicAppliance = true;
    clickableMeshes.push(mesh);
    return mesh;
  }

  function buildPedestalTable(parent, loadIdx) {
    const legMat = new THREE.MeshStandardMaterial({ color: 0x22242a, roughness: 0.4, metalness: 0.65 });
    const topMat = new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.55, metalness: 0.12 });
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.05, 24), topMat);
    top.position.y = 0.56;
    top.castShadow = true;
    top.receiveShadow = true;
    tagDynamicClickable(top, loadIdx);
    parent.add(top);

    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.52, 12), legMat);
    stem.position.y = 0.30;
    parent.add(stem);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.30, 0.04, 20), legMat);
    base.position.y = 0.08;
    parent.add(base);
    return 0.585;
  }

  function createApplianceModel(type, slotIdx) {
    const slot = SOCKET_SLOTS[slotIdx];
    const grp = new THREE.Group();
    const legMat = new THREE.MeshStandardMaterial({ color: 0x22242a, roughness: 0.4, metalness: 0.65 });

    if (!type || type === "none") {
      return { group: grp, update: null };
    }

    // Determine resting surface Y (floor appliances stand on floor if non-desk slot, else compact on desk)
    let baseY = slot.surfaceY;
    const isTabletopItem = ["laptop", "phone", "hairdryer", "kettle", "monitor"].includes(type);
    if (!slot.isDesk && isTabletopItem) {
      baseY = buildPedestalTable(grp, slotIdx);
    }

    if (type === "fan") {
      // Stand Fan (full height on floor slot, compact desk fan on desk slot)
      const isCompact = slot.isDesk;
      const fanGrp = new THREE.Group();
      fanGrp.position.y = baseY;

      const poleH = isCompact ? 0.38 : 1.32;
      const radius = isCompact ? 0.28 : 0.42;

      const fanBase = new THREE.Mesh(
        new THREE.CylinderGeometry(isCompact ? 0.18 : 0.32, isCompact ? 0.21 : 0.36, 0.05, 20),
        legMat
      );
      fanBase.position.y = 0.025;
      fanBase.castShadow = true;
      tagDynamicClickable(fanBase, slotIdx);
      fanGrp.add(fanBase);

      const fanPole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, poleH, 12), legMat);
      fanPole.position.y = poleH / 2 + 0.03;
      fanPole.castShadow = true;
      fanGrp.add(fanPole);

      const headY = poleH + 0.08;
      const motor = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.11, 0.20, 16),
        new THREE.MeshStandardMaterial({ color: 0x1b1d24, roughness: 0.4, metalness: 0.5 })
      );
      motor.rotation.x = Math.PI / 2;
      motor.position.set(0, headY, -0.05);
      tagDynamicClickable(motor, slotIdx);
      fanGrp.add(motor);

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(radius, 0.022, 10, 28),
        new THREE.MeshStandardMaterial({ color: 0x525763, roughness: 0.35, metalness: 0.75 })
      );
      ring.position.set(0, headY, 0.08);
      tagDynamicClickable(ring, slotIdx);
      fanGrp.add(ring);

      const bladePivot = new THREE.Group();
      bladePivot.position.set(0, headY, 0.07);
      const bladeMat = new THREE.MeshStandardMaterial({ color: 0x87a5ef, roughness: 0.35, metalness: 0.3 });
      for (let i = 0; i < 3; i++) {
        const holder = new THREE.Group();
        holder.rotation.z = (i * Math.PI * 2) / 3;
        const blade = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.26, radius * 0.80, 0.018), bladeMat);
        blade.position.y = radius * 0.42;
        blade.rotation.y = 0.22;
        tagDynamicClickable(blade, slotIdx);
        holder.add(blade);
        bladePivot.add(holder);
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 14), legMat);
      hub.rotation.x = Math.PI / 2;
      bladePivot.add(hub);
      fanGrp.add(bladePivot);
      grp.add(fanGrp);

      let spinSpeed = 0;
      return {
        group: grp,
        update(dt, _t, isOn, current) {
          const target = isOn ? (7.5 + Math.min(current * 14, 14)) : 0.0;
          spinSpeed += (target - spinSpeed) * (1 - Math.exp(-2.8 * dt));
          bladePivot.rotation.z -= spinSpeed * dt;
        }
      };
    }

    if (type === "laptop") {
      // Open Sleek Aluminum Laptop + Charger Brick
      const lap = new THREE.Group();
      lap.position.y = baseY;

      const bodyMat = new THREE.MeshStandardMaterial({ color: 0xd0d5df, roughness: 0.28, metalness: 0.72 });
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.028, 0.46), bodyMat);
      base.position.set(0, 0.014, 0.04);
      base.castShadow = true;
      tagDynamicClickable(base, slotIdx);
      lap.add(base);

      const kbArea = new THREE.Mesh(
        new THREE.BoxGeometry(0.56, 0.008, 0.24),
        new THREE.MeshStandardMaterial({ color: 0x1c1e24, roughness: 0.7 })
      );
      kbArea.position.set(0, 0.03, 0.01);
      lap.add(kbArea);

      const lidGroup = new THREE.Group();
      lidGroup.position.set(0, 0.025, -0.18);
      lidGroup.rotation.x = -0.22;

      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.44, 0.02), bodyMat);
      lid.position.y = 0.22;
      lid.castShadow = true;
      tagDynamicClickable(lid, slotIdx);
      lidGroup.add(lid);

      const screenMat = new THREE.MeshStandardMaterial({
        color: 0x10141e,
        emissive: 0x3d63dd,
        emissiveIntensity: 0.0,
        roughness: 0.15
      });
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.38), screenMat);
      screen.position.set(0, 0.22, 0.012);
      tagDynamicClickable(screen, slotIdx);
      lidGroup.add(screen);
      lap.add(lidGroup);

      // Power adapter brick + charging LED
      const brick = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.05, 0.14),
        new THREE.MeshStandardMaterial({ color: 0xf4f5f8, roughness: 0.35 })
      );
      brick.position.set(0.46, 0.025, -0.06);
      lap.add(brick);

      const ledMat = new THREE.MeshStandardMaterial({ color: 0x46484f, emissive: 0x32d74b, emissiveIntensity: 0 });
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 10), ledMat);
      led.position.set(0.46, 0.055, -0.06);
      lap.add(led);

      grp.add(lap);
      return {
        group: grp,
        update(_dt, t, isOn) {
          screenMat.emissiveIntensity += ((isOn ? 0.95 : 0.0) - screenMat.emissiveIntensity) * 0.14;
          ledMat.emissiveIntensity = isOn ? (1.0 + Math.sin(t * 4) * 0.35) : 0;
        }
      };
    }

    if (type === "phone") {
      // Smartphone on Wireless/Fast Charging Stand
      const dockGrp = new THREE.Group();
      dockGrp.position.y = baseY;

      const dockBase = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.20, 0.04, 24),
        new THREE.MeshStandardMaterial({ color: 0x22252e, roughness: 0.35, metalness: 0.55 })
      );
      dockBase.position.y = 0.02;
      tagDynamicClickable(dockBase, slotIdx);
      dockGrp.add(dockBase);

      const ringMat = new THREE.MeshStandardMaterial({ color: 0x393a40, emissive: 0x32d74b, emissiveIntensity: 0 });
      const dockRing = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.014, 10, 28), ringMat);
      dockRing.rotation.x = Math.PI / 2;
      dockRing.position.y = 0.03;
      dockGrp.add(dockRing);

      const phoneHolder = new THREE.Group();
      phoneHolder.position.set(0, 0.20, 0);
      phoneHolder.rotation.x = -0.28;

      const phoneBody = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.34, 0.025),
        new THREE.MeshStandardMaterial({ color: 0x181b22, roughness: 0.25, metalness: 0.7 })
      );
      phoneBody.castShadow = true;
      tagDynamicClickable(phoneBody, slotIdx);
      phoneHolder.add(phoneBody);

      const screenMat = new THREE.MeshStandardMaterial({
        color: 0x0e1118,
        emissive: 0x32d74b,
        emissiveIntensity: 0.0,
        roughness: 0.15
      });
      const phoneScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.155, 0.305), screenMat);
      phoneScreen.position.z = 0.014;
      tagDynamicClickable(phoneScreen, slotIdx);
      phoneHolder.add(phoneScreen);

      dockGrp.add(phoneHolder);
      grp.add(dockGrp);

      return {
        group: grp,
        update(_dt, t, isOn) {
          const pulse = isOn ? (0.75 + Math.sin(t * 3.5) * 0.25) : 0;
          screenMat.emissiveIntensity += (pulse - screenMat.emissiveIntensity) * 0.15;
          ringMat.emissiveIntensity += ((isOn ? 1.4 : 0) - ringMat.emissiveIntensity) * 0.15;
        }
      };
    }

    if (type === "hairdryer") {
      // Modern Salon Hair Dryer on Stand with Glowing Heat Coil & Warm Air Rings
      const hd = new THREE.Group();
      hd.position.y = baseY;

      const standBase = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.04, 20), legMat);
      standBase.position.y = 0.02;
      hd.add(standBase);

      const bodyMat = new THREE.MeshStandardMaterial({ color: 0x282c36, roughness: 0.32, metalness: 0.55 });
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.048, 0.30, 14), bodyMat);
      handle.position.set(0, 0.18, 0);
      handle.rotation.z = -0.15;
      tagDynamicClickable(handle, slotIdx);
      hd.add(handle);

      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.105, 0.42, 20), bodyMat);
      barrel.rotation.z = Math.PI / 2;
      barrel.position.set(0.06, 0.34, 0);
      barrel.castShadow = true;
      tagDynamicClickable(barrel, slotIdx);
      hd.add(barrel);

      const nozzle = new THREE.Mesh(
        new THREE.CylinderGeometry(0.065, 0.085, 0.12, 18),
        new THREE.MeshStandardMaterial({ color: 0x16181e, roughness: 0.4, metalness: 0.6 })
      );
      nozzle.rotation.z = Math.PI / 2;
      nozzle.position.set(0.32, 0.34, 0);
      hd.add(nozzle);

      // Glowing heating element coil inside nozzle
      const coilMat = new THREE.MeshStandardMaterial({
        color: 0x46484f,
        emissive: 0xff5a1f,
        emissiveIntensity: 0.0,
        roughness: 0.25
      });
      const coil = new THREE.Mesh(new THREE.CircleGeometry(0.058, 16), coilMat);
      coil.rotation.y = Math.PI / 2;
      coil.position.set(0.382, 0.34, 0);
      hd.add(coil);

      const airRings = [];
      for (let i = 0; i < 3; i++) {
        const rMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0, side: THREE.DoubleSide });
        const r = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.075, 20), rMat);
        r.rotation.y = Math.PI / 2;
        r.position.set(0.44 + i * 0.16, 0.34, 0);
        r.userData.phase = i / 3;
        hd.add(r);
        airRings.push(r);
      }

      grp.add(hd);
      return {
        group: grp,
        update(_dt, t, isOn) {
          coilMat.emissiveIntensity += ((isOn ? 2.2 : 0) - coilMat.emissiveIntensity) * 0.15;
          airRings.forEach((r) => {
            if (isOn) {
              const c = (t * 1.6 + r.userData.phase) % 1;
              r.position.x = 0.40 + c * 0.55;
              const s = 0.8 + c * 1.1;
              r.scale.set(s, s, 1);
              r.material.opacity = Math.sin(c * Math.PI) * 0.55;
            } else {
              r.material.opacity *= 0.84;
            }
          });
        }
      };
    }

    if (type === "kettle") {
      // Electric Kettle / Water Heater with Glowing Boil Base & Rising Steam Rings
      const kt = new THREE.Group();
      kt.position.y = baseY;

      const powerBase = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.04, 24), legMat);
      powerBase.position.y = 0.02;
      tagDynamicClickable(powerBase, slotIdx);
      kt.add(powerBase);

      const boilRingMat = new THREE.MeshStandardMaterial({ color: 0x393a40, emissive: 0xff453a, emissiveIntensity: 0 });
      const boilRing = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.016, 10, 28), boilRingMat);
      boilRing.rotation.x = Math.PI / 2;
      boilRing.position.y = 0.042;
      kt.add(boilRing);

      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.20, 0.44, 24),
        new THREE.MeshStandardMaterial({ color: 0xd9dde6, roughness: 0.22, metalness: 0.78 })
      );
      body.position.y = 0.26;
      body.castShadow = true;
      tagDynamicClickable(body, slotIdx);
      kt.add(body);

      const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.155, 0.04, 24), legMat);
      lid.position.y = 0.49;
      kt.add(lid);

      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.022, 10, 20, Math.PI), legMat);
      handle.rotation.z = -Math.PI / 2;
      handle.position.set(0.18, 0.28, 0);
      kt.add(handle);

      const steamRings = [];
      for (let i = 0; i < 3; i++) {
        const sMat = new THREE.MeshBasicMaterial({ color: 0xe2ecff, transparent: true, opacity: 0, side: THREE.DoubleSide });
        const s = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.10, 20), sMat);
        s.rotation.x = -Math.PI / 2;
        s.position.set(0, 0.56, 0);
        s.userData.phase = i / 3;
        kt.add(s);
        steamRings.push(s);
      }

      grp.add(kt);
      return {
        group: grp,
        update(_dt, t, isOn) {
          boilRingMat.emissiveIntensity += ((isOn ? 1.8 : 0) - boilRingMat.emissiveIntensity) * 0.14;
          steamRings.forEach((s) => {
            if (isOn) {
              const c = (t * 0.85 + s.userData.phase) % 1;
              s.position.y = 0.54 + c * 0.58;
              const sc = 0.7 + c * 1.1;
              s.scale.set(sc, sc, 1);
              s.material.opacity = Math.sin(c * Math.PI) * 0.52;
            } else {
              s.material.opacity *= 0.86;
            }
          });
        }
      };
    }

    if (type === "monitor") {
      // Desktop Ultrawide Monitor & Keyboard
      const mon = new THREE.Group();
      mon.position.y = baseY;

      const stand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.26, 0.08), legMat);
      stand.position.set(0, 0.13, -0.14);
      mon.add(stand);

      const monBody = new THREE.Mesh(
        new THREE.BoxGeometry(1.06, 0.52, 0.05),
        new THREE.MeshStandardMaterial({ color: 0x181a20, roughness: 0.35, metalness: 0.5 })
      );
      monBody.position.set(0, 0.40, -0.14);
      monBody.castShadow = true;
      tagDynamicClickable(monBody, slotIdx);
      mon.add(monBody);

      const screenMat = new THREE.MeshStandardMaterial({
        color: 0x11141c,
        emissive: 0x3d63dd,
        emissiveIntensity: 0.0,
        roughness: 0.2
      });
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.98, 0.44), screenMat);
      screen.position.set(0, 0.40, -0.112);
      tagDynamicClickable(screen, slotIdx);
      mon.add(screen);

      const kb = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.024, 0.16), legMat);
      kb.position.set(0, 0.012, 0.18);
      mon.add(kb);

      grp.add(mon);
      return {
        group: grp,
        update(_dt, _t, isOn) {
          screenMat.emissiveIntensity += ((isOn ? 0.95 : 0.0) - screenMat.emissiveIntensity) * 0.14;
        }
      };
    }

    if (type === "purifier") {
      // Cylindrical Smart Air Purifier with LED Ring & Rising Clean Airflow
      const unit = new THREE.Group();
      unit.position.y = baseY;
      const scale = slot.isDesk ? 0.56 : 1.0;
      unit.scale.set(scale, scale, scale);

      const tower = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.36, 1.10, 24),
        new THREE.MeshStandardMaterial({ color: 0xd8dbe4, roughness: 0.38, metalness: 0.15 })
      );
      tower.position.y = 0.55;
      tower.castShadow = true;
      tagDynamicClickable(tower, slotIdx);
      unit.add(tower);

      const grille = new THREE.Mesh(
        new THREE.CylinderGeometry(0.30, 0.30, 0.04, 24),
        new THREE.MeshStandardMaterial({ color: 0x1b1d24, roughness: 0.5, metalness: 0.5 })
      );
      grille.position.y = 1.11;
      tagDynamicClickable(grille, slotIdx);
      unit.add(grille);

      const ringMat = new THREE.MeshStandardMaterial({ color: 0x393a40, emissive: 0x32d74b, emissiveIntensity: 0 });
      const statusRing = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.022, 10, 32), ringMat);
      statusRing.rotation.x = Math.PI / 2;
      statusRing.position.y = 1.11;
      unit.add(statusRing);

      const airRings = [];
      for (let i = 0; i < 3; i++) {
        const pMat = new THREE.MeshBasicMaterial({ color: 0x87a5ef, transparent: true, opacity: 0, side: THREE.DoubleSide });
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.14, 0.18, 24), pMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 1.18;
        ring.userData.phase = i / 3;
        unit.add(ring);
        airRings.push(ring);
      }

      grp.add(unit);
      return {
        group: grp,
        update(_dt, t, isOn) {
          ringMat.emissiveIntensity += ((isOn ? 1.3 : 0) - ringMat.emissiveIntensity) * 0.14;
          ringMat.color.setHex(isOn ? 0x32d74b : 0x393a40);
          airRings.forEach((r) => {
            if (isOn) {
              const c = (t * 0.65 + r.userData.phase) % 1;
              r.position.y = 1.16 + c * 0.72;
              const s = 0.8 + c * 0.7;
              r.scale.set(s, s, 1);
              r.material.opacity = Math.sin(c * Math.PI) * 0.48;
            } else {
              r.material.opacity *= 0.86;
            }
          });
        }
      };
    }

    return { group: grp, update: null };
  }

  function setSocketAppliance(slotIdx, applianceType) {
    if (slotIdx < 0 || slotIdx > 3 || !slotAnchors[slotIdx]) return;
    const anchor = slotAnchors[slotIdx];
    while (anchor.children.length > 0) {
      anchor.remove(anchor.children[0]);
    }
    untagDynamicClickables(slotIdx);

    const built = createApplianceModel(applianceType, slotIdx);
    anchor.add(built.group);
    slotAppliances[slotIdx] = built;
  }

  function buildRoom1Furniture(parent) {
    const deskTopMat = new THREE.MeshStandardMaterial({ color: 0x9b8265, roughness: 0.62, metalness: 0.05 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x22242a, roughness: 0.4, metalness: 0.65 });

    // Clean Workstation Desk & Chair (Room 1) — clicking desk/chair inspects Room 1
    const desk = new THREE.Group();
    desk.position.set(-3.55, 0, -1.65);

    const top = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.08, 1.05), deskTopMat);
    top.position.y = 0.88;
    top.castShadow = true;
    top.receiveShadow = true;
    tagRoomArea(top, 1);
    desk.add(top);

    [[-0.98, -0.45], [0.98, -0.45], [-0.98, 0.45], [0.98, 0.45]].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.86, 0.06), legMat);
      leg.position.set(lx, 0.43, lz);
      leg.castShadow = true;
      desk.add(leg);
    });

    const chairMat = new THREE.MeshStandardMaterial({ color: 0x2f333d, roughness: 0.8 });
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.08, 0.58), chairMat);
    seat.position.set(0, 0.52, 0.85);
    seat.castShadow = true;
    desk.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.62, 0.08), chairMat);
    back.position.set(0, 0.86, 1.12);
    back.castShadow = true;
    desk.add(back);
    const chairStem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.48, 10), legMat);
    chairStem.position.set(0, 0.24, 0.85);
    desk.add(chairStem);
    const chairBase = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.05, 16), legMat);
    chairBase.position.set(0, 0.04, 0.85);
    desk.add(chairBase);

    parent.add(desk);
  }

  function buildRoom2Furniture(parent) {
    const deskMat = new THREE.MeshStandardMaterial({ color: 0x434954, roughness: 0.55, metalness: 0.15 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x1f2128, roughness: 0.4, metalness: 0.65 });

    // Clean Studio Desk & Chair (Room 2) — clicking desk/chair inspects Room 2
    const desk = new THREE.Group();
    desk.position.set(1.55, 0, -1.65);

    const top = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.08, 1.05), deskMat);
    top.position.y = 0.88;
    top.castShadow = true;
    top.receiveShadow = true;
    tagRoomArea(top, 2);
    desk.add(top);

    [[-0.88, -0.44], [0.88, -0.44], [-0.88, 0.44], [0.88, 0.44]].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.86, 0.06), legMat);
      leg.position.set(lx, 0.43, lz);
      leg.castShadow = true;
      desk.add(leg);
    });

    const chairMat = new THREE.MeshStandardMaterial({ color: 0x2f333d, roughness: 0.8 });
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.08, 0.54), chairMat);
    seat.position.set(0, 0.52, 0.82);
    desk.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.58, 0.08), chairMat);
    back.position.set(0, 0.84, 1.08);
    desk.add(back);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.48, 10), legMat);
    stem.position.set(0, 0.24, 0.82);
    desk.add(stem);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.32, 0.05, 16), legMat);
    base.position.set(0, 0.04, 0.82);
    desk.add(base);

    parent.add(desk);

    // Accent architectural planter in Room 2 front corner
    const pot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.20, 0.42, 16),
      new THREE.MeshStandardMaterial({ color: 0x363942, roughness: 0.7 })
    );
    pot.position.set(4.45, 0.24, 1.95);
    parent.add(pot);
    const foliage = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.38, 1),
      new THREE.MeshStandardMaterial({ color: 0x2d6a4f, roughness: 0.85 })
    );
    foliage.position.set(4.45, 0.68, 1.95);
    foliage.scale.set(1, 1.25, 1);
    parent.add(foliage);
  }

  // ===================== INTERACTIVE 6 LOADS (SOCKETS + LAMPS) =====================

  function buildInteractiveLoads() {
    // 4 Wall Sockets (indices 0..3)
    const socketSpecs = [
      { idx: 0, pos: [-3.55, 0.92, -2.89], appliancePos: [-3.55, 0.92, -1.87], pinOffset: [0, 0.55, 0.2] },
      { idx: 1, pos: [-1.25, 0.92, -2.89], appliancePos: [-1.25, 0.22, -1.65], pinOffset: [0, 0.55, 0.2] },
      { idx: 2, pos: [1.55,  0.92, -2.89], appliancePos: [1.55,  0.92, -1.83], pinOffset: [0, 0.55, 0.2] },
      { idx: 3, pos: [3.85,  0.92, -2.89], appliancePos: [3.85,  0.22, -1.65], pinOffset: [0, 0.55, 0.2] }
    ];

    socketSpecs.forEach((spec) => {
      const grp = new THREE.Group();
      grp.position.set(...spec.pos);

      // Wall plate
      const plate = new THREE.Mesh(
        new THREE.BoxGeometry(0.44, 0.34, 0.06),
        new THREE.MeshStandardMaterial({ color: 0xf0f1f5, roughness: 0.32, metalness: 0.1 })
      );
      tagClickable(plate, spec.idx);
      grp.add(plate);

      // Socket 3-pin dark slots
      const slotMat = new THREE.MeshBasicMaterial({ color: 0x1c1e24 });
      [[-0.07, -0.04], [0.07, -0.04], [0, 0.05]].forEach(([sx, sy]) => {
        const slot = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.032, 0.015), slotMat);
        slot.position.set(sx, sy, 0.032);
        grp.add(slot);
      });

      // Live status LED bar on socket
      const ledMat = new THREE.MeshStandardMaterial({
        color: 0x46484f,
        emissive: 0x32d74b,
        emissiveIntensity: 0.0,
        roughness: 0.2
      });
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.045, 0.025), ledMat);
      led.position.set(0, 0.125, 0.032);
      grp.add(led);

      // Selection & Active Halo Ring
      const haloMat = new THREE.MeshBasicMaterial({
        color: 0x3d63dd,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide
      });
      const halo = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.34, 32), haloMat);
      halo.position.set(0, 0, 0.045);
      grp.add(halo);

      // Local subtle socket glow PointLight
      const sockLight = new THREE.PointLight(0x32d74b, 0.0, 2.2, 2);
      sockLight.position.set(0, 0, 0.25);
      grp.add(sockLight);

      // Invisible generous hit sphere for easy clicking
      const hitSphere = new THREE.Mesh(
        new THREE.SphereGeometry(0.42, 10, 10),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      tagClickable(hitSphere, spec.idx);
      grp.add(hitSphere);

      scene.add(grp);

      // Power conduit from DB box (0, 2.05, -2.86) -> socket -> appliance
      const pathPoints = [
        new THREE.Vector3(0, 2.05, -2.86),
        new THREE.Vector3(spec.pos[0], 2.05, -2.86),
        new THREE.Vector3(spec.pos[0], spec.pos[1], -2.86),
        new THREE.Vector3(spec.pos[0], 0.12, -2.82),
        new THREE.Vector3(spec.appliancePos[0], 0.12, spec.appliancePos[2]),
        new THREE.Vector3(...spec.appliancePos)
      ];
      addConduitAndPulses(spec.idx, pathPoints, 0x32d74b);

      loadObjects[spec.idx] = {
        idx: spec.idx,
        type: "socket",
        group: grp,
        anchor: new THREE.Vector3(
          spec.pos[0] + spec.pinOffset[0],
          spec.pos[1] + spec.pinOffset[1],
          spec.pos[2] + spec.pinOffset[2]
        ),
        ledMat,
        halo,
        haloMat,
        pointLight: sockLight
      };
    });

    // 2 Overhead Ceiling Lamps (indices 4 & 5)
    const lampSpecs = [
      { idx: 4, pos: [-2.65, 2.72, -0.25] }, // #5 B1-Lampu (C4 | R1)
      { idx: 5, pos: [2.65,  2.72, -0.25] }  // #6 B2-Lampu (C5 | R2)
    ];

    lampSpecs.forEach((spec) => {
      const grp = new THREE.Group();
      grp.position.set(...spec.pos);

      // Suspension rod
      const rod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.022, 0.022, 0.36, 10),
        new THREE.MeshStandardMaterial({ color: 0x26282e, roughness: 0.4, metalness: 0.7 })
      );
      rod.position.y = 0.22;
      grp.add(rod);

      // Sleek aluminum architectural dome shade
      const shade = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.46, 0.22, 28),
        new THREE.MeshStandardMaterial({ color: 0x22252d, roughness: 0.32, metalness: 0.65 })
      );
      shade.castShadow = true;
      tagClickable(shade, spec.idx);
      grp.add(shade);

      // Frosted glowing LED diffuser bulb
      const bulbMat = new THREE.MeshStandardMaterial({
        color: 0x9aa0ad,
        emissive: 0xffd27d,
        emissiveIntensity: 0.0,
        roughness: 0.25
      });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.20, 20, 14), bulbMat);
      bulb.position.y = -0.09;
      bulb.scale.set(1, 0.65, 1);
      tagClickable(bulb, spec.idx);
      grp.add(bulb);

      // Volumetric soft light cone under lamp
      const coneMat = new THREE.MeshBasicMaterial({
        color: 0xffe2a6,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      const cone = new THREE.Mesh(new THREE.ConeGeometry(2.1, 2.65, 28, 1, true), coneMat);
      cone.position.y = -1.42;
      grp.add(cone);

      // Real Three.js Room PointLight!
      const roomLight = new THREE.PointLight(0xffd699, 0.0, 9.5, 1.5);
      roomLight.position.set(0, -0.35, 0);
      grp.add(roomLight);

      // Selection Halo Ring
      const haloMat = new THREE.MeshBasicMaterial({
        color: 0x3d63dd,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide
      });
      const halo = new THREE.Mesh(new THREE.RingGeometry(0.52, 0.59, 36), haloMat);
      halo.rotation.x = Math.PI / 2;
      halo.position.y = -0.02;
      grp.add(halo);

      // Generous hit sphere
      const hitSphere = new THREE.Mesh(
        new THREE.SphereGeometry(0.62, 10, 10),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      tagClickable(hitSphere, spec.idx);
      grp.add(hitSphere);

      scene.add(grp);

      // Overhead power conduit from DB box -> lamp
      const pathPoints = [
        new THREE.Vector3(0, 2.05, -2.86),
        new THREE.Vector3(spec.pos[0], 2.05, -2.86),
        new THREE.Vector3(spec.pos[0], 3.06, -2.86),
        new THREE.Vector3(spec.pos[0], 3.06, spec.pos[2]),
        new THREE.Vector3(spec.pos[0], spec.pos[1] + 0.14, spec.pos[2])
      ];
      addConduitAndPulses(spec.idx, pathPoints, 0xf59e0b);

      loadObjects[spec.idx] = {
        idx: spec.idx,
        type: "lamp",
        group: grp,
        anchor: new THREE.Vector3(spec.pos[0], spec.pos[1] + 0.42, spec.pos[2]),
        bulbMat,
        coneMat,
        halo,
        haloMat,
        pointLight: roomLight
      };
    });
  }

  function addConduitAndPulses(loadIdx, points, pulseColorHex) {
    // Thin architectural conduit line
    const lineGeo = new THREE.BufferGeometry().setFromPoints(points);
    const lineMat = new THREE.LineBasicMaterial({
      color: pulseColorHex,
      transparent: true,
      opacity: 0.16
    });
    const line = new THREE.Line(lineGeo, lineMat);
    scene.add(line);

    // Compute cumulative segment lengths for smooth traveling pulses
    const segLengths = [];
    let totalLen = 0;
    for (let i = 0; i < points.length - 1; i++) {
      const len = points[i].distanceTo(points[i + 1]);
      segLengths.push(len);
      totalLen += len;
    }

    // 3 glowing energy beads per circuit
    const beads = [];
    for (let b = 0; b < 3; b++) {
      const bead = new THREE.Mesh(
        new THREE.SphereGeometry(0.052, 10, 10),
        new THREE.MeshBasicMaterial({ color: pulseColorHex, transparent: true, opacity: 0.0 })
      );
      scene.add(bead);
      beads.push({ mesh: bead, offset: b / 3 });
    }

    energyPulses.push({
      loadIdx,
      points,
      segLengths,
      totalLen,
      lineMat,
      beads,
      progress: Math.random()
    });
  }

  function samplePolyline(points, segLengths, totalLen, t) {
    let dist = ((t % 1) + 1) % 1 * totalLen;
    for (let i = 0; i < segLengths.length; i++) {
      if (dist <= segLengths[i] || i === segLengths.length - 1) {
        const localT = segLengths[i] > 0 ? dist / segLengths[i] : 0;
        return new THREE.Vector3().lerpVectors(points[i], points[i + 1], localT);
      }
      dist -= segLengths[i];
    }
    return points[0].clone();
  }

  // ===================== 3D OVERLAY PINS (CLICKABLE TAGS) =====================

  function build3DPins() {
    pinLayerEl = document.createElement("div");
    pinLayerEl.className = "office-pin-layer";
    container.appendChild(pinLayerEl);

    liveLoads.forEach((load, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "office-3d-pin";
      btn.dataset.loadIdx = String(idx);
      btn.innerHTML = `
        <span class="pin-dot"></span>
        <span class="pin-name">${load.shortLabel}</span>
        <span class="pin-val mono">OFF</span>
      `;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        setSelectedLoad(idx);
        callbacks.onSelect(idx);
      });
      btn.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        callbacks.onToggle(idx);
      });
      btn.addEventListener("mouseenter", () => {
        hoveredLoadIdx = idx;
        callbacks.onHover(idx);
      });
      btn.addEventListener("mouseleave", () => {
        hoveredLoadIdx = -1;
        callbacks.onHover(-1);
      });
      pinLayerEl.appendChild(btn);
      pinElements[idx] = btn;
    });
  }

  function updatePinPositions() {
    if (!pinLayerEl || !renderer) return;
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width < 50 || height < 50) return;

    loadObjects.forEach((obj, idx) => {
      const el = pinElements[idx];
      if (!el || !obj) return;
      const proj = obj.anchor.clone().project(camera);
      if (proj.z > 1) {
        el.style.opacity = "0";
        el.style.pointerEvents = "none";
        return;
      }
      const x = (proj.x * 0.5 + 0.5) * width;
      const y = (-proj.y * 0.5 + 0.5) * height;
      el.style.transform = `translate(-50%, -100%) translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      el.style.opacity = "1";
      el.style.pointerEvents = "auto";

      const load = liveLoads[idx];
      el.classList.toggle("is-on", !!load.isOn);
      el.classList.toggle("is-selected", selectedLoadIdx === idx);
      el.classList.toggle("is-hovered", hoveredLoadIdx === idx);
      el.classList.toggle("is-lamp", load.type === "lamp");

      const valEl = el.querySelector(".pin-val");
      if (valEl) {
        valEl.textContent = load.isOn
          ? (load.power >= 1 ? `${load.power.toFixed(0)}W` : "ON")
          : "OFF";
      }
    });
  }

  // ===================== POINTER & ORBIT CONTROLS =====================

  function getHitLoadIdx(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    const mouse = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(mouse, camera);
    const hits = raycaster.intersectObjects(clickableMeshes, false);
    if (hits.length > 0 && typeof hits[0].object.userData.loadIdx === "number") {
      return hits[0].object.userData.loadIdx;
    }
    return -1;
  }

  function getHitRoomIdx(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    const mouse = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(mouse, camera);
    const hits = raycaster.intersectObjects(roomClickableMeshes, false);
    if (hits.length > 0 && typeof hits[0].object.userData.roomIdx === "number") {
      return hits[0].object.userData.roomIdx;
    }
    return 0;
  }

  function bindEvents() {
    const dom = renderer.domElement;

    dom.addEventListener("pointerdown", (e) => {
      isDragging = true;
      pointerDownPos = { x: e.clientX, y: e.clientY };
      lastPointer = { x: e.clientX, y: e.clientY };
      dom.setPointerCapture(e.pointerId);
    });

    dom.addEventListener("pointermove", (e) => {
      if (isDragging) {
        const dx = e.clientX - lastPointer.x;
        const dy = e.clientY - lastPointer.y;
        lastPointer = { x: e.clientX, y: e.clientY };

        camState.goalTheta -= dx * 0.0065;
        camState.goalPhi = Math.max(0.16, Math.min(1.36, camState.goalPhi - dy * 0.0055));
        dom.style.cursor = "grabbing";
        return;
      }

      const hitIdx = getHitLoadIdx(e.clientX, e.clientY);
      const hitRoom = hitIdx >= 0 ? 0 : getHitRoomIdx(e.clientX, e.clientY);
      if (hitIdx !== hoveredLoadIdx || hitRoom !== hoveredRoomIdx) {
        hoveredLoadIdx = hitIdx;
        hoveredRoomIdx = hitRoom;
        dom.style.cursor = (hitIdx >= 0 || hitRoom > 0) ? "pointer" : "grab";
        callbacks.onHover(hitIdx);
      }
    });

    dom.addEventListener("pointerup", (e) => {
      if (!isDragging) return;
      isDragging = false;
      const moveDist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      dom.style.cursor = (hoveredLoadIdx >= 0 || hoveredRoomIdx > 0) ? "pointer" : "grab";

      // Click (not drag) -> Priority 1: socket/lamp/appliance; Priority 2: Room area!
      if (moveDist < 6) {
        const hitIdx = getHitLoadIdx(e.clientX, e.clientY);
        if (hitIdx >= 0) {
          setSelectedRoom(0);
          setSelectedLoad(hitIdx);
          callbacks.onSelect(hitIdx);
        } else {
          const hitRoom = getHitRoomIdx(e.clientX, e.clientY);
          if (hitRoom > 0) {
            setSelectedRoom(hitRoom);
            callbacks.onSelectRoom(hitRoom);
          }
        }
      }
    });

    dom.addEventListener("dblclick", (e) => {
      const hitIdx = getHitLoadIdx(e.clientX, e.clientY);
      if (hitIdx >= 0) {
        callbacks.onToggle(hitIdx);
      }
    });

    window.addEventListener("resize", handleResize);
  }

  function getResponsiveRadius(baseRadius) {
    if (!container) return baseRadius;
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    const aspect = w / Math.max(1, h);
    // Pull camera back on narrow portrait phones so both rooms & pins fit cleanly
    if (aspect < 1.25) {
      return baseRadius * Math.min(1.62, 1.46 / Math.max(0.85, aspect));
    }
    return baseRadius;
  }

  function handleResize() {
    if (!container || !renderer || !camera) return;
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }

  // ===================== RENDER & ANIMATION LOOP =====================

  function animate() {
    animFrameId = requestAnimationFrame(animate);
    const dt = cinemaPaused ? 0 : Math.min(clock.getDelta(), 0.05);
    const t = clock.getElapsedTime();

    // Gentle automated cinematic orbit on Login screen
    if (cinemaMode && !cinemaPaused) {
      camState.goalTheta = 0.24 + Math.sin(t * 0.16) * 0.34;
      camState.goalPhi = 1.12 + Math.cos(t * 0.11) * 0.06;
      camState.goalTarget = { x: 2.1, y: 1.2, z: 0.0 };
      camState.goalRadius = getResponsiveRadius(15.2);
    }

    // Smooth camera orbit interpolation
    const smooth = 1 - Math.exp(-6.5 * dt);
    camState.theta += (camState.goalTheta - camState.theta) * smooth;
    camState.phi += (camState.goalPhi - camState.phi) * smooth;
    camState.radius += (camState.goalRadius - camState.radius) * smooth;
    camState.target.x += (camState.goalTarget.x - camState.target.x) * smooth;
    camState.target.y += (camState.goalTarget.y - camState.target.y) * smooth;
    camState.target.z += (camState.goalTarget.z - camState.target.z) * smooth;

    const sinPhi = Math.sin(camState.phi);
    camera.position.set(
      camState.target.x + camState.radius * sinPhi * Math.sin(camState.theta),
      camState.target.y + camState.radius * Math.cos(camState.phi),
      camState.target.z + camState.radius * sinPhi * Math.cos(camState.theta)
    );
    camera.lookAt(camState.target.x, camState.target.y, camState.target.z);

    // Update each of the 6 loads visuals
    let anyActive = false;
    liveLoads.forEach((load, idx) => {
      const obj = loadObjects[idx];
      if (!obj) return;
      if (load.isOn) anyActive = true;

      const isSel = selectedRoomIdx === 0 && selectedLoadIdx === idx;
      const isHov = hoveredLoadIdx === idx;

      // Halo ring feedback
      const targetHaloOpacity = isSel ? 0.9 : (isHov ? 0.65 : (load.isOn ? 0.25 : 0.0));
      obj.haloMat.opacity += (targetHaloOpacity - obj.haloMat.opacity) * (1 - Math.exp(-10 * dt));
      obj.haloMat.color.setHex(
        isSel ? 0x3d63dd : (load.type === "lamp" ? 0xf59e0b : 0x32d74b)
      );
      const pulseScale = isSel ? 1 + Math.sin(t * 4.2) * 0.08 : (isHov ? 1.12 : 1.0);
      obj.halo.scale.set(pulseScale, pulseScale, 1);

      if (obj.type === "lamp") {
        const targetIntensity = load.isOn ? (isDarkTheme ? 2.6 : 1.7) : 0.0;
        const targetEmissive = load.isOn ? 1.65 : 0.0;
        const targetCone = load.isOn ? (isDarkTheme ? 0.14 : 0.08) : 0.0;

        obj.pointLight.intensity += (targetIntensity - obj.pointLight.intensity) * (1 - Math.exp(-8 * dt));
        obj.bulbMat.emissiveIntensity += (targetEmissive - obj.bulbMat.emissiveIntensity) * (1 - Math.exp(-8 * dt));
        obj.bulbMat.color.setHex(load.isOn ? 0xfff3d1 : 0x797b86);
        obj.coneMat.opacity += (targetCone - obj.coneMat.opacity) * (1 - Math.exp(-8 * dt));
      } else {
        const targetEmissive = load.isOn ? 1.45 : 0.0;
        const targetLight = load.isOn ? 0.55 : 0.0;
        obj.ledMat.emissiveIntensity += (targetEmissive - obj.ledMat.emissiveIntensity) * (1 - Math.exp(-9 * dt));
        obj.ledMat.color.setHex(load.isOn ? 0x32d74b : 0x46484f);
        obj.pointLight.intensity += (targetLight - obj.pointLight.intensity) * (1 - Math.exp(-9 * dt));
      }
    });

    // Drive live physical animations for all 4 swappable socket appliances
    for (let i = 0; i < 4; i++) {
      const slotApp = slotAppliances[i];
      if (slotApp && typeof slotApp.update === "function") {
        slotApp.update(dt, t, liveLoads[i].isOn, liveLoads[i].current);
      }
    }

    // DB Box pulse
    if (appliances.dbStatusBar) {
      appliances.dbStatusBar.emissiveIntensity = anyActive ? 1.0 + Math.sin(t * 3.0) * 0.35 : 0.35;
    }

    // Animate power conduit energy pulses!
    energyPulses.forEach((ep) => {
      const load = liveLoads[ep.loadIdx];
      const active = load && load.isOn;
      const speed = active ? (0.18 + Math.min(load.power / 260, 0.55)) : 0;
      ep.lineMat.opacity += ((active ? 0.55 : 0.10) - ep.lineMat.opacity) * 0.1;

      if (active) {
        ep.progress = (ep.progress + speed * dt) % 1;
      }

      ep.beads.forEach((b) => {
        b.mesh.material.opacity += ((active ? 0.92 : 0.0) - b.mesh.material.opacity) * 0.14;
        if (active || b.mesh.material.opacity > 0.02) {
          const pt = samplePolyline(ep.points, ep.segLengths, ep.totalLen, ep.progress + b.offset);
          b.mesh.position.copy(pt);
        }
      });
    });

    // Smooth Room 1 / Room 2 floor border highlight when a room area is selected or hovered
    [1, 2].forEach((rm) => {
      const mat = roomHighlightMats[rm];
      if (!mat) return;
      const targetOp = selectedRoomIdx === rm
        ? (0.62 + Math.sin(t * 3.6) * 0.16)
        : (hoveredRoomIdx === rm && !cinemaMode ? 0.28 : 0.0);
      mat.opacity += (targetOp - mat.opacity) * (1 - Math.exp(-9 * dt));
    });

    // Automatically hide upper skyscraper floors when user switches to Top Plan bird's-eye view
    if (themeRefs.upperTowerGroup) {
      themeRefs.upperTowerGroup.visible = camState.phi > 0.56;
    }

    // Gentle drifting 3D clouds & night skyline beacons
    themeRefs.clouds.forEach((cloud) => {
      cloud.position.x += cloud.userData.speed * dt;
      if (cloud.position.x > 52) cloud.position.x = -52;
      cloud.position.y = cloud.userData.baseY + Math.sin(t * 0.35 + cloud.userData.phase) * 0.18;
    });

    if (isDarkTheme) {
      themeRefs.skylineBeacons.forEach((beacon) => {
        const pulse = Math.sin(t * 2.6 + beacon.userData.phase);
        beacon.visible = pulse > -0.15;
      });
    }

    renderer.render(scene, camera);
    if (!cinemaMode) updatePinPositions();
  }

  function setCinemaMode(enabled) {
    cinemaMode = !!enabled;
    if (pinLayerEl) pinLayerEl.style.display = cinemaMode ? "none" : "block";
    if (cinemaMode && renderer && renderer.domElement) {
      renderer.domElement.style.cursor = "default";
    }
  }

  function setCinemaPaused(paused) {
    cinemaPaused = !!paused;
    if (!cinemaPaused && clock) clock.getDelta();
  }

  // ===================== PUBLIC API =====================

  function setSelectedLoad(idx) {
    selectedRoomIdx = 0;
    selectedLoadIdx = idx;
  }

  function setSelectedRoom(roomIdx) {
    selectedRoomIdx = (roomIdx === 1 || roomIdx === 2) ? roomIdx : 0;
  }

  function setCameraPreset(name) {
    const p = CAMERA_PRESETS[name] || CAMERA_PRESETS.overview;
    camState.goalTheta = p.theta;
    camState.goalPhi = p.phi;
    camState.goalRadius = getResponsiveRadius(p.radius);
    camState.goalTarget = { x: p.target[0], y: p.target[1], z: p.target[2] };
  }

  function setTheme(dark) {
    isDarkTheme = !!dark;
    if (!scene) return;

    // Sky & Atmospheric Fog (Daytime Bright Blue Sky vs Nighttime Starry Sky)
    if (scene.fog) {
      scene.fog.color.setHex(isDarkTheme ? 0x101f3d : 0xd0e9fc);
      scene.fog.density = isDarkTheme ? 0.0115 : 0.0095;
    }
    if (themeRefs.skyMat) {
      themeRefs.skyMat.map = isDarkTheme ? themeRefs.nightSkyTex : themeRefs.daySkyTex;
      themeRefs.skyMat.needsUpdate = true;
    }
    if (themeRefs.sunGroup) themeRefs.sunGroup.visible = !isDarkTheme;
    if (themeRefs.moonGroup) themeRefs.moonGroup.visible = isDarkTheme;
    if (themeRefs.stars) themeRefs.stars.visible = isDarkTheme;

    // Clouds (Sunlit White vs Moonlit Slate)
    if (themeRefs.cloudMat) {
      themeRefs.cloudMat.color.setHex(isDarkTheme ? 0x26395c : 0xffffff);
      themeRefs.cloudMat.emissive.setHex(isDarkTheme ? 0x101c33 : 0xdfefff);
      themeRefs.cloudMat.emissiveIntensity = isDarkTheme ? 0.35 : 0.42;
      themeRefs.cloudMat.opacity = isDarkTheme ? 0.52 : 0.88;
    }

    // Surrounding City Skyline (Sunlit Glass Towers vs Lit Night Windows)
    themeRefs.skylineTowerMats.forEach((mat) => {
      mat.map = isDarkTheme ? themeRefs.skylineNightTex : themeRefs.skylineDayTex;
      mat.emissiveMap = isDarkTheme ? themeRefs.skylineNightTex : null;
      mat.emissive.setHex(isDarkTheme ? 0xffe4b5 : 0x000000);
      mat.emissiveIntensity = isDarkTheme ? 0.58 : 0.0;
      mat.color.setHex(isDarkTheme ? 0x3b4d70 : 0xdce8f5);
      mat.needsUpdate = true;
    });
    themeRefs.skylineBeacons.forEach((b) => { b.visible = isDarkTheme; });

    // Indoor & Outdoor Day/Night Lighting
    if (themeRefs.hemiLight) {
      themeRefs.hemiLight.color.setHex(isDarkTheme ? 0x2a457a : 0x8bc9ff);
      themeRefs.hemiLight.groundColor.setHex(isDarkTheme ? 0x0d1220 : 0xb8a890);
      themeRefs.hemiLight.intensity = isDarkTheme ? 0.42 : 0.64;
    }
    if (themeRefs.ambient) {
      themeRefs.ambient.color.setHex(isDarkTheme ? 0x8ea9d8 : 0xfffdf8);
      themeRefs.ambient.intensity = isDarkTheme ? 0.24 : 0.26;
    }
    if (themeRefs.keyLight) {
      themeRefs.keyLight.color.setHex(isDarkTheme ? 0x9ec5ff : 0xfff5e0);
      themeRefs.keyLight.intensity = isDarkTheme ? 0.56 : 0.98;
    }
    if (themeRefs.rimLight) {
      themeRefs.rimLight.color.setHex(isDarkTheme ? 0x4d74cc : 0xbae6fd);
      themeRefs.rimLight.intensity = isDarkTheme ? 0.38 : 0.32;
    }

    // Skyscraper Materials & Office Interior Finishes
    if (themeRefs.plinthMat) themeRefs.plinthMat.color.setHex(isDarkTheme ? 0x1e222b : 0xe5e9f0);
    if (themeRefs.lowerTowerConcreteMat) themeRefs.lowerTowerConcreteMat.color.setHex(isDarkTheme ? 0x1b202b : 0xd7dee8);
    if (themeRefs.lowerTowerGlassMat) {
      themeRefs.lowerTowerGlassMat.color.setHex(isDarkTheme ? 0x1d3154 : 0x7cb3e8);
      themeRefs.lowerTowerGlassMat.emissive.setHex(isDarkTheme ? 0x264478 : 0x1e40af);
      themeRefs.lowerTowerGlassMat.emissiveIntensity = isDarkTheme ? 0.42 : 0.08;
    }
    if (themeRefs.windowGlassMat) {
      themeRefs.windowGlassMat.color.setHex(isDarkTheme ? 0x7aa2f7 : 0xdbeeff);
      themeRefs.windowGlassMat.opacity = isDarkTheme ? 0.16 : 0.22;
    }
    if (themeRefs.wallEdgeMat) themeRefs.wallEdgeMat.color.setHex(isDarkTheme ? 0x393e4a : 0xd2dae6);
    themeRefs.wallMats.forEach((m) => m.color.setHex(isDarkTheme ? 0x262a33 : 0xf6f8fc));

    if (themeRefs.room1FloorMat && themeRefs.r1DayTex && themeRefs.r1NightTex) {
      themeRefs.room1FloorMat.map = isDarkTheme ? themeRefs.r1NightTex : themeRefs.r1DayTex;
      themeRefs.room1FloorMat.needsUpdate = true;
    }
    if (themeRefs.room2FloorMat && themeRefs.r2DayTex && themeRefs.r2NightTex) {
      themeRefs.room2FloorMat.map = isDarkTheme ? themeRefs.r2NightTex : themeRefs.r2DayTex;
      themeRefs.room2FloorMat.needsUpdate = true;
    }
  }

  function updateState(loads) {
    if (!Array.isArray(loads)) return;
    loads.forEach((l, i) => {
      if (liveLoads[i]) {
        liveLoads[i].isOn = !!l.isOn;
        liveLoads[i].current = Number(l.current) || 0;
        liveLoads[i].power = Number(l.power) || 0;
      }
    });
  }

  function init(containerId, userCallbacks = {}) {
    container = document.getElementById(containerId);
    if (!container || typeof THREE === "undefined") return false;

    callbacks = { ...callbacks, ...userCallbacks };
    isDarkTheme = document.body.classList.contains("dark");

    scene = new THREE.Scene();
    clock = new THREE.Clock();
    raycaster = new THREE.Raycaster();

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    camera = new THREE.PerspectiveCamera(38, w / h, 0.1, 360);

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    renderer.domElement.style.cursor = "grab";

    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    buildEnvironment();
    buildOfficeArchitecture();
    buildInteractiveLoads();
    build3DPins();
    bindEvents();
    setCameraPreset("overview");
    camState.radius = camState.goalRadius;
    animate();

    return true;
  }

  window.WattsOn3D = {
    init,
    updateState,
    setSelectedLoad,
    setSelectedRoom,
    setSocketAppliance,
    setCameraPreset,
    setTheme,
    setCinemaMode,
    setCinemaPaused,
    resize: handleResize
  };
})();
