# ComfyUI 部署清单

给平台新增一台 ComfyUI，或给现有的 ComfyUI 补节点、模型时照这份做。内容以 video-pc 上生产用的 8188 为准（2026-10-24）。
节点和模型清单要跟代码一起改，见第 6 节。

快速检查一台 ComfyUI 缺什么（只读 `GET /object_info`，不用登录那台机器）：

```bash
python3 scripts/check-comfy.py http://100.64.0.16:8188         # 节点 + 出厂配方要的模型
python3 scripts/check-comfy.py http://100.64.0.16:8188 --all   # 再加上其他配方的模型
```

## 1. 环境基线

| 项 | video-pc 现状 | 说明 |
|---|---|---|
| GPU | RTX 5090 32 GB，驱动 610.43.02 | comfy kitchen 的 INT8 注意力和 sol-attn 内核、NVIDIA RTX VFX（清晰增强、RTX 快速放大）都要 RTX 40 系及以上 |
| 内存 | 85 GB；平时只跑 8188 一台，8288 只在测试时开 | 文生和引用的两个 21 GB 底模同时留在内存里会到 73 GB；H3 720P 任务整机峰值 67–70 GB（INT8 底模 + LoRA，原 Turbo）/ 约 50 GB（Fast · Omni）；Drama 3 加载时多占约 39 GB 锁页内存，和视频任务放不下。平台换模型时会自动释放，见 README「ComfyUI 内存」 |
| 磁盘 | `/data` 1.1 TB | 出厂配方要的模型约 130 GB，其他配方再加约 187 GB |
| Python / PyTorch | 3.12.3 / 2.13.0+cu130（CUDA 13.0） | |
| ComfyUI | v0.42.1（`63be2f9b8`，2026-10-18） | H3、SeedVR2、Qwen Image 2.1、Model Sparse Attention 都是内置节点，版本不能太旧；dev-pod 的 0.42.0 也能跑 |
| comfy-kitchen | 0.2.39 | `comfy kitchen attention`（INT8 注意力）和 sol-attn |
| 其他 Python 包 | comfyui-frontend-package 1.55.18、comfyui-manager 4.2.2、nvidia-vfx 0.2.0.0、triton 3.7.1、ultralytics 8.4.155 | nvidia-vfx 给 Deno RTX 节点和 RTX 插帧用（2026-10-24 从 0.1.0.1 升级，Deno 自己也推荐 ≥ 0.2），ultralytics 给人脸检测用 |

## 2. 启动

video-pc 上每台 ComfyUI 是一个「租户」，共用 `/data/ComfyUI` 的代码和模型，各有自己的端口和数据目录：

| 租户 | 端口 | 启动 | 用途 |
|---|---|---|---|
| `tenants/video-pipeline` | 8188 | `cd /data/ComfyUI && proxy ./start-video-pipeline.sh` | 生产（平台的配置都指向它） |
| `tenants/alex` | 8288 | `cd /data/ComfyUI && ./start-alex.sh` | 测试、本地开发（`.env.example` 的 `COMFY_URL`） |

两个脚本都调用 `start-comfyui.sh <租户目录> <端口>`，它实际执行：

```bash
uv run main.py \
  --preview-method auto --cache-ram 8 \
  --listen 0.0.0.0 --port <端口> \
  --use-pytorch-cross-attention --enable-manager --cuda-device 0 \
  --user-directory <租户>/user --input-directory <租户>/input \
  --output-directory <租户>/output --temp-directory <租户>/temp
```

| 参数 | 平台是否依赖 | 作用 |
|---|---|---|
| `--listen 0.0.0.0 --port` | 必需 | 平台经 Tailscale（100.64.0.0/10）访问；HTTP 和 WebSocket（`/ws`）都要能连上 |
| `--preview-method auto` | 建议 | 图片任务的实时预览来自 ComfyUI 自带的采样预览，设成 `none` 就没有。视频片段的预览走 KJNodes 的节点，不受影响 |
| `--cache-ram 8` | 建议 | 按内存压力缓存：整机剩余内存低于 8 GB 时丢掉缓存的节点输出，和平台的自动释放互补 |
| `--use-pytorch-cross-attention` | 否 | 默认注意力用 PyTorch SDPA；H3 配方在图里用 `ModelAttentionBackend` 自己选 comfy kitchen |
| `--enable-manager` | 否 | 打开 ComfyUI-Manager，用来装节点 |
| `--cuda-device 0` | 否 | 用第一块 GPU |
| 四个目录参数 | 必需（多租户时） | 每个租户的 user、input、output、temp 各自独立。平台上传的输入和生成的输出都放在这里，任务结束后由 `vp_stateless_api` 删除 |

