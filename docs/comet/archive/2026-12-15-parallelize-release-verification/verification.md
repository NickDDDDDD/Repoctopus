---
generated_from_state_version: 14
---

# Verification

## Current result

- Result: **Archived**
- Verification status: **Checks completed; result confirmed**
- Goal cycle: 1
- Iteration: 4
- Verifier attempt: 1
- Completed: 2026-12-15T20:32:28.957Z
- Summary: 独立复核第 4 轮候选 1f0422ca，A1 至 A5 全部通过。测试清单完整，发布保留精确主线门禁，各组复用同一 CLI 并按工件与场景校验后封存。Windows 基线争用及云端实测限制已单列。

## Acceptance

| ID | Result | Source | Criterion | Reason |
| --- | --- | --- | --- | --- |
| A1 | passed | brief.md | PR、main push 和手动 CI 均从同一提交构建，8 个托管执行场景分为 3 组独立运行，其余测试默认进入仓库组。四组测试清单不重不漏，本地完整验证仍覆盖所有测试。 | 对照 0feec1d1，原七个参数化用例及跨进程恢复场景按 1、4、3 拆分，保留断言和超时。三个 CI 入口使用相同提交，npm test 的 pretest 负责构建。Runtime groups 比对本地清单 236 个文件与 233+1+1+1 完全相同且互斥，Ubuntu 完整验证实际跑完全部 8 个场景。 |
| A2 | passed | brief.md | 只有仓库检查和全部托管执行组通过，verify 才能成功。失败、取消或缺组阻止通过，发版仍要求 main 精确提交的成功 CI。 | ci.yml 中 verify 用 always() 等待 repository 与固定三组 managed 矩阵，两项结果必须均为 success。契约检查约束分组、依赖及汇总条件。发布预检按 main push 的精确 SHA 和当前尝试查找 verify，独立调用来源策略验证缺失、失败、取消、跳过及提交或分支不符均被拒绝。 |
| A3 | passed | brief.md | Prepare 只打包一次 CLI，安装与 npx、同版三仓、Build 升级和 Design 升级并行核对同一工件的 SHA-256。桌面安装器从同一提交独立构建和验收。 | release.yml 中 cli 只生成一次 tgz。Windows 四项矩阵按该工件 ID 下载，检查前后核对 SHA-256，安装及 npx 使用指定包。desktop 独立依赖 preflight，按同一提交构建、检查并验收安装器。两份工作流 actionlint 及四段 PowerShell 语法解析通过。 |
| A4 | passed | brief.md | 按工件身份和场景收集回执，完成顺序不影响结果。任一任务失败，或回执缺失、错包、历史来源冲突、桌面摘要不符时不得封存。内部工件不得用于发布。 | candidate 依赖全部验收成功。回执以 CLI 工件 ID 和场景命名，失败重跑可沿用同包的其余回执，重新打包则 ID 改变。逐份下载并按固定顺序读入，封存复核 CLI、历史来源和桌面 EXE 摘要及大小。契约反例与实包回执变异验证缺失、错序、错包、重复、失败和历史冲突被拒。发布前限定正式候选名称与成功的 Prepare 记录。 |
| A5 | passed | brief.md | 以工作流静态检查、测试清单对比、契约反例和 Windows 实包回执验证方案。记录实测耗时、失败与复测，区分本地测量和云端预估，保留可核验的包摘要。 | 核对四份当前候选 Runtime 日志及 SHA-256，40 项契约测试通过。1f0422ca 在 Ubuntu 干净检出完整验证通过，1548 项通过、14 项跳过，15 项规格通过。重打包 1591370 字节，SHA-256 e756783104dcdb168203abf1347fede42c65d91d0973c4a0625345f4a1aecf2a 与三份 Windows 实包回执一致，均为 completed。验证报告、安装文档、规格及调研按指定位置记录原型、失败和复测，单独说明云端估计条件。 |

## Checks

