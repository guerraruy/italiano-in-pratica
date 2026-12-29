import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep the project's development rules under explicit owner control.
  agentRules: false,
  outputFileTracingIncludes: { "/": ["./content/teoria/**/*.md"], "/api/teoria/progressi": ["./content/teoria/**/*.md"], "/proxy": ["./content/teoria/**/*.md"], "/teoria": ["./content/teoria/**/*.md"], "/teoria/*": ["./content/teoria/**/*.md"], "/catalogo/*/*": ["./content/teoria/**/*.md"] },
  // Verification URLs contain a one-time credential; omit them from dev access logs.
  logging: { incomingRequests: { ignore: [/^\/auth\/(?:conferma|recupera)(?:[/?]|$)/, /[?&]token_hash=/i] } },
  // Resolve the legacy alias before the account shell can stream a response.
  async redirects() {
    return [{ source: "/catalogo", destination: "/esercizi", permanent: true }];
  },
};

export default nextConfig;
