/**
 * 自动更新检查（参考实现）
 * 更新源：公开模板仓库，只读 VERSION 与 CHANGELOG.md，不发送任何用户数据。
 * 检查失败静默跳过，只记录时间；升级动作由用户自己的 Muse 执行，
 * 面板只负责发现、提示、触发与回写确认，不得假装已更新。
 */
import type { UpdateState } from './types';

export const UPDATE_REPO = 'LingJunAI/muse_manage';
const RAW_BASE = `https://raw.githubusercontent.com/${UPDATE_REPO}/main`;
export const CHECK_THROTTLE_MS = 6 * 60 * 60 * 1000; // 打开面板时 6 小时节流

/** 语义版本比较：a>b 返回 1，a<b 返回 -1，相等 0。 */
export function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0) ? 1 : -1;
  }
  return 0;
}

/** 从 CHANGELOG 提取指定版本段落（## x.y.z 到下一个 ## 之前）。 */
export function extractChangelogSection(changelog: string, version: string): string | null {
  const lines = changelog.split('\n');
  const start = lines.findIndex((l) => l.trim() === `## ${version}`);
  if (start < 0) return null;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  return (end < 0 ? rest : rest.slice(0, end)).join('\n').trim() || null;
}

export function shouldCheck(state: UpdateState, now = Date.now(), force = false): boolean {
  if (force) return true;
  if (!state.lastCheckedAt) return true;
  return now - Date.parse(state.lastCheckedAt) >= CHECK_THROTTLE_MS;
}

/**
 * 检查更新。fetchImpl 可注入，便于安装方在受限环境改走
 * 「请 Muse 代查并回写」的通道（直连失败时的兜底）。
 */
export async function checkForUpdate(
  state: UpdateState,
  fetchImpl: typeof fetch = fetch,
): Promise<UpdateState> {
  const nowIso = new Date().toISOString();
  try {
    const [versionRes, changelogRes] = await Promise.all([
      fetchImpl(`${RAW_BASE}/VERSION`),
      fetchImpl(`${RAW_BASE}/CHANGELOG.md`),
    ]);
    if (!versionRes.ok) throw new Error(`VERSION ${versionRes.status}`);
    const latest = (await versionRes.text()).trim();
    const changelog = changelogRes.ok ? await changelogRes.text() : '';
    const newer = compareVersions(latest, state.currentVersion) > 0;
    const ignored = state.ignoredVersion != null && compareVersions(latest, state.ignoredVersion) <= 0;
    return {
      ...state,
      latestVersion: latest,
      hasUpdate: newer && !ignored,
      changelogExcerpt: newer ? extractChangelogSection(changelog, latest) : null,
      lastCheckedAt: nowIso,
      lastCheckOk: true,
      error: null,
    };
  } catch (err) {
    // 静默失败：只记录时间，不打扰用户
    return { ...state, lastCheckedAt: nowIso, lastCheckOk: false, error: String(err) };
  }
}

export function ignoreVersion(state: UpdateState, version: string): UpdateState {
  return { ...state, ignoredVersion: version, hasUpdate: false };
}

/**
 * 触发升级的指令文本：交给用户自己的 Muse 执行。
 * 要求保留用户数据、记录旧版本便于回滚、完成后回写确认。
 */
export function buildUpgradeInstruction(state: UpdateState): string {
  return [
    `请拉取 https://github.com/${UPDATE_REPO} 最新版（${state.latestVersion ?? 'latest'}），`,
    `按新版 SPEC.md 与 app/ 参考源码增量更新我的「Muse 全景管理面板」，`,
    `保留我的置顶、手动条目、自动化记录与隐藏/覆盖记录；`,
    `更新前记录旧版本号 ${state.currentVersion} 以便回滚，`,
    `完成后把面板版本号回写为新版并确认。不要使用仓库作者的任何数据。`,
  ].join('');
}
