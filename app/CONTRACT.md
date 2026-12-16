# 数据契约（1.0.0，实机源码为准）

本文件描述作者实机面板的数据契约。`app/` 是实机源码脱敏移植，
安装方逐字复制全部文件即可；契约的权威定义在源码本身
（`server/src/actions.ts` 的 zod schema 与 `server/src/schema.ts` 表结构），
本文件是便于核对的说明，不得据此另写实现。

## 1. 数据通道（三个，缺一不可）

- **实时指标** `getServerStatus` → `privileged.getServerMetrics`：
  在安装者主机上读 `/proc/meminfo`（含 Balloon、AnonPages）、负载、
  运行时长、CPU 型号/核数、磁盘（statfs 主目录优先）、工作区/空间目录
  占用与文件数、自定义技能/连接器计数。客户端每 10 秒轮询，标
  「实时采样 HH:MM:SS（每 10 秒）」。读不到时返回 `available=false`
  与真实错误信息，界面显示说明，永不编造数字。
- **能力目录** `getCatalog` → `privileged.getCapabilityCatalog`：
  逐项读内置技能/连接器目录与自定义目录的标题、描述、分组
  （只读 `skill.yaml`/`connector.yaml`，永不读 `manifest.yaml` 等
  凭据文件）。自定义排在前面，状态「自定义」/「目录可用」；快照中
  已验证的「已连接」条目按标题叠加。
- **空间详情** `getSpaces` → `privileged.getSpacesDetail`：
  逐个读空间目录的 `space.json`（名称、描述、runtime、targets）、
  创建/更新时间、目录占用与文件数、数据库大小。实时读取可用时
  替代快照里的空间条目。
- **全景快照** `getDashboard` / `saveSnapshot` / `refreshDashboard`：
  项目（助手跟踪项）、目标（用户目标）、任务、记忆条目、文件条目、
  已连接服务、全部自动化、最近活动、参考项目，由安装者自己的 Muse
  在用户点「刷新全景」时逐项盘点回写（盘点指令在源码 `REFRESH_MESSAGE`，
  含 measured 磁盘/工作区实测要求）。快照时间标「全景快照更新于 …」，
  与实时采样分开。手动条目、置顶、面板移除（隐藏）、面板侧编辑
  （覆盖）在刷新后保留。

## 2. 快照条目格式（itemInput）

字段：`itemKey`（稳定唯一键，如 `automation:<id>`、
`automation:builtin:<id>`、`automation:system:<id>`、`memory:<来源>`）、
`category`（space/project/goal/task/memory/file/skill/connector/
automation/activity/reference）、`title`、`subtitle`、`detail`、
`status`（中文状态文案，如 进行中/已启用/已停用/已连接/已完成/为空）、
`source`、`link`（仅真实 URL）、`updatedLabel`（人话时间，不解析）、
`progress`（0-100 或 null，仅真实进度）、`dateLabel`（人话日期）。
空占位条目 status 必须为「为空」且 itemKey 用 `summary:` 前缀，
计数一律排除。`saveSnapshot` 入参形状示例见 `seed/example-snapshot.json`。

参考项目种子为两条公开条目：muse-hub
（https://github.com/Atlas-Agents-Hub/muse-hub ）与 Forsion
（https://github.com/Changan-Su/Forsion ），总览「参考项目」区块展示，
刷新时保留，不要增删成其他条目。

## 3. 计数口径（写死）

- 顶部一行摘要由客户端按分类计数现算：助手跟踪项、用户目标、任务、
  文件条目、记忆条目、我的自动化/内置/系统（共 N）、已连接服务；
  文件/记忆是**条目口径**并标注，跟踪项与用户目标分开。
- 自动化标题计数只算「我的自动化」（面板创建 + 用户任务），
  内置/系统在副行拆分，总数可核对。系统汇总占位不算一个自动化。
