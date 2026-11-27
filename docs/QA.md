# 本地原型验收记录

## 2026-11-26 localhost 与 Pages 测试版对齐

- 用户目标：Cloudflare Pages 演示预览复现本机 `http://127.0.0.1:5173` 的当前页面交互和展示；不改本机 pilot 的交互。复核地图交互权威记录 DEC-004 后，确认应保持全国→省、市级横条点击即显示城市“报案明细”，关闭后保留省级地图范围。
- 批次同步：从本机 `TRM_Claims_Test` 活动测试批次重新导出。localhost 与 Pages 主域均返回版本 `5a266522d854f645e1c580bbc75e8a254f58ee6f75a917accc40a74d54c979b9`、结案期间 2020-01-01 至 2025-12-31、`dateBasis=closed`、`amountBasis=claim-money`、60 件、34 个地区、总金额 164,036,245 分；相同吉林省/白山市最近一年明细查询两端均为 0 件。
- 页面/API 验收：Pages 测试模式浏览器由“理赔数据”进入山西省，再点击太原市，打开“太原市报案明细”；字段和排序说明与本机一致（出险日期、案件类型、活动类型、理赔金额；理赔金额合计降序）。太原 1 件、白城 1 件、合肥 5 件，逐案件数和金额逐项对比相同；对应山西、吉林、安徽省级排序汇总也相同。7/30/90/180 天预设因本批次实际结案查询窗口边界不匹配，两边均返回同一提示；完整期间行为可用。结案窗口仅存在 Worker 内部快照，公开逐案响应继续剔除结案窗口字段。天气抽屉可打开，无页面脚本错误。
- 仅为使回归测试反映 localhost 当前行为，修正过期测试夹具/断言；共享页面逻辑只把公开测试快照纳入既有批次金额排序文案分支，本机 pilot 呈现分支未改变。测试快照元数据使用活动批次日期/金额 basis，并用同一结案窗口选择算法计算汇总和明细。
- 检查：全量逻辑/API 测试 121/121、localhost pilot 与 Pages 测试 UI 3/3、Mapbox 城市明细桌面/减少动画 2/2、`npm run build` 通过；Mapbox chunk >500 kB 为既有构建提示。
- 部署：Cloudflare Pages `main` 部署 `87496cac-a59e-486f-b8e2-13ce200d7501`，预览 <https://87496cac.baoyou-travel-risk-map.pages.dev/>；项目主域 <https://baoyou-travel-risk-map.pages.dev/> 已验证指向此部署。理赔数据仍由 `test-snapshot` 模式提供，不是商业 `live` API；Pages 的 Production 环境名称不表示正式商业上线。

## 2026-11-25 测试批次逐案公开展示

- 授权批次：负责人批准公开已激活批次 `5a266522d854f645e1c580bbc75e8a254f58ee6f75a917accc40a74d54c979b9`。该批次纳入 60 件、排除 5 件；另有 19 件未激活暂存批次，不参与发布。
- 静态快照：重新从测试 SQL Server 活动批次导出 60 条，日期范围 2023-08-30 至 2025-12-12。公开字段为 `PUBLIC-####` 序号、地区名称/代码、类型、结构化活动类型、出险日期、金额；`caseNarrative`、源案件号、来源表字段不在快照中。API 总件数 60，金额 164,036,245 分（人民币 1,640,362.45 元）。
- 行为：测试快照启用案件明细分页、日期/类型/地区筛选、地图下钻与天气。生产 `live` API 的明细关闭、参数边界、SQL 汇总披露规则未改。
- 构建/测试：`npm run build` 通过（Mapbox JS chunk >500 kB 为既有构建提示）；`npm test` 121/121、`npx tsx --test tests/cloudflare-pages-api.test.ts` 8/8、`npx playwright test tests/commercial-ui.spec.ts` 2/2 通过。
- 部署：Cloudflare Pages `main` 部署完成，版本预览 <https://288ccc6a.baoyou-travel-risk-map.pages.dev/>，主域 <https://baoyou-travel-risk-map.pages.dev/>。
- 公网 API 验收：主域 `/api/health` 和 `/api/v1/meta` HTTP 200；活动批次版本及日期与导出一致；全国完整日期范围返回 60 件、34 地区，金额 164,036,245 分；逐案 API 返回 60 条并按页 8 条；示例按日期/类型/省筛选返回 1 条；天气 API HTTP 200。
- 公开字段验收：快照 60 个唯一 `PUBLIC-####` 序号；包含地区名/代码、案件类型、活动类型、出险日期及金额；不含 `caseNarrative`、`sourceId`、`sourceRow`。线上浏览器显示案件明细、筛选和分页，无页面脚本错误。
- 2026-11-26 早先对齐部署在主域复核前完成了较旧批次快照发布；随后按本节记录重新导出当前活动批次、对齐 UI 元数据/文案并完成最终部署。当前状态以本节为准。

## 2026-11-25 Cloudflare Pages 合成演示与本机测试库脱敏验收

- 部署：Cloudflare Pages 项目 `baoyou-travel-risk-map` 的 `main` 分支成功发布。部署预览：<https://c877a8b7.baoyou-travel-risk-map.pages.dev/>；项目主域：<https://baoyou-travel-risk-map.pages.dev/>。
- 安全边界：远端配置未设置理赔模式、API URL 或理赔令牌；仅配置和风天气服务端密钥。未使用 `.env.example` 作为部署环境文件。公网首页 HTTP 200，`/api/health` 和 `/api/v1/meta` 均报告 `demo`。理赔汇总返回合成地区数据；演示明细仅含 `DEMO-` 合成标识，不含测试库记录。
- 公开提醒快照：由本机公开筛选缓存生成，88 条公开提醒、48 个来源，最近成功同步为 2026-11-25 14:14（北京时间），本次生成状态无同步错误。内容为官网公开信息及每条最多 120 字展示摘要。
- 构建与路由：`npm run build` 通过（Mapbox chunk >500 kB 的既有警告）；`npx tsx --test tests/cloudflare-pages-api.test.ts` 7/7 通过。线上主域首页 HTTP 200；合成汇总返回 34 个区域行。
- 本机测试库只读验收：`npm run claims:check-sqlserver` 连通成功；`npm run claims:check-pilot-api` 返回 `status=ok`、`activeBatch=false`、`stagedPreview=true`、`sourceReadDenied=true`。本机暂存预览 19 条案件中 19 条出险时间完整。此记录不含服务器/登录身份、案号、原始响应或金额。
- 结论：测试 API 接入结果仅以脱敏验收状态展示；测试批次仍未激活/发布。Cloudflare Pages 没有连接本机测试库、没有上传测试理赔数据，也不是生产部署或正式上线。

## 2026-11-25 公开测试批次汇总同步

