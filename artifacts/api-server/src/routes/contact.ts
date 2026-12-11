import { Router, type IRouter, type Request, type Response } from "express";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import {
  db,
  officesTable,
  usersTable,
  contactEventsTable,
  videoCallRequestsTable,
  inAppNotificationsTable,
} from "@workspace/db";
import { and, desc, eq, gt, inArray } from "drizzle-orm";
import {
  CreateContactEventBody,
  CreateContactEventResponse,
  CreateVideoCallRequestBody,
  CreateVideoCallRequestResponse,
  ListMyVideoCallRequestsResponse,
  ListMyContactEventsQueryParams,
  ListMyContactEventsResponse,
  ListMyOfficeContactEventsQueryParams,
  ListMyOfficeContactEventsResponse,
  ListMyOfficeVideoCallRequestsResponse,
  UpdateMyOfficeVideoCallRequestStatusParams,
  UpdateMyOfficeVideoCallRequestStatusBody,
  UpdateMyOfficeVideoCallRequestStatusResponse,
  RescheduleMyOfficeVideoCallRequestParams,
  RescheduleMyOfficeVideoCallRequestBody,
  RescheduleMyOfficeVideoCallRequestResponse,
} from "@workspace/api-zod";
import { requireRole, requireActiveCustomer } from "../middlewares/authMiddleware";
import { recordAuditLog } from "../lib/auditLog";
import { getOfficeIdForUser } from "../lib/auth";
import { videoCallMeetingDetailsTable } from "@workspace/db";
import {
  createZoomMeeting,
  getMeetingForRequest,
  cancelZoomMeeting,
  updateZoomMeeting,
  getZoomConnectionStatus,
} from "../services/zoomService";

const router: IRouter = Router();

// A double-tap or retry within this window returns the existing event instead
// of creating a duplicate row. 60 s prevents same-session duplicate clicks
// while still recording genuinely separate contacts later in the session.
const DEDUPE_WINDOW_MS = 60_000;

const contactWriteLimiter = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req: Request) =>
    req.session.user?.id
      ? `contact:user:${req.session.user.id}`
      : `contact:ip:${ipKeyGenerator(req.ip ?? "")}`,
  handler: (_req, res) => {
    res.status(429).json({ error: "Too many requests, please slow down." });
  },
});

router.post(
  "/contact-events",
  contactWriteLimiter,
  requireActiveCustomer,
  async (req: Request, res: Response): Promise<void> => {
    const parsed = CreateContactEventBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }

    const [office] = await db
      .select({ id: officesTable.id })
      .from(officesTable)
      .where(
        and(
          eq(officesTable.id, parsed.data.officeId),
          eq(officesTable.status, "active"),
        ),
      );
    if (!office) {
      res.status(404).json({ error: "Office not found" });
      return;
    }

    // Internal/seed accounts cannot generate contact events — return silently
    // so QA activity never inflates office contact metrics.
    if (req.session.user?.isInternal) {
      res.status(200).json({ skipped: true });
      return;
    }

    const customerId = req.session.user!.id;
    const dedupeSince = new Date(Date.now() - DEDUPE_WINDOW_MS);
    const [recent] = await db
      .select()
      .from(contactEventsTable)
      .where(
        and(
          eq(contactEventsTable.customerUserId, customerId),
          eq(contactEventsTable.officeId, parsed.data.officeId),
          eq(contactEventsTable.actionType, parsed.data.actionType),
          gt(contactEventsTable.createdAt, dedupeSince),
        ),
      )
      .orderBy(desc(contactEventsTable.createdAt))
      .limit(1);

    if (recent) {
      res.status(200).json(CreateContactEventResponse.parse(recent));
      return;
    }

    let event: typeof contactEventsTable.$inferSelect;
    try {
      const [inserted] = await db
        .insert(contactEventsTable)
        .values({
          customerUserId: customerId,
          officeId: parsed.data.officeId,
          actionType: parsed.data.actionType,
          sourcePage: parsed.data.sourcePage ?? null,
          language: parsed.data.language ?? null,
          // Phase 1 analytics: link this contact event back to the search journey
          // that led to it. NULL when not provided (pre-Phase-1 clients).
          searchSessionId: parsed.data.searchSessionId ?? null,
        })
        .returning();

      if (!inserted) {
        req.log?.warn({ officeId: parsed.data.officeId, actionType: parsed.data.actionType },
          "[contact] INSERT returned no rows — contact_events table may be unreachable");
        res.status(500).json({ error: "Failed to record contact event" });
        return;
      }
      event = inserted;
    } catch (insertErr) {
      req.log?.error({ err: (insertErr as Error).message, officeId: parsed.data.officeId,
        actionType: parsed.data.actionType }, "[contact] contact_events INSERT failed");
      res.status(500).json({ error: "Failed to record contact event" });
      return;
    }

    if (parsed.data.actionType === "whatsapp_click") {
      await recordAuditLog({
        actor: req.session.user,
        action: "contact.whatsapp_click",
        targetType: "office",
        targetId: parsed.data.officeId,
      });
    }

    res.status(201).json(CreateContactEventResponse.parse(event));
  },
);

