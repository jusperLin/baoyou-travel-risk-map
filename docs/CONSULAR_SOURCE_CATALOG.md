# 驻外使领馆安全提醒来源目录

更新时间：2026-11-12
状态：亚洲 25 个、欧洲 20 个可访问的官方发布站点已纳入本地采集白名单；独立提醒栏目仍需逐馆核验，未生产验收

## 用途与口径

本目录把首页级官网入口整理为后续采集配置的候选来源。官网栏目的名称和 URL 并不统一；“领事保护”栏目可能是静态服务说明，并非提醒文章列表。只有页面导航明确指向的栏目入口才记为“官网导航入口已发现”，文章样例只证明该馆曾发布过相关内容，不能证明栏目完整或支持稳定分页。

核验方式：2026-11-09 通过 HTTPS 请求官网首页，记录最终跳转地址和首页可见的相关栏目/文章链接；2026-11-12 对亚洲、欧洲 45 个可访问的官方发布站点再次请求并检测文章链接。未做全站历史回溯，也未验证 RSS、完整分页、更新频率、正文转载授权或页面改版后的长期稳定性。没有确认提醒栏目地址的来源暂以该站首页发现公开文章链接，并只从同域官方详情页抓取。

状态说明：

- `入口已发现`：官网首页导航可见与领事保护/提醒相关的入口；列表页是否含目标提醒仍需抽样确认。
- `仅样例`：首页发现一条或多条相关提醒文章，但尚未确认稳定的列表栏目入口。
- `待核验`：首页未发现目标入口或网站当前无法确认；不能据此断言该馆不发布提醒。
- `跳转/状态异常`：候选馆址跳转至其他机构首页或不可达，需先核实机构及域名状态。

表中“栏目候选”是依据官网首页链接生成的候选列表地址，不代表已经确认该页可稳定解析。若只列出样例文章，则不应直接以该文章 URL 作为列表抓取地址。

## 首批已接入并实测的栏目

以下 5 个栏目已在本地服务端解析器中配置，并于 2026-11-12 实际请求栏目页和最新详情页，验证了相关提醒筛选、文章链接、发布时间和正文抽取。该结果只证明本地抽样可解析，不代表源站结构长期稳定或已获全文转载许可；它们仍需纳入生产监控和定期复核。

| 驻在地 | 使领馆 | 已配置栏目 |
|---|---|---|
| 日本 | 驻福冈总领事馆 | https://fukuoka.china-consulate.gov.cn/lsfw/lqbh/ |
| 日本 | 驻新潟总领事馆 | https://niigata.china-consulate.gov.cn/wybs/lstx/ |
| 马来西亚 | 驻槟城总领事馆 | https://penang.china-consulate.gov.cn/lsfw/lstx/ |
| 澳大利亚 | 驻悉尼总领事馆 | https://sydney.china-consulate.gov.cn/lsbhyqw/lstx/ |
| 澳大利亚 | 驻布里斯班总领事馆 | https://brisbane.china-consulate.gov.cn/lsfw11/lsfw3/lstx/ |

## 亚洲、欧洲来源扩展（2026-11-12）

亚洲 25 个、欧洲 20 个可访问官方发布站点均已加入服务端来源白名单；加上原有中国领事服务网及驻悉尼、布里斯班来源，当前同步配置共 48 个来源。新增驻叶卡捷琳堡和驻米兰官网，首页分别发现 1 条和 2 条安全提醒文章链接。能够核验到提醒/通知列表的馆使用对应栏目；其余先以官方首页作为发现入口，页面有文章但当前没有匹配安全提醒时记为成功的空结果，不报成抓取故障。首页入口的历史覆盖受官网首页展示数量限制，下一步仍应逐馆换成确认过的提醒栏目。

朝鲜清津虽列入外交部名录，但目前未确认有可访问的独立官网发布页，暂不作为采集来源。外交部名录注明也门亚丁总领馆暂时关闭，因此不纳入活跃来源。驻革但斯克总领馆官网地址实际落到驻波兰使馆官网，已按上级使馆官方发布渠道接入，来源显示为“驻波兰使馆（革但斯克领区）”。

## 亚洲