| Check | Command | Working directory | Status | Exit | Duration |
| --- | --- | --- | --- | ---: | ---: |
| groups | --input-type=commonjs -e const {execFileSync}=require('node:child_process'),assert=require('node:assert/strict'); function list(group) { const env = {...process.env}; delete env.REPOCTOPUS_CI_GROUP; if(group)env.REPOCTOPUS_CI_GROUP=group; return JSON.parse(execFileSync(process.execPath,['node_modules/vitest/vitest.mjs','list','--filesOnly','--json'],{env,encoding:'utf8'})).map(item=>item.file); } const all=list(), split=['repository','execution','repositories','recovery'].map(list); console.log('all',all.length,'group sizes',split.map(group=>group.length),'unique',new Set(split.flat()).size); assert.deepEqual(split.flat().sort(),all.sort());assert.equal(new Set(split.flat()).size,all.length); | . | passed | 0 | 2314 ms |
| contracts | node_modules/vitest/vitest.mjs run test/repository-ci.test.ts test/release-workflow-contract.test.ts test/release-seal-workflow.test.ts test/release-upgrade.test.ts test/release-policy.test.ts | . | passed | 0 | 6209 ms |
| candidate-proof | --input-type=module -e import fs from 'node:fs';import {execSync} from 'node:child_process';import path from 'node:path';import os from 'node:os';import {describeFile,assertWorkflowAcceptance} from './scripts/release-policy.mjs';import {upgradeCases,assertUpgradeAcceptance} from './scripts/upgrade-policy.mjs';import {packageContentDigest} from './scripts/package-content-digest.mjs'; const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rp-native-repack-'));const read=id=>JSON.parse(fs.readFileSync('verification/parallelize-release-verification/'+id+'.json','utf8')); try{ const [entry]=JSON.parse(execSync('npm pack --ignore-scripts --json --pack-destination "' + dir + '"',{encoding:'utf8',maxBuffer:16777216})); const pkg=await describeFile(dir,entry.filename);const same=read('same-version');const upgrades=upgradeCases.map(c=>read(c.id));assertWorkflowAcceptance(same,pkg);assertUpgradeAcceptance(upgrades,pkg); console.log(pkg,packageContentDigest(fs.readFileSync(path.join(dir,entry.filename))),[same,...upgrades].map(x=>[x.status,x.finalStatus,x.durationMs])); } finally {fs.rmSync(dir,{recursive:true,force:true})} | . | passed | 0 | 1554 ms |
| Ubuntu npm ci and desktop:prepare then npm run verify | --input-type=commonjs -e const {execFileSync:run}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'); const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'rp-ci-source-')),bundle=path.join(tmp,'head.bundle'); try{ const sha=run('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(); run('git',['bundle','create',bundle,'HEAD']); const linux=`set -euo pipefail dir=$(mktemp -d /tmp/rp-ubuntu-ci.XXXXXXXX) [[ "$dir" == /tmp/rp-ubuntu-ci.???????? ]] trap 'rm -rf -- "$dir"' EXIT cd "$dir" curl --retry 3 -fsSLO https://nodejs.org/dist/v24.21.0/node-v24.21.0-linux-x64.tar.xz echo "fd8e59d5a511510f6a298afb548f18c7d2b1be404d8b4a27d94fbe49f56cb2d6 node-v24.21.0-linux-x64.tar.xz" \| sha256sum -c - tar xf node-v24.21.0-linux-x64.tar.xz export PATH="$dir/node-v24.21.0-linux-x64/bin:/usr/local/bin:/usr/bin:/bin" CI=true git clone --quiet "$(wslpath -u "$1")" source cd source test "$(git rev-parse HEAD)" = "$2" git log -1 --oneline node -v npm ci version=$(node -p "require('./node_modules/electron/package.json').version") file="electron-v$version-linux-x64.zip" url="https://github.com/electron/electron/releases/download/v$version/$file" export electron_config_cache="$dir/electron-cache" cache="$electron_config_cache/$(node -p "require('./node_modules/@electron/get/dist/Cache.js').Cache.getCacheDirectory('$url')")" mkdir -p "$cache" localzip="$(wslpath -u "$3")/$file" if test -f "$localzip"; then cp "$localzip" "$cache/$file"; else curl -fsSL --retry 3 "$url" -o "$cache/$file"; fi digest=$(node -p "require('./node_modules/electron/checksums.json')['$file']") echo "$digest $cache/$file" \| sha256sum -c - npm run desktop:prepare npm run verify `; run('wsl.exe',['-d','Ubuntu-22.04','--exec','/bin/bash','-s','--',bundle,sha,'C:/Users/User/AppData/Local/Temp/rp-native-check-63820bbe'],{input:linux,stdio:['pipe','inherit','inherit']}); }finally{fs.rmSync(tmp,{recursive:true,force:true})} | . | passed | 0 | 622418 ms |

