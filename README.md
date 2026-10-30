# H3 视频工坊

多用户 Next.js 应用（邮箱 + 密码登录），实现 Claude Design 原型「视频生成平台 柔和版」：资源包（上传 / AI 图片 / TTS / 音色）、由 MiniMax H3 片段组成的视频编辑器（文字 / 首尾帧 / 引用，AI 提示词改写）、ComfyUI 任务队列与 MP4 拼接导出。生成提交到每人配置里的 ComfyUI（video-pc 上；本地出厂默认是租户 `alex`，`http://100.64.0.16:8288`）。

设计与实现文档：`docs/superpowers/specs/2026-10-05-h3-video-design.md`、`docs/superpowers/plans/2026-10-05-h3-video.md`。设计稿副本在 `design/`。

## 依赖

- Node 22（`.tool-versions`，用 mise：`mise exec -- …`）和 pnpm
- Homebrew `ffmpeg` / `ffprobe`（缩略图、变速、导出拼接都在本机做）
- 能通过 Tailscale 访问 `100.64.0.16`；video-pc 上 alex 租户由 `/data/ComfyUI/start-alex.sh` 启动（端口 8288）

## 安装与运行

```bash
cp .env.example .env.local          # 可选：COMFY_URL、LLM_*（首次启动时写入一个改写模型）
proxy mise exec -- pnpm install     # 联网安装走 proxy
mise exec -- pnpm dev               # http://127.0.0.1:3100（只监听本机）
# 或
mise exec -- pnpm build && mise exec -- pnpm start
```

运行时访问 ComfyUI 和 LLM 都是直连，不走代理。工作流、改写模型、ComfyUI 地址和各项默认值每人一份，由管理员在后台「配置管理」里修改。

跑平台的 ComfyUI 要装哪些节点、放哪些模型、怎么启动，见 [docs/comfyui-setup.md](docs/comfyui-setup.md)；`python3 scripts/check-comfy.py <ComfyUI 地址>` 检查一台 ComfyUI 还缺什么。

### 账号

- **首次启动：** 没有任何账号时，打开任意页面都会进入 `/setup`，创建第一个管理员。升级前已有的资源包、音色、视频和任务都会归到这个管理员名下，数据不会丢。
- **登录：** 登录后保持 30 天；只要一直在用，会自动续期。头像菜单里可以修改密码和退出登录。修改密码后，其他设备上的登录会失效。
- **防暴力破解：** 同一邮箱连续输错 5 次密码，锁定 15 分钟。锁定记录只存在内存里，重启服务后清零。
- **接口：** 除 `/api/auth/*` 外的所有接口都需要登录，未登录返回 401。被要求修改密码的账号，改完之前其他接口都返回 403。来自其他网站的写请求会被拒绝。

- **内容归属：** 资源包、视频、任务记在创建人名下；资源（音色也是资源）跟着所在的资源包，片段、历史版本、主体、导出跟着所在的视频。
  普通用户只看得到、改得了自己的内容，别人的内容对他等同不存在（接口返回 404，请求里引用别人的 id 也按不存在处理）。
  管理员能打开所有内容；顶栏的「查看」下拉框选看「我的 / 全部 / 某个用户」（存在 `h3v_scope` Cookie 里），看别人的内容时卡片上标出所属用户。
  「终止全部」只终止当前查看范围内的任务。文件接口 `/api/files/...` 只要求登录，不逐个检查归属（文件名是随机 id）。
- **额度：** 每人每月视频秒数和图片张数两项，按北京时间自然月计，每月 1 日 0 点重置。只有成功的任务才计（写在 `usage` 表，和任务落盘同一个事务）：
  视频片段按片段时长、后处理按源版本时长计秒；文生图、引用编辑、超分、FaceSwap 每张计 1 张；TTS、失败、取消、被新版本顶掉的结果不计。
  提交时检查「本月已用 + 排队中任务的预计用量 + 本次」，超出返回 409，例如「本月视频额度剩余 2 秒，本片段需要 5 秒」。
  头像菜单显示本月进度条，用到 90% 变深色；后台「用量统计」有全体总量、近 14 天每天的视频秒数和每人的用量。
  升级前已完成的任务不补记，用量从升级后开始算。首个管理员的额度是 900 秒 / 600 张，其他人默认 300 秒 / 200 张。
- **外观（2026-10-31）：** 电脑版点头像，弹窗里的「外观」有明暗（浅色 / 深色）、编辑器布局（A / B / C，下面写着当前布局的样子）和主题配色；
  顶栏原来的月亮按钮和齿轮（后台管理）去掉了，编辑器工具栏也不再有 A / B / C；后台同样只在头像菜单里设置（布局一行注明「视频编辑器」）。
  手机版在「我的」里有深色模式和主题配色。
  主题配色 6 套，各有浅色 / 深色：清透蓝（默认）、自然有机（亚麻米白、鼠尾草绿、陶土）、柠檬绿（薄荷白、柠檬绿、明黄）、
  薰衣草、樱花粉、石墨（同日调淡：浅色下已完成片段的色块不深于 33% 亮度、强调色饱和度降约两成，深色背景不低于 8% 亮度，
  有测试守着）。色值与设计稿（`/Users/chenminghua/ws/design/H3视频生成平台设计`）一致，在 `globals.css` 和
  `mobile/mobile.css` 末尾。三项都按浏览器记住（localStorage `h3studio-theme` / `h3studio-palette` / `h3studio-layout`），
  明暗和配色在页面加载前由 `<html data-theme / data-palette>` 生效，电脑版、手机版、后台、登录页一起变；布局在弹窗里改了，
  打开着的编辑器立刻跟着变。新增配色时测试会检查它是否覆盖了默认配色的所有颜色变量。LIVE 画面的固定深色不随配色变。
- **用户管理（后台 → 用户管理）：** 两种开通方式：「邀请链接」生成 `/invite/<token>` 一次性链接（7 天有效，只显示一次，由管理员复制发给对方，
  对方设置密码后启用；「重新发送邀请」换一条新链接，旧链接作废）；「直接创建」生成 10 位临时密码，首次登录必须修改。
  可以改角色、启用 / 禁用（禁用立即退出登录）、调额度（立即生效）、重置密码（显示一次临时密码，旧会话全部退出）、删除（内容转给执行删除的管理员）。
  不能修改自己的角色、禁用或删除自己，也不能让启用的管理员变成 0 个。新用户创建时复制一份配置模板。
- **操作日志（后台 → 操作日志）：** 记录登录（成功和失败，失败记在输入的邮箱名下）、用户的增删改和邀请、配置保存（写明改了哪几组）和 ComfyUI 地址的修改。
- **后台任务不代表任何人：** 任务跟踪（ComfyUI WebSocket、轮询、落盘）不管由哪个请求先启动，都在请求上下文之外运行，处理所有人的任务。

管理员的顶栏有齿轮（后台管理，`/admin`），头像菜单里另有「我的配置」「后台管理」。普通用户访问后台只会看到「仅管理员可访问后台」。

