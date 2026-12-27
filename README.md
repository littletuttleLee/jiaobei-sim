# 誠心擲筊 — Three.js + Rapier3D 物理引擎擲筊模擬器

一個以 **Three.js**、**Rapier3D WASM** 與 **Web Audio API** 打造的 3D 傳統台灣廟宇擲筊模擬器。

## 特色功能

- **真實弧面物理引擎**：透過程序化新月幾何與 6 段複合凸包（Compound Convex Hull）在 Rapier3D 120Hz 子步進物理世界中模擬弧面滾動、彈跳與兩杯互碰。
- **傳統廟宇氛圍**：朱紅生漆木紋筊杯（平面與凸面色澤自然區分）、磨石子紅磚地坪、暗金邊框紅布拜墊、暖色閃爍燭火與香煙粒子，支援 `OrbitControls` 自由旋轉縮放視角。
- **直覺操作**：點擊「擲筊」或按空白鍵即擲，長按可蓄力控制拋擲高度與旋轉力度。
- **完整卦象判定**：透過剛體四元數精準判定 **聖筊**、**笑筊**、**陰筊** 與極罕見的物理 **立筊**。
- **即時木質碰撞音效**：純 Web Audio API 依碰撞衝量即時合成杯撞地與杯互碰聲效。
- **問事與歷史統計**：支援填寫所求之事，並以 `localStorage` 保存歷史紀錄、連續聖筊與各卦象佔比。

## 線上體驗

- GitHub Pages: https://littletuttleLee.github.io/jiaobei-sim/

## 本地開發

```bash
npm install
npm run dev
npm test
npm run build
```
