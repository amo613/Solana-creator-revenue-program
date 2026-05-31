/** @type {import('next').NextConfig} */
const isDev = process.env.NODE_ENV !== "production";

const nextConfig = {
  reactStrictMode: true,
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