账号和权限的设计见 `docs/superpowers/specs/2026-10-20-accounts-permissions-design.md`，分期计划见 `docs/superpowers/plans/2026-10-20-accounts-permissions.md`。

### 调试日志

```bash
mise exec -- pnpm dev:debug                                   # 同 dev，另开 H3V_DEBUG=1
mise exec -- pnpm dev:debug 2>&1 | tee -a data/dev-debug.log  # 同时存一份到文件
```

`H3V_DEBUG=1` 时终端每个事件一行 `[h3v 时:分:秒.毫秒] 类别 内容`（`pnpm start` 或 video-pc 的启动脚本加上这个环境变量也一样）：

| 类别 | 内容 |
|---|---|
| `comfy` | 每次调用 ComfyUI 的方法、路径、状态码、耗时（`/queue`、`/system_stats` 轮询只记失败）；上传的文件名和大小；提交的工作流和返回的 prompt_id，或拒绝原因 |
| `job` | 任务入队（类型、目标、工作流、prompt_id、上传的输入、实际发送的提示词）、ComfyUI 输出文件、下载重试、成功 / 失败 / 取消和总耗时 |
| `ws` | ComfyUI WebSocket 连上 / 断开（含重连间隔），每个任务的 execution_start、正在执行的节点、采样步数、报错节点 |
| `llm` | 改写 / 识图模型名、地址、消息数和图片数、状态码、耗时和模型回复（不打印 key） |
| `api` | 接口返回的 4xx / 503 错误和提示文案（500 照常打印完整堆栈） |

每次提交的工作流（ComfyUI API 格式，可直接拖进 ComfyUI 复现）存在 `data/debug/workflows/<时间>.json`，日志里会打印路径。浏览器控制台的 log / warn / error 也会转发到 dev 终端（前缀 `[browser]`）。Next 自己的请求日志（`POST /api/... 200 in 12ms`）照常输出。

## 测试

```bash
mise exec -- pnpm test        # vitest：工作流构建、任务跟踪、接口、导出、视图模型
mise exec -- pnpm typecheck
H3V_EMAIL=… H3V_PASSWORD=… mise exec -- pnpm smoke   # 实机冒烟：需应用已启动、ComfyUI 可用，并用一个已启用的账号登录（Qwen 图片、TTS、H3 720P Fast + 导出、H3 自定义 0.40MP 标准）
```

## 数据

全部在 `data/`（已 gitignore，可用 `H3V_DATA_DIR` 改位置）：

| 路径 | 内容 |
|---|---|
| `data/app.sqlite` | 账号、登录会话、邀请、每人配置、用量、操作日志、资源包、资源（含音色）、视频、片段、任务、导出、设置 |
| `data/files/uploads` · `gen` · `voices` · `segments` | 上传素材和参考音色、生成的图片/音频、旧版参考音色、片段视频 |
| `data/thumbs` | 缩略图 |
| `data/exports` | 拼接导出的 MP4 |

上传到 ComfyUI 的输入使用按任务唯一的文件名 `h3v_<任务ID>_<槽位>`，任务结束后连同输出一起通过 `/vp/stateless/cleanup` 清理。

## 工作流对照

| 片段模式 | MiniMax H3（标准 20 步）；Fast 的 LoRA 工作流（Turbo 8 步）也走这一列 | MiniMax H3 Fast（默认：文生 / 首尾帧 FastH3 V2，引用 FastH3-Omni，各 8 步） |
|---|---|---|
| 文字 | FL2VA + `MiniMaxH3ImageToVideo`（仅提示词） | 同节点，FastH3 V2 |
| 首尾帧 | FL2VA + 首帧（必需）/尾帧（可选），`ImageScale` 居中裁剪到画幅 | 同上 |
| 引用 | REF2VA + `MiniMaxH3ReferenceToVideo`，图片 / 视频 / 音频合计最多 9 个、其中视频和音频各最多 3 个（节点 `ref_images` 上限 9；参考图用 `ref_image_size: max` 原尺寸送入，短边最长 2048，人物还原更好但更慢），`@n` 自动换成 `<Picture k>` / `<Video k>` / `<Audio k>`（中文输入法打出的全角 `＠１` 也认） | 同节点，FastH3-Omni，带同样的引用前缀 |

- 片段时长：快捷按钮 5 / 8 / 10 / 15 秒，「自定义」可填 2–15 秒的整数（`SEG_MIN_SEC` / `SEG_MAX_SEC`）。按 24 fps 取整到 17k+5 帧，2 秒采样 56 帧；
  开着 Motion 衔接时 context_length 最大 56 帧，正好不超过 2 秒片段的成片帧数。
- 输出分辨率：360P / 480P / 720P（0.23 / 0.41 / 0.92 MP）或自定义 0.10–0.98 MP，宽高按设计稿公式取 8 的倍数（16:9 720P = 1280×720）。
- Motion · 运动衔接（设计 v9：衔接与否在片段编辑器里按片段勾选「Motion 衔接前一片段」，新建和切换模式时都默认关（衔接的片段要等前一片段生成完才能排队，所以衔接要手动开），第一个片段不衔接；
  context 参数在视频输出设置里，默认 22 / 22，context_length 只能选 5 / 22 / 39 / 56，即 H3 能整段编码的 17k+5 帧，其他长度节点会退化成逐帧静态引导；
  audio_context_length ≤ context_length）：生成第 n 个片段时，把第 n−1 个片段已完成成片的最后 context_length 帧和尾部音频，
  经 `MiniMaxH3MotionContext` 固定在开头作为不去噪的引导。采样长度 = 片段帧数 + context_length（再对齐到 17k+5），
  解码后只留开头的 context + 片段帧数，再用 `MiniMaxH3MotionContextTrim` 把重复的开头从画面和声音里一起剪掉，
  画面用 `ImageFromBatch`、声音用 `TrimAudioDuration` 截到同样长度（Trim 节点要求声音已和画面等长，误差 0.5% 内），
  交付的帧数和不衔接时一样（同 Director 段间引导；单独用 Motion Context 时每段会少 context_length 帧）。15 秒片段衔接时采样 396 帧，超出 H3 的训练范围 124–362 帧。
  首尾帧模式衔接时由前一片段尾部代替首帧（不上传、不必填，片段编辑器里首帧位显示「衔接前一片段时不使用」，点资源默认填尾帧），
  尾帧用 `VideoPipelineShiftH3Guides` 挪到最后一个交付帧。前一片段还没有成片时这一段不带 context，首尾帧照常需要首帧。
- Refine · 精修放大（默认关，1.5× · 4 步 · denoise 0.3）：`MMH3LatentUpscaleWithModelParams` + `MMH3UltimateUpscale` 用 video-pc 上的
  `minimax_h3_latent_upscaler_3d_conv_v1_bf16` 在 latent 里放大到 32 对齐的精修画布，再用同一模型按精修尺寸重建的条件做一遍低噪采样；
  声音保留第一遍的结果。交付尺寸 = 输出尺寸 × Scale（取 8 的倍数，居中裁剪）。
