package com.exitalarm.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.widget.RemoteViews

class ExitAlarmWidgetProvider : AppWidgetProvider() {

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
    const val PREFS_NAME = "exit_alarm_widget_prefs"
    const val KEY_TOTAL_USD = "total_usd"
    const val KEY_RISK_SCORE = "risk_score"
    const val KEY_RISK_SYMBOL = "risk_symbol"
    const val KEY_RISK_LEVEL = "risk_level"
    const val KEY_TOKEN_COUNT = "token_count"
    const val KEY_UPDATED_AT = "updated_at"

    fun refreshAll(context: Context) {
      val manager = AppWidgetManager.getInstance(context)
      val component = ComponentName(context, ExitAlarmWidgetProvider::class.java)
      val ids = manager.getAppWidgetIds(component)
      for (id in ids) {
        updateAppWidget(context, manager, id)
      }
    }

    private fun riskColor(score: Int): Int {
      return when {
        score >= 70 -> Color.parseColor("#EF4444")
        score >= 45 -> Color.parseColor("#F97316")
        score >= 20 -> Color.parseColor("#EAB308")
        else -> Color.parseColor("#22C55E")
      }
    }

    private fun updateAppWidget(
      context: Context,
      appWidgetManager: AppWidgetManager,
      appWidgetId: Int,
    ) {
      val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      val totalUsd = prefs.getString(KEY_TOTAL_USD, "$0.00") ?: "$0.00"
      val riskScore = prefs.getInt(KEY_RISK_SCORE, 0)
      val riskSymbol = prefs.getString(KEY_RISK_SYMBOL, "ALL SAFE") ?: "ALL SAFE"
      val riskLevel = prefs.getString(KEY_RISK_LEVEL, "LOW") ?: "LOW"
      val tokenCount = prefs.getInt(KEY_TOKEN_COUNT, 0)
      val updatedAt = prefs.getString(KEY_UPDATED_AT, "Live") ?: "Live"

      val color = riskColor(riskScore)
      val views = RemoteViews(context.packageName, R.layout.exit_alarm_widget)
      views.setTextViewText(R.id.widget_portfolio_value, totalUsd)
      views.setTextViewText(R.id.widget_risk_level, "$riskLevel · $riskScore/100")
      views.setTextColor(R.id.widget_risk_level, color)
      views.setTextViewText(R.id.widget_top_threat, riskSymbol)
      views.setTextColor(R.id.widget_top_threat, color)
      views.setTextViewText(
        R.id.widget_token_count,
        if (tokenCount > 0) "$tokenCount SPL watched" else "Tap to scan wallet",
      )
      views.setTextViewText(R.id.widget_updated_at, "Updated $updatedAt")

      val launchIntent = Intent(context, MainActivity::class.java).apply {
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
      }
      val pendingIntent = PendingIntent.getActivity(
        context,
        0,
        launchIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
      views.setOnClickPendingIntent(R.id.widget_root, pendingIntent)

      appWidgetManager.updateAppWidget(appWidgetId, views)
    }
  }
}