- 用户明确授权公开本机 SQL Server 测试批次；同意保留 7 条未映射类型问题，并确认复核及数据发布审查已完成。激活/金额批准引用记录为本次用户授权说明，不声称存在外部工单编号。
- 预检批次：60 条纳入、5 条排除，完整结案期间 2020-01-01 至 2025-12-31，7 条未核实；原先未激活。`claims_api` 最小权限检查通过。
- 发布：按既有 `claims:release` 激活成功，`unresolvedAcknowledged=true`，ClaimMoney/CNY/元金额批准已写入审计。迁移 008 补充 `claims_releaser` 对操作锁表的 SELECT；测试库迁移 8/8。
- 静态快照：从 active released batch 生成 34 个地区汇总行。文件仅含元数据与区域聚合，不含案件行、伪名 ID 或来源字段。本测试批次按负责人明确授权不应用地区小样本隐藏；生产 `live` 规则未改。
- Pages 模式：`test-snapshot` 仅服务完整期间/全部类型的全国汇总；案件明细、地区筛选和地理编码关闭，天气入口启用并使用现有和风服务。构建通过，Pages API 专项测试 8/8 通过。
- 部署：Cloudflare Pages `main` 预览 `https://4def815c.baoyou-travel-risk-map.pages.dev/`；主域 `https://baoyou-travel-risk-map.pages.dev/` 已切换。
- 线上验收：主域 health/meta 为 commercial/test-snapshot；固定期间汇总返回 60 件、34 个地区行、总金额 164036245 分；案件明细 404。杭州天气返回 7 天预报，全国天气监测 31/31 代表点。最终版本预览：<https://4def815c.baoyou-travel-risk-map.pages.dev/>。
- 天气导航修复：公开测试快照使用 commercial 元数据，前端原规则会像正式商业版一样强制隐藏天气。现仅对带 `publicTestData` 标记且显式启用天气的快照保留天气入口；正式商业 build 仍关闭天气。build 和 Pages API 8/8 通过；线上新 bundle、测试快照天气标志、杭州 7 天预报及全国 31/31 监测均已验证。最终部署预览：<https://0bd583e3.baoyou-travel-risk-map.pages.dev/>。

## 2026-11-25 地图性能 Phase 1（工作区未提交）

- 报告取证基于线上 bundle；当前源码主要交互组件为 `Workspace`，而非报告命名的 `fz`。当前全国边界文件有 35 个 feature，报告中的 3000+ feature / 200 万次内层迭代不适用于该文件。确认的当前热点是排行 hover state、Mapbox area aggregation，以及一次 effect 同时 `setData` 面区/标签/预警三个 source。
- A 类改动：memo 排行行并稳定回调；列表 hover/focus 由 CSS 显示原 `.is-active` 的三项样式，`MapHandle.highlight()` 调地图 `setFilter`；地图 hover 仍更新排行高亮和滚动；area 聚合按行政区索引，地图指标切换不重建标签/预警 source。抽屉仍挂载，滚动状态、镜头和现有 drawer/blur 动效未动。
- 单元：`npx tsx --test tests/mapbox-areas.test.ts` 7/7 通过，覆盖原有颜色及新增省/市/区警报索引、省级 forecast、隐藏天气不影响理赔填色。
- 浏览器：`npx playwright test tests/mapbox.spec.ts --grep "ranking hover keeps|mobile controls move the threshold legend|closed data drawers cannot scroll|threshold legend slides with the right drawers|navigation and drawers fit desktop" --reporter=line --trace=off` 5/5 通过；另一次隔离运行中新增 hover 样式等价回归 1/1 通过。点击/键盘及原 drawer 状态行为未重写。
- 构建：`npm run build` 通过；Mapbox GL JS chunk 1,928.78 kB 未压缩、545.56 kB gzip，Vite >500 kB 警告仍在，Phase 1 未解决首屏体积目标。
- 完整逻辑测试：`npm test` 116/117 通过；失败为 `tests/claims-import.test.ts:115` 自动激活审计字段断言（期望 `unresolved_acknowledged: true`，实际 `false`），在理赔模块，非本次修改范围。
- 全量 Mapbox UI：17 项中 11 通过、5 因 Mapbox 样式不可用跳过、1 个现有资讯手机元信息布局断言失败（`tests/mapbox.spec.ts:272`）；针对抽屉/图例/视口的 5 项专项通过。
- 截图：本机 before 与 after 均留在 `artifacts/map-performance/`；关键文件为 `before/claims-drawer-open.png`、`before/province-hover.png`、`before/metric-switch-count.png` 与 `after/claims-drawer-open.png`、`after/province-hover.png`、`after/metric-switch-count.png`。before 时 Mapbox 显示 Token 样式错误，after globe 已加载；底图状态不一致导致整屏像素差不能用于证明静止态逐像素一致。hover 的 computed `backgroundColor`、`borderColor`、`boxShadow` 已在相同页面上下文中与 `.is-active` 稳定态逐值比较，回归通过。
- 性能采集脚本 `scripts/measure-map-performance.mjs` 保存 Chrome Trace、Long Task、Event Timing 最大值、FCP/LCP 样本和场景截图。当前 1440×900 本机 Vite preview 的 4G（1.6Mbps/750kbps、150ms RTT）+4× CPU 样本：FCP 22.028s、LCP 45.824s；地图样式请求 `ERR_NETWORK_ACCESS_DENIED`，地图进入错误态。交互样本 Long Task：抽屉开 2 个/1014ms、关 3 个/1110ms、省份 hover 4 个/337ms、切指标 5 个/2501ms（单次最长 1272ms）。这是受限网络下本机开发预览的当前值，不是线上发布构建基线，也不是优化前后可比结论。Event Timing 最大值不是 INP，RAF 回调率不是显示 FPS；优化前后截图的地图加载态不同，整屏 pixel diff 无效。FCP/LCP/INP/FPS 与 Long Task 对照验收均未通过门禁，需可达 Mapbox 样式、固定 API fixture、线上构建与重复采样后重测。
- 门禁结论：代码构建与所选回归通过；静止态截图 pixel diff、FCP/LCP/INP/FPS、地图可交互、heap、真实 4G 首屏仍未验收。没有部署。

### 用户确认后的 B1/B2/C1 修复

- B1：`.mapbox-workspace-active .map-controls` 展开前后固定 `right`，抽屉/控制/资讯打开时用 `translateX(calc(0px - var(--mapbox-drawer-width) - 6px))` 左移。桌面端相对 closed 的目标位移与旧 `right` 相同；保留 `0.22s ease` 时长、Y 居中和其他按钮样式。窄屏抽屉场景仍由原规则隐藏地图控件。
- B2：移除 `src/mapbox.css` 抽屉基础规则中的低优先级 backdrop-filter 声明；玻璃场景在 SDK 未 ready 时将数据抽屉 fallback blur 从 24px 改为 8px，SDK ready 后沿用原来的 none/SDK 光学材质交接。topbar、控件弹层、抽屉颜色/透明度/边框、尺寸及圆角没有改。注意 CSS 同元素声明不是两层叠加；此修复清理的是重复定义并减轻 fallback 采样，不宣称消除了两个独立合成层。
- C1：排行行 React hover/focus 不更新 `Workspace.hoveredCode`，地图仍通过 imperative highlight 接口更新 Mapbox `setFilter`；地图 hover 仍设置行 active 并滚动到可见位置。普通页面、Mapbox 深色回退、浅色 glass 分别让 hover/focus 复用原 active 背景/边框/内阴影。
- 定向回归：`npx playwright test tests/mapbox.spec.ts --grep "ranking hover keeps|drawer avoidance translates|drawer fallback glass|mobile controls move the threshold legend|closed data drawers cannot scroll|threshold legend slides with the right drawers|navigation and drawers fit desktop" --reporter=line --trace=off` 7/7 通过。断言覆盖 hover 样式值相同、桌面控件开合水平移动与原目标一致、right 不再参与过渡、时长不变、glass fallback blur 8px 且不影响 topbar、断点布局与滚动边界。
- 复验：`npm run build` 通过，7/7 mapbox area 单测通过，`git diff --check` 通过；Mapbox chunk 警告及大小保持不变。工作区未提交、未部署。

## 2026-11-25 无人值守理赔同步与 Pages 汇总代理（TRM-CLAIMS-019）

