import mongoose from 'mongoose';
import { env } from './env.js';
type MongoCache = { connection: typeof mongoose | null; promise: Promise<typeof mongoose> | null };
const globalMongo = globalThis as typeof globalThis & { __lumiclassMongo?: MongoCache };
const cache: MongoCache = globalMongo.__lumiclassMongo || { connection: null, promise: null };
globalMongo.__lumiclassMongo = cache;
export async function connectMongo() {
  if (!env.mongodbUri) throw Object.assign(new Error('MONGODB_URI is not configured'), { statusCode: 503 });
  if (cache.connection && cache.connection.connection.readyState === 1) return cache.connection;
  if (!cache.promise) cache.promise = mongoose.connect(env.mongodbUri, { maxPoolSize: 10, minPoolSize: 0, serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000, maxIdleTimeMS: 45000 }).then((connection) => { cache.connection = connection; return connection; }).catch((error) => { cache.promise = null; throw error; });
  return cache.promise;
}
