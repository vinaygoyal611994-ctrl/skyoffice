import React, { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import {
  useListMyOfficeDocuments, useListMyOfficeVideoCallRequests,
  useGetMyOffice,
} from '@workspace/api-client-react';
import { useNotifications, useMarkAllNotificationsRead } from '@/hooks/useNotifications';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Bell, CheckCircle2, XCircle, Video, FilePenLine, ClipboardList } from 'lucide-react';
import { Link } from 'wouter';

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

export function NotificationsSection({ navigate }: NotificationsProps) {
  const { t, language } = useI18n();
  const { data: office } = useGetMyOffice();
  const { data: documents } = useListMyOfficeDocuments();
  const { data: videoRequests } = useListMyOfficeVideoCallRequests();

  const { data: notifData, isLoading } = useNotifications(true);
  const markAll = useMarkAllNotificationsRead();

  // Mark all as read when the section opens
  React.useEffect(() => {
    if ((notifData?.unreadCount ?? 0) > 0) {
      markAll.mutate();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notifData?.unreadCount]);

  const inAppNotifs = notifData?.notifications ?? [];

  // Legacy status-change items derived from API data (doc approvals, pending changes)
  const legacyItems: Array<{ id: string; icon: React.ReactNode; title: string; body: string; section: string }> = [];

  (documents || []).forEach(doc => {
    if (doc.status === 'approved') {
      legacyItems.push({
        id: `doc_approved_${doc.id}`,
        icon: <CheckCircle2 size={16} className="text-emerald-500" />,
        title: t('dash.notifications.type_doc_approved'),
        body: `${t('dashboard.document_number_prefix')} #${doc.id}`,
        section: 'documents',
      });
    } else if (doc.status === 'rejected') {
      legacyItems.push({
        id: `doc_rejected_${doc.id}`,
        icon: <XCircle size={16} className="text-red-500" />,
        title: t('dash.notifications.type_doc_rejected'),
        body: `${t('dashboard.document_number_prefix')} #${doc.id}`,
        section: 'documents',
      });
    }
  });

  (videoRequests || []).filter(r => r.status === 'new').forEach(req => {
    legacyItems.push({
      id: `video_req_${req.id}`,
      icon: <Video size={16} className="text-blue-500" />,
      title: t('dash.notifications.type_video_request'),
      body: `${req.customerName} — ${req.preferredDate} ${req.preferredTime}`,
      section: 'requests',
    });
  });

  if (office?.pendingChanges) {
    legacyItems.push({
      id: 'pending_change',
      icon: <FilePenLine size={16} className="text-amber-500" />,
      title: t('dash.notifications.type_pending_change'),
      body: office.pendingChangesSubmittedAt
        ? new Date(office.pendingChangesSubmittedAt).toLocaleDateString(language === 'ar' ? 'ar-SA' : 'en-CA')
        : '',
      section: 'profile',
    });
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Bell size={18} className="text-primary" />
            {t('dash.notifications.title')}
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          {isLoading && (
            <div className="space-y-3 py-2">
              {[1, 2, 3].map(i => (
                <div key={i} className="h-14 rounded-xl bg-muted/40 animate-pulse" />
              ))}
            </div>
          )}

          {!isLoading && inAppNotifs.length === 0 && legacyItems.length === 0 && (
            <div className="py-14 text-center">
              <Bell size={36} className="text-muted-foreground/20 mx-auto mb-3" />
              <p className="text-muted-foreground text-sm">{t('dash.notifications.empty')}</p>
              <p className="text-muted-foreground/60 text-xs mt-1">{t('dash.notifications.empty_desc')}</p>
            </div>
          )}

          <div className="space-y-2">
            {/* Real-time in-app notifications from DB */}
            {inAppNotifs.map(n => {
              const title = language === 'ar' ? n.titleAr : n.titleEn;
              const inner = (
                <div className={`flex items-center gap-3 px-3 py-3 rounded-xl border transition-colors ${
                  !n.isRead ? 'bg-primary/5 border-primary/20' : 'bg-card border-border/50'
                }`}>
                  <ClipboardList size={16} className="shrink-0 text-primary/70" />
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm leading-snug ${!n.isRead ? 'font-semibold' : 'font-medium text-muted-foreground'}`}>
                      {title}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {timeAgo(n.createdAt, language)}
                    </p>
                  </div>
                  {!n.isRead && <span className="w-2 h-2 rounded-full bg-primary shrink-0" />}
                </div>
              );
              return n.link ? (
                <Link key={n.id} href={n.link}>{inner}</Link>
              ) : (
                <div key={n.id}>{inner}</div>
              );
            })}

            {/* Legacy status-change items */}
            {legacyItems.map(item => (
              <div
                key={item.id}
                className="flex items-start gap-3 p-3 rounded-xl border border-border/50"
              >
                <div className="shrink-0 mt-0.5">{item.icon}</div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium">{item.title}</p>
                  {item.body && <p className="text-xs text-muted-foreground mt-0.5">{item.body}</p>}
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
        </CardContent>
      </Card>
    </div>
  );
}