| 驻在地 | 使领馆 | 官网（最终地址） | 栏目候选 | 状态/样例 |
|---|---|---|---|---|
| 日本 | 大阪 | https://osaka.china-consulate.gov.cn/ | https://osaka.china-consulate.gov.cn/xwdt/（候选） | 仅样例：提醒防范台风、勿从事非法就劳；需确认列表入口 |
| 日本 | 札幌 | https://sapporo.china-consulate.gov.cn/ | https://sapporo.china-consulate.gov.cn/zlgdt/（候选） | 仅样例：户外活动安全、野生动物袭击、地震海啸提醒 |
| 日本 | 福冈 | https://fukuoka.china-consulate.gov.cn/ | https://fukuoka.china-consulate.gov.cn/lsfw/lqbh/ | 入口已发现“领事提醒”；首页亦有多条台风提醒 |
| 日本 | 长崎 | https://nagasaki.china-consulate.gov.cn/ | https://nagasaki.china-consulate.gov.cn/lsfw/lsbhyxz/ | 入口已发现“领事保护与协助”；未发现提醒文章列表 |
| 日本 | 名古屋 | https://nagoya.china-consulate.gov.cn/ | https://nagoya.china-consulate.gov.cn/gzgg/（候选） | 仅样例：亚运会期间注意事项、自然灾害提醒 |
| 日本 | 新潟 | https://niigata.china-consulate.gov.cn/ | https://niigata.china-consulate.gov.cn/wybs/lstx/ | 入口已发现“领事提醒”；需验证栏目正文和分页 |
| 韩国 | 釜山 | https://busan.china-consulate.gov.cn/ | https://busan.china-consulate.gov.cn/lsfw/123/ | 入口已发现“领事保护”；未确认提醒列表 |
| 韩国 | 光州 | https://gwangju.china-consulate.gov.cn/ | https://gwangju.china-consulate.gov.cn/lsfwx/consulate/ | 入口已发现“领事保护与协助”；未确认提醒列表 |
| 韩国 | 济州 | https://jeju.china-consulate.gov.cn/ | https://jeju.china-consulate.gov.cn/lsfw/lsbh/ | 入口已发现“领事保护与协助”；未确认提醒列表 |
| 印度 | 加尔各答 | https://kolkata.china-consulate.gov.cn/ | https://kolkata.china-consulate.gov.cn/lsqw/、https://kolkata.china-consulate.gov.cn/zlgxw/（候选） | 仅样例：春节来印旅游提醒、旅游签证入境规则 |
| 印度 | 孟买 | https://mumbai.china-consulate.gov.cn/ | https://mumbai.china-consulate.gov.cn/zytz/（候选） | 官网及馆名已确认；仅样例：雨季安全、春节来印旅游提醒 |
| 巴基斯坦 | 卡拉奇 | https://karachi.china-consulate.gov.cn/ | 待核验 | 官网已响应，首页未发现目标提醒链接 |
| 阿联酋 | 迪拜 | https://dubai.china-consulate.gov.cn/ | https://dubai.china-consulate.gov.cn/zytz/（候选） | 仅样例：加强安全防范、暑期安全提醒 |
| 马来西亚 | 古晋 | https://kuching.china-consulate.gov.cn/ | https://kuching.china-consulate.gov.cn/lsfw/lsbh/ | 入口已发现“领事保护与协助”；未确认提醒列表 |
| 马来西亚 | 哥打基纳巴卢 | https://kotakinabalu.china-consulate.gov.cn/ | https://kotakinabalu.china-consulate.gov.cn/lsfw/zytz/（候选） | 仅样例：暑期安全提醒、沙巴入境章提醒 |
| 马来西亚 | 槟城 | https://penang.china-consulate.gov.cn/ | https://penang.china-consulate.gov.cn/lsfw/lstx/ | 入口已发现“领事提醒”；首页有假期安全提醒样例 |
| 印度尼西亚 | 登巴萨 | https://denpasar.china-consulate.gov.cn/ | https://denpasar.china-consulate.gov.cn/lsfw/tzgg/（候选） | 仅样例：雨季、涉水、地震海啸、极端天气提醒 |
| 印度尼西亚 | 泗水 | https://surabaya.china-consulate.gov.cn/ | https://surabaya.china-consulate.gov.cn/tzgg/（候选） | 官网及馆名已确认；仅样例：火山喷发与景区游览安全提醒 |
| 菲律宾 | 达沃 | https://davao.china-consulate.gov.cn/ | https://davao.china-consulate.gov.cn/lsfw/lsbh/ | 入口已发现“领事保护与协助”；未确认提醒列表 |
| 菲律宾 | 宿务 | https://cebu.china-consulate.gov.cn/ | https://cebu.china-consulate.gov.cn/tzgg/（候选） | 官网及馆名已确认；仅样例：地震灾害、涉水旅游项目提醒 |
| 越南 | 胡志明市 | https://hochiminhcity.china-consulate.gov.cn/ | https://hochiminhcity.china-consulate.gov.cn/lsfw/cjwt/（候选） | 仅样例：防范台风、电信诈骗；需确认提醒列表 |
| 沙特阿拉伯 | 吉达 | https://jeddah.china-consulate.gov.cn/ | 待核验 | 官网已响应，首页未发现目标提醒链接 |
| 朝鲜 | 清津 | 外交部名录列有该馆 | 无可用发布页 | 暂无确认可访问的独立官网发布页，不纳入自动采集 |
| 也门 | 亚丁 | 外交部名录列有该馆 | 不适用 | 外交部名录注明总领馆暂时关闭，不纳入活跃采集来源 |
| 伊拉克 | 埃尔比勒 | https://erbil.china-consulate.gov.cn/ | https://erbil.china-consulate.gov.cn/zytz/（候选） | 仅样例：假期安全、无人机袭击、签证及居留提醒 |
| 伊朗 | 阿巴斯 | https://abbas.china-consulate.gov.cn/ | https://abbas.china-consulate.gov.cn/lsfw/zytz/（候选） | 仅样例：暂勿前往伊朗、一周领事提醒 |
| 哈萨克斯坦 | 阿拉木图 | https://almaty.china-consulate.gov.cn/ | https://almaty.china-consulate.gov.cn/zytz/（候选） | 仅样例：电动滑板车新规安全提醒 |