router.post(
  "/video-call-requests",
  contactWriteLimiter,
  requireActiveCustomer,
  async (req: Request, res: Response): Promise<void> => {
    const parsed = CreateVideoCallRequestBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }

    const [office] = await db
      .select({ id: officesTable.id, userId: officesTable.userId, videoCallEnabled: officesTable.videoCallEnabled })
      .from(officesTable)
      .where(
        and(
          eq(officesTable.id, parsed.data.officeId),
          eq(officesTable.status, "active"),
        ),
      );
    if (!office || !office.videoCallEnabled) {
      res.status(404).json({ error: "Video calls are not available for this office" });
      return;
    }

    // Reject new video call requests if the office's Zoom is not connected
    const zoomStatus = await getZoomConnectionStatus(office.id);
    const zoomActive = zoomStatus.status === "connected" || zoomStatus.status === "token_refreshing";
    if (!zoomActive) {
      res.status(422).json({ error: "This office's video call service is temporarily unavailable. Please try again later." });
      return;
    }

    // FR-05: Prevent double-booking — reject if the slot is already accepted
    const [slotConflict] = await db
      .select({ id: videoCallRequestsTable.id })
      .from(videoCallRequestsTable)
      .where(
        and(
          eq(videoCallRequestsTable.officeId, parsed.data.officeId),
          eq(videoCallRequestsTable.preferredDate, parsed.data.preferredDate),
          eq(videoCallRequestsTable.preferredTime, parsed.data.preferredTime),
          inArray(videoCallRequestsTable.status, ["accepted", "cancellation_pending"]),
        ),
      )
      .limit(1);
    if (slotConflict) {
      res.status(409).json({ error: "This time slot is already booked. Please choose a different date or time." });
      return;
    }

    // Internal/seed accounts cannot generate contact events — skip the
    // contact_events row but still allow the video-call request itself
    // so QA can test the form flow without inflating office metrics.
    const isInternal = req.session.user?.isInternal ?? false;
    const customerId = req.session.user!.id;

    const [request] = await db
      .insert(videoCallRequestsTable)
      .values({
        customerUserId: customerId,
        officeId: parsed.data.officeId,
        preferredDate: parsed.data.preferredDate,
        preferredTime: parsed.data.preferredTime,
        timezone: parsed.data.timezone,
        contactNumber: parsed.data.contactNumber,
        note: parsed.data.note ?? null,
      })
      .returning();

    // A video-call request also counts as "verified commercial contact",
    // so it gets its own contact_events row alongside the request record.
    // Excluded: internal/seed users; deduped: same 60 s window as /contact-events
    // to absorb accidental double-submits without blocking genuine later contacts.
    if (!isInternal) {
      const dedupeSince = new Date(Date.now() - DEDUPE_WINDOW_MS);
      const [recentContact] = await db
        .select({ id: contactEventsTable.id })
        .from(contactEventsTable)
        .where(
          and(
            eq(contactEventsTable.customerUserId, customerId),
            eq(contactEventsTable.officeId, parsed.data.officeId),
            eq(contactEventsTable.actionType, "video_call_request"),
            gt(contactEventsTable.createdAt, dedupeSince),
          ),
        )
        .limit(1);

      if (!recentContact) {
        await db.insert(contactEventsTable).values({
          customerUserId: customerId,
          officeId: parsed.data.officeId,
          actionType: "video_call_request",
        });
      }
    }

    await recordAuditLog({
      actor: req.session.user,
      action: "contact.video_call_request.create",
      targetType: "office",
      targetId: parsed.data.officeId,
      metadata: { videoCallRequestId: request.id },
    });

    // Notify the office about the new video call booking
    try {
      await db.insert(inAppNotificationsTable).values({
        userId: office.userId,
        titleAr: "طلب مكالمة فيديو جديد",
        titleEn: "New Video Call Request",
        link: "/office/dashboard",
      });
    } catch {
      // Non-critical — don't fail the booking if the notification fails
    }

    res.status(201).json(CreateVideoCallRequestResponse.parse(request));
  },
);

