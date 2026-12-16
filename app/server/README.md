# 后端参考实现（app/server/）

通用源码的一部分：**逐字复制，不得改动作名、字段名与状态机**。
安装方唯一允许改动的是 `dataAdapter.ts` 里 `DataAdapter` 的实现
（读自己的环境、落自己的存储、请自己的 Muse 执行副作用），
其余文件照抄，面板即与原版一模一样、只换数据。

## 文件

- `schema.ts`：全部动作的入参/出参类型与校验函数。前端表单校验与服务端校验必须一致。
- `dataAdapter.ts`：数据接入接口 + 占位实现。安装方只需实现这一层。
- `actions.ts`：全部动作的参考实现骨架。校验 → 调 adapter → 按契约组装/保存状态。

## 动作契约一览

| 动作 | 入参 | 出参 | 语义 |
|---|---|---|---|
| `getMetrics` | 无 | `{ metrics }` | 实时指标（10 秒采样）。内存含 Balloon，磁盘区分配额/实测，负载非利用率 |
| `getCatalog` | 无 | `{ skills, connectors, customSkills, customConnectors }` | 技能/连接器目录逐项，含描述 |
| `getSnapshot` | 无 | `{ snapshot, update }` | 读快照并叠加置顶/隐藏/覆盖/手动条目；无存量时现场盘点 |
| `saveSnapshot` | `{ snapshot, measured?, updateCheck? }` | `{ snapshotAt }` | 每日刷新写回；不得覆盖用户操作记录 |
| `refreshDashboard` | 无 | `{ snapshot, update }` | 重新盘点 + 实测磁盘 + 检查更新 |
| `createItem` / `updateItem` | `{ draft }` / `{ id, draft }` | `{ item }` | 手动条目增改；非手动条目编辑走覆盖记录 |
| `toggleComplete` | `{ id, completed }` | `{ item }` | 标记完成/进行中 |
| `deleteItem` | `{ id, scope }` | `{ deletedId, scope }` | 记忆 `real` 才删真实记忆，`panel_only` 只隐藏 |
| `setPinned` / `hideItem` / `restoreHidden` / `overrideItem` | 见 schema | 见 schema | 置顶、隐藏、恢复、字段覆盖 |
| `createAutomation` / `updateAutomation` | `{ draft }` / `{ id, draft }` | `{ automation }` | 先标待生效，落实后回写确认 |
| `setAutomationEnabled` / `deleteAutomation` | `{ id, enabled }` / `{ id }` | `{ automation }` | 仅 `mine` 可操作，builtin/system 服务端拒绝 |
| `confirmAutomation` | `{ id, enabled, nextRunAt?, scheduleLabel? }` | `{ automation }` | 待生效 → 已启用/已停用的唯一入口 |
| `confirmUpdateCheck` | 检查结果字段 | `{ update }` | 代查更新结果回写 |
| `setAutoUpgrade` / `ignoreVersion` | `{ autoUpgrade }` / `{ version }` | `{ update }` | 自动升级开关（默认关）、忽略此版本 |
| `startUpgrade` / `confirmUpgrade` | 无 / `{ newVersion, previousVersion }` | `{ update }` | 记录旧版并触发升级；确认后才改版本号 |

失败统一返回 `{ ok: false, error: string }`，错误文案用中文、如实说明，
禁止用 0、空成功或猜测值冒充。

## 状态机（写死，见 CONTRACT.md）

- 自动化：新建/编辑/启停 → `pendingActivation=true`（界面标「待生效」）
  → Muse 落实真实定时任务 → `confirmAutomation` 回写 → `pendingActivation=false`。
- 更新：检查发现新版 → 提示（可忽略此版本）→ `startUpgrade` 标 `upgrading`
  并记录 `previousVersion` → Muse 增量改造 → `confirmUpgrade` 改版本号。
  任一步失败都保留旧版本号与错误信息，不得假装已生效/已更新。
