# 商业模式部署和批次操作手册

本手册面向 DBA、平台、数据和理赔复核人员。所有真实文件、复核队列、数据库 URL 和审批编号都属于受控数据；不要将生产 `.env`、理赔原文件、`data/private/review/` 或数据库备份放进网站静态目录、Git 或普通工单附件。

## 生产环境职责和账号

在公司密钥托管服务分别配置：

| 变量 | 服务/人员 | 数据库授权 |
|---|---|---|
| `DATABASE_URL` | 商业 API 服务 | `claims_api` 组：读受保护元数据视图、执行已抑制的全国省级汇总函数；不能查询案件、来源或批次原表。 |
| `CLAIMS_ADMIN_DATABASE_URL` | DBA/迁移任务，按需临时开放 | 执行建表、迁移、角色授权；不得提供给 API。 |
| `CLAIMS_IMPORT_DATABASE_URL` | 受控数据导入作业 | `claims_importer` 组：只向暂存批次写入原始必要字段及规范化投影，不激活版本。 |
| `CLAIMS_REVIEW_DATABASE_URL` | 指定数据复核人 | `claims_reviewer` 组：读取私有来源和历史决策，修正未发布批次的规范化地点/类型投影并追加决定。 |
| `CLAIMS_RELEASE_DATABASE_URL` | 指定发布人 | `claims_releaser` 组：读取复核状态、追加发布与激活审计、更新当前批次指针。 |

生产脚本会要求审计者名称与当前 PostgreSQL 登录身份相同；发布者须与该批次导入身份不同。每位人员使用自己的 LOGIN，禁止共用数据库账号。个人数据库登录身份是当前 CLI 审计主体；如公司要求 SSO 人员号映射，需要另接受公司审计的身份映射，不要把自由文本参数当作已验证身份。

## 部署顺序

1. 平台创建受控 PostgreSQL 数据库、私网访问、TLS CA/证书校验、备份策略和独立环境。不要在生产使用 PGlite 本机验证库。
2. 临时加载 DBA 连接：

   ```powershell
   $env:NODE_ENV = 'production'
   $env:CLAIMS_ADMIN_DATABASE_URL = 'postgresql://...'
   npm run claims:migrate
   ```

3. DBA 用批准的 SQL 工作流执行 [`../server/claims-production-roles.sql`](../server/claims-production-roles.sql)，为个人服务身份建立 LOGIN 并分别授予 `claims_api`、`claims_importer`、`claims_reviewer` 或 `claims_releaser`。再执行 [`../server/claims-production-grants.sql`](../server/claims-production-grants.sql)。不要给 API 用户任何表级底表读取权限。将 API 用只读查询启动一次，确认最小权限检查通过；检查 API 用户不能直接执行旧版/未抑制函数或读取病例表。
4. 配置 SSO 校验 URL/服务令牌、`APP_MODE=commercial`、`NODE_ENV=production`、API `DATABASE_URL`、`COMMERCIAL_AUDIENCE=internal`、监听地址和端口。URL 必须 HTTPS；校验服务必须返回 `authenticated: true`、非空 `subject`、`displayName` 和匹配 audience。启动商业服务前必须已有经过复核发布的活动批次。
5. 发布流水线构建客户交付物时运行 `npm run build:commercial`，生成的 `dist/` 固定采用商业页面范围；部署前检查静态资源不包含天气/预警演示文案。再配置正式域名和 HTTPS 终止、外部访问规则、秘密托管和监控。商业服务拒绝启动为生产演示模式；数据库/SSO 未配置时也会失败关闭。

### SSO 校验端点契约

`SESSION_VERIFY_URL` 指向公司提供的 HTTPS 内部会话验证端点；`SESSION_VERIFY_TOKEN` 是仅由服务端秘密托管的服务凭据。商业 API 对每个 `/api/v1/*` 请求执行验证：向该端点发送 `GET`，只附带当前请求的 `Cookie` 和 `Authorization: Bearer <服务凭据>`，不跟随重定向；默认 2 秒超时。端点需以 `application/json` 返回不超过 4 KiB 的响应：

```json
{"authenticated":true,"subject":"稳定用户标识","displayName":"页面展示名","audience":"internal"}
```

`audience` 必须是 `internal` 或 `customer`，并与本实例 `COMMERCIAL_AUDIENCE` 完全一致。无 Cookie、401/其他非成功状态、响应字段无效、超时、网络异常或 verifier 抛错均拒绝访问；数据 API 返回 401，受众不匹配返回 403。`GET /api/v1/session` 对匿名请求返回 `authenticated:false`，只对匹配受众的会话报告已认证。校验器不记录 Cookie、服务令牌或端点响应内容。

以上是本项目的集成契约，不代表公司 SSO 端点已提供或完成联调；在身份团队交付测试端点与批准的服务凭据前，不能启用商业流量。

`COMMERCIAL_AUDIENCE=customer` 只有在业务发布和隐私评审批号均已由公司审批后才配置。首发始终不开放案件明细和天气。金额指标由该批次的财务批准记录启用，不由环境变量临时打开。

## 受控数据批次流程

`CLAIMS_SOURCE_SYSTEM` 必须是稳定的上游业务系统标识；同一个系统内的案件编号必须稳定且唯一。若源表是付款流水而一案多笔，先由理赔负责人确认如何归并成案件，不能直接当作多案。

