# FB / TK 翡翠视频采集入口

进入本地工作台 → 灵感收集 → 短视频线索 → 自动采集设置。

目前未开通数据服务，默认关闭。连接器已实现并通过模拟响应测试，尚未用真实账号验证；不能把它当作已经采集到热门视频。

## 开通后

1. 在 Apify 账号中取得使用凭证，只在本地设置表单中填写，不发到聊天。
2. 默认关键词：翡翠、翡翠訂製、翡翠加工。可修改为最多3个。
3. 先保存设置，使用“采集一次（收费）”验证两个平台的实际结果。
4. 验证后启用定时采集。默认每6小时一轮，每平台最多20条，每平台每轮费用上限0.25美元；一轮共2个任务。费用与预算上限执行以服务商为准。关键词搜索不是台湾地域筛选。
5. 本地服务须持续运行；电脑休眠或服务关闭时不采集，恢复后不会补跑所有错过的轮次。

## 数据含义

- Facebook 使用 apify/facebook-search-scraper 的 reels 搜索；TikTok 使用 clockworks/tiktok-scraper 的 video 搜索。
- 只读取标题、作者、原链接、发布时间及服务返回的互动数，不下载媒体。
- 返回后筛除明显无关内容及已知超过7日的视频；发布时间缺失时显示“未返回”，不算作今日视频。
- 按平台分开排序，指标缺失不填0，不称作全平台热门榜、台湾热门榜或增长趋势。不同视频的累计指标也不是同一观察周期的增长量。
- 原视频链接用于核验；“存为灵感”后可以转选题，保存的灵感可通过原有操作同步到云端。自动采集缓存本身不自动同步。
- 本地凭证放在被Git忽略的 local-data/social-private.json；不进入workspace.json、内容备份导出或云端同步。该文件是本地明文配置，需由本机账号保护，勿分享整个local-data目录。
- 外部启动响应不明确时停止重试，需先核查Apify的运行记录；不能连点启动产生重复费用。

## 依据

- https://apify.com/apify/facebook-search-scraper/input-schema
- https://apify.com/clockworks/tiktok-scraper/input-schema
- https://docs.apify.com/api/v2/actors-runs-post

本模块是本地采集器，不依赖NewsNow，也不使用用户FB/TK登录Cookie。需要更换服务商时应先核验新服务的字段与计费规则。

## Facebook数据源更新
Facebook已改为广告资料库：珠宝翡翠、投放中、全部地区、所有广告、全部媒体。Agent-Reach使用本地jade-facebook ads-library适配器；Apify备用改用apify/facebook-ads-scraper。普通FB搜索不再进入采集页。可见卡片提取已验证，浏览器配置未选择，定时关闭。广告开始投放日期不等于视频发布日期；不推测曝光、花费、转化。
