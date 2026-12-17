# 实机源码移植（app/）——1.0.3

这是「Muse 全景管理面板」作者实机面板的**完整源码脱敏移植**：
前端、后端、数据表、迁移、小组件与主题全部与实机逐字一致，
只去掉了作者的真实数据（源码本身不含数据，数据在各自环境里生成），
版本号写为 1.0.3（与仓库 VERSION、代码 PANEL_VERSION 三处一致）。拉下来安装出的面板与原版**一模一样，只换数据**。

## 安装方 Muse 怎么做

1. 先读仓库根目录 `INSTALL.md`（严格安装协议）、`CONTRACT.md` 与 `SPEC.md`。
2. 把本目录全部文件逐字复制到新空间工程（结构、命名、文案、版式、
   取数口径一律不得改动），禁止凭规格重新设计任何区块或控件。
3. 数据接入点已在源码注释中标明：实时指标/技能连接器目录/空间详情由
   `server/src/privileged.ts` 在安装者自己的主机上读取；全景快照由
   安装者自己的 Muse 在用户点「刷新全景」时盘点并经 `saveSnapshot`
   回写。不要写入作者的任何数据；`seed/example-snapshot.json` 只是
   入参形状示例（参考项目两条公开条目可保留）。
4. 依赖以 `package.json` 为准（`@hatch/space-sdk` 由 Muse 运行时
   脚手架提供；`lucide-react` 0.469.0）。`space.json` 的 slug 可按
   安装者环境调整，其余字段照抄。
5. 对照 `assets/screenshots/` 九张示意图与 `CONTRACT.md` 逐页验收。

## 文件结构（与实机一致）

- `client/index.html`：入口（zh-CN、viewport 允许缩放、深浅色声明）
- `client/src/App.tsx`：面板全部界面（约 4900 行：粘性玻璃顶栏、一行
  摘要、四张指标卡常驻、七个分区、资源页、表单/详情/删除/更新弹窗）
- `client/src/theme.css`：天青色 + 薄雾蓝令牌、玻璃拟态、深色模式、
  触摸目标与移动端规则（数值见 `design/tokens.json`）
- `client/src/Widget.tsx` + `client/src/widget-kit/`：小组件（独立入口，
  与面板共用动作与计数口径）
- `client/src/api.ts` / `main.tsx` / `spaceTarget.ts` / `globals.d.ts`
- `client/build.mjs`、`client/tsconfig.json`、`tsconfig.base.json`、
  `bunfig.toml`、`package.json`、`space.json`
- `server/src/actions.ts`：26 个后端动作（指标、目录、空间、快照、
  条目管理、自动化状态机、手动检查更新与升级确认）
- `server/src/privileged.ts`：特权读取层（主机指标、技能/连接器目录、
  空间详情；只读聚合计数与标题描述，永不读凭据）
- `server/src/schema.ts`：数据表（条目、置顶、隐藏、覆盖、自动化、
  开关同步、元信息）
- `drizzle/`：四次迁移 SQL 与 journal
- `seed/example-snapshot.json`：脱敏示例种子（入参形状演示）
- `CONTRACT.md`：数据契约（快照格式、计数口径、状态枚举、状态机）

## 脱敏说明

本目录不含任何真实用户数据、账号、凭据或出口 IP；示例数值均为占位并
明确标注「示例」。更新源为公开模板仓库 LingJunAI/muse_manage（只读
VERSION 与 CHANGELOG，不发送任何用户数据）。