- 后处理 · SeedVR2（设计 v24，视频顶栏「后处理」）：对已完成片段当前「拼接使用」的版本做超分精修，照 video-pc 上的
  `utility_seedvr2_3b_int8_upscale_video`：`LoadVideo → GetVideoComponents` → `ResizeImageMaskNode`（× scale_multiplier，lanczos）→
  `SeedVR2Preprocess` → 分块 VAE 编码（视频用 1024 像素 / 重叠 64、128 帧 / 重叠 8；SeedVR2 的时间几乎都在 VAE 编解码，采样一步只要约 10 秒。
  2026-10-22 实测 5 秒 720P 放大 2 倍（2560×1440）：工作流原来的 512 / 128 / 64 / 8 要 301 秒，这组 170 秒，清晰度相同；放大 1.5 倍到 1080P 用现在的默认设置约 109 秒）→（split_latent 时 `SeedVR2TemporalChunk` / `Merge` 按时间分块）→ `SeedVR2Conditioning` + 1 步
  `KSampler` → 分块解码 → `SeedVR2PostProcessing` 调色 → 居中裁剪到原尺寸 × scale_multiplier（8 的倍数）→ `CreateVideo`（原片的声音、
  帧率）→ `SaveVideo`。每个片段一个任务（队列里显示为「后处理」），完成后作为该片段的新历史版本（标「SeedVR2 ×2 · 源 vN」），
  如果期间没有改选别的版本就自动设为拼接使用；失败或终止不影响原片段。放大版本按它生成时的尺寸和设置判断是否过期，
  导出时以选中版本里最大的尺寸为准，其余片段放大到同一尺寸。默认 2×、denoise 1、euler / simple、lab（同工作流）；split_latent 默认开、相邻分段重叠 2 个潜帧（约 8 帧画面，拼接时交叉淡化）——不分段时 5 秒 720P 放大 2 倍会把 32 GB 显存用满，测试中出现过显存不足，
  种子可固定或每次随机，参数记在浏览器本地；模型只列 video-pc 已安装的 `seedvr2_3b_int8_convrot`（默认）/ `seedvr2_7b_int8_convrot`
  / `seedvr2_7b_sharp_int8_convrot` / `seedvr2_7b_sharp_nvfp4`（NVFP4，需 Blackwell，video-pc 的 5090 可用）与 `seedvr2_ema_vae_fp16`。设计 v23 的「Refine · SeedVR2」已取消：一次性数据迁移把选了 SeedVR2 的 Refine 关掉，
  并把它生成的版本改记为后处理版本（`migration:seedvr2-post`）。
- 后处理 · RTX 快速放大（同一弹窗的「快速放大」标签）：用 Deno Custom Nodes 的 `DenoRTXVFXVideoFinisher`（NVIDIA VFX，`nvidia-vfx` 装在 ComfyUI
  的 Python 环境里，Linux 可用）：`LoadVideo` →（可选）同尺寸 Deblur Ultra → High Bitrate（High）直接放大到原尺寸 × 倍数（×1.5 / ×2，
  8 的倍数）→ `CreateVideo`（原片的声音、帧率、位深）→ `SaveVideo`。5 秒 720P 只要几秒（SeedVR2 要几分钟），版本标「RTX ×1.5」；
  它只锐化和放大，不像 SeedVR2 那样生成新细节，大片虚化的背景可能出现轻微色块。片段已开「清晰增强」时可以不勾「先去模糊」。
- 后处理的尺寸线（按像素数，不管比例）：1080p = 1920×1080，2K = 2560×1440。精修放大的倍数每次打开弹窗默认取 ×2 和「刚好到 1080p」中较小的
  （如 1280×720 → ×1.5，1112×832 → ×1.49，640×360 → ×2），手动改过就用改过的；倍数旁的「1080p」按钮直接设成刚好到 1080p。
  放大后超过 1080p 提示会更慢、更占显存，超过 2K 不能提交，服务端也拒绝。只插帧不改尺寸，不受限制。
- 后处理 · 插帧（弹窗三个标签依次是「插帧」「快速放大」（RTX）「精修放大」（SeedVR2）；放大时可勾「放大后同时插帧」）：Comfy-Org ComfyUI_Nvidia_VFX_Nodes 0.2.1 的
  `RTXVideoFrameGeneration`（HIGH 模式，自动识别镜头切换，需要 `nvidia-vfx` ≥ 0.2）在每两帧之间生成一帧，24 → 48 fps，时长和声音不变；
  有放大时在放大之后做。2026-10-24 在 video-pc 上比过：5 秒 720P 插帧 1.5 秒；把原片每隔一帧删掉再补回来，奔跑的狗腿 HIGH 清晰无重影，
  MEDIUM 和 RIFE 4.26（ComfyUI 内置 `FrameInterpolate`）都有重影。新版本标「48fps」或「RTX ×1.5 · 48fps」，每个版本记录帧率
  （`segment_takes.fps`，片段的 `gen_fps` 是所选版本的副本）；已是 48 fps 的版本不能再插帧。导出按所选版本的帧率输出，
  帧率不一致（有的 24、有的 48）时拒绝导出并列出各片段的帧率。下一个片段 Motion 衔接时，若上一段用的是 48 fps 版本，
  改用它插帧之前的 24 fps 版本（H3 按 24 fps 生成）。
- 图片超分（设计 v25，图片预览弹窗「超分 · SeedVR2」）：选模型（同上四个，默认 `seedvr2_7b_int8_convrot`）、调色
  （lab / wavelet / adain / none，默认 lab）和倍数 ×1.5 / ×2 / ×3 / ×4，照 video-pc 上的 `utility_seedvr2_7b_int8_upscale_image`：
  `LoadImage` → `JoinImageWithAlpha`（保留透明）→ 同一条 SeedVR2 链（单帧，VAE 分块 512/128/4096/8）→ 居中裁剪到原尺寸 × 倍数
  （8 的倍数）→ `SaveImage`。参考工作流是 ×1 精修后再用 `JWImageResizeByLongerSide` 双三次缩到最长边 2048；这里按设计让
  SeedVR2 直接在目标倍数上出细节，不做这一步。每次随机种子（同工作流的 randomize），记在新图片上；其余 euler / simple、
  denoise 1。结果另存为新图片 `<原名>_sv<k>x.png`（重名加 `_2`…），放进原图所在资源包、列在原图后面（`meta.upscaleOf`），
  带上原图的提示词和图片描述，原图不动。放大后最长边上限 8192 像素（5090 实测 2048² ×4 约 29 秒），超出的倍数置灰；
  同一张图超分完成前不能再提交。模型、调色和倍数记在浏览器本地。