## 欧洲

| 驻在地 | 使领馆 | 官网（最终地址） | 栏目候选 | 状态/样例 |
|---|---|---|---|---|
| 英国 | 爱丁堡 | https://edinburgh.china-consulate.gov.cn/ | 旧导航 `http://edinburgh.china-consulate.org/chn/lbqw/lstx/`；现站 `/zytz/`（候选） | 旧域名入口与新 `.gov.cn` 首页并存；样例为英国安全防范提醒，需确认旧域名是否仍有效 |
| 英国 | 贝尔法斯特 | https://belfast.china-consulate.gov.cn/ | `/tzgg/`（候选） | 仅样例：提醒北爱中国公民加强安全防范 |
| 英国 | 曼彻斯特 | https://manchester.china-consulate.gov.cn/ | `/zytz/`（候选） | 官网及馆名已确认；首页发现留学生防诈骗提醒，列表待核验 |
| 德国 | 杜塞尔多夫 | https://dusseldorf.china-consulate.gov.cn/ | `/tztg/`（候选） | 仅发现领事业务通知；未发现安全提醒样例 |
| 德国 | 法兰克福 | https://frankfurt.china-consulate.gov.cn/ | https://frankfurt.china-consulate.gov.cn/lsyw/lsbhyxz/ | 入口已发现“领事保护与协助”；未确认提醒列表 |
| 德国 | 汉堡 | https://hamburg.china-consulate.gov.cn/ | https://hamburg.china-consulate.gov.cn/lsyws/lstx/ | 入口已发现“领事提醒”；首页未发现适合游客的样例 |
| 德国 | 慕尼黑 | https://munich.china-consulate.gov.cn/ | https://munich.china-consulate.gov.cn/lsyw/zytzytx/ | 入口已发现“重要通知与提醒”；需验证是否含安全/旅行提示 |
| 俄罗斯 | 符拉迪沃斯托克 | https://vladivostok.china-consulate.gov.cn/ | `/zytz/`（候选） | 仅样例：赴俄远东旅游领事提醒 |
| 俄罗斯 | 哈巴罗夫斯克 | https://khabarovsk.china-consulate.gov.cn/ | `/lsfw/ZYTZ/`（候选） | 仅样例：假期出行、客运航线暂停及汛期安全 |
| 俄罗斯 | 喀山 | https://kazan.china-consulate.gov.cn/ | 待核验 | 官网已响应，首页未发现目标提醒链接 |
| 俄罗斯 | 圣彼得堡 | https://saintpetersburg.china-consulate.gov.cn/ | `/zytz/`、`/lsxx/`（候选） | 官网及馆名已确认；样例：留学相关提醒、假期安全提醒 |
| 俄罗斯 | 叶卡捷琳堡 | https://ekaterinburg.china-consulate.gov.cn/ | 官网首页 | 官网首页可访问，发现 1 条安全提醒文章链接；栏目入口仍需核验 |
| 俄罗斯 | 伊尔库茨克 | https://irkutsk.china-consulate.gov.cn/ | https://irkutsk.china-consulate.gov.cn/lsfw/lsbh/ | 入口已发现“领事保护与协助”；未确认提醒列表 |
| 西班牙 | 巴塞罗那 | https://barcelona.china-consulate.gov.cn/ | https://barcelona.china-consulate.gov.cn/lsfw/lsbhhxz/ | 入口已发现“领事保护和协助”；首页有多条旅游、天气及公民安全提醒 |
| 意大利 | 佛罗伦萨 | https://firenze.china-consulate.gov.cn/ | `/tztg/`（候选） | 仅样例：提醒注意消防安全 |
| 意大利 | 米兰 | https://milano.china-consulate.gov.cn/ | 官网首页 | 官网首页可访问，发现 2 条安全提醒文章链接；栏目入口仍需核验 |
| 波兰 | 革但斯克 | https://pl.china-embassy.gov.cn/ | 待核验 | 用户给出的馆址跳转至驻波兰使馆首页；核实该馆是否仍有独立网站及发布渠道 |
| 瑞典 | 哥德堡 | https://gothenburg.china-consulate.gov.cn/ | https://gothenburg.china-consulate.gov.cn/lsfwx/lsbh/ | 入口已发现“领事保护与安全提醒”；首页有拍摄敏感设施提醒 |
| 法国 | 马赛 | https://marseille.china-consulate.gov.cn/ | https://marseille.china-consulate.gov.cn/yqts/（入口名“领事保护”）；文章亦见 `/lsfwgg/` | 入口已发现；首页有南法旅游安全提醒样例，需确认实际文章列表位置 |
| 乌克兰 | 敖德萨 | https://odessa.china-consulate.gov.cn/ | `/zlgxw/`（候选） | 首页样例为 2022 年撤离期间紧急提醒；需确认当前机构及站点是否仍更新 |