- 完整快照同步已取消异常锁存/人工 resume 路径：失败不会切换活动指针，返回非零并写不含凭据/案件内容的运行摘要；下一次计划运行重新尝试。生产/test 按环境分开 API host、凭据、同步起点和 SQL Server 数据库。
- 网络异常/HTTP 5xx 有限重试最多 3 次。完整窗口必须成功，`TotalCount`、跨窗 `ByReportNo` 唯一性、金额精度/负数、纳入/排除件数与金额对账均通过才进入发布。源端完整权威集合的真实移除可以由新完整快照自动发布，并记录移除数。
- 自动发布安全问题表已逐项限定；已知类型/地点问题可按白名单汇总，未知问题类别阻止新版本激活。首次基线使用一次性获批的完整范围并通过同等校验后可自动激活。自动接受的未核实项以 `unresolved_acknowledged` 发布审计字段记录。
- Cloudflare Pages `live` 模式仅代理 HTTPS Node API 的 meta/省级汇总，固定拒绝明细和省/市/县筛选；Pages 与 Node 两侧均要求服务 Bearer Secret。代理响应由 Pages 端字段白名单重新投影，服务端失败/秘密缺失 fail-closed，不回退虚拟数据。Node API 专用 public route 与用户 SSO 隔离；数据库 API role 仍只允许受抑制汇总过程。
- 无人值守安装器要求域 gMSA、显式绝对 Node 路径、仓库外秘密文件路径，任务以 ServiceAccount 模式运行；尚未在公司服务器注册/执行。
- 验证：`npx tsx --test --test-concurrency=1 tests/*.test.ts` 120/120 通过；`npx tsc --noEmit` 通过；`npm run build` 成功（Mapbox JS chunk >500 kB 的既有警告）；`git diff --check` 通过；安装器和 runner 两个 PowerShell 文件语法解析通过。
- 边界：未调用生产 API、未连接/修改生产数据库、未设置 Cloudflare Secrets、未执行 Pages 部署。生产 API URL/凭据、gMSA/主机、一次性云处理/财务/客户发布/隐私/地图授权尚未提供，故这是已验收代码工作区，不是生产部署或真实数据线上验收。

## 2026-11-24 全国返回全球视角线上对照修复

## 2026-11-24 全国返回镜头平滑拉远

- 用户复核指出上一版使用 `jumpTo`，虽然相机最终正确，但回位过程瞬间跳转，和线上站点的拉远动画不一致。
- 修复为全国状态提交后调用 Mapbox `flyTo`：普通模式 950ms、曲线 1.42、速度 0.8；首次入场仍使用原有 1450ms 推进参数；`prefers-reduced-motion` 时保持瞬时落点。
- 本机 Edge 实测：湖北省稳定镜头点击“全国”后，截图中先出现中间的亚洲地球视角，随后平滑拉远到完整地球；最终 zoom `1.70`，与线上站点视觉一致。代码、文档未提交，未部署。

- 线上基准：在 `https://baoyou-travel-risk-map.pages.dev/` 进入浙江省再点“全国”，层级回到全国，地图显示完整地球、亚洲居中；已留存线上返回结果截图作为本次目视参照。
- 本地复现：进入湖北省后点击“全国”，`data-region-code` 已回到 `100000`，但相机仍停留在省级 zoom `6.26`。此前只断言层级代码，未验证实际相机，不能证明镜头已回位。
- 修复：省级范围转全国时，等 Mapbox 收到提交后的 `code` 状态再同步设定相机，落到线上同款全球镜头 center `[105,25]`、zoom `1.7`、pitch `0°`、bearing `0°`，避免省级转场留下旧镜头。全国 GeoJSON 回来时消费该 camera target，不再自动拟合覆盖。
- 回归：地图容器记录实际 `data-camera-zoom`；Mapbox 双层导航 UI 测试断言下钻后 zoom `>2`、点全国后范围码为 `100000` 且 zoom 回到 `1.7`，并配置输出 `artifacts/screenshots/mapbox-national-after-return.png`。隔离 Playwright 浏览器未能加载 Mapbox 样式，该 UI 用例跳过，因此本次未生成该自动化截图文件。
- 手动浏览器验收：本机 `http://127.0.0.1:5173/` 先回归到湖北省 zoom `6.26`，再点面包屑“全国”；AX 状态确认全国层级，相机实际 zoom `1.70`，截图显示完整地球，视觉与线上基准一致。
- 自动化限制：Playwright Mapbox 场景在隔离浏览器中跳过（Mapbox 样式服务未能在该上下文加载）；本次相机结果由已加载 Mapbox 的本地 Edge 页面实测确认。工作区未提交、未部署。

## 2026-11-24 案件明细日期与范围提示

- 出险时间仅显示北京时间年月日，不显示时分；“最近同步”仍保留原来的年月日和时分显示。
- “案件明细（最多展示最近一年，可按时间筛选缩小范围）”作为统计范围卡片内独立整行显示，并使用不换行样式。
- 增加 Playwright 断言覆盖 `YYYY/MM/DD` 日期格式和范围提示单行样式。`tests/claims-pilot.spec.ts` 未完成：当前 Mapbox 样式不可用，地图区域按钮未渲染，测试未能打开案件弹窗；该环境下未观察到两处修改后的页面状态。
- `npm test` 113/113、`npx tsc --noEmit` 和 `npm run build` 通过；构建仅有既有 Mapbox chunk 体积警告。`Intl.DateTimeFormat` 北京时间输出样例为 `2025/05/06`。

## 2026-11-24 pilot 出险时间快照读取修复

- 根因：pilot 快照重建案件时漏读 `public_record_json.occurredOn`；旧 JSON 缺字段时也没有从专用北京时间列 `dbo.claim_case.occurred_at` 兜底。SQL Server pilot API 角色此前未获该列的读取权限。
- 修复：快照优先用 JSON 中原始 `+08:00` 时间；缺少时由数据库 `occurred_at` 北京时间本地值补为 `occurredOn`。迁移 007 仅授予 `claims_pilot_api` 对该列的 SELECT 权限；来源表权限保持拒绝。
- 回归：含 `CaseTime` 的记录即使 public JSON 缺少 `occurredOn`，仍从数据库列返回正确北京时间；API 响应包含 `occurredOn`。JSON 与数据库列均缺值时仍显示“接口未提供”，不从结案日期或查询范围推算。
- 验证：`tests/claims-import.test.ts` 7/7、`npx tsc --noEmit` 通过；`npm run claims:migrate -- test` 应用 `007_pilot_occurred_at_read.sql`，状态 7/7、pending 0；pilot API 权限与暂存快照只读检查通过。pilot 服务重启及当前页面真实响应验收仍待完成。

## 2026-11-24 全国面包屑返回默认地图视角

- 面包屑“全国”复用顶栏地图标题的回家动作：清除地区范围并调用 Mapbox `home()`。Home 操作登记全国 camera target，使全国 GeoJSON 刷新后不再以异步边界 fitBounds 覆盖默认全国镜头。
- 此处原记载的 `zoom 0.45 / pitch 52°` 后续证实不符合线上全球视角，且没有验证实际相机；该方案已被本文件顶部的“全国返回全球视角线上对照修复”取代。
- `tests/mapbox.spec.ts` 的 Mapbox 全国/省级导航回归包含返回全国后的 `data-region-code=100000` 断言。当前 Mapbox 样式 Token 无法加载时该集成场景按外部服务条件跳过，因此本次只完成构建和逻辑测试，真实镜头需要有效样式服务复验。

## 2026-11-24 全国面包屑镜头返回

- 面包屑全国入口复用顶栏回家动作，`MapboxMapView.home()` 设定目标全国镜头；全国 GeoJSON 返回后消费该目标，不用自动 fitBounds 改写初始全国视角。
- 导航回归在 `tests/mapbox.spec.ts` 的 Mapbox 双层导航场景断言点击“全国”后范围代码回到 `100000`。该场景需要可用 Mapbox 样式 Token；当前环境 Token 被拒时跳过，无法在本机实测真实镜头像素。