- 实时预览：第一遍采样的模型挂 KJNodes `ModelPreviewOverrideKJ`（`taeh3.safetensors` 小 VAE，512px 动画 mp4/webp），
  每步解码整段（`preview_frames` 取最大值 1024，24fps，和成片一样长）。taeh3 只能解整段或开头 N 个 latent 帧，
  原先的 16 帧只覆盖开头约 2 秒。代价实测：480×480·10s 每步 1.9s→2.5s，720P·10s 每步 8.1s→10.2s。Refine 第二遍不挂预览
  （高分辨率整段解码太贵），画面停在第一遍最后一步。
  ComfyUI 通过 `kj_preview_override` 事件发给本应用的 client_id；tracker 按当前执行的 prompt 记下最新一帧（WebSocket
  中途重连错过 `execution_start` 时，从 progress 事件认出 prompt），`/api/jobs/[id]/preview` 提供给片段预览区的 LIVE 视图
  （Step / 帧 / 时间进度）。页面把每步的片子整段取成 blob 再换上，从上一段播到的位置接着放（预览接口不支持 Range，
  直接流式播放没法跳转）。taeh3 在 video-pc 的 `models/vae_approx/`。
  ComfyUI WebSocket 握手失败时 Node 只发 error 不发 close，tracker 两者都当断开处理并重连；连接中超过 15 秒也重来。
  生图（文生图 / 引用编辑 / FaceSwap）用 ComfyUI 自带的逐步预览（`--preview-method auto`，WebSocket 二进制 JPEG，最长边 512），
  tracker 按当前 prompt 和最近一次 progress 记下最新一帧；资源预览弹窗生成中先显示「等待 ComfyUI 返回预览…」，开始采样后显示
  LIVE 画面与 Step / 百分比（设计 v10）。片段只用 KJ 动画预览，不收这些默认预览。
  两处 LIVE 画面用同一套固定深色，浅色 / 深色主题下一致（设计 v22）。
- 人脸修复（片段勾选）：生成、Refine、Motion 剪头之后，用 video-pc 上的 `h3v_face_refine` 节点（`H3VFaceRefine`）调用
  MiniMax H3 Director 自己的人脸修复代码：`face_yolov8m.pt` 跟踪人脸 → 按脸裁剪（`auto_capped_768`：脸 × 2.5 取 32 的倍数，
  512–768，不超过原画面高度）→ 按提示词与参考图做 r2v 条件 → 同一模型 denoise 0.4 重采样（按模型步数：FastH3 V2 / Omni / Turbo / PRISM 8 步，ErosMax beta6 10 步；标准 8 步；shift 跟工作流一致，FL2V 768p LoRA 是 6 / 3，否则用工作流自己的或 12 / 3）
  → 颜色匹配后贴回；有 Motion 时开头 12 帧淡回原画面；没检测到人脸时原样通过。
  节点源码在 `comfy-nodes/h3v_face_refine/`，部署到 video-pc 的 `/data/ComfyUI/custom_nodes/h3v_face_refine/` 后需重启 ComfyUI。
- 清晰增强（片段勾选，默认关）：人脸修复和裁剪之后，用 Deno Custom Nodes 的 `DenoRTXVFXEasyUpscale`（NVIDIA RTX，同尺寸 Deblur Ultra）
  处理成片画面再编码。2026-10-22 在 video-pc（RTX 5090）上：5 秒 720P 多约 3 秒，睫毛、发丝、衣服边缘明显更清楚；大片虚化背景可能有轻微色块、
  皮肤略过锐。成片发糊不是编码造成的（`SaveVideo` 默认 h264 CRF 18），而是画面本身细节少。需要 ComfyUI 装了 `deno-custom-nodes`（重启后生效）
  和 `nvidia-vfx`。
- 片段记录生成时的 Motion / Refine 设置，与视频当前设置不一致的成片需重新生成才能导出（与分辨率不一致同理）。
- 图片描述（设计 v16）：图片资源带一段身份描述，在资源卡片上显示（为空时可「AI 自动加描述」），在预览里编辑；
  AI 识图用改写模型看图（≤768px JPEG），输入框已有内容时作为要求一起发送。AI 改写时引用图片的描述优先使用它。
- 全局主体（设计 v15 / v16）：视频顶栏「主体 n」管理本视频共享的角色 / 道具（以图片资源标识，描述添加时从资源复制，
  在本视频修改或 AI 重新描述只影响本视频，可「恢复资源描述」）。设计 v27 起主体不再按片段勾选：所有引用模式片段自动使用全部主体，
  按主体列表顺序固定为 `@1…@N`（Picture 1…N），片段素材接在其后（`@N+1…`），与片段素材合计最多 9 个（MiniMax H3 上限，设计 v28）；片段里点主体打开「管理」，只在那里增删。
  添加主体时若有引用片段会超过 9 个引用则拒绝（「有引用片段将超过 9 个引用（MiniMax H3 上限），请先减少其片段素材」）；新主体的图片如果是某个片段的素材，
  会从素材移出、改由主体承担（提示词编号跟着走）。增删主体或素材时各引用片段提示词里的编号自动重排；素材下方「输入顺序 · 点击插入」列出 P1…Pn 与对应 @N，点击在提示词光标处插入（设计 v28，在「改写」页时先切回「原始」）。
  片段预览固定为 16:9。AI 改写时主体以 subject_definitions（`<Subject N>` — 名称 + 身份要点）传入。删除主体图片时主体一并删除。
  一次性数据迁移 `migration:all-subjects` 把按勾选编号的旧引用提示词改成按全部主体编号，并清掉不再使用的勾选（`segments.subj`）。
- 历史片段（设计 v11）：每次生成成功都存为一个版本（`segment_takes`，旧版本文件不再删除），新版本自动选为「拼接使用」；
  片段标题旁「历史 n · 使用 vk」打开历史列表，可查看任一版本或改选导出拼接用的版本。片段上的成片字段（`output_file` / `gen_*`）
  始终是所选版本的副本，所以导出、Motion 衔接和过期判断都用所选版本。删除片段时删除全部版本文件。
  查看某个版本时，若实际发给 ComfyUI 的提示词和填写的不同（引用模式的 `@n` → `<Picture k>`…、标准和 LoRA 工作流的引用前缀），
  下方另列「实际发送给 ComfyUI 的提示词」，可复制；记录这一项之前生成的版本不显示。
- 工作流（2026-10-28）：每个版本（含后处理）记下任务的工作流名称和配方（`segment_takes.workflow_name` / `recipe`），
  电脑端和手机端的历史版本都会显示；查看版本时可下载「工作流 JSON」（发给 ComfyUI 的完整 API 流程，可直接拖进 ComfyUI，
  `GET /api/takes/<id>/workflow`）。流程不存成文件，gzip 后存在 `workflow_graphs` 表里（约 1 KB 一条），
  只保留还有版本在用的：失败、取消的任务和删掉的片段，在任务结束或删除片段时清掉。一次性迁移
  `migration:take-workflow-names` 按任务给旧版本补上工作流名称（旧版本没有配方和 JSON）。
