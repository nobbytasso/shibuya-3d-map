// 純関数部(データ定義・経路探索・パス構築・物理)を component ソースから抽出し検証。
// THREE / React に依存しないため描画環境なしで実行できる。
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, "ShibuyaStation3DMap.jsx"), "utf8");
const m = src.match(/\/\* ==== PURE BEGIN ==== \*\/([\s\S]*?)\/\* ==== PURE END ==== \*\//);
if (!m) throw new Error("PURE section markers not found");

// 抽出した純関数群を Function コンストラクタで評価し、必要な識別子を返す。
const pure = m[1]
  .replace(/^const /gm, "var ")
  .replace(/^function /gm, "function ");
const factory = new Function(
  pure +
    "\nreturn { NODES, ADJ, PHYS, findRoute, buildPath, stepPhysics, segAt, pointAt, selectableNodes };"
);
const P = factory();

describe("グラフ構築", () => {
  it("全ノードに隣接リストが存在する", () => {
    expect(Object.keys(P.ADJ).length).toBe(P.NODES.length);
  });
});

describe("経路探索(Dijkstra)", () => {
  it("選択可能な全地点ペアが到達可能", () => {
    const pts = P.selectableNodes();
    const unreachable = [];
    for (const a of pts)
      for (const b of pts) {
        if (a.id === b.id) continue;
        if (!P.findRoute(a.id, b.id)) unreachable.push(`${a.id}->${b.id}`);
      }
    expect(unreachable).toEqual([]);
  });

  it("ハチ公→副都心線ホームが地上からB5Fまで縦断する", () => {
    const r = P.findRoute("hachiko", "fk_w");
    const path = P.buildPath(r);
    const ys = path.pts.map((p) => p.y);
    expect(Math.max(...ys)).toBeGreaterThanOrEqual(0);
    expect(Math.min(...ys)).toBeLessThanOrEqual(-32);
    expect(path.total).toBeGreaterThan(40);
    expect(path.total).toBeLessThan(400);
  });

  it("同一地点指定は経路なし(null)", () => {
    expect(P.findRoute("hachiko", "hachiko")).toBeNull();
  });
});

describe("POV物理積分", () => {
  const simulate = (s, g) => {
    const path = P.buildPath(P.findRoute(s, g));
    const st = { s: 0, v: 0 };
    let t = 0, maxV = 0, nan = false;
    const dt = 1 / 60;
    while (t < 1800) {
      const done = P.stepPhysics(path, st, dt);
      t += dt;
      if (!isFinite(st.s) || !isFinite(st.v)) { nan = true; break; }
      maxV = Math.max(maxV, st.v);
      if (done) break;
    }
    return { t, maxV, nan, finished: st.s >= path.total - 0.02, total: path.total };
  };

  const cases = [
    ["hachiko", "fk_w"], ["gz_w", "fk_e"], ["s109", "hikarie"],
    ["a0", "c13"], ["hz_e", "qfront"], ["b2_c", "s109"],
  ];
  it.each(cases)("%s -> %s: 発散せず有限時間で完走・速度上限遵守", (s, g) => {
    const r = simulate(s, g);
    expect(r.nan).toBe(false);
    expect(r.finished).toBe(true);
    expect(r.t).toBeLessThan(900);
    expect(r.maxV).toBeLessThanOrEqual(P.PHYS.V_WALK + 0.01);
  });

  // レンダーループを模した再生: 実dt=1/60 を speed 倍にスケールし、
  // 0.02s 上限でサブステップ分割して積分する(コンポーネントと同一ロジック)。
  const playScaled = (s, g, speed) => {
    const path = P.buildPath(P.findRoute(s, g));
    const st = { s: 0, v: 0 };
    let realT = 0, maxPhysV = 0, nan = false;
    const dt = 1 / 60;
    while (realT < 3600) {
      const scaled = dt * speed;
      const nSub = Math.max(1, Math.ceil(scaled / 0.02));
      const subDt = scaled / nSub;
      let done = false;
      for (let i = 0; i < nSub && !done; i++) done = P.stepPhysics(path, st, subDt);
      realT += dt;
      if (!isFinite(st.s) || !isFinite(st.v)) { nan = true; break; }
      maxPhysV = Math.max(maxPhysV, st.v);
      if (done) break;
    }
    return { realT, maxPhysV, nan, finished: st.s >= path.total - 0.02, total: path.total };
  };

  it.each([0.5, 1, 2, 4])("再生速度 %s× でも発散せず完走し、物理速度は上限内", (speed) => {
    const r = playScaled("hachiko", "fk_w", speed);
    expect(r.nan).toBe(false);
    expect(r.finished).toBe(true);
    // 物理上の速度(倍率を掛ける前)は常に歩行上限以内
    expect(r.maxPhysV).toBeLessThanOrEqual(P.PHYS.V_WALK + 0.01);
  });

  it("再生速度が大きいほど実時間の完走が速い(単調性)", () => {
    const t1 = playScaled("gz_w", "fk_e", 1).realT;
    const t2 = playScaled("gz_w", "fk_e", 2).realT;
    const t4 = playScaled("gz_w", "fk_e", 4).realT;
    expect(t2).toBeLessThan(t1);
    expect(t4).toBeLessThan(t2);
  });

  it("エレベーター区間は鉛直速度上限(V_ELEV)を超えない", () => {
    const path = P.buildPath(P.findRoute("g_ev", "ev5"));
    const st = { s: 0, v: 0 };
    const vs = [];
    for (let t = 0; t < 300; t += 1 / 60) {
      const done = P.stepPhysics(path, st, 1 / 60);
      if (P.segAt(path, st.s).kind === "elev") vs.push(st.v);
      if (done) break;
    }
    expect(vs.length).toBeGreaterThan(0);
    expect(Math.max(...vs)).toBeLessThanOrEqual(P.PHYS.V_ELEV + 0.01);
  });
});
