import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { sql } from "@si/db";
import { isInternalRole, type Role } from "@si/shared";

interface MembershipRow {
  organizationId: string;
  role: Role;
  organizationName: string;
  isInternal: boolean;
}

function pickPrimaryRole(roles: Role[]): Role {
  if (roles.includes("ADMIN")) return "ADMIN";
  if (roles.includes("INTERNAL_PM")) return "INTERNAL_PM";
  if (roles.includes("INTERNAL_DEV")) return "INTERNAL_DEV";
  return "CLIENT_USER";
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  secret: process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET,
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  providers: [
    Credentials({
      credentials: {
        email: { label: "이메일", type: "email" },
        password: { label: "비밀번호", type: "password" },
      },
      authorize: async (creds) => {
        const email = String(creds?.email ?? "").trim();
        const password = String(creds?.password ?? "");
        if (!email || !password) return null;

        // RLS 우회 SECURITY DEFINER 함수로 전역 이메일 조회
        const rows = await sql<
          {
            user_id: string;
            tenant_id: string;
            hashed_password: string | null;
            name: string | null;
            memberships: MembershipRow[];
          }[]
        >`SELECT * FROM auth_find_user(${email})`;

        const row = rows[0];
        if (!row || !row.hashed_password) return null;
        const valid = await bcrypt.compare(password, row.hashed_password);
        if (!valid) return null;

        const memberships = row.memberships ?? [];
        const role = pickPrimaryRole(memberships.map((m) => m.role));
        return {
          id: row.user_id,
          email,
          name: row.name ?? email,
          tenantId: row.tenant_id,
          role,
          isInternal: isInternalRole(role),
          orgIds: memberships.map((m) => m.organizationId),
        };
      },
    }),
  ],
  callbacks: {
    jwt: ({ token, user }) => {
      if (user) {
        token.uid = user.id;
        token.tenantId = user.tenantId;
        token.role = user.role;
        token.isInternal = user.isInternal;
        token.orgIds = user.orgIds;
        token.name = user.name;
      }
      return token;
    },
    session: ({ session, token }) => {
      session.user.id = token.uid ?? "";
      session.user.tenantId = token.tenantId ?? "";
      session.user.role = token.role ?? "CLIENT_USER";
      session.user.isInternal = token.isInternal ?? false;
      session.user.orgIds = token.orgIds ?? [];
      return session;
    },
  },
});
