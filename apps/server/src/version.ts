// The root package.json is the only place the version is set.
import pkg from "../../../package.json" with { type: "json" };

export const APP_VERSION: string = pkg.version;
