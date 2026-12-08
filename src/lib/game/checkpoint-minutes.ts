import { z } from "zod";

export const checkpointMinutes = z.number().int().min(0).max(1440);
