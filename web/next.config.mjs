import { fileURLToPath } from "node:url"

// Only used by "npm run dev", where scripts/dev.ts stands in for AWS
const devApi = process.env.DEV_API_URL

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Plain files that S3 can serve, with no server to run
  output: devApi ? undefined : "export",
  // Writes admin/index.html instead of admin.html. infra/lib/site-stack.ts relies on this.
  trailingSlash: true,
  images: { unoptimized: true },
  devIndicators: false,
  // Both stop "next dev" from adding its own files to the repository
  agentRules: false,
  experimental: { agentUpgrade: false },
  transpilePackages: ["@refinery/shared"],
  outputFileTracingRoot: fileURLToPath(new URL("..", import.meta.url)),
  ...(devApi && {
    skipTrailingSlashRedirect: true,
    rewrites: async () => ({
      beforeFiles: ["/api/:path*", "/photos/:path*", "/dev/:path*", "/config.json"].map((source) => ({
        source,
        destination: `${devApi}${source}`,
      })),
    }),
  }),
}

export default nextConfig