## 2026-11-24 外部 API 故障降级（TRM-RELIABILITY-001）

- 元数据 API 返回 503 时，浏览器使用同源静态行政区字典打开只读地图壳层，显示重连入口；理赔、天气、资讯和全球地理编码业务请求均未发出。另验 401 不触发回退，以及从 503 壳层重连后收到 401 会退出降级模式显示授权错误。
- 全国天气全量代表点失败时，UI 显示预报/预警查询不可用，且不显示“暂无重点天气”或“当前没有预警”。预报端点失败时，已成功的官方预警仍正常显示。
- 全国与地区预报最近成功数据只在保质期内回退并标记 stale；全国部分刷新保留失败代表点的旧成功值并报告失败点；过期官方预警不回退显示。全量刷新失败在单实例内冷却 30 秒。
- 天气失败日志使用结构化 `weather_refresh_failure` 事件，仅记录 feed、地区编码或失败点位数、复用缓存计数和观察时间，不包含凭据及供应商原始错误正文。
- 验证：串行全量逻辑测试 `npx tsx --test --test-concurrency=1 tests/*.test.ts` 112/112 通过（含结构化失败日志）；`npx playwright test tests/weather-scroll.spec.ts --trace off --reporter=line` 6/6 通过；`npx tsc --noEmit`、普通 `npm run build`、`npm run build:commercial` 及商业制品检查通过（Mapbox chunk >500 kB 为既有警告）。此前保留 trace 的重复运行因并发产物 `ENOENT` 在 teardown 报错，关闭 trace 后套件完整通过。
- 边界：工作区改动未提交，未部署；内存缓存不跨实例或重启；尚未接入监控告警、业务 SLO、共享缓存及生产恢复演练。

## 2026-11-24 Mapbox 单一地图引擎（TRM-MAP-003）

- 移除 SVG 基础地图切换、ECharts renderer 及 SVG 专属地图 UI 回归；Mapbox 继续使用共享理赔统计、地区筛选与导航接口、本地 GeoJSON。
- `npm test`：112/112 通过。`npm run build`：通过；Mapbox GL JS 产物仍有大于 500 kB 的 chunk 体积警告。`git diff --check`：通过。
- 全量 Playwright `npm run test:ui -- --trace=off`：21 项通过、6 项跳过。其中 5 项真实地图镜头/导航场景因当前 Mapbox 样式 Token/服务不可用跳过，另 1 项本机 pilot 流程因未设置 `CLAIMS_PILOT_URL` 跳过。其余 Mapbox UI 通过，`?map=svg` 路由回归通过。
- 首轮 Playwright 遇到 trace 临时文件 `ENOENT`，关闭 trace 后全量运行通过；移动端抽屉边界和商业 UI 断言已调整为实际 DOM/视口约束。
- 修复并稳定理赔暂存预览单测：原断言按 `display_id` 排序结果的数组首项假定输入首条案件；现改为通过稳定案件 ID 定位后检查金额。定向测试通过。
- 状态：工作区未提交，不代表线上部署或发布。

## 2026-11-23 本机暂存批次直接预览

- 本机 `APP_MODE=pilot` 启动时优先显示最新未发布批次；无未发布批次时读取已发布活动批次。展示路径仅从案件脱敏表读取，不触碰活动指针或发布审计。
- 页面提供“本机预览：当前显示最新接入的暂存批次，尚未审核发布，不代表线上数据”提示。Vercel Preview、commercial 与 production 使用原发布门禁。
- 新增自动化测试验证选取最新暂存数据且活动指针仍指向先前批次。`npm test` 108/108 通过；`npx tsc --noEmit`、`npm run build` 通过（保留 Mapbox 大 chunk 警告）。本机 `claims:check-pilot-api` 返回 `activeBatch: false`、`stagedPreview: true`、`claims: 19`、`sourceReadDenied: true`。
- `CLAIMS_PILOT_URL=http://127.0.0.1:5173 npx playwright test tests/claims-pilot.spec.ts --reporter=line`：1/1 通过，包含“本机预览 · 未审核”提示和案件明细回归。

## 2026-11-23 自动同步代码与 pilot API 只读权限验收

- `npm run claims:setup-test-db` 幂等复跑报告 `migrations: 6, pending: 0`，补齐 5 个 contained users 的本地忽略配置；未修改案件批次或活动指针。
- `npm run claims:check-pilot-api`：通过。`claims_pilot_api` 可读取活动快照所需的指针、批次元数据和脱敏案件列；来源记录读取被拒；当前活动批次为空，但本机预览读取最新暂存批次成功，返回 19 条案件。
- `npm test`：106 项通过；新增自动同步定向组 41 项通过。`npx tsc --noEmit`：通过。`npm run build`：通过；保留 Mapbox 大 chunk 警告。`git diff --check`：无空白错误；PowerShell 任务安装器语法通过。
- 未执行：未激活当前未发布批次，未注册 Windows 计划任务，未重新请求外部 API；真实同步需要先完成人工基线复核、独立发布和批准配置。

## 2026-11-23 本机 dev 等待基线启动验证

- 修复没有活动批次时 `server/app.ts` 可选快照的 TypeScript 类型错误；pilot 模式在数据库没有已审核活动基线时仍启动 API，不创建演示快照作为回退。
- 回归测试确认 `/api/health` 返回 `awaiting-reviewed-baseline`，`/api/v1/meta`、`/api/v1/risk/summary` 和 `/api/v1/risk/claims` 均返回 503 及人工复核提示，不泄露暂存或演示案件。
- `npm test`：107/107 通过；`npx tsc --noEmit`：通过；`npm run build`：通过（Mapbox 页面 chunk 大于 500 kB 的既有警告）。
- 本机 `npm run dev` 端到端确认通过：Vite `http://127.0.0.1:5173/` 返回 200，页面标题为“全国旅行风险地图 · 保游网”；pilot API `http://127.0.0.1:8787/api/health` 返回 200 和 `awaiting-reviewed-baseline`，`/api/v1/meta` 与 `/api/v1/risk/summary` 返回 503。浏览器在临时验证端口 5174 显示相同构建的人工复核提示，无空白页；标准端口 5173 通过 HTTP 页面检查。
- 未激活批次、未注册计划任务、未重新请求外部 API。

## 2026-11-23 理赔累计自动同步实现（未连接真实 SQL/API）

- 新增 `claims_pilot_api` 列级最小只读角色迁移、自动同步暂停状态表迁移、SQL Server 角色检查入口和使用该账号加载已发布活动快照的 API 路径。旧公司 API 人工基线允许由现行独立 reviewer/releaser 工作流处理；自动发布仅接受当前流程版本、无问题批次且金额批准与 ClaimMoney 定义完全匹配。
- 新增完整历史累计同步 runner：请求范围在 7/30/90/180/365 天边界分段，保存不可冒充逐单结案日的内部窗口边界；完整验证源总数、案件编号唯一性、件数/金额对账和历史记录保留后才会发布。清洁批次自动激活；异常、空结果、来源变化或失败写入脱敏运行摘要并锁存暂停，独立 releaser 携变更号恢复。
- 地点/类型人工复核只在原始字段未变化时继承，保留原始复核批次/人员/变更引用。默认统计为完整历史，预设窗口按完整 API 查询窗口聚合；案件明细只返回最近 365 天且不返回内部窗口字段。
- 定向验收：同步/导入/窗口/查询/API 客户端 41 项通过；全量 `npm test` 106 项、`npx tsc --noEmit`、`npm run build`、`git diff --check` 通过。本记录尚未代表浏览器视觉检查、真实定时任务端到端验收或 Windows Event Log 实际写入验收。
- 当前未做：未激活当前未发布批次，未注册 Windows 计划任务，未重新请求外部 API；负责人仍需完成基线异常复核、独立激活、金额批准和每日时刻确认。

