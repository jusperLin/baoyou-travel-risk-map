# 项目变更记录

## 2026-12-03

### TRM-CONSULAR-007：国际动态生产自循环持久化路径

- 新增生产同步运行器：受控 Windows Server 计划任务每 4 小时运行，使用 SQL Server 专用 `claims_consular_sync` 角色保存完整资讯同步状态、数据库租约和运行记录。
- 新增 SQL Server 迁移 010、R2 公开快照上传、Cloudflare Pages R2 binding 读取和 R2 读取失败时的旧快照回退。
- 只有全部来源本轮成功时才发布新 R2 快照；部分失败保留上一版公开内容并记录 stale/错误状态，避免一次官网故障清空线上资讯。
- GitHub 只承载代码、迁移、任务脚本、测试和配置样例；生产数据、gMSA、SQL/R2 凭据、秘密文件、计划任务和 R2 对象需在目标环境另行配置。
- 验证：合并 GitHub 远端 2026-11-30 部署提交后，`npm test` 133/133、`npx tsc --noEmit`、`npm run build` 通过；未连接生产 SQL Server、未创建生产 R2 bucket、未注册生产计划任务，不能视为已上线。

## 2026-12-02

### Mapbox 理赔摘要移除拒赔与事故概率卡片

- 从理赔摘要中移除“拒赔案件”和“事故概率”两张卡片及其专属图标样式；保留报案量和赔付金额卡片。
- 仅调整前端展示，不改 API、统计逻辑或任何环境的数据来源。当前 `dev:demo` 仍使用合成演示数据。
- 验证：`npm run build` 通过；最初全量测试出现 1 项资讯同步测试夹具过期，改用相对复核有效期后 `npm test` 124/124 通过；浏览器核对通过。

### 修正资讯同步测试夹具的过期复核时间

- 将该测试的人工复核有效期改为相对测试运行时间的未来 24 小时，避免固定日期经过后使断言失效。
- 仅调整本地单测夹具，不改变资讯同步行为；测试使用注入的本地 HTML fetcher，没有外部网络/API 请求。
- 验证：`npm test` 124/124 通过。

## 2026-11-30

### pilot 容器部署与 SQL Server 连接适配

- Linux 容器的 SQL Server 用户名连接改用 `mssql/tedious`，避免 `msnodesqlv8` 在 Linux/ODBC 环境连接挂起；Windows 集成认证管理连接继续使用 `msnodesqlv8`。
- 新增 `build:pilot` 和 `APP_BUILD_MODE=pilot` 镜像构建分支；Docker 运行镜像不再安装 Linux ODBC 驱动或编译 `msnodesqlv8`，`tsx` 调整为运行依赖。
- pilot 默认仍只允许本机访问；新增 `PILOT_ALLOW_REMOTE=true` 显式远程开关，仅用于受控测试。远程 pilot 不执行商业小样本抑制，也不提供登录鉴权，必须由网络边界限制访问。
- 新增 Docker/Harbor 镜像构建流程和 Kubernetes ConfigMap/Deployment/Service/Secret 示例；镜像内已验证 `claims_api_user` 可读取活动批次 19 条。
- 验证：`npm test` 130/130、`npm run build:pilot`、`npm run build:commercial` 通过；远程 Host 健康检查和元数据接口返回 200。外部域名当前被其他系统占用，Ingress/NodePort 对外访问尚未完成验收。

## 2026-11-27

### TRM-CLAIMS-020：开放正式数据链路下的生产查询与天气

- 生产 live API 和 Cloudflare Pages 正式链路支持日期、类型、地区筛选及结构化案件明细；案件过程、源案件号和来源载荷不进入公开响应。天气使用 Pages 配置的和风服务端密钥，缺配置时明确报错，不回退演示数据。
- 商业化说明中生产功能限制收敛为“必须使用正式数据链路”。后台 HTTPS/服务令牌、数据库最小权限、金额批准和小样本抑制保留为数据保护控制，不作为产品功能限制。
- 更新 `COMMERCIALIZATION.md`、`COMMERCIAL_RUNBOOK.md`、`DECISIONS.md` 与项目索引；DEC-022 记录确认结果，并替代 DEC-021 中生产功能受限的边界，不改变测试快照规则。
- 案件字段经 Pages 与服务端 API 白名单映射；验证：`npm test` 124/124、`npm run build`、`git diff --check` 通过，构建保留既有 Mapbox chunk 体积提示。尚未部署，也未连接真实生产服务；SQL Server 迁移未在正式数据库执行。

### 理赔商业配置可选化与同步基准时间

- `SESSION_VERIFY_URL`、`SESSION_VERIFY_TOKEN` 改为可选；未配置会话验证器或 Pages 汇总令牌时，商业模式不再因启动配置缺失而报错。会话验证器已配置时仍保持原有会话和 audience 校验。
- SQL Server API、试点 API、导入、复核和发布账号支持按 `CLAIMS_<ENV>_<ROLE>_USER` 配置用户名；未配置时兼容原有 `claims_<role>_user` 默认值。API 最小权限检查改为验证当前连接账号的有效权限，不绑定固定账号名或 `claims_api` 角色名。
- `CLAIMS_<ENV>_SYNC_START_DATE` 兼容 `YYYY-MM-DD HH:mm:ss`；自动同步首个查询窗口保留配置的时分秒，并继续以日期边界生成批次统计范围。
- 验证：定向理赔配置、商业安全、API 时间参数测试及 TypeScript 检查通过；未连接生产数据库或调用真实理赔 API。

## 2026-11-26

### 理赔数据库/API 公司生产部署技术指南

- 新增面向公司 DBA、平台运维、接口方及业务审批人员的部署交接指南，说明个人测试库与公司生产环境隔离、SQL Server 迁移/角色、API/同步配置、首次全量同步、服务发布、Pages 代理、验收、回滚和未决生产门禁。
- 明确文档属于实施方案而非生产验收；标出商业 SSO 与无页面登录范围冲突及测试 HTTP/测试快照不可直接复制到生产的限制。
- 更新理赔运行说明和项目索引以链接专题指南；本次为文档变更，未连接或写入数据库，未调用理赔 API，未修改秘密配置。

### Cloudflare Pages 测试预览与 localhost 对齐

