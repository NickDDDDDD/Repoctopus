import { dimensions, phases } from './timing.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { save, groups } from './metrics.mjs';
const esc = (x) =>
  String(x ?? '—')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
function timingTable(rows, baseline) {
  const headers = [
    '阶段',
    '总耗时',
    'CLI',
    '内部 Git',
    '内部 OpenSpec',
    '内部并集',
    '外部 Git',
    'Node 检查',
    '间隔',
    'Git 次数',
    'OpenSpec 次数',
  ];
  return rows
    .map((row, index) => {
      if (!row.timing) return '';
      const body = row.timing.map((step, i) => {
        const before = baseline?.rows[index].timing?.[i];
        const cells = dimensions.map(
          (k) => '<td>' + (baseline ? esc(before?.[k]) + ' → ' : '') + esc(step[k]) + '</td>',
        );
        return '<tr><th>' + esc(step.phase) + '</th>' + cells.join('') + '</tr>';
      });
      return (
        '<h2>' +
        esc(row.id) +
        ' · 阶段中位数（ms）</h2><article><table><thead><tr>' +
        headers.map((h) => '<th>' + h + '</th>').join('') +
        '</tr></thead><tbody>' +
        body.join('') +
        '</tbody></table></article>'
      );
    })
    .join('');
}
function operationTables(r) {
  const versions = [
    ['基线', r.baseline],
    ['改造前', r.previous],
    ['本次', r],
  ].filter(([, v]) => v);
  const tables = r.rows.map((row, i) => {
    const records = versions.map(([, v]) => v.rows[i].operations);
    const key = (x) => [x.phase, x.tool, x.command].join('/');
    const labels = new Map(records.flatMap((items) => (items ?? []).map((x) => [key(x), x])));
    if (!labels.size) return '<p>' + esc(row.id) + ' · 命令用途未采集</p>';
    const headers = [
      '阶段',
      '工具',
      '命令分类',
      '用途',
      ...versions.map(([label]) => label + ' 次数 / 累计 ms'),
    ];
    const rows = [...labels.values()].sort(
      (a, b) =>
        phases.indexOf(a.phase) - phases.indexOf(b.phase) ||
        a.tool.localeCompare(b.tool) ||
        a.command.localeCompare(b.command),
    );
    const body = rows
      .map((op) => {
        const cells = records.map((items) => {
          if (!items) return '未采集';
          const item = items.find((x) => key(x) === key(op));
          return item ? item.count + ' / ' + item.ms : '0 / 0';
        });
        return (
          '<tr>' +
          [op.phase, op.tool, op.command, op.purpose, ...cells]
            .map((x) => '<td>' + esc(x) + '</td>')
            .join('') +
          '</tr>'
        );
      })
      .join('');
    return (
      '<details open><summary>' +
      esc(row.id) +
      '</summary><article><table><thead><tr>' +
      headers.map((x) => '<th>' + esc(x) + '</th>').join('') +
      '</tr></thead><tbody>' +
      body +
      '</tbody></table></article></details>'
    );
  });
  return (
    '<h2>Git 与 OpenSpec 命令用途</h2><p>按阶段统计直接调用，排除接入和归档重放。每格为成功样本的次数中位数 / 累计耗时中位数（毫秒）。同类命令并行时会重复计时，实际等待请看阶段表的内部并集。other 为未分类操作。</p>' +
    tables.join('')
  );
}

