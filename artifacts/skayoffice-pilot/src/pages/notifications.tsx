import React from 'react';
import { Link } from 'wouter';
import { Bell, ChevronRight } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { useNotifications, useMarkAllNotificationsRead } from '@/hooks/useNotifications';
import { useGetCurrentUser, getGetCurrentUserQueryKey } from '@workspace/api-client-react';
import { usePageMeta } from '@/lib/usePageMeta';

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

export function NotificationsPage() {
  const { language } = useI18n();

  usePageMeta(
    language === 'ar'
      ? { title: 'الإشعارات — سكاي أوفيس' }
      : { title: 'Notifications — SkayOffice' },
  );

  const { data: user } = useGetCurrentUser({
    query: { retry: false, queryKey: getGetCurrentUserQueryKey() },
  });

  const isEligible = user?.role === 'customer' || user?.role === 'office';
  const { data, isLoading } = useNotifications(isEligible);
  const markAll = useMarkAllNotificationsRead();

  // Mark all as read on first open
  React.useEffect(() => {
    if (isEligible && (data?.unreadCount ?? 0) > 0) {
      markAll.mutate();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEligible, data?.unreadCount]);

  const notifications = data?.notifications ?? [];

  return (
    <div className="container mx-auto px-4 py-8 max-w-lg">
      <div className="flex items-center gap-3 mb-6">
        <Bell size={22} className="text-primary" />
        <h1 className="text-xl font-semibold">
          {language === 'ar' ? 'الإشعارات' : 'Notifications'}
        </h1>
      </div>

      {isLoading && (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-16 rounded-xl bg-muted/40 animate-pulse" />
          ))}
        </div>
      )}

      {!isLoading && notifications.length === 0 && (
        <div className="flex flex-col items-center justify-center py-20 text-muted-foreground gap-3">
          <Bell size={40} className="opacity-20" />
          <p className="text-sm">
            {language === 'ar' ? 'لا توجد إشعارات بعد' : 'No notifications yet'}
          </p>
        </div>
      )}

      <div className="space-y-2">
        {notifications.map((n) => {
          const title = language === 'ar' ? n.titleAr : n.titleEn;
          const content = (
            <div
              className={`flex items-center gap-3 px-4 py-3.5 rounded-xl border transition-colors ${
                !n.isRead
                  ? 'bg-primary/5 border-primary/20'
                  : 'bg-card border-border/50 hover:bg-muted/30'
              }`}
            >
              <div className="flex-1 min-w-0">
                <p className={`text-sm leading-snug ${!n.isRead ? 'font-semibold text-foreground' : 'font-medium text-muted-foreground'}`}>
                  {title}
                </p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {timeAgo(n.createdAt, language)}
                </p>
              </div>
              {n.link && <ChevronRight size={15} className="shrink-0 text-muted-foreground/50 rtl:rotate-180" />}
              {!n.isRead && (
                <span className="w-2 h-2 rounded-full bg-primary shrink-0" />
              )}
            </div>
          );

          return n.link ? (
            <Link key={n.id} href={n.link}>
              {content}
            </Link>
          ) : (
            <div key={n.id}>{content}</div>
          );
        })}
      </div>
    </div>
  );
}