- 视频画幅：21:9 / 16:9 / 3:2 / 4:3 / 1:1 / 3:4 / 2:3 / 9:16（3:2「照片横版」、2:3「照片竖版」是设计之外新增的）。
- 上传对话框支持粘贴（⌘V / Ctrl+V）：剪贴板截图命名为 `粘贴_<年月日-时分秒>.png`（同时多张加 `_2`…），从访达复制的文件保留原名；和拖拽一样，粘贴后立即上传。
- H3 节点会把画布向下取整到 32 的倍数，所以生成时向上取到 32 的倍数（1280×736），解码后用 `ImageScale` 居中裁剪回精确输出尺寸。
- AI 图片：文生图可选 Qwen Image 2.1、Krea 2 Turbo 或 MOSS Image；引用编辑（1–3 张，`@n` → `<imagen>`）只用 Qwen；最高 2.4 MP。
  对话框记住上次的输入（流程、模型、提示词、参考图、数量、比例与分辨率、种子），只存在浏览器 localStorage（`h3studio-image-gen`），不上传服务器。
  Krea 2 Turbo 照 `new-workflows/image_krea2_turbo_t2i_simple.json`（不打 SageAttention 补丁）：realism LoRA → 12 步 `exp_heun_2_x0_sde`，
  模型用 video-pc 上的 `krea2/krea2_turbo_int8_convrot`；原工作流的 VAEUtils 两倍解码节点未安装，改为标准 VAE 按所选尺寸解码。
  MOSS Image 用 OpenMOSS 的 MOSS-Image SFT（5B DiT，擅长渲染文字和版式），照官方推荐：`moss/moss_image_sft_int8_convrot` +
  Qwen3.5 9B 文本编码器 + Flux2 小解码器 VAE，Euler 50 步、CFG 3、shift 5（模型默认），负向分支跳过第 22 层（`SkipLayerGuidanceDiTSimple`），
  负向提示词沿用 video-pc 上 moss-image 工作流的。2026-10-24 在 8288 上实测 2 MP 一张约 29 秒，中文招牌字都写对了；
  可换社区的 DMD2 8 步 LoRA（CFG 1，约 3 秒，画面对比更强）、heretic 文本编码器，或两者一起。
  SFT 会在天空、纯色背景这类平滑区域画出淡淡的等距竖向色条（DMD2 更明显），所以每个配方都接了 nynxz 的去条纹 LoRA
  `moss/moss_sft_destripe_top64_bf16`（1.9 MB，宽 ≤ 768 px 用 1.0，更宽用 1.5）。8288 实测：1024 px 天空的条纹强度从背景的 22 倍降到 4 倍
  （DMD2 从 30 倍降到 9 倍，还剩一点），画面几乎不变（SSIM 0.96–0.99），不增加耗时。宽高须为 16 的倍数，0.25–4 MP。
- 功能 · FaceSwap：照 video-pc 上的 `headswap.json`（Qwen 2.1 BF16 + `p_qwen_image_2.1_8step` + `bfs_head_v1.1` LoRA，8 步 `deis_2m`，CFG 1）。
  Body 作 `<image1>`（居中裁剪到输出尺寸），Face 作 `<image2>`（等比缩放进同一画布），结果以 `FaceSwap_<Body 名>.png` 默认存入 Body 所在资源包（可在「存入资源包」改选）；
  尺寸默认「跟随 Body」，也可选预设 / 自定义比例。
- 音色（2026-10-24 设计）：资源包里的一种资源，来源是上传（参考语音 + 逐字文本 + 语言）或 AI 设计；不能作为片段的引用素材。
  旧的全局「音色管理」由数据迁移 `voices-to-resources` 搬进每人一个「音色库」资源包（id、文件、文本、语言不变）。
- TTS：Ming-3.0-tts 0.5B 克隆所选音色（`MingReferenceVoice` 用参考语音和逐字文本），`[角色] 台词` 对应音色，逐句生成后按顺序拼接，句间 0.25 秒；
  粤语音色用 Ming 的方言任务，English 音色指定英文。0.8× / 1.2× 语速在本机用 ffmpeg `atempo` 处理。
- AI 设计音色：Fish Audio Drama 3 按描述生成 3 个候选（描述作为整句的风格前缀，B / C 追加「声音更明亮 / 更低沉」，粤语 / English 加语言提示），
  候选存在 `files/gen/vd/<任务>/`，选中的存成音色资源（试听文本作参考文本，描述作音色描述）；未保存的候选一天后清掉。
  Drama 3 加载时约 39 GB 锁页内存，所以每次设计后紧跟一个释放任务，不让它留在内存里（2026-10-24 实测：8288 上 3 个候选 21 秒）。
- 对白 · TTS（AI 改写对话框里）：原始提示词里带引号的台词抽成片段的对白（「改写时自动抽离对白」默认开，也可「仅抽离对白」或手动加），
  角色按视频绑定音色（名字和音色前缀一致的自动绑定，没有的可「设计」），「合成对白」用 Ming 合成为一条音频存进视频的第一个资源包。
  改写时模型拿到的是去掉台词的画面 + 「人物对白由 TTS 配音提供，口型与配音同步，画面不出现字幕。」+ `(Sn)<d>[语言] 台词</d>`；原始提示词不动。
  生成时配音融合进 H3：文生 / 首尾帧用 `MiniMaxH3AddGuide` 把对白音频锚在第 0 帧（有 Motion 时在衔接段之后），引用模式作为引用音频。
  8288 实测（同 seed 对比）：加引导后成片音轨和配音的说话人相似度 0.93、响度包络相关 0.99，不加时 H3 自己配的声音只有 0.26。
- 改写：OpenAI 兼容 `/chat/completions`，系统提示词移植自 `video-pipeline/web` 的 H3 改写规则。
  AI 改写弹窗（设计 v21）左右对照原始提示词与改写结果：可选模型直接改写，也可「复制改写指令」（同样的规则与输入，不调用模型）
  到任意大模型，把结果粘贴回来（记为「手动粘贴」），「采用改写结果」后生成改用改写提示词。片段编辑器的提示词有「原始 / 改写」两页，
  圆点标出生成使用的那一份。
- 改写稿过期：改写稿把当时的每张素材写成了文字，所以改写时会记下当时的素材组合（模式、全局主体、片段素材、首尾帧）。
  之后这些有变化，「生成使用」旁提示「…已变更，改写稿是按旧素材写的」并给出「重新改写」；仍选着改写提示词时点生成会弹框：
  「重新改写并生成」/「用原始提示词生成」（只这一次）/「仍用当前改写稿」（之后不再提醒，直到素材再变）。服务端同样拒绝
  直接用过期改写稿生成（409）。只改改写稿文字不算更新素材；「采用改写结果」视为按当前素材确认。上线前已有的改写稿按当时的素材记录。
