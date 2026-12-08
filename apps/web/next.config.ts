import type { NextConfig } from "next";

// Static export: the whole frontend is plain files on Cloudflare Pages; data comes from the Express API.
const config: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  trailingSlash: true,
};

export default config;

import('@opennextjs/cloudflare').then(m => m.initOpenNextCloudflareForDev());
