import { randomBytes } from "node:crypto";

export const newId = (prefix: string): string => `${prefix}_${randomBytes(5).toString("hex")}`;
export const randomSeed = (): number => 1 + Math.floor(Math.random() * (2 ** 31 - 2));
