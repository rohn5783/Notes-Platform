import "fastify";

declare module "fastify" {
  interface FastifyRequest {
    requestId: string;
    startTime?: bigint;
    userId: string | null;
    userRole: "buyer" | "seller" | null;
    emailVerified: boolean;
    user: {
      id: string;
      email: string;
      role: "buyer" | "seller";
      username?: string;
      displayName?: string;
    } | null;
    rawBody?: Buffer;
  }
}
