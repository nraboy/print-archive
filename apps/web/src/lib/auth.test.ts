import { QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { memberUser } from "@/test/fetch-mock";
import { handleSessionExpired, meQueryKey } from "./auth";

it("drops the user and everything cached for them when a session ends", () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData(meQueryKey, memberUser);
  queryClient.setQueryData(["collections"], ["Private list"]);

  handleSessionExpired(queryClient)();

  expect(queryClient.getQueryData(meQueryKey)).toBeNull();
  expect(queryClient.getQueryData(["collections"])).toBeUndefined();
});

it("leaves a visitor's cache alone", () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData(meQueryKey, null);
  queryClient.setQueryData(["projects"], ["Desk Organizer"]);

  handleSessionExpired(queryClient)();

  expect(queryClient.getQueryData(["projects"])).toEqual(["Desk Organizer"]);
});
