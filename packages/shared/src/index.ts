export * from "./admin";
export * from "./auth";
export * from "./categories";
export * from "./collections";
export * from "./dashboard";
export * from "./errors";
export * from "./gcode";
export * from "./health";
export * from "./licenses";
export * from "./limits";
export * from "./photos";
export * from "./projects";
export * from "./tags";
export * from "./threemf";
export * from "./trash";

/**
 * Required on every API request that changes something. A page on another
 * site, or another port of the same host, can't add it, since the server
 * allows no cross-origin requests.
 */
export const CLIENT_HEADER = "X-Print-Archive";
