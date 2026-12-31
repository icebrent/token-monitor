# Codex Usage Dashboard

用一个常驻桌面小窗查看 Codex 剩余额度、重置时间和用量趋势。启动后默认显示紧凑视图，展开可查看每日用量和账户统计。Windows 托盘图标也能显示剩余额度。

数据由官方 Codex CLI 获取。CLI 会连接 Codex 后端，应用本身不读取登录凭据，也不扫描本机会话来估算用量。

## 快速开始

安装 Node.js 22.13 或更高版本和官方 Codex CLI，在终端登录要查看的 Codex 账号。进入仓库根目录后执行以下命令。

```powershell
npm.cmd ci
npm.cmd start
```

无需向本应用提供 API key 或 token。遇到刷新失败时，先确认当前终端能找到已登录的 CLI，再查看[刷新与失败](#刷新与失败)。打包步骤见[本地验证与构建](#本地验证与构建)。

## 窗口与兼容性

界面遵循 Monitor v1。紧凑模式单行为 268×88，双行或无额度数据时为 268×136，紧凑设置为 268×268，展开后为 378×676。窗口根据可用工作区收缩，内容可滚动，不支持手动调整大小。透明度可在 90% 和 100% 之间切换。

为兼容已有设置，应用标识和用户数据目录沿用 `Codex Offline Monitor`。

## 数据流与安全边界

```text
Renderer → preload IPC → Electron main → codexAppServerClient
         → codex app-server (stdio JSON Lines) → official Codex backend
```

- `usage:getOfficial` 返回当前快照；`usage:refreshOfficial` 请求刷新。
- `account/usage/read` 使用空 params，唯一提供 account token activity；不请求 thread estimate。
- `account/rateLimits/read` 唯一提供额度，优先采用 `rateLimitsByLimitId`，兼容单 bucket。
- 完成 `initialize` / `initialized` 握手后读取 usage。支持 experimental API。
- 仅官方客户端可启动 PATH 上的 Codex native executable；固定 stdio 参数、禁用 shell、隐藏 Windows 窗口。
  支持 Windows npm vendor binary；macOS/Linux 需要 native binary，拒绝 shebang wrapper。
- 不读取、复制、打印或保存凭证、auth.json、access token，也不实现 OAuth；登录和后台网络访问归 CLI。
- renderer 无 spawn、credential、任意路径/命令入口，保留内存 session、严格 CSP、网络取消与权限拒绝。
- 不直接添加 HTTP 客户端、监听端口、同步、更新检查、billing estimate 或额外采集根。
- 旧 `codexJsonlParser.js` 与 localPaths scan/cache helper 只保留于 legacy 测试/debug；生产不扫描
  sessions、不创建 watcher/cache、不导入 parser，没有本地数据 fallback。

## 单页界面与数据口径

- 5h remaining 和 Weekly remaining 从顶部顺时针显示剩余额度及重置时间。剩余超过 30% 为 Healthy，超过 10% 至 30% 为 Low，其余为 Critical。额度请求失败时标注 Last known，失败原因和上次读取时间按接口区分。
- Weekly 圆环和紧凑进度条上的短线表示距重置的时间占 168 小时的比例。彩色部分超过短线时，累计消耗慢于均匀用量。悬停可查看剩余额度与剩余时间的差值（百分点）和本周期已用额度比例除以已过时间比例得到的平均消耗倍率。周期刚开始时省略倍率。Last known、重置时间缺失、已过期或距今超过一周时隐藏刻度和对比。
- Token usage 显示订阅徽标、本月、累计和 28 天趋势。柱高按用量与峰值之比的平方根计算，正值至少 4px，零值为灰线，缺测留空。Activity 每页六个日历月，可向前翻到官方返回的最早月份，首周不补上月数据。悬停查看日期和完整数值。热力图空框表示未提供，实心灰格表示已提供的零用量。下方显示峰值、连续天数和最长回合。
- 标题栏可拖动。太阳或月亮直接切换深浅色，Preferences 提供 Always on top、System theme、90% opacity及可展开的 Status 诊断。Esc 或点击外部关闭设置。
- 紧凑模式显示 Codex 额度和 6px 剩余条。点击额度、展开按钮或按 Esc 恢复。手动刷新可在主窗或托盘菜单操作。
- Credits 仅在有相应数据时显示，零 balance / 零 reset credits 隐藏；有 reset credits、非零 balance、
  Unlimited 或 individual limit 时显示。异常状态才显示警告。

直接值：`summary.lifetimeTokens`、`peakDailyTokens`、`currentStreakDays`、`longestStreakDays`、
`longestRunningTurnSec`，daily bucket 的 `startDate/tokens`，额度 `usedPercent/windowDurationMins/resetsAt`，
`planType`、`normalModelSlug`、Credits、individualLimit、ordinaryUsageAllowed、spendControlReached、
rateLimitReachedType、reset credits availableCount。不会用 daily 合计替代 lifetime，也不会重算官方 streak。

派生值：

- Month to date：仅对当前月第一天到今天的 official buckets 求和，说明为
  `Calculated from official daily activity`。当前月每个日期都有 bucket 才认为完整，否则标注 `partial`；
  没有当前月 bucket 或合计超出 safe integer 范围时隐藏。
- Active Days：与 heatmap 相同的当前页六个日历月，只计 supplied buckets 中
  `tokens > 0` 的天数，并注明范围；不把缺失日期当零 usage。
- Last 28 days 按本地今天及此前 27 个自然日排列，未提供的日期留空，零值保留悬停提示。
- Remaining：`100 - usedPercent`，限制在 0–100；主指标为剩余百分比，不显示 `% used`。
- turn duration、相对 reset time：格式转换；reset tooltip 显示本机时区的完整时间。

可选数据缺失时隐藏，Lifetime 缺失时也隐藏。heatmap 缺失日期 tooltip 是
`Not provided by official API`，官方零 bucket 为 `No usage`。
Credits balance、individual limit/used 保留官方字符串；当前 schema 没有单位说明，不添加美元/token 单位。
异常 permission、limit reached、spending reached、backend 报告的 credits depleted 仅在发生时显示 warning。
不会仅凭 `hasCredits = false` 就认定异常：未购买 credits 的账号仍可能正常使用包含额度。

未展示：threadUsage（没有请求 threadId，也不使用估算）、accountId（不是 usage 指标）、rateLimitUpsell
（任意 JSON 的促销 banner，无类型化展示契约）、reset credit 逐条 ID/类型/发放/过期/说明（悬浮窗仅展示 availableCount，不提供额度重置操作）。

## 刷新与失败

启动请求、手动 Refresh、固定每分钟自动刷新；窗口重新显示时最后成功 fetch 超过两分钟才刷新。
并发刷新共用 promise。刷新不清空数据；两个 RPC 独立保留最后成功数据与成功时间。
刷新失败、额度限制及重置机会共用底部单行提示，点击查看完整详情，Esc 或点击外部收起。Preferences 的 Status 列出接口错误。

`Official · Updated HH:mm` 仅表示客户端最近成功请求官方 RPC 的时间，不是后台入账或数据生成时间。
Tooltip 分别显示 activity/limits 的成功请求时间；快照仅在内存，退出后不持久化。
每分钟只更新相对 reset 文案和本地日期聚合，不额外请求 RPC。

错误区分 CLI missing、start failed、not logged in、endpoint failed、timeout、malformed RPC、unsupported RPC、
process exit。旧 CLI 或当前账号/backend 可能不支持 experimental usage；此时没有 parser fallback。
JSON bigint 超出 JavaScript safe integer 范围时拒绝显示，避免静默舍入。

## 本地验证与构建

在另一个终端执行本地检查和打包。

```powershell
npm.cmd run verify
npm.cmd run pack
```

协议参考摘录生成时使用 PATH 中的 `codex-cli 0.154.0`，通过
`codex app-server generate-ts --experimental --out <temporary-directory>` 重新生成。
[协议参考](docs/protocol/README.md)仅用于核对字段，保留生成器的文件头及上游许可说明，不随桌面应用打包。更新 CLI 后请重新核对。

对照同一账号的 Codex Settings usage 时，比较 lifetime、peak、streak、daily 日期/tokens、Plan、
各额度 usage/reset。统计延迟、账号/工作区、CLI 版本和日期边界可能造成差异。
Mock 测试不证明真实账号值与 Settings 一致；真实验收需要两个 RPC 成功。

## 数据存储、隐私与验证

仅写入 Electron userData 的 settings/Chromium 运行状态。快照在内存，不持久化官方 usage。
已移除导出模块、相关 IPC 和 `shell.openPath` 能力，不会删除用户以前生成的导出文件。
保留主题，旧透明度低于 95% 时按 90% 显示，否则为 100%，忽略旧刷新间隔，读取 alwaysOnTop 布尔值，缺省不置顶。主进程记忆窗口位置，重启时限制在最近屏幕工作区。renderer 无权指定坐标。旧 exportDir 不使用。
不会保存 RPC 原始 payload 或 stderr；debug stderr 仅报告事件。

项目在本地执行验证，推送和拉取请求不会触发 GitHub Actions 自动测试。
CLI discovery 使用具有执行权限的临时 fixture，RPC 生命周期使用 mock child process，测试不需要安装或登录 CLI。

`npm run verify` 校验 Monitor 参数快照，执行 ESLint 与全部 node:test，包括保留的 legacy parser、文件/网络边界、
官方握手/RPC 生命周期、映射、刷新/失败保留、聚合日期边界、remaining HUD、主题/透明度/刷新控制、
条件 credits、精确 tooltip 与旧 UI/IPC 移除检查。没有增加依赖；chokidar 依赖仍保留，生产不使用。

## 图标与快捷启动

Windows 托盘右键菜单与主窗口共用主题设置，窗口隐藏时也生效。开启 `System theme` 时跟随 Windows 应用模式，关闭后使用手动选择的浅色或深色主题。

Windows 点击“—”或托盘 `Show / Hide` 隐藏窗口后，任务栏应用按钮消失，
仅保留系统托盘；托盘图标优先显示 5h 剩余额度数字，没有 5h 时显示 Weekly（向下取整、省略 `%`，底部细条表示剩余）。
点击托盘图标或 `Show / Hide` 恢复窗口时，托盘恢复应用图标、任务栏恢复正常应用按钮。
“×”/Alt+F4 与托盘 Quit 彻底退出，结束本工具及其 CLI 子进程；退出后不再显示托盘数字。Windows 原生最小化也会收起到托盘。任务栏图标不再被替换；固定到任务栏的快捷方式由 Windows 管理，可能仍保留。
数字沿用深色底与绿（>30%）/黄（>10%）/红（≤10%）配色，100% 显示完整 `100`，两种额度都没有时显示 `—`。
多个额度 bucket 优先选择 `codex`；没有明确 `codex` 且存在多个 bucket 时显示未知，避免混用不同额度。
额度刷新失败保留最后数值，改为灰色并加小点；activity 单独失败不影响额度图标。
托盘 hover 提示列出 5h / Weekly、重置时间、额度更新时间及失败状态，隐藏期间继续每分钟刷新。
Windows 可把托盘图标收进折叠菜单；如需始终可见，请在系统设置中允许它显示。
数字图标使用包含 16/20/24/32/40/48/64px 的 Windows ICO 静态资源，可用 `pwsh -NoLogo -NoProfile -File scripts/generate-tray-icons.ps1` 重新生成；
运行时由主进程直接设置 ICO 文件路径，避免裁切 PNG 转换为托盘图像后的显示问题；不新增依赖或网络能力。
应用图标采用蓝色圆弧和绿色命令提示符。执行 `pwsh -NoProfile -File scripts/generate-icon.ps1` 重新绘制。
16/20/24px 简化为粗箭头，32/40/48/64/128/256px 保留下划线。Windows 窗口、静态托盘和 EXE 使用 `assets/icon-win.ico`，
另有 256px 的 `icon-win.png` 和跨平台 1024px 的 `icon.png`。AppUserModelID 沿用原值，Windows 可能缓存旧图标。

`src/electron/renderer/design-tokens.json` 是同级 `common-spec/monitor-series` 的 v1 快照。
同步快照后执行 `node scripts/monitor-tokens.js --write` 生成 CSS。verify 与打包前检查生成结果，并在同级规范存在时比对快照。运行时无跨项目依赖。

下例中的 `<项目目录>` 需替换为本地仓库的绝对路径。开发目录可把 `node_modules\electron\dist\electron.exe` 发送快捷方式到桌面，然后修改属性：

- 目标：`"<项目目录>\node_modules\electron\dist\electron.exe" "<项目目录>"`
- 起始位置：`<项目目录>`
- 更改图标：选择项目的 `assets\icon-win.ico`。

仅发送 electron.exe 而不添加项目参数不会启动 HUD。快捷方式使用当前源码，项目目录和 node_modules 需要保留。
不会修改 node_modules 中 Electron 宿主 exe 的内嵌文件图标；新文件图标嵌入本项目打包产物。

```powershell
npm.cmd run dist:win:dir
```

生成 `dist\win-unpacked\Codex Offline Monitor.exe`。可直接为它创建快捷方式，无需项目参数；
移动时需保留整个 win-unpacked 目录，不能只复制 exe。此构建不发布、不安装，仍需本机安装并登录 Codex CLI。

## 构建验收

已在独立目录使用 Electron 43.10.1 和 electron-builder 26.18.0 验证 Windows x64 目录构建，并核对应用资源目录中的上游 MIT 许可。以下界面和性能数据来自上一版测试。

### Monitor v1 历史本机验收

- Windows x64，Electron 43.2.0。模拟数据离屏检查普通窗深浅色、紧凑窗、紧凑设置及 310×480 窄窗，使用 100%、125%、150% 页面缩放。窄窗允许纵向滚动。另检查加载与未登录状态。
- 9 帧 ICO 与成品 EXE 图标资源逐帧一致。检查深浅背景小尺寸、运行窗口 WM_GETICON 和 Shell SHGetFileInfo 返回图标。尚未目测资源管理器和通知区域，也未做物理多屏、真实 DPI 切换或账号用量对账。
- 新版启动后无主动交互采样 10.03 秒，4 个应用进程共用 0.906 秒 CPU（8 逻辑处理器约 1.13%），末次私有提交合计 232.1 MiB，工作集合计 339.8 MiB（共享页可能重复）。不含 Codex CLI 子进程。短时采样不代表长期平均。

## 来源与许可证

本项目从 [Javis603/token-monitor](https://github.com/Javis603/token-monitor) 的源码导入，保留原作者 Javis 的版权声明，采用 [MIT License](LICENSE)。当前版本聚焦于通过官方 Codex CLI 查看账户用量，功能和构建方式以本仓库文档为准。

第三方依赖和[协议参考资料](docs/protocol/README.md)沿用各自的许可与使用条款。旧版日志分析的[交叉验证方法](docs/codex-parser-cross-validation.md)使用虚构数字举例。

打包时，electron-builder 会把根目录的 `LICENSE` 原样复制为 `LICENSE.token-monitor.txt`，放在应用的资源目录中，位于 `app.asar` 外。Windows 和 Linux 使用 `resources/`，macOS 使用应用包内的 `Contents/Resources/`。分发时请保留这份许可和随附的第三方声明。
