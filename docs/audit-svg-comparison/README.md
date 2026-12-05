# SVG 渲染与报错诊断逐图对比审计报告（Commit `3fef7420` 抽查）

本目录记录对近期改动最大提交 `3fef7420`（`feat(diagnostics): add eventmodeling syntax & duplicate-frame diagnostics with zero-FP CJK scanner (PR #2AI-1/2)`，`+5,388 / -10`）及分支 `ai-lab/mermaid-hardening` 的 **11 张实机 Chromium 对比截图**（7 张正常渲染 SVG + 4 张 EventModeling 报错卡片 SVG）与机器汇总 [audit-summary.json](./audit-summary.json)。

- **基线（BEFORE）**：仓内预构建产物 `packages/mermaid/dist/mermaid.esm.mjs`（构建时间 `2026-11-27 16:29:45`，对应早期 `PR #1B` 阶段产物）。
- **当前分支（AFTER）**：`ai-lab/mermaid-hardening`（含 `3fef7420`、`PR #2AI-fix` 三项 P2 加固及已合入的搭档渲染优化 PR）。
- **审计方式**：由**独立只读子代理（`1f279653`）**逐张打开 PNG 视觉审查，并逐字节剥离 `<style>` 后对比 BEFORE / AFTER 原始 SVG DOM、属性、坐标与 `viewBox`。
- **自动化等价门禁**：`SVG_EQ_MODE="compare"` 跑 `packages/mermaid/src/lab-tests/svg-equivalence.spec.ts`（33 张核心正常图基线）→ **`[svg-equivalence] Byte-for-byte identical: 33 / 33`**。
- **总体审计结论**：**`VISUAL_AUDIT_VERDICT: APPROVE`**（0 回归；目标提交 `3fef7420` 对所有正常图渲染造成 **0 字节** 影响）。

---

## 关于 7 张正常图 `<style>` 均增加 `+89 ~ +100 B` 的统一根因说明

7 张正常渲染图的 `audit-summary.json` 中 `byteIdentical` 显示为 `false`，仅因 `<style>` 末尾一致多出一条规则（`+89` 至 `+100` 字节）：

```css
#<renderId > :root {
  --mermaid-font-family: 'trebuchet ms', verdana, arial, sans-serif;
}
```

**精确根因**：基线产物 `packages/mermaid/dist/chunks/mermaid.esm/chunk-KEXK2FU7.mjs`（构建于 `2026-11-27 16:29`）中 `sanitizeFontFamily` 曾使用 `/[\0\n\r;<>\\{}]/`，误拦截了 Mermaid 官方默认 `config.fontFamily`（`"trebuchet ms", verdana, arial, sans-serif;`）末尾自带的分号而丢弃该规则；随后提交 `3a1d4069`（`PR #1D`，`packages/mermaid/src/utils/sanitizeDirective.ts`）放行末尾单个可选分号，**恢复了 Mermaid v12.3.0 上游默认样式**。

扣除该 `<style>` 恢复规则后，**`01` / `04` / `06` 及本次抽查目标 `07-eventmodeling-normal` 的 SVG 主体完全 0 字节差异**；`02` / `03` / `05` 的主体差异则全部来自此前已独立审计合入的搭档渲染布局修复 PR（`#R1` / `#R4A` / `#R5B`）。

---

## 全量 11 张对比图总览表

