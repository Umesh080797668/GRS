package lk.gov.grs.mobile

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import org.json.JSONArray
import org.json.JSONObject

/**
 * Revisit reminders with the platform AlarmManager: no new dependency and no exact-alarm permission.
 * Android may deliver them a few minutes late. The list is kept so it survives a restart.
 */
object RevisitReminders {
    private const val PREFS = "grs_revisit_reminders"
    private const val KEY = "list"
    private const val CHANNEL_ID = "revisits"
    private const val MAX = 100

    fun set(context: Context, reminders: List<Map<String, Any?>>) {
        val alarms = context.getSystemService(AlarmManager::class.java)
        stored(context).forEach { alarms.cancel(pending(context, it)) }
        val list = JSONArray()
        reminders.take(MAX).forEach { list.put(JSONObject(it)) }
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY, list.toString())
                .apply()
        schedule(context)
    }

    fun schedule(context: Context) {
        val alarms = context.getSystemService(AlarmManager::class.java)
        val now = System.currentTimeMillis()
        stored(context).filter { it.getLong("at") > now }.forEach {
            alarms.setAndAllowWhileIdle(
                    AlarmManager.RTC_WAKEUP,
                    it.getLong("at"),
                    pending(context, it)
            )
        }
    }

    fun show(context: Context, id: String, title: String, body: String) {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, title, NotificationManager.IMPORTANCE_DEFAULT)
        )
        val open =
                context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
                    PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE)
                }
        val notification =
                Notification.Builder(context, CHANNEL_ID)
                        .setSmallIcon(android.R.drawable.ic_popup_reminder)
                        .setContentTitle(title)
                        .setContentText(body)
                        .setContentIntent(open)
                        .setAutoCancel(true)
                        .build()
        manager.notify(id.hashCode(), notification)
    }

    private fun stored(context: Context): List<JSONObject> {
        val raw =
                context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
                        ?: return emptyList()
        val list = JSONArray(raw)
        return (0 until list.length()).map { list.getJSONObject(it) }
    }

    private fun pending(context: Context, reminder: JSONObject): PendingIntent {
        val id = reminder.getString("id")
        val intent =
                Intent(context, RevisitReceiver::class.java)
                        .setAction("lk.gov.grs.REVISIT.$id")
                        .putExtra("id", id)
                        .putExtra("title", reminder.getString("title"))
                        .putExtra("body", reminder.getString("body"))
        return PendingIntent.getBroadcast(
                context,
                id.hashCode(),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }
}

/** Shows a due reminder, and sets the alarms again after a restart or an app update. */
class RevisitReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED -> RevisitReminders.schedule(context)
            else ->
                    RevisitReminders.show(
                            context,
                            intent.getStringExtra("id") ?: return,
                            intent.getStringExtra("title") ?: return,
                            intent.getStringExtra("body") ?: ""
                    )
        }
    }
}
