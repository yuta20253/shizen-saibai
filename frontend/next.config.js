const path = require('path');

/** @type {import('next').NextConfig} */
const nextConfig = {
  // 診断画像は期限付きの URL で API から配信する。Workers では画像の最適化に別料金がかかるため使わない
  images: { unoptimized: true },
  webpack(config) {
    config.resolve.alias['@'] = path.resolve(__dirname);
    config.resolve.alias['@components'] = path.resolve(__dirname, 'components');
    config.resolve.alias['@features'] = path.resolve(__dirname, 'features');
    config.resolve.alias['@context'] = path.resolve(__dirname, 'context');
    return config;
  },
};

module.exports = nextConfig;
