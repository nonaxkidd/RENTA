import mongoose from "mongoose";

function isTransactionUnsupported(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return /replica set|Transaction numbers|retryable writes/i.test(message);
}

export async function runWithTransaction<T>(
  work: (session: mongoose.ClientSession | undefined) => Promise<T>
): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    try {
      await session.withTransaction(async () => {
        result = await work(session);
      });
      return result;
    } catch (error) {
      if (!isTransactionUnsupported(error)) throw error;
      return work(undefined);
    }
  } finally {
    await session.endSession();
  }
}