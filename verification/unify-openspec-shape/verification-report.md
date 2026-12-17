# 统一 Shape 与审批验收

Tested implementation commit: `df5dd02a9432bbcc2b120b889d5dca42c2077feb`

Package content SHA-256: `913659783d66c96567f9394ff68caf1f44021b9a60ad0485118b3d1b9fadaede`

Package files: `548`

Package content bytes: `10207227`

## 范围与判断

基线为 `7ce0b9e8`，Windows，Node 24.21.0，项目依赖 OpenSpec 2.4.1。先核对 [与 Comet Native 0.5.9 的差异](../../third_party/upstream-alignment-audit.md) 和上一版 24 项回归。此次只统一新建入口、标准工件、任务写法和审批展示。删除未发布的双文档 Schema 和审批路径。已发布 1.2.0 的旧 Hotfix 使用四类工件。普通验收、团队必检、多仓写入授权以及归档远端核对仍生效。

## 已安装的多仓修复

通过 `npm pack --ignore-scripts` 生成候选包，归档 SHA-256 为 `c4528dd9edba440ae2a134f25d5cdfd22749ccec5bb8f78c9123810af98581a6`。运行 `npm run test:windows-multirepo-package-e2e -- <候选包路径> --tasks-hotfix`。这里的参数仅选择缺陷修复测试数据，产品命令没有模式参数。两个业务仓使用临时本地远端和团队检查。

修复夹具成功创建 spec-driven 四类工件。设计决定先于材料链接展示，任务只使用包含验证方法的编号复选框。跨进程恢复、团队必检、发布及逐仓远端 OID 核对通过。起点为 run start，终点为第一次成功的 archive-prepare，含两个端点。共 9 次 CLI 往返、0 次失败、0 次额外状态查询，CLI 合计 89.549 秒，外部 Git 5.415 秒，外部 Node 检查 0.624 秒，区间总长 95.711 秒。上次双工件夹具也是 9 次。本次三个场景同时运行，环境负载不同，单样本的墙钟时间不能用于判断速度变化，夹具直接写入准备好的文档，未计量 Agent 生成材料和人员等待时间。

## 功能与旧 Run

同一个候选安装包通过 `--tasks-full` 新功能夹具。两个场景均使用默认 Shape，未传模式。功能场景同样用 9 次 CLI 调用到达 archive-prepare，0 次失败、0 次额外状态查询，区间总长 95.698 秒。冷启动恢复、团队必检和远端 OID 校验均通过。

用 GitHub v1.2.0 发布包（SHA-256 为 `0ee89b0a6759fac891c829c49932db29e2490fae0d22ddadeeb60618bc7db292`）创建旧 Run，再由候选包执行 `--recover-submitted` 测试。已提交结果只结算一次，旧路径为空和手动结束均通过。终态为 manually_ended，未记作成功归档。规划测试覆盖双工件输入被拒绝，包括指定旧实验 Schema 名称的情形。

## 回归

网站构建生成 17 个页面和 16 个 Markdown 导出，链接、锚点和侧边栏校验通过。首次全量校验发现两处旧测试用缺少自定义标签来模拟无效文档。标准任务现在可以直接在复选框里写验收方法，因此改用位置错误的显式验收标签触发修复，继续检查错误提示、重新领取和恢复。首次运行还有三个用例因开发期间插件代码变动触发组合摘要不匹配，最终回归使用固定实现提交。

固定实现提交后，`npm run verify` 通过。246 个测试文件通过，1 个跳过，1724 项测试通过，4 项跳过，0 项失败。15 份规格全部通过严格校验。类型、Lint、CLI 和桌面构建、生成文件、品牌、架构、来源、Dashboard 台账及安装包内容摘要校验均通过。
