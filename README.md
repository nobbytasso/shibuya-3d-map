# 渋谷駅 3D マップ — SHIBUYA STATION 3D NAV

渋谷駅構内立体図(2025.8)を元にした、SF/ホログラム調のインタラクティブ立体マップ。
地上から地下 B5F(副都心線)までの 8 フロアを **データ定義からリアルタイムに 3D 生成**し、
出口・ランドマークへのフォーカス移動、経路探索、**毎フレーム物理計算による一人称(POV)ルート再生**ができます。
事前レンダリング動画や 3D モデルファイルは一切使用していません。

React + Three.js。単一コンポーネント `src/ShibuyaStation3DMap.jsx` に実装。

## 主な機能

- **立体表示**: 路線実色(銀座線=橙 / 半蔵門線=紫 / 副都心線=茶)の発光チューブとワイヤーフレームフロア。ドラッグ回転・ホイール / ピンチズーム対応。
- **フロアスライス**: フロアを選ぶと対象階のみ発光し、他階はゴースト化。カメラが縦方向にダイブし、スキャンライン演出で地上⇔地下を切り替え。
- **地点フォーカス**: A0〜A12・B1〜B7・C1〜3 などの出口、ハチ公前・SHIBUYA109・ヒカリエ等のランドマーク、各線ホームを選ぶとカメラが飛行しパルスリングで指し示す。
- **ルート探索**: Dijkstra 法。徒歩 / 階段 / エスカレーター / エレベーターをコスト重み付けし、最短経路を発光チューブで描画。距離と所要目安を表示。
- **POV ルート再生**: 一人称カメラを毎フレームの質点物理(駆動力 − 粘性抵抗 − 勾配の重力成分)で駆動。階段は上り / 下りで速度が変化、エスカレーターは搬送速度へ収束、エレベーターは鉛直移動、曲がり角では曲率ブレーキで減速。
- **再生速度調整**: 0.5×〜4× の倍率をルートパネルおよび再生中HUDから切替(物理計算はそのまま、時間スケールのみ変更)。

## 必要環境

- Node.js 18 以上(推奨 20)
- npm

## セットアップと起動

```bash
npm install      # 依存インストール
npm run dev      # 開発サーバ起動(既定 http://localhost:5173)
npm test         # 純関数(経路探索・物理)の単体テスト
npm run build    # 本番ビルド(dist/ に出力)
npm run preview  # ビルド結果をローカル確認
```

## GitHub リポジトリの作成とプッシュ

このディレクトリはそのまま Git リポジトリにできます。

```bash
git init
git add .
git commit -m "初期コミット: 渋谷駅 3D マップ"
git branch -M main

# 方法A: GitHub CLI(gh)がある場合 — リポジトリ作成とプッシュを一度に
gh repo create shibuya-3d-map --public --source=. --push

# 方法B: 手動 — GitHub 上で空リポジトリを作成してから
git remote add origin https://github.com/<あなたのユーザー名>/shibuya-3d-map.git
git push -u origin main
```

## GitHub Pages への自動デプロイ

`.github/workflows/deploy.yml` を同梱済みです。`main` ブランチへ push すると、
テスト → ビルド → GitHub Pages 公開までが自動で走ります。

初回のみリポジトリ側で以下を設定してください。

1. リポジトリの **Settings → Pages** を開く
2. **Build and deployment → Source** を **GitHub Actions** に変更

公開 URL は `https://<ユーザー名>.github.io/shibuya-3d-map/` になります。
`vite.config.js` の `base` は CI 上でリポジトリ名から自動設定されるため、追加設定は不要です。

## プロジェクト構成

```
shibuya-3d-map/
├─ index.html                     エントリ HTML
├─ vite.config.js                 Vite 設定(Pages 用 base 自動導出 / vitest 設定)
├─ package.json
├─ src/
│  ├─ main.jsx                    React マウント
│  ├─ ShibuyaStation3DMap.jsx     本体(データ定義・3D・UI を単一ファイルに集約)
│  └─ pure.test.js                純関数の単体テスト(vitest)
├─ .github/workflows/deploy.yml   CI: test → build → Pages デプロイ
├─ SPEC.md                        設計仕様・検討経過ログ
└─ TEST_LOG.md                    テスト・リファクタリング記録
```

## 実装メモ

- 座標・接続は構内立体図から起こした**模式値**です。特定出口の位置精度を上げたい場合は `ShibuyaStation3DMap.jsx` 内の `NODE_DEFS` / `EDGE_DEFS` を編集してください(`/* ==== PURE ==== */` 区間)。
- 経路・物理ロジックは Three.js 非依存の純関数として分離しており、`src/pure.test.js` で検証できます。
- ブラウザストレージは使用していません。状態はすべて React state / メモリ内に保持します。

詳細は [`SPEC.md`](./SPEC.md) と [`TEST_LOG.md`](./TEST_LOG.md) を参照してください。
