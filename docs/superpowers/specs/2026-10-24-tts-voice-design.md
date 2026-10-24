# 音色与对白配音（设计稿 · 音色并入资源包 / AI 设计音色 / 片段对白）

设计稿：claude.ai/design 项目「视频生成平台 柔和版」（2026-10-24 版）。仓库里的 `design/soft.dc.html` 还是旧版，第 1 期顺手同步。

## 1. 目标与已确认的决定

- 音色不再是全局「音色管理」，而是资源包里的一种资源（类型「音色」），来源两种：**上传**（参考语音 + 逐字文本）和 **AI 设计**。
- 每个视频维护「角色 → 音色」绑定，所有片段共享。
- 片段里的引号台词可在改写时抽离成「对白」，按角色音色合成为一条音频，存入视频的第一个资源包；引用模式的片段同时把它加入引用素材，用于口型同步。
- **模型分工（2026-10-24 评估结论）**：
  - **AI 设计音色用 Drama 3**（`drama3_fp8experts_bf16`）：按描述生成候选，24 条测试中性别和年龄 24/24 符合描述。只在设计音色时加载，不常用。
  - **合成对白用 Ming-3.0-tts 0.5b 克隆**：克隆 Drama 3 设计出的音色，相似度平均 0.80（Drama 3 克隆自己的设计为 0.74），32 句 ASR 全对。模型只有 1.4 GB，运行时约 3 GB，能和视频任务同时留在内存里。
  - 单实例（只跑 8188）下，H3 720P 视频任务的整机内存峰值为 67–70 GB（Turbo）或约 50 GB（Fast）。Drama 3 加载后多占约 39 GB，放不下，所以只能用完就卸载；Ming 0.5b 放得下。
- **Drama 3 卸载后锁住 ~29 GB 内存**的问题，修法已验证：卸载后调用 `torch._C._host_emptyCache()`，30 GB 降到 0。修复放进我们自己的 `h3v_free_memory` 节点，不改第三方包。

## 2. 范围

**做：**
- 音色资源化：迁移旧 `voices` 表，去掉「音色管理」页，资源包加「音色」类型和来源筛选。
- AI 设计音色：用 Drama 3 生成 3 个候选，选中后命名保存，可绑定到角色。
- 视频级角色音色绑定。
- 片段对白：抽离、编辑、按角色合成、存入资源包，引用模式自动加入引用。
- 资源包里的 TTS 对话框改用 Ming 0.5b 和资源包内的音色。
- ComfyUI 侧：安装节点包和模型、内存释放修复、轻量模型不触发释放、更新文档和检查脚本。

**不做（本期）：**
- 上传音色时用 ASR 自动识别逐字文本（可作第 5 期）。
- Drama 3 整场配音格式（需要改第三方包）。
- 逐词字幕、对白编辑器。

## 3. ComfyUI 侧

| 项目 | 内容 |
|---|---|
| 节点包 | `ComfyUI-Drama3`（PedroMarinhoDev，固定在 `67a733a`，**原样不改**）；`ComfyUI-MingTTS`（Nynxz，固定在 `55cfe4f`，装到 `custom_nodes/ComfyUI-Ming`，纯 ComfyUI 实现，无需 pip） |
| 模型 | `diffusion_models/drama3/drama3_fp8experts_bf16.safetensors`（已有）、`vae/drama3_codec.safetensors`（已有）；`diffusion_models/ming/ming-3.0-tts-0.5b_bf16.safetensors`、`vae/ming/ming-3.0_audio_vae.safetensors`（从 `/data/h3v-ming-test/models` 移过去，sha256 已校验） |
| 下载方式 | 以后新机器用 `aria2c -x8` 从 hf-mirror 直连下载，不走代理；实测 82 MiB/s |
| `comfy-nodes/h3v_free_memory` | 节点执行时打一个标记；导入时给 `comfy.model_management.soft_empty_cache` 包一层，看到标记就调用 `torch._C._host_emptyCache()`。ComfyUI 处理完释放标记后，会依次卸载模型、清空缓存、垃圾回收，最后调用这个函数，所以时机正好。补丁副本上已验证；部署前在 8288 上再验一次。 |
| `src/lib/comfy/memory.ts` `beforeQueue` | 新增轻量模型集合：Ming 0.5b 和 Ming VAE。只有它们是新出现的模型时不插入释放任务，这样视频和对白交替时 H3 不会被卸载。Drama 3 仍然按普通模型处理，进出都会触发释放。 |
| 文档 | `docs/comfyui-setup.md` 和 `scripts/check-comfy.py` 补上两个节点包、4 个模型文件、Drama 3 的内存说明 |
| 上线 | 8188 需要重启才能加载新节点包和新的释放节点，**部署时要用户同意** |

## 4. 数据模型（迁移 `0017_voice_resources`）

