import { PrismaClient, Prisma } from "@prisma/client";

// NeonDB (serverless) drops idle connections; the first query after an idle gap fails with a
// connection-closed error BEFORE it runs — safe to retry once. Guard tightly to connection
// errors so a half-applied write is never re-executed.
function isConnectionClosed(e: unknown): boolean {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P1017") return true;
  if (e instanceof Prisma.PrismaClientInitializationError) return true;
  const msg = e instanceof Error ? e.message : String(e);
  return /kind:\s*Closed|connection closed|terminating connection|ECONNRESET/i.test(msg);
}

const base = new PrismaClient({
  log:
    process.env.NODE_ENV === "development"
      ? ["warn", "error"]
      : ["error"],
});

const prisma = base.$extends({
  query: {
    async $allOperations({ args, query }) {
      try {
        return await query(args);
      } catch (e) {
        if (!isConnectionClosed(e)) throw e;
        await base.$connect(); // re-establish the dropped connection
        return await query(args); // one transparent retry
      }
    },
  },
});

export default prisma;
