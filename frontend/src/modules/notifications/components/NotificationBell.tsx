import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, useRef, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { extractApiErrorMessage } from '../../auth/services/authApi';
import { RoleBadge } from '../../workspaces/components/RoleBadge';
import { notificationsApi } from '../services/notificationsApi';

export function NotificationBell() {
  const trigger = useRef<HTMLButtonElement>(null),
    popup = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  useEffect(() => {
    if (isOpen) popup.current?.focus();
  }, [isOpen]);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const unreadCountQuery = useQuery({
    queryKey: ['notifications-unread-count'],
    queryFn: notificationsApi.getUnreadCount,
    refetchOnWindowFocus: true,
  });

  const listQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () => notificationsApi.list(false),
    enabled: isOpen,
    refetchOnWindowFocus: true,
  });

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    void queryClient.invalidateQueries({ queryKey: ['notifications-unread-count'] });
  };

  const markReadMutation = useMutation({
    mutationFn: (id: string) => notificationsApi.markAsRead(id),
    onSuccess: () => {
      setActionError(null);
      invalidateAll();
    },
    onError: (err) => setActionError(extractApiErrorMessage(err, 'Failed to mark as read')),
  });

  const markAllReadMutation = useMutation({
    mutationFn: notificationsApi.markAllAsRead,
    onSuccess: () => {
      setActionError(null);
      invalidateAll();
    },
    onError: (err) => setActionError(extractApiErrorMessage(err, 'Failed to mark all as read')),
  });

  const acceptMutation = useMutation({
    mutationFn: (invitationId: string) => notificationsApi.acceptInvitation(invitationId),
    onSuccess: (workspace) => {
      setActionError(null);
      setActionSuccess(`Joined ${workspace.name}`);
      invalidateAll();
      void queryClient.invalidateQueries({ queryKey: ['workspaces'] });
      setIsOpen(false);
      navigate(`/workspaces/${workspace.id}/projects`);
    },
    onError: (err) => setActionError(extractApiErrorMessage(err, 'Unable to accept invitation')),
  });

  const declineMutation = useMutation({
    mutationFn: (invitationId: string) => notificationsApi.declineInvitation(invitationId),
    onSuccess: () => {
      setActionError(null);
      setActionSuccess('Invitation declined');
      invalidateAll();
    },
    onError: (err) => setActionError(extractApiErrorMessage(err, 'Unable to decline invitation')),
  });

  const unreadCount = unreadCountQuery.data ?? 0;
  const notifications = listQuery.data ?? [];

  return (
    <div className="relative">
      <button
        type="button"
        ref={trigger}
        aria-label="Notifications"
        aria-expanded={isOpen}
        onClick={() => {
          setActionError(null);
          setActionSuccess(null);
          setIsOpen((prev) => !prev);
        }}
        className="relative flex items-center justify-center rounded-lg border border-slate-700 bg-slate-900 p-2 text-slate-300 transition hover:border-slate-600 hover:bg-slate-800 hover:text-white"
      >
        <svg
          aria-hidden="true"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
          />
        </svg>
        {unreadCount > 0 && (
          <span
            data-testid="unread-notification-badge"
            className="absolute -right-1.5 -top-1.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-emerald-500 px-1 text-[10px] font-bold text-slate-950"
          >
            {unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          role="dialog"
          ref={popup}
          tabIndex={-1}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setIsOpen(false);
              trigger.current?.focus();
            }
          }}
          aria-label="Notifications panel"
          className="fixed inset-x-3 top-20 z-50 mt-2 max-h-[75vh] overflow-y-auto sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto rounded-xl border border-slate-800 bg-slate-900 shadow-2xl sm:w-96"
        >
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
            <h2 className="text-sm font-semibold text-white">Notifications</h2>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => markAllReadMutation.mutate()}
                disabled={markAllReadMutation.isPending}
                className="text-xs font-medium text-emerald-400 hover:text-emerald-300 disabled:opacity-50"
              >
                Mark all as read
              </button>
            )}
          </div>

          <div className="max-h-96 overflow-y-auto p-3">
            {actionError && (
              <div
                role="alert"
                className="mb-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
              >
                {actionError}
              </div>
            )}
            {actionSuccess && (
              <div
                role="status"
                className="mb-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300"
              >
                {actionSuccess}
              </div>
            )}

            {listQuery.isLoading && (
              <p className="py-6 text-center text-xs text-slate-400">Loading notifications...</p>
            )}

            {listQuery.isError && (
              <p role="alert" className="py-4 text-center text-xs text-rose-400">
                {extractApiErrorMessage(listQuery.error, 'Failed to load notifications')}
              </p>
            )}

            {listQuery.data && notifications.length === 0 && (
              <p className="py-6 text-center text-xs text-slate-400">No notifications yet.</p>
            )}

            {notifications.length > 0 && (
              <ul className="space-y-2">
                {notifications.map((item) => {
                  const isInvite = item.type === 'WORKSPACE_INVITATION' && item.invitationId;
                  const inviteStatus = item.metadata?.status ?? 'PENDING';
                  const isPendingInvite = isInvite && inviteStatus === 'PENDING';

                  return (
                    <li
                      key={item.id}
                      className={`rounded-lg border p-3 text-xs ${
                        item.readAt
                          ? 'border-slate-800 bg-slate-950/60 text-slate-400'
                          : 'border-slate-700 bg-slate-950 text-slate-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-white">{item.title}</p>
                          <p className="mt-0.5 text-slate-400">{item.message}</p>
                          {item.type === 'INCIDENT' && item.metadata.incidentId && (
                            <Link
                              className="text-emerald-300"
                              to={`/workspaces/${item.metadata.workspaceId}/incidents/${item.metadata.incidentId}`}
                              onClick={() => {
                                setIsOpen(false);
                                if (!item.readAt) markReadMutation.mutate(item.id);
                              }}
                            >
                              View incident
                            </Link>
                          )}
                        </div>
                        {!item.readAt && (
                          <button
                            type="button"
                            onClick={() => markReadMutation.mutate(item.id)}
                            className="shrink-0 text-[11px] text-emerald-400 hover:underline"
                          >
                            Mark read
                          </button>
                        )}
                      </div>

                      {isInvite && (
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            {item.metadata?.role && <RoleBadge role={item.metadata.role} />}
                            {!isPendingInvite && (
                              <span className="text-[11px] font-medium text-slate-400">
                                {inviteStatus}
                              </span>
                            )}
                          </div>

                          {isPendingInvite && item.invitationId && (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => acceptMutation.mutate(item.invitationId!)}
                                disabled={acceptMutation.isPending || declineMutation.isPending}
                                className="rounded-md bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                              >
                                Accept
                              </button>
                              <button
                                type="button"
                                onClick={() => declineMutation.mutate(item.invitationId!)}
                                disabled={acceptMutation.isPending || declineMutation.isPending}
                                className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-50"
                              >
                                Decline
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
