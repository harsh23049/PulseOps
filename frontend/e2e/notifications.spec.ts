import { expect, test } from '@playwright/test';

test.describe('In-App Notifications & Invitation Actions E2E', () => {
  test('displays unread count, loads notifications, supports mark-all-read, accept, decline, and error states', async ({
    page,
  }) => {
    const user = {
      id: '00000000-0000-4000-8000-000000000099',
      name: 'Notif E2E User',
      email: 'notif-e2e@example.com',
      emailVerified: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const inv1Id = '11111111-1111-4111-8111-111111111111';
    const inv2Id = '22222222-2222-4222-8222-222222222222';
    const ws1Id = '33333333-3333-4333-8333-333333333333';

    let unreadCount = 2;
    let notifications = [
      {
        id: 'aaaa1111-1111-4111-8111-111111111111',
        userId: user.id,
        type: 'WORKSPACE_INVITATION',
        title: 'Invitation to Acme Prod',
        message: 'Alice invited you to join Acme Prod as ADMIN.',
        invitationId: inv1Id,
        readAt: null as string | null,
        createdAt: new Date().toISOString(),
        metadata: {
          invitationId: inv1Id,
          workspaceId: ws1Id,
          workspaceName: 'Acme Prod',
          workspaceSlug: 'acme-prod',
          inviterName: 'Alice',
          role: 'ADMIN',
          status: 'PENDING',
        },
      },
      {
        id: 'bbbb2222-2222-4222-8222-222222222222',
        userId: user.id,
        type: 'WORKSPACE_INVITATION',
        title: 'Invitation to Beta Labs',
        message: 'Bob invited you to join Beta Labs as MEMBER.',
        invitationId: inv2Id,
        readAt: null as string | null,
        createdAt: new Date().toISOString(),
        metadata: {
          invitationId: inv2Id,
          workspaceId: '44444444-4444-4444-8444-444444444444',
          workspaceName: 'Beta Labs',
          workspaceSlug: 'beta-labs',
          inviterName: 'Bob',
          role: 'MEMBER',
          status: 'PENDING',
        },
      },
    ];

    await page.route('**/api/v1/auth/refresh', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: { user, accessToken: 'mocked.jwt.token' },
        }),
      }),
    );

    await page.route('**/api/v1/auth/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { user } }),
      }),
    );

    await page.route('**/api/v1/workspaces', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { workspaces: [] } }),
      }),
    );

    await page.route('**/api/v1/notifications/unread-count', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { unreadCount } }),
      }),
    );

    await page.route('**/api/v1/notifications?*', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { notifications } }),
      }),
    );

    await page.route(`**/api/v1/invitations/${inv2Id}/decline`, (route) => {
      unreadCount = 1;
      notifications = notifications.map((n) =>
        n.invitationId === inv2Id
          ? {
              ...n,
              readAt: new Date().toISOString(),
              metadata: { ...n.metadata, status: 'DECLINED' },
            }
          : n,
      );
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { declined: true, invitationId: inv2Id } }),
      });
    });

    await page.route(`**/api/v1/invitations/${inv1Id}/accept`, (route) =>
      route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({
          success: false,
          error: {
            code: 'INVITATION_ALREADY_ACCEPTED',
            message: 'Invitation has already been accepted',
          },
        }),
      }),
    );

    await page.route('**/api/v1/notifications/read-all', (route) => {
      unreadCount = 0;
      notifications = notifications.map((n) => ({ ...n, readAt: new Date().toISOString() }));
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, data: { updatedCount: 1 } }),
      });
    });

    await page.goto('/dashboard');

    const badge = page.getByTestId('unread-notification-badge');
    await expect(badge).toHaveText('2');

    // Open notification panel
    await page.getByRole('button', { name: 'Notifications' }).click();
    const dialog = page.getByRole('dialog', { name: 'Notifications panel' });
    await expect(dialog).toContainText('Invitation to Acme Prod');
    await expect(dialog).toContainText('Invitation to Beta Labs');

    // Decline Beta Labs invitation
    await dialog.getByRole('button', { name: 'Decline' }).nth(1).click();
    await expect(dialog).toContainText('Invitation declined');
    await expect(badge).toHaveText('1');

    // Error state on Accept failure
    await dialog.getByRole('button', { name: 'Accept' }).first().click();
    await expect(dialog.getByRole('alert')).toContainText('Invitation has already been accepted');

    // Mark all as read clears badge
    await dialog.getByRole('button', { name: 'Mark all as read' }).click();
    await expect(badge).toHaveCount(0);
  });
});