`start-comfyui.sh` 还做了几件事：
- **不重复启动：**同一个租户目录用 `flock` 加锁，已在运行时直接退出。
- **自动重启：**ComfyUI 自己退出（崩溃、被 systemd-oomd 杀掉）时，5 秒后重启；启动不到 1 分钟就退出的，等 30 秒再试。在终端按 Ctrl+C 才会彻底停掉。重启记录写在 `<租户>/user/comfyui-restarts.log`。
- **独立 scope：**ComfyUI 跑在自己的 systemd scope `comfyui-<端口>` 里，oomd 杀进程时只杀它，重启循环还在。
- **`proxy`：**`~/.bashrc` 里的函数，给命令加上 `127.0.0.1:1081` 的 HTTP / SOCKS 代理，让 Manager 装节点能联网（下载模型不要走代理，见第 4 节）。`NO_PROXY` 里有 localhost、局域网和 Tailscale 网段，平台的请求不走代理。
- **`QWEN_PE_LLAMA_SERVER`：**给一个平台不用的提示词节点准备的，可以忽略。

video-pc 重启后要手动在 tmux 里起：平台、8188、8288。往 tmux 窗格发按键前，先按进程确认是哪个窗格。

## 3. 自定义节点

平台图里用到的节点类型，一部分是 ComfyUI 内置的，其余来自下面这些包。装法：`git clone` 到 `custom_nodes/`，再用 ComfyUI 的 venv 执行 `uv pip install -r requirements.txt`（或用 Manager 装）；我们自己的节点直接拷贝。装完都要重启 ComfyUI。

