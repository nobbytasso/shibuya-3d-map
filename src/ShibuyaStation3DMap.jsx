import React, { useRef, useEffect, useState, useMemo, useCallback } from "react";
import * as THREE from "three";

/* =====================================================================
   渋谷駅 3次元マップ — SF/ホログラム調
   - 構内立体図(2025.8)を元にしたデータ定義から全ジオメトリを動的生成
   - Dijkstra 経路探索 + 毎フレーム物理計算による POV ルート再生
   - 純関数部(データ/経路/物理)は THREE 非依存 → Node で単体テスト可能
   ===================================================================== */

/* ==== PURE BEGIN ==== */

const COLORS = {
  void: "#04070F",
  holo: "#4DE3FF",
  holoDim: "#1B5E78",
  ginza: "#F39700",
  hanzomon: "#9B7FE0",
  fukutoshin: "#C77B3F",
  exit: "#FFC24D",
  route: "#FF4DA6",
  ground: "#3AE8B0",
};

// フロア定義: y=高さ(m相当), slabs=[cx,cz,w,d]
const FLOOR_DEFS = [
  { id: "3F",  y: 13,    name: "3F",  desc: "銀座線ホーム",        line: "ginza",      slabs: [[-4, -24, 60, 8]] },
  { id: "2F",  y: 6.5,   name: "2F",  desc: "連絡デッキ",          line: null,         slabs: [[36, -14, 44, 7], [-46, -4, 26, 7]] },
  { id: "1F",  y: 0,     name: "1F",  desc: "地上",                line: null,         slabs: [], ground: true },
  { id: "B1F", y: -6.5,  name: "B1F", desc: "出口コンコース",      line: null,         slabs: [[0, 2, 80, 16], [8, -8, 36, 10]] },
  { id: "B2F", y: -13,   name: "B2F", desc: "中央改札コンコース",  line: null,         slabs: [[0, 2, 64, 14]] },
  { id: "B3F", y: -19.5, name: "B3F", desc: "半蔵門線ホーム",      line: "hanzomon",   slabs: [[0, 10, 64, 8]] },
  { id: "B4F", y: -26,   name: "B4F", desc: "乗換コンコース",      line: null,         slabs: [[-6, -2, 44, 10]] },
  { id: "B5F", y: -32.5, name: "B5F", desc: "副都心線ホーム",      line: "fukutoshin", slabs: [[-3, -2, 56, 8]] },
];
const floorById = (id) => FLOOR_DEFS.find((f) => f.id === id);

// ノード: [id, floor, x, z, kind, label]  kind: exit | landmark | platform | way
const NODE_DEFS = [
  // 3F 銀座線
  ["gz_w", "3F", -28, -24, "platform", "銀座線ホーム(浅草方)"],
  ["gz_e", "3F", 18, -24, "platform", "銀座線ホーム(JR側)"],
  // 2F デッキ
  ["f2_jr", "2F", 26, -14, "way", "JR連絡通路(2F)"],
  ["f2_hik", "2F", 46, -14, "way", "ヒカリエデッキ(2F)"],
  ["f2_mk", "2F", -46, -4, "way", "マークシティ連絡(2F)"],
  // 1F 地上 — ランドマーク
  ["hachiko", "1F", 0, -18, "landmark", "ハチ公前広場"],
  ["qfront", "1F", 6, -24, "landmark", "Q-FRONT"],
  ["s109", "1F", -38, 16, "landmark", "SHIBUYA109"],
  ["hikarie", "1F", 52, -10, "landmark", "渋谷ヒカリエ"],
  ["markcity", "1F", -54, -2, "landmark", "渋谷マークシティ"],
  ["g_ev", "1F", 6, 0, "way", "地上EVホール"],
  // 1F 地上 — 出口
  ["a0", "1F", -48, 22, "exit", "A0出口"],
  ["a1", "1F", -44, 18, "exit", "A1出口"],
  ["a2", "1F", -40, 14, "exit", "A2出口"],
  ["a3", "1F", -32, 10, "exit", "A3出口"],
  ["a4", "1F", -28, 6, "exit", "A4出口"],
  ["a5", "1F", -14, -8, "exit", "A5出口"],
  ["a6", "1F", -6, -14, "exit", "A6出口"],
  ["a7", "1F", 2, -6, "exit", "A7出口"],
  ["a8", "1F", 8, -12, "exit", "A8出口"],
  ["a12", "1F", -8, 6, "exit", "A12出口"],
  ["b1x", "1F", 48, 18, "exit", "B1出口"],
  ["b2x", "1F", 30, 0, "exit", "B2出口"],
  ["b3x", "1F", 42, -12, "exit", "B3出口"],
  ["b4x", "1F", 46, -16, "exit", "B4出口"],
  ["b5x", "1F", 28, -8, "exit", "B5出口"],
  ["b6x", "1F", 18, -6, "exit", "B6出口"],
  ["b7x", "1F", 12, 2, "exit", "B7出口"],
  ["c13", "1F", 30, 8, "exit", "C1〜3出口"],
  // B1F
  ["b1_w", "B1F", -30, 8, "way", "B1F西通路"],
  ["b1_c", "B1F", 0, 0, "way", "B1F中央通路"],
  ["b1_n", "B1F", 8, -8, "way", "B1F北通路"],
  ["b1_e", "B1F", 28, 2, "way", "B1F東通路"],
  ["ev1", "B1F", 6, 0, "way", "EV(B1F)"],
  // B2F
  ["b2_w", "B2F", -20, 4, "way", "B2F西通路"],
  ["b2_c", "B2F", 0, 2, "landmark", "中央改札(B2F)"],
  ["b2_e", "B2F", 20, 2, "way", "B2F東通路"],
  ["ev2", "B2F", 6, 0, "way", "EV(B2F)"],
  // B3F 半蔵門線
  ["hz_w", "B3F", -28, 10, "platform", "半蔵門線ホーム(二子玉川方)"],
  ["hz_e", "B3F", 28, 10, "platform", "半蔵門線ホーム(押上方)"],
  // B4F
  ["b4_c", "B4F", -6, -2, "way", "乗換コンコース(B4F)"],
  // B5F 副都心線
  ["fk_w", "B5F", -26, -2, "platform", "副都心線ホーム(西)"],
  ["fk_e", "B5F", 18, -2, "platform", "副都心線ホーム(東)"],
  ["ev5", "B5F", 6, 0, "way", "EV(B5F)"],
];

