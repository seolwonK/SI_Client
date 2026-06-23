import type { Role } from "@si/shared";
import "next-auth";
import "next-auth/jwt";

declare module "next-auth" {
  interface User {
    tenantId?: string;
    role?: Role;
    isInternal?: boolean;
    orgIds?: string[];
  }
  interface Session {
    user: {
      id: string;
      name?: string | null;
      email?: string | null;
      tenantId: string;
      role: Role;
      isInternal: boolean;
      orgIds: string[];
    };
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    uid?: string;
    tenantId?: string;
    role?: Role;
    isInternal?: boolean;
    orgIds?: string[];
  }
}
