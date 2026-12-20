/**
 * Motor 3D nativo em Canvas 2D (100% vanilla JS, zero bibliotecas externas)
 * para renderização realista de poliedros físicos: d4, d6, d8, d10, d12, d20 e d100.
 *
 * - Geometrias poliédricas reais em 3D com normais, tangentes e faces numeradas.
 * - Projeção em perspectiva, iluminação direcional + especular de resina polida,
 *   chanfro (bevel) visual, micro-textura controlada e sombra de contato dinâmica.
 * - Movimentação física simplificada: lançamento, queda, quicadas, rotação 3D,
 *   atrito, desaceleração progressiva, micro-oscilação e parada natural.
 * - Orientação final determinística via quatérnios garantindo que a face voltada
 *   ao jogador exiba exatamente o valor sorteado pelo motor matemático (dice.js).
 */

import {
  createRevealParticles,
  drawRitualCircleBackdrop,
  stepAndDrawRevealEffects,
} from './diceCinematics.js';
import { ELEMENT_DICE_PALETTES } from './diceElementVfx.js';

const PHI = (1 + Math.sqrt(5)) / 2;

/* ==================== ÁLGEBRA VETORIAL E QUATÉRNIOS ==================== */

function vec3(x, y, z) {
  return [x, y, z];
}