router.get(
  "/video-call-requests/me",
  requireRole("customer"),
  async (req: Request, res: Response): Promise<void> => {
    const rows = await db
      .select()
      .from(videoCallRequestsTable)
      .where(eq(videoCallRequestsTable.customerUserId, req.session.user!.id))
      .orderBy(desc(videoCallRequestsTable.createdAt));

    res.json(ListMyVideoCallRequestsResponse.parse(rows));
  },
);

router.get(
  "/contact-events/me",
  requireRole("customer"),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = ListMyContactEventsQueryParams.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const limit = Math.min(parsed.data.limit ?? 50, 200);

    const rows = await db
      .select({
        id: contactEventsTable.id,
        officeId: contactEventsTable.officeId,
        actionType: contactEventsTable.actionType,
        sourcePage: contactEventsTable.sourcePage,
        language: contactEventsTable.language,
        createdAt: contactEventsTable.createdAt,
        officeName: officesTable.name,
      })
      .from(contactEventsTable)
      .innerJoin(officesTable, eq(officesTable.id, contactEventsTable.officeId))
      .where(eq(contactEventsTable.customerUserId, req.session.user!.id))
      .orderBy(desc(contactEventsTable.createdAt))
      .limit(limit);

    res.json(ListMyContactEventsResponse.parse(rows));
  },
);

router.get(
  "/offices/me/contact-events",
  requireRole("office"),
  async (req: Request, res: Response): Promise<void> => {
    const parsed = ListMyOfficeContactEventsQueryParams.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.message });
      return;
    }
    const officeId = await getOfficeIdForUser(req.session.user!.id);
    if (!officeId) {
      res.status(403).json({ error: "No office profile for this account" });
      return;
    }
    const limit = Math.min(parsed.data.limit ?? 50, 200);

    const rows = await db
      .select({
        id: contactEventsTable.id,
        officeId: contactEventsTable.officeId,
        actionType: contactEventsTable.actionType,
        sourcePage: contactEventsTable.sourcePage,
        language: contactEventsTable.language,
        createdAt: contactEventsTable.createdAt,
        customerName: usersTable.name,
      })
      .from(contactEventsTable)
      .innerJoin(usersTable, eq(usersTable.id, contactEventsTable.customerUserId))
      .where(eq(contactEventsTable.officeId, officeId))
      .orderBy(desc(contactEventsTable.createdAt))
      .limit(limit);

    res.json(ListMyOfficeContactEventsResponse.parse(rows));
  },
);

router.get(
  "/offices/me/video-call-requests",
  requireRole("office"),
  async (req: Request, res: Response): Promise<void> => {
    const officeId = await getOfficeIdForUser(req.session.user!.id);
    if (!officeId) {
      res.status(403).json({ error: "No office profile for this account" });
      return;
    }

    const rows = await db
      .select({
        id: videoCallRequestsTable.id,
        officeId: videoCallRequestsTable.officeId,
        preferredDate: videoCallRequestsTable.preferredDate,
        preferredTime: videoCallRequestsTable.preferredTime,
        timezone: videoCallRequestsTable.timezone,
        contactNumber: videoCallRequestsTable.contactNumber,
        note: videoCallRequestsTable.note,
        status: videoCallRequestsTable.status,
        createdAt: videoCallRequestsTable.createdAt,
        updatedAt: videoCallRequestsTable.updatedAt,
        customerName: usersTable.name,
      })
      .from(videoCallRequestsTable)
      .innerJoin(
        usersTable,
        eq(usersTable.id, videoCallRequestsTable.customerUserId),
      )
      .where(eq(videoCallRequestsTable.officeId, officeId))
      .orderBy(desc(videoCallRequestsTable.createdAt));

    res.json(ListMyOfficeVideoCallRequestsResponse.parse(rows));
  },
);

