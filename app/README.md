# 参考实现源码（app/）

这是「Muse 全景管理面板」的**参考实现**，随模板包 0.4.0 起提供。

## 为什么提供源码

只有文字规格时，每个 Muse 实现出的配色深浅、间距、卡片长相都会有偏差。
有了参考源码 + `design/tokens.json` 精确令牌 + `assets/screenshots/` 示意图，
安装方 Muse 可以照着复刻，成品与原版接近；更新时也能按源码差异增量升级。

源码不能像普通软件那样直接安装运行：空间必须在各自 Muse 环境里生成，
并绑定安装者自己的数据。所以请把本目录当作**复刻蓝本**，不是安装包。

## 安装方 Muse 怎么做

1. 先读仓库根目录 `INSTALL.md` 与 `SPEC.md`，再读本目录源码与 `design/tokens.json`。
2. 优先照 `src/App.tsx` 的结构、命名与 `src/styles.css` 的样式复刻界面；
   数值以 `design/tokens.json` 为准，不要凭感觉改色或改间距。
3. 把 `src/mockData.ts` 的示例数据替换为当前用户自己的数据读取层
   （App.tsx 中标注「数据接入点」的位置），类型定义见 `src/types.ts`。
4. 对照 `assets/screenshots/` 三张示意图验收版式。
5. 数据口径不得改：Balloon 内存、磁盘配额/实测区分、计数条目口径、
   自动化分类与只读、待生效、自动更新，详见 SPEC.md。

## 文件结构

- `src/types.ts`：数据模型（指标、条目、自动化、更新状态）
- `src/tokens.css`：与 `design/tokens.json` 一致的 CSS 变量
- `src/styles.css`：玻璃拟态、导航置顶、指标卡、列表、弹窗、开关、3D hover、断行与移动端
- `src/App.tsx`：完整参考组件（导航、四卡、逐项列表、筛选、更新弹窗、自动化分类、记忆删除确认）
- `src/mockData.ts`：脱敏示例数据（占位值，非真实用户数据）
- `src/updateCheck.ts`：版本比较、检查更新、忽略版本、升级指令

## 脱敏说明

本目录不含任何真实用户数据、账号、凭据或出口 IP；示例数值均为占位。