| #   | 对比图文件                                                                                                               | 图类型                   | ViewBox（`BEFORE → AFTER`）                                     | SVG 主体字节差（不含 `<style>`）                 | 是否有行为变化                                                                      | 独立只读子代理结论        |
| --- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------ | --------------------------------------------------------------- | ------------------------------------------------ | ----------------------------------------------------------------------------------- | ------------------------- |
| 01  | [01-flowchart-normal.png](./01-flowchart-normal.png)                                                                     | Flowchart 正常图         | `4 4 360 529.511...` → 不变                                     | **0 B（完全一致）**                              | **无行为变化**（仅 `<style>` 恢复默认 `--mermaid-font-family`）                     | `IDENTICAL_VISUAL`        |
| 02  | [02-sequence-normal.png](./02-sequence-normal.png)                                                                       | Sequence 正常图          | `-50 -10 450 323` → `-50 -10 450 329`（`+6px H`）               | `+8 B`（元素数 `62 → 62` 不变）                  | **有预期布局优化**（来自已合入 `PR #R1`；`3fef7420` 零影响）                        | `INTENTIONAL_IMPROVEMENT` |
| 03  | [03-class-normal.png](./03-class-normal.png)                                                                             | Class 正常图             | `4 4 156.35 440` → `4 4 128.33 434`（`-28px W, -6px H`）        | `-266 B`（元素数 `145 → 145` 不变）              | **有预期布局优化**（来自已合入 `PR #R4A`；`3fef7420` 零影响）                       | `INTENTIONAL_IMPROVEMENT` |
| 04  | [04-state-normal.png](./04-state-normal.png)                                                                             | State v2 正常图          | `4 4 152 437` → 不变                                            | **0 B（完全一致）**                              | **无行为变化**（仅 `<style>` 恢复默认 `--mermaid-font-family`）                     | `IDENTICAL_VISUAL`        |
| 05  | [05-er-normal.png](./05-er-normal.png)                                                                                   | ER 正常图                | `4 4 177.39 499.25` → `4 4 162.39 488`（`-15px W, -11.25px H`） | `-1,846 B`（元素数 `133 → 130`，去重冗余分隔线） | **有预期布局优化**（来自已合入 `PR #R5B`；`3fef7420` 零影响）                       | `INTENTIONAL_IMPROVEMENT` |
| 06  | [06-gantt-normal.png](./06-gantt-normal.png)                                                                             | Gantt 正常图             | `0 0 300 148` → 不变                                            | **0 B（完全一致）**                              | **无行为变化**（仅 `<style>` 恢复默认 `--mermaid-font-family`）                     | `IDENTICAL_VISUAL`        |
| 07  | [07-eventmodeling-normal.png](./07-eventmodeling-normal.png)                                                             | **EventModeling 正常图** | `-30 -30 955.667 494` → 不变                                    | **0 B（完全一致）**                              | **无行为变化**（目标提交 `3fef7420` 对正常渲染零影响）                              | `IDENTICAL_VISUAL`        |
| 08  | [compare-137-eventmodeling-duplicate-frame-frontmatter.png](./compare-137-eventmodeling-duplicate-frame-frontmatter.png) | EventModeling 报错卡片   | 报错 SVG 视图                                                   | 报错路径增量结构化诊断                           | **仅报错路径增强**（保留原始错误文本，精准定位第 9 行第 6 列 + `Try:`）             | `INTENTIONAL_IMPROVEMENT` |
| 09  | [compare-138-eventmodeling-entity-type-alias.png](./compare-138-eventmodeling-entity-type-alias.png)                     | EventModeling 报错卡片   | 报错 SVG 视图                                                   | 报错路径增量结构化诊断                           | **仅报错路径增强**（替代截断 token 列表，提示 `Command → cmd` + `Try:`）            | `INTENTIONAL_IMPROVEMENT` |
| 10  | [compare-139-eventmodeling-data-block-single-line.png](./compare-139-eventmodeling-data-block-single-line.png)           | EventModeling 报错卡片   | 报错 SVG 视图                                                   | 报错路径增量结构化诊断                           | **仅报错路径增强**（说明多行 `data` 块语法，有意省略不安全单行 `Try:`）             | `INTENTIONAL_IMPROVEMENT` |
| 11  | [compare-140-eventmodeling-cjk-fullwidth.png](./compare-140-eventmodeling-cjk-fullwidth.png)                             | EventModeling 报错卡片   | 报错 SVG 视图                                                   | 报错路径增量结构化诊断                           | **仅报错路径增强**（CJK 安全区零误报，精确标出 `【【`/`】】` 与 `^` 对齐 + `Try:`） | `INTENTIONAL_IMPROVEMENT` |

---

## 逐图详细差异与行为变化分析

### 一、正常渲染 SVG（01–07）

#### 01. Flowchart TD 正常图 — `IDENTICAL_VISUAL`

![01-flowchart-normal](./01-flowchart-normal.png)

- **改前改后差在哪**：视觉像素完全一致；`viewBox` 保持 `4 4 360 529.511474609375`，元素数保持 `93`（`paths=11`）。SVG 主体（`11,008 B`）**0 字节差异**；仅 `<style>` 增加 `+96 B`（`PR #1D` 恢复默认 `--mermaid-font-family`）。
- **有没有行为变化**：**无任何行为变化**。所有节点、菱形判断、边路径与标签定位零偏移、零裁切。

#### 02. Sequence Diagram 正常图 — `INTENTIONAL_IMPROVEMENT`

![02-sequence-normal](./02-sequence-normal.png)

- **改前改后差在哪**：宽度保持 `450px`、元素数保持 `62`，总高度增加 `+6px`（`viewBox` `-50 -10 450 323 → -50 -10 450 329`，SVG 主体 `+8 B`）。具体为顶部/底部参与方框高 `76 → 77`（`+1px`），`Request Order` 箭头 `y: 126 → 129`，`Confirm` 箭头 `y: 176 → 181`（每条消息净空 `+2px`），外加 `<style>` `+95 B` 字体规则恢复。
- **有没有行为变化**：**有来自已合入搭档 `PR #R1`（`eeff5064` + `51890b3f`）的预期布局微调**（`utils.ts` `calculateTextDimensions` 改用共享测量上下文 `<tspan>` 精确测高），消息与箭头间隙更舒适，无重叠/裁切。**提交 `3fef7420` 对此图零影响**。

