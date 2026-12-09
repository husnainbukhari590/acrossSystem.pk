import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Cloudinary delivery is handled by next-cloudinary's loader (f_auto, q_auto),
  // so no `images.remotePatterns` entry is required for <CldImage>.
};

export default nextConfig;