// エッジ: [a, b, kind]  kind: walk | stairs | esc | elev
const EDGE_DEFS = [
  // 3F / 2F
  ["gz_w", "gz_e", "walk"], ["gz_e", "f2_jr", "esc"], ["f2_jr", "hachiko", "stairs"],
  ["f2_jr", "f2_hik", "walk"], ["f2_hik", "hikarie", "stairs"], ["f2_mk", "markcity", "stairs"],
  ["gz_w", "f2_mk", "stairs"],
  // 地上ウォーク
  ["hachiko", "qfront", "walk"], ["hachiko", "a8", "walk"], ["hachiko", "g_ev", "walk"],
  ["qfront", "a6", "walk"], ["a6", "a5", "walk"], ["s109", "a2", "walk"], ["s109", "a3", "walk"],
  ["a2", "a1", "walk"], ["a1", "a0", "walk"], ["a3", "a4", "walk"], ["a12", "b7x", "walk"],
  ["b7x", "g_ev", "walk"], ["b2x", "c13", "walk"], ["c13", "b1x", "walk"], ["b3x", "b4x", "walk"],
  ["b4x", "hikarie", "walk"], ["b5x", "b6x", "walk"], ["b6x", "hachiko", "walk"], ["b5x", "b3x", "walk"],
  // B1F 内部
  ["b1_w", "b1_c", "walk"], ["b1_c", "b1_n", "walk"], ["b1_c", "b1_e", "walk"], ["b1_n", "b1_e", "walk"],
  ["ev1", "b1_c", "walk"],
  // B1F → 地上(階段/エスカレーター)
  ["b1_w", "a0", "esc"], ["b1_w", "a1", "stairs"], ["b1_w", "a2", "stairs"],
  ["b1_w", "a3", "stairs"], ["b1_w", "a4", "esc"], ["b1_c", "a12", "stairs"],
  ["b1_c", "a5", "esc"], ["b1_n", "a6", "stairs"], ["b1_n", "a7", "stairs"], ["b1_n", "a8", "esc"],
  ["b1_n", "hachiko", "stairs"], ["b1_n", "b6x", "stairs"], ["b1_c", "b7x", "stairs"],
  ["b1_e", "b1x", "stairs"], ["b1_e", "b2x", "stairs"], ["b1_e", "b3x", "esc"],
  ["b1_e", "b4x", "stairs"], ["b1_e", "b5x", "stairs"], ["b1_e", "c13", "stairs"],
  // エレベーター縦シャフト
  ["g_ev", "ev1", "elev"], ["ev1", "ev2", "elev"], ["ev2", "ev5", "elev"],
  // B1F ↔ B2F
  ["b1_w", "b2_w", "esc"], ["b1_c", "b2_c", "esc"], ["b1_e", "b2_e", "stairs"],
  // B2F 内部
  ["b2_w", "b2_c", "walk"], ["b2_c", "b2_e", "walk"], ["ev2", "b2_c", "walk"],
  // B2F ↔ B3F(半蔵門線)
  ["b2_w", "hz_w", "stairs"], ["b2_c", "hz_w", "esc"], ["b2_e", "hz_e", "esc"],
  ["hz_w", "hz_e", "walk"],
  // B2F/B3F ↔ B4F
  ["b2_w", "b4_c", "esc"], ["b2_c", "b4_c", "stairs"], ["hz_w", "b4_c", "stairs"],
  // B4F ↔ B5F(副都心線)
  ["b4_c", "fk_w", "esc"], ["b4_c", "fk_e", "stairs"],
  ["fk_w", "fk_e", "walk"], ["ev5", "fk_e", "walk"],
];

const NODES = NODE_DEFS.map(([id, floor, x, z, kind, label]) => ({
  id, floor, x, z, kind, label, y: floorById(floor).y,
}));
const nodeById = (id) => NODES.find((n) => n.id === id);

const EDGE_COST = { walk: 1.0, esc: 0.9, elev: 2.2 };
function edgeCost(a, b, kind) {
  const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (kind === "stairs") {
    return len * 1.55; // 上り/下り平均(無向グラフのため対称コスト)
  }
  return len * (EDGE_COST[kind] || 1);
}

function buildAdjacency() {
  const adj = {};
  for (const n of NODES) adj[n.id] = [];
  for (const [ia, ib, kind] of EDGE_DEFS) {
    const a = nodeById(ia), b = nodeById(ib);
    if (!a || !b) throw new Error("undefined node in edge: " + ia + "-" + ib);
    const c = edgeCost(a, b, kind);
    adj[ia].push({ to: ib, cost: c, kind });
    adj[ib].push({ to: ia, cost: c, kind });
  }
  return adj;
}
const ADJ = buildAdjacency();

// Dijkstra: ノードID列と使用エッジ種別を返す
function findRoute(startId, goalId) {
  if (startId === goalId) return null;
  const dist = {}, prev = {}, prevKind = {}, done = {};
  for (const n of NODES) dist[n.id] = Infinity;
  dist[startId] = 0;
  for (;;) {
    let u = null, best = Infinity;
    for (const id in dist) if (!done[id] && dist[id] < best) { best = dist[id]; u = id; }
    if (u === null) break;
    if (u === goalId) break;
    done[u] = true;
    for (const e of ADJ[u]) {
      const nd = dist[u] + e.cost;
      if (nd < dist[e.to]) { dist[e.to] = nd; prev[e.to] = u; prevKind[e.to] = e.kind; }
    }
  }
  if (!isFinite(dist[goalId])) return null;
  const ids = [goalId]; const kinds = [];
  let cur = goalId;
  while (cur !== startId) { kinds.unshift(prevKind[cur]); cur = prev[cur]; ids.unshift(cur); }
  return { ids, kinds, cost: dist[goalId] };
}

