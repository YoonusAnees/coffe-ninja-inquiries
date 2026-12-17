import { db } from "../config/db/db.mjs";

export const withTransaction = (callback) => db.transaction(callback);
