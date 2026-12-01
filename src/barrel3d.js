import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { SENSOR, progressAtZ } from './geometry.js';
import {
  BARREL, yLocalOf, localToBarrel, localDirToBarrel, barrelTrack, barrelPointAtProgress, pointOnHelix,
} from './barrel.js';
import { BARREL_SCENE_SCALE as K, toBarrelScene } from './sceneTransform.js';
import { fillPixelRgba } from './chargeColors.js';
import { disposeTree, makeLabel } from './threeUtils.js';

/**
 * WebGL view of one sensor group on the silicon pixel barrel (R = 30 mm,
 * L = 518 mm), with the PixelAV truth track drawn back to the beam axis.
 *
 * All positions come from barrel.js in physical µm and are mapped to the
 * scene at 1 unit = 1 mm. Nothing here decides hits or pixels; no Z stretch is
 * applied, so the 100 µm thickness is drawn true. The sensor is drawn in its
 * own local frame (µm) inside a group whose matrix is the sensor → barrel map.
 */

const COLORS = Object.freeze({
  shell: 0x4b78a6,
  shellLine: 0x6f9fc6,
  axis: 0xcfd8e3,
  luminous: 0xff6b6b,
  slab: 0x4b78a6,
  slabEdge: 0x9cc4e0,
  gridMinor: 0x9fd8f5,
  gridAxis: 0xd6eafa,
  particle: 0xffffff,
  approach: 0xff9c55,
  inSilicon: 0xfff0a0,
  top: 0x62f5f3,
  mid: 0x8fc3ff,
  exit: 0xffa070,
  dimension: 0x8fa7bd,
});

const PRESETS = Object.freeze({
  barrel: { dir: [-0.3, 0.45, 0.84] },
  // From inside the barrel looking radially outward at the top face, so the
  // pads read as in the 2D map (x to the right when the sensor's x runs along the beam).
  sensor: { dir: [-0.35, -0.8, 0.5], distance: 7.5 },
  // Along the beam, through a narrow field of view so the picture is nearly
  // orthographic: the transverse (r-φ) plane, where the 3.8 T field bends the track.
  endOn: { dir: [1, 0, 0], fov: 1.5 },
});
const FOV = 35;

const TRACK_WIDTH = 1.5; // px, at any zoom (wide lines; plain WebGL lines are 1 px)
const HELIX_SEGMENTS = 256; // smooth even for the tightest dataset helix (ρ ≈ 27 mm, about 70° of turn)
const mm = (um) => `${Number((um / 1000).toFixed(1))} mm`;
const signedMm = (um) => `${um < 0 ? '−' : '+'}${Number((Math.abs(um) / 1000).toFixed(1))} mm`;
const V = (p) => new THREE.Vector3(...toBarrelScene(p));

export function createBarrelView({ frame, getState, onPresetChange }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false });
  try {
    return setup({ renderer, frame, getState, onPresetChange });
  } catch (error) {
    renderer.dispose();
    renderer.domElement.remove();
    frame.querySelector('.barrel-labels')?.remove();
    throw error;
  }
}

