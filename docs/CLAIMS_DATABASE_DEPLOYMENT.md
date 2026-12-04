# 理赔数据库/API 生产部署指南

更新日期：2026-11-26。面向 DBA、平台运维、接口方、理赔/财务及安全人员。

业务规则见[理赔运行说明](COMMERCIAL_RUNBOOK.md)。本指南说明公司数据接入和生产部署；它不是生产已上线证明。

## 当前状态

- 当前测试使用个人 SQL Server：`TRM_Claims_Test`。
- 公司生产库 `TRM_Claims_Production`、生产凭据、同步任务、API/Pages `live` 配置及相关审批尚未验收。测试库和测试快照不得作为生产数据源。
- 当前商业服务仍要求 SSO，与“页面不做用户登录”的确认范围冲突。该问题解决并验收前不得上线。

## 目标架构

```text
公司理赔 API（HTTPS）
  -> 公司 Windows Server 同步任务（gMSA）
  -> SQL Server 未发布批次 -> 校验通过后激活
  -> Node 汇总 API（claims_api）-> 公司批准的 HTTPS 网关
  -> Cloudflare Pages 服务端代理 -> 全国省级汇总
```

浏览器不直连理赔 API 或 SQL Server。同步按完整历史快照运行；失败时保留原活动批次。统计日期用结案时间，金额只取 `ClaimMoney`；`CaseTime` 是出险时间，不得替代结案时间。生产 `live` 不提供案件明细。

## 数据库与账号

数据库名固定：测试 `TRM_Claims_Test`，生产 `TRM_Claims_Production`。当前迁移脚本为 `001` 至 `010`，执行记录在 `dbo.claim_schema_migration`。迁移 010 只增加国际动态同步的私有状态、租约和运行记录表，不读取理赔表。

| 对象 | 用途 |
|---|---|
| `claim_import_batch` | 批次与导入审计 |
| `claim_source_record` | 原始来源及问题记录 |
| `claim_case` | 规范化案件数据 |
| `claim_identity` | 源案件号到脱敏编号映射 |
| `claim_review_decision` | 问题复核记录 |
| `claim_batch_release` | 发布审核及金额批准 |
| `claim_current_batch` | 当前活动批次 |
| `claim_batch_activation` | 激活/回滚审计 |
| `claim_active_dataset` / `claim_public_summary` | 受保护元数据 / 全国汇总 |
| `consular_sync_state` / `consular_sync_run` | 国际动态私有同步状态、错误摘要和运行记录 |
| `consular_sync_lease` | 国际动态跨进程同步租约 |

| 角色 | 权限用途 |
|---|---|
| `claims_api` | 读取受保护元数据、执行汇总过程；不能读案件底表 |
| `claims_importer` | 写入未发布批次 |
| `claims_reviewer` | 复核未发布批次 |
| `claims_releaser` | 发布/回滚批次 |
| `claims_pilot_api` | 仅供受控网络内的 pilot 预览读取脱敏快照，不授予生产 commercial API |
| `claims_consular_sync` | 仅写国际动态同步表；不读取理赔数据 |

生产用户和角色成员由公司 DBA 建立。不得让 API 或同步任务使用 DBA、`db_owner` 或 Windows 管理员账号。生产如使用 contained database users，须由 DBA 按变更流程启用实例级 `contained database authentication`。`claims:setup-test-db` 仅限测试。

## 公司需提供

| 负责方 | 输入/决定 |
|---|---|
| DBA/运维 | 正式授权的 Windows Server、SQL Server、空生产库、TLS/网络、备份恢复、gMSA、ODBC Driver 18、监控告警 |
| 理赔接口方 | HTTPS 地址、认证凭据、字段定义、`ByReportNo` 唯一性、总量/金额控制数、更正回补规则 |
| 理赔/财务 | 结案时间字段、`ClaimMoney` 含义/币种/单位、地区/类型口径及批准编号 |
| 安全/隐私/法务 | 数据分类、处理/云处理批准、网络边界、日志脱敏、留存期限、发布及地图许可 |
| 产品/架构 | 页面是否允许客户访问；解决 SSO 与无页面登录范围冲突 |

