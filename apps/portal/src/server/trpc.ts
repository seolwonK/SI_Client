import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TRPCContext } from "./context";

const t = initTRPC.context<TRPCContext>().create({
  transformer: superjson,
});

export const router = t.router;
export const createCallerFactory = t.createCallerFactory;
export const publicProcedure = t.procedure;

/** 인증 필수 프로시저. ctx.user 로 세션 사용자(테넌트/롤 포함) 노출. */
export const protectedProcedure = t.procedure.use(async ({ ctx, next }) => {
  if (!ctx.session?.user?.id) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "로그인이 필요합니다." });
  }
  return next({
    ctx: {
      session: ctx.session,
      user: ctx.session.user,
    },
  });
});

/** 내부(SI) 사용자 전용 프로시저. */
export const internalProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  if (!ctx.user.isInternal) {
    throw new TRPCError({ code: "FORBIDDEN", message: "내부 담당자만 가능합니다." });
  }
  return next({ ctx });
});
