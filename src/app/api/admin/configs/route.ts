import { json, route } from "@/lib/http";
import * as repo from "@/lib/repo";

/** 配置管理: the template, the factory config (恢复出厂默认), every user's config and the platform settings; keys masked. */
export const GET = route(async () => json({
  template: repo.maskConfig(repo.templateConfig()),
  factory: repo.maskConfig(repo.factoryConfig()),
  users: repo.listUsers().map((user) => ({ user, config: repo.maskConfig(repo.userConfig(user.id)) })),
  platform: repo.getPlatform(),
}), { admin: true });
