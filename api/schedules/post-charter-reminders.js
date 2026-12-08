import { handleSchedule } from '@vercel/schedules';
import reminderEngine from '../../lib/post-charter-reminders.js';

export const POST = handleSchedule(async (metadata) => {
  const result = await reminderEngine.runPostCharterReminderCheck({
    executionId: metadata?.executionId || ''
  });
  console.log('[schedule:post-charter-reminders]', JSON.stringify({
    executionId: metadata?.executionId,
    scheduledAt: metadata?.scheduledAt,
    overdue_count: result?.overdue_count ?? 0,
    alerts_sent_count: result?.alerts_sent_count ?? 0,
    skipped: result?.skipped || false
  }));
});