#### 03. Class Diagram 正常图 — `INTENTIONAL_IMPROVEMENT`

![03-class-normal](./03-class-normal.png)

- **改前改后差在哪**：`viewBox` 从 `4 4 156.3515625 440` 收紧至 `4 4 128.328125 434`（宽 `-28px`、高 `-6px`），元素数保持 `145`（`paths=23`），SVG 主体 `-266 B`。`Customer` 框从 `140.35px` 收紧到 `107.67px`，`Order` 框从 `131.39px` 收紧到 `112.33px`，移除了左对齐成员/方法容器上多余的 `max-width`/`text-align: center` 覆盖并修正分栏 X 起点，外加 `<style>` `+92 B` 字体规则恢复。
- **有没有行为变化**：**有来自已合入搭档 `PR #R4A`（`30fe457c`）的预期视觉修复**——彻底消除改前类盒右侧明显的多余空白，成员/方法左右留白对称，基数与关系标签（`1` / `places` / `*`）无遮挡。**提交 `3fef7420` 对此图零影响**。

#### 04. State Diagram v2 正常图 — `IDENTICAL_VISUAL`

![04-state-normal](./04-state-normal.png)

- **改前改后差在哪**：视觉像素完全一致；`viewBox` 保持 `4 4 152 437`，元素数保持 `68`（`paths=10`）。SVG 主体（`23,077 B`）**0 字节差异**；仅 `<style>` 增加 `+92 B`（`PR #1D` 恢复默认 `--mermaid-font-family`）。
- **有没有行为变化**：**无任何行为变化**。状态节点、起止圆点与转移标签全部零变化。

#### 05. ER Diagram 正常图 — `INTENTIONAL_IMPROVEMENT`

![05-er-normal](./05-er-normal.png)

- **改前改后差在哪**：`viewBox` 从 `4 4 177.390625 499.25` 收紧至 `4 4 162.390625 488`（宽 `-15px`、高 `-11.25px`），元素数从 `133` 降至 `130`（`paths: 22 → 20`），SVG 主体 `-1,846 B`。具体为实体表头改为显式居中（`text-align: center`）、单元格边距更紧凑，并消除了改前在 `y = -19.875` 位置重叠绘制的**重复 `<g class="divider">`**（1 个 `<g>` + 2 条冗余 `<path>`），外加 `<style>` `+89 B` 字体规则恢复。
- **有没有行为变化**：**有来自已合入搭档 `PR #R5B`（`8560d81d`）的预期布局与 DOM 清理优化**——实体网格线完整保留，表头居中更规整，无文字裁切或连线重叠。**提交 `3fef7420` 对此图零影响**。

#### 06. Gantt Chart 正常图 — `IDENTICAL_VISUAL`

![06-gantt-normal](./06-gantt-normal.png)

- **改前改后差在哪**：视觉像素完全一致；`viewBox` 保持 `0 0 300 148`，元素数保持 `45`（`paths=1, texts=13`）。SVG 主体（`3,406 B`）**0 字节差异**；仅 `<style>` 增加 `+92 B`（`PR #1D` 恢复默认 `--mermaid-font-family`）。（注：300px 默认窄宽下 X 轴日期刻度较密为上游原版固有表现，改前改后完全一致。）
- **有没有行为变化**：**无任何行为变化**。

#### 07. EventModeling 正常图（本次抽查提交 `3fef7420` 直接目标图种）— `IDENTICAL_VISUAL`

![07-eventmodeling-normal](./07-eventmodeling-normal.png)

- **改前改后差在哪**：3 条泳道（`UI/Automation`、`Command/Read Model`、`Events`）、4 个实体卡片（`CartUI`、`AddItem`、`ItemAdded`、`CartView`）与 3 条连接箭头完全像素一致；`viewBox` 保持 `-30 -30 955.6666870117188 494`，元素数保持 `45`（`paths=3, texts=3`）。SVG 主体（`3,418 B`）**0 字节差异**；仅 `<style>` 增加 `+100 B`（`PR #1D` 恢复默认 `--mermaid-font-family`）。
- **有没有行为变化**：**无任何行为变化**。直接实证提交 `3fef7420` 严格隔离在报错 `catch` 路径，未对 EventModeling 正常解析与渲染产生任何副作用。

---

### 二、EventModeling 报错诊断卡片对比（08–11，`compare-137`..`140`）