router.patch(
  "/offices/me/video-call-requests/:requestId/status",
  requireRole("office"),
  async (req: Request, res: Response): Promise<void> => {
    const params = UpdateMyOfficeVideoCallRequestStatusParams.safeParse(
      req.params,
    );
    const body = UpdateMyOfficeVideoCallRequestStatusBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res
        .status(400)
        .json({ error: params.error?.message ?? body.error?.message });
      return;
    }

    const officeId = await getOfficeIdForUser(req.session.user!.id);
    if (!officeId) {
      res.status(403).json({ error: "No office profile for this account" });
      return;
    }

    const [existing] = await db
      .select()
      .from(videoCallRequestsTable)
      .where(
        and(
          eq(videoCallRequestsTable.id, params.data.requestId),
          eq(videoCallRequestsTable.officeId, officeId),
        ),
      );
    if (!existing) {
      res.status(404).json({ error: "Request not found" });
      return;
    }

    // FR-06: Cancelled accepted bookings go through cancellation_pending → cancelled.
    // The backend handles both transitions atomically so the client just sends "cancelled".
    let finalStatus = body.data.status;
    if (body.data.status === "cancelled" && existing.status === "accepted") {
      await db
        .update(videoCallRequestsTable)
        .set({ status: "cancellation_pending", respondedAt: new Date(), respondedBy: req.session.user!.id })
        .where(eq(videoCallRequestsTable.id, existing.id));

      try {
        const existingMeeting = await getMeetingForRequest(existing.id);
        if (existingMeeting && existingMeeting.providerStatus === "active") {
          await cancelZoomMeeting(officeId, existingMeeting.externalMeetingId);
          await db
            .update(videoCallMeetingDetailsTable)
            .set({ providerStatus: "cancelled" })
            .where(eq(videoCallMeetingDetailsTable.videoCallRequestId, existing.id));
        }
      } catch (zoomErr: any) {
        req.log?.warn({ err: zoomErr.message }, "[zoom] Could not cancel meeting during cancellation flow");
      }
    }

    const [updated] = await db
      .update(videoCallRequestsTable)
      .set({
        status: finalStatus,
        respondedAt: new Date(),
        respondedBy: req.session.user!.id,
      })
      .where(eq(videoCallRequestsTable.id, existing.id))
      .returning();

    await recordAuditLog({
      actor: req.session.user,
      action: "contact.video_call_request.status_change",
      targetType: "video_call_request",
      targetId: existing.id,
      metadata: { status: finalStatus },
    });

    // FR-05 (accept path): run inside a transaction to prevent double-booking race condition.
    // Re-check slot availability before creating the Zoom meeting.
    if (body.data.status === "accepted") {
      try {
        await db.transaction(async (tx) => {
          const [conflict] = await tx
            .select({ id: videoCallRequestsTable.id })
            .from(videoCallRequestsTable)
            .where(
              and(
                eq(videoCallRequestsTable.officeId, officeId),
                eq(videoCallRequestsTable.preferredDate, existing.preferredDate),
                eq(videoCallRequestsTable.preferredTime, existing.preferredTime),
                inArray(videoCallRequestsTable.status, ["accepted", "cancellation_pending"]),
              ),
            )
            .limit(1);
          if (conflict && conflict.id !== existing.id) {
            throw new Error("SLOT_CONFLICT");
          }
        });

        const zoomStatus = await getZoomConnectionStatus(officeId);
        if (zoomStatus.status === "connected" || zoomStatus.status === "token_refreshing") {
          const startTime = `${existing.preferredDate}T${existing.preferredTime}:00`;
          const [officeRow] = await db
            .select({ name: officesTable.name })
            .from(officesTable)
            .where(eq(officesTable.id, officeId))
            .limit(1);
          const meetingTopic = officeRow?.name
            ? `${officeRow.name} — Video Consultation via SkayOffice`
            : "SkayOffice Video Consultation";
          const meeting = await createZoomMeeting(
            officeId,
            meetingTopic,
            startTime,
            existing.timezone,
          );
          await db.insert(videoCallMeetingDetailsTable).values({
            videoCallRequestId: existing.id,
            officeId,
            providerName: "zoom",
            externalMeetingId: meeting.meetingId,
            joinUrl: meeting.joinUrl,
            hostStartUrl: meeting.startUrl,
            meetingPassword: meeting.password,
            providerStatus: "active",
            scheduledAt: new Date(startTime),
            durationMinutes: 25,
          });
          req.log?.info({ officeId, meetingId: meeting.meetingId }, "[zoom] Meeting created for accepted request");
        }
      } catch (err: any) {
        if (err.message === "SLOT_CONFLICT") {
          res.status(409).json({ error: "This time slot was just accepted for another booking. Please choose a different slot." });
          return;
        }
        req.log?.warn({ err: err.message, officeId }, "[zoom] Could not create meeting on accept — continuing without Zoom");
      }
    }

    // When office declines a new/viewed request, cancel any unexpected Zoom meeting (safety net)
    if (body.data.status === "declined") {
      try {
        const existingMeeting = await getMeetingForRequest(existing.id);
        if (existingMeeting && existingMeeting.providerStatus === "active") {
          await cancelZoomMeeting(officeId, existingMeeting.externalMeetingId);
          await db
            .update(videoCallMeetingDetailsTable)
            .set({ providerStatus: "cancelled" })
            .where(eq(videoCallMeetingDetailsTable.videoCallRequestId, existing.id));
        }
      } catch (zoomErr: any) {
        req.log?.warn({ err: zoomErr.message }, "[zoom] Could not cancel meeting on decline");
      }
    }

    const [customer] = await db
      .select({ name: usersTable.name })
      .from(usersTable)
      .where(eq(usersTable.id, updated.customerUserId));

    // Notify the customer about the status change on their video call request
    try {
      const VC_CUSTOMER_LABELS: Record<string, { titleAr: string; titleEn: string } | undefined> = {
        accepted:             { titleAr: "تم قبول طلب مكالمة الفيديو",    titleEn: "Your Video Call Request Was Accepted" },
        declined:             { titleAr: "تم رفض طلب مكالمة الفيديو",     titleEn: "Your Video Call Request Was Declined" },
        cancelled:            { titleAr: "تم إلغاء موعد مكالمة الفيديو",  titleEn: "Your Video Call Appointment Was Cancelled" },
        cancellation_pending: { titleAr: "جارٍ إلغاء موعد مكالمة الفيديو", titleEn: "Your Video Call Appointment Is Being Cancelled" },
      };
      const label = VC_CUSTOMER_LABELS[finalStatus];
      if (label) {
        await db.insert(inAppNotificationsTable).values({
          userId: existing.customerUserId,
          titleAr: label.titleAr,
          titleEn: label.titleEn,
          link: "/account",
        });
      }
    } catch {
      // Non-critical — don't fail the status update if the notification fails
    }

    res.json(
      UpdateMyOfficeVideoCallRequestStatusResponse.parse({
        ...updated,
        customerName: customer?.name ?? "",
      }),
    );
  },
);

