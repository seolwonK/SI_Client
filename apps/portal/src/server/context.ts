import { auth } from "@/auth";

/** tRPC 요청 컨텍스트: 현재 세션(인증 정보)을 담는다. */
export async function createTRPCContext() {
  const session = await auth();
  return { session };
}

export type TRPCContext = Awaited<ReturnType<typeof createTRPCContext>>;
