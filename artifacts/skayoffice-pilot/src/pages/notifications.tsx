import React from 'react';
import { Link } from 'wouter';
import { Bell, Video, ClipboardList, CheckCircle2, XCircle, Clock, ChevronRight } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { useNotifications, useMarkAllNotificationsRead, type InAppNotification } from '@/hooks/useNotifications';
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

  const todayLabel = language === 'ar' ? 'اليوم' : 'Today';
  const yesterdayLabel = language === 'ar' ? 'أمس' : 'Yesterday';
  const olderLabel = language === 'ar' ? 'سابقاً' : 'Earlier';

  if (todayItems.length) groups.push({ label: todayLabel, items: todayItems });
  if (yesterdayItems.length) groups.push({ label: yesterdayLabel, items: yesterdayItems });
  if (olderItems.length) groups.push({ label: olderLabel, items: olderItems });
  return groups;
}

function getNotifIcon(titleEn: string) {
  const t = titleEn.toLowerCase();
  if (t.includes('video') || t.includes('call')) {
    return { icon: <Video size={16} />, bg: 'bg-blue-100 text-blue-600' };
  }
  if (t.includes('accepted') || t.includes('confirmed') || t.includes('completion')) {
    return { icon: <CheckCircle2 size={16} />, bg: 'bg-emerald-100 text-emerald-600' };
  }
  if (t.includes('rejected') || t.includes('declined') || t.includes('incomplete') || t.includes('cancelled')) {
    return { icon: <XCircle size={16} />, bg: 'bg-red-100 text-red-600' };
  }
  if (t.includes('offer') || t.includes('price') || t.includes('awaiting') || t.includes('confirm')) {
    return { icon: <Clock size={16} />, bg: 'bg-amber-100 text-amber-600' };
  }
  return { icon: <ClipboardList size={16} />, bg: 'bg-primary/10 text-primary' };
}

function NotifCard({ n, language }: { n: InAppNotification; language: 'ar' | 'en' }) {
  const title = language === 'ar' ? n.titleAr : n.titleEn;
  const { icon, bg } = getNotifIcon(n.titleEn);

  const inner = (
    <div className={`group flex items-center gap-4 px-4 py-4 rounded-2xl border transition-all duration-150 ${
      !n.isRead
        ? 'bg-primary/[0.03] border-primary/15 hover:border-primary/25 hover:bg-primary/[0.06]'
        : 'bg-card border-border/40 hover:border-border hover:bg-muted/30'
    }`}>
      {/* Icon badge */}
      <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${bg}`}>
        {icon}
      </div>

      {/* Text */}
      <div className="flex-1 min-w-0">
        <p className={`text-sm leading-snug ${!n.isRead ? 'font-semibold text-foreground' : 'text-muted-foreground font-medium'}`}>
          {title}
        </p>
        <p className="text-xs text-muted-foreground/70 mt-0.5">
          {timeAgo(n.createdAt, language)}
        </p>
      </div>

      {/* Right side */}
      <div className="flex items-center gap-2 shrink-0">
        {!n.isRead && (
          <span className="w-2 h-2 rounded-full bg-primary" />
        )}
        {n.link && (
          <ChevronRight size={15} className="text-muted-foreground/40 group-hover:text-muted-foreground transition-colors rtl:rotate-180" />
        )}
      </div>
    </div>
  );

  return n.link ? <Link href={n.link}>{inner}</Link> : <div>{inner}</div>;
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

  React.useEffect(() => {
    if (isEligible && (data?.unreadCount ?? 0) > 0) {
      markAll.mutate();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isEligible, data?.unreadCount]);

  const notifications = data?.notifications ?? [];
  const unreadCount = data?.unreadCount ?? 0;
  const groups = groupByDate(notifications, language);

  return (
    <div className="min-h-[70vh] bg-muted/20">
      <div className="container mx-auto px-4 py-10 max-w-xl">

        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-primary/10 flex items-center justify-center">
              <Bell size={20} className="text-primary" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-foreground">
                {language === 'ar' ? 'الإشعارات' : 'Notifications'}
              </h1>
              {unreadCount > 0 && (
                <p className="text-xs text-muted-foreground">
                  {language === 'ar'
                    ? `${unreadCount} غير مقروء`
                    : `${unreadCount} unread`}
                </p>
              )}
            </div>
          </div>

          {unreadCount > 0 && (
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-primary text-primary-foreground text-xs font-bold">
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </div>

        {/* Skeleton */}
        {isLoading && (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-[68px] rounded-2xl bg-muted/50 animate-pulse" />
            ))}
          </div>
        )}

        {/* Empty state */}
        {!isLoading && notifications.length === 0 && (
          <div className="flex flex-col items-center justify-center py-24 gap-4">
            <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center">
              <Bell size={28} className="text-muted-foreground/30" />
            </div>
            <div className="text-center">
              <p className="text-sm font-medium text-foreground">
                {language === 'ar' ? 'لا توجد إشعارات بعد' : 'No notifications yet'}
              </p>
              <p className="text-xs text-muted-foreground mt-1 max-w-xs">
                {language === 'ar'
                  ? 'ستظهر هنا إشعاراتك عند وصولها'
                  : "You'll see updates here when they arrive"}
              </p>
            </div>
          </div>
        )}

        {/* Grouped notifications */}
        {!isLoading && groups.length > 0 && (
          <div className="space-y-6">
            {groups.map((group) => (
              <div key={group.label}>
                <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground/60 mb-3 px-1">
                  {group.label}
                </p>
                <div className="space-y-2">
                  {group.items.map((n) => (
                    <NotifCard key={n.id} n={n} language={language} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

      </div>
    </div>
  );
}
