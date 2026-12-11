# 裂相 · 网点雕刻

在限定步数内敲击三维雕像，把实际印迹雕成目标纸样。翻开样册可以体验八关轮廓雕刻，以及止裂钉、借石成画、影中藏物、听石和深浅两印。

使用 Node.js 22 安装和构建。

```sh
npm ci
npm test
npm run build
```

构建入口为 `site/index.html`，可以直接离线打开。安装 Chromium 后，运行 `npm run verify` 可以在浏览器中验证真实操作。可用 `CHROME_PATH` 指定浏览器程序。

雕像、关卡与渲染代码在 `src/sculpt`，五种独立玩法在 `src/workshop`。模型和网点代码的来源与授权见 [模型出处](src/sculpt/models/SOURCES.md) 和 [网点矩阵许可](src/vendor/LICENSE.txt)。
