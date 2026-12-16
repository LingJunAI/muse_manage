# 灵均AI · Muse 全景管理面板

把你的 Muse 资源集中到一个空间里查看和管理：服务器状态与运行内存、CPU、磁盘、工作区占用、空间、项目、目标、任务、记忆、文件、技能、连接器和自动化，全部逐项展示。

## 界面预览

### 总览

![总览](assets/screenshots/overview.svg)

### 资源

![资源](assets/screenshots/resources.svg)

### 空间与项目

![空间与项目](assets/screenshots/spaces.svg)

### 记忆与文件

![记忆与文件](assets/screenshots/memory.svg)

### 能力中心

![能力中心](assets/screenshots/capability.svg)

### 自动化

![自动化](assets/screenshots/automation.svg)

### 全部

![全部](assets/screenshots/all.svg)

### 更新弹窗

![更新弹窗](assets/screenshots/update-dialog.svg)

### 手机端

![手机端](assets/screenshots/mobile.svg)

## 一句话安装（推荐）

把下面这句话发给你的 Muse，它会拉取本仓库并在你的环境里生成属于你自己的面板：

```text
请拉取这个仓库 https://github.com/LingJunAI/muse_manage ，按 README 和 INSTALL.md 的说明，在我的 Muse 里安装「Muse 全景管理面板」空间，读取我自己的资源数据，不要使用仓库作者的任何数据。
```

## 直接下载

- 仓库主页：https://github.com/LingJunAI/muse_manage
- 直接下载 ZIP 包：https://github.com/LingJunAI/muse_manage/archive/refs/heads/main.zip

下载解压后，对你的 Muse 说：「按这个文件夹里的 INSTALL.md 安装全景管理面板。」

## 功能（0.8.0）

- **参考项目**：总览与全部含 GitHub 参考项目种子条目（muse-hub、Forsion、FlowBoard、ClawBoard）
- **逐项展示**：全部内置技能与连接器目录逐个列出（名称+描述），可搜索、筛选、分页；空间、项目、目标、任务、记忆、文件、自动化同样逐项展示，不只有汇总数字
- **记忆管理**：记忆条目可快速置顶、编辑、删除，删除时区分「仅从面板移除」与「同时删除真实记忆」
- **空间与项目**：空间显示类型、创建时间、最近更新与占用；项目、目标、任务可添加、编辑、删除、标记完成，带进度与日期
- **自动化创建系统**：新建自动化（名称、执行内容、每天/每周/每隔频率、时间、启用开关），先标「待生效」，由 Muse 落实为真实定时任务并回写确认后才变已启用；可编辑、启停、删除，看下次运行时间
- **自动化分类**：我的自动化 / 内置 / 系统分开统计，系统任务（如 Feed 每小时更新）合并成组可展开明细；系统托管项标「只读」，不放假开关
- **布局**：两行顶部（标题/版本/快照时间/刷新/添加 + 两行摘要），四张关键指标卡，粘性工具栏（标签+搜索），总览「最近活动 | 需要关注」双栏加一行分区速览，其他分区逐项列表
- **视觉**：天青色 + 薄雾蓝玻璃拟态、多层柔和阴影、克制的 3D 浮起/倾斜/按压反馈
- **手动检查更新**：不建任何定时任务、不自动检查；点版本徽标打开更新弹窗，手动「检查更新」对比本仓库最新版本，有新版提示并可看更新日志、忽略此版本；点「立即更新」由你自己的 Muse 拉取新版规格增量升级、保留你的数据并回写确认
- **手机端适配**：导航单行横向滑动压缩顶部，触摸目标 44px，输入框 16px 防 iOS 聚焦放大，560px 以下指标卡改单列，安全区适配，允许双指缩放
- **数据口径**：内存按扣除宿主 Balloon 预留后的有效内存计算；磁盘区分面板可见卷配额与主目录卷实测值；计数标注条目口径，不把占位或汇总误计

## 它包含什么

- `INSTALL.md`：给接收方 Muse 的安装步骤
- `SPEC.md`：面板完整功能与 UI 规格
- `PROMPT.txt`：可直接复制的一句话安装指令
- `skill/muse-panorama-panel/SKILL.md`：可复用的技能说明，装到自定义技能目录后可随时重建或维护面板
- `app/`：全栈通用源码（脱敏）——`src/` 前端全部组件、`server/` 后端动作/schema/dataAdapter、`CONTRACT.md` 数据契约；逐字复制，只实现 dataAdapter 换数据
- `design/tokens.json`：精确设计令牌（色值、渐变、圆角、间距、字号行高、阴影、3D 参数）
- `assets/screenshots/`：总览、资源、空间与项目、记忆与文件、能力中心、自动化、全部、更新弹窗、手机端九张界面示意图（SVG）
- `VERSION` / `CHANGELOG.md`：版本号与更新日志

## 重要说明

- 面板读取的是安装者自己的 Muse 环境数据，仓库里不包含作者的任何私人数据。
- 面板不展示密码、Token、密钥或出口 IP。
- 这是交互应用空间，只能在各自的 Muse 环境中使用，不能发布为公开链接。

## 自动版本

当前版本见 `VERSION` 文件。自动版本工作流 `.github/workflows/auto-version.yml` 需仓库所有者在 GitHub 网页端手动添加（GitHub 不允许应用代写工作流文件）；添加后每次推送到 main 会自动递增版本号并打标签：默认补丁 +1，提交信息包含 `[minor]` 时次版本 +1，包含 `[major]` 时主版本 +1。详见 `CHANGELOG.md`。

## 品牌

由「灵均AI」发布。