- **`resources.type`** 增加 `voice`，**`resources.source`** 增加 `design`。
  - 音色资源的 `file` 是参考音频，`durationSec` 是时长。
  - `meta.text` 存参考文本（逐字），新增 `meta.lang`（`中文普通话` / `粤语` / `English`）和 `meta.voiceDesc`（AI 设计时的描述）。
  - 绑定了哪些角色由视频反查得到，不另外存。
- **`videos.voice_bind`**：JSON，`{ [角色名]: 音色资源 id }`，默认 `{}`。
  - 删除音色资源时，从所有视频的绑定里剔除该 id。做法同全局主体的级联删除，放在 repo 层。
- **`segments.dlg`**：JSON，`[{ id, who, text }]`，默认 `[]`。
- **`segments.dlg_res`**：最近一次合成的对白音频资源 id，可为空。
- **数据迁移**：每个拥有旧 `voices` 的用户，新建一个资源包「音色库」，把音色转成 `voice` 资源（文件移到 `files/`）。
  - 生产库现有 0 条音色、0 个 TTS 任务，迁移只对本地开发库有实际作用。
  - `voices` 表本期停用，下一期删除。
- **`ResourceMeta` 新增 `lines`**：`[{ who, text, start, end }]`，合成对白时写入每句的起止时间（秒）。

## 5. 后端

### 5.1 工作流

**`src/lib/workflows/voice-design.ts`：`buildVoiceDesign({ desc, text, lang, seed, outputPrefix })`**

- 一个 prompt 只加载一次 Drama 3，生成 3 个候选，每个候选 Generate → Decode → SaveAudio。
- 文本写法是 `[描述，变体] 试听文本`，粤语和英文在句尾加 `[language: yue]` / `[language: en]`。
- 三个变体对应设计稿的三个标签：
  - A「贴近描述」：用原描述；
  - B「更明亮」：描述加「，声音更明亮」；
  - C「更低沉」：描述加「，声音更低沉」。
- 参数沿用实测设置：temperature 1.0、top_p 0.9、top_k 0。
- 描述由对话框的标签和自由描述拼成中文。实测短的中文描述就够用。

**`src/lib/workflows/tts.ts`：`buildDialogueMing({ roles, lines, seed, outputPrefix })`，替换现在的 FishS2**

- 每个角色一组 `LoadAudio` + `MingReferenceVoice`（参考音频 + 参考文本）。
- 每句一个 `MingTTS`（`task: speak`，粤语句改用 `task: dialect`，英文句传 `language: English`），接 `VAEDecodeAudio` + `SaveAudio`，文件名带序号。
- 用 Ming 0.5b 和 Ming VAE。

**`src/lib/workflows/models.ts`**：新增 `DRAMA3` 和 `MING` 常量。

### 5.2 任务与入库

- **新任务类型 `voice_design`**：
  - 完成后，`finalize.prepareVoiceDesign` 把 3 个候选保存到 `files/tmp/voice-design/<jobId>/{A,B,C}.flac`。这时不建资源。
  - 用户选中并保存时，复制成 `voice` 资源（`source: design`）。
  - 未保存的候选 24 小时后清理，挂在现有的定时清理上。
- **`tts` 任务**：`prepareTts` 取回每句音频后，用 ffmpeg 按顺序拼接，句间 0.25 s 静音，句子起止写入 `meta.lines`。
  - 来自片段对白的任务，还要更新 `segments.dlg_res`；引用模式的片段把音频 id 追加进 `refs`。
- **配方**：
  - `tts` 能力的配方换成 `ming-0.5b`；FishS2 配方删除（见 §9 第 3 条）。
  - 新增能力 `voice_design`，配方 `drama3-fp8`，后台「配置管理」里能看到。
- **额度和用量**：沿用现有 TTS 计数，设计音色单独计次。

### 5.3 对白抽离：`src/lib/dialogue.ts`（新，纯函数，带单测）

- **`extractDialogue(prompt, knownNames)`**：找出 `“…”`、`「…」`、`"…"` 里的台词。
  - 从引号前面最多 16 个字里找说话人：先匹配已知名字（全局主体名、本视频已绑定的角色名、音色别名），找不到再去掉"低声说 / 喊道 / 传来"等说法后取剩下的末尾几个字，都没有就是「旁白」。
  - 逻辑照搬设计稿原型，测试用例覆盖设计稿里的例子。
- **`stripDialogue(prompt)`**：去掉台词后整理多余的标点。
- **`autoBind(video, lines)`**：角色名和某个音色的别名（`名称 · ` 之前的部分）一致时自动绑定，已有的绑定不覆盖。

### 5.4 改写（`src/lib/rewrite.ts`）