## 非洲

| 驻在地 | 使领馆 | 官网（最终地址） | 栏目候选 | 状态/样例 |
|---|---|---|---|---|
| 南非 | 开普敦 | https://capetown.china-consulate.gov.cn/ | https://capetown.china-consulate.gov.cn/lsfw_0/lsbhyxz/ | 入口已发现“领事保护与协助”；首页有多条安全提醒样例 |
| 南非 | 德班 | https://durban.china-consulate.gov.cn/ | https://durban.china-consulate.gov.cn/lsfw/lsbhyxz/ | 入口已发现“领事保护与协助”；提醒列表待核验 |
| 南非 | 约翰内斯堡 | https://johannesburg.china-consulate.gov.cn/ | https://johannesburg.china-consulate.gov.cn/lsfw/zytz/ | 入口已发现；首页有安全防范、旅游须知等内容 |
| 埃及 | 亚历山大 | https://alexandria.china-consulate.gov.cn/ | 待核验 | 官网及馆名已确认，首页未发现目标提醒栏目 |
| 赤道几内亚 | 巴塔 | https://gq.china-embassy.gov.cn/ | 待核验 | 用户给出的馆址跳转至驻赤道几内亚使馆首页；需确认领馆是否有独立站点/提醒渠道 |
| 坦桑尼亚 | 桑给巴尔 | https://zanzibar.china-consulate.gov.cn/ | 待核验 | 官网及馆名已确认，首页未发现目标提醒栏目 |

