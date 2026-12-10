import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export interface InAppNotification {
  id: number;
  userId: number;
  titleAr: string;
  titleEn: string;
  link: string | null;
  isRead: boolean;
  createdAt: string;
}

interface NotificationsResponse {
  notifications: InAppNotification[];
  unreadCount: number;
}

async function fetchNotifications(): Promise<NotificationsResponse> {
  const res = await fetch('/api/notifications', { credentials: 'include' });
  if (!res.ok) throw new Error('Failed to fetch notifications');
  return res.json();
}

async function markAllRead(): Promise<void> {
  await fetch('/api/notifications/read-all', {
    method: 'PATCH',
    credentials: 'include',
  });
}

export const NOTIFICATIONS_QUERY_KEY = ['notifications'] as const;

export function useNotifications(enabled: boolean) {
  return useQuery({
    queryKey: NOTIFICATIONS_QUERY_KEY,
    queryFn: fetchNotifications,
    enabled,
    refetchInterval: 30_000,
    staleTime: 20_000,
  });
}

export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: markAllRead,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_QUERY_KEY });
    },
  });
}