## 2026-11-20 本机 SQL Server 理赔测试库初始化

- 项目负责人批准后，在本机 SQL Server 2025 Evaluation 实例启用 contained database authentication；变更前已确认实例没有 `TRM_Claims_Test` 以外的用户数据库。负责人随后在 SSMS 将混合认证切换结果验收为 `SERVERPROPERTY('IsIntegratedSecurityOnly')=0`。
- `npm run claims:setup-test-db` 创建 `TRM_Claims_Test`、应用 3/3 份迁移并创建四个最小权限角色；幂等复跑通过并报告 `pending: 0`。只读查询确认 10 张 dbo 表、3 条迁移记录、4 个角色、0 个暂存批次。
- 初始化过程中发现并修复 SQL Server 参数名 `@p1` 冲突、`claim_active_dataset` 未投影财务批准引用列、第三份权限迁移多对象语法以及 `pending` 摘要计数。只读参数化查询直连和事务探针通过。
- 首次使用 contained `claims_api_user` 登录曾被 SQL Server 18456 拒绝；项目负责人随后在 SSMS 将 `SERVERPROPERTY('IsIntegratedSecurityOnly')` 验收为 0。四个 contained users 均可连接；API 角色读取空活动视图成功、读案件底表被拒；无活动批次时汇总过程按预期返回无发布数据错误。测试 API 凭据及数据/调用/HTTP 传输批准引用仍缺；未请求外部 API、未导入案件、未激活批次。
- `npm test`：94 项通过；`npx tsc --noEmit`：通过。

## 2026-11-20 理赔 API 首次受控联通

- 项目负责人明确授权使用接口文档中的测试客户端凭据，通过 HTTP 请求 `agw-admin-test.51baoy.com`，查询 2026-11-19 00:00 至 2026-11-20 00:00（北京时间，结束边界不含），结果只允许写入本机 `TRM_Claims_Test` 的未激活批次。
- 拉取命令收到业务成功的空响应并输出 `totalCount: 0, staged: false`；未创建批次。随后 SQL Server 只读复核确认 3 条迁移记录、0 个暂存批次、0 条案件。
- 进程在成功空响应输出后退出时出现 Node/Windows libuv 原生断言 `!(handle->flags & UV_HANDLE_CLOSING)`；因此接口请求成功且空结果已观察到，但进程退出状态异常，不能将本次记录为端到端无错误通过。未重试，避免重复调用。

## 2026-11-20 理赔历史区间分段拉取

- 项目负责人要求查询 2026-01-01 至今，并明确授权测试 HTTP 请求与仅写本机 `TRM_Claims_Test` 未激活批次。采用结束边界 2026-11-21 00:00（北京时间，不含），完整包含 2026-11-20。
- 单个长区间数据请求超时且未写数据库。随后将实时拉取调整为最多 30 天的连续不重叠窗口，响应仅在内存合并；全部窗口成功及全局 `ByReportNo` 唯一性校验通过后才生成一个完整批次。
- 11 个窗口成功，接口返回 20 条；规范化后 19 条境内候选暂存、1 条排除、1 条含待复核问题。批次版本：`93d41ed89e175292aeeae4f520ab6acbf42830ee5d818095a7294d3435bf5f1f`。未激活、未发布。
- SQL Server 只读复核：20 条源行、19 条案件记录、无发布审计、无活动批次指针。此次长区间分段请求正常退出；原始响应未写文件。

## 2026-11-20 CaseTime 独立存储

- API 规范化现将 `CaseTime` 校验并转为带 `+08:00` 的 `occurredOn`；写入 `dbo.claim_case.occurred_at`，SQL Server 列使用 `datetime2` 并存储北京时间本地值。结案查询/统计仍只采用批次结案范围，不使用 `CaseTime` 推算 `closed_on`。
- SQL Server 迁移新增列并为新数据写入；为保证旧版 ODBC 已按 UTC 存储的时间仍以北京时显示，追加迁移把 datetimeoffset 按 `+08:00` 转成本地 datetime2。旧批次无原始 CaseTime 的记录保留 NULL，不推算。
- 原有响应摘要哈希不变，首次重拉命中旧幂等批次后没有覆盖不可变数据；处理流水线版本升至 `claims-map-2026-11-20.1`，再次拉取生成新版未激活批次 `582a7085543972bffd926e7af720a114310c09929205bd5cdf6d6bffe5703438`。19/19 暂存案件 `occurred_at` 非空，和 `public_record_json.occurredOn` 表示同一时刻；列类型 datetime2、北京时间范围 2024-04-17 10:02:00 至 2026-08-27 11:17:00。截图样例匹配 `2025-05-06 00:00:00`。
- 新旧批次均未发布或激活。接口/导入定向测试 9 项通过；全量 `npm test` 95 项通过；`npx tsc --noEmit` 及 `git diff --check` 通过。

## 2026-11-20 理赔明细展示出险时间

- 案件明细在公司 API 批次显示 `CaseTime` 对应的“出险时间”，使用 Asia/Shanghai 时区格式 `YYYY/MM/DD HH:mm`；表格统计范围说明继续显示“按结案日期”。两个日期含义分开呈现。
- 对缺少 `CaseTime` 的旧批次，不从结案查询区间推导出险时间，日期格保持“接口未提供”。旧不可变批次本身没有被修改。
- `CLAIMS_PILOT_URL` 环境下的专项 Playwright 新增列名、统计范围和日期格式断言，使用合成 CaseTime 响应的专项 Playwright 1 项通过（含缺少 CaseTime 但有 closedOn 时仍不推算出险日期）；未激活或读取公司测试批次。

## 2026-11-23 理赔 API 再次受控拉取

- 负责人批准本机专用暂存继续使用测试接口；代码门禁调整为本机测试库不要求云处理审批引用，但仍要求数据分类/处理批准和 HTTP 传输批准，且固定只写未激活批次。
- SQL Server 只读预检通过；发现测试库缺少当前代码需要的 006 迁移列，迁移脚本按 SQL Server 编译批次修正后应用成功，迁移状态为 6/6、pending 0。
- 按结案时间查询 2026-01-01 至 2026-11-24 00:00（北京时间，结束不含），11 个窗口返回 20 条；新批次 `777899b41d1010bffc4421a052f519e820894a12b985569dc9ac18042c3b94a9` 写入 19 条案件、排除 1 条、待复核 1 条，19/19 条有 `occurred_at`。
- 批次金额：源记录 12,162,306,089 分，纳入案件 12,157,953,644 分；无发布审计、无激活记录，当前活动批次为空。首次落库失败因迁移缺列，事务已回滚且未留下半批数据。
- 本次相关定向门禁测试 12 项通过；全量测试另有 1 项 PGlite closed-window 断言失败，原因是测试期望值与当前区间列存储实现不一致，和本次 SQL Server API 拉取无关。TypeScript 与 diff 检查通过。

## 2026-11-19 Mapbox 首次入场推进镜头

- 首次进入或刷新 Mapbox 全国地图时，从带俯角的远景推进到全国最终视角；省级/城市镜头导航不复用首次入场状态。
- `prefers-reduced-motion: reduce` 下直接落到最终视角。
- `npx tsc --noEmit`、`npm test`（102 项通过）、`git diff --check` 通过；专项 Playwright 已在隔离临时目录运行，但本机配置的 Mapbox Token 被地图样式服务拒绝，镜头断言按规则跳过。配置有效 Token 后需复跑浏览器专项。

