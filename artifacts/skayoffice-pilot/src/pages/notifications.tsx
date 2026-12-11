import React from 'react';
import { Link } from 'wouter';
import { Bell, Video, ClipboardList, CheckCircle2, XCircle, Clock, ChevronRight, ArrowUp } from 'lucide-react';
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

  if (todayItems.length)     groups.push({ label: language === 'ar' ? 'اليوم'  : 'Today',     items: todayItems });
  if (yesterdayItems.length) groups.push({ label: language === 'ar' ? 'أمس'    : 'Yesterday', items: yesterdayItems });
  if (olderItems.length)     groups.push({ label: language === 'ar' ? 'سابقاً' : 'Earlier',   items: olderItems });
  return groups;
}

function getNotifIcon(titleEn: string) {
  const t = titleEn.toLowerCase();
  if (t.includes('video') || t.includes('call'))
    return { icon: <Video size={16} />, bg: 'bg-blue-100 text-blue-600' };
  if (t.includes('accepted') || t.includes('confirmed') || t.includes('completion'))
    return { icon: <CheckCircle2 size={16} />, bg: 'bg-emerald-100 text-emerald-600' };
  if (t.includes('rejected') || t.includes('declined') || t.includes('incomplete') || t.includes('cancelled'))
    return { icon: <XCircle size={16} />, bg: 'bg-red-100 text-red-600' };
  if (t.includes('offer') || t.includes('price') || t.includes('awaiting') || t.includes('confirm'))
    return { icon: <Clock size={16} />, bg: 'bg-amber-100 text-amber-600' };
  return { icon: <ClipboardList size={16} />, bg: 'bg-primary/10 text-primary' };
}

