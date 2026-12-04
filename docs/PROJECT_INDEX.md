# 项目功能索引

更新时间：2026-11-30

本页用于快速判断各模块当前状态并找到详细说明。详细业务规则以对应专题文档为准。**当前工作区有大量未提交改动；Vercel Preview 使用虚拟理赔数据；Cloudflare Pages `main` 的测试快照已按 DEC-021 扩展到负责人授权批次的逐案结构化字段及日期/类型/地区筛选，不含原始案号和自由文本；此测试展示不等于正式业务生产发布。**下表中的“工作区待核实”表示文档记载与当前代码尚未逐项对账，不代表代码已经通过生产验收。本索引不把未提交内容作为稳定版本基线。

## 项目状态

项目文档将系统描述为地图交互原型、本机理赔试点及商业化准备阶段；尚无证据证明生产数据库、正式数据同步、生产部署、授权和上线门禁已全部完成。近期开发计划及具体门禁见 [0-1 开发计划](DEVELOPMENT_PLAN.md)。由于代码和文档均存在未提交改动，当前工作区整体状态待复核。

2026-11-30 工作区新增受控远程 pilot、Docker/Harbor 构建和 Kubernetes 首次上线清单。远程 pilot 必须显式设置 `PILOT_ALLOW_REMOTE=true`，默认仍仅限本机；该模式不提供小样本抑制或登录鉴权，需由 VPN、Ingress 白名单或其他网络边界保护。`yarp-test.51baoy.com` 当前返回其他“目标管理系统”，外部路由仍待调整。

