import { z } from "zod";

export { paginationSchema } from "../pagination.mjs";

export const uuidSchema = z.string().uuid();
