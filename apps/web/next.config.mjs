// Same-origin API proxy: when NEXT_PUBLIC_API_URL is empty the browser calls /v1/* and /ready on the
// web origin (e.g. behind a tunnel) and Next forwards them to the internal API. Paths are kept as-is so
// the API's cookie paths (/ and /v1/auth) still match. Only the public API surface is proxied.
const vercelServices = process.env.VERCEL === "1";
const upstream = process.env.API_INTERNAL_URL ?? "http://api:4009";
export default {
  output: "standalone",
  poweredByHeader: false,
  // The Vercel service router owns public API ingress; use the deployment origin.
  ...(vercelServices ? { env: { NEXT_PUBLIC_API_URL: "" } } : {}),
  async rewrites() {
    if (vercelServices) return [];
    return [
      { source: "/v1/:path*", destination: `${upstream}/v1/:path*` },
      { source: "/ready", destination: `${upstream}/ready` },
      { source: "/health", destination: `${upstream}/health` },
    ];
  },
};