- 状态筛选 chips 计数为当前分区口径（文本搜索时为全局），
  点选只过滤当前分区；资源页状态分布点选跳「全部」并带筛选。
- 类型分布环形图与状态堆叠条在**资源页**，排除能力目录条目
  （单独标注），隐藏条目不计入。

## 4. 内存与磁盘口径（关键）

- 有效内存 = 名义总内存 − Balloon 预留（宿主预留，不算应用占用）；
  占用 = 有效内存 − 可用内存，百分比以有效内存为分母；界面同时列
  名义总量、Balloon 预留、有效内存、可用、应用匿名内存与构成条。
  小组件用同一口径。
- 磁盘已用按 df 口径（总量 − 空闲），可用单独列；标注实际读取路径。
  面板进程读到的配额卷（free == total）标「面板可见卷配额」，
  不得冒充主目录卷；快照 measured 实测值标「快照实测」并优先展示。
- 工作区占用为表观大小（文件大小之和，非 du 块占用），标注统计范围
  （可读部分/部分统计/整个工作区随快照），空间目录单独统计。
- CPU 标「1 分钟负载（非利用率）」，禁止用负载推算每核百分比。

## 5. 后端动作（26 个，名称与语义不得改）

| 动作 | 语义 |
|---|---|
| `getServerStatus` | 实时主机/工作区指标（特权读取，失败如实返回） |
| `getCatalog` | 技能/连接器目录逐项（标题+描述，无凭据） |
| `getSpaces` | 空间详情逐项实时读取 |
| `getDashboard` | 快照条目（去隐藏、应用覆盖）+ 面板自动化 + 开关同步 + 摘要/实测/刷新状态 |
| `saveSnapshot` | 整体替换自动盘点条目，保留手动/置顶/隐藏/覆盖；可带 measured |
| `refreshDashboard` | 启动盘点任务（spawnTask → saveSnapshot 回写） |
| `addItem` / `updateItem` / `deleteItem` | 手动条目增/改/真删 |
| `hideItem` / `restoreHidden` | 面板侧移除（墓碑，刷新不复活）/ 恢复全部 |
| `overrideItem` | 面板侧编辑自动盘点条目（只改展示） |
| `forgetMemory` | 同时删除真实记忆（spawnTask 落实，面板行立即移除） |
| `togglePin` | 置顶/取消置顶，刷新保留 |
| `createAutomation` / `updateAutomation` / `deleteAutomation` | 面板自动化增/改/删，先标待生效/同步中/删除中 |
| `confirmAutomation` | Muse 落实真实定时任务后回写确认（cronId、下次运行） |
| `setAutomationEnabled` / `confirmAutomationToggle` | 快照用户自动化启停同步与确认 |
| `getUpdateStatus` / `checkForUpdate` / `confirmUpdateCheck` | 手动检查更新（直连失败走 Muse 代查回写） |
| `ignoreUpdateVersion` | 忽略此版本（更高版本仍提示） |
| `startUpdate` / `confirmUpdate` | 立即更新触发与确认回写（失败保留旧版+原因） |

## 6. 状态机

自动化（面板创建）：
```
create/update/delete ─► pending / syncing / deleting（界面：待生效/同步中/删除中）
   └─ Muse 落实真实定时任务 ─► confirmAutomation ok=true ─► active（已启用/已停用）
   └─ 失败 ─► failed（显示原因，可重试；删除可仅删面板记录）
```
快照用户自动化开关：`setAutomationEnabled` ─► pending（同步中）
─► `confirmAutomationToggle` ─► confirmed 覆盖快照状态，
快照报同一状态后自动清除。内置/系统自动化只读：禁用开关 + 锁标 +
「系统托管·只读」，服务端同样拒绝启停。