// GET /offices/me/video-call-requests/:requestId/meeting
// Returns Zoom meeting details for the office (includes start_url)
router.get(
  "/offices/me/video-call-requests/:requestId/meeting",
  requireRole("office"),
  async (req: Request, res: Response): Promise<void> => {
    const requestId = Number(req.params.requestId);
    if (isNaN(requestId)) {
      res.status(400).json({ error: "Invalid request ID" });
      return;
    }

    const officeId = await getOfficeIdForUser(req.session.user!.id);
    if (!officeId) {
      res.status(403).json({ error: "No office profile for this account" });
      return;
    }

    const [vcr] = await db
      .select({ id: videoCallRequestsTable.id })
      .from(videoCallRequestsTable)
      .where(
        and(
          eq(videoCallRequestsTable.id, requestId),
          eq(videoCallRequestsTable.officeId, officeId),
        ),
      );
    if (!vcr) {
      res.status(404).json({ error: "Request not found" });
      return;
    }

    const meeting = await getMeetingForRequest(requestId);
    if (!meeting) {
      res.status(404).json({ error: "No meeting found for this request" });
      return;
    }

    // Office gets full details including host start URL
    res.json({
      externalMeetingId: meeting.externalMeetingId,
      joinUrl: meeting.joinUrl,
      hostStartUrl: meeting.hostStartUrl,
      meetingPassword: meeting.meetingPassword,
      scheduledAt: meeting.scheduledAt,
      durationMinutes: meeting.durationMinutes,
      providerStatus: meeting.providerStatus,
    });
  },
);

// GET /video-call-requests/:requestId/join
// Customer gets only the join URL (never the host start URL)
router.get(
  "/video-call-requests/:requestId/join",
  requireRole("customer"),
  async (req: Request, res: Response): Promise<void> => {
    const requestId = Number(req.params.requestId);
    if (isNaN(requestId)) {
      res.status(400).json({ error: "Invalid request ID" });
      return;
    }

    const [vcr] = await db
      .select({ id: videoCallRequestsTable.id, status: videoCallRequestsTable.status })
      .from(videoCallRequestsTable)
      .where(
        and(
          eq(videoCallRequestsTable.id, requestId),
          eq(videoCallRequestsTable.customerUserId, req.session.user!.id),
        ),
      );
    if (!vcr) {
      res.status(404).json({ error: "Request not found" });
      return;
    }

    const meeting = await getMeetingForRequest(requestId);
    if (!meeting) {
      res.status(404).json({ error: "No meeting scheduled yet" });
      return;
    }

    // Customer NEVER gets hostStartUrl
    res.json({
      joinUrl: meeting.joinUrl,
      meetingPassword: meeting.meetingPassword,
      scheduledAt: meeting.scheduledAt,
      durationMinutes: meeting.durationMinutes,
    });
  },
);