function groupTables(r) {
  const versions = [
    ['基线', r.baseline],
    ['改造前', r.previous],
    ['本次', r],
  ].filter(([, v]) => v);
  return groups
    .map(([title, keys]) => {
      const headers = ['任务', '版本', '通过', ...Object.values(keys)];
      const body = r.rows
        .flatMap((_, i) =>
          versions.map(([label, v]) => {
            const row = v.rows[i];
            return (
              '<tr>' +
              [
                row.id,
                label,
                row.passed + '/' + row.n,
                ...Object.keys(keys).map((k) => row.metrics[k]),
              ]
                .map((x) => '<td>' + esc(x) + '</td>')
                .join('') +
              '</tr>'
            );
          }),
        )
        .join('');
      return (
        '<h2>' +
        title +
        '</h2><article><table><thead><tr>' +
        headers.map((x) => '<th>' + x + '</th>').join('') +
        '</tr></thead><tbody>' +
        body +
        '</tbody></table></article>'
      );
    })
    .join('');
}
export function report(dir, r) {
  save(path.join(dir, 'report.json'), r);
  const keys = [
    'wallMs',
    'cli',
    'diagnostics',
    'decisions',
    'retries',
    'git',
    'openspec',
    'archiveGit',
    'archiveOpenSpec',
    'estimatedCost',
    'tokens',
    'cached',
    'lines',
  ];
  const header = [
    '任务',
    '来源',
    '通过',
    'Pass@k',
    'Pass^k',
    '耗时 ms',
    'CLI',
    '诊断',
    '审批',
    '失败调用',
    'Git',
    'OpenSpec',
    '归档 Git',
    '归档 OpenSpec',
    '估算 USD',
    'Token',
    '缓存输入',
    '改动行',
  ];
  if (r.comparison) header.push('对照结论', '差值（本次 − 基线）');
  const rows = r.rows.map((row, i) => {
    const cells = [
      row.id,
      row.kind,
      row.passed + '/' + row.n,
      row.passAtK.toFixed(2),
      row.passAll.toFixed(2),
      ...keys.map((k) => row.metrics[k]),
    ];
    const change = r.comparison?.[i];
    if (change)
      cells.push(
        change.verdict + ' (' + change.before + ' → ' + change.after + ')',
        Object.entries(change.deltas)
          .map(([k, v]) => k + ' ' + (v > 0 ? '+' : '') + v)
          .join(' · '),
      );
    return (
      '<tr class="' +
      (row.n === row.passed ? 'ok' : 'bad') +
      '">' +
      cells.map((x) => '<td>' + esc(x) + '</td>').join('') +
      '</tr>'
    );
  });
  const fails = r.samples
    .filter((x) => !x.passed)
    .map((x) =>
      esc(
        x.id +
          ' / ' +
          x.stage +
          ' / ' +
          Object.keys(x.grade)
            .filter((k) => !x.grade[k])
            .join(', '),
      ),
    );
  const title = esc(r.plan.candidate.name);
  const comparisons = (r.comparison ?? [])
    .map((c, i) => {
      const old = r.baseline.rows[i],
        now = r.rows[i];
      const bars = Object.keys(c.deltas).map((k) => {
        const a = old.metrics[k],
          b = now.metrics[k],
          max = Math.max(a, b, 1);
        return (
          '<div class="bar"><strong>' +
          esc(k) +
          '</strong><span>' +
          a +
          ' → ' +
          b +
          '</span><i style="width:' +
          (100 * a) / max +
          '%"></i><i style="width:' +
          (100 * b) / max +
          '%"></i></div>'
        );
      });
      return (
        '<section><h2>' +
        esc(c.id) +
        ' · ' +
        esc(c.verdict) +
        '</h2><div class="bars">' +
        bars.join('') +
        '</div></section>'
      );
    })
    .join('');
  const detailed = r.samples
    .map((s) => {
      const lines = (s.metrics.stages ?? [])
        .map(
          (t, i) =>
            '<tr><td>' +
            (i + 1) +
            ' · ' +
            esc(t.command) +
            '</td><td>' +
            esc(t.git) +
            '</td><td>' +
            esc(t.openspec) +
            '</td></tr>',
        )
        .join('');
      return (
        '<details><summary>' +
        esc(s.leaf) +
        ' · ' +
        esc(s.status ?? s.stage) +
        ' · ' +
        esc(s.metrics.wallMs) +
        ' ms' +
        ' · 观测到的 Token ' +
        esc(s.metrics.observedTokens) +
        '</summary><p>' +
        Object.entries(s.grade)
          .map(([k, v]) => esc(k) + ' ' + (v ? '✓' : '×'))
          .join('　') +
        (s.metrics.responseStages?.length
          ? '</p><article><table><tr><th>工作流响应序号</th><th>响应 B</th><th>Skill B</th><th>模板 B</th></tr>' +
            s.metrics.responseStages
              .map(
                (row, i) =>
                  '<tr><td>' +
                  (i + 1) +
                  '</td><td>' +
                  esc(row.responseBytes) +
                  '</td><td>' +
                  esc(row.skillBytes) +
                  '</td><td>' +
                  esc(row.templateBytes) +
                  '</td></tr>',
              )
              .join('') +
            '</table></article><p>'
          : '') +
        '</p><article><table><tr><th>完整驱动顺序（含初始化与重试）</th><th>Git</th><th>OpenSpec</th></tr>' +
        lines +
        '</table></article></details>'
      );
    })
    .join('');
  fs.writeFileSync(
    path.join(dir, 'report.html'),
    `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>工作流质量 · ${title}</title>
 <style>body{margin:4vw;font:15px/1.65 system-ui;color:#193342;background:#f5f8fa}article{overflow:auto;border:1px solid #d5e0e6;border-radius:12px}table{background:white;border-collapse:collapse;white-space:nowrap;font-variant-numeric:tabular-nums;width:100%}td,th{padding:12px;text-align:right;border-bottom:1px solid #dde6ea}td:first-child,th:first-child{text-align:left;font-weight:650;position:sticky;left:0;background:#edf4f5}th{color:#496478}.ok td:nth-child(3){color:#007656}.bad,aside{color:#a03321}small{overflow-wrap:anywhere}b{color:#007656}.bars{display:grid;grid-template-columns:repeat(auto-fit,minmax(185px,1fr));gap:14px}.bar,details{background:#fff;padding:16px;border-radius:10px;margin:10px 0}.bar span{float:right}.bar i{display:block;height:7px;border-radius:3px;background:#89a0b7;margin-top:7px}.bar i+i{background:#007656}summary{cursor:pointer}section{margin:30px 0}</style>
 <b>REPOCTOPUS / 工作流质量</b><h1>${title} · ${r.samples.filter((s) => s.passed).length} / ${r.samples.length} 通过</h1>
 <p>${r.baseline ? '基线 ' + esc(r.baseline.name) + ' · ' + esc(r.baseline.digest) : '单版本观察'} · k = ${r.plan.count} · ${esc(r.plan.model ?? '脚本')} · ${esc(r.plan.environment.node)}</p>
 ${comparisons}<article><table><thead><tr>${header.map((x) => '<th>' + x + '</th>').join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></article>
 <aside>${fails.join('<br>')}</aside><p>每项取成功样本中位数。破折号表示未测。新流程统计启动至首次本地归档的 CLI 及直接子进程。失败调用包括预期的拒绝。模型受控交互和脚本分开，夹具 Token 不计入用量。</p>
 <p>Pass@k 表示至少成功一次，Pass^k 表示全部成功。耗时和 Token 使用 10% 变化阈值。少量样本仅供定位问题，不能证明因果。</p>
 ${r.previous ? '<p>改造前 ' + esc(r.previous.name) + ' · ' + esc(r.previous.digest) + '</p>' : ''}
 ${groupTables(r)}
 <p>进程内余量包含模块加载、I/O 及其他开销。进程外余量包括启动和退出。模板字段含预填和重复项。写入仅计四种核心状态文件及遥测游标的原子替换。代理值不能直接折算人时。</p>
 ${timingTable(r.rows, r.baseline)}
 <p>阶段从上一条 CLI 结束计至当前 CLI 返回。内部 Git 和 OpenSpec 已包含在 CLI 耗时内，并集按重叠时段去重。各列独立取中位数，不能直接相加还原全程中位数。外部 Git 和 Node 检查由测试脚本执行。</p>
 ${operationTables(r)}
 <h2>逐样本核对</h2>${detailed}<small>${esc(r.plan.candidate.digest)} · 评估程序 ${esc(r.plan.harness)}</small></html>`,
  );
}
