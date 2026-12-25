/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  distDir: process.env.NEXT_PUBLIC_V31_EXAMPLE === '1' ? '.next-example' : '.next',
};

export default nextConfig;
