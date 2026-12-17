// 小组件（widget）实机源码脱敏移植 1.0.3：与面板共用同一套动作与计数口径，数据为安装者自己的。
import { useQuery } from "@tanstack/react-query";
import { widgetId } from "./spaceTarget";
import { Glance, List, Progress, WidgetFrame } from "./widget-kit";
import { api } from "./api";

export function Widget() {
  const dash = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => api.getDashboard({}),
  });
  const server = useQuery({
    queryKey: ["server-status"],
    queryFn: () => api.getServerStatus({}),
  });
  const items = dash.data?.items ?? [];
  // Same counting basis as the panel: 为空 placeholders are not resources,
  // and the 系统自动化汇总 meta row is not one running automation.
  // Panel-created automations live in their own list.
  const panelAutomations = (dash.data?.automations ?? []).filter(
    (a) => a.state !== "deleting",
  ).length;
  const count = (cats: string[]) =>
    items.filter(
      (i) =>
        cats.includes(i.category) &&
        i.status.trim() !== "为空" &&
        !(i.category === "automation" && i.itemKey.startsWith("summary:")),
    ).length + (cats.includes("automation") ? panelAutomations : 0);
  // Headline automation count is only the user's own; built-in/system
  // tasks (mostly feed-pulse) are not theirs to manage.
  const myAutomations =
    items.filter(
      (i) =>
        i.category === "automation" &&
        i.status.trim() !== "为空" &&
        !i.itemKey.startsWith("summary:") &&
        !i.itemKey.startsWith("automation:system:") &&
        !i.itemKey.startsWith("automation:builtin:") &&
        !i.subtitle.startsWith("系统任务") &&
        !i.subtitle.startsWith("内置任务") &&
        !/heartbeat|agentic-feature-tour/.test(i.itemKey),
    ).length + panelAutomations;
  const pinned = items.filter((i) => i.pinned).slice(0, 3);
  const activity = items.filter((i) => i.category === "activity").slice(0, 3);
  const rows = (pinned.length > 0 ? pinned : activity).map((i) => ({
    id: i.itemKey,
    title: i.title,
    detail: i.status || undefined,
  }));

  const metrics = server.data?.metrics ?? null;
  const memPercent = metrics
    ? (() => {
        const balloon = Math.min(
          Math.max(0, metrics.memBalloonBytes),
          Math.max(0, metrics.memTotalBytes - metrics.memAvailableBytes),
        );
        const effective = Math.max(1, metrics.memTotalBytes - balloon);
        return (Math.max(0, effective - metrics.memAvailableBytes) / effective) * 100;
      })()
    : null;

  const bars = [
    { label: "空间", value: count(["space"]) },
    { label: "任务", value: count(["task"]) },
    { label: "自动化", value: myAutomations },
    { label: "记忆", value: count(["memory"]) },
  ];

  return (
    <WidgetFrame>
      <div data-widget={widgetId ?? "default"} style={{ display: "contents" }}>
        {dash.isPending && server.isPending ? (
          <Glance label="我的资源" value="–" caption="正在读取…" />
        ) : memPercent != null ? (
          <Progress
            label="有效内存已用"
            value={Math.round(memPercent)}
            goal={100}
            unit="%"
            caption={`空间${count(["space"])}·任务${count(["task"])}·我的自动化${myAutomations}`}
            bars={bars}
          />
        ) : items.length === 0 ? (
          <Glance label="我的资源" value="0" caption="打开面板刷新全景" />
        ) : rows.length > 0 ? (
          <List title="我的资源" items={rows} empty="暂无置顶或动态" />
        ) : (
          <Glance
            label="我的资源"
            value={String(items.length)}
            caption={`空间${count(["space"])}·任务${count(["task"])}·我的自动化${myAutomations}`}
            bars={bars}
          />
        )}
      </div>
    </WidgetFrame>
  );
}