// 経路 → 3Dポリライン(区間メタ付き)
function buildPath(route) {
  const pts = route.ids.map((id) => { const n = nodeById(id); return { x: n.x, y: n.y, z: n.z }; });
  const segs = [];
  let cum = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len = Math.max(1e-6, Math.sqrt(dx * dx + dy * dy + dz * dz));
    const kind = route.kinds[i];
    const horiz = Math.sqrt(dx * dx + dz * dz);
    // 注視用の水平方向(EVは前後区間から借用 — 後段で補完)
    segs.push({
      a, b, len, kind,
      sinT: dy / len,
      dir: { x: dx / len, y: dy / len, z: dz / len },
      look: horiz > 1e-4 ? { x: dx / horiz, z: dz / horiz } : null,
      cum0: cum, cum1: cum + len,
      turnNext: 0,
    });
    cum += len;
  }
  // EV区間の注視方向補完
  for (let i = 0; i < segs.length; i++) {
    if (!segs[i].look) {
      const src = segs.slice(i + 1).find((s) => s.look) || segs.slice(0, i).reverse().find((s) => s.look);
      segs[i].look = src ? src.look : { x: 1, z: 0 };
    }
  }
  // 各区間終端の旋回角(曲率ブレーキ用)
  for (let i = 0; i < segs.length - 1; i++) {
    const a = segs[i].look, b = segs[i + 1].look;
    const dot = Math.max(-1, Math.min(1, a.x * b.x + a.z * b.z));
    segs[i].turnNext = Math.acos(dot);
  }
  return { pts, segs, total: cum };
}

function segAt(path, s) {
  const ss = Math.max(0, Math.min(s, path.total - 1e-6));
  for (const seg of path.segs) if (ss <= seg.cum1) return seg;
  return path.segs[path.segs.length - 1];
}

function pointAt(path, s) {
  const seg = segAt(path, s);
  const t = Math.max(0, Math.min(1, (s - seg.cum0) / seg.len));
  return {
    x: seg.a.x + (seg.b.x - seg.a.x) * t,
    y: seg.a.y + (seg.b.y - seg.a.y) * t,
    z: seg.a.z + (seg.b.z - seg.a.z) * t,
  };
}

// POV 物理: 質点モデル(毎フレーム積分)
const PHYS = {
  A_DRIVE: 1.7,    // 歩行駆動加速度 m/s^2
  C_DRAG: 0.9,     // 粘性抵抗係数
  G: 9.81,
  K_SLOPE: 0.32,   // 勾配の効き
  V_WALK: 2.2,
  V_UP: 1.0, V_DOWN: 1.45,
  V_ESC: 1.3, ESC_TAU: 3.0,
  V_ELEV: 1.0,
  V_MIN: 0.25,
};

function stepPhysics(path, st, dtRaw) {
  const dt = Math.min(Math.max(dtRaw, 0), 0.05);
  const seg = segAt(path, st.s);
  let vmax = PHYS.V_WALK;
  if (seg.kind === "stairs") vmax = seg.sinT > 0.05 ? PHYS.V_UP : seg.sinT < -0.05 ? PHYS.V_DOWN : PHYS.V_WALK;
  else if (seg.kind === "esc") vmax = PHYS.V_ESC;
  else if (seg.kind === "elev") vmax = PHYS.V_ELEV;
  // 曲率ブレーキ: 角の3m手前から旋回角に応じ減速
  const rem = seg.cum1 - st.s;
  if (seg.turnNext > 0.35 && rem < 3) {
    const k = Math.min(seg.turnNext / Math.PI, 1);
    vmax = Math.min(vmax, PHYS.V_WALK * (1 - 0.72 * k) + 0.35);
  }
  if (seg.kind === "esc" || seg.kind === "elev") {
    const target = seg.kind === "esc" ? PHYS.V_ESC : PHYS.V_ELEV;
    st.v += (target - st.v) * Math.min(1, PHYS.ESC_TAU * dt);
  } else {
    const a = PHYS.A_DRIVE - PHYS.C_DRAG * st.v - PHYS.G * seg.sinT * PHYS.K_SLOPE;
    st.v += a * dt;
  }
  st.v = Math.max(PHYS.V_MIN, Math.min(st.v, vmax));
  st.s += st.v * dt;
  if (st.s >= path.total - 0.01) { st.s = path.total - 0.01; return true; }
  return false;
}

// 選択可能な地点(出口 / ランドマーク / ホーム)
function selectableNodes() {
  const order = { landmark: 0, platform: 1, exit: 2 };
  return NODES.filter((n) => n.kind !== "way")
    .slice()
    .sort((a, b) => (order[a.kind] - order[b.kind]) || a.label.localeCompare(b.label, "ja"));
}

/* ==== PURE END ==== */

/* ---------------- Three.js シーン構築ヘルパ ---------------- */

