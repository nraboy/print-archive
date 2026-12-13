import { z } from "zod";

// Zod probes `new Function` to speed up parsing, which the Content Security
// Policy reports as a violation.
z.config({ jitless: true });
