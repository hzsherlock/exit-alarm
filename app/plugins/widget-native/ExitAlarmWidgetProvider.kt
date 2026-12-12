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
    const val KEY_TOP_MINT = "top_mint"
    const val KEY_CRITICAL_COUNT = "critical_count"
    const val KEY_DEMO_MODE = "demo_mode"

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
      val topMint = prefs.getString(KEY_TOP_MINT, "") ?: ""
      val demoMode = prefs.getBoolean(KEY_DEMO_MODE, false)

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
      val portfolioPendingIntent = PendingIntent.getActivity(
        context,
        appWidgetId * 10 + 1,
        launchIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
      views.setOnClickPendingIntent(R.id.widget_root, portfolioPendingIntent)
      views.setOnClickPendingIntent(R.id.widget_portfolio_box, portfolioPendingIntent)

      val threatUri = if (topMint.isNotEmpty() && riskScore >= 45) {
        val demoSuffix = if (demoMode) "&programType=demo-watchlist" else ""
        Uri.parse(
          "exit-alarm://exit/${Uri.encode(topMint)}?symbol=${Uri.encode(riskSymbol)}&riskScore=$riskScore&pct=100$demoSuffix",
        )
      } else {
        Uri.parse("exit-alarm://radar")
      }
      val threatIntent = Intent(Intent.ACTION_VIEW, threatUri).apply {
        setPackage(context.packageName)
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
      }
      val threatPendingIntent = PendingIntent.getActivity(
        context,
        appWidgetId * 10 + 2,
        threatIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
      views.setOnClickPendingIntent(R.id.widget_threat_box, threatPendingIntent)

      appWidgetManager.updateAppWidget(appWidgetId, views)
    }
  }
}