当前测试接口曾记录为 HTTP 且凭据放在 URL 查询串；不可用于生产。生产必须 HTTPS，凭据不得进入 URL、命令行、日志、浏览器或代码仓库。Cloudflare 到公司汇总 API 的网络连通和访问限制须单独设计、验收。

## 生产配置

只配置在公司秘密管理或仓库外受控文件中，不在文档或工单填写实际值。

| 用途 | 变量 |
|---|---|
| 环境/数据库 | `CLAIMS_DATA_ENVIRONMENT=production`、`CLAIMS_DATABASE_PROVIDER=sqlserver`、`CLAIMS_PRODUCTION_SQLSERVER_DATABASE=TRM_Claims_Production` |
| SQL 连接 | `CLAIMS_SQLSERVER_SERVER`、`CLAIMS_SQLSERVER_DRIVER`、`CLAIMS_SQLSERVER_ENCRYPT=true`、`CLAIMS_SQLSERVER_TRUST_SERVER_CERTIFICATE=false` |
| DB 账号 | `CLAIMS_PRODUCTION_API_PASSWORD`、`CLAIMS_PRODUCTION_IMPORTER_PASSWORD`、`CLAIMS_PRODUCTION_REVIEWER_PASSWORD`、`CLAIMS_PRODUCTION_RELEASER_PASSWORD` |
| 上游 API | `CLAIMS_PRODUCTION_API_BASE_URL`、`CLAIMS_PRODUCTION_API_CLIENT_ID`、`CLAIMS_PRODUCTION_API_CLIENT_SECRET` |
| 同步审批 | `CLAIMS_SOURCE_SYSTEM`、`CLAIMS_PRODUCTION_API_DATA_CLASSIFICATION=approved-real`、`CLAIMS_PRODUCTION_API_DATA_APPROVAL_REF`、`CLAIMS_PRODUCTION_TRANSPORT_APPROVAL_REF`、`CLAIMS_PRODUCTION_AMOUNT_APPROVAL_REF`、`CLAIMS_PRODUCTION_CLOUD_PROCESSING_APPROVAL_REF`、`CLAIMS_PRODUCTION_SYNC_START_DATE` |
| Pages 汇总代理 | `CLAIMS_PUBLIC_API_MODE=live`、`CLAIMS_PUBLIC_API_URL`、`CLAIMS_PUBLIC_API_TOKEN`、`CUSTOMER_RELEASE_APPROVAL_REF`、`PRIVACY_REVIEW_APPROVAL_REF` |

还需设置 `CLAIMS_ENV_FILE` 指向仓库外秘密文件，并限制 NTFS 读取权限。`CLAIMS_TEST_*` 配置、密码、批准号及测试 HTTP 例外不能复用到生产。

## 部署步骤

1. **定版。**审查代码提交、依赖锁文件和迁移脚本；当前工作区有未提交改动，不可直接作为生产版本。
2. **准备环境。**公司 DBA 创建空的 `TRM_Claims_Production`，配置备份、网络、TLS、受控账号和恢复方案；不得使用本机测试实例或 `claims:setup-test-db`。
3. **执行迁移。**审查 `server/sqlserver/migrations/001_*.sql` 至 `008_*.sql` 后，在获批窗口执行。此操作只部署结构，不导入数据：

   ```powershell
   $env:CLAIMS_DATA_ENVIRONMENT = 'production'
   npm run claims:migrate -- production
   ```

   核实八份迁移均已记录、`pending=0`。失败时停止，不手工删除迁移记录。