- **改写请求带 `extractDialogue`**：对应「改写时自动抽离对白」开关，前端记住用户的选择，默认开。
  - 开启且抽到台词时：保存 `segments.dlg`、自动绑定，改写输入用去掉台词的提示词，末尾加一句「人物对白由 TTS 配音提供，口型与配音同步，画面不出现字幕。」
- **「仅抽离对白」**：只做抽离和绑定，不调用改写模型。
- **引用模式合成对白后**：对白音频成为引用音频，`meta.text` 是「角色：台词」逐行文本。现有规则 7、8（依据台词逐字记录、音频复用）会把它写成 `<Audio N>` 加 `<d>` 台词。同时改写输入发生了变化，会照常提示「改写已过期」。

### 5.5 API（沿用 `route()` / zod / `UserError` 的写法）

| 方法与路径 | 作用 |
|---|---|
| `POST /api/packs/[id]/voices` | 上传音色：文件、名称、参考文本、语言 |
| `POST /api/voice-design` | 提交设计：描述、试听文本、语言，返回任务 |
| `POST /api/voice-design/[jobId]/save` | 保存候选：选中的候选、名称、资源包；可选绑定角色和视频 |
| `PATCH /api/videos/[id]` | 新增 `voiceBind` 字段 |
| `PATCH /api/segments/[id]` | 新增 `dlg` 字段 |
| `POST /api/segments/[id]/dialogue/extract` | 仅抽离对白 |
| `POST /api/segments/[id]/dialogue/synth` | 合成对白：校验每个角色都有音色、没有空台词，存入视频的第一个资源包 |
| 删除 `/api/voices*`，`/api/generate/tts` 改为接收音色资源 id | |

权限沿用 v29：能看到资源包就能用里面的音色。

## 6. 前端

- **去掉**导航里的「音色管理」和 `voices/VoicesView.tsx`。
- **资源包页（`PackView`）**：
  - 类型分段加「音色」，来源改成下拉：全部 / 上传 / TTS 合成 / AI 设计音色 / AI 生成图片；
  - 头部按钮是「AI 设计音色」「AI 生成图片」；
  - 音色卡片和预览按设计稿显示参考文本、语言、音色描述、绑定角色；
  - 片段的引用素材池排除音色。
- **`VoiceUploadDialog`**：标题是「上传音色到「资源包」」，结果存为资源。
- **新增 `VoiceDesignDialog`**：
  - 描述输入，加上标签：人物 / 质感 / 语气 / 语速；
  - 试听文本和语言；
  - 「生成 3 个候选」，生成中显示进度；
  - 候选 A/B/C 可以单选和试听；
  - 填名称、选资源包，保存，或「保存并绑定「角色」」。
- **片段编辑器新增「对白 · TTS」面板**：
  - 台词列表：角色、台词、预计时长、删除、添加一句；
  - 角色音色列表：下拉选音色（标注所属资源包）、试听、未绑定时显示「设计」按钮；
  - 提示和「合成对白 · 约 Ns」按钮；
  - 「改写时自动抽离对白」开关和「仅抽离对白」按钮。
- **片段卡片**：显示「对白 N 句」、各角色的音色简称、「已合成 · 文件名」和「编辑对白」入口。
- **`TtsDialog`**：音色列表改为可见资源包里的 `voice` 资源，引擎改为 Ming。
- **`vm.ts` / `state`**：从 `resources` 里筛出 `voice`；`voices` 字段删除。

## 7. 分期

| 期 | 内容 | 验证 |
|---|---|---|
| 1 | ComfyUI 侧：节点包、模型、释放节点修复、轻量模型例外、文档和检查脚本；同步 `design/soft.dc.html` | 单测覆盖 `beforeQueue` 例外；在 8288 上实测 Drama 3 加载、释放后内存回到基线；`check-comfy.py --all` 通过 |
| 2 | 音色资源化：迁移 0017、API、资源包 UI、去掉音色管理、TTS 对话框换 Ming | 单测覆盖迁移和 repo；临时平台加 8288 端到端：上传音色 → TTS 合成 → 资源入包 |
| 3 | AI 设计音色：工作流、`voice_design` 任务、候选文件、设计对话框、保存并绑定 | 端到端：描述 → 3 个候选 → 保存 → 在资源包看到；释放后内存回落 |
| 4 | 片段对白：先在 8288 验证首尾帧加对白（`MiniMaxH3AddGuide` 锚定音频）；dialogue.ts、改写集成、对白面板、合成、引用模式加入 refs、文生和首尾帧生成工作流接入对白音频、片段卡片 | dialogue.ts 单测（设计稿示例加边界情况）；工作流单测：有 `dlg_res` 时文生和首尾帧图里有 AddGuide 音频；端到端：引用片段抽离 → 设计/绑定 → 合成 → 改写带 `<Audio N>` → 生成视频；首尾帧片段出片音轨的 ASR 等于台词；单实例下视频和对白交替时 H3 不被卸载 |
| 5（可选） | 上传音色时用 Qwen3-ASR 自动填参考文本 | — |

