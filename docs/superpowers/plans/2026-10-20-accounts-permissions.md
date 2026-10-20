# 账号与权限管理 · 实现计划

> **执行方式：** 在本会话内按期次逐步实现（inline）。每个任务都先写测试并确认失败（RED），再写实现让它通过（GREEN），然后跑全量测试。每期结束时提交一次，并更新 README 和设计文档。

**目标：** 实现 `docs/superpowers/specs/2026-10-20-accounts-permissions-design.md`（设计 v29）。

**架构：**
- 当前用户放在 Node 的 AsyncLocalStorage 里：`route()` 校验会话后设置，库函数用 `currentUser()` / `maybeUser()` 读取。
- 后台任务按 `jobs.owner_id` 处理。
- `src/proxy.ts` 只做轻量预判：页面请求没有会话 Cookie 就跳到 `/login`。

**技术栈：** Next.js 16（App Router，proxy）、better-sqlite3 + drizzle、zod 4、vitest。

## 全局约束

- **只在本地实现，不部署 video-pc**（用户要求，2026-10-20）。
- **现有数据必须完整保留：**
  - 迁移只加表、加可空列，不删改原有数据；
  - 每个带迁移的期次都在线上数据库的本地副本上试跑，核对各表行数和归属，验证后删除副本。
- 密码、token、Cookie 不写进日志和接口返回值。
- 界面文案用中文，风格沿用 `design/admin.dc.html` 和 `design/soft.dc.html`（v29）。

## 第 1 期 · 账号与登录

文件：

- `drizzle/0010_accounts.sql`（`users`、`sessions`、`invites`；`packs` / `voices` / `videos` / `jobs` 加 `owner_id`）
- `src/lib/db/schema.ts`
- `src/lib/auth/password.ts`
- `src/lib/auth/context.ts`
- `src/lib/repo/users.ts`
- `src/lib/repo/sessions.ts`
- `src/lib/http.ts`（`route()` 校验会话；可选 `public` / `admin`）
- `src/app/api/auth/{setup,login,logout,me,password}/route.ts`
- `src/proxy.ts`
- `src/app/{login,setup,password}/page.tsx`
- `src/components/api.ts`（401 跳转到登录页；`must_change_password` 跳转到改密码页）
- `src/components/Header.tsx`（头像菜单：修改密码、退出登录）
- `src/test/routes.ts`（默认带测试管理员的会话）

任务：

1. **密码哈希：** scrypt 格式 `scrypt$N$r$p$salt$hash`，用 `timingSafeEqual` 比较。测试：正确和错误密码、每次的盐不同、格式不对时返回 false。
2. **数据表和迁移：**
   - 用 `drizzle-kit generate` 生成迁移，检查 SQL 只有新增表和可空列；
   - 测试：旧数据库迁移后数据不变。
3. **用户和会话的增删查：**
   - `createUser`、`getUserByEmail`（邮箱转小写）；
   - `createSession` 返回原始 token，库里只存 SHA-256；
   - `sessionUser(token)` 处理过期，并顺延 30 天（最多每小时写一次）；
   - `deleteUserSessions`。
   - 测试：过期、被禁用、顺延。
4. **请求上下文和 `route()`：**
   - 未登录返回 401；
   - 需要改密码时返回 403（`code: "must_change_password"`），只放行 `auth/*` 接口；
   - 后台接口非管理员返回 403；
   - 写操作检查 Origin 与 Host 一致，不一致返回 403。
5. **首个管理员：**
   - `POST /api/auth/setup` 只在没有用户时可用；
   - 把 `owner_id` 为空的 packs、voices、videos、jobs 全部归给这个管理员；
   - 返回时带上登录 Cookie。
   - 测试：第二次调用返回 409；现有内容归属正确。
6. **登录、退出、`me`、改密码：**
   - 同一邮箱连续失败 5 次，锁 15 分钟；
   - 改密码需要验证当前密码（必须改密码时除外），改完清掉「必须改密码」标记，并作废其他会话。
7. **新建内容记录归属：** `createPack`、`createVoice`、`createVideo`、`createJob` 写入 `owner_id = maybeUser()?.id`。
8. **proxy 和页面：**
   - `proxy.ts` 放行 `/_next`、`/api`、`/login`、`/setup`、`/invite`；
   - 登录页、首个管理员页、改密码页；
   - `api.ts` 处理 401 和 403。
   - 用无头浏览器检查：没有用户 → setup；登录；退出。
9. **顶栏头像菜单（第 1 期部分）：** 显示姓名和邮箱，提供「修改密码」「退出登录」。
10. **数据保留验证：** 在线上数据库副本上，执行迁移和 setup 后，各表行数不变，所有内容都归到新管理员名下。

## 第 2 期 · 每人一份配置

1. 新增 `user_configs` 表。`UserConfig` 由 `Settings` 去掉 `runMode` 和 `comfyUrl`，并把 `workflows` / `features` 压平成一套。
2. 迁移在 setup 时执行：
   - 模板取每项的 `prod` 值；
   - 首个管理员的配置取每项的 `dev` 值；
   - `comfyUrl` 留在平台设置里。
3. `currentConfig()` 取代 `getSettings()` 在工作台里的用途。用到的地方有：`recipeFor`、`featureOn`、默认值、改写模型、`maskSettings`。
4. 后台接口：
   - `GET/PUT /api/admin/configs/{template|userId}`
   - `POST .../reset-template`
   - 平台设置 `PUT /api/admin/platform`
5. `/admin` 页面框架（左侧导航、无权限页）和「配置管理」页：四个子页，与模板的差异标记，固定在底部的保存条。
6. 工作台：
   - 去掉 `SettingsDialog`、DEV / PROD 徽标和 runMode 相关代码；
   - 齿轮只对管理员显示，链接到 `/admin`；
   - 「Tools」页按功能开关显示。

## 第 3 期 · 内容归属

1. 按归属人过滤：`/api/state` 只返回当前查看范围（`me` / `all` / 某个用户 id）内的内容。
2. 增删改接口校验归属：不属于自己、也不是管理员时返回 404。
3. 管理员的查看范围：存在 Cookie `h3v_scope` 里。顶栏加下拉框；查看别人的内容时，列表显示所属用户标签。

## 第 4 期 · 额度与用量

1. 新增 `usage` 表。任务成功落盘时，在同一事务里记账：片段、后处理、图片各按口径写一条。
2. `quotaCheck(user, kind, amount)`：本月已用 + 排队中任务的预计用量 + 本次用量。超出时提交返回 409，并说明剩余多少。
3. 头像菜单显示额度进度条；`/api/state` 返回本月用量。
4. 后台「用量统计」：全体总量、近 14 天每天的视频秒数、每人的用量表。

## 第 5 期 · 用户管理与操作日志

1. 新增 `audit_log` 表。记录登录、用户变更、设置变更。
2. 后台接口：用户列表、邀请、直接创建、改角色、启用 / 禁用、调额度、重置密码、删除（内容转给操作人）、重发邀请。规则：至少保留一名启用的管理员，不能修改自己。
3. `/invite/<token>` 页面：设置密码并启用账号。
4. 后台「用户管理」「操作日志」两页，以及四个弹框。
