package com.exitalarm.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.widget.RemoteViews

class ExitAlarmPanicWidgetProvider : AppWidgetProvider() {

  override fun onUpdate(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetIds: IntArray,
  ) {
    for (appWidgetId in appWidgetIds) {
      updateAppWidget(context, appWidgetManager, appWidgetId)
    }
  }

  companion object {
    fun refreshAll(context: Context) {
      val manager = AppWidgetManager.getInstance(context)
      val component = ComponentName(context, ExitAlarmPanicWidgetProvider::class.java)
      val ids = manager.getAppWidgetIds(component)
      for (id in ids) {
        updateAppWidget(context, manager, id)
      }
    }

    private fun updateAppWidget(
      context: Context,
      appWidgetManager: AppWidgetManager,
      appWidgetId: Int,
    ) {
      val prefs = context.getSharedPreferences(
        ExitAlarmWidgetProvider.PREFS_NAME,
        Context.MODE_PRIVATE,
      )
      val criticalCount = prefs.getInt(ExitAlarmWidgetProvider.KEY_CRITICAL_COUNT, 0)
      val riskScore = prefs.getInt(ExitAlarmWidgetProvider.KEY_RISK_SCORE, 0)
      val riskSymbol = prefs.getString(ExitAlarmWidgetProvider.KEY_RISK_SYMBOL, "ALL SAFE") ?: "ALL SAFE"
      val topMint = prefs.getString(ExitAlarmWidgetProvider.KEY_TOP_MINT, "") ?: ""

      val views = RemoteViews(context.packageName, R.layout.exit_alarm_panic_widget)

      when {
        criticalCount > 0 -> {
          views.setTextViewText(R.id.panic_widget_count, "$criticalCount CRITICAL")
          views.setTextColor(R.id.panic_widget_count, Color.parseColor("#EF4444"))
          views.setTextViewText(R.id.panic_widget_sub, "$riskSymbol · $riskScore/100")
        }
        riskScore >= 45 -> {
          views.setTextViewText(R.id.panic_widget_count, "HIGH RISK")
          views.setTextColor(R.id.panic_widget_count, Color.parseColor("#F97316"))
          views.setTextViewText(R.id.panic_widget_sub, "$riskSymbol · $riskScore/100")
        }
        else -> {
          views.setTextViewText(R.id.panic_widget_count, "SHIELD CLEAR")
          views.setTextColor(R.id.panic_widget_count, Color.parseColor("#22C55E"))
          views.setTextViewText(R.id.panic_widget_sub, "Tap for Panic Exit")
        }
      }

      val panicIntent = Intent(Intent.ACTION_VIEW, Uri.parse("exit-alarm://panic-exit")).apply {
        setPackage(context.packageName)
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
      }
      val pendingIntent = PendingIntent.getActivity(
        context,
        appWidgetId * 10 + 3,
        panicIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
      views.setOnClickPendingIntent(R.id.panic_widget_root, pendingIntent)

      appWidgetManager.updateAppWidget(appWidgetId, views)
    }
  }
}
