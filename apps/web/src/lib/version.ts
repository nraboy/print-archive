// The root package.json is the only place the version is set. The named
// import keeps the rest of that file out of the bundle.
import { version } from "../../../../package.json";

export const APP_VERSION: string = version;
