import mongoose from 'mongoose';

// Serverless functions can be reused between requests, so keep one connection
// and reuse it instead of connecting on every request.
let pending = null;

export async function connect() {
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  if (!pending) {
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error('MONGODB_URI is not set. Copy .env.example to .env and add your Atlas connection string.');
    pending = mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 }).catch(err => {
      pending = null;
      throw err;
    });
  }
  await pending;
  return mongoose.connection;
}
