import { z } from "zod";

export const EmailSchema = z.string().trim().toLowerCase().regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "邮箱格式不正确");
export const PasswordSchema = z.string().min(8, "密码至少 8 位").max(200, "密码太长");
export const NameSchema = z.string().trim().min(1, "请填写姓名").max(50, "姓名太长");
