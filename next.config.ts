import type { NextConfig } from "next";

/** Unique per Vercel deployment; exposed to the client for stale-tab detection. */
const buildId =
  process.env.VERCEL_DEPLOYMENT_ID ??
  process.env.VERCEL_GIT_COMMIT_SHA ??
  "local";

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_BUILD_ID: buildId,
  },
  async headers() {
    return [
      {
        source: '/layer/embed',
        headers: [{ key: 'Content-Security-Policy', value: 'frame-ancestors *' }],
      },
    ]
  },
  async redirects() {
    return [
      {
        source: '/exploration/:sessionId/summary',
        destination: '/exploration/:sessionId',
        permanent: false,
      },
    ]
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '25mb',
    },
  },
  serverExternalPackages: [
    'pdf-parse',
    'mammoth',
    'officeparser',
    'pdfjs-dist',
    '@napi-rs/canvas',
    '@modelcontextprotocol/sdk',
  ],
  outputFileTracingIncludes: {
    '/api/extract-expression-sample': [
      './node_modules/@napi-rs/canvas/**/*',
      './node_modules/pdfjs-dist/build/pdf.worker.min.mjs',
      './node_modules/pdfjs-dist/standard_fonts/**/*',
    ],
    '/api/extract-writing-sample': [
      './node_modules/@napi-rs/canvas/**/*',
      './node_modules/pdfjs-dist/build/pdf.worker.min.mjs',
      './node_modules/pdfjs-dist/standard_fonts/**/*',
    ],
  },
};

export default nextConfig;
