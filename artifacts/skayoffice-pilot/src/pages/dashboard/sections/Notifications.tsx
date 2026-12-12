import React from 'react';
import { useI18n } from '@/lib/i18n';
import {
  useListMyOfficeDocuments, useListMyOfficeVideoCallRequests,
  useGetMyOffice,
} from '@workspace/api-client-react';
import { useNotifications, useMarkAllNotificationsRead, type InAppNotification } from '@/hooks/useNotifications';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Bell, CheckCircle2, XCircle, Video, FilePenLine, ClipboardList, Clock, ChevronRight } from 'lucide-react';

interface NotificationsProps {
  navigate: (section: string) => void;
}

function timeAgo(dateStr: string, language: 'ar' | 'en'): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60_000);
  const hours = Math.floor(mins / 60);
  const days = Math.floor(hours / 24);
  if (language === 'ar') {
    if (mins < 1) return 'الآن';
    if (mins < 60) return `منذ ${mins} دقيقة`;
    if (hours < 24) return `منذ ${hours} ساعة`;
    return `منذ ${days} يوم`;
  }
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  if (hours < 24) return `${hours}h ago`;
  return `${days}d ago`;
}

function groupByDate(notifications: InAppNotification[], language: 'ar' | 'en') {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
  const groups: { label: string; items: InAppNotification[] }[] = [];
  const todayItems: InAppNotification[] = [];
  const yesterdayItems: InAppNotification[] = [];
  const olderItems: InAppNotification[] = [];

  for (const n of notifications) {
    const d = new Date(n.createdAt); d.setHours(0, 0, 0, 0);
    if (d.getTime() === today.getTime()) todayItems.push(n);
    else if (d.getTime() === yesterday.getTime()) yesterdayItems.push(n);
    else olderItems.push(n);
  }

  if (todayItems.length)     groups.push({ label: language === 'ar' ? 'اليوم'  : 'Today',     items: todayItems });
  if (yesterdayItems.length) groups.push({ label: language === 'ar' ? 'أمس'    : 'Yesterday', items: yesterdayItems });
  if (olderItems.length)     groups.push({ label: language === 'ar' ? 'سابقاً' : 'Earlier',   items: olderItems });
  return groups;
}

function getNotifIcon(titleEn: string) {
  const t = titleEn.toLowerCase();
  if (t.includes('video') || t.includes('call'))
    return { icon: <Video size={15} />, bg: 'bg-blue-100 text-blue-600' };
  if (t.includes('accepted') || t.includes('confirmed') || t.includes('completion'))
    return { icon: <CheckCircle2 size={15} />, bg: 'bg-emerald-100 text-emerald-600' };
  if (t.includes('rejected') || t.includes('declined') || t.includes('incomplete') || t.includes('cancelled'))
    return { icon: <XCircle size={15} />, bg: 'bg-red-100 text-red-600' };
  if (t.includes('offer') || t.includes('price') || t.includes('awaiting') || t.includes('confirm'))
    return { icon: <Clock size={15} />, bg: 'bg-amber-100 text-amber-600' };
  return { icon: <ClipboardList size={15} />, bg: 'bg-primary/10 text-primary' };
}

// Determine which dashboard section to navigate to when a notification is clicked.
// Works for ALL notifications regardless of what link value is stored in DB —
// uses the English title so old notifications (stored before ?s= links were added) work too.
function getSectionForNotif(titleEn: string, link: string | null | undefined): string | null {
  // Prefer explicit ?s= param in the link (new notifications)
  if (link) {
    try {
      const url = new URL(link, window.location.origin);
      const s = url.searchParams.get('s');
      if (s) return s;
    } catch {}
  }
  // Fallback: infer from title (covers old notifications without ?s=)
  const t = titleEn.toLowerCase();
  if (t.includes('video') || t.includes('call')) return 'requests';
  if (t.includes('service request') || t.includes('new request') || t.includes('offer') || t.includes('price')) return 'service_requests';
  if (t.includes('document')) return 'documents';
  return null;
}

