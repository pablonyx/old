import type { Page } from "playwright";
import type { RunnerContext } from "./core/context.js";

export interface HandlerArgs {
  [key: string]: any;
}

export interface HandlerContext {
  page: Page;
  args: HandlerArgs;
  context?: RunnerContext;
  logger?: any;
}

export interface HandlerResult {
  status: "passed" | "error";
  error?: string;
  store?: Record<string, any>;
}

export type Handler = (ctx: HandlerContext) => Promise<HandlerResult>;