function vAdd(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function vSub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function vScale(a, s) {
  return [a[0] * s, a[1] * s, a[2] * s];
}

function vDot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function vCross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function vLen(a) {
  return Math.hypot(a[0], a[1], a[2]);
}

function vNorm(a) {
  const l = vLen(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

function qNorm(q) {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

function qMul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

function qFromAxisAngle(axis, angle) {
  const n = vNorm(axis);
  const half = angle * 0.5;
  const s = Math.sin(half);
  return [n[0] * s, n[1] * s, n[2] * s, Math.cos(half)];
}

function qFromTo(from, to) {
  const f = vNorm(from);
  const t = vNorm(to);
  const d = vDot(f, t);
  if (d >= 0.999999) return [0, 0, 0, 1];
  if (d <= -0.999999) {
    let ortho = vCross([1, 0, 0], f);
    if (vLen(ortho) < 0.001) ortho = vCross([0, 1, 0], f);
    return qFromAxisAngle(ortho, Math.PI);
  }
  const c = vCross(f, t);
  return qNorm([c[0], c[1], c[2], 1 + d]);
}

function qRotateVec(q, v) {
  const [qx, qy, qz, qw] = q;
  const [vx, vy, vz] = v;
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  return [
    vx + qw * tx + (qy * tz - qz * ty),
    vy + qw * ty + (qz * tx - qx * tz),
    vz + qw * tz + (qx * ty - qy * tx),
  ];
}

function qSlerp(a, b, t) {
  let [ax, ay, az, aw] = a;
  let [bx, by, bz, bw] = b;
  let dot = ax * bx + ay * by + az * bz + aw * bw;
  if (dot < 0) {
    dot = -dot;
    bx = -bx; by = -by; bz = -bz; bw = -bw;
  }
  if (dot > 0.9995) {
    return qNorm([
      ax + t * (bx - ax),
      ay + t * (by - ay),
      az + t * (bz - az),
      aw + t * (bw - aw),
    ]);
  }
  const theta0 = Math.acos(Math.min(1, Math.max(-1, dot)));
  const theta = theta0 * t;
  const sinT0 = Math.sin(theta0);
  const s0 = Math.cos(theta) - dot * (Math.sin(theta) / sinT0);
  const s1 = Math.sin(theta) / sinT0;
  return qNorm([
    s0 * ax + s1 * bx,
    s0 * ay + s1 * by,
    s0 * az + s1 * bz,
    s0 * aw + s1 * bw,
  ]);
}

/* ==================== CONSTRUTOR DE POLIEDROS REAIS ==================== */

/**
 * Camada 3 — Rotação visual do número dentro da face:
 * Calcula uma base tangente ortonormal dextrógira (tangentU, tangentV, normal)
 * alinhada à geometria canônica da face para que o polígono e o número fiquem
 * perfeitamente eretos (base horizontal embaixo no polígono; eixo vertical no kite).
 */
function computeFaceBasis(verts, ordered, rawIdxList, normal, faceLayout) {
  if (faceLayout === 'kite') {
    // No trapezoedro pentagonal (d10/d100), rawIdxList[0] é o polo e rawIdxList[2]
    // é a ponta oposta no eixo de simetria vertical do kite.
    const axisDir = vSub(verts[rawIdxList[2]], verts[rawIdxList[0]]);
    const tangentV = vNorm(vSub(axisDir, vScale(normal, vDot(axisDir, normal))));
    const tangentU = vNorm(vCross(tangentV, normal));
    return { tangentU, tangentV };
  }

  // Para polígonos regulares (d4, d6, d8, d12, d20): como `ordered` é CCW em torno
  // da normal externa e no Canvas +Y aponta para baixo, usar ordered[1] -> ordered[0]
  // posiciona a aresta reta como base horizontal inferior e o vértice apontando para cima.
  const baseEdge = vNorm(vSub(verts[ordered[0]], verts[ordered[1]]));
  const tangentU = vNorm(vSub(baseEdge, vScale(normal, vDot(baseEdge, normal))));
  const tangentV = vNorm(vCross(normal, tangentU));
  return { tangentU, tangentV };
}

function buildMeshFromFaces(rawVerts, rawFaces, labels, faceLayout = 'polygon') {
  const verts = rawVerts.map((v) => vNorm(v));
  const faces = rawFaces.map((idxList, fIdx) => {
    let center = [0, 0, 0];
    for (const i of idxList) center = vAdd(center, verts[i]);
    center = vScale(center, 1 / idxList.length);

    // Garante winding CCW voltado para fora (dot(normal, center) > 0)
    const e1 = vSub(verts[idxList[1]], verts[idxList[0]]);
    const e2 = vSub(verts[idxList[2]], verts[idxList[0]]);
    let normal = vNorm(vCross(e1, e2));
    let ordered = idxList.slice();
    if (vDot(normal, center) < 0) {
      ordered.reverse();
      normal = vScale(normal, -1);
    }

    // Base tangente ortonormal (u, v) na face para projetar o número sobre o polígono
    const { tangentU, tangentV } = computeFaceBasis(verts, ordered, idxList, normal, faceLayout);

    // Raio inscrito aproximado da face para escalar a tipografia
    let minEdgeDist = Infinity;
    for (let k = 0; k < ordered.length; k++) {
      const a = verts[ordered[k]];
      const b = verts[ordered[(k + 1) % ordered.length]];
      const mid = vScale(vAdd(a, b), 0.5);
      const dist = vLen(vSub(mid, center));
      if (dist < minEdgeDist) minEdgeDist = dist;
    }

    return {
      indices: ordered,
      center,
      normal,
      tangentU,
      tangentV,
      inradius: minEdgeDist,
      label: String(labels[fIdx] ?? fIdx + 1),
      grainSeed: (fIdx * 9301 + 49297) % 233280,
    };
  });

  return { verts, faces };
}

function createD4Mesh() {
  const verts = [
    vec3(1, 1, 1),
    vec3(1, -1, -1),
    vec3(-1, 1, -1),
    vec3(-1, -1, 1),
  ];
  const faces = [
    [0, 1, 2],
    [0, 3, 1],
    [0, 2, 3],
    [1, 3, 2],
  ];
  return buildMeshFromFaces(verts, faces, [1, 2, 3, 4]);
}

function createD6Mesh() {
  const verts = [
    vec3(-1, -1, 1),  // 0
    vec3(1, -1, 1),   // 1
    vec3(1, 1, 1),    // 2
    vec3(-1, 1, 1),   // 3
    vec3(-1, -1, -1), // 4
    vec3(1, -1, -1),  // 5
    vec3(1, 1, -1),   // 6
    vec3(-1, 1, -1),  // 7
  ];
  const faces = [
    [0, 1, 2, 3], // +Z -> 1
    [5, 4, 7, 6], // -Z -> 6
    [1, 5, 6, 2], // +X -> 2
    [4, 0, 3, 7], // -X -> 5
    [3, 2, 6, 7], // +Y -> 3
    [4, 5, 1, 0], // -Y -> 4
  ];
  return buildMeshFromFaces(verts, faces, [1, 6, 2, 5, 3, 4]);
}

function createD8Mesh() {
  const verts = [
    vec3(0, 1, 0),  // 0 top
    vec3(0, -1, 0), // 1 bottom
    vec3(1, 0, 0),  // 2
    vec3(0, 0, 1),  // 3
    vec3(-1, 0, 0), // 4
    vec3(0, 0, -1), // 5
  ];
  const faces = [
    [0, 3, 2],
    [0, 4, 3],
    [0, 5, 4],
    [0, 2, 5],
    [1, 2, 3],
    [1, 3, 4],
    [1, 4, 5],
    [1, 5, 2],
  ];
  return buildMeshFromFaces(verts, faces, [1, 2, 3, 4, 8, 7, 6, 5]);
}

function createD10Mesh(isD100 = false) {
  // Trapezoedro pentagonal: 2 polos + 2 anéis de 5 vértices intercalados
  const verts = [vec3(0, 1.05, 0), vec3(0, -1.05, 0)];
  const h = 0.14;
  const r = 1.0;
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * Math.PI) / 5;
    verts.push(vec3(r * Math.cos(a), h, r * Math.sin(a)));
  }
  for (let i = 0; i < 5; i++) {
    const a = ((i + 0.5) * 2 * Math.PI) / 5;
    verts.push(vec3(r * Math.cos(a), -h, r * Math.sin(a)));
  }

  const faces = [];
  for (let i = 0; i < 5; i++) {
    const u0 = 2 + i;
    const u1 = 2 + ((i + 1) % 5);
    const l0 = 7 + i;
    const lPrev = 7 + ((i + 4) % 5);
    faces.push([0, u0, l0, u1]);
    faces.push([1, l0, u0, lPrev]);
  }

  const labels = isD100
    ? [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]
    : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  return buildMeshFromFaces(verts, faces, labels, 'kite');
}

function createD20Mesh() {
  const verts = [
    vec3(-1, PHI, 0), vec3(1, PHI, 0), vec3(-1, -PHI, 0), vec3(1, -PHI, 0),
    vec3(0, -1, PHI), vec3(0, 1, PHI), vec3(0, -1, -PHI), vec3(0, 1, -PHI),
    vec3(PHI, 0, -1), vec3(PHI, 0, 1), vec3(-PHI, 0, -1), vec3(-PHI, 0, 1),
  ];
  const faces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];
  const labels = [20, 2, 12, 18, 8, 14, 4, 16, 6, 10, 1, 19, 9, 3, 13, 7, 17, 5, 15, 11];
  return buildMeshFromFaces(verts, faces, labels);
}

function createD12Mesh() {
  // Dual do icosaedro: os 20 vértices são os centros das 20 faces do icosaedro,
  // e as 12 faces pentagonais correspondem aos 12 vértices do icosaedro.
  const ico = createD20Mesh();
  const dodecVerts = ico.faces.map((f) => vNorm(f.center));
  const dodecFaces = [];

  for (let vIdx = 0; vIdx < ico.verts.length; vIdx++) {
    const axis = ico.verts[vIdx];
    const adj = [];
    for (let fIdx = 0; fIdx < ico.faces.length; fIdx++) {
      if (ico.faces[fIdx].indices.includes(vIdx)) {
        adj.push(fIdx);
      }
    }
    // Ordena os 5 centros em volta do eixo normal
    const ref = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = vNorm(vCross(ref, axis));
    const v = vNorm(vCross(axis, u));
    adj.sort((a, b) => {
      const angA = Math.atan2(vDot(dodecVerts[a], v), vDot(dodecVerts[a], u));
      const angB = Math.atan2(vDot(dodecVerts[b], v), vDot(dodecVerts[b], u));
      return angA - angB;
    });
    dodecFaces.push(adj);
  }

  return buildMeshFromFaces(dodecVerts, dodecFaces, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
}

const MESH_CACHE = new Map();

/**
 * Cria (ou recupera do cache) a geometria 3D exata para o tipo de dado solicitado.
 */
export function createDieMesh(sides) {
  const s = Number(sides) || 20;
  const key = s === 4 || s === 6 || s === 8 || s === 10 || s === 12 || s === 20 || s === 100 ? s : 20;
  if (MESH_CACHE.has(key)) return MESH_CACHE.get(key);

  let mesh;
  if (key === 4) mesh = createD4Mesh();
  else if (key === 6) mesh = createD6Mesh();
  else if (key === 8) mesh = createD8Mesh();
  else if (key === 10) mesh = createD10Mesh(false);
  else if (key === 100) mesh = createD10Mesh(true);
  else if (key === 12) mesh = createD12Mesh();
  else mesh = createD20Mesh();

  MESH_CACHE.set(key, mesh);
  return mesh;
}

/**
 * Camada 2 — Orientação final da face sorteada:
 * Calcula o quatérnio exato que orienta a face alvo voltada para a câmera (+Z),
 * com o eixo horizontal do número (tangentU) rigorosamente alinhado ao eixo +X
 * da tela (0° de inclinação diagonal) e sem qualquer rolamento ou cisalhamento.
 *
 * Aplica apenas um pitch simétrico muito sutil em torno do eixo X (tiltY = 0, tiltZ = 0)
 * para manter a percepção de profundidade 3D sem entortar o número.
 */
export function computeTargetQuaternion(mesh, faceIndex, sides = null) {
  const face = mesh.faces[faceIndex] || mesh.faces[0];
  // 1. Alinha a normal da face diretamente ao eixo +Z (câmera)
  const qAlignNormal = qFromTo(face.normal, [0, 0, 1]);
  // 2. Corrige o giro no plano XY para alinhar tangentU -> +X (horizontal) e tangentV -> +Y (vertical)
  const rotU = qRotateVec(qAlignNormal, face.tangentU);
  const rollAngle = Math.atan2(-rotU[1], rotU[0]);
  const qUpright = qFromAxisAngle([0, 0, 1], rollAngle);
  const qFlat = qNorm(qMul(qUpright, qAlignNormal));
  // 3. Pitch simétrico sutil em X (zero yaw em Y, zero roll em Z) para manter
  //    a base do número 100% horizontal (rU.y === 0) e vertical sem inclinação (rV.x === 0)
  const restPitch = sides === 6 ? -0.14 : -0.05;
  const qPitch = qFromAxisAngle([1, 0, 0], restPitch);
  return qNorm(qMul(qPitch, qFlat));
}

/* ==================== RENDERIZADOR DE PALCO 3D ==================== */

const KEY_LIGHT = vNorm([-0.42, -0.62, 0.86]);
const RIM_LIGHT = vNorm([0.65, 0.48, 0.35]);
const HALF_VEC = vNorm(vAdd(KEY_LIGHT, [0, 0, 1]));

const activeSessions = new Set();

export function getActiveAnimationCount() {
  return activeSessions.size;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Cria um corpo físico simplificado para cada dado, garantindo correspondência
 * exata entre o valor calculado pelo motor matemático e a face final voltada à câmera.
 */
function createDieBody(dieSpec, idx, totalCount, layoutSlot, seedBase, durationScale = 1) {
  const baseMesh = createDieMesh(dieSpec.sides);
  // Clona apenas o array de rótulos para garantir que a face alvo exiba o valor exato sorteado
  const targetStr = String(dieSpec.value);
  let targetFaceIdx = baseMesh.faces.findIndex((f) => f.label === targetStr);
  const faceLabels = baseMesh.faces.map((f) => f.label);
  if (targetFaceIdx === -1) {
    // Ex.: d100 com valor 47 (não múltiplo de 10) ou dado customizado (d3, d7, etc.)
    targetFaceIdx = 0;
    faceLabels[0] = targetStr;
  }

  const targetQ = computeTargetQuaternion(baseMesh, targetFaceIdx, dieSpec.sides);

  // Semente determinística + pequena variação orgânica por dado
  const r = (n) => {
    const x = Math.sin(seedBase + idx * 127.1 + n * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };

  const throwDirX = (r(1) - 0.5) * 140;
  const throwDirY = -55 - r(2) * 55;
  const spinAxis = vNorm([r(3) - 0.5, r(4) - 0.5, r(5) - 0.5]);
  const initialAngle = (r(6) * 2 - 1) * Math.PI;
  const startQ = qNorm(qMul(qFromAxisAngle(spinAxis, initialAngle), targetQ));

  // Duração individual configurável (dados múltiplos não param em uníssono robótico)
  const scale = clamp(Number(durationScale) || 1, 0.5, 1.5);
  const duration = Math.round((840 + r(7) * 340) * scale);
  const delay = Math.min(idx * 34, 180);

  return {
    mesh: baseMesh,
    faceLabels,
    targetFaceIdx,
    targetQ,
    startQ,
    currentQ: startQ,
    sides: dieSpec.sides,
    value: dieSpec.value,
    kept: dieSpec.kept, // true | false | null
    restX: layoutSlot.x,
    restY: layoutSlot.y,
    startX: layoutSlot.x + throwDirX,
    startY: layoutSlot.y + throwDirY,
    x: layoutSlot.x + throwDirX,
    y: layoutSlot.y + throwDirY,
    z: 1.5, // altura acima da superfície (para quicadas e sombra)
    spinVelX: (r(8) > 0.5 ? 1 : -1) * (9 + r(9) * 7),
    spinVelY: (r(10) > 0.5 ? 1 : -1) * (8 + r(11) * 7),
    spinVelZ: (r(12) > 0.5 ? 1 : -1) * (4 + r(13) * 5),
    wobbleFreq: 13 + r(14) * 5,
    wobbleAmp: 0.08 + r(15) * 0.05,
    duration,
    delay,
    settled: false,
    radius: layoutSlot.radius,
    accentMode: dieSpec.accentMode || 'obsidian', // 'obsidian' | 'crimson'
    element: dieSpec.element || null,
  };
}

/**
 * Camada 1 — Orientação física durante a animação:
 * Rotação livre nos 3 eixos com desaceleração natural por dado.
 */
function computeRollingQuaternion(body, localT) {
  const spinProgress = 1 - Math.pow(1 - localT, 2.6);
  const qSpinX = qFromAxisAngle([1, 0, 0], body.spinVelX * spinProgress);
  const qSpinY = qFromAxisAngle([0, 1, 0], body.spinVelY * spinProgress);
  const qSpinZ = qFromAxisAngle([0, 0, 1], body.spinVelZ * spinProgress);
  return qNorm(qMul(qSpinZ, qMul(qSpinY, qMul(qSpinX, body.startQ))));
}

function updateDieBody(body, elapsedMs) {
  const localT = (elapsedMs - body.delay) / body.duration;
  if (localT <= 0) {
    body.x = body.startX;
    body.y = body.startY;
    body.z = 1.5;
    body.currentQ = body.startQ;
    body.settled = false;
    return false;
  }

  if (localT >= 1) {
    body.x = body.restX;
    body.y = body.restY;
    body.z = 0;
    body.currentQ = body.targetQ;
    body.settled = true;
    return true;
  }

  // Atrito e desaceleração progressiva na superfície (ease-out cúbico/quártico)
  const slideEase = 1 - Math.pow(1 - localT, 3.2);
  body.x = lerp(body.startX, body.restX, slideEase);
  body.y = lerp(body.startY, body.restY, slideEase);

  // Queda inicial + 2 quicadas com amortecimento físico
  let z = 0;
  if (localT < 0.36) {
    const p = localT / 0.36;
    z = 1.5 * (1 - p * p);
  } else if (localT < 0.62) {
    const p = (localT - 0.36) / 0.26;
    z = 0.52 * 4 * p * (1 - p);
  } else if (localT < 0.80) {
    const p = (localT - 0.62) / 0.18;
    z = 0.18 * 4 * p * (1 - p);
  } else {
    z = 0;
  }
  body.z = z;

  // Fase 1: rotação física livre nos 3 eixos
  const qRolling = computeRollingQuaternion(body, localT);

  if (localT < 0.50) {
    body.currentQ = qRolling;
  } else {
    // Fase 2: transição SLERP suave (smootherstep quíntico) para a orientação final reta (targetQ)
    const alignT = (localT - 0.50) / 0.50;
    const smoothAlign = alignT * alignT * alignT * (alignT * (alignT * 6 - 15) + 10);
    let qBlended = qSlerp(qRolling, body.targetQ, smoothAlign);

    if (localT > 0.78) {
      // Micro-assentamento amortecido exclusivamente no eixo X, zerando suavemente em localT = 1
      const wobT = (localT - 0.78) / 0.22;
      const damp = Math.exp(-wobT * 4.8) * (1 - wobT);
      const osc = Math.sin(wobT * body.wobbleFreq) * (body.wobbleAmp * 0.65) * damp;
      qBlended = qNorm(qMul(qFromAxisAngle([1, 0, 0], osc), qBlended));
    }
    body.currentQ = qBlended;
  }

  body.settled = false;
  return false;
}

function drawSingleDie(ctx, body, revealed, specialFx = null) {
  const { mesh, currentQ, x, y, z, radius, kept, faceLabels, targetFaceIdx, accentMode, element } = body;
  const elemPal = element ? ELEMENT_DICE_PALETTES[element] || null : null;

  const isChosen = revealed && kept === true;
  const isDiscarded = revealed && kept === false;
  const activeTheme = revealed && !isDiscarded ? (specialFx?.theme || 'default') : 'default';
  const isGold = activeTheme === 'gold';
  const isCrimsonSpecial = activeTheme === 'crimson';
  const isSpecialActive = isGold || isCrimsonSpecial;
  const pulseWave = isSpecialActive
    ? 0.5 + 0.5 * Math.sin((specialFx?.revealProgress || 0) * Math.PI * 4)
    : 0;
  const scaleMod = isChosen ? 1.07 : isDiscarded ? 0.90 : isSpecialActive ? 1.04 : 1.0;
  const alphaMod = isDiscarded ? 0.42 : 1.0;

  ctx.save();
  ctx.globalAlpha = alphaMod;

  // 1. Sombra de contato projetada na superfície escura
  const liftPx = z * radius * 0.85;
  const shadowScale = clamp(1 - z * 0.22, 0.45, 1.08) * scaleMod;
  const shadowAlpha = clamp(0.58 / (1 + z * 0.85), 0.14, 0.62);
  const shX = x + 4 + z * 5;
  const shY = y + radius * 0.84 + z * 4;
  const gradSh = ctx.createRadialGradient(shX, shY, 2, shX, shY, radius * 1.05 * shadowScale);
  gradSh.addColorStop(0, `rgba(0, 0, 0, ${shadowAlpha})`);
  gradSh.addColorStop(0.65, `rgba(0, 0, 0, ${shadowAlpha * 0.45})`);
  gradSh.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = gradSh;
  ctx.beginPath();
  ctx.ellipse(shX, shY, radius * 0.95 * shadowScale, radius * 0.42 * shadowScale, 0, 0, Math.PI * 2);
  ctx.fill();

  // Brilho condicional ao redor do dado APENAS após revelação de resultado especial
  if (isGold) {
    const glowR = radius * (1.62 + pulseWave * 0.22);
    const glowAlpha = 0.34 + pulseWave * 0.18;
    const specGlow = ctx.createRadialGradient(x, y - liftPx, radius * 0.16, x, y - liftPx, glowR);
    specGlow.addColorStop(0, `rgba(255, 224, 115, ${glowAlpha.toFixed(3)})`);
    specGlow.addColorStop(0.55, `rgba(217, 155, 30, ${(glowAlpha * 0.48).toFixed(3)})`);
    specGlow.addColorStop(1, 'rgba(217, 155, 30, 0)');
    ctx.fillStyle = specGlow;
    ctx.beginPath();
    ctx.arc(x, y - liftPx, glowR, 0, Math.PI * 2);
    ctx.fill();
  } else if (isCrimsonSpecial) {
    const glowR = radius * (1.60 + pulseWave * 0.24);
    const glowAlpha = 0.34 + pulseWave * 0.20;
    const specGlow = ctx.createRadialGradient(x, y - liftPx, radius * 0.16, x, y - liftPx, glowR);
    specGlow.addColorStop(0, `rgba(220, 32, 42, ${glowAlpha.toFixed(3)})`);
    specGlow.addColorStop(0.58, `rgba(140, 18, 28, ${(glowAlpha * 0.50).toFixed(3)})`);
    specGlow.addColorStop(1, 'rgba(140, 18, 28, 0)');
    ctx.fillStyle = specGlow;
    ctx.beginPath();
    ctx.arc(x, y - liftPx, glowR, 0, Math.PI * 2);
    ctx.fill();
  } else if (isChosen) {
    // Destaque verde-limão (#C6F432) no dado escolhido mesmo em rolagens com tema elemental
    const glow = ctx.createRadialGradient(x, y - liftPx, radius * 0.2, x, y - liftPx, radius * 1.48);
    glow.addColorStop(0, 'rgba(198, 244, 50, 0.28)');
    glow.addColorStop(1, 'rgba(198, 244, 50, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y - liftPx, radius * 1.48, 0, Math.PI * 2);
    ctx.fill();
  } else if (elemPal) {
    // Brilho elemental constante ao redor do dado (Morte, Sangue, Conhecimento, Energia, Medo)
    const glow = ctx.createRadialGradient(x, y - liftPx, radius * 0.18, x, y - liftPx, radius * 1.52);
    glow.addColorStop(0, elemPal.glowInner);
    glow.addColorStop(1, elemPal.glowOuter);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y - liftPx, radius * 1.52, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. Rotaciona vértices e projeta em perspectiva
  const camDist = 4.6;
  const effRadius = radius * scaleMod;
  const cy = y - liftPx;
  const projVerts = mesh.verts.map((v) => {
    const rv = qRotateVec(currentQ, v);
    const p = camDist / (camDist - rv[2]);
    return {
      x: x + rv[0] * effRadius * p,
      y: cy + rv[1] * effRadius * p,
      z: rv[2],
      rx: rv[0],
      ry: rv[1],
      rz: rv[2],
    };
  });

  // 3. Back-face culling e ordenação Painter (de trás para frente)
  const visibleFaces = [];
  for (let fIdx = 0; fIdx < mesh.faces.length; fIdx++) {
    const f = mesh.faces[fIdx];
    const rNormal = qRotateVec(currentQ, f.normal);
    if (rNormal[2] <= -0.04) continue;

    let avgZ = 0;
    for (const vi of f.indices) avgZ += projVerts[vi].z;
    avgZ /= f.indices.length;

    visibleFaces.push({ fIdx, f, rNormal, avgZ });
  }
  visibleFaces.sort((a, b) => a.avgZ - b.avgZ);

  // 4. Desenha cada face com chanfro, iluminação direcional + especular e número projetado
  for (const { fIdx, f, rNormal } of visibleFaces) {
    const pts = f.indices.map((vi) => projVerts[vi]);
    const diff = clamp(vDot(rNormal, KEY_LIGHT), 0, 1);
    const rim = clamp(vDot(rNormal, RIM_LIGHT), 0, 1);
    const spec = Math.pow(clamp(vDot(rNormal, HALF_VEC), 0, 1), 26);

    // Paleta elemental (quando presente) ou padrão grafite/obsidiana/carmesim
    const isCrimson = accentMode === 'crimson';
    let litR, litG, litB;
    if (elemPal) {
      litR = Math.round(clamp(elemPal.base[0] + diff * elemPal.diff[0] + rim * elemPal.rim[0] + spec * elemPal.spec[0], 0, 255));
      litG = Math.round(clamp(elemPal.base[1] + diff * elemPal.diff[1] + rim * elemPal.rim[1] + spec * elemPal.spec[1], 0, 255));
      litB = Math.round(clamp(elemPal.base[2] + diff * elemPal.diff[2] + rim * elemPal.rim[2] + spec * elemPal.spec[2], 0, 255));
    } else {
      const baseR = isCrimson ? 34 : 20;
      const baseG = isCrimson ? 14 : 21;
      const baseB = isCrimson ? 16 : 25;

      litR = Math.round(clamp(baseR + diff * (isCrimson ? 78 : 34) + rim * 38 + spec * 115, 0, 255));
      litG = Math.round(clamp(baseG + diff * (isCrimson ? 20 : 35) + rim * 8 + spec * 110, 0, 255));
      litB = Math.round(clamp(baseB + diff * (isCrimson ? 24 : 40) + rim * 10 + spec * 115, 0, 255));
    }

    // Polígono externo (chanfro / bevel)
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
    ctx.closePath();

    const bevelR = Math.round(clamp(litR * 0.72 + (isChosen ? 40 : 10), 0, 255));
    const bevelG = Math.round(clamp(litG * 0.72 + (isChosen ? 55 : 10), 0, 255));
    const bevelB = Math.round(clamp(litB * 0.72 + (isChosen ? 10 : 10), 0, 255));
    ctx.fillStyle = `rgb(${bevelR}, ${bevelG}, ${bevelB})`;
    ctx.fill();

    // Borda chanfrada sutil (crítico/desastre > dado escolhido #C6F432 > elemental > padrão)
    ctx.lineWidth = isGold || isCrimsonSpecial ? 1.85 : isChosen ? 1.8 : elemPal ? 1.75 : 1.1;
    ctx.strokeStyle = isGold
      ? `rgba(245, 197, 66, ${0.68 + diff * 0.32})`
      : isCrimsonSpecial
      ? `rgba(239, 52, 62, ${0.65 + diff * 0.35})`
      : isChosen
      ? `rgba(198, 244, 50, ${0.62 + diff * 0.38})`
      : elemPal
      ? elemPal.edge
      : isCrimson
      ? `rgba(210, 62, 62, ${0.32 + diff * 0.35})`
      : `rgba(180, 52, 52, ${0.22 + rim * 0.35 + spec * 0.3})`;
    ctx.stroke();

    // Polígono interno (face polida com gradiente de resina)
    let fcx = 0;
    let fcy = 0;
    for (const p of pts) {
      fcx += p.x;
      fcy += p.y;
    }
    fcx /= pts.length;
    fcy /= pts.length;

    const inset = 0.90;
    ctx.beginPath();
    ctx.moveTo(fcx + (pts[0].x - fcx) * inset, fcy + (pts[0].y - fcy) * inset);
    for (let k = 1; k < pts.length; k++) {
      ctx.lineTo(fcx + (pts[k].x - fcx) * inset, fcy + (pts[k].y - fcy) * inset);
    }
    ctx.closePath();

    const fGrad = ctx.createLinearGradient(
      fcx - effRadius * 0.45,
      fcy - effRadius * 0.45,
      fcx + effRadius * 0.45,
      fcy + effRadius * 0.45
    );
    fGrad.addColorStop(0, `rgb(${clamp(litR + 14, 0, 255)}, ${clamp(litG + 14, 0, 255)}, ${clamp(litB + 16, 0, 255)})`);
    fGrad.addColorStop(1, `rgb(${clamp(litR - 10, 0, 255)}, ${clamp(litG - 10, 0, 255)}, ${clamp(litB - 8, 0, 255)})`);
    ctx.fillStyle = fGrad;
    ctx.fill();

    // Micro-reflexo especular controlado no topo da face
    if (spec > 0.14) {
      ctx.fillStyle = `rgba(255, 255, 255, ${(spec * 0.22).toFixed(3)})`;
      ctx.fill();
    }

    // 5. Desenha o número projetado diretamente sobre o plano da face
    if (rNormal[2] > 0.18) {
      const rCenter = qRotateVec(currentQ, f.center);
      const rU = qRotateVec(currentQ, f.tangentU);
      const rV = qRotateVec(currentQ, f.tangentV);
      const pScale = (camDist / (camDist - rCenter[2])) * effRadius;

      const labelText = faceLabels[fIdx];
      const baseFont = Math.max(10, Math.round(f.inradius * effRadius * (labelText.length >= 3 ? 0.68 : labelText.length === 2 ? 0.88 : 1.05)));

      ctx.save();
      // Matriz afim 2D alinhada aos vetores tangentes projetados da face
      ctx.transform(
        rU[0],
        rU[1],
        rV[0],
        rV[1],
        x + rCenter[0] * pScale,
        cy + rCenter[1] * pScale
      );

      const isTargetFace = revealed && fIdx === targetFaceIdx;
      ctx.font = `800 ${baseFont}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // Sombra sutil gravada na resina (efeito baixo-relevo)
      ctx.fillStyle = elemPal ? elemPal.numShadow : 'rgba(0, 0, 0, 0.72)';
      ctx.fillText(labelText, 0.8, 1.2);

      // Cor do número com alto contraste
      const numAlpha = clamp((rNormal[2] - 0.12) / 0.55, 0.25, 1);
      if (isTargetFace && isGold) {
        ctx.fillStyle = `rgba(255, 232, 138, ${numAlpha.toFixed(2)})`;
      } else if (isTargetFace && isCrimsonSpecial) {
        ctx.fillStyle = `rgba(255, 148, 152, ${numAlpha.toFixed(2)})`;
      } else if (isTargetFace && isChosen) {
        ctx.fillStyle = `rgba(198, 244, 50, ${numAlpha.toFixed(2)})`;
      } else if (elemPal) {
        const [nr, ng, nb] = elemPal.numColor;
        const factor = isTargetFace ? 1 : 0.88;
        ctx.fillStyle = `rgba(${nr}, ${ng}, ${nb}, ${(numAlpha * factor).toFixed(2)})`;
      } else if (isTargetFace) {
        ctx.fillStyle = `rgba(255, 255, 255, ${numAlpha.toFixed(2)})`;
      } else {
        ctx.fillStyle = `rgba(232, 232, 236, ${(numAlpha * 0.85).toFixed(2)})`;
      }
      ctx.fillText(labelText, 0, 0);
      ctx.restore();
    }
  }

  ctx.restore();
}

function computeDiceLayout(count, width, height) {
  const cols = count <= 3 ? count : count <= 8 ? 4 : 6;
  const rows = Math.ceil(count / cols);
  const cellW = width / Math.max(1, cols);
  const cellH = height / Math.max(1, rows);
  const maxR = count === 1 ? 52 : count <= 3 ? 46 : count <= 8 ? 36 : 30;
  const radius = clamp(Math.min(cellW, cellH) * 0.40, 22, maxR);

  const slots = [];
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / cols);
    const itemsInRow = row === rows - 1 ? count - row * cols : cols;
    const col = i % cols;
    const rowWidth = itemsInRow * cellW;
    const startX = (width - rowWidth) / 2 + cellW / 2;
    slots.push({
      x: startX + col * cellW,
      y: row * cellH + cellH / 2,
      radius,
    });
  }
  return slots;
}

/**
 * Monta e controla uma cena 3D em Canvas 2D para uma lista de dados,
 * integrada ao círculo ritualístico e efeitos cinematográficos do Kaiser-OP.
 * Retorna controlador com `skipToFinal()`, `destroy()`, `getBodies()` e `resize()`.
 */
export function mountDiceCanvasScene(
  canvas,
  diceSpecs,
  {
    immediate = false,
    accentMode = 'obsidian',
    theme = 'default',
    element = null,
    durationScale = 1,
    onAllSettled = null,
  } = {}
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    if (typeof onAllSettled === 'function') onAllSettled();
    return { skipToFinal() {}, destroy() {}, resize() {}, getBodies: () => [] };
  }

  const isSpecialTheme = theme === 'gold' || theme === 'crimson';
  const count = diceSpecs.length;
  const rows = Math.ceil(count / (count <= 3 ? Math.max(1, count) : count <= 8 ? 4 : 6));
  const cssHeight = count <= 3 ? 216 : rows === 2 ? 256 : 292;

  let cssWidth = Math.max(240, Math.min(540, canvas.parentElement?.clientWidth || 460));
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  const applyCanvasMetrics = () => {
    cssWidth = Math.max(240, Math.min(540, canvas.parentElement?.clientWidth || 460));
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
  };

  applyCanvasMetrics();

  let slots = computeDiceLayout(count, cssWidth, cssHeight);
  const seedBase = Date.now() % 10000;
  const bodies = diceSpecs.map((spec, idx) =>
    createDieBody({ ...spec, accentMode, element }, idx, count, slots[idx], seedBase, durationScale)
  );

  let rafId = null;
  let destroyed = false;
  let isRevealed = Boolean(immediate);
  let settledNotified = Boolean(immediate);
  let revealStartMs = null;
  let particles = [];
  let particleOrigins = [];
  const startTime = performance.now();

  const sessionToken = Symbol('dice3d');

  const getEffectOrigins = () => {
    const chosen = bodies.filter((b) => b.kept === true);
    const list = chosen.length ? chosen : bodies;
    return list.map((b) => ({ x: b.restX, y: b.restY, radius: b.radius }));
  };

  const renderFrame = (revealedFlag, elapsedMs, revealElapsedSec = -1) => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);

    const revealDuration = 0.62;
    const revealProgress =
      revealedFlag && revealElapsedSec >= 0
        ? clamp(revealElapsedSec / revealDuration, 0, 1)
        : revealedFlag
        ? 1
        : 0;

    // 1. Círculo ritualístico Kaiser-OP (tema especial só aparece após revelação)
    drawRitualCircleBackdrop(ctx, cssWidth, cssHeight, {
      elapsedMs,
      revealed: revealedFlag,
      revealProgress,
      theme,
      reducedMotion: immediate,
    });

    // 2. Dados 3D com iluminação, sombras e brilho condicional pós-revelação
    const specialFx = revealedFlag
      ? { theme, revealProgress }
      : null;
    for (const body of bodies) {
      drawSingleDie(ctx, body, revealedFlag, specialFx);
    }

    // 3. Onda de impacto e partículas luminosas EXCLUSIVAMENTE em resultados especiais
    let effectsAlive = false;
    if (revealedFlag && isSpecialTheme && revealElapsedSec >= 0 && !immediate) {
      effectsAlive = stepAndDrawRevealEffects(
        ctx,
        particles,
        particleOrigins,
        revealElapsedSec,
        { theme }
      );
    }
    return effectsAlive;
  };

  const stopLoop = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    activeSessions.delete(sessionToken);
  };

  const handleResize = () => {
    if (destroyed || !canvas.isConnected) return;
    applyCanvasMetrics();
    slots = computeDiceLayout(count, cssWidth, cssHeight);
    bodies.forEach((b, idx) => {
      const slot = slots[idx];
      if (!slot) return;
      const dx = b.startX - b.restX;
      const dy = b.startY - b.restY;
      b.restX = slot.x;
      b.restY = slot.y;
      b.startX = slot.x + dx;
      b.startY = slot.y + dy;
      b.radius = slot.radius;
      if (b.settled) {
        b.x = b.restX;
        b.y = b.restY;
      }
    });
    if (rafId === null) {
      renderFrame(isRevealed, 1000, -1);
    }
  };

  window.addEventListener('resize', handleResize);

  const skipToFinal = () => {
    if (destroyed) return;
    stopLoop();
    isRevealed = true;
    settledNotified = true;
    particles = [];
    for (const body of bodies) {
      updateDieBody(body, body.delay + body.duration + 10);
    }
    renderFrame(true, 1000, -1);
  };

  const destroy = () => {
    destroyed = true;
    stopLoop();
    window.removeEventListener('resize', handleResize);
  };

  if (immediate) {
    skipToFinal();
    return { skipToFinal, destroy, resize: handleResize, getBodies: () => bodies, isRevealed: () => true };
  }

  activeSessions.add(sessionToken);
  const tick = (now) => {
    if (destroyed) {
      stopLoop();
      return;
    }
    const elapsed = now - startTime;
    let allDone = true;
    for (const body of bodies) {
      if (!updateDieBody(body, elapsed)) allDone = false;
    }

    if (allDone && !settledNotified) {
      settledNotified = true;
      isRevealed = true;
      if (isSpecialTheme) {
        revealStartMs = now;
        particleOrigins = getEffectOrigins();
        particles = createRevealParticles(particleOrigins, { theme });
      }
      if (typeof onAllSettled === 'function') onAllSettled();
    }

    const revealElapsedSec = revealStartMs !== null ? (now - revealStartMs) / 1000 : -1;
    const effectsAlive = renderFrame(allDone || isRevealed, elapsed, revealElapsedSec);

    if (allDone && !effectsAlive) {
      // Renderiza frame final limpo em repouso e encerra o loop rAF
      renderFrame(true, elapsed, -1);
      stopLoop();
      return;
    }

    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);
  return { skipToFinal, destroy, resize: handleResize, getBodies: () => bodies, isRevealed: () => isRevealed };
}
