import type { NextConfig } from "next";
import path from "node:path";

const config: NextConfig = {
  // 모노레포 루트 (상위 lockfile 충돌 경고 방지)
  outputFileTracingRoot: path.join(import.meta.dirname, "../../"),
  // 워크스페이스 TS 패키지를 트랜스파일
  transpilePackages: ["@si/db", "@si/shared", "@si/design-import"],
  // 서버 전용 순수 JS 패키지는 번들에서 제외
  serverExternalPackages: ["postgres", "bcryptjs", "bullmq", "ioredis"],
};

export default config;