| 包 | 来源 | 平台用到的节点 | 什么时候用 | 额外依赖 |
|---|---|---|---|---|
| comfyui-kjnodes 1.5.0 | Manager / [kijai/ComfyUI-KJNodes](https://github.com/kijai/ComfyUI-KJNodes) | `ModelPreviewOverrideKJ`、`ImageResizeKJv2` | 每个片段的实时预览（**必需**）；FaceSwap 缩放 | pillow、color-matcher、matplotlib、mss、opencv-python-headless |
| ComfyUI-H3-Motion-Context-MultiRef | [seitanism/…](https://github.com/seitanism/ComfyUI-H3-Motion-Context-MultiRef)（`2ed4b27`） | `MiniMaxH3MotionContext`、`MiniMaxH3MotionContextTrim` | Motion 衔接 | — |
| video_pipeline_context | **只在 video-pc 上**：`/data/ComfyUI/custom_nodes/video_pipeline_context/`（25 行，不在任何仓库） | `VideoPipelineShiftH3Guides` | 首尾帧 + Motion 衔接 | — |
| Comfyui-MMH3-UltimateUpscale | [bbaudio-2025/…](https://github.com/bbaudio-2025/Comfyui-MMH3-UltimateUpscale)（`d91be5a`） | `MMH3LatentUpscaleWithModelParams`、`MMH3UltimateUpscale` | 精修放大（Refine） | — |
| h3v_face_refine | 本仓库 `comfy-nodes/h3v_face_refine/` | `H3VFaceRefine` | 人脸修复 | 要同时装 [AIMixer/ComfyUI_MiniMaxH3_Director](https://github.com/AIMixer/ComfyUI_MiniMaxH3_Director)（`8151b29`），它带来 opencv-python-headless、imageio-ffmpeg、scenedetect、ultralytics；检测模型 `face_yolov8m.pt` |
| h3v_free_memory | 本仓库 `comfy-nodes/h3v_free_memory/` | `H3VFreeMemory` | 换模型时插在队列里的释放任务；没装时平台退回直接调用 `/free`。装上后每次释放还会把锁页内存还给系统：没有它，卸载后的 Drama 3 会一直占着约 29 GB，直到 ComfyUI 重启 | — |
| h3v_orion_finish | 本仓库 `comfy-nodes/h3v_orion_finish/` | `H3VOrionFinish` | 「Hybrid 45–49」配方的柔肤调色：用 Orion4D_FXMax 的两个节点，每次 16 帧。Orion4D 自己的节点一次处理整批帧，峰值约为帧数据的 13 倍，15 秒 720P 要约 51 GB，2026-10-28 让 8188 被系统杀了 10 次；分块后约 6 GB。测试：`test_orion_finish.py`（在 video-pc 上用 ComfyUI 的 venv 跑，见文件开头） | Orion4D_FXMax |
| ComfyUI_Nvidia_VFX_Nodes 0.2.1 | [Comfy-Org/ComfyUI_Nvidia_VFX_Nodes](https://github.com/Comfy-Org/ComfyUI_Nvidia_VFX_Nodes)（取代 0.1.3 的 Nvidia_RTX_Nodes_ComfyUI） | `RTXVideoFrameGeneration` | 后处理 · 插帧 | nvidia-vfx ≥ 0.2（RTX 40 系及以上） |
| deno-custom-nodes 0.7.121 | Manager / [Deno2026/comfyui-deno-custom-nodes](https://github.com/Deno2026/comfyui-deno-custom-nodes) | `DenoRTXVFXEasyUpscale`、`DenoRTXVFXVideoFinisher` | 清晰增强；后处理 · RTX 快速放大 | nvidia-vfx（需要 RTX GPU）、openai-whisper、nvidia-ml-py、psutil |
| ComfyUI-Drama3 | [PedroMarinhoDev/ComfyUI-Drama3](https://github.com/PedroMarinhoDev/ComfyUI-Drama3)（`67a733a`，原样不改） | `Drama3Loader`、`Drama3CodecLoader`、`Drama3Generate`、`Drama3Decode` | AI 设计音色 | 无（只用 ComfyUI 自带的包）；锁页内存要靠 h3v_free_memory 释放 |
| ComfyUI-MingTTS | [Nynxz/ComfyUI-MingTTS](https://github.com/Nynxz/ComfyUI-MingTTS)（`55cfe4f`），装到 `custom_nodes/ComfyUI-Ming` | `MingReferenceVoice`、`MingTTS` | 对白、TTS（克隆音色） | 无（纯 ComfyUI 实现） |
| ComfyUI-Ref2VA-VSA | [Kablex/ComfyUI-Ref2VA-VSA](https://github.com/Kablex/ComfyUI-Ref2VA-VSA)（`323a0a5`） | `Ref2VAVSAGatePatch` | 平台已不用（配方 2026-10-27 去掉）；video-pc 上已移到 `custom_nodes_disabled/` |
| ComfyUI_MinimaxH3HybridLoader | [scottmudge/ComfyUI_MinimaxH3HybridLoader](https://github.com/scottmudge/ComfyUI_MinimaxH3HybridLoader)（`a44c69b`） | `MiniMaxH3HybridLoader` | 引用的「Hybrid 45–49」配方（标准和 Fast）：FL2VA 权重 + REF2VA 第 45–49 块的 AdaLN | 无（只用 safetensors） |
| Orion4D_FXMax | [orion4d/Orion4D_FXMax](https://github.com/orion4d/Orion4D_FXMax)（`7048e84`） | `Orion4D_FXMax_Clarity`、`Orion4D_FXMax_DCTLToneMapper` | 「Hybrid 45–49」配方的柔肤调色，由 h3v_orion_finish 分块调用（平台不直接用这两个节点）；节点会在 ComfyUI 上注册预设的读写接口，文件名有清洗、只写在它自己的 presets 目录 | Pillow | torch、safetensors |
| vp_stateless_api | **只在 video-pc 上**：`/data/ComfyUI/custom_nodes/vp_stateless_api/`（41 行，不在任何仓库） | 没有节点，提供 `POST /vp/stateless/cleanup` | 任务结束后删除上传的输入和生成的输出。没装不会报错，但 input / output 目录会越积越多 | — |

ComfyUI 内置、不用另装的节点：

`AudioConcat` `BasicGuider` `BasicScheduler` `BlockSparseAttention` `CLIPLoader` `CLIPTextEncode` `ConditioningZeroOut` `CreateVideo`
`EmptyAudio` `EmptyFlux2LatentImage` `EmptyLatentImage` `GetVideoComponents` `ImageFromBatch` `ImageScale` `JoinImageWithAlpha` `KSampler` `KSamplerSelect`
`LoadAudio` `LoadImage` `LoadVideo` `LoraLoaderModelOnly` `ManualSigmas` `MiniMaxH3AddGuide` `MiniMaxH3ImageToVideo`
`MiniMaxH3ReferenceToVideo` `MiniMaxH3SigmaShift` `ModelAttentionBackend` `QwenImage21Cache` `RandomNoise`
`ResizeImageMaskNode` `SamplerCustomAdvanced` `SaveAudio` `SaveImage` `SaveVideo` `SeedVR2Conditioning`
`SeedVR2PostProcessing` `SeedVR2Preprocess` `SeedVR2TemporalChunk` `SeedVR2TemporalMerge` `SkipLayerGuidanceDiTSimple` `TextEncodeQwenImage21`
`TrimAudioDuration` `UNETLoader` `VAEDecode` `VAEDecodeAudio` `VAEDecodeTiled` `VAEEncodeTiled` `VAELoader`

video-pc 上还装了别的节点包（MiniMax-H3-Studio、H3 Extender、VDN-H3、RES4LYF、rgthree、moss-image、Krea2 Advanced 等），那是别人的工作流在用，平台不需要，新机器可以不装。

## 4. 模型

路径都相对于 `ComfyUI/models/`；大小是 video-pc 上的实际文件。「出厂」是新配置默认用的配方，「可选」只在「配置管理 · 工作流」里选了对应配方时才需要。

### 视频片段（出厂：标准 INT8；Fast 文生 / 首尾帧 FastH3 V2、引用 FastH3-Omni）

| 文件 | 目录 | 大小 | 用途 |
|---|---|---|---|
| `minimaxh3/minimax_h3_fl2va_pruned_int8_convrot.safetensors` | diffusion_models | 20 GB | 文生、首尾帧底模（标准，以及 Fast 的 LoRA 工作流） |
| `minimaxh3/minimax_h3_ref2va_pruned_int8_convrot.safetensors` | diffusion_models | 20 GB | 引用底模（标准，以及 Fast 的 LoRA 工作流） |
| `minimaxh3/fasth3_omniref_8step_pruned_int8_convrot.safetensors` | diffusion_models | 21 GB | Fast 引用默认（FastH3-Omni，HF `FastVideo/FastH3-Omni-Comfy`） |
| `minimaxh3/fastvideo_fasth3_8step_v2_pruned_int8_convrot.safetensors` | diffusion_models | 21 GB | Fast 文生 / 首尾帧默认（FastH3 V2，HF `FastVideo/FastVideo-FastH3-Comfy`） |
| `minimaxh3/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors` | text_encoders | 15 GB | H3 文本编码器 |
| `minimaxh3/minimax_h3_video_vae_fp16.safetensors` | vae | 4.9 GB | 视频 VAE |
| `minimaxh3/minimax_h3_audio_vae_fp32.safetensors` | vae | 578 MB | 音频 VAE |
| `minimax_h3_latent_upscaler_3d_conv_v1_bf16.safetensors` | latent_upscale_models | 659 MB | 精修放大 |
| `taeh3.safetensors` | vae_approx | 22 MB | 实时预览 |
| `face_yolov8m.pt` | ultralytics/bbox | 50 MB | 人脸修复的人脸检测 |

### 后处理和图片超分（SeedVR2）

| 文件 | 目录 | 大小 | |
|---|---|---|---|
| `seedvr2/seedvr2_3b_int8_convrot.safetensors` | diffusion_models | 3.3 GB | 出厂 |
| `seedvr2/seedvr2_ema_vae_fp16.safetensors` | vae | 479 MB | 出厂 |
| `seedvr2/seedvr2_7b_int8_convrot.safetensors` | diffusion_models | 7.8 GB | 可选（后处理对话框里选） |
| `seedvr2/seedvr2_7b_sharp_int8_convrot.safetensors` | diffusion_models | 7.8 GB | 可选 |
| `seedvr2/seedvr2_7b_sharp_nvfp4.safetensors` | diffusion_models | 4.5 GB | 可选 |

RTX 快速放大和清晰增强不用模型文件，靠 nvidia-vfx 和 RTX GPU。

### 图片（Qwen Image 2.1）

| 文件 | 目录 | 大小 |
|---|---|---|
| `qwenimg21/qwen_image_2.1_int8_convrot.safetensors` | diffusion_models | 6.8 GB |
| `qwenimg21/qwen3vl_8b_int8_convrot.safetensors` | text_encoders | 8.8 GB |
| `qwenimg21/qwen_image_2.1_vae_bf16.safetensors` | vae | 645 MB |

### 图片（MOSS Image，「MOSS」开关默认开）

| 文件 | 目录 | 大小 | |
|---|---|---|---|
| `moss/moss_image_sft_int8_convrot.safetensors` | diffusion_models | 5.4 GB | 出厂 |
| `moss/qwen3.5_9b_int8_convrot.safetensors` | text_encoders | 9.8 GB | 出厂 |
| `moss/full_encoder_small_decoder.safetensors` | vae | 250 MB | 出厂（Flux2 VAE 的小解码器版） |
| `moss/moss_sft_destripe_top64_bf16.safetensors` | loras | 1.9 MB | 出厂：去掉 SFT 的竖向色条（[nynxz/MOSS-Image](https://huggingface.co/nynxz/MOSS-Image) 的 `loras/`） |
| `moss/qwen3.5_9b_ultra_uncensored_heretic_int8_convrot.safetensors` | text_encoders | 9.8 GB | 可选（heretic 编码器配方） |
| `moss/8-steps-dmd2-lora.safetensors` | loras | 1.2 GB | 可选（DMD2 8 步配方） |

模型来自 Comfy-Org 的 MOSS-Image 重打包；ComfyUI 内置支持（v0.42.1 已带）。

### 音色设计和对白（Drama 3 + Ming）

| 文件 | 目录 | 大小 | 用途 |
|---|---|---|---|
| `drama3/drama3_fp8experts_bf16.safetensors` | diffusion_models | 39 GB | AI 设计音色（HF `PedroMarinhoDev/Drama-3-ComfyUI`）；加载时约 39 GB 留在锁页内存 |
| `drama3_codec.safetensors` | vae | 1.6 GB | 同上 |
| `ming/ming-3.0-tts-0.5b_bf16.safetensors` | diffusion_models | 1.4 GB | 对白、TTS（HF `nynxz/Ming-3.0` 的 `diffusion_models/`）；运行时约 3 GB，平台不会为它卸载视频模型 |
| `ming/ming-3.0_audio_vae.safetensors` | vae | 1.6 GB | 同上（`vae/`，带克隆用的说话人编码器） |

video-pc 上从 hf-mirror 直连下载最快，不要走代理（代理流量有限）：`aria2c --no-conf -x8 -s8 -k4M -d <目录> -o <文件名> https://hf-mirror.com/<仓库>/resolve/main/<路径>`，实测 82 MiB/s；下完对照 huggingface.co API 里的 `lfs.oid` 校验 sha256。

### 可选配方

| 文件 | 目录 | 大小 | 配方 |
|---|---|---|---|
| `minimaxh3/minimax_h3_fl2va_pruned_w6a8.safetensors`、`…ref2va_pruned_w6a8…` | diffusion_models | 各 15 GB | 标准 W6A8、Fast · Turbo 8 步 W6A8（省显存） |
| `minimaxh3/minimax_h3_{fl2v,ref2v}_turbo_8step_v1.1_768p_comfyui_bf16.safetensors` | loras | 各 1.9 GB | Fast · Turbo 8 步（lightx2v，2026-10-20 版） |
| `minimaxh3/minimax_h3_ref2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors` | loras | 1.9 GB | Fast · 引用 · Turbo 8 步 v1.0（lightx2v） |
| `minimaxh3/pika_h3_flex_{fl2va,ref2va}_comfy_bf16.safetensors` | loras | 各 1.8 GB | Fast · Pika Flex（[Pika-Labs/Pika-H3-Flex](https://huggingface.co/Pika-Labs/Pika-H3-Flex) 的 `comfy/loras/`，原名下载；sha256 见仓库 `comfy/SHA256SUMS`） |
| `minimaxh3/Minimax-h3_Singularity_x_10Eros-Max_PRISM_int8.safetensors` | diffusion_models | 19 GB | Fast · PRISM（OliviaRossi，Singularity v2 × 10Eros-Max beta6） |
| `minimaxh3/h3ErosMax_beta6.safetensors` | diffusion_models | 21 GB | Fast · ErosMax beta6 |

2026-10-27 去掉了所有 4 步的 Fast 工作流（4 步 LoRA、Singularity、ErosMax beta4、融合模型）以及 β6 Ref2VA-VSA、PRISM 10 步、Turbo 8 步 VSA。新机器不需要 Singularity、融合模型、4 步 LoRA 这些文件；video-pc 上删掉了 ErosMax beta4 和 Ref2VA-VSA 的模型（`h3ErosMax_beta6_r2vsa` 硬链接和 `fasth3_vsa_gate`），其余文件还在。
| `krea2/krea2_turbo_int8_convrot.safetensors`、`krea2/moodyKrea2MixUncensoredV8SEGoes_v80_int8.safetensors` | diffusion_models | 各 13 GB | Krea 2 Turbo / Free（「Krea」开关默认关） |
| `krea2/qwen3-vl-4b-heretic_mxfp8.safetensors` | text_encoders | 4.7 GB | Krea |
| `krea2/qwen_image_vae.safetensors` | vae | 243 MB | Krea |
| `krea2/realism_engine_krea2_v3.1.safetensors`、`Krea2_TextFusion_Refusal_Reduction`、`krea2_better_p_poses_v4.2.1` | loras | 1.5 GB / 27 MB / 219 MB | Krea 各配方 |
| `qwenimg21/qwen_image_2.1_bf16.safetensors` | diffusion_models | **video-pc 上没有** | FaceSwap 出厂配方 `headswap-bf16`，见第 7 节 |
| `qwenimg21/p_qwen_image_2.1_8step_v0.1.safetensors`、`qwenimg21/bfs_head_v1.1_qwen_2.1.safetensors` | loras | 321 MB / 249 MB | FaceSwap |

### 从哪来

大多数模型的下载来源没在仓库里记录（上表括号里是代码注释和 README 里记下的）。新机器最省事的办法是从 video-pc 拷贝，用 `/./` 保留子目录：

```bash
rsync -avP --relative root@video-pc:/data/ComfyUI/models/./diffusion_models/minimaxh3/minimax_h3_fl2va_pruned_int8_convrot.safetensors /path/to/ComfyUI/models/
```

## 5. 接入平台

- **填地址：**在后台「配置管理 → 某份配置 → ComfyUI」填地址（如 `http://100.64.0.16:8188`），那里可以测试连接。本地开发默认用 `.env.local` 的 `COMFY_URL`。
- **平台只管配置里出现的 ComfyUI：**内存释放、后台「ComfyUI 服务」页都只针对它们。
- **平台调用的接口：**
  - `POST /prompt`，`GET` / `POST /queue`，`POST /interrupt`
  - `GET /history/<id>`，`POST /history`（删记录）
  - `POST /upload/image`（视频、音频输入也走这个），`GET /view`
  - `GET /system_stats`，`POST /free`，`GET /object_info/<节点>`
  - `WS /ws?clientId=…`
  - `POST /vp/stateless/cleanup`

新增一台 ComfyUI 的步骤：

1. 装 ComfyUI（≥ 0.42.1）和它的 venv：Python 3.12、torch cu130、comfy-kitchen。
2. 按第 3 节装节点。本仓库的 `comfy-nodes/*` 直接拷贝；`video_pipeline_context`、`vp_stateless_api` 从 video-pc 拷贝。
3. 按第 4 节放模型。
4. 用 `start-comfyui.sh <新租户目录> <端口>` 启动。
5. 跑 `python3 scripts/check-comfy.py http://<地址>:<端口>`，直到全部 ✓。
6. 在后台配置里填地址、测试连接，再实际跑一遍：一个 Fast 文生 5 秒片段、一张图、一次后处理。

## 6. 平台新增节点或模型时

- **工作流改动用到新节点或新模型文件时：**
  - 更新本文第 3、4 节，以及 `scripts/check-comfy.py` 里的列表；
  - 我们自己写的节点放进 `comfy-nodes/`；
  - 部署时把节点装到每台 ComfyUI 上。重启 8188 前先确认它空闲，并得到确认。
  - 装完跑一遍 check 脚本。
- **查当前代码用到的节点：**`grep -rhoE 'class_type: "[^"]+"' src/lib/workflows/*.ts | sort -u`。
- **查当前代码用到的模型：**集中在 `src/lib/workflows/models.ts`，SeedVR2 的在 `src/lib/video-settings.ts`（`SV_OPTS`），预览和人脸检测的在 `src/lib/workflows/h3.ts`（`taeh3`、`face_yolov8m.pt`）。

## 7. 已知问题（2026-10-23）

- **8188 还没加载 `H3VFreeMemory`：**文件已放进 `custom_nodes/h3v_free_memory/`，等 8188 空闲时重启才生效；在那之前平台退回直接调用 `/free`。
- **FaceSwap 出厂配方用的模型在 video-pc 上没有：**`headswap-bf16` 要 `qwenimg21/qwen_image_2.1_bf16.safetensors`。「功能」分页默认关，所以还没人用过 FaceSwap。打开之前，要么下载这个模型，要么把默认配方改成 `headswap-int8`。
- **两个包不在任何仓库里：**`video_pipeline_context` 和 `vp_stateless_api` 只在 video-pc 上，机器出问题就找不回来，建议收进 `comfy-nodes/`。