export function NotificationsSection({ navigate }: NotificationsProps) {
  const { t, language } = useI18n();
  const { data: office } = useGetMyOffice();
  const { data: documents } = useListMyOfficeDocuments();
  const { data: videoRequests } = useListMyOfficeVideoCallRequests();

  const { data: notifData, isLoading } = useNotifications(true);
  const markAll = useMarkAllNotificationsRead();

  // Mark all as read when section opens
  React.useEffect(() => {
    if ((notifData?.unreadCount ?? 0) > 0) {
      markAll.mutate();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notifData?.unreadCount]);

  const inAppNotifs = notifData?.notifications ?? [];
  const groups = groupByDate(inAppNotifs, language);

  // Legacy status items (doc approvals, pending changes) — no timestamp, shown below
  const legacyItems: Array<{ id: string; icon: React.ReactNode; bg: string; title: string; body: string; section: string }> = [];

  (documents || []).forEach(doc => {
    if (doc.status === 'approved') {
      legacyItems.push({
        id: `doc_approved_${doc.id}`,
        icon: <CheckCircle2 size={15} />, bg: 'bg-emerald-100 text-emerald-600',
        title: t('dash.notifications.type_doc_approved'),
        body: `${t('dashboard.document_number_prefix')} #${doc.id}`,
        section: 'documents',
      });
    } else if (doc.status === 'rejected') {
      legacyItems.push({
        id: `doc_rejected_${doc.id}`,
        icon: <XCircle size={15} />, bg: 'bg-red-100 text-red-600',
        title: t('dash.notifications.type_doc_rejected'),
        body: `${t('dashboard.document_number_prefix')} #${doc.id}`,
        section: 'documents',
      });
    }
  });

  (videoRequests || []).filter(r => r.status === 'new').forEach(req => {
    legacyItems.push({
      id: `video_req_${req.id}`,
      icon: <Video size={15} />, bg: 'bg-blue-100 text-blue-600',
      title: t('dash.notifications.type_video_request'),
      body: `${req.customerName} — ${req.preferredDate} ${req.preferredTime}`,
      section: 'requests',
    });
  });

  if (office?.pendingChanges) {
    legacyItems.push({
      id: 'pending_change',
      icon: <FilePenLine size={15} />, bg: 'bg-amber-100 text-amber-600',
      title: t('dash.notifications.type_pending_change'),
      body: office.pendingChangesSubmittedAt
        ? new Date(office.pendingChangesSubmittedAt).toLocaleDateString(language === 'ar' ? 'ar-SA' : 'en-CA')
        : '',
      section: 'profile',
    });
  }

  const isEmpty = !isLoading && inAppNotifs.length === 0 && legacyItems.length === 0;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Bell size={18} className="text-primary" />
            {t('dash.notifications.title')}
            {(notifData?.unreadCount ?? 0) > 0 && (
              <span className="w-5 h-5 rounded-full bg-primary text-primary-foreground text-[10px] font-bold flex items-center justify-center">
                {(notifData?.unreadCount ?? 0) > 99 ? '99+' : notifData?.unreadCount}
              </span>
            )}
          </CardTitle>
        </CardHeader>

        <CardContent className="pt-0">
          {/* Skeleton */}
          {isLoading && (
            <div className="space-y-3 py-2">
              {[1, 2, 3].map(i => (
                <div key={i} className="h-14 rounded-xl bg-muted/40 animate-pulse" />
              ))}
            </div>
          )}

          {/* Empty */}
          {isEmpty && (
            <div className="py-14 text-center">
              <div className="w-12 h-12 rounded-2xl bg-muted flex items-center justify-center mx-auto mb-3">
                <Bell size={22} className="text-muted-foreground/30" />
              </div>
              <p className="text-muted-foreground text-sm">{t('dash.notifications.empty')}</p>
              <p className="text-muted-foreground/60 text-xs mt-1">{t('dash.notifications.empty_desc')}</p>
            </div>
          )}

          {/* Real-time notifications grouped by date */}
          {!isLoading && groups.length > 0 && (
            <div className="space-y-5">
              {groups.map((group) => (
                <div key={group.label}>
                  <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground/50 mb-2 px-1">
                    {group.label}
                  </p>
                  <div className="space-y-2">
                    {group.items.map(n => {
                      const title = language === 'ar' ? n.titleAr : n.titleEn;
                      const { icon, bg } = getNotifIcon(n.titleEn);
                      const section = getSectionForNotif(n.titleEn, n.link);

                      const inner = (
                        <div className={`group flex items-center gap-3 px-3 py-3 rounded-xl border transition-all ${
                          section ? 'cursor-pointer hover:bg-primary/[0.05] hover:border-primary/25' : 'cursor-default'
                        } ${
                          !n.isRead
                            ? 'bg-primary/[0.03] border-primary/15'
                            : 'bg-card border-border/40 hover:bg-muted/30 hover:border-border/70'
                        }`}>
                          <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${bg}`}>
                            {icon}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className={`text-sm leading-snug ${!n.isRead ? 'font-semibold text-foreground' : 'font-medium text-muted-foreground'}`}>
                              {title}
                            </p>
                            <p className="text-xs text-muted-foreground/60 mt-0.5">
                              {timeAgo(n.createdAt, language)}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {!n.isRead && <span className="w-2 h-2 rounded-full bg-primary" />}
                            {section && (
                              <ChevronRight size={14} className="text-muted-foreground/60 group-hover:text-primary transition-colors rtl:rotate-180" />
                            )}
                          </div>
                        </div>
                      );

                      return section ? (
                        <button key={n.id} type="button" className="w-full text-start" onClick={() => navigate(section)}>
                          {inner}
                        </button>
                      ) : (
                        <div key={n.id}>{inner}</div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Legacy items — doc status + pending changes */}
          {!isLoading && legacyItems.length > 0 && (
            <div className={groups.length > 0 ? 'mt-5 pt-5 border-t border-border/40' : ''}>
              {groups.length > 0 && (
                <p className="text-[11px] font-semibold uppercase tracking-widest text-muted-foreground/50 mb-2 px-1">
                  {language === 'ar' ? 'تحديثات النظام' : 'System Updates'}
                </p>
              )}
              <div className="space-y-2">
                {legacyItems.map(item => (
                  <div key={item.id} className="flex items-start gap-3 px-3 py-3 rounded-xl border border-border/40 bg-card">
                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${item.bg}`}>
                      {item.icon}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-muted-foreground">{item.title}</p>
                      {item.body && <p className="text-xs text-muted-foreground/60 mt-0.5">{item.body}</p>}
                      <button
                        onClick={() => navigate(item.section)}
                        className="text-xs text-primary underline-offset-2 hover:underline mt-1"
                      >
                        {t('dash.notifications.view')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
