import { FastifyReply } from "fastify";

const IS_PRODUCTION = process.env.NODE_ENV === "production";
const COOKIE_DOMAIN = IS_PRODUCTION ? process.env.COOKIE_DOMAIN : undefined;

const AUTH_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: IS_PRODUCTION,
  sameSite: IS_PRODUCTION ? ("strict" as const) : ("lax" as const),
  path: "/",
  domain: COOKIE_DOMAIN,
  maxAge: 7 * 24 * 60 * 60, // 7 days
};

const CSRF_COOKIE_OPTIONS = {
  httpOnly: false, // JS-readable so frontend can read and send in header
  secure: IS_PRODUCTION,
  sameSite: IS_PRODUCTION ? ("strict" as const) : ("lax" as const),
  path: "/",
  domain: COOKIE_DOMAIN,
  maxAge: 7 * 24 * 60 * 60,
};

export function setAuthCookie(reply: FastifyReply, token: string) {
  reply.setCookie("access_token", token, AUTH_COOKIE_OPTIONS);
}

export function setCSRFCookie(reply: FastifyReply, token: string) {
  reply.setCookie("csrf_token", token, CSRF_COOKIE_OPTIONS);
}

export function clearAuthCookies(reply: FastifyReply) {
  reply.clearCookie("access_token", { path: "/", domain: COOKIE_DOMAIN });
  reply.clearCookie("csrf_token", { path: "/", domain: COOKIE_DOMAIN });
}

export { AUTH_COOKIE_OPTIONS, CSRF_COOKIE_OPTIONS };