## 2026-11-16 本机天气服务恢复

- 现象：`localhost:5173` 的杭州地区预报、全国预报及官方预警接口均返回 502。`.env` 中 Host/Key 均已配置；在受限启动环境中 Node.js 直连和风时连接被拒（`EACCES`），不是凭据或上游服务故障。
- 处理：在允许出站 HTTPS 的运行环境中重启本机 API，保留 5173 Vite 页面及其代理配置；未修改业务代码或天气凭据。
- 验证：经原地址 `127.0.0.1:5173` 验收，杭州返回 7 天预报，全国返回 31/31 个预报点及 31/31 个预警点，均 HTTP 200；低影响预警过滤后显示 6 条，失败点为 0。和风请求日志分别为 HTTP 200。
- 浏览器验收：430×950 视口打开天气面板后两条全国天气请求均 HTTP 200；页面显示 7 个预报日和 6 条当前官方预警。

## 2026-11-13 Vercel Preview 全球地点搜索

- 原 Preview 的 `/api/v1/geocode?q=Tokyo` 返回 Vercel 平台级 `404 NOT_FOUND`；前端吞掉接口异常并显示“未找到匹配目的地”。Mapbox Preview Token 已配置。
- 新增 `api/v1/geocode.ts` 显式函数入口后，直接接口返回东京坐标及匹配结果，页面输入 `Tokyo` 显示“东京 / 日本东京都东京”等全球目的地。
- Vercel Preview 函数日志中 `/api/v1/geocode` 返回 HTTP 200（约 9–19 毫秒）；部署为 READY，Vercel Authentication 保护开启。地点搜索和定位不等同于境外理赔、天气或风险数据接入。

## 2026-11-13 Vercel Preview 全国天气接口

- 浏览器在最新 Preview 打开 Mapbox 天气图层后，全国重点天气列表及当前官方预警均成功展示：12 个重点点位、7 个预报日、11 条有效官方预警；杭州单城市七天预报同时显示。
- Vercel Preview 函数日志：`GET /api/v1/weather/national` 返回 HTTP 200（约 2.2 秒），`GET /api/v1/weather` 返回 HTTP 200（约 289 毫秒）。修复前，全国子路径返回平台级 `404 NOT_FOUND`，未进入 Express 应用。
- 原因：Vercel 将天气父路径和全国子路径分别映射为函数；补充 `api/v1/weather/national.ts` 显式入口后恢复请求。部署保持 Preview 与 Vercel Authentication 保护。

## 2026-11-12 Mapbox 阈值图例随右侧抽屉移动

- 桌面浏览器回归检查理赔及资讯抽屉：图例整体连同刻度标签滑至抽屉左侧，关闭后回到原位；移动端打开地图控制时图例移到左侧空白地图区域。
- 移动端资讯面板底边为 Mapbox 版权控件预留空间，分页和来源 footer 保持在面板内部可见。
- `tests/mapbox.spec.ts` 专项 Playwright 用例验证两个抽屉的开合、图例位置和资讯底部区域。

## 2026-11-12 Mapbox 理赔图层弹力丸开关

- `npm run build` 通过；Vite 保留既有 Mapbox 大 chunk 提示。
- 5173 页面浏览器检查：开关可访问名称和 checked 状态同步；Space、Enter、点击各切换一次；开关外框及轨道实测 54×24px，内层无溢出。
- IntersectionObserver 离屏时暂停动画；Mapbox 控制区只渲染一个弹力丸实例。焦点样式由 `:focus-visible` 提供。

## 2026-11-12 Mapbox 天气风险弹力丸开关

- 天气风险开关复用 Base UI 受控根节点和 StretchPillToggle 视觉层，保留与理赔热力互斥的状态回调，使用青绿色轨道。
- 5173 页面浏览器验证：Tab 可从理赔热力开关移至天气风险开关，焦点轮廓可见；Enter、Space 和点击均正确同步 `aria-checked` 及互斥图层状态。
- 外框实测 54×24px，弹力丸轨道 54×23.98px，滚动尺寸为 54×24px；`npm run build` 通过，保留既有 Mapbox 大 chunk 提示。

## 2026-11-11 城市推进后弹出报案明细（TRM-MAP-002）

- `npm run check` 通过：63 项逻辑测试、TypeScript 检查及 Vite 构建。
- 浏览器专项 9 项覆盖省级/城市明细、SVG 地图实际点击洛阳、镜头推进及关闭后保留视角、Mapbox 城市排行、重复打开、分页、手机减少动画、预报联动及省级地图导航；修正 SVG 测试误选不可见路径后复跑通过。最终 Mapbox 桌面/手机两项增加边界加载等待和分页断言后再次通过。
- 实际数据：洛阳市明细 88 件，合计金额与河南省汇总中的洛阳统计一致；请求保留当前日期、案件类型和省市编码，未请求洛阳区县边界。省级摘要仍打开河南全省明细。
- 已查看桌面与 390px 手机弹窗截图，标题显示洛阳市，路径显示河南省 / 洛阳市；截图保存在 `artifacts/screenshots/luoyang-city-claims-*.png`。
- 本次未重跑完整 UI 套件；以前完整套件的未通过记录仍保留在下方。

## 2026-11-11 过滤低影响官方预警

- Mapbox 全国天气面板请求 `weather/national?excludeSeverity=minor`，页面和接口响应过滤 `minor`（“影响较低”）记录，其他等级正常展示；默认不带筛选参数的接口仍返回全部等级。
- `tests/weather-api.test.ts` 校验低影响筛选、默认全量响应和非法等级参数；筛选在聚合缓存之后执行，不减少上游代表点请求次数。

## 2026-11-11 官方预警缓存失效时点

- 官方预警缓存边界按北京时间 06:00、08:00、10:00、14:00、16:00、20:00、次日 00:00 计算；24:00 表示次日 00:00。
- 这些时点是缓存过期边界；过期后仅在下一次天气请求到达时拉取，不会由后台定时器主动请求。
- `tests/national-weather.test.ts` 校验北京时间 06:00、08:00、20:00、次日 00:00 边界；`npm test` 63 项通过。
- `npm run build` 通过；Mapbox 页面 chunk 大于 500 kB 的既有提示。

## 2026-11-11 全国七天预报每日缓存

- 七天预报缓存于下一个北京时间 00:00 过期；官方预警缓存于 06:00、08:00、10:00、14:00、16:00、20:00、次日 00:00 过期，均由过期后的首个请求触发更新。
- `tests/national-weather.test.ts` 验证缓存时点边界及午夜更新；全量 `npm test` 63 项通过。
- `npm run build` 通过；Mapbox 页面 chunk 大于 500 kB 的既有提示。

## 2026-11-10 官方预警长正文折叠

- 正文超过 120 个字符时只显示前 120 个字符和展开图标；点击后显示全文，图标可再次收起。
- `tests/weather-scroll.spec.ts` 使用长正文样例验证 120 字符折叠、展开全文及再次收起；专项 Playwright 2 项通过，`npm run build` 通过（Mapbox chunk 大于 500 kB 的既有提示仍存在）。

## 2026-11-10 官方预警卡片文字字号统一

- 官方预警卡片标题、正文和时间信息分别与重点天气卡片对应层级统一为 12px、10px、9px。
- `tests/weather-scroll.spec.ts` 增加卡片文字计算字号断言。

## 2026-11-10 天气面板分区标题字号统一

- “当前官方预警”和“保游提示未来 7 天重点天气”均使用 14px 标题字号。
- `tests/weather-scroll.spec.ts` 增加计算字号回归断言；本次变更执行逻辑测试与构建验证。