全球领事旅行风险等级地图已记录为首版外储备需求 TRM-CONSULAR-001；暂不开发，待边界数据、地名匹配及网站声明适用性核实后再评估，详见 [开发计划](DEVELOPMENT_PLAN.md#待评估储备需求全球领事旅行风险等级地图trm-consular-001) 和 [决策记录 DEC-006](DECISIONS.md#dec-006全球领事旅行风险等级地图不纳入首版)。

## 模块账本

天气接入状态（2026-11-16）：Cloudflare Pages production 已配置和风服务端密钥并部署真实地区预报及全国预报/预警接口。全国接口拆分为两个请求规避单次 Worker 子请求上限；公网验收 31/31 个预报点、31/31 个预警点成功，杭州 7 天预报 HTTP 200。本机曾因 API 进程无和风 HTTPS 出站权限返回 502，重启后 `127.0.0.1:5173` 地区及全国接口恢复 HTTP 200。理赔仍使用虚拟数据，详见 [变更记录](CHANGELOG.md)、[验收记录](QA.md) 与 [接口约定](INTEGRATION.md)。

容错第一阶段（2026-11-24）：元数据 API 故障时可用静态行政区字典呈现只读地图壳层，业务请求保持关闭；全国预报/官方预警独立展示；天气在有效期内支持 stale-if-error，且区分“未知”与“无风险”。代码/文档尚未提交，非生产验收；监控告警、共享缓存、多实例压测及故障演练仍待完成。详见 [DEC-017](DECISIONS.md#dec-017外部-api-故障隔离与天气数据时效边界)、[QA](QA.md#2026-11-24-外部-api-故障降级-trm-reliability-001)。

国际动态状态（2026-12-03）：工作区已实现长期候选自循环：Windows Server 计划任务每 4 小时同步，完整记录保存到 SQL Server，所有来源本轮成功后才发布脱敏快照到 R2，Pages 从 R2 读取并在读取失败时回退仓库快照。代码尚未部署；生产 SQL Server、R2、gMSA、网络/来源授权和任务注册均未配置验收。详见[安全提醒同步说明](CONSULAR_SAFETY_SYNC_V1.md)。

| 模块 | 文档记载的当前状态 | 状态可信度 | 权威文档 | 最近可引用的验证/状态记录 | 后续关注 |
|---|---|---|---|---|---|
| 地图与区域交互 | Mapbox 单引擎及既有导航/抽屉交互保留。2026-11-25 Phase 1 A 类及已确认 B1/B2/C1 改动已实现：排行 memo 与命令式双向 hover、区域风险索引、GeoJSON source effect 拆分、控件 transform 避让、降低抽屉未就绪 blur fallback。工作区未提交/部署；性能验收因 Mapbox 样式与 API 环境状态不稳定，FCP/LCP/INP/FPS 和截图 pixel diff 未过门禁。 | build、7 项 area 单测、7 项定向 Mapbox UI 通过；完整逻辑与 UI 套件各有 1 个非本次范围失败；性能证据及边界见 [QA 2026-11-25](QA.md#2026-11-25-地图性能-phase-1-工作区未提交) | [Mapbox 地图说明](MAPBOX.md)、[README 文件入口](../README.md#文件入口) | [性能 Phase 1](CHANGELOG.md)、[QA 2026-11-25](QA.md#2026-11-25-地图性能-phase-1-工作区未提交)、[TRM-MAP-003](CHANGELOG.md) | 配置可达的 Mapbox 样式与固定 API fixture 后重做生产构建基准、静止态像素 diff、4G/CPU、INP/FPS/内存门禁；待产品确认的视角/静态占位等体验改动不在本次范围 |
| 天气与风险展示 | Mapbox 天气抽屉及地区详情使用和风预报；全国 31 个大陆省级代表点聚合预测重点天气和官方预警，风险地图图层分层呈现预测填色与预警点位。缓存、过滤、来源和代表点覆盖边界详见权威文档。代表点不表示行政区全域。SVG 地图退出后，历史文档中关于基础 SVG 天气路径的描述不再是当前页面行为。 | Vercel Preview 既有端到端验收；本次 Mapbox 单引擎改动的 UI 状态以本次 QA 记录为准；套餐、缓存多实例和生产密钥仍待验收 | [接口约定](INTEGRATION.md)、[开发计划](DEVELOPMENT_PLAN.md)、[天气 API 市场调研报告](../outputs/weather-api-market-research-report.docx) | [TRM-MAP-003](CHANGELOG.md)、[Vercel Preview 天气接口验收](QA.md#2026-11-13-vercel-preview-全国天气接口)、[低影响预警过滤](QA.md#2026-11-11-过滤低影响官方预警) | 结合部署实例数评估进程内缓存产生的重复请求；完善限流、监控、配额与生产密钥配置 |
| 理赔数据与本机试点 | 本机测试活动批次 60 条；Cloudflare Pages `test-snapshot` 保持已授权测试口径。生产 `live` 工作区已放开日期/类型/地区筛选、结构化案件明细及真实天气能力；案件过程不展示、不出 API。唯一产品使用限制是必须走正式数据链路。受控 pilot 工作区可读取 19 条活动验证批次，但不应用商业小样本抑制。 | pilot 容器、SQL 权限、批次读取和接口测试通过；外部路由及生产正式链路待验收 | [理赔接入运行说明](COMMERCIAL_RUNBOOK.md)、[数据库/API 生产部署指南](CLAIMS_DATABASE_DEPLOYMENT.md)、[DEC-022](DECISIONS.md#dec-022生产产品限制仅保留正式数据链路)、[DEC-023](DECISIONS.md#dec-023受控远程-pilot-仅通过显式开关启用)、[SQL Server migrations](../server/sqlserver/migrations/) | TRM-CLAIMS-020、[DEC-022](DECISIONS.md#dec-022生产产品限制仅保留正式数据链路)、[DEC-023](DECISIONS.md#dec-023受控远程-pilot-仅通过显式开关启用) | 验收正式链路并完成独立域名/Ingress 后更新生产状态；不得把工作区验证写成线上发布 |
| 商业发布与生产化 | 产品使用限制仅为必须走正式数据链路。HTTPS 服务令牌、数据库最小权限、金额批准和小样本抑制仍作为后台数据保护控制。远程 pilot 只能作为受网络边界保护的验证环境。 | 工作区修改已通过测试和镜像验证；外部域名、生产数据库和授权尚未验收 | [商业化状态](COMMERCIALIZATION.md)、[商业运行手册](COMMERCIAL_RUNBOOK.md)、[开发计划](DEVELOPMENT_PLAN.md) | [pilot 容器部署](CHANGELOG.md#pilot-容器部署与-sql-server-连接适配)、[DEC-022](DECISIONS.md#dec-022生产产品限制仅保留正式数据链路)、[DEC-023](DECISIONS.md#dec-023受控远程-pilot-仅通过显式开关启用) | 完成独立 Ingress/NodePort、网络访问限制和生产正式链路验收 |
| 外交部及使领馆安全提醒来源 | 48 个官方来源已列入白名单；工作区实现主题过滤、失败保留上次公开快照和 SQL Server/R2 自循环候选。 | 解析、回退及快照测试通过；真实来源可达性、生产网络、转载授权和调度仍待验收 | [安全提醒同步 V1](CONSULAR_SAFETY_SYNC_V1.md)、[驻外使领馆来源目录](CONSULAR_SOURCE_CATALOG.md)、[无后台直接展示方案](CONSULAR_DIRECT_DISPLAY_PLAN.md)、[开发计划](DEVELOPMENT_PLAN.md) | TRM-CONSULAR-007、`npm test`、TypeScript/build | 配置生产 DB/R2/gMSA，注册任务，执行全量来源与故障演练并核验转载授权 |
| 工程、构建与测试 | 项目使用 React、TypeScript、Vite，并有逻辑测试和 Playwright UI 测试。Docker 支持 commercial/pilot 两种前端构建，Linux SQL 用户名连接使用 `mssql/tedious`。 | `npm test` 130/130、pilot/commercial 构建、容器 SQL 连接和远程 pilot 冒烟测试通过；Ingress 未验收 | [README 验证范围](../README.md#验证范围)、[开发计划](DEVELOPMENT_PLAN.md)、[变更记录](CHANGELOG.md#pilot-容器部署与-sql-server-连接适配) | [pilot 容器部署](CHANGELOG.md#pilot-容器部署与-sql-server-连接适配) | 每次任务报告实际执行的检查；补充新运行方式的部署验收 |

## 文档导航

| 用途 | 文档 |
|---|---|
| 项目阶段、优先级和上线门禁 | [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) |
| 理赔业务口径及商业接入操作 | [COMMERCIAL_RUNBOOK.md](COMMERCIAL_RUNBOOK.md) |
| 公司技术部门数据库/API 对接与生产部署 | [CLAIMS_DATABASE_DEPLOYMENT.md](CLAIMS_DATABASE_DEPLOYMENT.md) |
| 商业化范围和外部前置条件 | [COMMERCIALIZATION.md](COMMERCIALIZATION.md) |
| 本机理赔试点批次历史 | [CLAIMS_PILOT.md](CLAIMS_PILOT.md) |
| 演示接口及历史接入说明 | [INTEGRATION.md](INTEGRATION.md) |
| 外交部安全提醒 V1 | [CONSULAR_SAFETY_SYNC_V1.md](CONSULAR_SAFETY_SYNC_V1.md) |
| 驻外使领馆安全提醒来源目录 | [CONSULAR_SOURCE_CATALOG.md](CONSULAR_SOURCE_CATALOG.md) |
| 无后台直接展示方案 | [CONSULAR_DIRECT_DISPLAY_PLAN.md](CONSULAR_DIRECT_DISPLAY_PLAN.md) |
| 本地验收和专项验证历史 | [QA.md](QA.md)、[LOCA.md](LOCA.md)、[MAPBOX.md](MAPBOX.md) |
| 已完成变更摘要 | [CHANGELOG.md](CHANGELOG.md) |
| 持续有效的产品/技术决定 | [DECISIONS.md](DECISIONS.md) |

## 当前工作区记录（2026-11-24）

## 当前工作区补充（2026-11-25）

- TRM-CONSULAR-007（2026-12-03）：实现 Windows Server 每 4 小时任务、SQL Server 010 资讯专用状态/租约/运行表与最小权限角色、R2 最新公开快照及 Pages binding 回退。合并 GitHub 远端部署提交后，`npm test` 133/133、TypeScript 和 build 通过；生产资源未配置或部署。
- 2026-12-02：Mapbox 理赔摘要移除“拒赔案件”和“事故概率”卡片，保留报案量和金额；仅 UI 改动。

- TRM-CLAIMS-019：自动同步改为测试/生产显式隔离、完整历史自动发布；安全白名单问题按汇总口径处理；未知问题和硬失败不激活新版本，自动后续重试且不锁存停机。新增 gMSA 计划任务秘密文件 runner，并使生产 client 仅接受 HTTPS。Pages live mode 通过 Server Secret 代理只读省级汇总，缺少配置时 fail-closed，拒绝明细与地区/类型切片。全量 120 项测试、类型检查和 build 通过；未运行生产同步、未配置/提交 Secrets、未部署 Pages。

- TRM-CLAIMS-017：按结案时间重拉 2026-01-01 至 2026-11-24（结束不含），20 条源记录、19 条案件、1 条排除；金额源合计 121,623,060.89 元、纳入 121,579,536.44 元。新批次未激活/未发布，当前活动批次为空。

- TRM-CLAIMS-016（2026-11-23，代码/文档未提交）：新增本机累计历史同步、异常暂停锁存、人工恢复、窗口统计口径与近一年案件明细；默认页面统计改为全历史。第 6 份 SQL Server 迁移、`claims_pilot_api` 来源表权限拒绝及空活动批次发布门禁检查通过。没有活动基线时由 TRM-CLAIMS-018 的本机预览路径读取暂存数据；正式发布路径仍 fail-closed。全量 `npm test` 107 项、TypeScript 和 build 通过。手动暂存基线仍未复核/激活；自动 runner 尚未端到端运行，计划任务未注册，最终托管位置待定。
- TRM-CLAIMS-018（2026-11-23，代码/文档未提交）：本机 pilot 页面直接预览最新未发布批次，并显示“Beta 版”徽标；悬停说明保留仅本机预览、尚未审核的信息。仅展示脱敏案件，不切换活动指针或生成发布记录。实库读取 19 条、来源表权限拒绝及活动指针未变化通过；全量测试 108 项、pilot Playwright 1 项、类型检查、构建通过。商业与 production 发布门禁不变。验证结果见 [QA](QA.md)。

- 2026-11-24 pilot 出险时间修复：快照优先读取 `public_record_json.occurredOn`，旧 JSON 缺字段时从 `occurred_at` 北京时间列映射；迁移 007 授予 pilot API 该单列读取权限。暂存批次回归、迁移及权限检查通过；服务重启后的页面验收待完成。

- 2026-11-24 案件明细显示调整：出险时间仅显示北京时间年月日；最近一年说明增加括号并独占一行。逻辑测试和构建通过；Playwright 受当前 Mapbox 样式不可用影响，未能验收弹窗画面。

- 2026-11-24：试点徽标可见文案改为“Beta 版”，本机预览/未审核提示保留在悬停和辅助技术说明中；深色地图头部与浅色玻璃主题使用协调的青绿色样式。`npm run build`、`git diff --check` 通过。定向 Playwright 的 Beta 徽标断言通过，后续因天气开关标签未找到而失败；该测试未完整通过，详见[变更记录](CHANGELOG.md#本机预览-beta-徽标)。

- TRM-CLAIMS-015：理赔案件明细支持显示 `CaseTime` 出险时间（北京时间至分钟）；统计周期仍按结案日期。旧批次缺字段时不推算。合成响应专项 Playwright 1 项通过；代码及文档未提交，未激活测试批次。

- Mapbox 抽屉入口交互已修复：顶部天气/理赔入口分别同步天气风险/理赔热力图层；保留桌面端左右数据抽屉并列、移动端互斥，以及控制/资讯打开时收回数据抽屉的既有规则。`npx tsc --noEmit`、`git diff --check` 和针对性 Playwright 抽屉回归 2/2 通过；代码及文档仍未提交，不代表已发布。

- Mapbox 资讯类别页签已去除玻璃与指示器动效，改用固定选中态的普通按钮；资讯过滤和栏目内容行为保持不变。`npx tsc --noEmit`、页签/资讯抽屉 Playwright 专项 1 项、`git diff --check` 通过；代码和文档尚未提交。

- 理赔测试 API 业务口径文档已修订：统计日期改为结案时间、仅接入已结案记录、金额改用唯一 `ClaimMoney` 字段；旧本机表格与 demo API 口径保留并明确标作历史。DEC-009 已建立；本次只更新文档，没有调用 API 或取数。联调前须确认 HTTPS/受控网络，结案后更正如何回补和响应是否含结案时间仍未验收。
- 2026-11-20 理赔数据库方向改为 SQL Server。项目新增 Node ODBC Windows 集成驱动、SQL Server schema/报告过程/角色迁移，并将理赔 API、导入、复核、发布及商业仓储接入 SQL Server；PGlite 仍作自动化测试。初始状态为未创建数据库、未启用实例认证。
- 后续测试库操作：项目负责人批准后已启用 contained 与混合身份验证；创建 `TRM_Claims_Test`、应用 5 份迁移、建立四个角色并生成本地密码。修复 SQL Server 参数占位符、汇总视图投影、权限迁移语法及迁移摘要计数。`npm test` 95 项、`npx tsc --noEmit`、初始化幂等复跑、四个角色登录及 API 汇总权限边界检查通过。获授权查询 2026-01-01 至今，以 11 个连续窗口内存合并，20 条响应、19 条暂存、1 条排除、1 条待复核。TRM-CLAIMS-014 新版批次的 `CaseTime` 已写入 `dbo.claim_case.occurred_at` 独立北京时间列；旧不可变批次该列为空，不推算。新旧均未发布/激活。
- 2026-11-19 Supabase 接入方案已由 DEC-012 替代。原 CLI 链接、迁移及角色资料保留为历史文件，不能据此认为 SQL Server 测试或生产已经配置。
- 2026-11-19 联调进展：Supabase CLI 登录成功并链接用户指定的测试项目；远端 migration history 为空，dry-run 显示待应用两份迁移和 roles.sql，没有远端写入。新增服务端实时 API 拉取/暂存脚本、本机秘密加载和 importer 登录角色初始化步骤，102 项测试与 TypeScript 通过；mock 测试不代表真实接口成功。admin URL、importer 密码、HTTP/数据批准引用仍未配置；未调用理赔 API、未导入数据。首次远端迁移前仍需只读检查现有 schema。

- 本次性能稳定性修复已完成：Mapbox 默认暂停自动旋转，天气全国请求按需启用，悬停状态更新去重；SVG 搜索控件移除错误的玻璃组件上下文依赖，避免首屏运行时崩溃。`npm test` 78 项、TypeScript、兼容构建和地图控件专项验证通过；工作区仍未提交，不代表已发布。
- Mapbox “国际动态”列表已按参考图调整为新闻卡片布局，沿用原有抽屉宽度并增加基于现有提醒类型的右侧提示标签；本次桌面与移动端抽屉宽度经浏览器核对，`git diff --check` 通过。专项 Playwright 因当前服务使用真实资讯接口而未命中测试夹具，未作为本次验证依据。代码及文档尚未提交，不代表已发布。
- 工作区统计周期已统一为近 7 天、近 30 天、近 90 天、近 180 天，移除全部导入期间和自定义日期区间，默认/重置为近 30 天；`npm test` 与 `npx tsc --noEmit` 通过，构建使用 `npx vite build --configLoader runner` 通过。标准构建及专项 Playwright 受当前环境的 Vite 路径/依赖解析和 5173 空白服务影响，未作为通过依据；代码及文档尚未提交，不代表已发布。
- 本机天气 API 曾因启动进程受限而无法连接和风（Node `EACCES`），重启后通过原 5173 地址验证杭州 7 天、全国 31/31 预报点及 31/31 预警点均成功；430px 浏览器视口也已显示 7 个预报日和 6 条预警。代码未改，当前状态为未提交的本机运行环境修复，验收细节见 [QA 记录](QA.md#2026-11-16-本机天气服务恢复)。

## 状态维护规则

- 2026-11-27 理赔产品范围（DEC-022）：生产唯一使用限制为必须走正式数据链路；正式链路提供筛选、结构化案件明细和真实天气。案件过程不展示且不出 API。当前代码/文档未提交、未部署，不能作为生产验收。

- 本索引记录当前状态和可信度；专题文档保存细节，避免复制整份需求或验收报告。
- 模块发生实质变化时更新状态、待办和验证依据。只要当前工作区未提交或尚未核验，就明确标记，不推断为发布状态。
- 若专题文档的旧结论已被新结论取代，更新权威文档并在 [决策记录](DECISIONS.md) 或 [变更记录](CHANGELOG.md) 中保留沿革。