## 美洲

| 驻在地 | 使领馆 | 官网（最终地址） | 栏目候选 | 状态/样例 |
|---|---|---|---|---|
| 美国 | 纽约 | https://newyork.china-consulate.gov.cn/ | `/lbqw/lsbhyxz/lstx/`（候选） | 首页发现领事保护服务入口及防诈骗提示；安全提醒列表待确认 |
| 美国 | 旧金山 | https://sanfrancisco.china-consulate.gov.cn/ | https://sanfrancisco.china-consulate.gov.cn/lsfw/LSBH1/ | 入口已发现“领事保护与协助”；列表待确认 |
| 美国 | 洛杉矶 | https://losangeles.china-consulate.gov.cn/ | https://losangeles.china-consulate.gov.cn/lbqw/lsbhyxz/lstx/ | 入口已发现“领事提醒”；首页有赴美旅行和安全提醒样例 |
| 美国 | 芝加哥 | https://chicago.china-consulate.gov.cn/ | `/zytz_0/`（候选） | 仅样例：赴美、加、墨观赛提醒；需核对页面中其他安全内容 |
| 加拿大 | 多伦多 | https://toronto.china-consulate.gov.cn/ | https://toronto.china-consulate.gov.cn/lsfw/lsbh_1/ | 入口已发现“领事保护与协助”；首页样例主要为防诈骗 |
| 加拿大 | 卡尔加里 | https://calgary.china-consulate.gov.cn/ | https://calgary.china-consulate.gov.cn/lsfw/lsbh/ | 入口已发现“领事保护与协助”；未发现提醒样例 |
| 加拿大 | 温哥华 | https://vancouver.china-consulate.gov.cn/ | https://vancouver.china-consulate.gov.cn/lsfw/lsbh/ | 入口已发现；首页有涉水安全提醒样例 |
| 加拿大 | 蒙特利尔 | https://montreal.china-consulate.gov.cn/ | https://montreal.china-consulate.gov.cn/zjfw/lsbh1/ | 入口已发现“领事保护与协助”；未发现提醒样例 |
| 巴西 | 里约热内卢 | https://riodejaneiro.china-consulate.gov.cn/ | 待核验 | 官网已响应；首页未发现安全提醒样例 |
| 巴西 | 圣保罗 | https://saopaulo.china-consulate.gov.cn/ | https://saopaulo.china-consulate.gov.cn/zlggghtx/ | 入口已发现“总领馆公告和提醒”；需确认分页与安全类内容 |
| 巴西 | 累西腓 | https://recife.china-consulate.gov.cn/ | https://recife.china-consulate.gov.cn/lsfw/lsbh/ | 入口已发现“领事保护与协助”；提醒列表待核验 |
| 墨西哥 | 蒂华纳 | https://tijuana.china-consulate.gov.cn/ | https://tijuana.china-consulate.gov.cn/lgfw/lstx/ | 入口已发现“领事提醒”；首页有入境注意事项样例 |
| 厄瓜多尔 | 瓜亚基尔 | https://guayaquil.china-consulate.gov.cn/ | https://guayaquil.china-consulate.gov.cn/lqfw/lsbhyxz/ | 入口已发现“领事保护与协助”；首页有消防安全提醒样例 |

## 大洋洲

| 驻在地 | 使领馆 | 官网（最终地址） | 栏目候选 | 状态/样例 |
|---|---|---|---|---|
| 澳大利亚 | 悉尼 | https://sydney.china-consulate.gov.cn/ | https://sydney.china-consulate.gov.cn/lsbhyqw/lstx/ | 入口已发现“领事提醒”；首页有游客假期安全、强降雨提醒 |
| 澳大利亚 | 墨尔本 | https://melbourne.china-consulate.gov.cn/ | `/tz/`（候选） | 仅发现防诈骗提醒；安全提醒栏目待核验 |
| 澳大利亚 | 珀斯 | https://perth.china-consulate.gov.cn/ | `/tzgg/`（候选） | 仅样例：安全提醒系列、游客假期出行提醒 |
| 澳大利亚 | 布里斯班 | https://brisbane.china-consulate.gov.cn/ | https://brisbane.china-consulate.gov.cn/lsfw11/lsfw3/lstx/ | 入口已发现“领事提醒”；首页有游客出行及涉水安全提醒 |
| 澳大利亚 | 阿德莱德 | https://adelaide.china-consulate.gov.cn/ | `/lsfw_5/zytz/`（候选） | 仅样例：假期安全提示 |
| 新西兰 | 奥克兰 | https://auckland.china-consulate.gov.cn/ | `/zytz/`（候选） | 仅样例：行前准备、中秋国庆安全出行提醒 |
| 新西兰 | 克赖斯特彻奇 | https://christchurch.china-consulate.gov.cn/ | https://christchurch.china-consulate.gov.cn/lsfws/lsbh/ | 入口已发现“领事保护与协助”；提醒列表待核验 |

