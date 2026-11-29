import type { FastifyReply, FastifyRequest } from "fastify";

export type ApiRequest = Omit<FastifyRequest, "params" | "query" | "body"> & {
  params: Record<string, string>;
  query: Record<string, string>;
  body: any;
  userId: string;
  userRole: "buyer" | "seller";
  emailVerified: boolean;
  user?: {
    id: string;
    email: string;
    role: "buyer" | "seller";
    username?: string;
    displayName?: string;
  };
  rawBody?: Buffer;
};

export type ApiReply = FastifyReply;

export function getHeader(request: ApiRequest, name: string): string | undefined {
  const value = request.headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}