function makeLabelSprite(text, color, scale = 1) {
  const pad = 14, fs = 34;
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d");
  ctx.font = `600 ${fs}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const w = Math.ceil(ctx.measureText(text).width) + pad * 2;
  c.width = w; c.height = fs + pad * 2;
  const g = c.getContext("2d");
  g.fillStyle = "rgba(4,10,20,0.72)";
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = color; g.lineWidth = 2;
  g.strokeRect(1, 1, c.width - 2, c.height - 2);
  g.font = `600 ${fs}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  g.fillStyle = color;
  g.textBaseline = "middle";
  g.fillText(text, pad, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sp = new THREE.Sprite(mat);
  const k = 0.045 * scale;
  sp.scale.set(c.width * k, c.height * k, 1);
  return sp;
}

function buildScene() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(COLORS.void);
  scene.fog = new THREE.Fog(COLORS.void, 130, 320);

  const floorGroups = {}; // id -> { group, fadeMats: [] }
  const registry = { floorGroups, markers: {}, dynamic: new THREE.Group() };
  scene.add(registry.dynamic);

  for (const f of FLOOR_DEFS) {
    const group = new THREE.Group();
    const fadeMats = [];
    scene.add(group);
    floorGroups[f.id] = { group, fadeMats, def: f };

    if (f.ground) {
      // 地上: ホログリッド
      const grid = new THREE.GridHelper(160, 40, COLORS.ground, "#0E2A24");
      grid.position.y = 0;
      grid.material.transparent = true;
      grid.material.opacity = 0.55;
      fadeMats.push({ mat: grid.material, base: 0.55 });
      group.add(grid);
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(160, 110),
        new THREE.MeshBasicMaterial({ color: "#06231C", transparent: true, opacity: 0.22, side: THREE.DoubleSide })
      );
      plane.rotation.x = -Math.PI / 2;
      plane.position.y = -0.05;
      fadeMats.push({ mat: plane.material, base: 0.22 });
      group.add(plane);
    }

    for (const [cx, cz, w, d] of f.slabs) {
      const lineC = f.line ? COLORS[f.line] : COLORS.holo;
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(w, 0.5, d),
        new THREE.MeshBasicMaterial({ color: lineC, transparent: true, opacity: 0.07 })
      );
      slab.position.set(cx, f.y - 0.25, cz);
      fadeMats.push({ mat: slab.material, base: 0.07 });
      group.add(slab);
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(slab.geometry),
        new THREE.LineBasicMaterial({ color: lineC, transparent: true, opacity: 0.9 })
      );
      edges.position.copy(slab.position);
      fadeMats.push({ mat: edges.material, base: 0.9 });
      group.add(edges);
      // フロア名ラベル(左端)
      if (cx === f.slabs[0][0] && cz === f.slabs[0][1]) {
        const fl = makeLabelSprite(f.name + " " + f.desc, f.line ? COLORS[f.line] : COLORS.holo, 1.2);
        fl.position.set(cx - w / 2 - 8, f.y + 2, cz);
        fadeMats.push({ mat: fl.material, base: 1 });
        group.add(fl);
      }
      // 内部グリッドライン(SF感)
      const gridLines = [];
      for (let gx = -w / 2 + 4; gx < w / 2; gx += 4) gridLines.push(cx + gx, f.y + 0.02, cz - d / 2, cx + gx, f.y + 0.02, cz + d / 2);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(gridLines, 3));
      const gl = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: lineC, transparent: true, opacity: 0.14 }));
      fadeMats.push({ mat: gl.material, base: 0.14 });
      group.add(gl);
    }

    // ホーム路線チューブ
    if (f.line) {
      const slab = f.slabs[0];
      const [cx, cz, w, d] = slab;
      for (const off of [-d / 2 + 1.4, d / 2 - 1.4]) {
        const curve = new THREE.LineCurve3(
          new THREE.Vector3(cx - w / 2 - 14, f.y + 0.35, cz + off),
          new THREE.Vector3(cx + w / 2 + 14, f.y + 0.35, cz + off)
        );
        const tube = new THREE.Mesh(
          new THREE.TubeGeometry(curve, 1, 0.22, 6, false),
          new THREE.MeshBasicMaterial({ color: COLORS[f.line], transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })
        );
        fadeMats.push({ mat: tube.material, base: 0.85 });
        group.add(tube);
      }
    }
  }

  // 縦動線(階段/エスカレーター/EV)
  for (const [ia, ib, kind] of EDGE_DEFS) {
    const a = nodeById(ia), b = nodeById(ib);
    if (a.floor === b.floor) continue;
    const upper = a.y > b.y ? a : b, lower = a.y > b.y ? b : a;
    const grp = floorGroups[lower.floor];
    if (kind === "elev") {
      const h = upper.y - lower.y;
      const shaft = new THREE.Mesh(
        new THREE.BoxGeometry(2.4, h, 2.4),
        new THREE.MeshBasicMaterial({ color: COLORS.holo, transparent: true, opacity: 0.10 })
      );
      shaft.position.set(lower.x, lower.y + h / 2, lower.z);
      grp.fadeMats.push({ mat: shaft.material, base: 0.10 });
      grp.group.add(shaft);
      const eg = new THREE.LineSegments(
        new THREE.EdgesGeometry(shaft.geometry),
        new THREE.LineBasicMaterial({ color: COLORS.holo, transparent: true, opacity: 0.6 })
      );
      eg.position.copy(shaft.position);
      grp.fadeMats.push({ mat: eg.material, base: 0.6 });
      grp.group.add(eg);
    } else {
      const n = kind === "esc" ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const off = n === 2 ? (i === 0 ? -0.6 : 0.6) : 0;
        const pA = new THREE.Vector3(a.x + off, a.y + 0.1, a.z);
        const pB = new THREE.Vector3(b.x + off, b.y + 0.1, b.z);
        const geo = new THREE.BufferGeometry().setFromPoints([pA, pB]);
        const mat = new THREE.LineBasicMaterial({
          color: kind === "esc" ? COLORS.holo : COLORS.holoDim,
          transparent: true, opacity: kind === "esc" ? 0.8 : 0.55,
        });
        const line = new THREE.Line(geo, mat);
        grp.fadeMats.push({ mat, base: mat.opacity });
        grp.group.add(line);
      }
    }
  }

  // 出口/ランドマーク/ホームのマーカー+ラベル
  for (const n of NODES) {
    if (n.kind === "way") continue;
    const grp = floorGroups[n.floor];
    const color = n.kind === "exit" ? COLORS.exit : n.kind === "platform" ? COLORS[floorById(n.floor).line] || COLORS.holo : COLORS.holo;
    const pin = new THREE.Mesh(
      new THREE.OctahedronGeometry(n.kind === "landmark" ? 1.1 : 0.8),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    pin.position.set(n.x, n.y + 1.6, n.z);
    grp.fadeMats.push({ mat: pin.material, base: 0.95 });
    grp.group.add(pin);
    const label = makeLabelSprite(n.label, color, n.kind === "landmark" ? 1.15 : 0.85);
    label.position.set(n.x, n.y + 3.6, n.z);
    grp.fadeMats.push({ mat: label.material, base: 1 });
    grp.group.add(label);
    registry.markers[n.id] = pin;
  }

  // フォーカスリング(パルス)
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(1.6, 2.0, 40),
    new THREE.MeshBasicMaterial({ color: COLORS.route, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  ring.rotation.x = -Math.PI / 2;
  scene.add(ring);
  registry.focusRing = ring;

  return { scene, registry };
}

/* ---------------- メインコンポーネント ---------------- */

const CAM0 = { theta: -0.7, phi: 0.92, dist: 132, tx: 0, ty: -10, tz: 0 };

export default function ShibuyaStation3DMap() {
  const mountRef = useRef(null);
  const engineRef = useRef(null); // three一式・可変状態
  const [activeFloor, setActiveFloor] = useState("ALL");
  const [focusId, setFocusId] = useState(null);
  const [startId, setStartId] = useState("hachiko");
  const [goalId, setGoalId] = useState("fk_w");
  const [routeInfo, setRouteInfo] = useState(null); // {ids, distance}
  const [routeError, setRouteError] = useState(null);
  const [pov, setPov] = useState(null); // null | 'playing' | 'paused' | 'done'
  const [hud, setHud] = useState({ v: 0, prog: 0, floor: "1F", t: 0 });
  const [panelOpen, setPanelOpen] = useState(true);
  const [sweepKey, setSweepKey] = useState(0);
  const [speed, setSpeedState] = useState(1);

  const SPEED_STEPS = [0.5, 1, 1.5, 2, 3, 4];
  const setSpeed = useCallback((v) => {
    setSpeedState(v);
    if (engineRef.current) engineRef.current.speed = v;
  }, []);

  const points = useMemo(() => selectableNodes(), []);
  const povRef = useRef(pov);
  povRef.current = pov;

  /* --- three 初期化 --- */
  useEffect(() => {
    const mount = mountRef.current;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    mount.appendChild(renderer.domElement);
    const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 600);
    const { scene, registry } = buildScene();

    const E = {
      renderer, camera, scene, registry,
      cam: { ...CAM0 }, camGoal: { ...CAM0 },
      opacity: {}, opacityGoal: {},
      path: null, phys: null, povEye: null, povLook: null,
      routeMeshes: [], pulse: null,
      raf: 0, lastT: performance.now(), clockT: 0, povT: 0,
      hudAcc: 0, speed: 1,
    };
    for (const f of FLOOR_DEFS) { E.opacity[f.id] = 1; E.opacityGoal[f.id] = 1; }
    engineRef.current = E;

    const resize = () => {
      const w = mount.clientWidth, h = mount.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(mount);

    /* --- 自作カメラコントロール --- */
    const el = renderer.domElement;
    const ptrs = new Map();
    let lastPinch = 0;
    const onDown = (e) => { el.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); };
    const onUp = (e) => { ptrs.delete(e.pointerId); lastPinch = 0; };
    const onMove = (e) => {
      if (!ptrs.has(e.pointerId) || povRef.current === "playing") return;
      const p = ptrs.get(e.pointerId);
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size === 1) {
        E.camGoal.theta -= dx * 0.005;
        E.camGoal.phi = Math.max(0.15, Math.min(1.45, E.camGoal.phi - dy * 0.004));
      } else if (ptrs.size === 2) {
        const arr = [...ptrs.values()];
        const d = Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y);
        if (lastPinch) E.camGoal.dist = clampDist(E.camGoal.dist * (lastPinch / d));
        lastPinch = d;
      }
    };
    const onWheel = (e) => {
      if (povRef.current === "playing") return;
      e.preventDefault();
      E.camGoal.dist = clampDist(E.camGoal.dist * Math.exp(e.deltaY * 0.0012));
    };
    const clampDist = (d) => Math.max(18, Math.min(240, d));
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("wheel", onWheel, { passive: false });
    el.style.touchAction = "none";

    /* --- 毎フレーム --- */
    const tick = () => {
      E.raf = requestAnimationFrame(tick);
      const now = performance.now();
      const dt = Math.min((now - E.lastT) / 1000, 0.05);
      E.lastT = now;
      E.clockT += dt;
      const k = 1 - Math.exp(-6 * dt);

      // フロア透明度補間
      for (const f of FLOOR_DEFS) {
        E.opacity[f.id] += (E.opacityGoal[f.id] - E.opacity[f.id]) * k;
        const fg = registry.floorGroups[f.id];
        for (const { mat, base } of fg.fadeMats) mat.opacity = base * E.opacity[f.id];
      }

      // フォーカスリング パルス
      if (registry.focusRing.material.opacity > 0.01) {
        const s = 1 + 0.35 * Math.sin(E.clockT * 4);
        registry.focusRing.scale.set(s, s, s);
      }

      // ルートパルス移動(俯瞰時のみ)
      E.pulse && (E.pulse.visible = povRef.current === null);
      if (E.pulse && E.path && povRef.current === null) {
        const s = (E.clockT * 6) % E.path.total;
        const p = pointAt(E.path, s);
        E.pulse.position.set(p.x, p.y + 1.2, p.z);
      }

      if (povRef.current === "playing" && E.path && E.phys) {
        // === POV 物理再生 ===
        // 再生倍率で時間をスケール(物理法則は保ちつつ体感速度を変える)。
        // 大きな倍率でも積分が飛ばないよう、内部で細かいサブステップに分割。
        const scaled = dt * E.speed;
        const nSub = Math.max(1, Math.ceil(scaled / 0.02));
        const subDt = scaled / nSub;
        let done = false;
        for (let i = 0; i < nSub && !done; i++) done = stepPhysics(E.path, E.phys, subDt);
        E.povT += scaled;
        const p = pointAt(E.path, E.phys.s);
        const ahead = pointAt(E.path, Math.min(E.phys.s + 2.6, E.path.total - 0.01));
        const eyeT = new THREE.Vector3(p.x, p.y + 1.62, p.z);
        const lookT = new THREE.Vector3(ahead.x, ahead.y + 1.55, ahead.z);
        const kk = 1 - Math.exp(-8 * dt);
        E.povEye.lerp(eyeT, kk);
        E.povLook.lerp(lookT, kk);
        camera.position.copy(E.povEye);
        camera.lookAt(E.povLook);
        // HUD 更新(10Hz)
        E.hudAcc += dt;
        if (E.hudAcc > 0.1 || done) {
          E.hudAcc = 0;
          let fl = FLOOR_DEFS[0];
          for (const f of FLOOR_DEFS) if (Math.abs(f.y - p.y) < Math.abs(fl.y - p.y)) fl = f;
          setHud({ v: E.phys.v * E.speed, prog: E.phys.s / E.path.total, floor: fl.id, t: E.povT });
        }
        if (done) setPov("done");
      } else if (povRef.current === null) {
        // === オービット(POV一時停止/到着中はカメラを保持) ===
        const c = E.cam, g = E.camGoal;
        c.theta += (g.theta - c.theta) * k;
        c.phi += (g.phi - c.phi) * k;
        c.dist += (g.dist - c.dist) * k;
        c.tx += (g.tx - c.tx) * k;
        c.ty += (g.ty - c.ty) * k;
        c.tz += (g.tz - c.tz) * k;
        camera.position.set(
          c.tx + c.dist * Math.sin(c.phi) * Math.sin(c.theta),
          c.ty + c.dist * Math.cos(c.phi),
          c.tz + c.dist * Math.sin(c.phi) * Math.cos(c.theta)
        );
        camera.lookAt(c.tx, c.ty, c.tz);
      }

      renderer.render(scene, camera);
    };
    tick();

    return () => {
      cancelAnimationFrame(E.raf);
      ro.disconnect();
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("wheel", onWheel);
      scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          ms.forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); });
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
    };
  }, []);

  /* --- フロア選択 → スライス切替(地上⇔地下トランジション) --- */
  const selectFloor = useCallback((fid) => {
    const E = engineRef.current;
    if (!E) return;
    setActiveFloor(fid);
    setSweepKey((x) => x + 1);
    for (const f of FLOOR_DEFS) {
      E.opacityGoal[f.id] = fid === "ALL" ? 1 : f.id === fid ? 1 : 0.16;
    }
    if (fid === "ALL") {
      Object.assign(E.camGoal, { dist: 118, ty: -8, phi: 1.02 });
    } else {
      const f = floorById(fid);
      Object.assign(E.camGoal, { dist: 74, tx: 0, ty: f.y, tz: 0, phi: f.ground ? 0.95 : 1.1 });
    }
  }, []);

  /* --- 出口/ランドマークにフォーカス --- */
  const focusNode = useCallback((id) => {
    const E = engineRef.current;
    const n = nodeById(id);
    if (!E || !n) return;
    setFocusId(id);
    setSweepKey((x) => x + 1);
    Object.assign(E.camGoal, { tx: n.x, ty: n.y + 2, tz: n.z, dist: 36 });
    setActiveFloor(n.floor);
    for (const f of FLOOR_DEFS) E.opacityGoal[f.id] = f.id === n.floor ? 1 : 0.12;
    const ring = E.registry.focusRing;
    ring.position.set(n.x, n.y + 0.3, n.z);
    ring.material.opacity = 0.9;
  }, []);

  /* --- ルート探索 --- */
  const clearRouteMeshes = (E) => {
    for (const m of E.routeMeshes) {
      E.registry.dynamic.remove(m);
      if (m.geometry) m.geometry.dispose();
      if (m.material) m.material.dispose();
    }
    E.routeMeshes = [];
    E.pulse = null;
  };

  const computeRoute = useCallback(() => {
    const E = engineRef.current;
    if (!E) return;
    setRouteError(null);
    if (startId === goalId) { setRouteError("スタートとゴールが同一です"); return; }
    const route = findRoute(startId, goalId);
    if (!route) { setRouteError("経路が見つかりません"); return; }
    const path = buildPath(route);
    E.path = path;
    clearRouteMeshes(E);
    // 発光チューブ(角を軽くスムージング — 表示専用)
    const vecs = path.pts.map((p) => new THREE.Vector3(p.x, p.y + 0.6, p.z));
    const curve = new THREE.CatmullRomCurve3(vecs, false, "catmullrom", 0.04);
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, Math.max(64, path.pts.length * 10), 0.32, 8, false),
      new THREE.MeshBasicMaterial({ color: COLORS.route, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    E.registry.dynamic.add(tube);
    E.routeMeshes.push(tube);
    // 進行パルス
    const pulse = new THREE.Mesh(
      new THREE.SphereGeometry(0.7, 12, 12),
      new THREE.MeshBasicMaterial({ color: "#FFFFFF", transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    E.registry.dynamic.add(pulse);
    E.routeMeshes.push(pulse);
    E.pulse = pulse;
    // 全フロア表示に戻し、経路全体が見える距離へ
    for (const f of FLOOR_DEFS) E.opacityGoal[f.id] = 0.35;
    const sN = nodeById(startId), gN = nodeById(goalId);
    for (const id of route.ids) E.opacityGoal[nodeById(id).floor] = 1;
    Object.assign(E.camGoal, {
      tx: (sN.x + gN.x) / 2, ty: (sN.y + gN.y) / 2, tz: (sN.z + gN.z) / 2,
      dist: Math.min(240, Math.max(60, path.total * 0.85)),
    });
    setActiveFloor("ALL");
    setRouteInfo({ ids: route.ids, distance: path.total, eta: path.total / 1.25 });
  }, [startId, goalId]);

  /* --- POV 再生 --- */
  const startPov = useCallback(() => {
    const E = engineRef.current;
    if (!E || !E.path) return;
    E.phys = { s: 0, v: 0 };
    E.povT = 0;
    E.speed = speed;
    E.savedCam = { ...E.camGoal };
    const p0 = pointAt(E.path, 0);
    const a0 = pointAt(E.path, Math.min(2.6, E.path.total - 0.01));
    E.povEye = new THREE.Vector3(p0.x, p0.y + 1.62, p0.z);
    E.povLook = new THREE.Vector3(a0.x, a0.y + 1.55, a0.z);
    for (const f of FLOOR_DEFS) E.opacityGoal[f.id] = 1;
    setPov("playing");
    setPanelOpen(false);
    setSweepKey((x) => x + 1);
  }, [speed]);

  const exitPov = useCallback(() => {
    const E = engineRef.current;
    if (E && E.savedCam) Object.assign(E.camGoal, E.savedCam);
    setPov(null);
    setPanelOpen(true);
  }, []);

  const togglePause = useCallback(() => {
    setPov((p) => (p === "playing" ? "paused" : "playing"));
  }, []);

  const labelOf = (id) => (nodeById(id) || {}).label || id;

  /* ---------------- HUD (React) ---------------- */
  return (
    <div className="ss3d-root">
      <style>{CSS}</style>
      <div ref={mountRef} className="ss3d-canvas" />
      <div key={sweepKey} className="ss3d-sweep" aria-hidden="true" />
      <div className="ss3d-vignette" aria-hidden="true" />

      <header className="ss3d-header">
        <div className="ss3d-title">SHIBUYA STATION <span>// 3D NAV</span></div>
        <div className="ss3d-sub">渋谷駅構内立体図 2025.8 準拠 — リアルタイム生成</div>
      </header>

      {pov === null && (
        <button className="ss3d-toggle" onClick={() => setPanelOpen((o) => !o)}>
          {panelOpen ? "パネルを隠す" : "パネルを表示"}
        </button>
      )}

      {pov === null && panelOpen && (
        <>
          {/* フロアセレクタ */}
          <nav className="ss3d-floors">
            <button className={activeFloor === "ALL" ? "on" : ""} onClick={() => selectFloor("ALL")}>ALL</button>
            {FLOOR_DEFS.map((f) => (
              <button key={f.id} className={activeFloor === f.id ? "on" : ""} onClick={() => selectFloor(f.id)}>
                <b>{f.name}</b><i>{f.desc}</i>
              </button>
            ))}
          </nav>

          {/* 地点 & ルート */}
          <aside className="ss3d-side">
            <section>
              <h3>地点フォーカス</h3>
              <div className="ss3d-chips">
                {points.map((n) => (
                  <button
                    key={n.id}
                    className={"chip " + n.kind + (focusId === n.id ? " on" : "")}
                    onClick={() => focusNode(n.id)}
                  >{n.label}</button>
                ))}
              </div>
            </section>
            <section>
              <h3>ルート探索 / POV再生</h3>
              <label>スタート
                <select value={startId} onChange={(e) => setStartId(e.target.value)}>
                  {points.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
                </select>
              </label>
              <label>ゴール
                <select value={goalId} onChange={(e) => setGoalId(e.target.value)}>
                  {points.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
                </select>
              </label>
              <label>再生速度
                <div className="speedrow inline">
                  {SPEED_STEPS.map((s) => (
                    <button
                      key={s}
                      className={"spd" + (speed === s ? " on" : "")}
                      onClick={() => setSpeed(s)}
                    >{s}×</button>
                  ))}
                </div>
              </label>
              <div className="ss3d-btnrow">
                <button className="primary" onClick={computeRoute}>ルート探索</button>
                <button className="accent" onClick={startPov} disabled={!routeInfo}>POV再生</button>
              </div>
              {routeError && <p className="err">{routeError}</p>}
              {routeInfo && (
                <p className="info">
                  距離 {routeInfo.distance.toFixed(0)}m ・ 徒歩目安 {Math.ceil(routeInfo.eta / 60)}分 ・ 経由 {routeInfo.ids.length}地点
                </p>
              )}
            </section>
          </aside>
        </>
      )}

      {/* POV 再生 HUD */}
      {pov !== null && (
        <div className="ss3d-povhud">
          <div className="row1">
            <span className="fl">{hud.floor}</span>
            <span>{labelOf(startId)} → {labelOf(goalId)}</span>
            <span className="v">{hud.v.toFixed(1)} m/s</span>
            <span className="t">{hud.t.toFixed(0)}s</span>
          </div>
          <div className="bar"><div style={{ width: `${(hud.prog * 100).toFixed(1)}%` }} /></div>
          <div className="speedrow">
            <span className="lbl">再生速度</span>
            {SPEED_STEPS.map((s) => (
              <button
                key={s}
                className={"spd" + (speed === s ? " on" : "")}
                onClick={() => setSpeed(s)}
              >{s}×</button>
            ))}
          </div>
          <div className="row2">
            {pov === "done"
              ? <span className="goal">GOAL — {labelOf(goalId)} に到着</span>
              : <button onClick={togglePause}>{pov === "playing" ? "一時停止" : "再開"}</button>}
            <button onClick={exitPov}>俯瞰に戻る</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- スタイル ---------------- */
const CSS = `
.ss3d-root{position:relative;width:100%;height:100vh;min-height:560px;background:${COLORS.void};overflow:hidden;
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#CFEFFF}
.ss3d-canvas{position:absolute;inset:0}
.ss3d-canvas canvas{display:block;width:100%;height:100%}
.ss3d-vignette{position:absolute;inset:0;pointer-events:none;
  background:radial-gradient(ellipse at center,transparent 55%,rgba(2,6,14,.65) 100%)}
.ss3d-sweep{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.ss3d-sweep::after{content:"";position:absolute;left:0;right:0;height:26%;top:-30%;
  background:linear-gradient(to bottom,transparent,rgba(77,227,255,.14),transparent);
  animation:ss3dsweep .9s ease-out 1 forwards}
@keyframes ss3dsweep{to{top:110%}}
.ss3d-header{position:absolute;top:14px;left:16px;pointer-events:none}
.ss3d-title{font-size:17px;letter-spacing:.22em;color:${COLORS.holo};text-shadow:0 0 12px rgba(77,227,255,.6)}
.ss3d-title span{color:#7FA8BE;font-size:12px}
.ss3d-sub{font-size:10px;color:#5E8296;letter-spacing:.12em;margin-top:4px}
.ss3d-toggle{position:absolute;top:14px;right:16px;z-index:5}
.ss3d-floors{position:absolute;left:16px;top:88px;display:flex;flex-direction:column;gap:5px;z-index:4;max-height:calc(100% - 120px);overflow:auto}
.ss3d-floors button{display:flex;flex-direction:column;align-items:flex-start;min-width:96px}
.ss3d-floors b{font-size:13px;letter-spacing:.14em}
.ss3d-floors i{font-style:normal;font-size:9px;color:#6E93A8}
.ss3d-side{position:absolute;right:16px;top:56px;bottom:16px;width:262px;display:flex;flex-direction:column;gap:12px;
  overflow:auto;z-index:4;padding:2px}
.ss3d-side section{background:rgba(6,14,26,.82);border:1px solid rgba(77,227,255,.35);padding:10px;
  box-shadow:0 0 18px rgba(77,227,255,.08) inset;backdrop-filter:blur(3px)}
.ss3d-side h3{margin:0 0 8px;font-size:11px;letter-spacing:.2em;color:${COLORS.holo};font-weight:600}
.ss3d-chips{display:flex;flex-wrap:wrap;gap:5px;max-height:34vh;overflow:auto}
.ss3d-root button{background:rgba(8,20,34,.85);border:1px solid rgba(77,227,255,.45);color:#CFEFFF;
  font:inherit;font-size:11px;padding:6px 10px;cursor:pointer;transition:all .15s;letter-spacing:.05em}
.ss3d-root button:hover{border-color:${COLORS.holo};box-shadow:0 0 10px rgba(77,227,255,.35)}
.ss3d-root button:focus-visible{outline:2px solid ${COLORS.holo};outline-offset:1px}
.ss3d-root button:disabled{opacity:.4;cursor:not-allowed;box-shadow:none}
.ss3d-root .on{background:rgba(77,227,255,.16);border-color:${COLORS.holo};box-shadow:0 0 12px rgba(77,227,255,.4)}
.chip.exit{border-color:rgba(255,194,77,.55);color:#FFE0A3}
.chip.exit.on{background:rgba(255,194,77,.16);box-shadow:0 0 12px rgba(255,194,77,.4)}
.chip.platform{border-color:rgba(155,127,224,.6);color:#D9CCFF}
.ss3d-side label{display:block;font-size:10px;color:#7FA8BE;letter-spacing:.12em;margin:8px 0 3px}
.ss3d-side select{width:100%;background:#081524;color:#CFEFFF;border:1px solid rgba(77,227,255,.45);
  font:inherit;font-size:12px;padding:6px;margin-top:3px}
.ss3d-btnrow{display:flex;gap:8px;margin-top:12px}
.ss3d-btnrow .primary{flex:1;border-color:${COLORS.holo};color:${COLORS.holo}}
.ss3d-btnrow .accent{flex:1;border-color:${COLORS.route};color:#FFB7DA}
.ss3d-btnrow .accent:hover{box-shadow:0 0 12px rgba(255,77,166,.45)}
.err{color:#FF8A8A;font-size:11px;margin:8px 0 0}
.info{color:#9FE8FF;font-size:11px;margin:8px 0 0;line-height:1.5}
.ss3d-povhud{position:absolute;left:50%;transform:translateX(-50%);bottom:18px;width:min(560px,92%);
  background:rgba(6,14,26,.88);border:1px solid rgba(255,77,166,.55);padding:12px 14px;z-index:6;
  box-shadow:0 0 24px rgba(255,77,166,.18)}
.ss3d-povhud .row1{display:flex;gap:12px;align-items:center;font-size:11px;flex-wrap:wrap}
.ss3d-povhud .fl{background:rgba(77,227,255,.15);border:1px solid ${COLORS.holo};color:${COLORS.holo};
  padding:2px 8px;font-size:13px;letter-spacing:.15em}
.ss3d-povhud .v,.ss3d-povhud .t{margin-left:auto;color:#9FE8FF}
.ss3d-povhud .t{margin-left:0}
.ss3d-povhud .bar{height:5px;background:rgba(77,227,255,.12);margin:10px 0;overflow:hidden}
.ss3d-povhud .bar div{height:100%;background:linear-gradient(90deg,${COLORS.route},#FF9BCB);
  box-shadow:0 0 10px rgba(255,77,166,.7);transition:width .12s linear}
.speedrow{display:flex;gap:5px;align-items:center;margin:8px 0 2px;flex-wrap:wrap}
.speedrow.inline{margin:4px 0 0}
.speedrow .lbl{font-size:10px;color:#7FA8BE;letter-spacing:.12em;margin-right:4px}
.ss3d-root button.spd{padding:4px 8px;font-size:11px;min-width:34px}
.ss3d-root button.spd.on{background:rgba(255,77,166,.16);border-color:${COLORS.route};color:#FFB7DA;box-shadow:0 0 10px rgba(255,77,166,.4)}
.ss3d-povhud .row2{display:flex;gap:8px;justify-content:flex-end;align-items:center}
.goal{color:#7CFFC1;letter-spacing:.15em;font-size:12px;margin-right:auto;text-shadow:0 0 10px rgba(124,255,193,.6)}
@media (max-width:760px){
  .ss3d-floors{flex-direction:row;top:auto;bottom:14px;left:10px;right:10px;max-height:none;overflow-x:auto}
  .ss3d-floors button{min-width:64px}
  .ss3d-floors i{display:none}
  .ss3d-side{top:52px;right:10px;left:auto;width:min(240px,72%);bottom:96px}
  .ss3d-povhud{bottom:12px}
}
@media (prefers-reduced-motion:reduce){
  .ss3d-sweep::after{animation:none}
}
`;