function setup({ renderer, frame, getState, onPresetChange }) {
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.domElement.className = 'barrel-webgl';
  renderer.domElement.tabIndex = 0;
  renderer.domElement.setAttribute('aria-label', 'Rotatable 3D view of the silicon pixel barrel with one sensor group and the particle track back to the beam axis. Drag to rotate, right-drag or shift-drag to move, scroll to zoom, space plays.');
  frame.prepend(renderer.domElement);

  const labelRenderer = new CSS2DRenderer();
  labelRenderer.domElement.className = 'barrel-labels';
  frame.insertBefore(labelRenderer.domElement, renderer.domElement.nextSibling);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 4000);
  scene.add(new THREE.AmbientLight(0xbfd6ff, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-60, 140, 90);
  scene.add(sun);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.screenSpacePanning = true;
  controls.minDistance = 0.05;
  controls.maxDistance = 10000; // the end-on view sits about 3 m away (more in a portrait window)
  // The scene spans 518 mm (barrel) down to 0.1 mm (sensor thickness). OrbitControls
  // scales the distance to the orbit target on each wheel step, so with the target
  // fixed at the barrel centre the zoom crawls toward the beam axis and never reaches
  // the sensor. Instead, zoom toward the cursor and, before each step, move the target
  // to the depth of the surface under the cursor (see the wheel listener below).
  controls.zoomToCursor = true;
  controls.zoomSpeed = 2;

  // Sensor local frame (µm) → scene (mm): columns are the images of the local unit vectors.
  const sensorFrame = (placement) => {
    const col = (v) => new THREE.Vector3(...toBarrelScene(localDirToBarrel(v, placement)));
    const m = new THREE.Matrix4().makeBasis(col({ x: 1, y: 0, z: 0 }), col({ x: 0, y: 1, z: 0 }), col({ x: 0, y: 0, z: 1 }));
    m.setPosition(V(localToBarrel({ x: 0, y: 0, z: 0 }, placement)));
    return m;
  };
  let sensorCenter = new THREE.Vector3();
  const placementKey = (p) => `${p.alongBeam}|${p.z}|${p.offset}`;

  const texData = new Uint8Array(SENSOR.pixelsX * SENSOR.pixelsY * 4);
  const pixelTexture = new THREE.DataTexture(texData, SENSOR.pixelsX, SENSOR.pixelsY, THREE.RGBAFormat);
  pixelTexture.magFilter = THREE.NearestFilter;
  pixelTexture.minFilter = THREE.LinearMipmapLinearFilter;
  pixelTexture.generateMipmaps = true;
  pixelTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  pixelTexture.colorSpace = THREE.SRGBColorSpace;
  const keep = new Set([pixelTexture]);

  let staticGroup = null;
  let staticKey = '';
  let trackGroup = null;
  let trackKey = '';
  let track = null; // { data: barrelTrack(...), particle, markers: [{ object, progress, flag }], sensorDot }
  let sensorDot = null;
  let reveal = 1; // how much of the track, from the vertex, is drawn (the tour grows it)
  let overlayGroup = null; // other events (tour): [{ group, line, count, head, points, slab, edges, materials }]
  let overlays = [];
  let preset = 'barrel';
  let applyingCamera = false;
  let dirty = true;
  let frameHandle = null;
  let width = 1;
  let height = 1;

  const state = () => getState();
  const circle = (x, radius, segments = 128) => {
    const pts = [];
    for (let i = 0; i < segments; i++) {
      const a = (2 * Math.PI * i) / segments;
      pts.push(new THREE.Vector3(x * K, radius * K * Math.cos(a), radius * K * Math.sin(a)));
    }
    return new THREE.BufferGeometry().setFromPoints(pts);
  };
  const lineOf = (points, color, opacity = 1, dashed = false) => {
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const material = dashed
      ? new THREE.LineDashedMaterial({ color, transparent: true, opacity, dashSize: 4, gapSize: 3, depthWrite: false })
      : new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
    const line = new THREE.Line(geometry, material);
    if (dashed) line.computeLineDistances();
    return line;
  };
  // Tracks: a constant width in screen pixels at any zoom (WebGL lines are 1 px).
  const wideLine = (points, color, width, opacity = 1) => {
    const geometry = new LineGeometry();
    geometry.setPositions(points.flatMap((p) => [p.x, p.y, p.z]));
    const material = new LineMaterial({ color, linewidth: width, transparent: true, opacity, depthWrite: false });
    return new Line2(geometry, material);
  };
  /** Show the first n points of a wide line (n − 1 segments). */
  const showPoints = (line, n) => { line.geometry.instanceCount = Math.max(0, n - 1); };
  // Round dots: WebGL points are squares, so each is masked by a disc with a soft, antialiased edge.
  const disc = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d');
    const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    glow.addColorStop(0, '#fff');
    glow.addColorStop(0.82, '#fff');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 64, 64);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  })();
  keep.add(disc);
  const dot = (position, color, size, opacity = 1) => {
    const geometry = new THREE.BufferGeometry().setFromPoints([position]);
    const material = new THREE.PointsMaterial({ color, size, map: disc, sizeAttenuation: false, transparent: true, opacity, depthTest: false });
    const points = new THREE.Points(geometry, material);
    points.renderOrder = 10;
    return points;
  };

  /* ------------------------------------------------------------------ */
  function buildStatic(placement) {
    const s = state();
    const key = `${s.showGrid}|${s.showLuminous}|${s.showBarrelLabels}|${placementKey(placement)}|${yLocalOf(s)}`;
    if (key === staticKey) return;
    staticKey = key;
    sensorCenter = V(localToBarrel({ x: 0, y: 0, z: 0 }, placement));
    if (staticGroup) { scene.remove(staticGroup); disposeTree(staticGroup, keep); }
    staticGroup = new THREE.Group();
    const R = BARREL.radius;
    const H = BARREL.halfLength;

    // Cylinder shell: faint surface, end rings and longitudinal lines.
    const shell = new THREE.Mesh(
      new THREE.CylinderGeometry(R * K, R * K, 2 * H * K, 96, 1, true),
      new THREE.MeshBasicMaterial({ color: COLORS.shell, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }),
    );
    shell.rotation.z = Math.PI / 2; // cylinder axis Y → scene x (the beam)
    shell.userData.zoomFallback = true; // the wheel zoom passes through it (see the wheel listener)
    staticGroup.add(shell);
    for (const x of [-H, H]) {
      staticGroup.add(new THREE.LineLoop(circle(x, R), new THREE.LineBasicMaterial({ color: COLORS.shellLine, transparent: true, opacity: 0.8 })));
    }
    const rails = [];
    for (let i = 0; i < 24; i++) {
      const a = (2 * Math.PI * i) / 24;
      rails.push(new THREE.Vector3(-H * K, R * K * Math.cos(a), R * K * Math.sin(a)), new THREE.Vector3(H * K, R * K * Math.cos(a), R * K * Math.sin(a)));
    }
    staticGroup.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(rails), new THREE.LineBasicMaterial({ color: COLORS.shellLine, transparent: true, opacity: 0.22 })));

    // Beam axis, and the luminous region: a 1 × 1 × 1 mm cube at the centre.
    const ext = H + 20;
    staticGroup.add(lineOf([new THREE.Vector3(-ext * K, 0, 0), new THREE.Vector3(ext * K, 0, 0)], COLORS.axis, 0.7, true));
    if (s.showLuminous) {
      const side = 2 * BARREL.luminousHalf * K;
      const cube = new THREE.BoxGeometry(side, side, side);
      staticGroup.add(new THREE.Mesh(cube, new THREE.MeshBasicMaterial({ color: COLORS.luminous, transparent: true, opacity: 0.35, depthWrite: false })));
      staticGroup.add(new THREE.LineSegments(new THREE.EdgesGeometry(cube), new THREE.LineBasicMaterial({ color: COLORS.luminous })));
    }

    // The sensor group, in its own local frame in µm.
    const sensor = new THREE.Group();
    sensor.matrixAutoUpdate = false;
    sensor.matrix.copy(sensorFrame(placement));
    const W = 2 * SENSOR.halfX;
    const D = 2 * SENSOR.halfY;
    const T = SENSOR.thickness;
    const box = new THREE.BoxGeometry(W, D, T);
    const slab = new THREE.Mesh(box, new THREE.MeshPhysicalMaterial({
      color: COLORS.slab, transparent: true, opacity: 0.3, roughness: 0.35, metalness: 0.05, depthWrite: false, side: THREE.DoubleSide,
    }));
    slab.position.z = -T / 2;
    slab.renderOrder = 1;
    sensor.add(slab);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color: COLORS.slabEdge }));
    edges.position.z = -T / 2;
    sensor.add(edges);
    const pads = new THREE.Mesh(
      new THREE.PlaneGeometry(W, D),
      new THREE.MeshBasicMaterial({ map: pixelTexture, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    );
    pads.position.z = 0.3;
    pads.renderOrder = 3;
    sensor.add(pads);
    if (s.showGrid) {
      const minor = [];
      const axes = [];
      for (let col = 0; col <= SENSOR.pixelsX; col++) {
        const x = -SENSOR.halfX + col * SENSOR.pitchX;
        (col === SENSOR.pixelsX / 2 ? axes : minor).push(x, -SENSOR.halfY, 0, x, SENSOR.halfY, 0);
      }
      for (let row = 0; row <= SENSOR.pixelsY; row++) {
        const y = -SENSOR.halfY + row * SENSOR.pitchY;
        (row === SENSOR.pixelsY / 2 ? axes : minor).push(-SENSOR.halfX, y, 0, SENSOR.halfX, y, 0);
      }
      for (const [list, color, opacity] of [[minor, COLORS.gridMinor, 0.1], [axes, COLORS.gridAxis, 0.9]]) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
        const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
        lines.position.z = 0.6;
        lines.renderOrder = 4;
        sensor.add(lines);
      }
    }
    staticGroup.add(sensor);

    // The flat module the sensor lies on: from its tangent point on the barrel,
    // along r-φ, to y-local, where the track crosses it.
    const yl = yLocalOf(s);
    if (yl) {
      const onModule = (t) => V(localToBarrel({ x: 0, y: 0, z: 0 }, { ...placement, offset: t }));
      staticGroup.add(lineOf([onModule(0), onModule(yl)], COLORS.dimension, 0.9, true));
    }

    // A fixed-size marker so the 2.4 mm tile can be found in the 518 mm barrel; hidden when close.
    sensorDot = dot(sensorCenter.clone(), COLORS.top, 9, 0.55);
    staticGroup.add(sensorDot);

    if (s.showBarrelLabels) {
      const add = (text, cls, position, center) => {
        const label = makeLabel(text, cls, center);
        label.position.copy(position);
        staticGroup.add(label);
      };
      const edgeX = H * K;
      add('beam axis', 'dim', new THREE.Vector3((H + 22) * K, 0, 0), [0, 0.5]);
      add(`z = ${signedMm(-H)}`, 'tick', new THREE.Vector3(-edgeX, -R * K - 1.5, 0), [0.5, 0]);
      add(`z = ${signedMm(H)}`, 'tick', new THREE.Vector3(edgeX, -R * K - 1.5, 0), [0.5, 0]);
      // R dimension at the +z end ring, L dimension below the barrel.
      staticGroup.add(lineOf([new THREE.Vector3(edgeX, 0, 0), new THREE.Vector3(edgeX, R * K, 0)], COLORS.dimension, 0.9));
      add(`R = ${mm(R)}`, 'dim', new THREE.Vector3(edgeX, (R * K) / 2, 0), [-0.1, 0.5]);
      const below = -R * K - 8;
      staticGroup.add(lineOf([new THREE.Vector3(-edgeX, below, 0), new THREE.Vector3(edgeX, below, 0)], COLORS.dimension, 0.9));
      add(`L = ${mm(2 * H)}`, 'dim', new THREE.Vector3(0, below, 0), [0.5, -0.2]);
      if (s.showLuminous) { const d = mm(2 * BARREL.luminousHalf).replace(' mm', ''); add(`luminous region ${d} × ${d} × ${d} mm`, 'start', new THREE.Vector3(0, -5, 0), [0.5, 0]); }
      const yLocal = yl === null ? '' : ` · y-local ${yl < 0 ? '−' : '+'}${(Math.abs(yl) / 1000).toFixed(2)} mm`;
      add(`sensor ${mm(2 * SENSOR.halfX)} × ${mm(2 * SENSOR.halfY)}${yLocal}`, 'top', sensorCenter.clone().add(new THREE.Vector3(0, 6, 0)), [0.5, 1]);
    }
    scene.add(staticGroup);
    staticGroup.updateMatrixWorld(true); // the wheel raycast may run before the next render
  }

  /* ------------------------------------------------------------------ */
  function buildTrack(data) {
    const s = state();
    const key = [s.x0, s.y0, s.z0, s.thetaX, s.thetaY, placementKey(data.placement), s.markTop, s.markMid, s.markExit, s.showBarrelLabels, s.mode, s.charge?.key].join('|');
    if (key === trackKey) return;
    trackKey = key;
    if (trackGroup) { scene.remove(trackGroup); disposeTree(trackGroup, keep); }
    trackGroup = new THREE.Group();
    track = null;
    fillPixelRgba(texData, s, SENSOR.pixelsX * SENSOR.pixelsY);
    pixelTexture.needsUpdate = true;

    // From the vertex to the sensor: the helix in the 3.8 T field when the event gives pT, else straight.
    const approach = approachPoints(data);
    const approachLine = wideLine(approach, COLORS.approach, TRACK_WIDTH, 0.95);
    trackGroup.add(approachLine);
    const siliconLine = wideLine([V(data.top), V(data.exit)], COLORS.inSilicon, TRACK_WIDTH);
    trackGroup.add(siliconLine);
    trackGroup.add(dot(V(data.vertex), COLORS.approach, 8, 0.9));
    if (s.showBarrelLabels && data.vertexBehind) { // a vertex downstream of the sensor (extreme tangential slope) is not labelled
      const label = makeLabel(`vertex z = ${signedMm(data.vertex.x)}${data.impactParameter >= 50 ? ` · d₀ ${Number((data.impactParameter / 1000).toFixed(1))} mm` : ''}${data.helix ? ` · ρ ${Number((data.helix.radius / 1e6).toFixed(2))} m` : ''}${data.inLuminousRegion ? '' : ' · outside the luminous region'}`, 'start', [0.5, 1.4]);
      label.position.copy(V(data.vertex));
      trackGroup.add(label);
    }
    const markers = [];
    const mark = (flag, p, z, color) => {
      if (!s[flag]) return;
      const object = dot(V(p), color, 8);
      trackGroup.add(object);
      markers.push({ object, progress: progressAtZ(data.trace, z) });
    };
    mark('markTop', data.top, SENSOR.zTop, COLORS.top);
    mark('markMid', data.mid, SENSOR.zMid, COLORS.mid);
    mark('markExit', data.exit, SENSOR.zBottom, COLORS.exit);
    const particle = dot(new THREE.Vector3(), COLORS.particle, 10); // white disc at the origin; updateDynamic sets its position
    trackGroup.add(particle);
    const head = dot(approach[0].clone(), COLORS.approach, 9); // tip of the track while it grows (the tour)
    head.visible = false;
    trackGroup.add(head);
    track = { data, particle, markers, approachLine, approach, siliconLine, head };
    scene.add(trackGroup);
  }

  /** The track from the vertex to the top crossing: the helix, or a straight line, as HELIX_SEGMENTS + 1 points. */
  function approachPoints(data) {
    return Array.from({ length: HELIX_SEGMENTS + 1 }, (_, i) => {
      const u = i / HELIX_SEGMENTS;
      if (data.helix) return i === HELIX_SEGMENTS ? V(data.top) : V(pointOnHelix(data.helix, u));
      return V(data.vertex).lerp(V(data.top), u);
    });
  }

  /** Points drawn of a line of `count` points when a fraction r of it is shown. */
  const revealCount = (r, count) => (r <= 0 ? 0 : r >= 1 ? count : Math.max(2, Math.round(r * (count - 1)) + 1));

  /* ------------------------------------------------------------------ */
  // Other events, drawn around the beam axis for the tour. Each is the event's
  // own barrelTrack (sensor placement, helix), rotated by a display azimuth φ
  // about the beam axis, which maps a helix in the axial field to a helix.
  const OVERLAY_COLORS = [0x5ad8ff, 0xb48cff, 0xff7ab6, 0x7dffb0, 0xffd84d, 0x6f9bff, 0xff8f6b, 0x9df0ff];

  function setOverlays(items = []) {
    if (overlayGroup) { scene.remove(overlayGroup); disposeTree(overlayGroup, keep); }
    overlayGroup = null;
    overlays = [];
    dirty = true;
    if (!items.length) return;
    overlayGroup = new THREE.Group();
    const W = 2 * SENSOR.halfX;
    const D = 2 * SENSOR.halfY;
    const T = SENSOR.thickness;
    items.forEach((item, i) => {
      const data = barrelTrack(item.params);
      const color = item.color ?? OVERLAY_COLORS[i % OVERLAY_COLORS.length];
      const group = new THREE.Group();
      group.rotation.x = item.phi ?? 0;
      const sensor = new THREE.Group();
      sensor.matrixAutoUpdate = false;
      sensor.matrix.copy(sensorFrame(data.placement));
      const box = new THREE.BoxGeometry(W, D, T);
      const slab = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide }));
      slab.position.z = -T / 2;
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.5 }));
      edges.position.z = -T / 2;
      sensor.add(slab, edges);
      group.add(sensor);
      const points = approachPoints(data);
      const line = wideLine(points, color, TRACK_WIDTH, 0.95);
      group.add(line);
      const head = dot(points[0].clone(), color, 7);
      group.add(head);
      overlayGroup.add(group);
      overlays.push({ line, count: points.length, head, points, slab, edges });
    });
    scene.add(overlayGroup);
    setOverlayStyle({});
  }

  /** Per frame (tour): how far each overlay track has grown (0..1) and the overall opacity of the overlays. */
  function setOverlayStyle({ reveals = [], opacity = 1 }) {
    overlays.forEach((o, i) => {
      const r = reveals[i] ?? 1;
      const n = revealCount(r, o.count);
      showPoints(o.line, n);
      o.head.visible = r > 0;
      o.head.position.copy(o.points[Math.max(0, n - 1)]);
      const lit = r >= 1 ? 1 : 0; // the sensor lights up when its track arrives
      const sensorOpacity = [0.25 + 0.35 * lit, 0.5 + 0.5 * lit];
      o.slab.material.opacity = sensorOpacity[0] * opacity;
      o.edges.material.opacity = sensorOpacity[1] * opacity;
      o.line.material.opacity = 0.95 * opacity;
      o.head.material.opacity = opacity;
    });
    dirty = true;
  }

  /** Per-frame state that follows the animation and the camera, not geometry. */
  function updateDynamic() {
    const s = state();
    if (track) {
      const shown = revealCount(reveal, track.approach.length);
      showPoints(track.approachLine, shown);
      track.siliconLine.visible = reveal >= 1;
      track.head.visible = reveal > 0 && reveal < 1;
      if (track.head.visible) track.head.position.copy(track.approach[shown - 1]);
      const at = barrelPointAtProgress(track.data, s.progress);
      track.particle.position.copy(V(at));
      for (const m of track.markers) m.object.visible = s.progress >= m.progress - 1e-9;
    }
    const distance = camera.position.distanceTo(controls.target);
    if (sensorDot) sensorDot.visible = camera.position.distanceTo(sensorCenter) > 25;
    const near = THREE.MathUtils.clamp(distance / 300, 0.01, 2);
    const far = distance + 1500;
    if (Math.abs(camera.near - near) > 1e-6 || Math.abs(camera.far - far) > 1) {
      camera.near = near;
      camera.far = far;
      camera.updateProjectionMatrix();
    }
  }

  /* ------------------------------------------------------------------ */
  function placeCamera(target, direction, distance) {
    applyingCamera = true;
    controls.target.copy(target);
    camera.position.copy(target).addScaledVector(new THREE.Vector3(...direction).normalize(), distance);
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    const damping = controls.enableDamping;
    controls.enableDamping = false;
    controls.update(); // drop any leftover drag momentum
    controls.enableDamping = damping;
    applyingCamera = false;
    dirty = true;
  }

  /** Camera of a preset for the current window and track: { target (Vector3), direction, distance, fov }. */
  function presetPose(name) {
    const fov = PRESETS[name]?.fov ?? FOV;
    const tanV = Math.tan(THREE.MathUtils.degToRad(fov) / 2);
    if (name === 'endOn') {
      // The barrel cross-section with some margin, centred on the beam axis at the sensor's z.
      const half = BARREL.radius * K + 4;
      return { target: new THREE.Vector3(sensorCenter.x, 0, 0), direction: PRESETS.endOn.dir, distance: (1.15 * half) / (tanV * Math.min(1, camera.aspect)), fov };
    }
    if (name === 'sensor') {
      return { target: track ? V(track.data.top) : sensorCenter.clone(), direction: PRESETS.sensor.dir, distance: PRESETS.sensor.distance, fov };
    }
    const distance = 1.4 * Math.max((BARREL.halfLength * K + 5) / (tanV * camera.aspect), (BARREL.radius * K * 2.4) / tanV);
    return { target: new THREE.Vector3(0, 0, 0), direction: PRESETS.barrel.dir, distance, fov };
  }

  function setFov(fov) {
    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }

  function setPreset(name) {
    preset = PRESETS[name] ? name : 'barrel';
    const pose = presetPose(preset);
    setFov(pose.fov);
    placeCamera(pose.target, pose.direction, pose.distance);
    onPresetChange?.(preset);
  }

  /** Scripted camera (the tour): target in scene mm, direction toward the camera, distance in mm, fov in degrees (default the normal lens). */
  function setCamera({ target, direction, distance, fov = FOV }) {
    preset = 'custom';
    setFov(fov);
    placeCamera(new THREE.Vector3(...target), direction, distance);
  }

  // Runs before OrbitControls' own wheel handler (capture phase). The target moves
  // along the view axis only, so the picture does not change; the zoom step then
  // becomes a fraction of the distance to the surface under the cursor, so the
  // camera slows down near it and never passes through it. The barrel shell is
  // drawn see-through, so it only counts when nothing else is under the cursor,
  // and then its far wall: the zoom enters the barrel instead of stopping on it.
  // Over empty space the target is left where it is.
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const forward = new THREE.Vector3();
  // On the parent, in the capture phase: runs before the canvas's own listeners in every browser.
  frame.addEventListener('wheel', (event) => {
    // Same conditions under which OrbitControls ignores the wheel (state -1 = none, e.g. not mid-drag).
    if (event.target !== renderer.domElement || !controls.enabled || !controls.enableZoom || controls.state !== -1 || !staticGroup) return;
    camera.updateMatrixWorld();
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((event.clientY - rect.top) / rect.height) * 2);
    raycaster.setFromCamera(pointer, camera);
    const meshes = [];
    staticGroup.traverseVisible((object) => { if (object.isMesh) meshes.push(object); });
    const hits = raycaster.intersectObjects(meshes, false); // nearest first
    const hit = hits.find((h) => !h.object.userData.zoomFallback) ?? hits.at(-1);
    if (!hit) return;
    camera.getWorldDirection(forward);
    const depth = forward.dot(hit.point.sub(camera.position));
    if (depth > controls.minDistance) controls.target.copy(camera.position).addScaledVector(forward, Math.min(depth, controls.maxDistance));
  }, { capture: true, passive: true });

  controls.addEventListener('start', () => {
    if (applyingCamera || preset === 'custom') return;
    preset = 'custom';
    onPresetChange?.('custom');
  });
  // OrbitControls applies a wheel step inside its own event handler (it calls
  // update() there), so the loop's update() sees no movement afterwards: redraw
  // on every change instead, or the zoom shows only at the next drag or click.
  controls.addEventListener('change', () => { dirty = true; });

  /* ------------------------------------------------------------------ */
  function loop() {
    frameHandle = requestAnimationFrame(loop);
    // Idle while another view is shown; redraw once on return.
    if (frame.dataset.view !== 'barrel') { dirty = true; return; }
    const moved = controls.update();
    if (!dirty && !moved) return;
    dirty = false;
    updateDynamic();
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
  }

  let placedAt = null;
  function render() {
    const data = barrelTrack(state()); // also decides where the sensor sits (barrelPlacement)
    buildStatic(data.placement);
    buildTrack(data);
    // The close-up and the end-on view look at the sensor: follow it when an event moves the sensor.
    if (placedAt !== null && placedAt !== placementKey(data.placement) && (preset === 'sensor' || preset === 'endOn')) setPreset(preset);
    placedAt = placementKey(data.placement);
    dirty = true;
  }

  function resize() {
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const first = width === 1 && height === 1;
    width = rect.width;
    height = rect.height;
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(width, height, false);
    labelRenderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    // The whole-barrel and end-on distances depend on the aspect ratio: frame at first, and again after a resize.
    if (preset === 'barrel' || preset === 'endOn' || (first && preset !== 'custom')) setPreset(preset);
    dirty = true;
  }

  function exportPNG() {
    updateDynamic();
    renderer.setClearColor(0x0c1729, 1);
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL('image/png');
    renderer.setClearColor(0x000000, 0);
    renderer.render(scene, camera);
    return url;
  }

  function dispose() {
    cancelAnimationFrame(frameHandle);
    controls.dispose();
    if (staticGroup) disposeTree(staticGroup, keep);
    if (trackGroup) disposeTree(trackGroup, keep);
    if (overlayGroup) disposeTree(overlayGroup, keep);
    pixelTexture.dispose();
    disc.dispose();
    renderer.dispose();
    renderer.domElement.remove();
    labelRenderer.domElement.remove();
  }

  renderer.domElement.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    cancelAnimationFrame(frameHandle);
  });
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    staticKey = '';
    trackKey = '';
    pixelTexture.needsUpdate = true;
    render();
    loop();
  });

  render();
  loop();

  return {
    kind: 'webgl',
    element: renderer.domElement,
    render,
    resize,
    setPreset,
    preset: () => preset,
    /** The tour's scripted camera and drawing (see tour.js). */
    presetPose: (name) => { const p = presetPose(name); return { ...p, target: p.target.toArray() }; },
    setCamera,
    setReveal: (r) => { reveal = Math.min(1, Math.max(0, r)); dirty = true; },
    setOverlays,
    setOverlayStyle,
    get overlayCount() { return overlays.length; },
    exportPNG,
    dispose,
    /** Read-only numbers for the readout and the integration checks. */
    get track() { return track?.data ?? null; },
    /** Camera target in mm, for the integration checks. */
    get cameraTarget() { return controls.target.toArray(); },
    /** Camera position in mm, for the integration checks. */
    get cameraPosition() { return camera.position.toArray(); },
  };
}