每期单独提交；推送和部署等用户发话。

## 8. 测试要点

- **vitest**：`dialogue.ts`（中文和直角引号、说话人推断、未知说话人归为旁白、去掉台词后的标点）；工作流构建（节点和输入名与 8288 的 `/object_info` 一致）；`beforeQueue` 轻量模型例外；迁移。
- **端到端**：沿用以前的做法，git worktree 起临时平台（3197 端口、临时数据目录）连 8288。测试用合成的音频和台词，不用真实用户数据。
- **内存回归**：Drama 3 设计 → 释放 → `free -g` 回到基线（±3 GB）。

## 9. 决定（2026-10-24 用户确认）

1. **对白配音在三种模式都融合进 H3 生成**，「改写时自动抽离对白」默认开。
   - **引用模式：** 配音作为引用音频 `<Audio N>`，标为 fully_copy。
   - **文生、首尾帧模式：** 用 ComfyUI 自带的 `MiniMaxH3AddGuide`，把配音锚定在第 0 帧。它是采样前固定进音视频潜变量的音频关键帧，H3 围绕它生成画面和口型。8188 上还有同类节点 `VRGDG_MiniMaxH3AudioDrive`，可作备选。
   - 片段生成时，若片段有已合成的对白（`dlg_res`），生成工作流自动接入这段音频。
   - 第 4 期开工前，先在 8288 上做一次验证：首尾帧片段加对白，看出片音轨的 ASR 是否等于台词，口型由用户目测。
2. **许可不是问题**：不商用。
3. **FishS2 删除**：配方、工作流、`tts-script.ts` 里 FishS2 专用的部分都删掉。
4. **候选 B/C** 按「声音更明亮 / 更低沉」追加到描述里实现，用户同意。
5. **8188 可以随时重启**（用户：「随便重启」）。

## 10. 对白情绪与语速（2026-10-24 追加，用户同意按建议实现）

AI 改写时按场景给每句台词标「情绪」（中性/高兴/悲伤/愤怒/惊讶/恐惧/厌恶）和「语速」（慢/正常/快），对白面板可逐句修改；手动改过的句子（`by: "user"`），AI 再改写时不覆盖。

**为什么只用 Ming，不用 Drama 3 合成。** 在 8288 上实测，2 个音色 × 6 种情绪 × 2 个种子，用 emotion2vec+ 判断情绪、用 CAM++ 判断音色：

- **CAM++ 的标尺。** 先用真人数据校准（ESD，3 位中文女声）：同一个人不同情绪之间的相似度是 0.53，不同的人之间是 0.26。
- **Ming 自带控制。** 情感任务和自由指令都在真人范围内：同一音色不同情绪之间 0.49 / 0.55，情绪识别概率 0.47 / 0.42。
- **Drama 3。**
  - 加风格前缀克隆（C1）：0.43 / 0.47。
  - 先用 Drama 做情绪参考、再让 Ming 接着说（C2）：0.41 / 0.44。
  - 两条路线都不比 Ming 好，音色还漂得更多。
- **单实例交替跑（H3 Turbo 720P 片段约 85 秒）：**
  - Drama 合成 3 句：缓存热时 23–26 秒，冷时 62 秒。冷时下一个 H3 还要多花 22 秒。
  - Ming 合成 3 句：26 秒，不影响下一个 H3。

**Ming 的映射（`workflows/tts.ts` 的 `lineTask`）：**

| 情绪 | Ming 的控制方式 |
|---|---|
| 高兴、悲伤 | 自由指令（中文或英文，跟随音色语言） |
| 愤怒、惊讶 | 情感任务 |
| 中性、恐惧、厌恶 | 普通克隆（恐惧、厌恶没有哪种控制能表达出来） |

粤语音色必须用方言任务，Ming 一句只能用一种控制，所以粤语不带情绪。

**语速与响度在平台侧处理。** 工作流每句单独输出 `<prefix>_L<n>`，`finalize` 逐句做三件事：
1. 把 RMS 拉到 -20 dBFS，峰值不超过 -1 dBFS。Ming 的情感任务和自由指令输出比普通克隆小 4–8 dB。
2. 按语速变速（慢 0.85、快 1.15，用 atempo 保持音高）。Ming 会忽略语速指令，它的语速任务又会损失音色。
3. 拼接，句间 0.25 秒静音。ComfyUI 没有现成节点能做前两件事。

**改写协议。** 有对白时，请求里带 `dialogueLines`（id、角色、台词，用户手动设定的句子加 `fixed`），模型返回 `dialogue: [{id, emotion, pace}]`。不在列表里的值、不认识的 id 一律忽略，不会导致改写失败。画面描述里说话人的表情和动作要和情绪一致。
