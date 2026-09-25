import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  logging: {
    // `next dev` logs every server action call with its arguments
    // (node_modules/next/dist/docs/01-app/03-api-reference/05-config/
    // 01-next-config-js/logging.md). The sign-in and sign-up actions take the
    // password as an argument, so it would land in the terminal in plain text.
    serverFunctions: false,
  },
  experimental: {
    serverActions: {
      // The editor's autosave sends the whole document to a server action.
      // The backend accepts content up to 1 MiB of JSON in a body of up to
      // 2 MiB (DocumentValidationRule.CONTENT_MAX_BYTES, ADR-0007); Next's
      // default of 1 MB for an action's body would refuse a large document
      // before the backend saw it.
      bodySizeLimit: "2mb",
    },
  },
};

export default nextConfig;
