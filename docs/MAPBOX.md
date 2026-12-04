# Mapbox GL JS 地图

## 2026-12-02 摘要卡片调整

理赔摘要移除“拒赔案件”和“事故概率”卡片，仅保留报案量与赔付金额相关指标。该 UI 调整不改变 API 字段、统计逻辑或演示/测试/生产数据来源。

## 2026-11-25 前端性能 Phase 1（工作区未提交）

- 理赔排行行拆为 `React.memo` 组件，列表过滤和进度条最大值使用 `useMemo`，事件与节点注册回调稳定化。排行行 hover/focus 不再更新 `Workspace` 的 React state；`:hover` / `:focus-visible` 复用原 `.is-active` 的边框、背景和内阴影，地图高亮通过 `MapHandle.highlight()` 命令式更新 `setFilter`。地图 hover 仍回写排行状态并按需滚动到对应地区，双向联动未删除。
- Mapbox 组件以 `memo(forwardRef(...))` 隔离无关父级重渲染。面区数据记忆化，预报风险和官方预警按行政区编码建立索引；面积 GeoJSON 更新与标签/预警点 GeoJSON 更新拆开，切指标时不再重复提交未变化的标签和预警 source。天气图层关闭时跳过隐藏数据的风险聚合。
- 抽屉节点仍保持挂载；抽屉自身的尺寸、滑入动画、毛玻璃 ready 材质、文案、颜色、动效时长和镜头行为未改。地图控件避让的 `right` 已在后续确认的 B1 中改为 `transform`。现有滚动容器不会因关闭抽屉而卸载。
- 代码核对发现评估报告与当前工作区并非完全同一构建：当前全国 `public/maps/100000.json` 含 35 个 feature，普通全国视图过滤后约 31 个省级 feature；报告所述 3000+ 全国 feature 与“40+ state 的 fz”不能直接套用到当前源码。报告仍提供了可复现的方向，不作为当前复杂度实测。
- 验证与未完成门禁见 [QA 记录](QA.md#2026-11-25-地图性能-phase-1-工作区未提交)。本阶段没有部署。

经产品确认后，B1/B2/C1 补充修复如下：地图控件避让由 `right` 改为 `translateX`，维持桌面端开合前后的原坐标、`0.22s` 时长与 easing；玻璃库未就绪时数据抽屉的 CSS 回退模糊从 24px 降到 8px，并删除同一抽屉基础样式中的冗余滤镜声明，玻璃库 ready 后继续使用原 SDK 材质；排行榜悬停、键盘聚焦样式在默认、深色回退与浅色玻璃主题中分别复用 `.is-active` 的既有背景、边框和内阴影。详细验证见 QA 记录。本阶段未改抽屉自己的滑入动画、玻璃库 ready 后的材质、视角行为或 scrollTop。

Mapbox GL JS 是当前工作区唯一地图渲染引擎。SVG 基础地图回退入口和 ECharts SVG renderer 已从页面中移除；地区统计、地图导航接口及本地行政区 GeoJSON 仍由应用共享。Mapbox Token 缺失或服务加载失败时显示明确错误，不自动切换渲染器。

2026-11-19：Mapbox 首次进入或刷新全国地图时，镜头从带俯角的远景以 `flyTo` 推进到全国视角；省份、城市点击和手动重置继续使用原有区域聚焦动画。遵循 `prefers-reduced-motion` 时直接落到最终镜头，不播放入场动画。

从面包屑点击“全国”与点击顶栏标题使用同一返回动作：清除省/市选择并以平滑 `flyTo` 拉远至完整地球、亚洲居中的全球视角（center `[105,25]`、zoom `1.7`、pitch `0°`、bearing `0°`）。范围状态提交后再启动转场；全国边界重新加载不会覆盖目标镜头。遵循 `prefers-reduced-motion` 时直接落到最终镜头。

本机试点预览最新未审核批次时，地图标题旁显示“Beta 版”文字；无边框、底色或内边距，使用灰色文字并紧邻标题。悬停及辅助技术说明仍明确该批次尚未审核、仅供本机预览，不替代页面上的数据预览说明。

2026-11-11（TRM-MAP-001，未提交）：中国地图只在全国和省级视图之间导航。普通省份按城市统计和着色，点击城市仅聚焦；直辖市以全国边界文件中的完整市域和市级案件合计着色，不加载区县边界。省级摘要提供该省全部报案明细；境外国家热力尚未接入。

2026-11-11（TRM-MAP-002，未提交）：替代上条的“城市仅聚焦”行为。在省级地图点击城市区域或排行，镜头推进和居中结束后打开该城市的报案明细；关闭后保留当前镜头和市级热力，省级摘要仍查询全省。Mapbox 使用镜头移动完成事件打开城市明细，新的聚焦、缩放、复位、拖动或切换地图范围会取消等待中的明细打开。

顶部导航搜索通过 Mapbox Geocoding 支持全球目的地查询和地图定位；中国省市区县则从本地行政区数据搜索。全球可搜索只代表地点检索与地图定位，不代表已接入境外理赔、天气或风险数据。Vercel Preview 的 `/api/v1/geocode` 需要显式函数入口 `api/v1/geocode.ts`。

The application always loads the Mapbox GL JS globe. It uses the existing summary and weather responses, local administrative GeoJSON, and the current region navigation. Claims are shown as administrative-area fills; the project does not have claim-level coordinates for a point heatmap.

To enable the globe, create a Mapbox public token restricted to the application's approved URLs, then add it to the ignored `.env.local` file:

```dotenv
VITE_MAPBOX_ACCESS_TOKEN=pk.your_restricted_public_token
```

Restart the development server after changing the value. The token is included in browser requests by design, so restrict its allowed URLs and do not commit it. Mapbox attribution remains visible. The server Content Security Policy allows Mapbox subdomains for map resources.

This MVP does not add global claim data or replace the current weather provider. The included commercial dataset remains limited to its approved mainland-China summaries. Before production use, verify Mapbox service availability on target networks, license terms, boundary coordinate alignment, and usage-based pricing.

Mapbox 地图右下方、缩放控件下方提供无底色的竖向阈值标志：理赔热力按当前指标显示五档分位色阶，天气热力显示常态、重点风险和极端风险三档。标志只保留竖向色带和档位标记，并在天气或理赔图层切换时同步更新；打开理赔或资讯右侧抽屉时，地图控件与阈值图例均向左滑动避让，图例及刻度标签保持相对位置；打开地图控制时图例移到左侧空白地图区域，关闭面板后回到原位。

图层控制中的理赔热力和天气风险开关均使用 Base UI `Switch.Root` 管理受控状态，弹力丸仅作为视觉层渲染，尺寸为 54×24px；切换时分别同步原有理赔/天气图层互斥逻辑。天气风险开关使用青绿色轨道。键盘支持 Tab、Space 和 Enter，焦点使用可见轮廓。弹力丸关闭 autoplay，保留按压玻璃效果，拖拽关闭，并通过 IntersectionObserver 暂停离屏动画；地图控制区最多实例化两个该组件。

Mapbox 顶部导航的天气和理赔入口与对应图层保持同步：打开天气入口会切换到天气风险图层，打开理赔入口会切换到理赔热力图层；桌面端天气与理赔数据抽屉可分别位于左右两侧并列打开，移动端打开其中一个会收回另一个。打开地图控制或资讯与公告时，两个数据抽屉会收回；关闭抽屉不会改变当前已选图层。

资讯与公告抽屉的“国际动态 / 项目公告”页签使用普通按钮和固定选中态，不使用玻璃材质、滑动指示器、悬停动画或切换动画。主题筛选继续使用紧邻“国际动态”的箭头菜单。提醒主题按风险语义使用橙、红、玫红、蓝、紫等高对比色，来源名称使用深色文字以适配浅色玻璃面板。筛选值、分页、来源信息和项目公告空状态的业务行为不变。

国际动态列表按新闻卡片布局展示：首行并列主题、国家/使领馆、发布时间和右侧提示标签，中间突出官方标题及摘要，底部为来源机构和原文入口；官方有效期或最近核验信息保留在卡片正文。右侧标签根据已有提醒类型显示“重点关注”（官方标题包含暂勿/请勿前往提示）、“安全提醒”或“官方提示”，是本站的辅助浏览提示，不代表官方风险等级；提醒数据没有申报要求字段，因此不显示“需申报”。浅色玻璃主题下卡片使用独立浅色背景与细边框、较大标题和摘要字号，并预留卡片高度；资讯抽屉沿用原有宽度，窄屏元信息允许换行。

导航栏和数据抽屉按视口宽度自适应：宽屏保持天气与理赔抽屉左右并列；761–980px 平板宽度下导航换行后，抽屉避开导航；761–900px 时天气与理赔抽屉互斥，并按单列可读宽度显示。760px 及以下沿用现有底部抽屉布局，资讯抽屉为 Mapbox 版权控件留出空间；窄手机通过既有紧凑导航避免页面横向滚动。
