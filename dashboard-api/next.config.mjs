/** @type {import('next').NextConfig} */
const nextConfig = {
  // API only: no UI, no image optimization, no "X-Powered-By" header
  poweredByHeader: false,
  serverExternalPackages: ["pg", "bcryptjs"],
};

export default nextConfig;