- 衔接片段的改写：片段开着「Motion 衔接前一片段」且不是第一段时，改写（含「复制改写指令」）会收到 `continuation`：
  上一段当前版本实际发送的提示词（没有成片时用它的生成提示词）的完整画面描述、其中最后一个镜头、钉入段时长（context_length / 24，默认 0.92 秒）
  和最早切镜时间（钉入段 + 2 秒）。规则要求 [Shot 1] 沿用上一段结尾的机位、景别、构图和人物位置，并有细微动作；开头约 2 秒不加新台词；
  换场景用不早于最早切镜时间的 [Shot 2]；时间码从钉入段开头算；引用模式任务类型加 `video continuation`；首尾帧模式不写首帧锚点。
  第一次切镜早于最早切镜时间会退回模型重写一次，镜头时间上限放宽到片段时长 + 钉入段。
  原因是线上衔接片段 9/17 在开头几帧就硬切：改写稿的 [Shot 1] 写的是新内容的开场，模型把钉入的上一段结尾当成前一个镜头直接切走
  （不衔接的片段没有这种情况；Motion Context 作者在 README 里也建议先保持上一段结尾约 2 秒再切）。
  「是否衔接」记进改写稿的素材组合，衔接状态变了，或改写稿写于这之前，会提示「衔接已变更」。

## 配置（后台 → 配置管理）

每人一份配置（工作流、功能开关、模型管理、默认值），外加一份「默认配置模板」：新用户第一次用时复制模板，之后由管理员单独调整，
改模板不影响已有用户。用户的配置和模板不同的分组会标出来；「重置为模板」把模板载入草稿，「恢复出厂默认」只在模板上有。
生成任务用提交人自己的配置，也提交到他配置里的 ComfyUI（比如自己的测试走 8288，其他人用 8188）。每个任务记下提交到的地址（`jobs.comfy_url`），
之后的进度、落盘、终止、清理都在那台上做，改了配置也不影响已经在排队或运行的任务。任务跟踪对每台在用的 ComfyUI 各连一条 WebSocket；
顶栏的连接状态显示自己那台。升级时数据迁移 `migration:comfy-per-user` 把原来共用的地址写进每份配置。
原来的 Dev / Prod 运行模式已取消：一次性数据迁移 `migration:user-configs` 把模板设成原来每项的 Prod 值，首个管理员的配置设成迁移时
正在用的那一列（线上是 Prod，本地是 Dev），升级后生成效果不变；没有账号时先存为 `first-admin`，在 `/setup` 时交给首个管理员。
`app` 只留 ComfyUI 地址，原来的整行另存为 `legacy:app`。

| | 出厂默认（模板） | 原 Dev 值 |
|---|---|---|
| Qwen 文生图 / 引用编辑 | 25 步 | 12 步（快速） |
| MOSS Image | SFT · 50 步 · CFG 3（官方参数；可换 DMD2 8 步 LoRA、heretic 文本编码器，或 DMD2 + heretic） | 同左 |
| Krea 2 Turbo | Realism LoRA（可换 TextFusion，或 Krea 2 Turbo Free：`krea2/moodyKrea2MixUncensoredV8SEGoes_v80_int8` + 唯一 LoRA `krea2_better_p_poses_v4.2.1`，强度 0.6，10 步 `euler`） | 同左 |
| H3 · 标准 · 文生视频 / 首尾帧 / 引用（3 行） | INT8（21 GB） | W6A8（16 GB，省显存） |
| H3 · Fast · 文生视频 / 首尾帧 / 引用（3 行） | 文生 / 首尾帧 FastH3 V2（可换 Turbo 8 步 LoRA v1.1 768p INT8 / W6A8、Pika Flex、ErosMax beta6）；引用 FastH3-Omni（可换 Turbo 8 步 v1.1 INT8 / W6A8、Turbo 8 步 v1.0、Hybrid 45–49、Pika Flex、PRISM（实验）、ErosMax beta6） | 同左 |
| TTS | Ming-3.0-tts · 0.5B（克隆音色） | 同左 |
| FaceSwap | HeadSwap · Qwen 2.1 BF16（可换 INT8 省显存） | 同左 |
| 功能开关 | 任务队列、AI 改写、MOSS 选项开；「功能」分页、Krea 选项、工作流名称提示、ComfyUI 状态关 | 全部开 |

选项只列 video-pc 上实际存在的模型和参数。视频按「档位 × 生成方式」各一行，共 6 行（标准 / Fast ×
文生视频 / 首尾帧 / 引用），片段用自己档位和方式的那一行，方便分开优化各个工作流。标准的三行选项相同；Fast 的 LoRA
分 FL2V（文生视频、首尾帧）和 REF2V（引用）两种，选项名相同、文件按方式区分。

2026-10-26 起取消 Turbo 档位（原来 9 行）：它的工作流并进 Fast，作为「Fast · Turbo」选项，LoRA 换成 lightx2v 当时最新的
8 步 v1.1 768p（2026-10-20 发布），按作者的推理方式用 euler 采样（LightX2V 的 `training_euler`；FL2V shift 6 / 3，REF2V 用模型自己的 12 / 3）。
原来的默认是 v1.0 LoRA + `res_multistep`（照 ComfyUI 官方模板）：文生 / 首尾帧用的 v1.0 是按 544p 训练的，却在 720P 下跑，采样器也和作者推荐的不同。
一次性数据迁移 `migration:turbo-into-fast` 把 Turbo 片段改成 Fast（按各自配置的 Fast 行生成），删掉配置里的 Turbo 行，默认模型是 Turbo 的改成 Fast；
历史片段仍记作「MiniMax H3 Turbo」。

**768p 模型的分辨率下限。** 用 lightx2v 768p LoRA 的工作流（Fast 的 Turbo 8 步两项）
是按 1344×768 训练的，分辨率需不低于 0.6MP，建议 720P：配置管理里这些工作流下面会注明；视频输出设置里，只要有片段用到它们，
360P / 480P 置灰、自定义下限变成 0.6MP，当前分辨率不够时打开就预选 720P；片段编辑器里提示原因并给出「调整分辨率」（预选 720P），
「生成片段」不可点；服务端提交时也会拒绝。
拆分时一次性数据迁移 `migration:video-rows` 让新行沿用原来的选择：Turbo 各行复制同方式的标准行，Fast 的首尾帧 / 引用复制原来的 Fast 行。
Turbo 和 Fast 的默认选项来自 2026-10 在 video-pc 上的对比（RTX 5090，alex 的 8288，720P 5 秒，同种子，ComfyUI 采样耗时）：

| 方案 | 文生 / 首尾帧 / 引用采样 | 观察 |
|---|---|---|
| Turbo 原方案：LoRA v1.0 · res_multistep 8 步 | 97 / 104 / 105 秒 | 基准 |
| LoRA v1.1 768p · euler 8 步（FL2V shift 6 / 3） | 95 / 104 / 103 秒 | 速度同 v1.0 |
| 　+ comfy kitchen attention | 57 / 60 / 59 秒 | 画面与不加几乎一致，快约 40% |
| 　+ VSA + kitchen | 43 / 48 / 49 秒 | 构图会变 |
| 4 步 LoRA（FL2V v1.3 / REF2V v1.0）+ kitchen | 29 / 31 / 31 秒 | 最快 |
| FastH3-Omni · VSA + kitchen · euler 8 步 | 48 / 53 / 52 秒 | VSA 不改构图；引用保留了参考图服装 |
| Fast 原方案：ErosMax beta6 · VSA · lcm 10 步 | 60 / 64 / 64 秒 | 引用丢了参考图服装 |