## 2026-11-10 Mapbox 天气来源说明左对齐

- Mapbox“未来 7 天”模块中的和风天气来源说明已左对齐。
- `tests/weather-scroll.spec.ts` 校验来源说明可见且计算后的 `text-align` 为 `left`。
- 专项 Playwright 与 `npm run build` 在本次变更后执行验证。

## 2026-11-10 全国天气面板标题层级调整

- Mapbox 全国天气面板移除“全国天气风险”标题及代表点查询说明，将“保游提示未来 7 天重点天气”提升为面板首个大字号标题。
- `npx playwright test tests/weather-scroll.spec.ts --reporter=line --trace=off`：1 项通过；`npm run build`：通过（保留既有 Mapbox chunk 大于 500 kB 提示）。

## 2026-11-10 重点天气图标背景块移除

- Mapbox 重点天气卡片的图标容器背景透明、内边距为 0，仅展示 SVG 图标。
- `npx playwright test tests/weather-scroll.spec.ts --reporter=line --trace=off`：1 项通过；`npm run build`：通过。

## 2026-11-10 QWeather 图标资源接入

- 和风预报 `conditionCode` 映射到 `public/weather/qweather-icons/` 同编号 SVG；没有代码或资源加载失败时回退到语义图标。
- `npm test`：61 项通过。`npm run build`：通过；Mapbox 页面 chunk 仍有大于 500 kB 的既有提示。

## 2026-11-10 Mapbox 全国天气面板滚动修复

- 全国天气风险面板现在由面板自身统一处理纵向滚动，预测重点天气列表不再单独截留滚轮。
- 滚动回归：`npx playwright test tests/weather-scroll.spec.ts --reporter=line`，1 项通过；滚到面板底部后“当前官方预警”可见。
- 全量逻辑测试：60 项通过；构建通过。

## 2026-11-10 Mapbox 官方预警卡片可读性修复

- 官方预警卡片背景与“未来 7 天”预报卡片统一，液态玻璃加载完成态也保持相同最终计算样式。
- `tests/weather-scroll.spec.ts` 同时校验官方预警卡片与七天天气模块的背景色、背景图和内阴影一致；专项 Playwright 通过，构建通过。

## 2026-11-10 官方预警严重程度中文化

- 官方预警 `minor/moderate/severe/extreme` 显示为“一般/较重/严重/极端”；未知等级显示中文颜色名称或“未知等级”。
- 原有预警颜色仍由和风返回的 RGB 值控制；专项 UI、60 项逻辑测试和构建均通过。

## 2026-11-10 未来重点天气提示文案与颜色

- 标题改为“保游提示未来 7 天重点天气”。
- 液态玻璃主题下标题使用深青色，专项 UI 断言验证标题文案和计算颜色均正确。

## 2026-11-10 官方预警文案与严重程度排序

- 官方预警文案改为“影响较低 / 中等影响 / 严重影响 / 极端影响”。
- 服务端按 `extreme > severe > moderate > minor > unknown` 排序，同级按预计失效时间升序；新增测试覆盖不同严重程度的排序。
- 专项 Playwright 通过；逻辑测试 61 项通过；构建通过。

## 2026-11-10 官方预警卡片图标

- 每条官方预警标题前显示告警图标，图标沿用该预警的官方 RGB 颜色。
- `tests/weather-scroll.spec.ts` 校验预警卡片标题图标存在；专项 UI、逻辑测试和构建均通过。

## 2026-11-10 官方预警图标填充

- 告警图标使用官方颜色的 18% 填充和 2.25px 描边，提升视觉鲜活度并保留感叹号细节。
- UI 回归校验图标可见、存在非空填充且透明度正确；逻辑测试 61 项通过，构建通过。

## 2026-11-10 天气 SVG 图标颜色

- 外部和风天气 SVG 通过类型滤镜显示对应颜色，解决 `<img>` 加载 SVG 时无法继承 `currentColor` 导致的黑色图标问题。
- 天气面板 UI 回归校验和风图标存在非空颜色滤镜；专项 UI、逻辑测试和构建均通过。

## 2026-11-10 官方预警卡片与内容图标

- 官方预警卡片与“保游提示未来 7 天重点天气”卡片统一渐变、圆角和阴影样式。
- 预警图标根据标题和描述匹配天气类型；例如“空气重污染”使用雾图标，暴雨使用降雨图标，大风使用风图标。
- 专项 UI、61 项逻辑测试和构建均通过。

## 2026-11-10 移除重点天气数量提示

- 全国天气面板不再显示“还有 N 项重点天气”提示。
- UI 回归确认该文案不存在，重点天气列表和官方预警仍可正常滚动浏览。

## 2026-11-09 和风全国预测与官方预警接入

- Mapbox 全国天气面板分开展示 31 个大陆省级代表点的七天预测重点天气及当前有效官方预警；基础 SVG 地图天气仍为虚拟数据。
- 预测“极端天气/重点关注”使用项目自有阈值；官方预警沿用和风返回的严重程度、颜色及发布内容，不合并等级。地图上预测风险填色和官方预警点位分图层。
- 生命周期处理涵盖生效/失效时间、更新替代和取消；相同预警 ID 按代表点合并。结果仅表示代表坐标附近，不能代表省域全覆盖。
- `npm test`：60 项通过。`npm run build`：通过；Mapbox 页面 chunk 仍有大于 500 kB 的构建提示。
- 通过本机 `127.0.0.1:5173` 的全国天气接口完成一次真实联调：预报与官方预警各 31/31 点成功，返回 35 项预测重点天气、16 条当前有效官方预警；这是单次请求结果，不代表生产容量或持续可用性。
- Mapbox 专项 Playwright 测试未通过：页面在断言既有品牌图片 `/brand/baoyou-logo-ai-transparent.png` 时失败，该资源在当前工作区缺失；未运行到天气面板断言，因此本次没有获得浏览器端天气全流程验收证据。项目方此前确认实际 Mapbox 底图正常显示。
- 当前工作区未提交，尚未进行生产部署、套餐容量验收和真实生产环境全链路验收。

验证日期：2026-11-09。环境：本机开发工作区。

## 2026-11-09 和风天气每日预报 PoC

- 新增服务端和风天气每日预报 v1 适配器，现有地区代表坐标映射为七天 `ForecastDay`，仅在服务端通过 `X-QW-Api-Key` 认证。
- 55 项逻辑测试通过；`npm run build` 通过。构建提示 Mapbox 页面 chunk 大于 500 kB。
- 使用项目方提供的 API Host/Key 请求杭州一次，成功返回 7 天预报和 1 条归因信息；凭据未放入 URL、前端构建或仓库。
- 原始 PoC 阶段预报卡片展示和风来源及响应归因链接、代表坐标范围；后续范围调整与全国双链路接入见本文件前两节。
- 浏览器检查：项目方反馈 Mapbox 底图正常显示；天气卡应在 Mapbox 天气抽屉中显示 7 个预报日、来源链接、原始归因 URL 和代表坐标说明，地图风险情景仍明确标为虚拟。当前本机自动化环境曾出现 Mapbox 初始化等待超时，未作为产品故障结论。
- 商业授权由项目方确认；调用量、缓存策略、生产部署密钥和生产验收仍待完成。

## 2026-11-09 天气接入范围调整

- 按项目方要求，和风真实预报限定在 Mapbox 天气抽屉及 Mapbox 区域详情；SVG 基础地图的七天预报与区县详情继续请求虚拟数据（`source=demo`）。地图风险图层本身不变。
- 新增路由测试验证显式演示来源不会调用天气供应商；UI 测试分别核验 SVG 使用演示来源、Mapbox 使用供应商默认来源。
- 本机 Chrome 请求记录核验：`?map=svg` 的地区预报使用 `source=demo`；`?map=mapbox` 的地区预报不带该参数；两种视图的无城市风险情景请求均继续返回虚拟数据。
- 本节的范围调整覆盖同日原 PoC 记录中基础 SVG 卡片显示和风真实预报的部分；原记录保留为调整前的验证快照。

