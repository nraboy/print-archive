import { QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router";
import { AppShell } from "@/components/app-shell";
import {
  RequireAdmin,
  RequireAuth,
  RequireGuest,
} from "@/components/route-guards";
import { ThemeProvider } from "@/components/theme-provider";
import { queryClient } from "@/lib/query-client";
import { AboutPage } from "@/pages/about-page";
import { AccountPage } from "@/pages/account-page";
import { AdminTrashPage } from "@/pages/admin-trash-page";
import { AdminCategoriesPage } from "@/pages/admin-categories-page";
import { AdminTagsPage } from "@/pages/admin-tags-page";
import { AdminUsersPage } from "@/pages/admin-users-page";
import { AdminDashboardPage } from "@/pages/admin-dashboard-page";
import { CollectionPage } from "@/pages/collection-page";
import { CollectionsPage } from "@/pages/collections-page";
import { DashboardPage } from "@/pages/dashboard-page";
import { EditProjectPage } from "@/pages/edit-project-page";
import { HomePage } from "@/pages/home-page";
import { LoginPage } from "@/pages/login-page";
import { NewProjectPage } from "@/pages/new-project-page";
import { NotFoundPage } from "@/pages/not-found-page";
import { ProjectPage } from "@/pages/project-page";
import { RegisterPage } from "@/pages/register-page";
import { TrashPage } from "@/pages/trash-page";

export function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<HomePage />} />
        <Route path="projects/:id" element={<ProjectPage />} />
        <Route path="about" element={<AboutPage />} />
        <Route element={<RequireGuest />}>
          <Route path="login" element={<LoginPage />} />
          <Route path="register" element={<RegisterPage />} />
        </Route>
        <Route element={<RequireAuth />}>
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="account" element={<AccountPage />} />
          <Route path="projects/new" element={<NewProjectPage />} />
          <Route path="projects/:id/edit" element={<EditProjectPage />} />
          <Route path="collections" element={<CollectionsPage />} />
          <Route path="collections/:id" element={<CollectionPage />} />
          <Route path="trash" element={<TrashPage />} />
          <Route element={<RequireAdmin />}>
            <Route path="admin" element={<AdminDashboardPage />} />
            <Route path="admin/users" element={<AdminUsersPage />} />
            <Route path="admin/categories" element={<AdminCategoriesPage />} />
            <Route path="admin/tags" element={<AdminTagsPage />} />
            <Route path="admin/trash" element={<AdminTrashPage />} />
          </Route>
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
