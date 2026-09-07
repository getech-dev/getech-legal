import type { NextConfig } from "next";
import path from "node:path";

// React's dev build needs eval() for debugging features like callstack reconstruction.
// It never uses eval() in production, so this stays out of the production CSP.
const devEval = process.env.NODE_ENV === "production" ? "" : " 'unsafe-eval'";

const nextConfig: NextConfig = {
  transpilePackages: ["@getech/database", "@getech/research"],
  serverExternalPackages: ["pdf-parse"],
  // pdf-parse dynamically imports this sibling; static tracing misses it.
  outputFileTracingIncludes: {
    "/api/research/run": [
      "../../node_modules/pdf-parse/dist/pdf-parse/cjs/pdf.worker.mjs",
      "./node_modules/pdf-parse/dist/pdf-parse/cjs/pdf.worker.mjs",
    ],
  },
  output: "standalone",
  turbopack: { root: path.resolve(__dirname, "../..") },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "Content-Security-Policy", value: `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'${devEval}; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'` }
        ]
      },
      { source: "/api/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
      { source: "/login", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
      { source: "/invite/:path*", headers: [{ key: "Cache-Control", value: "private, no-store" }, { key: "Referrer-Policy", value: "no-referrer" }] },
      { source: "/workspace", headers: [{ key: "Cache-Control", value: "private, no-store" }] },
      { source: "/research", headers: [{ key: "Cache-Control", value: "private, no-store" }] }
    ];
  }
};

export default nextConfig;