1. 导入人员将获批的**完整快照**放在受控主机临时目录并配置自己的导入登录。此操作只写入新版本，不会更新活动批次：

   ```powershell
   $env:NODE_ENV = 'production'
   $env:CLAIMS_IMPORT_DATABASE_URL = 'postgresql://...'
   $env:CLAIMS_SOURCE_SYSTEM = 'approved-claim-platform'
   npm run claims:stage -- 'D:\secure\claims-snapshot.xls'
   ```

   保存命令输出中的 64 位批次版本、源文件哈希、件数和对账结果至受控变更单。异常导入必须停止在暂存区，不得绕过校验激活。

2. 指定复核人使用自己的复核登录生成私密队列：

   ```powershell
   $env:CLAIMS_REVIEW_DATABASE_URL = 'postgresql://...'
   npm run claims:review -- '<批次版本>'
   ```

   队列写入 `data/private/review/`，包含源案件标识/行号和内部建议，属于高敏内部文件。逐项核查 `issueIndex`、`issueKey`、原始值和建议，不可靠的地点/类型保持未解决；不得猜测区县。

3. 每个决定提供队列当前的 `issueIndex` 与 `issueKey`，并使用当前复核人的数据库登录名称作为参数：

   ```powershell
   npm run claims:resolve -- '<版本>' <来源行号> <问题序号> '<问题指纹>' location|type|unresolved <代码或标准类型或-> '<当前 PostgreSQL 登录名>' '<变更单号>' '<处理依据>'
   ```

   `location` 只可用于地点问题，目标为六位中国大陆 adcode；`type` 只可用于类型问题，目标必须在当前批准的类型字典；`unresolved` 保留待核实。问题指纹用于拒绝过期队列；复核决策追加保存，原始导入值不被覆盖。纠错后的活动批次不能编辑，已发布批次也不能改，需要生成并复核新完整批次。

4. 发布人先核对导入/排除范围、件数/金额、异常清单及复核记录。存在待核实记录时需明确选择保留并在变更单中记录；金额审批需有财务批准号、ISO 币种、金额单位和业务定义。使用独立发布账号：

   ```powershell
   $env:CLAIMS_RELEASE_DATABASE_URL = 'postgresql://...'
   npm run claims:release -- activate '<批次版本>' '<当前 PostgreSQL 登录名>' '<变更单号>' --ack-unresolved
   ```

   仅当仍存在待核实记录且责任人批准保留时才加 `--ack-unresolved`。仅当财务对当前数据金额口径已批准时增加：

   ```text
   --amount '<财务批准号>' CNY '<单位>' '<经确认的金额定义>'
   ```

   激活会锁定批次内容校验值；发布后不允许覆盖同批次复核/金额口径。新数据必须新批次，异常可回滚到已复核版本：

   ```powershell
   npm run claims:release -- rollback '<已复核目标版本>' '<当前 PostgreSQL 登录名>' '<回滚变更单号>'
   ```

5. 发布人员保存审计输出，API 侧核验活动版本、数据截止、件数和区域覆盖；业务人员独立对账源系统。失败批次留在暂存区，不改当前线上指针。

## 已知数据和 API 口径

- `CLAIMS_SOURCE_SYSTEM` 默认 `travel-claims`，生产必须设置稳定正式标识。display ID 不使用源案件号；源系统标识与源 ID 成对保存。
- 当前公开查询固定采用活动批次完整报案日期和全部案件类型，只返回中国大陆 31 个省级行政区汇总。台湾、香港、澳门及境外记录不进入首发地图或汇总；请求自定义日期、类型、城市/省份或区县会被拒绝；按不同区间和维度反复查询无法在首发 API 中构造差分结果。
- SQL 在数据库内应用每格至少 10 件及互补抑制；金额未审批、出现任何抑制单元或请求件数模式时不返回金额。覆盖质量元数据使用同一阈值和互补条件，小样本返回空值。10 是当前工程默认阈值，不构成法定匿名化结论，客户发布仍须隐私负责人批准。
- 商业查询结果不返回案号、原始状态、产品、原因、来源行、复核备注或案件明细。访问日志记录请求路径、状态和耗时，不记录查询结果或 Cookie。密钥和会话 Cookie 不可写日志。
- 全国省级方案是首发的保护边界。未来开放城市/区县或自定义筛选前，必须设计并测试跨层级固定互补抑制/隐私预算；不能只把隐藏样本数从 10 调大。

## 生产验收检查

- 登录：未登录、过期、错误 audience、SSO 超时、异常响应均拒绝；只能经服务端会话校验访问 API。
- 数据：完整批次文件哈希、筛选条件、纳入/排除和件数/金额与源系统对账；每条异常都有处理结果或经批准暂留。
- 隐私：无原始案件接口；生产数据库 API 账号不能读 `claim_case`、`claim_source_record` 等底表；金额参数不能绕开审批/抑制；日期/类型/下级查询被拒；客户元数据不包含精确小样本覆盖计数。
- 恢复：备份恢复、活动批次切换、失败导入及回滚演练通过；API 在可用性、P95、错误率和预测两倍峰值下满足商业化验收目标。
- 法务：地图底图及边界数据的商业使用范围、域名和适用地图审核有书面结论；首发静态资源和 API 不包含天气演示/预警接口。

## 尚未由代码交付的事项

本项目未获得公司的生产数据库、SSO 服务、正式增量更新时间字段、审批材料、域名/证书、运维监控或地图商业授权。因此以上命令是部署/runbook 契约，不代表已经在公司环境跑过。部署前还需公司 DBA 对 SQL 在实际 PostgreSQL 版本执行迁移与角色集成测试，并演练备份恢复；客户流量仍受业务、隐私、法务和灰度验收共同门禁约束。
