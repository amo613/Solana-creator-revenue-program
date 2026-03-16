import { FastifyReply } from "fastify";

const IS_PRODUCTION = process.env.NODE_ENV === "production";
const COOKIE_DOMAIN = IS_PRODUCTION ? process.env.COOKIE_DOMAIN : undefined;
// Cross-origin (frontend on different domain than backend) requires SameSite=None so browser sends cookies
const SAME_SITE = IS_PRODUCTION ? ("none" as const) : ("lax" as const);

const AUTH_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: IS_PRODUCTION,
  sameSite: SAME_SITE,
  path: "/",
  domain: COOKIE_DOMAIN,
  maxAge: 7 * 24 * 60 * 60, // 7 days
};

const CSRF_COOKIE_OPTIONS = {
  httpOnly: false, // JS-readable so frontend can read and send in header
  secure: IS_PRODUCTION,
  sameSite: SAME_SITE,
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
  reply.clearCookie("access_token", { path: "/", domain: COOKIE_DOMAIN, secure: IS_PRODUCTION, sameSite: SAME_SITE });
  reply.clearCookie("csrf_token", { path: "/", domain: COOKIE_DOMAIN, secure: IS_PRODUCTION, sameSite: SAME_SITE });
}

export { AUTH_COOKIE_OPTIONS, CSRF_COOKIE_OPTIONS };
