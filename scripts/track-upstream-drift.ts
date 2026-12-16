interface Baseline {
  id: string;
  repository: string;
  branch: string;
  auditedBranchCommit: string;
  pinnedTag: string;
  pinnedTagCommit: string;
}
interface Observation {
  id: string;
  branchCommit?: string;
  tagCommit?: string;
}
interface Issue {
  number: number;
  user: { login: string };
  body: string | null;
  state: string;
  pull_request?: unknown;
}
type Api = (route: string, data?: Record<string, string>) => Promise<unknown>;
const start = '<!-- repoctopus:upstream-alignment -->';
const end = '<!-- /repoctopus:upstream-alignment -->';
const title = '上游对齐待审查 · DSH / Comet / OpenSpec';

async function findTracker(api: Api) {
  const matches: Issue[] = [];
  for (let page = 1; ; page++) {
    const issues = (await api(
      'issues?state=all&sort=created&direction=asc&per_page=100&page=' + page,
    )) as Issue[];
    if (!Array.isArray(issues)) throw new Error('Invalid issue list');
    for (const issue of issues) {
      if (
        !issue.pull_request &&
        issue.user?.login === 'github-actions[bot]' &&
        issue.body?.startsWith(start)
      ) {
        if (!issue.body.includes(end)) throw new Error('Incomplete upstream issue marker');
        matches.push(issue);
      }
    }
    if (issues.length < 100) break;
  }
  if (matches.length > 1) throw new Error('Multiple upstream trackers found');
  return matches[0];
}

export async function trackUpstream(
  manifest: Baseline[],
  observations: Observation[],
  sha: string,
  api: Api,
) {
  if (
    !sha ||
    ['dsh', 'comet', 'openspec'].some((id) => !manifest.some((entry) => entry.id === id)) ||
    manifest.length !== observations.length
  )
    throw new Error('Incomplete upstream check');
  const lines: string[] = [];
  let broken = false;
  for (const entry of manifest) {
    const row = observations.find((item) => item.id === entry.id);
    if (!row) throw new Error('Missing observation for ' + entry.id);
    const repo = entry.repository.replace(/\.git$/u, '');
    const base = entry.auditedBranchCommit;
    if (!row.branchCommit) {
      broken = true;
      lines.push(`- ${entry.id} 分支 \`${entry.branch}\` 缺失，上次审计 \`${base}\`。`);
    } else if (row.branchCommit !== base) {
      lines.push(
        `- [${entry.id} · ${entry.branch} 差异](${repo}/compare/${base}...${row.branchCommit}) · \`${base}\` → \`${row.branchCommit}\``,
      );
    }
    if (row.tagCommit !== entry.pinnedTagCommit) {
      broken = true;
      lines.push(
        `- ${entry.id} 固定标签 \`${entry.pinnedTag}\` 异常，预期 \`${entry.pinnedTagCommit}\`，实际 \`${row.tagCommit || '缺失'}\`。`,
      );
    }
  }
  const issue = await findTracker(api);
  // A rerun of an older workflow must not overwrite a newer audit.
  const current = (await api('commits/main')) as { sha: string };
  if (current.sha !== sha)
    throw new Error('Stale checkout. Run upstream alignment on current main.');
  if (!lines.length) {
    if (issue?.state === 'open')
      await api('issues/' + issue.number, { state: 'closed', state_reason: 'completed' });
    return 'current';
  }
  const section = [
    start,
    '## 待核对的上游引用',
    '',
    ...lines,
    '',
    '复核许可证、登记来源、行为和测试差异。在 third_party/upstream-alignment-audit.md 记录采纳决定后再更新审计提交。固定标签异常时暂停升级，先查明来源。',
    '',
    '全部上游检查通过后自动关闭。请在评论区记录进度。',
    end,
  ].join('\n');
  if (!issue) await api('issues', { title, body: section });
  else {
    const old = issue.body!;
    const body = section + old.slice(old.indexOf(end) + end.length);
    if (old !== body || issue.state !== 'open')
      await api('issues/' + issue.number, { title, body, state: 'open' });
  }
  return broken ? 'error' : 'review';
}

export async function githubApi(route: string, data?: Record<string, string>): Promise<unknown> {
  const { GITHUB_REPOSITORY, GH_TOKEN } = process.env;
  if (!GITHUB_REPOSITORY || !GH_TOKEN) throw new Error('Missing GitHub Actions context');
  const response = await fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY}/${route}`, {
    method: data ? (route === 'issues' ? 'POST' : 'PATCH') : 'GET',
    headers: { authorization: 'Bearer ' + GH_TOKEN, 'content-type': 'application/json' },
    ...(data ? { body: JSON.stringify(data) } : {}),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`Upstream tracking ${route} returned HTTP ${response.status}`);
  return response.json();
}