## 已发现的官方文章样例

以下是首页或栏目页直接发现的详情页，用于后续解析器的链接白名单、字段抽样和回归测试。它们不是各馆全部历史提醒，也不代表当前仍然有效；展示或入库时必须保留原文发布时间和详情页链接。

| 使领馆 | 文章标题 | 官方详情页 |
|---|---|---|
| 驻大阪总领馆 | 驻大阪总领馆提醒领区中国公民切勿从事或助长“非法就劳”活动 | https://osaka.china-consulate.gov.cn/xwdt/202610/t20261021_12044531.htm |
| 驻大阪总领馆 | 驻大阪总领馆提醒领区中国公民防范台风灾害 | https://osaka.china-consulate.gov.cn/xwdt/202610/t20261021_12044530.htm |
| 驻札幌总领馆 | 驻札幌总领馆提醒中国公民注意户外活动安全 | https://sapporo.china-consulate.gov.cn/zlgdt/202609/t20260922_12028745.htm |
| 驻福冈总领馆 | 提醒领区中国公民注意防范第30号强台风 | https://fukuoka.china-consulate.gov.cn/zlgdt/202610/t20261022_12045372.htm |
| 驻名古屋总领馆 | 驻名古屋总领馆提醒亚运会期间在日中国公民注意事项 | https://nagoya.china-consulate.gov.cn/gzgg/202609/t20260918_12026027.htm |
| 驻加尔各答总领馆 | 关于春节期间来印旅游的领事提醒 | https://kolkata.china-consulate.gov.cn/lsqw/202602/t20260213_11858848.htm |
| 驻孟买总领馆 | 驻孟买总领馆提醒领区中国公民注意雨季安全 | https://mumbai.china-consulate.gov.cn/lsqiaowumz/lsbh/202607/t20260702_11973984.htm |
| 驻迪拜总领馆 | 中国驻阿联酋使领馆再次提醒在阿中国公民进一步加强安全防范 | https://dubai.china-consulate.gov.cn/zytz/202604/t20260406_11887292.htm |
| 驻哥打基纳巴卢总领馆 | 暑期安全提醒 | https://kotakinabalu.china-consulate.gov.cn/lsfw/zytz/202607/t20260716_11983576.htm |
| 驻槟城总领馆 | 中国驻槟城总领馆中秋国庆假期安全提醒 | https://penang.china-consulate.gov.cn/zytz/202609/t20260924_12030193.htm |
| 驻登巴萨总领馆 | 驻登巴萨总领馆提醒领区中国公民雨季注意安全 | https://denpasar.china-consulate.gov.cn/lsfw/tzgg/202611/t20261102_12051642.htm |
| 驻泗水总领馆 | 驻泗水总领馆提醒中国公民关注东爪哇塞梅鲁火山、布罗莫火山喷发 | https://surabaya.china-consulate.gov.cn/tzgg/202611/t20261106_12054901.htm |
| 驻宿务总领馆 | 提醒在菲中国公民防范地震灾害 | https://cebu.china-consulate.gov.cn/tzgg/202606/t20260608_11939696.htm |
| 驻胡志明市总领馆 | 中国驻胡志明市总领馆提醒在越中国公民防范台风“海鸥” | https://hochiminhcity.china-consulate.gov.cn/lsfw/cjwt/202511/t20251106_11748395.html |
| 驻埃尔比勒总领馆 | 埃尔比勒又遭无人机袭击，提醒领区中国公民注意安全 | https://erbil.china-consulate.gov.cn/zytz/202610/t20261012_12038324.htm |
| 驻阿巴斯总领馆 | 提醒中国公民暂勿前往伊朗 | https://abbas.china-consulate.gov.cn/lsfw/zytz/202602/t20260227_11865832.htm |
| 驻爱丁堡总领馆 | 英国开学季来临，使领馆再发安全提醒——安全防范篇 | https://edinburgh.china-consulate.gov.cn/zytz/202412/t20241219_11505349.htm |
| 驻贝尔法斯特总领馆 | 提醒在英国北爱尔兰中国公民加强安全防范 | https://belfast.china-consulate.gov.cn/tzgg/202606/t20260610_11940991.htm |
| 驻符拉迪沃斯托克总领馆 | 关于中国公民来俄远东地区旅游的领事提醒 | https://vladivostok.china-consulate.gov.cn/zytz/202603/t20260324_11879694.htm |
| 驻哈巴罗夫斯克总领馆 | 驻哈巴罗夫斯克总领馆提醒中国公民十一和中秋节假期注意出行安全 | https://khabarovsk.china-consulate.gov.cn/lsfw/ZYTZ/202609/t20260922_12028301.htm |
| 驻圣彼得堡总领馆 | 驻圣彼得堡总领馆提醒中国同胞双节期间注意安全 | https://saintpetersburg.china-consulate.gov.cn/lsxx/202412/t20241230_11524005.htm |
| 驻叶卡捷琳堡总领馆 | 中国驻叶卡捷琳堡总领馆提醒中国公民十一和中秋节假期注意出行安全 | https://ekaterinburg.china-consulate.gov.cn/ggl/202609/t20260923_12029745.htm |
| 驻巴塞罗那总领馆 | 关于在西班牙中国公民近期加强安全防范的领事提醒 | https://barcelona.china-consulate.gov.cn/lsfw/lsbhhxz/202610/t20261029_12049444.htm |
| 驻巴塞罗那总领馆 | 常记安全风险提醒 国庆畅游巴塞罗那 | https://barcelona.china-consulate.gov.cn/lsfw/lsbhhxz/202609/t20260914_12021815.htm |
| 驻佛罗伦萨总领馆 | 驻佛罗伦萨总领馆提醒领区中国公民注意消防安全 | https://firenze.china-consulate.gov.cn/tztg/202607/t20260731_11996475.htm |
| 驻米兰总领馆 | 驻米兰总领馆提醒中国公民注意安全 | https://milano.china-consulate.gov.cn/tztg/202610/t20261020_12043248.htm |
| 驻哥德堡总领馆 | 再次提醒在瑞典中国公民切勿拍摄敏感设施及人员 | https://gothenburg.china-consulate.gov.cn/zytz/202611/t20261103_12052515.htm |
| 驻马赛总领馆 | 驻马赛总领事馆关于普罗旺斯薰衣草花季和暑期来南法旅游的安全提醒 | https://marseille.china-consulate.gov.cn/lsfwgg/202606/t20260609_11940086.htm |
| 驻敖德萨总领馆 | 关于请已撤离至乌克兰周边国家的中国公民暂勿返回敖德萨的提醒 | https://odessa.china-consulate.gov.cn/zlgxw/202203/t20220323_10654596.htm |
| 驻开普敦总领馆 | 驻南非使馆提醒中国公民加强安全防范 | https://capetown.china-consulate.gov.cn/lsfw_0/lsbhyxz/202610/t20261010_12038072.htm |
| 驻开普敦总领馆 | 提醒中国公民暂勿前往斯威士兰 | https://capetown.china-consulate.gov.cn/lsfw_0/lsbhyxz/202608/t20260825_12010152.htm |
| 驻约翰内斯堡总领馆 | 驻南非使馆提醒中国公民加强安全防范 | https://johannesburg.china-consulate.gov.cn/lsfw/zytz/202610/t20261010_12038094.htm |
| 驻纽约总领馆 | 提醒美东中国公民谨防不法分子发布“领事服务进社区”活动虚假信息实施电信诈骗 | https://newyork.china-consulate.gov.cn/tzgg/202609/t20260901_12013555.htm |
| 驻洛杉矶总领馆 | 提醒赴美中国公民谨慎前往亚利桑那州 | https://losangeles.china-consulate.gov.cn/lbqw/lsbhyxz/lstx/202610/t20261009_12036915.htm |
| 驻温哥华总领馆 | 驻温哥华总领馆提醒领区中国公民注意涉水活动安全 | https://vancouver.china-consulate.gov.cn/tztg/202607/t20260703_11974167.htm |
| 驻蒂华纳总领馆 | 关于入境墨西哥的有关注意事项的提醒 | https://tijuana.china-consulate.gov.cn/fwzc/zxtz/202407/t20240713_11453317.htm |
| 驻瓜亚基尔总领馆 | 驻瓜亚基尔总领馆提醒领区中国公民注意消防安全 | https://guayaquil.china-consulate.gov.cn/lqfw/lsbhyxz/202602/t20260212_11857908.htm |
| 驻悉尼总领馆 | 驻悉尼总领馆提醒中国游客中秋国庆假期注意安全 | https://sydney.china-consulate.gov.cn/tzgg/202609/t20260923_12029522.htm |
| 驻珀斯总领馆 | 驻珀斯总领馆提醒国庆假期来西澳州中国游客安全文明出行 | https://perth.china-consulate.gov.cn/tzgg/202609/t20260929_12033323.htm |
| 驻布里斯班总领馆 | 驻布里斯班总领馆提醒中国游客注意涉水活动安全 | https://brisbane.china-consulate.gov.cn/lsfw11/lsfw3/lstx/202610/t20261026_12047156.htm |
| 驻阿德莱德总领馆 | 国庆赴南澳，平安伴你行——驻阿德莱德总领馆发布假期安全温馨提示 | https://adelaide.china-consulate.gov.cn/lsfw_5/zytz/202609/t20260929_12032988.htm |
| 驻奥克兰总领馆 | 提示中国公民赴新西兰充分做好行前准备 | https://auckland.china-consulate.gov.cn/zytz/202506/t20250617_11649873.htm |