- Pages 测试快照从本机当前活动测试批次重新导出，批次期间及 `dateBasis` / `amountBasis` 与 localhost 一致；活动批次的结案查询窗口及数据集元信息随服务端快照保存，汇总和逐案过滤复用 localhost 查询算法，公开响应不包含内部结案窗口字段。
- 地图省、市排行点击及明细流程沿用 localhost 现有逻辑；回归测试改为断言市级点击打开明细。测试模式金额排序说明与 localhost 对齐。本机 pilot 展示行为没有修改。
- 最新部署：Cloudflare Pages `main` deployment `87496cac-a59e-486f-b8e2-13ce200d7501`。批次与浏览器验收见 [QA](QA.md#2026-11-26-localhost-与-pages-测试版对齐)。
- 验证：`npm test` 121/121、Pages API 8/8、pilot/Pages UI 3/3、Mapbox 城市明细 2/2、`npm run build` 通过；Mapbox chunk >500 kB 为既有提示。远程底图像素未做独立视觉基准。

## 2026-11-25

### DEC-021：授权测试批次公开逐案展示

- Cloudflare Pages `test-snapshot` 改为发布活动 60 件批次的结构化明细快照；开放日期、类型、地区筛选和分页，并恢复测试天气入口与地区下钻。
- 公开字段为新生成序号、地区名称/代码、案件类型、活动类型、出险日期、ClaimMoney 金额；不导出原始案号、来源行、来源表、接口原始响应或自由文本“案件经过”。测试展示不应用小样本抑制。
- 生产 `live` API、数据库权限、汇总及抑制规则保持不变。`pages:deploy` 现在会先构建并生成公开提醒/理赔快照，不再上传 `.env.example` 作为部署环境。
- 验证：`npm test` 121/121、Pages API 8/8、逐案与筛选 UI 2/2、TypeScript/build 通过。Cloudflare Pages `main` 部署和主域 API/浏览器验收完成，详情见 [QA](QA.md#2026-11-25-测试批次逐案公开展示)。

### 公开测试批次汇总同步（DEC-020）

- 按负责人授权激活测试批次，并将 34 地区汇总、60 件总数及 ClaimMoney 总金额发布到 Pages `main`；不含逐案行。7 条未映射类型保留为未分类并写入未核实确认审计。
- 迁移 008 修复测试发布角色锁表读取权限。Pages `test-snapshot` 限定固定全期间/全部类型汇总，拒绝案件明细和任意筛选；恢复和风天气入口；生产 `live` 路径不变。
- 验证：构建通过，Pages API 专项 8/8 通过；线上 health/meta、件数/金额汇总、明细 404、天气及筛选拒绝均已验收。
- 后续修复：测试快照的 commercial 模式标志曾使前端按正式商业版规则隐藏天气入口。现仅对明确标记并启用天气的 `publicTestData` 快照放行；正式商业构建仍关闭天气。线上新 bundle 与杭州/全国天气接口验收通过。

### Cloudflare Pages 合成演示部署与本机理赔验收展示

- Cloudflare Pages `main` 已部署当前演示构建及最新公开提醒快照；线上理赔 API 保持 `demo`，汇总和 `DEMO-` 明细均为合成数据。未配置理赔 live API，也未上传/连接本机测试库。
- 本机 SQL Server 测试库连通、pilot API 权限隔离及暂存预览已做只读验收；脱敏结果见 [QA 记录](QA.md#2026-11-25-cloudflare-pages-合成演示与本机测试库脱敏验收)。批次仍未激活/发布。
- 验证：`npm run build`、Pages API 专项测试 7/7 通过；线上主站/健康接口/元数据为 demo 模式，公开汇总和合成明细验收通过。

### 全国旅行风险地图性能优化 Phase 1 A 类（未提交、未部署）

- 排行行改为 memo 组件，列表过滤/最大值使用记忆化；列表 hover/focus 使用 CSS 复用原选中样式，地图高亮走命令式 `MapHandle.highlight()`；地图→列表滚动联动保持。
- Mapbox 地图组件以 memo 隔离父级重渲染；按区码索引天气预警/预测风险，面区数据记忆化，并拆分面积、标签和预警点 source 更新，避免指标切换时重复提交未变化 source。
- 抽屉动画、玻璃、布局、视角、滚动挂载策略未改。报告中针对 3000+ 全国 feature 的迭代量不适用于当前全国 35 feature 边界文件。
- 验证：`npm run build`、地图面积 7/7 单测、Mapbox 抽屉/布局/图例/hover 专项 6/6 通过；全量 UI 套件另有 1 个既有资讯手机元信息断言失败，全量逻辑测试另有 1 个理赔自动激活断言失败。优化前后截图可打开查看，但底图加载态不同，整屏 pixel diff 不具可比性；性能 Long Task 数据噪声较大，不作为达标结论。详见 [QA 记录](QA.md#2026-11-25-地图性能-phase-1-工作区未提交)。

### 性能优化 B1/B2/C1 确认项

- B1：将地图控件避让从 `right` 布局变化改为 `translateX`，桌面展开态与收起态坐标不变，原 `0.22s` 动效时长保留。
- B2：删除抽屉基础 CSS 中被玻璃场景覆盖的 backdrop-filter 声明；玻璃库未 ready 时的抽屉回退模糊从 24px 降为 8px，ready 后仍由现有 glass SDK 材质接管。
- C1：普通、深色回退及浅色玻璃下的排行 hover/focus 均复用相应 `.is-active` 样式；地图与排行双向高亮、自动滚动联动保持。
- 验证：B1/B2/C1 定向 Playwright 7/7 通过，构建及 `git diff --check` 通过；未部署。像素截图与性能门禁限制见 QA 记录。

### TRM-CLAIMS-019：无人值守理赔同步与 Pages 汇总代理

- 自动同步现按 test/production 独立配置全量拉取，HTTPS 请求带 3 次有限重试；通过窗口/总数/唯一编号/金额及批次对账才原子激活。完整快照可自动移除已不在源端集合中的历史记录并记录移除数。
- 首次完整基线可在一次性审批、金额定义、起始日期和全部硬校验满足后自动激活，无需逐批人工复核/点选。
- 地点/类型安全问题按白名单规则自动归类；未定位数据不猜省份，只由数据库既有未定位桶和互补抑制参与汇总。未识别问题或硬校验/空响应失败时保留上版、不锁死后续调度并自动重试。
- Windows 计划任务改为专用域 gMSA、仓库外 ACL 秘密文件和 Node 同步 runner；生产同步仅接受 HTTPS、approved-real、专用 `TRM_Claims_Production`。
- Cloudflare Pages live 路径增加仅限 `meta` 和省级 summary 的 HTTPS 代理；服务令牌只在 Worker/Node 服务端，返回字段二次白名单投影；明细与下级查询拒绝，缺配置 fail-closed，绝不接入测试库。
- 补充正式云处理、财务、客户发布/隐私及地图授权一次性门禁；当前未配置生产主机、API 凭据、Cloudflare Secrets/域名或审批编号，未运行真实同步、未部署 Pages。
- 验证：全量测试 120/120、`npx tsc --noEmit`、`npm run build`、`git diff --check` 和 PowerShell 语法解析通过；build 有既有 Mapbox chunk >500 kB 警告。未连接生产 API/库、未配置 Pages Secrets、未部署。

### Mapbox 地图高亮接口补齐

- 为新 Mapbox 地图高亮回调补齐共享 `MapHandle` 可选接口，消除 App/地图句柄类型不一致；Loca 句柄无需实现该可选能力。
- 验证：随本次 `npx tsc --noEmit` 及 `npm run build` 通过；兼容 Loca 可选 handle 和 Mapbox 实现。工作区未提交。

### 本机预览 Beta 标识样式调整

- 移除“Beta 版”标识的方框和底色，文字改为灰色，并缩短与“旅行风险地图”标题的间距；保留原有悬停和辅助技术说明。
- 验证：`npx tsc --noEmit`、`npm run build`、`git diff --check` 通过；本机浏览器确认无边框/底色、灰色文字及标题间距 3px。构建仍有既有 Mapbox chunk >500 kB 提示。代码和文档尚未提交，未部署。

## 2026-11-24

### Mapbox 导航栏与抽屉响应式适配

- 761–980px 平板视口下，顶部导航换行后为地图控制、天气、理赔和资讯抽屉预留独立起始位置；761–900px 时天气与理赔抽屉保持互斥，并将抽屉宽度限制在当前视口可读范围内。
- 760px 及以下既有底部抽屉、资讯版权留白和窄手机导航布局保持不变；回归测试确认全目标宽度无横向滚动。
- 验证：`npx tsc --noEmit`、Mapbox 响应式 Playwright 专项 1 项、原有 Mapbox 玻璃导航专项 1 项和 `git diff --check` 通过。代码和文档尚未提交，未部署。

### 案件明细只显示出险日期

- 出险时间单元格改为北京时间年月日，不显示时分；其他“最近同步”时间仍显示到分钟。
- 最近一年说明增加括号，并放在统计范围卡片的独立整行，固定不换行。
- 更新案件明细 Playwright 断言验证 `YYYY/MM/DD` 日期格式和单行提示；本机 Mapbox 样式不可用，测试未能打开案件弹窗。`npm test`、类型检查和 build 通过。

### 修复 pilot 明细出险时间读取

- 原因：pilot 快照重建案件对象时漏读 `public_record_json.occurredOn`，且未从已映射的 `occurred_at` 列兜底；pilot API 账号也缺少该列的 SELECT 权限。
- 结果：优先读取原始 JSON 时间，缺失时从数据库北京时间 `occurred_at` 恢复 `occurredOn`；新增迁移 007 授予该单列权限。没有时间的记录仍显示“接口未提供”。
- 验证：暂存快照往返、旧 JSON 缺字段的数据库列兜底和 API 输出断言通过；理赔导入测试 7/7、TypeScript、迁移 7/7、pilot API 只读权限检查通过。服务重启后的页面验收待完成，工作区未提交。

### Mapbox 全国面包屑返回镜头复位

- 面包屑“全国”现在与顶栏标题共用回到全国并复位镜头的动作；全国 GeoJSON 重新加载时保留该镜头目标，避免镜头停留在省级位置或再次自动拟合成不同视角。
- 根因修复：原 home camera 是中国近景（zoom 1.7、pitch 0°），并非完整地球远景。首次入场的最终落点和全国回位现统一为 center `[105,25]`、zoom `0.45`、pitch `52°`；入场动画从更远的俯视镜头推进到该全球视角。
- `MapboxMapView` 的 `home()` 同步记录全国镜头目标，防止全国边界加载完成后重复启动镜头动画。
- 验证：`npm test` 113 项及 `npm run build` 通过，新增 home camera 参数回归。带 `data-region-code=100000` 断言的 Mapbox 导航 UI 测试因当前样式 Token 被服务拒绝而跳过；真实镜头仍需在有效 Mapbox 样式下目视复验。工作区未提交。

### 对照线上站点修复全国返回镜头

- 上一条的 `zoom 0.45 / pitch 52°` 未与已部署页面的全球镜头一致；本机实际复现为全国层级已恢复、相机仍停在省级 zoom `6.26`。
- 参考线上“浙江省 → 全国”交互，全球目标改为 center `[105,25]`、zoom `1.7`、pitch `0°`。省级转全国后等 Mapbox 收到全国 `code` 状态再同步设定相机，防止省级转场/GeoJSON 异步更新残留旧相机；地图重置和标题回家也复用该目标。
- 增加真实 zoom 的 DOM 观测和 UI 断言：下钻 zoom `>2`，返回全国 zoom `1.7`。完整测试结果及本机截图验收见 QA 新记录。代码与文档未提交，未部署。

### 全国返回镜头改为平滑拉远

- 修正上一版 `jumpTo` 导致的瞬间跳转；全国范围状态提交后改用 `flyTo` 拉远到全球镜头。
- 普通回位使用 950ms、curve 1.42、speed 0.8；保留减少动效时的直接落点。已在本机 Edge 观察到中间帧和最终全球视角，截图与线上站点一致。代码与文档未提交，未部署。

### TRM-RELIABILITY-001：外部 API 故障隔离与天气降级

- `/api/v1/meta` 失败时，前端尝试读取同源静态行政区字典，打开只读地图框架；动态理赔、天气和资讯请求停用，并提供重新连接入口。商业构建保持商业模式，不回退演示业务数据。
- 全国预报与官方预警独立呈现；零个预报代表点或全量预警查询失败显示“无法判断/暂不可用”，不误报“暂无风险/无预警”。
- 地区和全国天气在有效期内使用最近成功预报；全国部分刷新合并成功新结果与失败点最近成功结果，标记 stale 和失败点。官方预警复用前重新按有效/过期时间过滤。全国全量失败结果在单实例内冷却 30 秒。
- 天气失败写结构化 `weather_refresh_failure` 日志，只含 feed、城市编码/失败代表点数、缓存复用数和时间；不含供应商凭据或响应正文。
- 验证：串行全量逻辑测试 `npx tsx --test --test-concurrency=1 tests/*.test.ts` 112/112 通过；天气 UI `npx playwright test tests/weather-scroll.spec.ts --trace off --reporter=line` 6/6 通过；普通 `npm run build`、`npm run build:commercial`、商业制品检查及 `npx tsc --noEmit` 通过（Mapbox chunk >500 kB 为既有警告）。工作区大量改动未提交；本次未部署，不能据此宣称生产容错已验收。
- 后续：P1 仍需共享缓存/多实例压测、合成监控与告警接收人、天气 SLA/新鲜度阈值、故障处置和恢复演练。

### 本机预览 Beta 徽标

- 地图标题旁的试点标识改为“Beta 版”；保留悬停与辅助技术说明，明确最新接入批次尚未审核且仅供本机预览。
- 徽标改用低饱和青绿色，并针对浅色玻璃主题单独调整，延续地图品牌色并保持可读性。
- 验证：`npm run build` 与 `git diff --check` 通过。pilot Playwright 的 Beta 徽标断言通过，之后在既有天气开关标签断言失败（元素未找到），故专项测试整体未通过。

### TRM-MAP-003：统一使用 Mapbox 地图引擎

- 移除 SVG 基础地图的产品入口、ECharts SVG 渲染器、地图专属图层组件及对应 UI 回归；地区统计、筛选、导航接口和行政区 GeoJSON 保留并供 Mapbox 使用。
- `?map=svg` 不再选择其他引擎；Mapbox Token 缺失或加载失败时显示明确提示，不回退到 SVG。Loca 历史验证代码/文档不作为当前页面功能。
- 验证：`npm test` 112 项通过；`npm run build` 通过；`git diff --check` 通过。全量 Playwright `npm run test:ui -- --trace=off` 为 21 项通过、6 项跳过（5 项需当前不可用的 Mapbox 样式服务；1 项需本机 pilot URL）；真实地图镜头/导航不能作为本次验收结果。工作区未提交，不代表发布。

## 2026-11-23

### TRM-CLAIMS-018：本机直接预览最新理赔暂存批次

- `npm run dev` 的本机 pilot 服务优先读取最新未发布批次；没有未发布批次时回退到已审核激活批次。预览不创建发布审计、不切换活动指针，只读取脱敏案件展示列。
- 地图持续显示“本机预览 · 未审核”提示。Vercel Preview、commercial 和 production 路径不读取未发布批次。
- 验证：全量 `npm test` 108 项、`npx tsc --noEmit`、`npm run build` 通过；本机 pilot Playwright 1 项通过；Mapbox 大 chunk 提示为既有警告。`claims_pilot_api` 实际读取 19 条暂存案件成功；活动指针未激活、来源记录读取仍被拒。

### TRM-CLAIMS-016：本机理赔累计同步与异常暂停发布

- 增加专用 `claims_pilot_api` 最小权限角色和 SQL Server 迁移；`npm run dev` 改用该角色读取已发布活动批次，复核账号不再承担页面 API 读取职责。
- 增加 `npm run claims:sync`：完整历史分段拉取、跨窗口去重、案件号幂等、已复核地点/类型继承、全历史/预设窗口统计边界、最近一年明细、清洁批次自动激活及异常暂停。
- 增加数据库暂停锁存、私有运行日志/Windows 事件告警、`claims:sync:resume` 人工恢复命令和待确认时刻的 Windows 任务安装器；迁移 006 已应用，专用 API 列权限检查通过。已存在一次手动拉取的未激活基线；自动 runner 尚未执行，活动批次仍为空，未注册任务。
- 无已激活基线时，本机 pilot API 保持启动并报告 `awaiting-reviewed-baseline`；理赔数据路由返回 503，不回退到演示案件。
- 调整 `npm run dev` 的后端启动为普通 `tsx` 进程；本机 `tsx watch` 与 Vite 并发时虽显示进程存活但未监听 API，现通过重新启动开发命令加载后端改动。
- 验证：全量 `npm test` 107 项、`npx tsc --noEmit`、`npm run build` 通过（保留 Mapbox 大 chunk 警告）；无基线启动/API fail-closed 回归通过。未激活批次、未注册计划任务。

## 2026-11-23

### TRM-CLAIMS-017：重新拉取结案时间范围测试数据

- 范围：按北京时间结案时间查询 2026-01-01 至 2026-11-24 00:00（结束不含），11 个连续窗口。
- 结果：接口返回 20 条；19 条境内候选写入本机 `TRM_Claims_Test` 新未激活批次 `777899b41d1010bffc4421a052f519e820894a12b985569dc9ac18042c3b94a9`，1 条排除，1 条待复核；19/19 条案件有 `occurred_at`。
- 金额：源记录金额合计 121,623,060.89 元，纳入案件金额合计 121,579,536.44 元，差额为排除记录 43,524.45 元；仅使用接口 `ClaimMoney`，未加估算金额。
- 状态：批次无发布审计、无激活记录，当前活动批次仍为空；迁移 006 已补应用到测试库。真实测试凭据未写入仓库或日志。

### TRM-CLAIMS-015：理赔明细展示出险时间

- 模块：理赔数据与本机试点
- 结果：案件明细表在公司 API 批次中优先显示接口 `CaseTime`，列名明确为“出险时间”，按北京时间显示至分钟；上方统计周期仍明确标为结案日期。旧批次缺少 `CaseTime` 时保留“接口未提供”，不从查询窗口推算。
- 验证：合成 CaseTime 响应的 Playwright UI 回归 1 项通过，覆盖出险时间列、结案统计范围说明及北京时间格式，并确认缺少 CaseTime 时不会把 closedOn 当出险时间；未读取或激活公司测试批次。

### SQL Server 测试库初始化与理赔 API 联调阻塞核验

- 状态：经项目负责人批准启用本机 contained database authentication；已创建 `TRM_Claims_Test`，应用 3 份迁移并建立四个数据库角色；没有调用理赔 API、写入案件或发布批次。
- 修复：SQL Server 参数名改用项目专用前缀，修复活动数据视图的财务批准引用列投影，拆分权限迁移中的多对象授权语句，并修复迁移完成后的 `pending` 摘要计数。
- 验证：`npm run claims:setup-test-db` 成功且幂等复跑报告 `pending: 0`；只读 SQL 查询确认 3 条迁移记录、10 张表、4 个角色、0 个暂存批次；参数化查询直连/事务探针通过；`npm test` 94 项通过，`npx tsc --noEmit` 通过。
- 状态更新：用户在 SSMS 将 `SERVERPROPERTY('IsIntegratedSecurityOnly')` 验收为 0。四个 contained users 登录成功；API 角色读取空活动视图成功、读案件底表被拒；无活动批次时汇总过程按预期 fail-closed。
- 阻塞：测试 API 凭据、数据分类/调用批准及 HTTP 传输批准引用未配置，故没有发送外部 API 请求。
- 文档：[理赔运行手册](COMMERCIAL_RUNBOOK.md)、[DEC-012](DECISIONS.md)、[开发计划](DEVELOPMENT_PLAN.md)、[项目索引](PROJECT_INDEX.md)、[QA 验收](QA.md)。

### TRM-CLAIMS-013：理赔 API 历史窗口分段暂存

- 范围：按项目负责人授权查询 2026-01-01 至 2026-11-21 00:00（北京时间，结束不含），只写本机 SQL Server 测试库未激活批次。
- 实现：实时 API 拉取按最多 30 天生成连续左闭右开窗口；各段响应只保存在内存，全部成功且跨窗口 `ByReportNo` 无重复后合并为单个完整批次，原始响应不落盘。新增窗口边界单测。
- 结果：11 个窗口成功，返回 20 条；19 条境内候选暂存、1 条排除、1 条含待复核问题。批次 `93d41ed89e175292aeeae4f520ab6acbf42830ee5d818095a7294d3435bf5f1f`；SQL 只读核验确认 20 条源行、19 条案件记录，无发布审计/活动指针。
- 验证：接口及响应定向测试 10 项通过；`npm test` 94 项通过；`npx tsc --noEmit` 与 `git diff --check` 通过。未复核、未激活、未发布。

### TRM-CLAIMS-014：保存理赔出险时间

- 结果：将测试接口 `CaseTime` 校验并映射为 `occurredOn`，新增 `dbo.claim_case.occurred_at` 独立列；SQL Server 按北京时间本地时间存储，JSON/API 保留 `+08:00` 时区。结案时间统计和批次范围不变，不以 `CaseTime` 推算 `closed_on`。
- 迁移：新增 004 列及历史 JSON 回填，005 将先前 UTC 归一化的 datetimeoffset 按北京时间转换为 datetime2。旧不可变批次原始响应未存 CaseTime，迁移保留 NULL，不推算。
- 结果：旧幂等批次未覆盖；升级处理流水线版本后重新拉取，创建新版未激活批次 `582a7085543972bffd926e7af720a114310c09929205bd5cdf6d6bffe5703438`。19/19 案件出险时间已存，截图样例为 2025-05-06 00:00:00（北京时间）。新旧批次都未发布/激活。
- 验证：接口/导入定向测试 9 项；全量 `npm test` 95 项通过；`npx tsc --noEmit`、迁移及 SQL 只读计数/时区核验、`git diff --check` 通过。

### TRM-CLAIMS-012：理赔数据库适配 SQL Server

- 模块：理赔数据接入、批次复核发布与商业汇总
- 结果：将理赔运行时、API 拉取暂存、表格批次、复核、发布/回滚及商业汇总仓储改为 SQL Server；新增 T-SQL schema、汇总过程、最小权限 contained users、批次不可变触发器及 Windows 集成认证驱动。PGlite 仍作为自动化测试引擎；移除活动路径的 PostgreSQL `pg` 驱动/适配器。
- 环境：本机 SQL Server 2025 Enterprise Evaluation Edition（17.0.1000.7），默认仅 Windows 认证、共享内存可连接。测试库固定 `TRM_Claims_Test`，生产未来固定 `TRM_Claims_Production`。实例 `contained database authentication` 尚未启用，安装脚本只读检查并停止，不会自动更改此实例级安全设置；Evaluation 版本须记录 180 天到期处置，不能用于生产。
- 数据：未创建数据库、角色、表或迁移；未调用理赔 API，未导入或复制任何理赔数据。此前 Supabase 文件属于历史工作区资产，DEC-010 由 DEC-012 替代。
- 验证：`npm test` 94 项通过；`npx tsc --noEmit` 与 `git diff --check` 通过；`npx vite build --configLoader runner` 构建通过（存在既有大 chunk 提示）。项目 `claims:check-sqlserver` 只读连接确认 SQL Server 2025 Enterprise Evaluation、Windows 身份及 sysadmin 权限，并读取 contained authentication 仍关闭。标准 Vite config loader 在当前沙箱仍遇到路径访问拒绝；SQL Server DDL 未执行。
- 文档：[理赔 SQL Server 运行手册](COMMERCIAL_RUNBOOK.md)、[DEC-012](DECISIONS.md)、[开发计划](DEVELOPMENT_PLAN.md)、[项目索引](PROJECT_INDEX.md)。

## 2026-11-19

### Mapbox 全国地图增加首次入场推进镜头

- 模块：地图与区域交互
- 结果：首次进入或刷新 Mapbox 全国地图时，镜头从带俯角的远景推进到全国视角；省份/城市导航和手动重置保持原有镜头行为。减少动效偏好下直接显示最终视角。
- 验证：`npx tsc --noEmit`、`npm test`（102 项通过）、`git diff --check`；Mapbox 专项 Playwright 已在隔离临时目录启动，但本机配置的 Mapbox Token 被服务拒绝，按测试规则跳过镜头断言。

### TRM-CLAIMS-005：新增测试 API 实时拉取与未激活批次暂存

- 模块：理赔数据与本机试点
- 结果：新增服务端测试 API 客户端，按文档获取并内存缓存短期令牌、查询结案日期区间、遇 401 重新取令牌并仅重试一次；实时响应直接规范化并写入独立测试 Supabase 的未激活批次，不落原始响应文件。新增本机 `.env.claims.local` 加载及测试 importer 登录角色配置脚本；生产环境调用、自动激活和浏览器端凭据均被拒绝/未提供。
- 安全：接口当前仅探测到 HTTP；默认阻止网络请求。显式启用 HTTP 还要求受控传输批准编号，真实数据另需云处理批准；请求失败日志不输出 URL 或凭据。测试账号已在共享接口文档出现，实际联调前需轮换。
- Supabase：CLI 登录成功，用户提供的测试项目已本地链接；只读迁移列表显示远端无迁移记录，dry-run 仅列出两份迁移和 `roles.sql`。未执行迁移、未请求理赔 API、未导入数据。
- 验证：`npm test` 102 项通过；`npx tsc --noEmit` 通过；`git diff --check` 通过。新增客户端测试使用 mock fetch，不代表真实接口已验收。

### 简化 Mapbox 资讯类别页签交互

- 结果：“国际动态 / 项目公告”改为普通按钮页签，以固定选中态显示当前栏目，移除液态玻璃容器、滑动指示器和动效；资讯筛选、分页和栏目内容保持不变。
- 文档：[Mapbox MVP](MAPBOX.md)
- 验证：`npx tsc --noEmit`；`npx playwright test tests/mapbox.spec.ts -g "Mapbox notification panel switches categories and stays within a mobile viewport" --reporter=line`（1 项通过）；`git diff --check`。测试拦截器同步改为匹配带 `clientDate` 查询参数的资讯请求。

### TRM-CLAIMS-004：Supabase 测试/生产隔离及受控暂存

- 模块：理赔数据与本机试点
- 结果：添加 Supabase CLI 配置、两份时间戳迁移和组角色定义；为活动批次加入结案日期基础与 `closed_on`，保留历史报案日期批次；新增单一 `ClaimMoney` 响应规范化及测试暂存命令。测试、生产必须独立项目引用和连接角色；Vercel Preview/Production 环境交叉使用会失败。真实测试记录需要额外的云处理批准，并只写入测试项目待复核批次。
- 安全：应用/批次连接拒绝 Supabase owner 账号；增加 RLS、最小 Data API 暴露设置及生产环境迁移目标校验。迁移命令指定 `test|production`，且必须匹配当前选定环境。
- 验证：全量 `npm test` 95 项通过；`npx tsc --noEmit` 通过；`npx vite build --configLoader runner` 通过。标准 `npm run build` 的 Vite/esbuild 路径解析在沙箱被拒绝，因此使用兼容配置加载器构建。未创建/连接云项目，未推远端迁移，未调用理赔 API，未写入真实数据。

### 修复 Mapbox 抽屉入口与热力图层状态不同步

- 模块：地图与区域交互
- 结果：顶部天气/理赔入口现在分别切换到天气风险/理赔热力图层；保留桌面端左右数据抽屉并列、移动端数据抽屉互斥的既有布局，打开控制或资讯时仍会收回数据抽屉，关闭抽屉不会清除当前图层模式。
- 验证：新增顶部导航状态回归测试，覆盖天气入口、理赔入口、控制和资讯之间的切换。

### TRM-CLAIMS-003：更新理赔测试 API 口径并记录联调前置项

- 模块：理赔数据与本机试点
- 结果：当前理赔接入规则改为按结案时间查询/统计已结案记录，项目当前范围不纳入重开及撤销；金额只使用接口单一 `ClaimMoney` 字段，不再使用旧表格的预估金额与理赔金额相加。接口不分页；测试阶段全天可查询且调用量不限制为接口方答复，项目侧查询范围/响应量提示留待后续需求。保留 2026-11-03 本机批次、旧 `/api/v1/risk/*` 契约和 DEC-005 作为历史记录。
- 待联调：先确认 HTTPS 或受控内网/VPN 传输；验证逐条结案时间字段、结案后更正的回补/更新规则、`ByReportNo` 唯一性、金额精度与定义、空/零值及地点/类型映射。
- 验证：文档互相引用及旧口径残留检查；未调用测试 API、未获取或保存真实数据。本次仅为文档和需求状态更新，代码适配尚未开始。

## 2026-11-17

### 补充浏览器标签页品牌图标

- 模块：地图与区域交互
- 结果：新增由保游网品牌图形裁切生成的标签页 favicon，并在入口 HTML 中声明，浏览器标签页显示保游网图标。
- 验证：本地浏览器刷新后检查标签页图标；`git diff --check`。

## 2026-11-16

### Cloudflare Pages 同步本机国际动态公开快照

- 结果：Pages 国际动态 API 改为读取从本机已同步状态导出的公开快照；只发布符合本机公开规则的提醒和 120 字摘要，不包含待复核记录、全文或内部判断字段。新增 `npm run pages:consular-sync` 导出命令，并将其接入 `npm run pages:deploy`。
- 验证：快照含 84 条公开提醒、48 个来源，最近成功同步时间为 2026-11-16 18:36（北京时间）；6 项 Pages API 测试通过，检查摘要长度和私有字段排除。该流程需在本机同步更新后重新导出并部署，尚非自动定时同步。

### 地图交互性能与首屏稳定性修复

- 结果：Mapbox 地球默认暂停自动旋转，只有用户主动恢复时才启动镜头动画；页面离屏或标签页隐藏时继续暂停。天气全国接口仅在 Mapbox 天气图层/面板需要时请求，地图悬停高亮避免重复状态更新，减少 GPU/CPU 与无效网络工作。修复 SVG 页面复用玻璃搜索控件导致的 `GlassScene` 运行时崩溃，SVG 搜索保留原有功能并使用普通控件。
- 验证：`npm test` 78 项通过；`npx tsc --noEmit` 通过；`npx vite build --configLoader runner` 通过（保留既有 Mapbox 大 chunk 提示）；Mapbox 旋转控制、桌面/移动控件专项 5 项通过；生产产物 SVG 首页及省级导航冒烟通过。当前本地 Mapbox Token 无效时显示可重试错误，不影响 SVG 页面访问。

### Cloudflare Pages 和风天气服务端接入

- 结果：Pages Function 使用服务端和风密钥提供真实地区预报及全国预报/预警。全国 API 拆成预报、预警两个请求，各查询 31 个代表点，避免 Cloudflare 单次 Worker 请求的子请求上限；前端合并两份响应。上游失败返回 502，不回退显示虚拟天气；未配置密钥时保留演示行为。理赔数据保持虚拟。
- 验证：`npm test` 78 项通过；`npm run build` 和 Wrangler Pages Runtime 编译通过。本机 Wrangler Runtime 真实 API 验收及线上主域验收均通过：杭州 7 天预报 HTTP 200；全国预报、预警分别 HTTP 200，覆盖 31/31 点、失败点均为 0。production secrets 已加密配置。部署版本：https://9ede6af9.baoyou-travel-risk-map.pages.dev；主域：https://baoyou-travel-risk-map.pages.dev。

### 本机天气服务 502 恢复

- 结果：修复本机开发 API 进程缺少和风 HTTPS 出站访问的问题；服务在可联网运行环境重启后恢复。未修改业务代码、`.env` 凭据或线上服务。
- 验证：`127.0.0.1:5173` 的杭州 7 天预报、全国 31/31 预报点和 31/31 预警点均 HTTP 200；失败点为 0。430×950 浏览器视口成功显示 7 个预报日和 6 条当前官方预警。

### TRM-CLAIMS-002：统计周期固定为四档日期范围

- 模块：理赔数据与本机试点、地图与区域交互
- 结果：工作区统计周期统一提供近 7 天、近 30 天、近 90 天、近 180 天四个选项；移除全部导入期间和自定义日期区间，默认及重置均为近 30 天。
- 验证：`npm test` 75 项通过；`npx tsc --noEmit` 通过；`npx vite build --configLoader runner` 通过（保留既有大 chunk 提示）。标准 `npm run build` 在当前受限环境的 Vite 配置加载阶段报路径访问错误；专项 Playwright 因现有 5173 服务返回空白页面未作为本次验证依据。


## 2026-11-16

### 恢复国际动态抽屉原有宽度

- 结果：撤回国际动态专属桌面加宽，沿用地图侧边抽屉原有尺寸；卡片布局和其余内容保持不变。
- 验证：本地浏览器核对桌面 1280px 视口抽屉宽度恢复为 320px，390px 移动视口为 374px；`git diff --check` 通过。Playwright 重跑命中当前真实资讯接口而未使用测试夹具，未作为本次布局验证依据。

### Cloudflare Pages 公开演示部署适配

- 结果：新增 Pages Functions 演示 API，固定生成虚拟理赔和天气数据，不读取本机 `data/private/`；保留汇总、明细、元数据及天气接口契约。加入 Wrangler Pages 配置和部署脚本。
- 范围：仅供公开演示，不构成生产发布；地图商业授权、生产数据服务和公司网络边界仍未验收。
- 验证：`npm test` 75 项通过；`npx tsc --noEmit`、`npx vite build --configLoader runner` 和 `git diff --check` 通过。`wrangler pages dev dist` 本地编译 Functions 成功，元数据、汇总、天气及领事提醒接口返回预期虚拟数据。公开部署尚未执行。
- 状态：Wrangler OAuth 已获批准并登录；Pages 项目 `baoyou-travel-risk-map` 已部署到生产。日期修复已在线验收；公网首页 HTTP 200、API 使用虚拟数据并返回上海日期 2026-11-16。部署脚本固定 `main` 分支并显式排除本机 `.env`。

### Pages 演示日期与部署环境隔离

- 结果：Pages API 使用客户端上海日期生成虚拟样本，避免 Worker epoch 时钟将演示日期显示为 1969 年；Pages 发布脚本显式加载无密钥的 `.env.example`，不把本机 `.env` 值带入 CLI 环境。
- 验证：Cloudflare Pages 本地 API 测试、`npm test` 75 项、TypeScript 和 Vite 生产构建通过；线上元数据、非空虚拟汇总、天气和领事提醒接口验收通过。

### 国际动态卡片式列表布局

- 结果：国际动态采用独立浅色新闻卡片；首行并列主题、国家/使领馆、日期和基于现有提醒类型的右侧提示标签，中段突出标题与摘要，底部展示来源和原文入口；字号及卡片留白向参考图调整，窄屏元信息可换行。“重点关注”只对应官方标题中的暂勿/请勿前往提示，不代表官方风险等级；没有申报要求数据时不展示“需申报”。
- 文档：[Mapbox MVP](MAPBOX.md)
- 验证：`npx playwright test tests/mapbox.spec.ts -g "notification panel switches categories" --reporter=line --timeout=90000` 通过；`npx tsc --noEmit`、`npx vite build --configLoader runner`、`git diff --check` 通过（构建保留既有 Mapbox chunk 体积提示）。

## 2026-11-13

### 资讯主题颜色与来源文字对比度

- 结果：资讯来源名称改为深色高对比文字；提醒主题按风险语义使用差异化颜色，天气使用橙色，自然灾害/目的地风险使用红橙色，人身与治安使用玫红色，法律、卫生和其他风险使用蓝、紫、金色系，避免所有提醒呈现为低风险绿色。
- 验证：`npx tsc --noEmit`；`npx vite build --configLoader runner`；浏览器实测来源文字及天气、自然灾害、人身与治安主题颜色。

### 资讯筛选箭头与静态页签

- 结果：主题筛选改为紧邻“国际动态”的无边框箭头下拉，移除资讯列表和页签切换动效；主题筛选、分页、项目公告空状态和键盘交互保持不变。
- 验证：`npx tsc --noEmit`；浏览器实测资讯抽屉、主题菜单选择和项目公告页签。

### 资讯抽屉打开时地图控件避让

- 结果：资讯右侧抽屉打开时，地图控件组与理赔抽屉打开时一致向左滑动，避免被抽屉遮挡。
- 验证：`npx playwright test tests/mapbox.spec.ts -g "threshold legend slides with the right drawers" --reporter=line`。

### 资讯与公告控件统一液态玻璃交互

- 结果：资讯抽屉的“国际动态 / 项目公告”页签改用 `@glass-sdk/liquid-glass` 受控 tabs；主题筛选改用同库菜单，保留主题过滤、分页、空状态和键盘可访问行为，并补齐玻璃选中态、菜单高亮和焦点样式。
- 验证：`npx tsc --noEmit` 通过；浏览器实测主题菜单选择、tab 切换和项目公告空状态；`npm run build` 的 Vite 默认配置加载器受沙箱父目录权限限制，需使用项目既有 runner 加载器方式复核。

### 修复 Vercel Preview 全球地点搜索

- 原因：Preview 缺少 `/api/v1/geocode` 的显式 Vercel 函数入口，接口在应用执行前返回平台级 404；前端将异常显示成“未找到目的地”。
- 修复：新增 `api/v1/geocode.ts`，复用共享 Express 应用处理 Mapbox 全球地点查询。
- 部署与验证：Preview `https://baoyou-travel-risk-map-1-a6xarkjzr-jusperlins-projects.vercel.app`（`dpl_2N3h2XNWopT3V6nZTQg56Bpv866B`，READY，Vercel Authentication 保护开启）。`/api/v1/geocode?q=Tokyo` 返回东京坐标；页面输入 Tokyo 显示全球目的地；函数日志 HTTP 200。`npm test` 73 项通过，TypeScript/Vite 构建通过，`git diff --check` 通过。
- 文档：[Mapbox MVP](MAPBOX.md)、[项目索引](PROJECT_INDEX.md)、[QA 记录](QA.md)

### 修复 Vercel Preview 全国天气路由

- 原因：`/api/v1/weather/national` 未被 Vercel 路由到已部署函数，直接返回平台级 `404 NOT_FOUND`；天气聚合及和风凭据并非故障原因。
- 修复：新增 `api/v1/weather/national.ts`，显式导出共享 Express 应用处理全国天气子路径。
- 部署与验证：Preview `https://baoyou-travel-risk-map-1-g2f64jx1u-jusperlins-projects.vercel.app`（`dpl_GM44qEasKCAbp86BXXEE4h8sPUjZ`，READY，Vercel Authentication 保护开启）。全国天气接口 HTTP 200（约 2.2 秒）；杭州城市预报 HTTP 200（约 289 毫秒）；浏览器展示 12 个重点点位、7 天预报和 11 条有效官方预警。`npm test` 73 项通过；TypeScript/Vite 构建通过；`git diff --check` 通过。
- 文档：[接口约定](INTEGRATION.md)、[项目索引](PROJECT_INDEX.md)、[QA 记录](QA.md)

### Vercel 预览改用虚拟理赔数据

- 结果：Vercel Preview 使用项目内虚拟理赔快照，不再读取本机理赔数据库导出的文件；预览仍启用资讯来源同步，并将数据写入临时目录。该设置仅允许 Vercel Preview 启动演示模式，不开放生产启动。
- 部署配置：已将 `QWEATHER_API_HOST` 和 `QWEATHER_API_KEY` 作为加密变量配置到 Vercel Preview；production 环境未设置。变量值来自本机 `.env`，未写入仓库。
- 部署结果：Vercel Preview `https://baoyou-travel-risk-map-1-mg9ho5a9j-jusperlins-projects.vercel.app`（deployment `dpl_8dncRd6QkZmimmBXAXsYAeYexV6s`）构建成功并为 `READY`。部署保护保持开启。
- 文档：[无后台直接展示方案](CONSULAR_DIRECT_DISPLAY_PLAN.md)、[项目索引](PROJECT_INDEX.md)
- 验证：`npm test`（73 项）、`npx tsc --noEmit`、`npx vite build --configLoader runner`、Vercel 远端 `npm run build` 和 `git diff --check` 通过；环境变量列表确认和风 Host/Key 与 Mapbox token 均为 Preview 加密变量，理赔模式为 Preview 虚拟数据。Vercel CLI 受保护请求在当前网络无法连接预览主机，因此线上健康/天气/资讯接口尚未完成端到端确认。`vercel curl` 创建了 automation bypass secret；需在 Vercel Project Settings → Deployment Protection 中检查并撤销该自动化绕过密钥，SSO 保护保持开启。

### TRM-CONSULAR-006：按主题过滤并分类展示使领馆提醒

- 模块：外交部及驻外使领馆安全提醒
- 结果：诈骗、常规旅行/假期/户外/交通安全、节日/活动及一般领事提醒保留在私有记录但不进入官网公开列表；其他主题在来源栏目和详情核验成功且未超过官方期限时自动公开。官网国家动态增加主题筛选和主题标签。来源异常、官方过期及人工下架仍会阻止展示。
- 文档：[无后台直接展示方案](CONSULAR_DIRECT_DISPLAY_PLAN.md)、[项目索引](PROJECT_INDEX.md)、[决策记录](DECISIONS.md)
- 验证：主题专项测试 13 项通过，完整 `npm test`、`npx tsc --noEmit` 和 `npm run build -- --configLoader runner` 通过；覆盖主题过滤、自动公开、官方截止日和人工下架规则。标准 `npm run check` 的 Vite esbuild 配置加载器因沙箱拒绝访问工作区父目录失败，改用 runner 加载器完成同一生产构建。尝试本地 48 来源同步时，环境网络对所有来源返回 `fetch failed`，系统按失败保护暂停旧记录公开；未获得新抓取结果，分类仍需用真实内容持续校准。

## 2026-11-12

### TRM-CONSULAR-005：补齐叶卡捷琳堡与米兰提醒来源

- 模块：外交部及驻外使领馆安全提醒
- 结果：将驻叶卡捷琳堡、驻米兰官网首页加入来源白名单，亚洲维持 25 个、欧洲增至 20 个官方发布站点，连同中国领事服务网及驻悉尼、布里斯班共 48 个来源。两站当前以首页发现文章，后续需确认稳定提醒栏目。清津暂未确认独立可用发布页；外交部名录注明亚丁总领馆暂时关闭，均不纳入活跃采集。
- 文档：[驻外使领馆来源目录](CONSULAR_SOURCE_CATALOG.md)、[无后台直接展示方案](CONSULAR_DIRECT_DISPLAY_PLAN.md)、[项目索引](PROJECT_INDEX.md)
- 验证：叶卡捷琳堡和米兰官网均返回 HTTP 200；全量配置 48 个来源，抓取到新增提醒 3 条，均因官方未注明有效期进入待复核。全量同步结束时公开 6 条、待复核 161 条，阿拉木图出现一次 `fetch failed`；随后单独请求其栏目返回 HTTP 200，需等待下轮全量同步确认错误清除。`npm run check`（71 项测试、TypeScript 和 Vite 构建）通过；`git diff --check` 通过。新来源当前没有新增公开提醒，符合无有效期内容需复核的门槛。

### TRM-CONSULAR-004：扩展亚洲与欧洲使领馆提醒来源

- 模块：外交部及驻外使领馆安全提醒
- 结果：将亚洲 25 个、欧洲 18 个可访问官方发布站点纳入来源白名单，另保留原有中国领事服务网、驻悉尼和驻布里斯班来源；无专用栏目入口的来源暂由官方首页发现文章。有效页面当前没有匹配提醒时作为空结果成功记录。国家动态来源区折叠展示站点清单及总数。无后台本地同步改为后台执行并自动刷新资讯状态，避免请求等待全量抓取完成。使领馆来源中超过一年的无期限禁行提醒转待复核，防止旧归档提醒自动公开。
- 边界：清津、亚丁、叶卡捷琳堡、米兰的官方入口未核实，未猜测接入；革但斯克按驻波兰使馆官网发布渠道采集。普通无期限提醒仍不自动公开。
- 文档：[驻外使领馆来源目录](CONSULAR_SOURCE_CATALOG.md)、[无后台直接展示方案](CONSULAR_DIRECT_DISPLAY_PLAN.md)、[项目索引](PROJECT_INDEX.md)
- 验证：目录中 43 个亚洲/欧洲站点均完成 HTTPS 请求及文章链接探测；实测济州、卡拉奇、古晋、达沃、杜塞尔多夫、法兰克福、汉堡、伊尔库茨克、革但斯克发布页等代表性栏目，卡拉奇和伊尔库茨克详情模板解析通过。全量本地同步正常：46 个来源、6 条公开、158 条待复核、无同步错误；敖德萨超过一年的禁行提醒已转待复核。浏览器确认来源清单 46 个链接和阿巴斯提醒第 2 页展示。`npm run check`（71 项测试、TypeScript、Vite 构建）通过；生产调度、转载许可和部署未完成。

### TRM-CONSULAR-003：首批使领馆提醒接入国家动态

- 模块：外交部及驻外使领馆安全提醒
- 结果：保留中国领事服务网并接入驻福冈、新潟、槟城、悉尼、布里斯班 5 个经实测的栏目；服务端采集并提取来源、发布时间、正文和内容哈希，增加有效性决定、复核字段及文件化人工覆盖。国家动态只读取通过公开门槛的提醒，并显示发布机构、时间、原文链接、官方有效期说明和最近核验时间。人工下架优先于自动分类，人工批准到期后回到待复核，官方过期提醒不可被人工恢复。
- 文档：[无后台直接展示方案](CONSULAR_DIRECT_DISPLAY_PLAN.md)、[驻外使领馆来源目录](CONSULAR_SOURCE_CATALOG.md)、[项目索引](PROJECT_INDEX.md)
- 验证：`npm run check`（67 项测试、TypeScript 和 Vite 构建）通过；5 个来源真实栏目与详情页解析通过；生产调度、全文转载许可和生产验收未完成。

### DEC-007 / TRM-CONSULAR-002：确定无管理后台阶段的受控自动展示方案

- 模块：外交部及驻外使领馆安全提醒
- 结果：明确服务端定时采集、原文私有存储、有效性判断、公开展示数据集和文件化人工例外配置的分层方案；没有官方有效期的普通安全提醒默认待复核，暂勿/请勿前往类提醒在来源持续可核验且未发现替代/撤回时可展示，并公开最近核验时间和有效期说明。
- 文档：[无后台直接展示方案](CONSULAR_DIRECT_DISPLAY_PLAN.md)、[决策记录](DECISIONS.md)、[项目索引](PROJECT_INDEX.md)
- 验证：方案与现有外交部安全提醒 V1、使领馆来源目录及当前服务端文件缓存实现逐项核对；未修改业务代码，未运行代码测试。

### DEC-006 / TRM-CONSULAR-001：将全球领事旅行风险等级地图列为首版外储备需求

- 日期：2026-11-12
- 模块：外交部及使领馆安全提醒、地图与区域交互
- 结果：记录后续从中国领事服务网采集全球国家/地区旅行风险等级并在 Mapbox 显示行政区分区填色的构想；明确不纳入首版、暂不开发。保存页面规模及抽样结论、边界匹配与复用许可等重启评估前置条件。
- 文档：[开发计划](DEVELOPMENT_PLAN.md)、[决策记录](DECISIONS.md)、[项目索引](PROJECT_INDEX.md)
- 验证：核对官方目的地目录、阿富汗和俄罗斯风险页面及网站声明；未修改代码，未开始全量采集或地图匹配。

### 2026-11-12：Mapbox 图层开关替换为弹力丸

- 结果：Mapbox 图层控制的理赔热力和天气风险开关均改用 54×24px StretchPillToggle 视觉层，checked 仍由 Base UI 受控管理，既有图层互斥业务回调保持不变；关闭 autoplay，保留按压玻璃效果及离屏暂停。
- 验证：`npm run build`；本机 5173 浏览器验证两处开关的 Tab 焦点、Space/Enter/点击、互斥状态同步及 54×24px 尺寸，细节见 [QA](QA.md#2026-11-12-mapbox-理赔图层弹力丸开关) 和 [天气风险专项](QA.md#2026-11-12-mapbox-天气风险弹力丸开关)。

### DEC-005：确认理赔展示仅纳入已结案案件（历史口径）

- 模块：理赔数据与商业接入
- 结果：该决定曾规定报案日期统计及重开、撤销的同步要求，现由 DEC-009 替代。此条仅保留历史沿革，不得作为当前公司 API 接入规则。
- 文档：历史记录；当前规则见 `COMMERCIAL_RUNBOOK.md` 和 DEC-009。
- 验证：历史口径保留；当前测试 API 尚未实际接入。

### TRM-MAP-002：点击省内城市，镜头推进后打开城市报案明细

- 模块：地图与区域交互、理赔数据与本机试点
- 结果：在省级地图点击城市区域或城市排行，镜头动画结束后打开该城市报案明细，保留当前筛选、金额降序和分页；关闭后保持镜头。省级摘要继续查询全省，地图保持市级热力边界。
- 实现：复用原居中明细弹窗，根据省/市范围查询；Mapbox 城市选择等待 moveend，并在新的地图操作或范围切换时取消旧回调。
- 文档：运行说明、Mapbox 说明、决策记录、README、项目索引及 QA 记录。
- 验证：npm run check（63 项逻辑测试、TypeScript、Vite 构建）通过；9 项浏览器专项已通过，覆盖 SVG 实际点击洛阳、Mapbox 城市排行、重复打开、分页、减少动画手机布局、省级明细及原有导航。实际批次洛阳明细 88 件，与河南省内洛阳统计件数及金额一致。未重跑完整 UI 套件。

### 2026-11-11：从案件明细中移除案件经过列

- 模块：理赔数据与本机试点
- 结果：省级报案明细和区域案件详情表格不再展示“案件经过”；数据接入与 API 字段保持不变。
- 验证：`npm run build` 通过；省级报案明细桌面/手机 UI 用例通过。地图长流程 UI 用例在后续“详情案件类型”步骤超时。

### TRM-MAP-001：地图停止普通城市区县下钻并按省级展示案件明细

- 模块：地图与区域交互、理赔数据与本机试点
- 结果：地图只在全国和省级两层浏览；省级地图继续按市聚合理赔热力，避免将市级案件误落到区县造成无热力；省级摘要提供本省案件明细；直辖市用完整市域及全部案件合计着色。
- 文档：更新 [README](../README.md)、[理赔试点记录](CLAIMS_PILOT.md)、[项目索引](PROJECT_INDEX.md)。
- 验证：npm run check 通过；两级地图、省级案件明细、城市焦点、预报联动与移动端相关 Playwright 用例 7 项通过，Mapbox 四川→阿坝州聚焦、省级明细及重庆完整市域专项 1 项通过；claims:verify 对实际批次 398 个统计范围对账通过。完整 UI 套件仍有 15 项失败、15 项通过、5 项跳过；这是调整测试前的首轮结果；失败涉及旧层级/界面断言及其他当前工作区 UI 场景，未作为本次专项验收通过。

### TRM-WEATHER-007：过滤影响较低官方预警

- 模块：天气与风险展示
- 结果：Mapbox 全国天气面板通过 `excludeSeverity=minor` 过滤影响较低的官方预警，其他等级正常展示；全国天气接口默认行为保持全量。筛选在缓存聚合后执行，不降低和风天气上游请求次数。
- 验证：`tests/weather-api.test.ts` 覆盖低影响过滤、默认全量响应和非法参数。

### TRM-WEATHER-006：官方预警缓存按北京时间时点失效

- 模块：天气与风险展示
- 结果：官方预警缓存于北京时间 06:00、08:00、10:00、14:00、16:00、20:00、次日 00:00 失效；失效后由下一次天气请求触发 API 拉取，不做后台定时请求。
- 验证：`npm test`（63 项通过）；`npm run build` 通过（Mapbox 页面 chunk 大于 500 kB 的既有提示）。

### TRM-WEATHER-005：按北京时间每日刷新全国七天预报

- 模块：天气与风险展示
- 结果：全国 31 个代表点的七天预报缓存至下一个北京时间 00:00；官方预警当时仍按 30 分钟缓存，后续官方预警缓存时点调整见 [TRM-WEATHER-006](#trm-weather-006官方预警缓存按北京时间时点失效)。两类数据独立缓存并合并进程内并发。
- 验证：`npm test -- --runInBand`（62 项通过）；`npm run build` 通过（Mapbox 页面 chunk 大于 500 kB 的既有提示）。

### 2026-11-11：精简七天天气来源说明

- 模块：天气与风险展示
- 结果：删除“未来 7 天”预报来源段落中的代表坐标免责声明和和风天气归因链接，保留天气来源及更新时间。
- 验证：`npx playwright test tests/weather-scroll.spec.ts --reporter=line --trace=off`；`npm run build`。

### 2026-11-10：替换摘要卡片案件与理赔图标

- 结果：旅行风险地图 `SummaryCards` 的报案件数图标为 40×40px、理赔金额图标为 35×35px，均移除背景并兼容浅色、深色和玻璃样式。
- 验证：`npm run build` 通过。

### 2026-11-10：支持展开长官方预警正文

- 模块：天气与风险展示
- 结果：Mapbox 天气面板中的官方预警正文超过 120 个字符时先折叠展示，正文末尾提供展开/收起图标。
- 验证：`npx playwright test tests/weather-scroll.spec.ts --reporter=line --trace=off`（2 项通过）；`npm run build` 通过。

### 2026-11-10：统一官方预警卡片文字层级

- 模块：天气与风险展示
- 结果：官方预警卡片标题、正文和时间信息分别调整为 12px、10px、9px，与未来 7 天重点天气卡片对应文字层级一致。
- 验证：天气面板回归用例增加卡片文字字号断言。

### 2026-11-10：统一天气面板分区标题字号

- 模块：天气与风险展示
- 结果：“当前官方预警”标题字号与“保游提示未来 7 天重点天气”统一为 14px，保持两个天气分区的层级一致。
- 验证：天气面板回归用例增加计算字号断言；逻辑测试与构建通过。

## 2026-11-10

### 2026-11-10：Mapbox 天气来源说明左对齐

- 模块：天气与风险展示
- 结果：Mapbox“未来 7 天”模块中的天气来源说明统一左对齐，便于与预报内容起始位置对齐；其他页面的来源说明样式不变。
- 验证：`npx playwright test tests/weather-scroll.spec.ts --reporter=line --trace=off`；`npm run build`。

### 2026-11-10：调整全国天气面板标题层级

- 模块：天气与风险展示
- 结果：删除 Mapbox 全国天气面板中的“全国天气风险”标题和代表点查询说明；将“保游提示未来 7 天重点天气”提升为与原标题相同的字号，并保留重点天气数量信息。
- 验证：`npx playwright test tests/weather-scroll.spec.ts --reporter=line --trace=off` 1 项通过；`npm run build` 通过（保留既有 Mapbox chunk 大于 500 kB 提示）。

### 2026-11-10：移除重点天气图标背景块

- 模块：天气与风险展示
- 结果：Mapbox“保游提示未来 7 天重点天气”卡片去除天气 SVG 图标背后的褐色方形背景、圆角和内边距，仅保留图标本身。
- 验证：`npx playwright test tests/weather-scroll.spec.ts --reporter=line --trace=off` 通过；`npm run build` 通过（保留既有 Mapbox chunk 大于 500 kB 提示）。

### TRM-WEATHER-004：接入 QWeather 天气图标资源

- 模块：天气与风险展示
- 结果：将 QWeather Icons 1.8.0 的 SVG 图标和许可证放入 `public/weather/qweather-icons/`；和风预报的 `conditionCode` 自动匹配同编号图标，预测重点天气卡片同步复用该代码；虚拟天气或资源异常时继续使用语义图标兜底。
- 文档：[接口约定](INTEGRATION.md)、[项目索引](PROJECT_INDEX.md)
- 验证：`npm test` 61 项通过；`npm run build` 通过（保留既有 Mapbox chunk 大于 500 kB 提示）。

本文件追加已完成的实质性项目变更，帮助从需求/任务追到结果、文档和验证。它不是完整 Git 提交日志，也不存放 AI 对话全文。小型修复可用日期和模块记录；新功能或需求变化使用 `TRM-<MODULE>-NNN` 编号，例如 `TRM-CLAIMS-001`。模块代号应保持简短且一致。

### 2026-11-12：Mapbox 阈值图例跟随右侧抽屉

- 结果：理赔及资讯右侧抽屉打开时，阈值图例和刻度标签平滑移至抽屉左侧；抽屉关闭后回到原位。手机底部抽屉仍沿用原图例隐藏行为。
- 验证：`tests/mapbox.spec.ts` 新增理赔、资讯抽屉开合与图例边界回归检查。

### 2026-11-12：修正移动端控制与资讯面板遮挡

- 结果：移动端打开地图控制时，阈值图例移至左侧空白地图区域；资讯面板底部为 Mapbox 版权控件预留空间，分页和来源信息不再被覆盖。
- 验证：新增移动端 Playwright 检查，确认图例位于控制面板左侧且资讯来源区域保持在面板内。

## 2026-11-06

### TRM-GOV-001：建立功能账本与变更链

- 模块：项目治理
- 结果：新增 AI 工作约定、项目功能索引、变更记录和决策记录；明确工作区未提交状态需标记待核实，不回溯搬运旧对话。
- 文档：[AGENTS.md](../AGENTS.md)、[PROJECT_INDEX.md](PROJECT_INDEX.md)、[DECISIONS.md](DECISIONS.md)
- 验证：人工核对新增文档之间的相对链接和索引中的专题文档路径；未运行代码测试（本次仅新增管理文档）。
- 基线说明：截至记录时仓库存在大量未提交及未跟踪改动；本条记录不表示这些改动已审查、提交或发布。

## 2026-11-09

### 2026-11-10：移除重点天气数量提示

- 模块：天气与风险展示
- 结果：删除全国天气面板中的“还有 N 项重点天气，已按级别和日期排序。”提示，保留重点天气列表、排序和滚动能力。
- 验证：专项 Playwright 通过；`npm run build` 通过。

### 2026-11-10：统一官方预警卡片并按内容显示天气图标

- 模块：天气与风险展示
- 结果：官方预警卡片复用“保游提示未来 7 天重点天气”卡片的渐变、圆角和内阴影；标题图标按预警内容显示雾霾、降雨、雷暴、降雪、大风、台风或高温等天气 SVG，并保留官方颜色。
- 验证：专项 Playwright 通过；`npm test` 61 项通过；`npm run build` 通过。

### 2026-11-10：为天气 SVG 图标增加类型颜色

- 模块：天气与风险展示
- 结果：和风外部天气 SVG 按天气类型着色：晴天黄色、云层蓝灰、降雨蓝色、雷暴紫色、风青色、降雪冰蓝、雾灰色、台风红色。
- 验证：专项 Playwright 通过；`npm test` 61 项通过；`npm run build` 通过。

### 2026-11-10：增强官方预警图标视觉表现

- 模块：天气与风险展示
- 结果：官方预警标题图标增加同色低透明度填充并加粗描边，保留图标内部细节和各预警的官方颜色。
- 验证：专项 Playwright 通过；`npm test` 61 项通过；`npm run build` 通过。

### 2026-11-10：官方预警卡片增加告警图标

- 模块：天气与风险展示
- 结果：每条官方预警标题前增加告警图标，图标颜色跟随该条预警的官方颜色；严重程度文字和原有颜色逻辑保持不变。
- 验证：专项 Playwright 通过；`npm test` 61 项通过；`npm run build` 通过。

### 2026-11-10：优化官方预警文案及排序

- 模块：天气与风险展示
- 结果：官方预警显示为“影响较低 / 中等影响 / 严重影响 / 极端影响”，并按影响程度从高到低排序；同级按预计失效时间排序。官方颜色保持原样。
- 验证：专项 Playwright 通过；`npm test` 61 项通过；`npm run build` 通过。

### 2026-11-10：优化未来重点天气提示文案

- 模块：天气与风险展示
- 结果：Mapbox 天气面板标题改为“保游提示未来 7 天重点天气”，并将液态玻璃主题下标题颜色调整为深青色，提升浅色背景上的可读性。
- 验证：`npx playwright test tests/weather-scroll.spec.ts --reporter=line` 通过；`npm test` 60 项通过；`npm run build` 通过。

### 2026-11-10：官方预警严重程度中文化

- 模块：天气与风险展示
- 结果：官方预警严重程度由 `一般/较重/严重/极端` 中文标签展示；未知等级按官方颜色码显示中文颜色名称。原有颜色内联样式、字体和布局保持不变。
- 验证：`npx playwright test tests/weather-scroll.spec.ts --reporter=line` 通过；`npm test` 60 项通过；`npm run build` 通过。

### 2026-11-10：统一官方预警卡片可读背景

- 模块：天气与风险展示
- 结果：Mapbox 官方预警卡片复用未来 7 天天气模块的浅色背景、边框和内阴影，并在液态玻璃加载完成态保持一致，提升预警标题、正文和时间信息的对比度。
- 验证：`npx playwright test tests/weather-scroll.spec.ts --reporter=line` 通过；`npm run build` 通过。

### 2026-11-10：修复 Mapbox 全国天气面板滚动

- 模块：天气与风险展示
- 结果：全国天气风险面板改为单一纵向滚动容器，预测重点天气和当前官方预警均可完整浏览；取消内部预测列表对滚轮的截断。
- 验证：新增 `tests/weather-scroll.spec.ts`，专项 Playwright 通过；`npm test` 60 项通过；`npm run build` 通过。

### TRM-WEATHER-003：Mapbox 全国七天预测与官方预警并列接入

- 模块：天气与风险展示
- 结果：新增 31 个大陆省级代表点的七天预报风险汇总和和风实时官方预警；Mapbox 面板及地图图层分开展示预测重点天气与官方预警，不混用等级；基础 SVG 天气保持虚拟数据。
- 规则：预测阈值区分极端天气和相对重点关注；官方预警按生效/失效、`update/supersedes`、`cancel` 生命周期过滤，同 ID 命中点合并。代表坐标结果不扩展成行政区覆盖结论。
- 工程：全国天气以 4 并发工作线程查询，每点并行取预报和预警，进程内缓存 30 分钟并合并并发请求；分别呈现预测和预警失败点。
- 文档：[接口约定](INTEGRATION.md)、[QA 记录](QA.md)、[项目索引](PROJECT_INDEX.md)、[决策记录](DECISIONS.md)
- 验证：`npm test` 60 项通过；`npm run build` 通过（Mapbox 页面 chunk 大于 500 kB 提示）；本机全国接口单次实调 31/31 预报点及 31/31 预警点成功，返回 35 项重点天气、16 条有效预警。Mapbox 专项 Playwright 在缺失的既有品牌图片断言处失败，未执行到天气 UI 断言；用户确认实际底图正常。生产套餐、容量或部署尚未验收。

### TRM-WEATHER-001：接入和风天气每日预报 PoC

- 模块：天气与风险展示
- 结果：新增服务端和风天气每日预报 v1 适配器，地区编码使用现有代表坐标请求七天预报；归因信息可见，失败不会回退为虚拟预报。全国地图天气风险情景仍明确为虚拟数据，官方预警未纳入本次 PoC。
- 配置：本机 `.env`（Git 忽略）使用 `QWEATHER_API_HOST` 与 `QWEATHER_API_KEY`；仓库提供 `.env.example` 占位示例，不记录凭据。
- 授权：项目方确认已取得商业产品授权；具体套餐调用量、配额、缓存策略和生产部署配置仍待核验。
- 验证：`npm test` 55 项通过；`npm run build` 通过（有既存 Mapbox chunk 体积提示）；使用项目方提供的凭据请求杭州七天预报成功，返回 7 天数据和 1 条归因信息；经本地 `/api/v1/weather?city=330100` 路由验证成功。凭据未写入仓库、前端构建物或请求 URL。
- 状态：未提交 PoC，不代表生产部署或供应商套餐/容量验收完成。

### TRM-WEATHER-002：限定和风预报在 Mapbox 地图

- 模块：天气与风险展示
- 结果：和风真实七天预报只在 Mapbox 天气抽屉及 Mapbox 区域详情启用；基础 SVG 地图及其详情继续使用虚拟预报，地图风险情景保持不变。
- 实现：天气路由支持 `source=demo` 明确选择虚拟数据；无效来源值返回 400。
- 验证：`npm test` 55 项通过；`npm run build` 通过。本机 Chrome 请求记录确认 SVG 地区预报带 `source=demo`、Mapbox 地区预报不带该参数；新增 SVG/Mapbox UI 自动化断言覆盖此边界。
- 运行状态：项目方确认实际 Mapbox 底图正常显示；本机自动化环境的偶发初始化等待超时不作为产品故障结论。

### 天气 API 市场调研与采购建议

- 模块：天气与风险展示
- 结果：完成中国境内天气 API 供应商公开资料调研，形成和风天气、彩云天气、高德天气、聚合 API 及官方气象来源的功能、预警、授权、成本、工程接入和 PoC 对比；建议和风天气与彩云天气进入正式 PoC，暂不把任何供应商视为已批准生产来源。
- 文档：[天气 API 市场调研与采购建议](../outputs/weather-api-market-research-report.docx)、[项目索引](PROJECT_INDEX.md)
- 验证：核对项目天气接口约定、开发计划、公开供应商文档与价格/计费页面；供应商企业报价、SLA、商业授权和底层数据责任尚未取得，需商务/合同复核。

### 领事提醒来源目录初步整理

- 模块：外交部及驻外使领馆安全提醒
- 结果：新增驻外使领馆来源目录，记录用户所列使领馆官网的最终地址、首页可见的栏目候选、提醒样例和待核验状态，并补查部分未提供的官方域名。
- 文档：[驻外使领馆来源目录](CONSULAR_SOURCE_CATALOG.md)、[项目索引](PROJECT_INDEX.md)
- 验证：通过官网首页 HTTPS 请求检查重定向、标题和首页可见链接；未验证全站历史、分页结构、抓取选择器、更新频率或转载许可，因此目录只作为采集调研输入，不是已验收抓取配置。
### 2026-11-10：Mapbox 热力图增加竖向阈值标志

- 模块：地图与区域交互、天气与风险展示
- 结果：Mapbox 理赔热力增加五档分位色阶标志，天气热力增加常态/重点/极端三档风险标志；两者均竖向放置在地图模块底部，并随当前图层切换，侧边抽屉打开时自动避让。
- 验证：`npm run build`；Mapbox 页面 DOM 与样式专项检查。

### 2026-11-10：调整 Mapbox 竖向阈值标志位置与样式

- 模块：地图与区域交互、天气与风险展示
- 结果：移除阈值标志的白色背景、标题和方向描述，仅保留竖向色带与档位标记；位置调整到右侧缩放控件下方。将拾取区域改为可定位，避免开发者工具因 `pointer-events: none` 穿透到 Mapbox 画布。
- 验证：`npm run build`；本地浏览器检查右下方位置和开发者工具拾取行为。