4. **配置权限。**DBA 建立生产 contained users 并绑定角色。确认 `claims_api` 可执行汇总、但无法读取 `claim_case` 和 `claim_source_record`；测试用 `claims_pilot_api` 不进入生产。
5. **确认数据口径。**确定完整结案日期范围、唯一案件号、接口 `TotalCount`、件数/金额控制数、排除规则、批准编号和更正回补方式。
6. **同步基线。**在公司 Windows Server 配置生产秘密和审批后执行：

   ```powershell
   npm run claims:sync
   ```

   该命令拉取完整历史并在规则通过时自动激活，不是“仅暂存”。执行前须批准自动发布规则。空响应、失败窗口、重复号、对账不符或未知问题不得覆盖活动批次。`claims:fetch-stage` 和 `claims:stage-api-response` 只用于测试/暂存，不用于生产同步。
7. **发布服务。**商业 Node API 使用 `APP_MODE=commercial`、`NODE_ENV=production` 和 `claims_api`。默认监听 `127.0.0.1:8787`，建议经公司受控 HTTPS 反向代理对接 Pages；不要直接公开数据库/API 端口。SSO 冲突解决并通过端到端安全验收后，才可配置 Pages `live` 模式及服务端令牌。
8. **启用计划任务。**首次同步和汇总 API 验收通过后，由公司运维在常驻 Windows Server 使用 gMSA 安装每日任务。下面只是命令格式示例，时间和目录由公司确定：

   ```powershell
   npm run claims:install-task -- -At '02:30' -ServiceAccount 'DOMAIN\svcClaimsSync$' `
     -EnvironmentFilePath 'C:\ProgramData\BaoYou\claims\claims.env' `
     -NodeExecutablePath 'C:\Program Files\nodejs\node.exe'
   ```

## 上线验收

- 环境变量、SQL Server、库名和凭据确认均指向 production；测试/生产无数据或凭据串用。
- 迁移 001-008 全部登记；API 账号不能读案件和来源底表；各运维账号通过最小权限正/负向测试。
- HTTPS、源端件数和金额对账、重复号拒绝、地点/类型异常处理、日志脱敏及审批齐全。
- 同步失败保留旧批次；备份恢复、活动批次回滚、gMSA 计划任务和告警演练通过。
- 页面仅返回批准的全国省级汇总；金额批准和小样本抑制有效；案件明细、任意地区/类型查询被拒。
- SSO/无页面登录范围冲突、云处理、隐私、客户发布和地图许可均有书面结论。

获批生产窗口可执行 `npm test`、`npm run build:commercial`、`npm run claims:migrate -- production` 和 `npm run claims:sync`。这些命令不得在个人测试库上通过切换环境变量来演练。

## 回滚与未决项

- 同步/校验失败：保留活动版本，记录无敏感内容的 run ID、错误码和批次摘要，通知数据负责人。
- 错误批次已激活：先关闭/隔离页面数据，再由授权 releaser 按变更单回滚到已审核版本；保留审计，不直接修改已发布底表。
- 迁移失败：停止应用启动和后续迁移，由 DBA 核实已执行步骤；不得删除迁移历史后盲目重跑。
- 截至 2026-11-26，公司生产库、API 凭据、gMSA、HTTPS 入口、Pages live 秘密和相关批准均未完成验收。生产首次同步自动激活的行为也须由业务负责人批准。
- 当前商业服务要求 SSO，会阻塞已确认的无页面登录方案；须由架构、安全和产品确认并完成改造/验收后再上线。

## 相关文档

- [理赔业务与接入运行说明](COMMERCIAL_RUNBOOK.md)
- [项目开发计划与上线门禁](DEVELOPMENT_PLAN.md)
- [项目决策记录](DECISIONS.md)
- 实现：`server/claims-database-config.ts`、`server/sqlserver-claims-db.ts`、`server/sqlserver/migrations/`、`scripts/migrate-claims-sqlserver.ts`、`scripts/sync-claims-api.ts`、`scripts/install-claims-sync-task.ps1`
