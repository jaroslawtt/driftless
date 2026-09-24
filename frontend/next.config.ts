import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  logging: {
    // `next dev` logs every server action call with its arguments
    // (node_modules/next/dist/docs/01-app/03-api-reference/05-config/
    // 01-next-config-js/logging.md). The sign-in and sign-up actions take the
    // password as an argument, so it would land in the terminal in plain text.
    serverFunctions: false,
  },
};

export default nextConfig;
