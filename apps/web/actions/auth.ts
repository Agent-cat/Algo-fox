"use server";

import { auth } from "@algofox/auth";
import { prisma } from "@algofox/db";
import { headers } from "next/headers";
import crypto from "crypto";

export async function checkSessionConflict() {
  const reqHeaders = await headers();
  const session = await auth.api.getSession({ headers: reqHeaders });

  if (!session) {
    return { conflict: false, currentRevoked: false };
  }

  // Sessions are stored in Redis (secondaryStorage), not only in Postgres.
  // Ask better-auth for the authoritative list so this works regardless of
  // where the session adapter keeps its data.
  const activeSessions = await auth.api.listSessions({ headers: reqHeaders });
  const currentToken = session.session.token;
  const currentIsActive = activeSessions.some((s) => s.token === currentToken);

  // Our own session was revoked from another device. This is what lets the
  // other browser log out instead of silently keeping a valid-looking cookie.
  if (!currentIsActive) {
    return {
      conflict: true,
      currentRevoked: true,
      sessions: [],
    };
  }

  if (activeSessions.length > 1) {
    return {
      conflict: true,
      currentRevoked: false,
      sessions: activeSessions.map((s) => ({
        id: s.id,
        expiresAt: s.expiresAt,
        userAgent: s.userAgent,
        ipAddress: s.ipAddress,
        isCurrent: s.token === currentToken,
      })),
    };
  }

  return { conflict: false, currentRevoked: false };
}

export async function resolveSessionConflict(action: "LOGOUT_OTHERS" | "LOGOUT_CURRENT") {
  const reqHeaders = await headers();
  const session = await auth.api.getSession({ headers: reqHeaders });

  if (action === "LOGOUT_CURRENT") {
    // Invalidate and clear the current session cookie even if the underlying
    // Redis session was already revoked by another device.
    await auth.api.signOut({ headers: reqHeaders });
    return { success: true, message: "Current session terminated" };
  }

  if (!session) {
    throw new Error("No active session");
  }

  // Revokes every session except the current one, including Redis entries.
  await auth.api.revokeOtherSessions({ headers: reqHeaders });
  return { success: true, message: "Other sessions terminated" };
}

export async function checkEmailExists(email: string) {
  const user = await prisma.user.findUnique({
    where: { email },
    include: { accounts: true }
  });

  if (!user) {
    return { exists: false };
  }

  const hasPassword = user.accounts.some(acc => acc.providerId === "credential" && acc.password);
  
  return { 
    exists: true, 
    hasPassword,
    name: user.name
  };
}

export async function setPasswordForUser(email: string, password: string) {
  const user = await prisma.user.findUnique({
    where: { email },
    include: { accounts: true }
  });

  if (!user) {
    throw new Error("User not found");
  }

  // Hash password using the same scrypt algorithm and format as better-auth
  const config = { N: 16384, r: 16, p: 1, dkLen: 64 };
  const salt = crypto.randomBytes(16).toString("hex");
  const key = crypto.scryptSync(password.normalize("NFKC"), salt, config.dkLen, {
      N: config.N,
      r: config.r,
      p: config.p,
      maxmem: 128 * config.N * config.r * 2
  });
  const hashedPassword = `${salt}:${key.toString("hex")}`;

  const existingAccount = user.accounts.find(acc => acc.providerId === "credential");

  if (existingAccount) {
    await prisma.account.update({
      where: { id: existingAccount.id },
      data: { password: hashedPassword }
    });
  } else {
    // accountId for better-auth credential provider is the email
    await prisma.account.create({
      data: {
        id: Math.random().toString(36).slice(2),
        userId: user.id,
        providerId: "credential",
        accountId: email,
        password: hashedPassword,
      }
    });
  }

  return { success: true };
}
