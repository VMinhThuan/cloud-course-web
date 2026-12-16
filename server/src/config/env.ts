import 'dotenv/config';
const production = process.env.NODE_ENV === 'production';
export const env = { port: Number(process.env.PORT || 5000), clientUrl: process.env.CLIENT_URL || process.env.CLIENT_ORIGIN || 'http://localhost:5173', clientOrigin: process.env.CLIENT_ORIGIN || process.env.CLIENT_URL || 'http://localhost:5173', mongodbUri: process.env.MONGODB_URI || '', accessSecret: process.env.JWT_ACCESS_SECRET || '', refreshSecret: process.env.JWT_REFRESH_SECRET || '', cookieSecure: process.env.COOKIE_SECURE === 'true' || production, isProduction: production };
