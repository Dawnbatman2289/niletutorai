import { NextResponse } from "next/server";
import type { ApiErrorBody } from "@/lib/types/database";

export function jsonError(
  status: number,
  code: string,
  message: string,
  retryAfter?: number
) {
  const body: ApiErrorBody = {
    error: {
      code,
      message,
      ...(typeof retryAfter === "number" ? { retryAfter } : {}),
    },
  };
  const headers: Record<string, string> = {};
  if (typeof retryAfter === "number") {
    headers["Retry-After"] = String(retryAfter);
  }
  return NextResponse.json(body, { status, headers });
}