> 以下 4 张仅在用户代码**语法/语义解析失败抛出异常时**触发；原有异常对象的 `message`、`str`、`hash`、`result` 等字段均按 D-011 原样保留，仅增量挂载 `error.diagnostic` 并在错误 SVG 中展示结构化定位与修复建议。

#### 08. `compare-137`：穿透 YAML Frontmatter 与注释的重复帧 ID（`EM_DUPLICATE_FRAME_ID`）— `INTENTIONAL_IMPROVEMENT`

![compare-137-eventmodeling-duplicate-frame-frontmatter](./compare-137-eventmodeling-duplicate-frame-frontmatter.png)

- **改前改后差在哪**：
  - **BEFORE**：仅输出单行 `Duplicate event modeling frame ID "01" on line 6`，受 3 行 YAML frontmatter 偏移影响指向首次定义而非真正重复行，无源码片段、无光标、无建议。
  - **AFTER**：穿透 3 行 frontmatter、`%%` 注释与 `/* ... */` 块注释，精准锚定源码 **`Line 9, Col 6`**，`^` 精确落在 `  rf 01 evt OrderPlaced` 的 `0` 下方；说明 `(already defined on line 6)`，绿色 `Try:` 卡片自动避开已占用的 `01`/`02` 给出保留缩进且可直接解析的 `  rf 03 evt OrderPlaced`。
- **有没有行为变化**：**仅报错路径的预期诊断增强**（原有异常文案原样保留，正常解析渲染零影响；无文字裁切或 `[object Object]`）。

#### 09. `compare-138`：实体类型大小写/别名误写（`EM_ENTITY_TYPE_SYNTAX`）— `INTENTIONAL_IMPROVEMENT`

![compare-138-eventmodeling-entity-type-alias](./compare-138-eventmodeling-entity-type-alias.png)

- **改前改后差在哪**：
  - **BEFORE**：直接倾倒 15 行 Chevrotain 期望 token 列表并中途截断（`1. [rmo] ... 9. [processor] ... but foun...`），用户无法直接看出错在 `Command`。
  - **AFTER**：精准定位 **`Line 3, Col 9`**，`^` 落在 `  tf 02 Command AddItem` 的 `C` 下方；蓝色说明清晰折为 3 行，指出应使用小写 `'cmd'` 并列出全部 9 种合法实体类型；绿色 `Try:` 给出可直接通过实时解析的 `  tf 02 cmd AddItem`。
- **有没有行为变化**：**仅报错路径的预期诊断增强**（0% `TRY_FAIL`，正常解析渲染零影响）。

#### 10. `compare-139`：单行 `data` 块语法错误（`EM_DATA_BLOCK_SYNTAX`）— `INTENTIONAL_IMPROVEMENT`

![compare-139-eventmodeling-data-block-single-line](./compare-139-eventmodeling-data-block-single-line.png)

- **改前改后差在哪**：
  - **BEFORE**：仅报晦涩的底层词法名 `Expecting token of type 'EM_DATA_BLOCK' but found '{ productId: 7 }'.`，未说明语法要求。
  - **AFTER**：精准定位 **`Line 3, Col 20`**，`^` 落在 `{` 下方；蓝色说明直白解释 `data` 块要求 `{` 后立即换行且闭合 `}` 必须顶格在第 1 列；因为修复跨多行，**有意省略单行 `Try:`** 以严守 0% `TRY_FAIL` 铁律。
- **有没有行为变化**：**仅报错路径的预期诊断增强**（正常解析渲染零影响）。

#### 11. `compare-140`：中文安全区零误报 + 全角双括号定位（`FULLWIDTH_PUNCTUATION`）— `INTENTIONAL_IMPROVEMENT`

![compare-140-eventmodeling-cjk-fullwidth](./compare-140-eventmodeling-cjk-fullwidth.png)

- **改前改后差在哪**：
  - **BEFORE**：输出底层字节偏移报错（`->【<- at offset: 102, skipped 2 characters...`）且在 SVG 中途截断。
  - **AFTER**：第 1 行 `title`（`（2026）：`）、第 2 行 `%%` 注释（`：`）及第 3 行内联引号字符串（`"购物车页面（主站）"`）中的合法中文全角标点**零误报**；精准定位 **`Line 4, Col 21`**，`^` 在 SVG 与终端输出中均准确对齐全角 `【`；蓝色说明对齐列出两处问题（`line 4, col 21: full-width '【【' -> use '[['` 与 `line 4, col 34: full-width '】】' -> use ']]'`）；绿色 `Try:` 给出可直接通过实时解析的 `  tf 02 cmd AddItem [[AddItemData]]`。
- **有没有行为变化**：**仅报错路径的预期诊断增强**（中文字形清晰、UAX #11 视觉列对齐无错位，正常解析渲染零影响）。
