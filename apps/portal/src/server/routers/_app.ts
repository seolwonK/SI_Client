import { router } from "../trpc";
import { requestRouter } from "./request";
import { projectRouter } from "./project";
import { quoteRouter } from "./quote";
import { healthRouter } from "./health";
import { notificationRouter } from "./notification";
import { designRouter } from "./design";
import { deploymentRouter } from "./deployment";

export const appRouter = router({
  request: requestRouter,
  project: projectRouter,
  quote: quoteRouter,
  health: healthRouter,
  notification: notificationRouter,
  design: designRouter,
  deployment: deploymentRouter,
});

export type AppRouter = typeof appRouter;