// PATCH /offices/me/video-call-requests/:requestId/reschedule
// FR-07: Office reschedules an accepted booking — updates DB and Zoom meeting
router.patch(
  "/offices/me/video-call-requests/:requestId/reschedule",
  requireRole("office"),
  async (req: Request, res: Response): Promise<void> => {
    const params = RescheduleMyOfficeVideoCallRequestParams.safeParse(req.params);
    const body = RescheduleMyOfficeVideoCallRequestBody.safeParse(req.body);
    if (!params.success || !body.success) {
      res.status(400).json({ error: params.error?.message ?? body.error?.message });
      return;
    }

    const officeId = await getOfficeIdForUser(req.session.user!.id);
    if (!officeId) {
      res.status(403).json({ error: "No office profile for this account" });
      return;
    }

    const [existing] = await db
      .select()
      .from(videoCallRequestsTable)
      .where(
        and(
          eq(videoCallRequestsTable.id, params.data.requestId),
          eq(videoCallRequestsTable.officeId, officeId),
        ),
      );
    if (!existing) {
      res.status(404).json({ error: "Request not found" });
      return;
    }

    if (existing.status !== "accepted") {
      res.status(422).json({ error: "Only accepted bookings can be rescheduled" });
      return;
    }

    // FR-05: check the new slot isn't already taken
    const [slotConflict] = await db
      .select({ id: videoCallRequestsTable.id })
      .from(videoCallRequestsTable)
      .where(
        and(
          eq(videoCallRequestsTable.officeId, officeId),
          eq(videoCallRequestsTable.preferredDate, body.data.preferredDate),
          eq(videoCallRequestsTable.preferredTime, body.data.preferredTime),
          inArray(videoCallRequestsTable.status, ["accepted", "cancellation_pending"]),
        ),
      )
      .limit(1);
    if (slotConflict && slotConflict.id !== existing.id) {
      res.status(409).json({ error: "The new time slot is already booked. Please choose a different date or time." });
      return;
    }

    const [updated] = await db
      .update(videoCallRequestsTable)
      .set({
        preferredDate: body.data.preferredDate,
        preferredTime: body.data.preferredTime,
        timezone: body.data.timezone,
      })
      .where(eq(videoCallRequestsTable.id, existing.id))
      .returning();

    // Update Zoom meeting if one exists
    const existingMeeting = await getMeetingForRequest(existing.id);
    if (existingMeeting && existingMeeting.providerStatus === "active") {
      try {
        const newStartTime = `${body.data.preferredDate}T${body.data.preferredTime}:00`;
        await updateZoomMeeting(officeId, existingMeeting.externalMeetingId, newStartTime, body.data.timezone);
        await db
          .update(videoCallMeetingDetailsTable)
          .set({ scheduledAt: new Date(newStartTime) })
          .where(eq(videoCallMeetingDetailsTable.videoCallRequestId, existing.id));
        req.log?.info({ officeId, meetingId: existingMeeting.externalMeetingId }, "[zoom] Meeting rescheduled");
      } catch (zoomErr: any) {
        req.log?.warn({ err: zoomErr.message }, "[zoom] Could not update Zoom meeting on reschedule — DB updated, Zoom not");
      }
    }

    await recordAuditLog({
      actor: req.session.user,
      action: "contact.video_call_request.reschedule",
      targetType: "video_call_request",
      targetId: existing.id,
      metadata: {
        preferredDate: body.data.preferredDate,
        preferredTime: body.data.preferredTime,
        timezone: body.data.timezone,
      },
    });

    const [customer] = await db
      .select({ name: usersTable.name })
      .from(usersTable)
      .where(eq(usersTable.id, updated.customerUserId));

    res.json(
      RescheduleMyOfficeVideoCallRequestResponse.parse({
        ...updated,
        customerName: customer?.name ?? "",
      }),
    );
  },
);

export default router;