更新（仅手动，无每日任务、无打开自动检查、无自动升级开关）：
```
点「检查更新」─► 读仓库 VERSION+CHANGELOG（只读公开仓库，不发送用户数据）
   ├─ 无新版：已是最新，记上次检查时间
   ├─ 有新版：徽标+横幅提示，可看日志，可忽略此版本
   └─ 直连失败：spawnTask 代查，confirmUpdateCheck 回写
点「立即更新」─► startUpdate 记录旧版，state=upgrading
   ─► 用户的 Muse 拉取仓库增量改造、保留数据 ─► confirmUpdate ok=true 改版本号
   └─ 无法直接改造（如后台会话）─► confirmUpdate ok=false，保留旧版与提示，
      message 写明原因并指引回主聊天发送更新指令，不得只挂失败横幅
```

## 7. 版式与交互（与实机一致，验收对照九张示意图）

- 粘性玻璃顶栏：标题「我的资源」+ 版本徽标 + 快照时间 + 「刷新全景」
  +「添加」；第二行七个标签（总览/资源/空间与项目/记忆与文件/
  能力中心/自动化/全部，手机短标签 空间/记忆/能力/自动，**无计数徽标**）
  + 搜索框。按钮文案固定「刷新全景」，不得改名。
- 顶栏下：一行摘要（手机换行、桌面最多两行）→ 四张指标卡
  （计算与存储/内容与项目/能力中心/自动化）**常驻所有分区**。
- 总览：最近活动（category=activity 时间线，最多 6 条）|
  需要关注（置顶 + 进行中的项目/目标/任务 + 停用/待生效/同步失败的
  非系统自动化，去重最多 6 条）双栏 → 分区速览 4 卡 → 参考项目。
  总览不直接堆条目列表。
- 资源页整页：四环形仪表（内存/磁盘/CPU 负载/交换区）、内存与磁盘
  构成条（含 Balloon 段）、统计磁贴、主机信息、类型分布环形图、
  状态堆叠条（可点选筛选）、口径说明。
- 其他分区按类别分节（SectionHeading + 计数 + 添加入口），条目为
  紧凑横行卡（图标、标题、副标题、状态、进度/日期、置顶与快捷操作）；
  桌面双列。搜索跨全部条目（不受当前标签限制），状态 chips 只在
  列表页/搜索时出现。
- 分页为「显示更多」增量：技能/连接器每批 40 条，其他每批 60 条，
  搜索结果每批 60 条；另有「全部显示」。
- 自动化页：我的自动化（面板+用户合并）/ 内置自动化（非用户创建）/
  系统自动化分节；系统 feed-pulse-* 合并为「Feed 每小时更新（N 个）」
  可展开组；下次运行时间来自确认回写或标注为面板估算。
- 弹窗：详情、条目表单（类型图标单选 + 状态预设 chips）、自动化表单
  （名称/执行内容/每天·每周·每隔/时间/启用开关）、删除确认（记忆
  二选一：仅从面板移除 / 同时删除真实记忆）、更新弹窗（三张信息卡
  当前版本/仓库最新/上次检查 + 更新日志 + 检查更新/立即更新/忽略）。
  Escape 关闭，手机底部抽屉式、max-h 92dvh。
- 小组件独立入口（`Widget.tsx`）：有效内存环形进度 + 空间/任务/
  自动化/记忆计数条，或置顶/动态列表；无按钮。
- 主题：天青色 + 薄雾蓝（`theme.css` 令牌，含深色模式），字体
  PingFang SC / Microsoft YaHei，标题 Noto Serif SC；玻璃拟态、
  柔和阴影、KPI 悬停倾斜仅限精确指针、按压反馈、尊重减少动态。
- 手机端：顶栏压缩、标签一行七格、指标卡 ≤560px 单列、触摸目标
  44px、输入框 16px 防 iOS 放大、长文本换行不截断、安全区、
  允许双指缩放（无 user-scalable=no）、无横向溢出。

## 8. 隐私

不展示、不记录密码、Token、密钥、出口 IP 或任何凭据；连接器只写
名称与连接状态。读不到的数据显示真实错误或「暂无数据」，不编造。