### Builder-reported evidence

These are Builder reports, not Runtime check receipts or independent verification results.

- workflow-lint: passed — actionlint 和四段 PowerShell 语法通过
- partition: passed — Vitest 实际文件列表一致，236 个文件无重复
- contract: passed — 40 项相关回归通过
- typecheck-lint-spec: passed — TypeScript、ESLint、OpenSpec 15 项均通过
- windows-receipts: passed — 原型 Windows 实测 CLI 与本次重新生成的 1591370 字节文件完全一致，三份回执均通过复核
- initial-native-verify: failed — 首次完整验证唯一失败的跨配置抢占测试在原始提交 5 次中复现 4 次，当前提交单独复测 3 次复现 1 次。
- second-windows-verify: failed — 第二轮 Windows 本地 npm run verify 唯一失败仍是原始版本也能复现的锁竞争。
- ubuntu-baseline-check: passed — WSL Ubuntu 22.04 干净检出，npm ci、构建、争用用例与包内容摘要核验通过。
- ubuntu-first-verify: failed — 233 文件通过，2 文件按平台跳过，Electron 自动下载安装失败导致 1 个文件加载失败。
- electron-download-digest: passed — 按官方地址预取 Electron 44.9.3 Linux x64，SHA-256 与锁定依赖提供的校验值完全一致。
- Known limitation: 尚未在托管 Actions 实际运行或测量云端耗时。
- Known limitation: 没有在用户系统安装发布版桌面应用。Windows 三轮实包回执来自同一摘要原型，Native Build 重新打包和校验，未重复安装旧包。
- Known limitation: 独立复现的已有资源锁争用不在本次改造范围内。未修改运行时行为、用例或超时，仍要求完整复验通过。
- Known limitation: Windows 全量验证两轮失败。平台锁竞争需单独处理，Linux 验证仅对应 GitHub Ubuntu CI 的运行环境。
- Known limitation: 本次 Ubuntu 复验使用预取并校验的 Electron 下载缓存，未在工作流中增加这些本地环境准备步骤。

## Blockers

_None._

## Risks and skipped work

- 两轮 Windows 完整验证均在已有跨配置资源锁争用用例失败，基线亦有复现记录。Ubuntu 完整验证通过并不表示 Windows 问题已修复。
- Ubuntu 首轮因 Electron 下载失败，复验用经校验的预取缓存。Windows 三份原型回执按相同包摘要复核，本轮未重新安装历史包或桌面安装器。
- 未运行托管 Actions 或正式发布，云端耗时及失败任务重跑表现仍需实测。

## Previous iterations

| Goal cycle | Iteration | Attempt | Outcome | Unresolved | Summary | Completed |
| ---: | ---: | ---: | --- | --- | --- | --- |
| 1 | 1 | 0 | recovery | — | Runtime checks failed: repository-verify. Preserve their receipts and submit a new Builder candidate after repair. | 2026-12-15T19:37:39.000Z |
| 1 | 2 | 0 | recovery | — | Runtime checks failed: repository-verify. Preserve their receipts and submit a new Builder candidate after repair. | 2026-12-15T19:59:53.360Z |
| 1 | 3 | 0 | recovery | — | Runtime checks failed: ubuntu-repository-verify. Preserve their receipts and submit a new Builder candidate after repair. | 2026-12-15T20:14:07.313Z |
| 1 | 4 | 1 | pass | — | 独立复核第 4 轮候选 1f0422ca，A1 至 A5 全部通过。测试清单完整，发布保留精确主线门禁，各组复用同一 CLI 并按工件与场景校验后封存。Windows 基线争用及云端实测限制已单列。 | 2026-12-15T20:32:28.957Z |



## Conclusion

独立复核第 4 轮候选 1f0422ca，A1 至 A5 全部通过。测试清单完整，发布保留精确主线门禁，各组复用同一 CLI 并按工件与场景校验后封存。Windows 基线争用及云端实测限制已单列。