所以 Fast · Turbo 都加 `ModelAttentionBackend(comfy kitchen attention)`（INT8 量化注意力）。

**2026-10-27 按模型作者的用法审查后的 Fast（`migration:fast-as-authors-run`）。** 每个模型都对照了作者的模型卡、推理参数和 Comfy-Org 官方模板：

- 所有 Fast 工作流按官方模板的顺序打补丁：`UNETLoader →（LoRA）→ MiniMaxH3SigmaShift → ModelAttentionBackend → BlockSparseAttention`，
  采样器和 `BasicScheduler`（simple）接在最后。稀疏注意力在加上时按当时的 shift 把起止百分比换成 sigma，所以必须放在 shift 之后。
- 文生 / 首尾帧默认 [FastH3 V2](https://huggingface.co/FastVideo/FastVideo-FastH3-Comfy)（`minimaxh3/fastvideo_fasth3_8step_v2_pruned_int8_convrot`，
  FastVideo 只为文生和首尾帧蒸馏），照 `video_fastvideo_fasth3_t2v` / `i2v` 模板：shift 10 / 3、kitchen、VSA 保留 10% 从 20% 开始、8 步 `res_multistep`。
- 只为引用训练的 REF2VA 模型（Omni、PRISM）只放在引用那一行；文生 / 首尾帧只给 FL2VA 训练的模型（FastH3 V2、Turbo 8 步）和 ErosMax beta6。
- 引用默认 [FastH3-Omni](https://huggingface.co/FastVideo/FastH3-Omni-Comfy)（`minimaxh3/fasth3_omniref_8step_pruned_int8_convrot`，
  REF2VA 学生模型，带 32 个 PDD 输出头和 VSA 门控），照 `video_fasth3_ominiref_r2v` 模板和 FastVideo 的推理约定：shift 12 / 3、kitchen、
  VSA 保留 10% 从第一步开始（训练时每一步都是稀疏的，没有稠密预热）、8 步 euler，提示词带引用前缀。
  2026-10-27 在 8188 上用人物参考图、中远景、两个种子对比 VSA 从 0 开始 / 从 20% 开始 / 全稠密：人脸都稳定、没有变形，三者看不出差别，全稠密每条多约 10 秒。
  作者注明：原生 ComfyUI 的 VSA 用 (4,4,4) 视频块（训练用 128 token 的块）、参考素材不做稀疏，int8 版没有端到端验证过出片。
- Turbo 8 步（INT8 / W6A8）：lightx2v 的 LoRA 不配稀疏注意力（基础模型没有训练过的 VSA 门控），去掉了原来的「Turbo 8 步 VSA」。
  引用另有「Turbo 8 步 v1.0」（REF2V 8 步 v1.0 768p，作者推荐 8 步 euler、12 / 3、不超过 768p）：有用户反馈 2026-10-20 的 REF2V v1.1 比 v1.0 糊。
- Pika Flex（2026-10-31）：[Pika-Labs/Pika-H3-Flex](https://huggingface.co/Pika-Labs/Pika-H3-Flex) 是 Pika 在 H3 上后训练的 6 步模型，
  按底模各发一个 LoRA（FL2VA 给文生 / 首尾帧，Ref2VA 给引用）。照 Comfy-Org 的 `video_pika_h3_flex_{t2v,fl2va,ref2va}` 模板跑：
  INT8 底模 + LoRA 强度 1.0，`lcm`（官方的「renoise」，每步重新加噪），`ManualSigmas` `1, 0.972973, 0.923077, 0.8, 0.571429, 0.333333, 0`
  （官方 knots 1000/750/500/250/100/40/0 在 video shift 12 下的值；作者说通用的 6 步 euler 不等价），不加 kitchen / 稀疏注意力。
  原生支持 480p 和 768p，没有像素下限。作者注明 ComfyUI 版只校验了张量换算，没做端到端出片验证。
- PRISM（实验）照用户 Director 工作流：sol-attn（tau 1.3，0.2–1.0）、kitchen、shift 10 / 3、8 步 euler。
  OliviaRossi 的 [Minimax-h3_Singularity-x-10Eros-Max_PRISM](https://huggingface.co/OliviaRossi/Minimax-h3_Singularity-x-10Eros-Max_PRISM)
  没给推荐参数。2026-10-26 实测采样和 Omni 相当，引用丢了参考图的红雨衣，所以标成「实验：可能丢参考图服装」。
  2026-10-27 同条件下把 sol-attn 换成 VSA（10% 从 20% 开始），两个种子画面和人脸看不出差别，所以保留 sol-attn。
- ErosMax beta6 照作者（TenStrip 10Eros-Max）的用法：VSA 保留 10% 从 20% 开始、kitchen、shift 10 / 3、10 步 `lcm`。
- 去掉的工作流：所有 4 步的（4 步 LoRA 极速、Singularity / Singularity W6A8、ErosMax beta4、融合模型 refdelta turbo8），
  ErosMax beta6 · Ref2VA-VSA，PRISM 10 步。ErosMax beta4 的作者自己说 beta3 / beta4 是「损坏的测试版」。
  配置里选着这些的行迁移到最接近的：文生 / 首尾帧去 FastH3 V2，引用去 Omni，PRISM 10 步去 PRISM，Turbo 8 步 VSA 去 Turbo 8 步；
  文生 / 首尾帧原来选 Omni 或 PRISM 的也改成 FastH3 V2。

**引用 · Hybrid 45–49 + Orion4D（2026-10-27，用户的 Ref2VA look fix 工作流）。** 标准和 Fast 的引用各多一个「Hybrid 45–49」：
用 [scottmudge/ComfyUI_MinimaxH3HybridLoader](https://github.com/scottmudge/ComfyUI_MinimaxH3HybridLoader) 的 `MiniMaxH3HybridLoader`，
以 FL2VA INT8 为底，只把第 45–49 块的 `adaln_proj`（负责区分文字 / 参考 / 音视频的 AdaLN 投影）换成 REF2VA 的
（节点作者：REF2VA 原始出片质量较差，两个模型 97% 以上权重相同，差别集中在 AdaLN；45–49 是用户工作流的取值，作者自己推荐 25–49）；
解码后（人脸修复之后、裁剪之前）逐帧过 [Orion4D_FXMax](https://github.com/orion4d/Orion4D_FXMax) 的 Clarity（Soft Portrait，强度 −0.20、半径 24，柔化皮肤纹理）
和 DCTL Tone Mapper（Cineon-ish，强度 0.25，饱和度 0.9，轻微提亮暗部）。两步由本仓库的 `H3VOrionFinish`（`comfy-nodes/h3v_orion_finish/`）每次处理 16 帧：
Orion4D 自己的节点一次处理整批帧，15 秒 720P 峰值约 51 GB，加上任务中常驻内存的约 40 GB 模型，2026-10-28 让 8188 被系统 OOM 杀了 10 次；分块后峰值约 6 GB，画面一致。标准版 20 步 `res_multistep`；Fast 版加 REF2V 8 步 LoRA v1.1、kitchen、8 步 euler
（用户的工作流用 4 步 v0.1，4 步工作流已经去掉）。只放在引用：文生 / 首尾帧本来就是 FL2VA。

**导出 · 背景音乐（2026-10-27）。** 让 H3 在用了音色的片段里同时生成背景音乐，配音会带一层底噪（同事的 41 条视频按 DNSMOS 背景分 3.2；
同一提示词去掉音乐后 3 个种子都从 3.6–3.8 升到 4.2，停顿处从 −46 dB 降到 −74 dB），所以音乐改在导出时加：从视频关联资源包里的音频选一段，
音量「轻 / 适中 / 明显」（增益 0.2 / 0.35 / 0.6），循环铺满成片、结尾 2 秒淡出，用 `sidechaincompress` 在片段原声（人声）出现时自动压低，再 `amix` 混进去。
编辑器里，引用片段用了音色、提示词又写了背景音乐时提示改到导出时加；台词按每秒 3.5 字估算超过片段可用时长（开了衔接再减约 0.9 秒）时，
提示结尾可能说不完或被截掉（同事的视频里超过这个密度时常丢最后几个字）。
关掉的模块等同停用：关掉 Krea 或 MOSS 后选不到它（请求会落回 Qwen），关掉「AI 改写」后生成改用原始提示词，关掉「功能」分页后 FaceSwap 请求会被拒绝。

## 任务队列

发给 ComfyUI 的任务都像 ComfyUI 自己的队列一样：点一次排一个，前面的任务还在跑也能接着提交，按提交顺序执行。
- 片段：生成中的片段按钮变成「加入队列」，每次提交用当时的提示词和设置（之后再改不影响已排队的）。同一片段排着的每个生成完成后都存入历史片段，
  最后完成的用于拼接；片段在最后一个结束前一直是「生成中」，期间失败或终止的不影响其余的。预览区显示正在执行的那个，「终止当前」只停它，
  「取消排队」取消这个片段其余排着的；顶栏队列里可以逐个终止。
- Motion 衔接：前一片段还在生成时，它的结果还不存在，不能排队衔接它，会提示「前一片段还在生成，完成后才能 Motion 衔接」；可以关掉衔接再生成。
- 后处理、图片超分：同一片段 / 同一张图可以连续排多个；片段重新生成期间，也可以对它当前使用的版本做后处理。

## ComfyUI 内存（后台 → ComfyUI 服务）

video-pc 有 85 GB 内存，平时只跑 8188 一台 ComfyUI（8288 只在测试时开）。ComfyUI 会把加载过的模型一直留在内存里，2026-10-22 文生视频（FL2VA）之后跑引用（REF2VA）时，
两个 21 GB 的基础模型都还在，进程组涨到 73 GB，被 systemd-oomd 按内存压力杀掉。平台用 ComfyUI 的 `/free`（卸载模型、清空节点缓存；
空闲时立即执行，正在生成时在当前任务结束后执行，不打断任务）做这些事（`src/lib/comfy/memory.ts`）：
- 换模型前释放：提交的任务要加载这台上自上次释放以来没加载过的模型文件时（LoRA 不算），先在队列里插一个释放任务，再排这个任务。
  `/free` 只在当前任务结束时生效一次，后面排着的任务之间来回换模型它管不到；插在队列里的释放任务（`H3VFreeMemory` 节点，只设 `/free`
  同样的两个标志）由 ComfyUI 在它跑完、取下一个任务之前执行，正好落在换模型的位置。同一台 ComfyUI 的「释放 + 任务」成对入队，
  不会被别人同时提交的任务插到中间。dev-pod 实测：插入后下一个任务重新加载模型；单独跑一次，ComfyUI 进程内存 45.7 → 4.2 GB，
  显存 30.7 → 0.8 GB。没装这个节点的 ComfyUI 退回旧做法（直接 `/free`）。跑完的释放任务会从 ComfyUI 历史里删掉。
  节点源码在 `comfy-nodes/h3v_free_memory/`，部署到 `/data/ComfyUI/custom_nodes/h3v_free_memory/` 后需重启 ComfyUI；
  平台每 10 分钟重新检查一次没装节点的 ComfyUI。
  轻量模型例外：只新增 Ming 0.5B（对白和 TTS，运行时约 3 GB）时不插释放任务，视频和对白交替时 H3 不会被卸载、重新加载。
  Drama 3（AI 设计音色）照常触发：它加载时约 39 GB 在锁页内存里，和视频任务放不下。
- 锁页内存：torch 在张量释放后仍缓存锁页内存，卸载后的 Drama 3 会一直占着约 29 GB。`h3v_free_memory` 被加载后，每次释放（它自己的或直接
  `/free`）在 ComfyUI 清空执行缓存之后把缓存的锁页内存还给系统；8288 实测释放后 30 → 0 GB，整机已用内存 42 → 6 GB。
- 空闲释放：队列空了 10 分钟释放一次；整机可用内存低于 16 GB 时，释放空闲的 ComfyUI（最多每 2 分钟一次）。
- 后台「ComfyUI 服务」页：每台的整机内存、显存、队列和最近一次释放（原因和时间），每 5 秒刷新；管理员可手动「释放内存」，记入操作日志。
  页面下方列出最近片段任务运行时的整机内存峰值（ComfyUI 忙时每 5 秒读一次 `/system_stats`，记在任务的 `meta.mem` 里）。
- 生成前的内存提醒：点「生成片段」时先问 `GET /api/segments/:id/memory-risk`。同一台 ComfyUI 上最近 5 个规模相近
  （成片像素 × 帧数相差在 0.8–1.25 倍内）的片段，整机内存峰值的中位数达到 90% 时，弹窗「内存可能不够」，用户可取消或「仍要生成」；
  没有同类记录时不提醒。阈值在 `src/lib/comfy/memory.ts`（`RISK_SHARE`、`COMPARABLE`、`RISK_RUNS`），攒了数据后可再调。
平台只管各份配置用到的 ComfyUI；同一台机器上别的 ComfyUI 不归它管。释放的代价是下一个任务要重新加载模型。



- 顶部显示「ComfyUI 未连接」：检查 Tailscale，以及 video-pc 上 8288 是否在跑（`ss -ltn | grep 8288`）；地址可在后台「配置管理 → 某份配置 → ComfyUI」测试。
- 任务从 ComfyUI 队列和历史里消失超过 30 秒（例如服务重启），会标记为「ComfyUI 丢失了该任务」，片段可以直接重试。
- ComfyUI 停了（例如因内存不足被 systemd-oomd 杀掉）：连续 1 分钟连不上、WebSocket 也断开时，这台上运行中和排队的任务标为失败
  （「ComfyUI 已停止响应超过 1 分钟…」，不计用量），不会一直显示运行中。WebSocket 还连着说明它只是忙或慢，任务保留。