function NotifCard({ n, language }: { n: InAppNotification; language: 'ar' | 'en' }) {
  const title = language === 'ar' ? n.titleAr : n.titleEn;
  const { icon, bg } = getNotifIcon(n.titleEn);

  const inner = (
    <div className={`group flex items-center gap-3.5 px-4 py-3.5 rounded-xl border transition-all duration-150 ${
      !n.isRead
        ? 'bg-primary/[0.03] border-primary/15 hover:border-primary/30 hover:bg-primary/[0.06]'
        : 'bg-white border-border/40 hover:border-border/70 hover:bg-muted/20'
    }`}>
      <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${bg}`}>
        {icon}
      </div>
      <div className="flex-1 min-w-0">
        <p className={`text-sm leading-snug ${!n.isRead ? 'font-semibold text-foreground' : 'text-muted-foreground font-medium'}`}>
          {title}
        </p>
        <p className="text-xs text-muted-foreground/60 mt-0.5">
          {timeAgo(n.createdAt, language)}
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {!n.isRead && <span className="w-2 h-2 rounded-full bg-primary" />}
        {n.link && (
          <ChevronRight size={14} className="text-muted-foreground/30 group-hover:text-muted-foreground/70 transition-colors rtl:rotate-180" />
        )}
      </div>
    </div>
  );

  return n.link ? <Link href={n.link}>{inner}</Link> : <div>{inner}</div>;
}

type FilterTab = 'all' | 'unread';

export function NotificationsPage() {
  const { language } = useI18n();
  const [filter, setFilter] = React.useState<FilterTab>('all');
  const [showScrollTop, setShowScrollTop] = React.useState(false);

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

  // Show scroll-to-top button after scrolling down
  React.useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 300);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const allNotifications = data?.notifications ?? [];
  const unreadCount = data?.unreadCount ?? 0;

  const filtered = filter === 'unread'
    ? allNotifications.filter(n => !n.isRead)
    : allNotifications;

  const groups = groupByDate(filtered, language);
  const hasUnread = allNotifications.some(n => !n.isRead);

  return (
    <div className="min-h-[70vh] bg-muted/30">

      {/* ── Sticky header ── */}
      <div className="sticky top-16 z-10 bg-white/90 backdrop-blur-sm border-b border-border/40 shadow-sm">
        <div className="container mx-auto px-4 max-w-xl">

          {/* Title row */}
          <div className="flex items-center justify-between py-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                <Bell size={18} className="text-primary" />
              </div>
              <div>
                <h1 className="text-base font-bold text-foreground leading-tight">
                  {language === 'ar' ? 'الإشعارات' : 'Notifications'}
                </h1>
                <p className="text-xs text-muted-foreground leading-none mt-0.5">
                  {allNotifications.length === 0
                    ? (language === 'ar' ? 'لا توجد إشعارات' : 'No notifications')
                    : language === 'ar'
                      ? `${allNotifications.length} إشعار`
                      : `${allNotifications.length} notification${allNotifications.length !== 1 ? 's' : ''}`}
                </p>
              </div>
            </div>
            {unreadCount > 0 && (
              <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-primary text-primary-foreground text-xs font-bold">
                {unreadCount > 99 ? '99+' : unreadCount} {language === 'ar' ? 'جديد' : 'new'}
              </span>
            )}
          </div>

          {/* Filter tabs — only show if there are items */}
          {allNotifications.length > 0 && (
            <div className="flex gap-1 pb-3">
              {(['all', 'unread'] as FilterTab[]).map(tab => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                    filter === tab
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  {tab === 'all'
                    ? (language === 'ar' ? 'الكل' : 'All')
                    : (language === 'ar' ? 'غير المقروء' : 'Unread')}
                  {tab === 'unread' && hasUnread && (
                    <span className={`ms-1.5 inline-flex items-center justify-center w-4 h-4 rounded-full text-[9px] font-bold ${
                      filter === 'unread' ? 'bg-white/30 text-white' : 'bg-primary/15 text-primary'
                    }`}>
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── Content ── */}
      <div className="container mx-auto px-4 py-5 max-w-xl">

        {/* Skeleton */}
        {isLoading && (
          <div className="space-y-2.5">
            {[1, 2, 3, 4].map(i => (
              <div key={i} className="h-[62px] rounded-xl bg-muted/50 animate-pulse" />
            ))}
          </div>
        )}

        {/* Empty state */}
        {!isLoading && allNotifications.length === 0 && (
          <div className="flex flex-col items-center justify-center py-28 gap-4">
            <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center">
              <Bell size={28} className="text-muted-foreground/25" />
            </div>
            <div className="text-center">
              <p className="text-sm font-semibold text-foreground">
                {language === 'ar' ? 'لا توجد إشعارات بعد' : 'No notifications yet'}
              </p>
              <p className="text-xs text-muted-foreground mt-1.5 max-w-[200px] leading-relaxed">
                {language === 'ar'
                  ? 'ستظهر هنا إشعاراتك عند وصولها'
                  : "Updates about your requests will appear here"}
              </p>
            </div>
          </div>
        )}

        {/* Unread filter empty */}
        {!isLoading && allNotifications.length > 0 && filter === 'unread' && filtered.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 gap-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 flex items-center justify-center">
              <CheckCircle2 size={22} className="text-emerald-500" />
            </div>
            <div className="text-center">
              <p className="text-sm font-semibold text-foreground">
                {language === 'ar' ? 'كل شيء مقروء' : 'All caught up!'}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                {language === 'ar' ? 'لا توجد إشعارات غير مقروءة' : 'No unread notifications'}
              </p>
            </div>
          </div>
        )}

        {/* Grouped notifications */}
        {!isLoading && groups.length > 0 && (
          <div className="space-y-5">
            {groups.map(group => (
              <div key={group.label}>
                {/* Sticky group label */}
                <div className="sticky top-[calc(var(--header-h,112px))] z-[5] -mx-4 px-4 py-1.5 mb-2 bg-muted/40 backdrop-blur-sm">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/50">
                    {group.label}
                    <span className="ms-2 font-normal normal-case tracking-normal text-muted-foreground/40">
                      · {group.items.length}
                    </span>
                  </p>
                </div>
                <div className="space-y-1.5">
                  {group.items.map(n => (
                    <NotifCard key={n.id} n={n} language={language} />
                  ))}
                </div>
              </div>
            ))}

            {/* Bottom padding for scroll comfort */}
            <div className="h-6" />
          </div>
        )}
      </div>

      {/* ── Scroll to top ── */}
      {showScrollTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="fixed bottom-6 end-6 z-20 w-10 h-10 rounded-full bg-primary text-primary-foreground shadow-lg flex items-center justify-center hover:bg-primary/90 transition-all cursor-pointer animate-in fade-in zoom-in-75 duration-200"
          aria-label={language === 'ar' ? 'الرجوع للأعلى' : 'Scroll to top'}
        >
          <ArrowUp size={16} />
        </button>
      )}
    </div>
  );
}
