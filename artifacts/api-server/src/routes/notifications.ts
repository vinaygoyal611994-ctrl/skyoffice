import { Router, type IRouter, type Request, type Response } from "express";
import { db, inAppNotificationsTable } from "@workspace/db";
import { and, desc, eq } from "drizzle-orm";
import { requireRole } from "../middlewares/authMiddleware";

const router: IRouter = Router();

// GET /notifications — last 50 notifications for the logged-in user
router.get(
  "/notifications",
  requireRole("customer", "office"),
  async (req: Request, res: Response): Promise<void> => {
    const userId = req.session.user!.id;
    const notifications = await db
      .select()
      .from(inAppNotificationsTable)
      .where(eq(inAppNotificationsTable.userId, userId))
      .orderBy(desc(inAppNotificationsTable.createdAt))
      .limit(50);

    const unreadCount = notifications.filter((n) => !n.isRead).length;
    res.json({ notifications, unreadCount });
  },
);

// PATCH /notifications/read-all — mark all as read
router.patch(
  "/notifications/read-all",
  requireRole("customer", "office"),
  async (req: Request, res: Response): Promise<void> => {
    const userId = req.session.user!.id;
    await db
      .update(inAppNotificationsTable)
      .set({ isRead: true })
      .where(
        and(
          eq(inAppNotificationsTable.userId, userId),
          eq(inAppNotificationsTable.isRead, false),
        ),
      );
    res.json({ ok: true });
  },
);

export default router;
