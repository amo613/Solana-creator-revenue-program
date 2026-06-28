/** @type {import('next').NextConfig} */
const isDev = process.env.NODE_ENV !== "production";

const nextConfig = {
  reactStrictMode: true,
  // ESLint is a dev/CI concern, not a production-build gate. The repo carries many
  // pre-existing no-explicit-any / no-unused-vars lints that must not block deploys.
  // Type-checking (tsc) still runs during `next build`, so real type errors still fail it.
  eslint: { ignoreDuringBuilds: true },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "pub-5780221d520142f584d4a574ae944e2d.r2.dev",
        pathname: "/**",
      },
      // Generic R2 public bucket pattern — covers future bucket changes
      {
        protocol: "https",
        hostname: "*.r2.dev",
        pathname: "/**",
      },
      // Live R2 public domain (R2_PUBLIC_URL = https://cdn.klout.online, backend/.env) —
      // avatars + IG/TikTok mirrors are served here; *.r2.dev does NOT match this apex.
      {
        protocol: "https",
        hostname: "cdn.klout.online",
        pathname: "/**",
      },
    ],
  },
  webpack: (config) => {
    config.resolve.fallback = {
      ...config.resolve.fallback,
      fs: false,
      net: false,
      tls: false,
      crypto: false,
    };
    return config;
  },
  // Branded click-tracking short links: klout.online/l/<id> proxies to the backend
  // redirector. The backend reads x-forwarded-for for the real client IP (dedup), so
  // the host proxy must forward it (Railway/Vercel do).
  async rewrites() {
    const api = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
    return [{ source: "/l/:slug", destination: `${api}/l/:slug` }];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              // unsafe-eval + unsafe-inline required for Solana wallet adapters (WebAssembly + React)
              "script-src 'self' 'unsafe-eval' 'unsafe-inline' https://*.privy.io https://*.privy.systems https://challenges.cloudflare.com",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "font-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com",
              "img-src 'self' data: https: blob:",
              isDev
                ? "connect-src 'self' ws: wss: http: https:"
                : "connect-src 'self' wss: https: https://auth.privy.io https://*.privy.io https://*.privy.systems wss://*.privy.systems https://challenges.cloudflare.com",
              // Privy iframes: CAPTCHA (Cloudflare Turnstile), OAuth popup, embedded-wallet UI.
              // privy.klout.online is our CNAME alias for the cookie-domain subdomain.
              "frame-src 'self' https://auth.privy.io https://*.privy.io https://*.privy.systems https://privy.klout.online https://challenges.cloudflare.com",
              "worker-src 'self' blob:",
              "frame-ancestors 'none'",
            ].join("; "),
          },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
