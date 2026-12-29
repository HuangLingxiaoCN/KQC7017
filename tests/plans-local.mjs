// Compatibility export for the authenticated, isolated preview.
import { serveLocal } from "../scripts/local.mjs";
export const previewPlans = (pool) => serveLocal(pool, true);
