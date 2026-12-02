import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // V3: no floating dev badge during the live demo (errors are still shown).
  devIndicators: false,
  poweredByHeader: false,
  // Keep the Node-only SDKs on the server.
  serverExternalPackages: ["@modelcontextprotocol/sdk"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" }, // V3: the presenter view frames the app's own pages; other sites still cannot
          // Camera + microphone are used by the patient call screen on this origin only.
          // The Tavus avatar (Agent 3) runs in a Daily iframe on tavus.daily.co and needs camera + microphone.
          { key: "Permissions-Policy", value: 'camera=(self "https://tavus.daily.co"), microphone=(self "https://tavus.daily.co"), autoplay=(self "https://tavus.daily.co"), display-capture=(), geolocation=()' },
        ],
      },
    ];
  },
};

export default nextConfig;
