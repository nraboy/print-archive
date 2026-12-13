import { Router } from "express";
import {
  createUserRequestSchema,
  deleteUserProjectsSchema,
  resetPasswordRequestSchema,
  type AuthUserResponse,
  type UsersListResponse,
} from "@print-archive/shared";
import { authOf, requireAdmin } from "../auth/middleware";
import { revokeAllSessions, revokeUserSessions } from "../auth/sessions";
import type { Database } from "../db";
import type { FileStorage } from "../files/storage";
import { HttpError } from "../middleware/error-handler";
import { deleteProject } from "../services/projects";
import {
  createUser,
  requireUser,
  setPassword,
  toUserDto,
} from "../services/users";

export function adminUsersRouter(db: Database, storage: FileStorage): Router {
  const router = Router();
  router.use(requireAdmin);

  router.get("/", async (_req, res) => {
    const [users, trashed] = await Promise.all([
      db.user.findMany({
        orderBy: { createdAt: "asc" },
        include: { _count: { select: { projects: true } } },
      }),
      db.project.groupBy({
        by: ["ownerId"],
        where: { trashedAt: { not: null } },
        _count: { _all: true },
      }),
    ]);
    const trashedByOwner = new Map(
      trashed.map((row) => [row.ownerId, row._count._all]),
    );
    const body: UsersListResponse = {
      users: users.map((user) => ({
        ...toUserDto(user),
        projectCount: user._count.projects,
        trashedProjectCount: trashedByOwner.get(user.id) ?? 0,
      })),
    };
    res.json(body);
  });

  router.post("/", async (req, res) => {
    const input = createUserRequestSchema.parse(req.body);
    const user = await createUser(db, input, { allowFirstAdmin: false });
    const body: AuthUserResponse = { user: toUserDto(user) };
    res.status(201).json(body);
  });

  router.post("/sessions/revoke-all", async (req, res) => {
    await revokeAllSessions(db, { exceptSessionId: authOf(req).sessionId });
    res.status(204).end();
  });

  router.post("/:id/password", async (req, res) => {
    const input = resetPasswordRequestSchema.parse(req.body);
    const user = await requireUser(db, req.params.id);
    await setPassword(db, user.id, input.newPassword);
    // The user must log in again with the new password everywhere.
    await revokeUserSessions(db, user.id);
    res.status(204).end();
  });

  /**
   * `?projects=absorb` moves the user's projects to the admin;
   * `?projects=delete` deletes them. Required when the user has projects.
   * Sessions and collections are removed by the cascade.
   */
  router.delete("/:id", async (req, res) => {
    const admin = authOf(req);
    const user = await requireUser(db, req.params.id);
    if (user.id === admin.userId || user.role === "ADMIN") {
      throw new HttpError(400, "The admin account can't be deleted");
    }

    const projects = await db.project.findMany({
      where: { ownerId: user.id },
      select: { id: true },
    });
    if (projects.length > 0) {
      const choice = deleteUserProjectsSchema.safeParse(req.query.projects);
      if (!choice.success) {
        throw new HttpError(
          400,
          "Choose whether to absorb or delete this user's projects",
        );
      }
      if (choice.data === "absorb") {
        await db.project.updateMany({
          where: { ownerId: user.id },
          data: { ownerId: admin.userId },
        });
      } else {
        for (const { id } of projects) await deleteProject(db, storage, id);
      }
    }

    await db.user.delete({ where: { id: user.id } });
    res.status(204).end();
  });

  return router;
}
