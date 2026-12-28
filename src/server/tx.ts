import type { db } from "@/db";

export type Database = typeof db;
type TransactionCallback = Parameters<Database["transaction"]>[0];
export type Transaction = Parameters<TransactionCallback>[0];

/** Either the root database client or an open transaction. */
export type DbClient = Database | Transaction;
