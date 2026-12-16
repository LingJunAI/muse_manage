# 全栈通用源码（app/）

这是「Muse 全景管理面板」的**全栈通用源码**，0.4.0 起提供前端参考，0.5.0 起前后端补全。

## 为什么提供源码

只有文字规格时，每个 Muse 实现出的配色深浅、间距、卡片长相都会有偏差。
0.5.0 起前端组件、后端动作、数据契约全部写全，配合 `design/tokens.json`
精确令牌与 `assets/screenshots/` 示意图，安装方逐字复制本目录、
只实现 `server/dataAdapter.ts` 并填入自己的数据，成品与原版一模一样、只换数据。

空间仍须在各自 Muse 环境里生成并绑定安装者自己的数据，
所以唯一需要安装方动手的就是 dataAdapter 这一层。

## 安装方 Muse 怎么做

1. 先读仓库根目录 `INSTALL.md`（严格安装协议）、`CONTRACT.md` 与 `SPEC.md`。
2. 逐字复制本目录全部文件，结构、命名、类名、文案、数值一律不得改动；
   禁止凭规格重新设计表单、分页、后端读取或样式。
3. 只实现 `server/dataAdapter.ts` 的 `DataAdapter`，把示例数据换成
   当前用户自己的数据通道；其余代码照抄。
4. 对照 `assets/screenshots/` 三张示意图与文件清单逐项验收。
5. 数据口径不得改：Balloon 内存、磁盘配额/实测区分、计数条目口径、
   自动化分类与只读、待生效、手动检查更新，详见 SPEC.md。

## 文件结构

- `src/types.ts`：数据模型（指标、条目、自动化、更新状态）
- `src/tokens.css`：与 `design/tokens.json` 一致的 CSS 变量
- `src/styles.css`：玻璃拟态、两行顶部、粘性工具栏、指标卡、总览双栏/分区速览、列表、弹窗、开关、3D hover、断行与移动端
- `src/App.tsx`：主组件（两行顶部、四卡、粘性工具栏、逐项列表、筛选、自动化分类、更新弹窗）
- `src/components/OverviewPanels.tsx`：总览最近活动 | 需要关注双栏与分区速览
- `src/components/`：分页、空状态、条目/自动化表单、详情弹窗、删除确认
- `src/mockData.ts`：脱敏示例数据（占位值，非真实用户数据）
- `src/updateCheck.ts`：版本比较、检查更新、忽略版本、升级指令
- `server/schema.ts`：全部动作入参/出参契约与校验
- `server/dataAdapter.ts`：数据接入接口，安装方唯一允许改动处
- `server/actions.ts`：全部后端动作参考实现（指标、目录、快照、条目、自动化、更新）
- `CONTRACT.md`：数据契约（快照格式、计数口径、状态枚举、状态机）

## 脱敏说明

本目录不含任何真实用户数据、账号、凭据或出口 IP；示例数值均为占位。