验证日期：2026-09-18。环境：Windows、Node.js 24.14、Chrome，全部业务数据为虚拟数据。

## 参考图视觉改造

- 增加蓝白山水主题、宽排行侧栏、放大天气气泡、地图厚度与阴影、南海小窗；背景是本地矢量插画，并非参考图中的写实原图，也不是完整三维地形。
- `npm run check`：15 项测试和 TypeScript/Vite 构建通过。新增真实地图格式测试，确认 34 个省级节点保留、原始坐标不被修改，南海小窗兼容 Polygon/MultiPolygon 并生成所有源环。
- 7 个现有 UI 场景回归通过；新增专项场景验证地图深度层在按钮缩放、滚轮、拖动后与表层对齐，南海小窗可进入海南，390px 下天气气泡无互相重叠。
- 最后一轮完整 UI 回归中，新增场景在浏览器关闭、写入跟踪文件时遇到 `ENOSPC`（C 盘空间不足）；关闭跟踪后执行 `npm run test:ui -- -g 'map depth' --trace off`，该场景重跑通过。8 个场景均有通过记录，最终并非一次完整运行全绿。
- 实际查看 1536×1024 首页和 390×844 手机全页截图；手机地图上移为图例留白，天气图标避让标签及固定控件。最终参考尺寸截图为 `artifacts/screenshots/reference-desktop.png`、`reference-mobile.png`。
- 未接入出境地图、真实理赔或天气数据；保留原有数据语义，不将理赔金额改称风险评分。

## 通过的检查

- TypeScript 检查、Vite 构建通过。地图引擎与 SVG 渲染器分包，按区域加载地图资源。
- 13 项服务端/数据与聚合测试通过：跨级汇总、分币精度、类型与时间过滤、排序分页、直辖市、空数据、参数验证、虚拟数据地域映射、天气时间及生产模式拦截；预警聚合守恒、最高等级、区县点位、偏移避让、日期有效期与持续天数去重。
- 7 个端到端场景通过：真实 SVG 地图点击并下钻到西湖区；类型筛选、金额排序、放大复位；北京直接进入区县；390px 窄屏、减少动画和弹窗焦点；快速导航、空数据、资源缺失、接口失败重试；地图悬停排行定位、七天悬浮卡片、独立天气开关、详情抽屉、聚合点展开、容器尺寸变化、天气失败时保留理赔层。最终视觉微调后追加重跑移动端、悬浮卡片、天气展开 3 项均通过。
- 已打开生成的桌面首页、手机首页、地区悬浮卡片、天气抽屉与区县点位展开截图进行视觉核对。ResizeObserver 按完整地图边界自适应，不裁掉离岛；全国仅显示部分大省名称，天气图标采用独立 SVG 覆层与偏移引线。手机卡片减高，图标扩大候选避让范围以消除重叠。
- 此前依赖安装时 npm audit 为 0 个已知漏洞；本次未修改依赖，也未重新执行安全审计。

截图位于 `artifacts/screenshots/`：home-desktop、home-mobile、province、city、district、district-mobile、region-tooltip、weather-drawer、weather-expanded。端到端 HTML 报告位于 `artifacts/report/`。

## 明确未验证 / 未实现

- 页面用户登录不在本项目范围；生产网络访问边界、真实理赔、天气供应商均未验收，不含真实凭据。
- 未做实际移动设备、多浏览器兼容、真实生产网络、10 万用户规模压测、安全渗透或商业授权审核。
- DataV 来源资源可能滞后；当前行政区划数量仅反映下载快照。无下级资源节点明确显示缺失。
- 浏览器连接器当时不可用，页面检查通过本项目 Playwright 启动的独立 Chrome 测试完成。
- 没有发布公网链接；预览仅限当前电脑 localhost。
# 2026-09-20 Loca 对比接入

- 现有 ECharts SVG 保持默认，新增独立 Loca 2.0 方案入口；原地图组件及原边界源文件未修改。
- 15 项现有数据/聚合测试通过；TypeScript 与 Vite 构建通过。
- 11 项浏览器测试通过：原有 9 项场景，加无 SDK 时切换仍保留地区/指标/天气状态，以及模拟 SDK 的首次异步绘制、全国→浙江→杭州→西湖详情、拾取参数、聚合缩放、指标切换不重置镜头、数据源释放。
- 模拟 SDK 测试不验证真实高德渲染。2026-09-20 使用用户提供的本机 Key 完成真实 SDK 全国→浙江→杭州桌面视口验收，并保存 `loca-national-desktop.png`、`loca-zhejiang-desktop.png`、`loca-hangzhou-desktop.png`；没有使用他人的 Key 或伪造真实高德截图。
- 真实 SDK 专项通过：地图点击浙江、排行下钻杭州、西湖区详情、指标/天气开关、A/B 保留状态、按钮缩放后天气位置变化、390px 手机无横向溢出及镜头重算。保存桌面三层和手机全国/杭州截图，并检查地图截图的蓝色图层像素非空。
- 11 项常规浏览器回归通过，真实网络专项默认跳过并独立显式运行；15 项数据测试与 TypeScript/Vite 构建通过。尚未验收真机性能、拖动/旋转/俯仰专项、生产 CSP、GCJ-02 精确对齐或全国所有省市。
- 费用、配置和后续验收范围见 [LOCA.md](LOCA.md)。未购买或开通收费服务。
# 2026-09-23 天气底色专项

- 默认 SVG 地图按省、市、区县最高天气风险等级填色；悬停保持等级色，关闭天气恢复理赔热力。
- `npm run check`：23 项数据测试及 TypeScript / Vite 构建通过。
- `npx playwright test tests/weather-fill.spec.ts`：3 项通过，验证四种等级、跨层级聚合、过期及窗口外事件排除、天气开关、七日风险详情保留、390px 布局、天气失败和过期回退。
- 已查看全国桌面、区县四色测试样本、手机截图：`weather-fill-national.png`、`weather-fill-districts.png`、`weather-fill-mobile.png`。
- 手机全国视图仍存在原有地名密集和筛选按钮换行问题；本次未调整这些布局。
- 本次未执行全部旧 UI 套件；其页面标题及漂浮天气图标断言对应旧界面。本次底色行为由新增专项用例验证。

## 2026-11-11 地图两级下钻与省级案件明细

- 普通省份地图保持市级区域统计和热力，不再从市进入区县；省级摘要的报案明细按省级范围查询。直辖市在省级视图使用完整市域和市级合计，不显示区县热力。
- `npm run check`：63 项逻辑测试、TypeScript 检查与 Vite 构建通过。
- `npx playwright test tests/ui.spec.ts tests/map-transition.spec.ts --grep "stops at provincial|available at province scope|forecast follows province|390px mobile|rapid navigation|province view settles|municipalities use whole" --reporter=line`：7 项通过。
- Mapbox 实际页面专项：四川省→阿坝州聚焦后维持省级地图，省级明细及重庆完整市域展示通过（1 项）。`npm run claims:verify`：实际试点批次 398 个统计范围件数、金额及未分配记录对账通过。
- 首轮完整 `npm run test:ui`（测试断言调整前）：15 项通过、15 项失败、5 项跳过。失败包含旧的三级下钻/旧界面断言及其他 UI 场景，本次两级地图相关用例以专项结果记录，不将完整套件记为通过。