## 抓取准备建议

1. 把每个馆作为独立来源配置，至少保存 `country`、`consulateName`、`homepageUrl`、`listingUrl`、`listingStatus`、`checkedAt` 和 `notes`。未确认的 `listingUrl` 留空，不从域名或路径规律自动拼接。
2. 对还使用官网首页发现入口的来源，逐馆确认提醒栏目及少量详情页：标题、日期、正文、分页/下一页、详情链接是否同域；再替换为专用栏目入口。首批 5 个栏目和本轮探测到的具体栏目均已完成本地列表/详情抽样。
3. 每条内容保存使领馆来源、官方标题、发布时间、正文、详情原文 URL、抓取时间、稳定来源 ID/内容摘要及同步错误状态。国家/目的地关联应作为单独字段，不能只依靠所在国或馆区猜测文章覆盖范围。
4. 先按“面向中国公民/赴当地旅客且包含安全、风险、出行建议”人工确认纳入规则；签证、领事证件、诈骗防范、留学安全等边缘类别需明确是否进入国家动态。
5. 正式展示全文前核验各官网的转载与版权声明。保留原始链接和原文发布时间；不要把抓取成功时间表述为风险信息的有效时间。
6. 依照 [外交部安全提醒同步 V1](CONSULAR_SAFETY_SYNC_V1.md) 的失败保留、去重、修订检测和同步状态原则设计；该 V1 的固定来源白名单仍只包括中国领事服务网，不因本目录自动扩展。

## 尚未完成的核验

- 为使用官网首页发现入口的来源逐馆确认专用提醒栏目，并验证分页完整性及页面改版稳定性；清津无确认的独立发布页，亚丁总领馆暂时关闭。
- 将其余使用首页发现入口的站点逐步替换为专用提醒栏目，并验证分页完整性及页面改版稳定性。
- 确认首批来源全文保存/公开展示许可，并为生产运行确定可持续的定时任务、告警与人工复核责任。
- 核实领事服务网安全提醒与使领馆本地提醒的去重关系、同一提醒的转载来源，以及全文保存/展示许可。
