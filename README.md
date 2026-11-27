# 保游网 · 全国旅行风险地图

可运行的视觉与交互原型。使用 React、TypeScript、Mapbox GL JS 和本地演示 API。

Cloudflare Pages 公共演示版：[baoyou-travel-risk-map.pages.dev](https://baoyou-travel-risk-map.pages.dev/)。该地址只提供虚拟理赔、虚拟天气和空白领事提醒数据，不是正式业务系统，不含本机试点批次。

2026-11-03（历史试点）：当时本机理赔试点从表格导入，按报案日期及“预估理赔金额 + 理赔金额”计算。该 PGlite 快照和口径不属于当前 SQL Server 测试数据；相关样例见 [理赔试点记录](docs/CLAIMS_PILOT.md)。

2026-11-20：理赔运行和批次流程已开始适配 SQL Server；本机 Windows 集成认证只读连接通过。测试库 `TRM_Claims_Test`、contained users 和迁移尚未执行，需 DBA 明确批准实例级 contained database authentication 后继续。PGlite 保留作自动化测试夹具；历史 Supabase/PostgreSQL 草案不再是活动数据库路径。商业 API、网络边界和数据库角色仍需安全/业务验收。

2026-10-16（历史实现）：新增 PGlite 本机理赔验证模式和首批历史试点数据。当前代码路径已转向 SQL Server 测试适配；原试点快照不代表 SQL Server 已有理赔数据。

2026-09-23（历史 SVG 地图实现）：当时的地区天气底色与 SVG 天气覆层规则已由 Mapbox 唯一地图运行路径替代，保留该日期作为实现沿革。

`npm run dev:demo` 与 `npm start` 使用虚拟案件。理赔 SQL Server 测试库尚未完成初始化；`npm run dev`/`npm run dev:claims` 要求先完成 DBA 授权、`npm run claims:setup-test-db`、导入及批次复核发布。试点服务仅监听本机，不应公开到互联网。页面不做用户登录；天气和预警仍为虚拟数据。商业模式仍有 SSO 强制校验，正式启用前需适配。视觉参考用户提供的蓝白立体地图截图，背景使用本地矢量插画，地图仍为可交互组件。

## 本地启动

需要 Node.js 22.12+（本次验证使用 Node 24）、npm。

```powershell
npm ci
npm run claims:check-sqlserver
npm run claims:setup-test-db
npm run claims:import -- "<受控位置中的XLS或CSV绝对路径>"
npm run claims:review -- "<批次版本>"
# 完成逐项复核后，以不同数据库角色执行 claims:resolve 和 claims:release
npm run claims:verify
npm run dev:claims
```

`claims:setup-test-db` 会在 SQL Server 实例启用 contained database authentication 后创建专用测试库及独立角色；当前实例该设置关闭，命令会停止，不会自动更改。

打开 http://127.0.0.1:5173 。前端 5173，API 8787，默认仅监听本机；页面数据请求通过 Vite 代理转发。需要查看虚拟数据时运行 `npm run dev:demo`。

首次克隆已包含地图资源，无需依赖第三方实时下载。更新地图执行 `npm run maps:sync`；脚本只下载缺失文件，现有资源保留原哈希。行政区划版本更新应单独审核后替换并重新生成清单。

```powershell
npm run check
npm run test:ui
npm run build
npm start
```

最后两条可在 http://127.0.0.1:8787 预览构建产物。构建命令生成静态文件，不表示可生产上线；服务端拒绝以生产模式运行 demo 或本机 pilot。UI 测试默认使用本机 Chrome；其他环境设置 `CHROME_PATH` 为浏览器可执行文件路径。

## 已实现

- 地图使用 Mapbox GL JS 全球地球视图作为唯一运行引擎。地区统计、筛选和行政区 GeoJSON 由应用共用；不再保留 SVG 基础地图回退入口。Mapbox 接入与 Token 配置见 [docs/MAPBOX.md](docs/MAPBOX.md)。地区汇总着色不代表已有全球理赔数据。

- 蓝白品牌地图工作台、用户提供的保游网 Logo、折叠筛选与搜索、区域排行、7 天天气预报。首页已去除介绍区和统计卡片，地图占据首屏主体。
- Mapbox GL JS 渲染行政区 GeoJSON 和汇总热力，支持球面视图、旋转、缩放、拖动及地区导航；不提供 SVG 地图切换。
- 参考图风格的宽侧栏、天气风险图层、山水云层与飞机装饰；理赔金额/件数通过行政区填色表示，天气预测与官方预警分层展示。未新增境外理赔业务。
- 地图仅在全国与省级两层浏览；省级地图以城市为统计和着色单元，不再进入区县地图。省级摘要查询全省明细，省内点击城市在镜头推进后查询该市明细。
- 地区点击与排行联动、镜头推进、拖动、滚轮缩放、按钮缩放、复位、全屏及面包屑返回。
- 搜索省、市并进入所属省级地图，按案件类型和日期筛选，金额/数量热力切换。
- 省级报案明细弹窗，服务端金额降序及分页；原生 dialog 提供焦点约束和 Esc 关闭。
- 悬停地图高亮并滚动右侧排行；全国点击省份进入省级地图，省内点击城市推进并居中后打开该市报案明细，关闭弹窗保留镜头。
- 天气抽屉并列展示七天预测重点天气与当前官方预警；Mapbox 地图风险图层显示预测/预警数据。目的地七天预报使用地区代表坐标，不代表行政区全域或气象站实况。
- 手机响应式布局、减少动画模式、空数据、错误重试、地图缺失提示、请求取消。
- 本地演示 API：参数验证、金额按整数分计算、基本限流、安全响应头、不记录案件内容的访问日志。

## 地图与示例数据

边界来自用户指定的 [DataV.GeoAtlas](https://datav.aliyun.com/portal/school/atlas/area_selector)，下载其 GeoJSON 并作为 Mapbox GeoJSON source 加载。未用示意矩形拼图或 AI 绘制行政边界。

- 34 个省级节点、363 个市级节点、2,840 个区县节点（本次下载的来源快照，不代表现行全国行政区划总量）。
- `public/maps/manifest.json` 记录来源 URL、字节数、SHA256、下载时间与无下级资源节点。
- 某些省直管县级市在来源中标为 city，台湾及部分不设区城市没有 `_full` 数据；原型停在可用层级，明确提示缺失，不创造区县。
- 地图文件约 27.7 MB，按当前区域懒加载，首页不加载全部文件。
- 金额、类型、日期来自固定种子的虚拟记录，金额为人民币分；同一天重启结果稳定，日期窗口随演示启动日生成。
- “暂无演示案件”不等于实际零风险；未生成地质灾害信息或“风险评分”。

第三方地图的商业使用授权、行政区划时效和适用地图审核尚未完成；仅作为本地产品评审素材。正式上线需完成核验。其他前端资源为本地依赖，图标采用 lucide（ISC）；React（MIT）及 Mapbox GL JS 许可条款需按依赖和业务授权分别核验。完整版本见 lockfile，许可证以各依赖自带 LICENSE 为准。

## 文件入口

- `src/App.tsx`：页面、筛选、导航与区县抽屉。
- `src/MapboxMapView.tsx`：Mapbox GL JS 地图引擎、行政区图层和镜头交互。
- `src/map-handle.ts`：应用地图导航控件与地图渲染器之间的共享接口。
- `src/travel-theme.css`：参考图视觉主题及桌面/手机适配；`public/scene/cloud-mountain-original.webp`：从零生成的云海远山背景；`scripts/render-map-background.py`：可重复生成该背景的本地脚本；`public/scene/travel-landscape.svg`：保留的原矢量插画背景。
- `src/map-geometry.ts`：共享行政区 GeoJSON 类型、全国视图边界筛选和大陆范围处理；不改写原始地图文件。
- `src/mapbox-areas.ts`：Mapbox 地区汇总填色和热力分档。
- `shared/weather.ts`、`src/WeatherIcon.tsx`：天气有效期及风险图标口径。
- `src/api.ts`：前端唯一业务请求入口。
- `docs/DEVELOPMENT_PLAN.md`：0-1 后续开发计划、上线阻塞项、优先级和正式发布门禁。
- `server/data.ts`、`server/queries.ts`：演示记录生成和统计查询。
- `shared/types.ts`：共享数据类型。
- `docs/INTEGRATION.md`：演示版接口约定；商业部署与尚未完成的生产步骤见 `docs/COMMERCIAL_RUNBOOK.md`。
- `artifacts/screenshots/`：浏览器测试生成的桌面、移动端、省市、区县截图（不提交）。

## 验证范围

`npm test` 检查跨层级对账、类型与日期过滤、分页排序、参数校验、直辖市、虚拟数据地域映射、天气时效字段和演示模式隔离；额外验证聚合不丢失/重复事件、最高等级、按区县拆点、坐标避让及持续天数去重。

`npm run test:ui` 实际运行 Chrome，验证 Mapbox 地图及全国→省份→城市导航、理赔明细、筛选、天气/理赔图层切换、抽屉联动、全球目的地搜索、减少动画和移动端布局。需要 Mapbox 公钥 Token 的真实镜头测试会在未配置 Token 时跳过。

这些检查验证本地原型，不包括 10 万用户容量、安全渗透、真实理赔对账、生产网络访问边界或天气商用服务质量。
