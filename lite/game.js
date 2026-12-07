(function () {
  "use strict";

  const canvas = document.querySelector("#game-canvas");
  const video = document.querySelector("#ar-video");
  const menu = document.querySelector("#menu");
  const endScreen = document.querySelector("#end-screen");
  const startMessage = document.querySelector("#start-message");
  const timerElement = document.querySelector("#timer");
  const scoreElement = document.querySelector("#score");
  const joystick = document.querySelector("#joystick");
  const joystickKnob = document.querySelector("#joystick-knob");
  const endTitle = document.querySelector("#end-title");
  const endStats = document.querySelector("#end-stats");

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: "high-performance"
    });
  } catch (error) {
    startMessage.textContent = "当前浏览器无法启用 WebGL，请升级微信后重试。";
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x080a16, 1);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x080a16);
  scene.fog = new THREE.FogExp2(0x0b0e1c, 0.016);

  const camera = new THREE.PerspectiveCamera(
    58,
    window.innerWidth / window.innerHeight,
    0.1,
    140
  );

  const clock = new THREE.Clock();
  const world = new THREE.Group();
  scene.add(world);

  const state = {
    mode: "menu",
    lastMode: "3d",
    playing: false,
    collected: 0,
    total: 5,
    timeLeft: 60,
    cameraYaw: 0.08,
    cameraPitch: 0.25,
    cameraDistance: 9.2,
    joystickX: 0,
    joystickY: 0,
    stream: null
  };

  const flames = [];
  const collectibles = [];
  const particles = [];
  const flutterObjects = [];
  const keys = Object.create(null);
  const activePointers = new Map();
  let player;
  let playerLight;
  let playerFlameCore;
  let ground;
  let moon;
  let viewPointerId = null;
  let joystickPointerId = null;
  let joystickOrigin = { x: 0, y: 0 };
  let pinchDistance = 0;

  const glowTexture = createGlowTexture();
  const cloudTexture = createCloudTexture();

  function createGlowTexture() {
    const size = 128;
    const textureCanvas = document.createElement("canvas");
    textureCanvas.width = size;
    textureCanvas.height = size;
    const context = textureCanvas.getContext("2d");
    const gradient = context.createRadialGradient(
      size / 2,
      size / 2,
      0,
      size / 2,
      size / 2,
      size / 2
    );
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.16, "rgba(255,245,196,.95)");
    gradient.addColorStop(0.44, "rgba(255,176,62,.38)");
    gradient.addColorStop(1, "rgba(255,120,20,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
    const texture = new THREE.CanvasTexture(textureCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  function createCloudTexture() {
    const textureCanvas = document.createElement("canvas");
    textureCanvas.width = 256;
    textureCanvas.height = 128;
    const context = textureCanvas.getContext("2d");
    const gradient = context.createLinearGradient(0, 0, 0, 128);
    gradient.addColorStop(0, "rgba(210,210,230,0)");
    gradient.addColorStop(0.5, "rgba(190,190,215,.18)");
    gradient.addColorStop(1, "rgba(130,130,160,0)");
    context.fillStyle = gradient;
    context.beginPath();
    context.ellipse(128, 64, 120, 32, 0, 0, Math.PI * 2);
    context.fill();
    const texture = new THREE.CanvasTexture(textureCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  function makeGlow(color, size, opacity) {
    const material = new THREE.SpriteMaterial({
      map: glowTexture,
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(size, size, 1);
    return sprite;
  }

  function addEnvironment() {
    const hemi = new THREE.HemisphereLight(0x8ca4dc, 0x201222, 2.1);
    scene.add(hemi);

    const moonLight = new THREE.DirectionalLight(0xb9caff, 1.45);
    moonLight.position.set(-10, 18, -12);
    moonLight.castShadow = true;
    moonLight.shadow.mapSize.set(1024, 1024);
    moonLight.shadow.camera.left = -18;
    moonLight.shadow.camera.right = 18;
    moonLight.shadow.camera.top = 18;
    moonLight.shadow.camera.bottom = -18;
    scene.add(moonLight);

    ground = new THREE.Mesh(
      new THREE.PlaneGeometry(70, 70, 1, 1),
      new THREE.MeshStandardMaterial({
        color: 0x13172b,
        roughness: 0.9,
        metalness: 0.05
      })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.25;
    ground.receiveShadow = true;
    world.add(ground);

    for (let radius = 3; radius <= 18; radius += 3) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(radius, radius + 0.018, 96),
        new THREE.MeshBasicMaterial({
          color: 0x6f5d73,
          transparent: true,
          opacity: 0.16,
          side: THREE.DoubleSide
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.235;
      world.add(ring);
    }

    moon = new THREE.Mesh(
      new THREE.SphereGeometry(2.2, 24, 18),
      new THREE.MeshBasicMaterial({ color: 0xffefcb })
    );
    moon.position.set(-10, 10.5, -25);
    world.add(moon);
    const moonGlow = makeGlow(0xbccfff, 10, 0.22);
    moonGlow.position.copy(moon.position);
    world.add(moonGlow);

    addStars();
    addMountains();
    addPavilions();
    addHangingLanterns();
    addClouds();
  }

  function addStars() {
    const positions = [];
    for (let i = 0; i < 650; i++) {
      positions.push(
        (Math.random() - 0.5) * 90,
        5 + Math.random() * 35,
        -10 - Math.random() * 65
      );
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(positions, 3)
    );
    const points = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        color: 0x99a7d8,
        size: 0.075,
        transparent: true,
        opacity: 0.68,
        depthWrite: false
      })
    );
    world.add(points);
    flutterObjects.push({
      object: points,
      phase: Math.random() * 10,
      type: "stars"
    });
  }

  function addMountains() {
    const material = new THREE.MeshStandardMaterial({
      color: 0x171a2b,
      roughness: 1
    });
    for (let i = 0; i < 16; i++) {
      const mountain = new THREE.Mesh(
        new THREE.ConeGeometry(7 + Math.random() * 6, 12 + Math.random() * 12, 5),
        material
      );
      mountain.position.set(
        -42 + i * 5.5 + Math.random() * 3,
        3.5,
        -24 - Math.random() * 16
      );
      mountain.rotation.y = Math.random() * Math.PI;
      world.add(mountain);
    }
  }

  function addPavilions() {
    const postMaterial = new THREE.MeshStandardMaterial({
      color: 0x6f2520,
      roughness: 0.82
    });
    const roofMaterial = new THREE.MeshStandardMaterial({
      color: 0x7d2823,
      emissive: 0x2b0604,
      roughness: 0.72
    });
    const goldMaterial = new THREE.MeshStandardMaterial({
      color: 0xdca84d,
      emissive: 0x392006,
      metalness: 0.28,
      roughness: 0.44
    });

    [-10.5, 10.5].forEach(function (x) {
      const pavilion = new THREE.Group();
      pavilion.position.set(x, 0, 8.5);
      world.add(pavilion);

      [-2, 2].forEach(function (px) {
        [-2, 2].forEach(function (pz) {
          const post = new THREE.Mesh(
            new THREE.BoxGeometry(0.24, 4.2, 0.24),
            postMaterial
          );
          post.position.set(px, 1.8, pz);
          post.castShadow = true;
          pavilion.add(post);
        });
      });

      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(4.6, 1.7, 4),
        roofMaterial
      );
      roof.position.y = 4.35;
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      pavilion.add(roof);

      const finial = new THREE.Mesh(
        new THREE.SphereGeometry(0.3, 12, 8),
        goldMaterial
      );
      finial.position.y = 5.42;
      pavilion.add(finial);

      const lantern = makeHangingLantern(0xff8a31, 1.15);
      lantern.position.set(0, 3.45, 0);
      pavilion.add(lantern);
    });

    for (let i = 0; i < 9; i++) {
      const lamp = makeHangingLantern(i % 2 ? 0xe94734 : 0xffa33b, 0.42);
      lamp.position.set(-11 + i * 2.75, 2.2 + (i % 3) * 0.45, 15.8);
      world.add(lamp);
    }
  }

  function makeHangingLantern(color, scale) {
    const group = new THREE.Group();
    const bodyMaterial = new THREE.MeshStandardMaterial({
      color,
      emissive: new THREE.Color(color).multiplyScalar(0.4),
      transparent: true,
      opacity: 0.9,
      roughness: 0.55
    });
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(0.64, 16, 12),
      bodyMaterial
    );
    body.scale.set(1, 1.25, 1);
    group.add(body);

    const bandMaterial = new THREE.MeshStandardMaterial({
      color: 0xefc36a,
      metalness: 0.2,
      roughness: 0.45
    });
    [-0.55, 0.55].forEach(function (y) {
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(0.36, 0.36, 0.07, 16),
        bandMaterial
      );
      band.position.y = y;
      group.add(band);
    });
    group.add(makeGlow(color, 2.5, 0.5));
    group.scale.setScalar(scale);
    return group;
  }

  function addHangingLanterns() {
    const stringMaterial = new THREE.LineBasicMaterial({
      color: 0x9d7b62,
      transparent: true,
      opacity: 0.28
    });
    for (let row = 0; row < 3; row++) {
      const points = [];
      const z = 3.5 + row * 4.8;
      for (let i = 0; i <= 20; i++) {
        const x = -14 + i * 1.4;
        points.push(new THREE.Vector3(x, 5.8 + Math.sin(i * 0.7) * 0.28, z));
      }
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(points),
        stringMaterial
      );
      world.add(line);
      for (let i = 1; i < 20; i += 2) {
        const lamp = makeHangingLantern(i % 4 === 1 ? 0xe44835 : 0xff9a32, 0.3);
        lamp.position.set(-14 + i * 1.4, 5.45 + Math.sin(i * 0.7) * 0.28, z);
        lamp.userData.baseY = lamp.position.y;
        lamp.userData.phase = Math.random() * Math.PI * 2;
        world.add(lamp);
        flames.push({ object: lamp, phase: lamp.userData.phase, type: "sway" });
      }
    }
  }

  function addClouds() {
    for (let i = 0; i < 7; i++) {
      const cloud = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: cloudTexture,
          transparent: true,
          opacity: 0.24,
          depthWrite: false
        })
      );
      cloud.position.set(-22 + i * 7, 8 + Math.random() * 6, -30 - Math.random() * 8);
      cloud.scale.set(16 + Math.random() * 10, 5 + Math.random() * 3, 1);
      world.add(cloud);
    }
  }

  function addPlayer() {
    player = new THREE.Group();
    player.position.set(0, 1.1, 1.8);
    world.add(player);

    playerFlameCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.34, 20, 14),
      new THREE.MeshBasicMaterial({
        color: 0xffe8a2,
        transparent: true,
        opacity: 0.98
      })
    );
    player.add(playerFlameCore);

    const outer = new THREE.Mesh(
      new THREE.SphereGeometry(0.58, 20, 14),
      new THREE.MeshBasicMaterial({
        color: 0xff7b24,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    outer.scale.set(1, 1.25, 1);
    player.add(outer);
    player.userData.outerFlame = outer;

    const glow = makeGlow(0xffa33d, 4.8, 0.74);
    player.add(glow);
    player.userData.glow = glow;

    playerLight = new THREE.PointLight(0xff8c31, 12, 12, 1.7);
    playerLight.position.y = 0.4;
    player.add(playerLight);

    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.68, 24),
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.2,
        depthWrite: false
      })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = -1.07;
    player.add(shadow);
  }

  function makeCollectible(index, position) {
    const group = new THREE.Group();
    group.position.copy(position);
    group.userData.baseY = position.y;
    group.userData.phase = index * 1.35 + Math.random();
    group.userData.active = true;

    const bodyMaterial = new THREE.MeshStandardMaterial({
      color: index % 2 ? 0xd94c2e : 0xf0a234,
      emissive: index % 2 ? 0x5b120c : 0x6b3307,
      transparent: true,
      opacity: 0.93,
      roughness: 0.5
    });
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.58, 0.45, 1.05, 18, 1, true),
      bodyMaterial
    );
    group.add(body);

    const capMaterial = new THREE.MeshStandardMaterial({
      color: 0xf5ca72,
      emissive: 0x4d2b08,
      roughness: 0.48,
      side: THREE.DoubleSide
    });
    const top = new THREE.Mesh(
      new THREE.CircleGeometry(0.5, 18),
      capMaterial
    );
    top.rotation.x = -Math.PI / 2;
    top.position.y = 0.53;
    group.add(top);

    const bottom = new THREE.Mesh(
      new THREE.CircleGeometry(0.36, 18),
      new THREE.MeshBasicMaterial({
        color: 0x4b1e0b,
        side: THREE.DoubleSide
      })
    );
    bottom.rotation.x = Math.PI / 2;
    bottom.position.y = -0.54;
    group.add(bottom);

    const glow = makeGlow(index % 2 ? 0xff6a32 : 0xffba52, 4.2, 0.72);
    group.add(glow);

    const light = new THREE.PointLight(
      index % 2 ? 0xff6330 : 0xffb340,
      6,
      7,
      1.8
    );
    group.add(light);

    world.add(group);
    collectibles.push(group);
  }

  function addCollectibles() {
    [
      [-8.3, 1.8, 5.5],
      [7.8, 2.5, 6.2],
      [-4.8, 3.2, 11.2],
      [6.2, 1.45, 12.4],
      [0.4, 4.15, 17.1]
    ].forEach(function (position, index) {
      makeCollectible(index, new THREE.Vector3(position[0], position[1], position[2]));
    });
  }

  function spawnBurst(position, color) {
    const count = 100;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = position.x;
      positions[i * 3 + 1] = position.y;
      positions[i * 3 + 2] = position.z;
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.5 + Math.random() * 4.2;
      velocities[i * 3] = Math.cos(angle) * speed;
      velocities[i * 3 + 1] = 1.4 + Math.random() * 4;
      velocities[i * 3 + 2] = Math.sin(angle) * speed;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color,
      size: 0.13,
      transparent: true,
      opacity: 1,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const points = new THREE.Points(geometry, material);
    world.add(points);
    particles.push({
      points,
      velocities,
      life: 1.4,
      maxLife: 1.4
    });
  }

  function resetGame() {
    state.collected = 0;
    state.timeLeft = 60;
    state.cameraYaw = 0.08;
    state.cameraPitch = 0.25;
    state.cameraDistance = state.mode === "ar" ? 11.2 : 9.2;
    state.joystickX = 0;
    state.joystickY = 0;
    player.position.set(0, 1.1, 1.8);
    player.scale.setScalar(1);
    collectibles.forEach(function (lantern) {
      lantern.visible = true;
      lantern.userData.active = true;
      lantern.scale.setScalar(1);
    });
    particles.forEach(function (particle) {
      world.remove(particle.points);
      particle.points.geometry.dispose();
      particle.points.material.dispose();
    });
    particles.length = 0;
    updateHud();
  }

  function startGame(mode) {
    state.mode = mode;
    state.lastMode = mode;
    state.playing = true;
    menu.classList.add("hidden");
    endScreen.classList.add("hidden");
    document.body.classList.add("playing");
    resetGame();
    joystickKnob.style.transform = "translate(0px, 0px)";
  }

  async function startAR() {
    startMessage.textContent = "正在请求后置摄像头…";
    try {
      state.stream = await openRearCamera();
      video.srcObject = state.stream;
      await video.play();
      document.body.classList.add("ar-mode");
      scene.background = null;
      renderer.setClearColor(0x000000, 0);
      ground.visible = false;
      startMessage.textContent = "";
      startGame("ar");
    } catch (error) {
      state.stream = null;
      document.body.classList.remove("ar-mode");
      scene.background = new THREE.Color(0x080a16);
      renderer.setClearColor(0x080a16, 1);
      ground.visible = true;
      startMessage.textContent =
        "无法打开摄像头，请允许微信访问摄像头，或先进入 3D 灯会。";
    }
  }

  async function openRearCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("camera unsupported");
    }
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { exact: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        }
      });
    } catch (error) {
      return navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        }
      });
    }
  }

  function stopCamera() {
    if (state.stream) {
      state.stream.getTracks().forEach(function (track) {
        track.stop();
      });
      state.stream = null;
    }
    video.pause();
    video.srcObject = null;
    document.body.classList.remove("ar-mode");
    scene.background = new THREE.Color(0x080a16);
    renderer.setClearColor(0x080a16, 1);
    ground.visible = true;
  }

  function goHome() {
    state.playing = false;
    state.mode = "menu";
    stopCamera();
    document.body.classList.remove("playing");
    menu.classList.remove("hidden");
    endScreen.classList.add("hidden");
    startMessage.textContent = "";
    resetGame();
  }

  function finishGame(won) {
    state.playing = false;
    document.body.classList.remove("playing");
    endTitle.textContent = won ? "灯会圆满" : "灯会未圆";
    const used = 60 - state.timeLeft;
    endStats.textContent =
      "收集孔明灯 " + state.collected + " / " + state.total +
      "\n用时 " + used.toFixed(1) + " 秒";
    endScreen.classList.remove("hidden");
  }

  function collectLantern(lantern) {
    if (!lantern.userData.active) return;
    lantern.userData.active = false;
    lantern.visible = false;
    state.collected += 1;
    spawnBurst(lantern.position, state.collected % 2 ? 0xffbe58 : 0xff693b);
    updateHud();
    if (state.collected >= state.total) {
      state.timeLeft = Math.max(0, state.timeLeft);
      finishGame(true);
    }
  }

  function updateHud() {
    timerElement.textContent = "时间 " + Math.max(0, state.timeLeft).toFixed(1) + " s";
    scoreElement.textContent = "孔明灯 " + state.collected + " / " + state.total;
  }

  function updatePlayer(dt) {
    let inputX = state.joystickX;
    let inputY = state.joystickY;

    if (keys.KeyA || keys.ArrowLeft) inputX -= 1;
    if (keys.KeyD || keys.ArrowRight) inputX += 1;
    if (keys.KeyW || keys.ArrowUp) inputY += 1;
    if (keys.KeyS || keys.ArrowDown) inputY -= 1;

    const magnitude = Math.hypot(inputX, inputY);
    if (magnitude > 1) {
      inputX /= magnitude;
      inputY /= magnitude;
    }

    if (magnitude > 0.03) {
      const forward = new THREE.Vector3(
        Math.sin(state.cameraYaw),
        0,
        Math.cos(state.cameraYaw)
      );
      const right = new THREE.Vector3(
        Math.cos(state.cameraYaw),
        0,
        -Math.sin(state.cameraYaw)
      );
      const move = forward.multiplyScalar(inputY).add(right.multiplyScalar(inputX));
      player.position.addScaledVector(move, 5.9 * dt * Math.min(1, magnitude));
      player.position.x = THREE.MathUtils.clamp(player.position.x, -12.8, 12.8);
      player.position.z = THREE.MathUtils.clamp(player.position.z, -0.2, 19.5);
    }

    player.position.y = 1.08 + Math.sin(performance.now() * 0.0031) * 0.08;
    player.rotation.z = Math.sin(performance.now() * 0.006) * 0.04;
    if (playerFlameCore) {
      const pulse = 1 + Math.sin(performance.now() * 0.011) * 0.1;
      playerFlameCore.scale.set(pulse, 1.12 + (pulse - 1) * 0.8, pulse);
    }
    if (player.userData.glow) {
      player.userData.glow.material.opacity =
        0.67 + Math.sin(performance.now() * 0.005) * 0.08;
    }
  }

  function updateCamera(dt) {
    const target = player.position.clone();
    target.y += 1.05;
    const pitchCos = Math.cos(state.cameraPitch);
    const desired = new THREE.Vector3(
      target.x + Math.sin(state.cameraYaw) * state.cameraDistance * pitchCos,
      target.y + Math.sin(state.cameraPitch) * state.cameraDistance + 1.15,
      target.z - Math.cos(state.cameraYaw) * state.cameraDistance * pitchCos
    );
    if (!camera.position.lengthSq()) {
      camera.position.copy(desired);
    } else {
      camera.position.lerp(desired, 1 - Math.exp(-dt * 7));
    }
    camera.lookAt(target);
  }

  function updateWorld(dt, elapsed) {
    if (!state.playing) {
      state.cameraYaw += dt * 0.055;
    }

    collectibles.forEach(function (lantern) {
      if (!lantern.visible) return;
      lantern.position.y =
        lantern.userData.baseY + Math.sin(elapsed * 1.35 + lantern.userData.phase) * 0.23;
      lantern.rotation.y += dt * 0.26;
      lantern.rotation.z = Math.sin(elapsed * 0.9 + lantern.userData.phase) * 0.025;
    });

    flames.forEach(function (item) {
      const object = item.object;
      if (item.type === "sway") {
        object.rotation.z = Math.sin(elapsed * 1.2 + item.phase) * 0.08;
      }
    });

    if (moon) {
      moon.rotation.y += dt * 0.012;
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const particle = particles[i];
      particle.life -= dt;
      const positions = particle.points.geometry.attributes.position.array;
      for (let j = 0; j < positions.length / 3; j++) {
        positions[j * 3] += particle.velocities[j * 3] * dt;
        positions[j * 3 + 1] += particle.velocities[j * 3 + 1] * dt;
        positions[j * 3 + 2] += particle.velocities[j * 3 + 2] * dt;
        particle.velocities[j * 3 + 1] -= 3.8 * dt;
      }
      particle.points.geometry.attributes.position.needsUpdate = true;
      particle.points.material.opacity = Math.max(0, particle.life / particle.maxLife);
      if (particle.life <= 0) {
        world.remove(particle.points);
        particle.points.geometry.dispose();
        particle.points.material.dispose();
        particles.splice(i, 1);
      }
    }
  }

  function updateGame(dt) {
    state.timeLeft -= dt;
    if (state.timeLeft <= 0) {
      state.timeLeft = 0;
      updateHud();
      finishGame(false);
      return;
    }
    updatePlayer(dt);
    collectibles.forEach(function (lantern) {
      if (!lantern.visible) return;
      const dx = lantern.position.x - player.position.x;
      const dz = lantern.position.z - player.position.z;
      if (dx * dx + dz * dz < 1.65) {
        collectLantern(lantern);
      }
    });
    updateHud();
  }

  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(clock.getDelta(), 0.05);
    const elapsed = clock.elapsedTime;
    if (state.playing) {
      updateGame(dt);
    }
    if (player) {
      updateCamera(dt);
    }
    updateWorld(dt, elapsed);
    renderer.render(scene, camera);
  }

  function setupJoystick() {
    joystick.addEventListener("pointerdown", function (event) {
      if (!state.playing) return;
      event.preventDefault();
      event.stopPropagation();
      joystickPointerId = event.pointerId;
      joystickOrigin.x = event.clientX;
      joystickOrigin.y = event.clientY;
      joystick.setPointerCapture(event.pointerId);
    });

    joystick.addEventListener("pointermove", function (event) {
      if (event.pointerId !== joystickPointerId) return;
      event.preventDefault();
      const radius = Math.max(34, joystick.clientWidth * 0.29);
      let dx = event.clientX - joystickOrigin.x;
      let dy = event.clientY - joystickOrigin.y;
      const length = Math.hypot(dx, dy);
      if (length > radius) {
        dx = (dx / length) * radius;
        dy = (dy / length) * radius;
      }
      joystickKnob.style.transform = "translate(" + dx + "px," + dy + "px)";
      state.joystickX = dx / radius;
      state.joystickY = -dy / radius;
    });

    function releaseJoystick(event) {
      if (event.pointerId !== joystickPointerId) return;
      joystickPointerId = null;
      state.joystickX = 0;
      state.joystickY = 0;
      joystickKnob.style.transform = "translate(0px, 0px)";
    }

    joystick.addEventListener("pointerup", releaseJoystick);
    joystick.addEventListener("pointercancel", releaseJoystick);
  }

  function setupViewControls() {
    canvas.addEventListener("pointerdown", function (event) {
      if (!state.playing) return;
      event.preventDefault();
      activePointers.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY
      });
      canvas.setPointerCapture(event.pointerId);
      if (activePointers.size === 1) {
        viewPointerId = event.pointerId;
      } else if (activePointers.size === 2) {
        const points = Array.from(activePointers.values());
        pinchDistance = Math.hypot(
          points[0].x - points[1].x,
          points[0].y - points[1].y
        );
      }
    });

    canvas.addEventListener("pointermove", function (event) {
      const pointer = activePointers.get(event.pointerId);
      if (!pointer || !state.playing) return;
      event.preventDefault();
      const dx = event.clientX - pointer.x;
      const dy = event.clientY - pointer.y;
      pointer.x = event.clientX;
      pointer.y = event.clientY;

      if (activePointers.size === 2) {
        const points = Array.from(activePointers.values());
        const distance = Math.hypot(
          points[0].x - points[1].x,
          points[0].y - points[1].y
        );
        if (pinchDistance > 0) {
          state.cameraDistance = THREE.MathUtils.clamp(
            state.cameraDistance * (pinchDistance / Math.max(1, distance)),
            6.2,
            15.5
          );
        }
        pinchDistance = distance;
        return;
      }

      if (event.pointerId === viewPointerId) {
        state.cameraYaw -= dx * 0.0052;
        state.cameraPitch = THREE.MathUtils.clamp(
          state.cameraPitch + dy * 0.0031,
          0.06,
          0.72
        );
      }
    });

    function clearPointer(event) {
      activePointers.delete(event.pointerId);
      if (event.pointerId === viewPointerId) {
        const remaining = activePointers.keys().next();
        viewPointerId = remaining.done ? null : remaining.value;
      }
      if (activePointers.size < 2) {
        pinchDistance = 0;
      }
    }

    canvas.addEventListener("pointerup", clearPointer);
    canvas.addEventListener("pointercancel", clearPointer);
    canvas.addEventListener("pointerleave", function (event) {
      if (event.buttons === 0) clearPointer(event);
    });
  }

  function setupUi() {
    document.querySelector("#start-3d").addEventListener("click", function () {
      stopCamera();
      startGame("3d");
    });
    document.querySelector("#start-ar").addEventListener("click", startAR);
    document.querySelector("#exit-button").addEventListener("click", goHome);
    document.querySelector("#home-button").addEventListener("click", goHome);
    document.querySelector("#restart-button").addEventListener("click", function () {
      endScreen.classList.add("hidden");
      if (state.lastMode === "ar" && state.stream) {
        startGame("ar");
      } else if (state.lastMode === "ar") {
        startAR();
      } else {
        startGame("3d");
      }
    });

    window.addEventListener("keydown", function (event) {
      keys[event.code] = true;
      if (event.code === "Space" && !state.playing) {
        event.preventDefault();
        stopCamera();
        startGame("3d");
      }
      if (event.code === "KeyR" && !state.playing && state.mode !== "menu") {
        event.preventDefault();
        startGame(state.lastMode === "ar" && state.stream ? "ar" : "3d");
      }
    });
    window.addEventListener("keyup", function (event) {
      keys[event.code] = false;
    });
  }

  function onResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  }

  window.addEventListener("resize", onResize);
  window.addEventListener("orientationchange", function () {
    setTimeout(onResize, 120);
  });
  document.addEventListener("contextmenu", function (event) {
    event.preventDefault();
  });

  addEnvironment();
  addPlayer();
  addCollectibles();
  setupJoystick();
  setupViewControls();
  setupUi();
  resetGame();
  updateCamera(1);
  animate();
})();
