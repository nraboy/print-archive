import { QueryClient } from "@tanstack/react-query";
import { setSessionExpiredHandler } from "./api";
import { handleSessionExpired } from "./auth";

// In its own module so hot reloading a component doesn't replace the client:
// mounted queries stay bound to the old one and stop updating (e.g. log out
// appears to do nothing until the page is refreshed).
export const queryClient = new QueryClient();
setSessionExpiredHandler(handleSessionExpired(queryClient));
