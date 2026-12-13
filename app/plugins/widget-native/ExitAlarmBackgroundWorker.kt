package com.exitalarm.app

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class ExitAlarmBackgroundWorker(
  appContext: Context,
  workerParams: WorkerParameters,
) : Worker(appContext, workerParams) {

  override fun doWork(): Result {
    val prefs = applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    val enabled = prefs.getBoolean(KEY_ENABLED, true)
    if (!enabled) {
      return Result.success()
    }

    val apiBase = (prefs.getString(KEY_API_BASE_URL, DEFAULT_API_BASE) ?: DEFAULT_API_BASE)
      .trimEnd('/')
    val owner = (prefs.getString(KEY_OWNER, "") ?: "").trim()
    val authToken = (prefs.getString(KEY_AUTH_TOKEN, "") ?: "").trim()
    val demoMode = prefs.getBoolean(KEY_DEMO_MODE, true)
    val effectiveDemoMode = demoMode || owner.isEmpty() || owner == "demo-watchlist"
    val lastSeenAlertId = prefs.getString(KEY_LAST_ALERT_ID, "") ?: ""

    var statusNote = "ok"
    val nowLabel = SimpleDateFormat("HH:mm", Locale.US).format(Date())

    try {
      // 1. Poll Cloudflare Worker /alerts for new server-side Cron or test rug alerts
      val canPollOwnerAlerts = owner.isNotEmpty() && (owner == "demo-watchlist" || authToken.isNotEmpty())
      if (canPollOwnerAlerts) {
        val encodedOwner = URLEncoder.encode(owner, "UTF-8")
        val bearer = if (owner == "demo-watchlist") null else authToken
        val alertsJson = httpGetJson("$apiBase/alerts?owner=$encodedOwner", bearer)
        if (alertsJson != null) {
          val alertsArr = alertsJson.optJSONArray("alerts")
          if (alertsArr != null && alertsArr.length() > 0) {
            val newestId = alertsArr.optJSONObject(0)?.optString("id", "") ?: ""
            val unseen = mutableListOf<JSONObject>()
            val scanLimit = if (lastSeenAlertId.isEmpty()) 1 else minOf(alertsArr.length(), 10)
            for (i in 0 until scanLimit) {
              val item = alertsArr.optJSONObject(i) ?: continue
              val id = item.optString("id", "")
              if (id.isEmpty() || id == lastSeenAlertId) break
              unseen.add(item)
            }

            if (unseen.isNotEmpty()) {
              val toDisplay = unseen.take(3).reversed()
              for (alert in toDisplay) {
                val alertId = alert.optString("id", "")
                val mint = alert.optString("mint", "")
                val symbol = alert.optString("symbol", "TOKEN")
                val title = alert.optString("title", "RUG ALARM: $symbol")
                val body = alert.optString(
                  "body",
                  "High-risk liquidity or dump signal detected. Tap to Exit to USDC. (Data by CoinGecko API)",
                )
                val riskScore = alert.optInt("riskScore", 85)
                val priceUsd = alert.optDouble("priceUsd", 0.0)

                fireNativeRugNotification(
                  context = applicationContext,
                  alertId = alertId,
                  mint = mint,
                  symbol = symbol,
                  title = title,
                  body = body,
                  riskScore = riskScore,
                  priceUsd = priceUsd,
                  demoMode = effectiveDemoMode,
                )
              }

              if (unseen.size > 3) {
                val extraCount = unseen.size - 3
                fireNativeRugNotification(
                  context = applicationContext,
                  alertId = "summary-$newestId",
                  mint = "",
                  symbol = "ALERTS",
                  title = "Exit Alarm: +$extraCount more risk alerts",
                  body = "Tap to review all ${unseen.size} new alerts detected in the background. (Data by CoinGecko API)",
                  riskScore = 85,
                  priceUsd = 0.0,
                  demoMode = effectiveDemoMode,
                )
              }

              if (newestId.isNotEmpty()) {
                prefs.edit().putString(KEY_LAST_ALERT_ID, newestId).apply()
              }
              val latestSymbol = unseen.first().optString("symbol", "TOKEN")
              val latestScore = unseen.first().optInt("riskScore", 85)
              statusNote = "alert_fired:$latestSymbol($latestScore)x${unseen.size}"
            }
          }
        }
      }

      // 2. Refresh 4x2 Android Home-Screen Widget in background even while app is closed
      val portfolioUrl = if (!effectiveDemoMode) {
        val encodedOwner = URLEncoder.encode(owner, "UTF-8")
        "$apiBase/portfolio?owner=$encodedOwner"
      } else {
        "$apiBase/portfolio?demo=true"
      }
      val portfolioJson = httpGetJson(portfolioUrl)
      if (portfolioJson != null) {
        val totalUsd = portfolioJson.optDouble("totalUsdValue", 0.0)
        val highestRiskScore = portfolioJson.optInt("highestRiskScore", 0)
        val tokensArr = portfolioJson.optJSONArray("tokens")
        val tokenCount = tokensArr?.length() ?: 0
        var topSymbol = "ALL SAFE"
        var topLevel = "LOW"
        var topMint = portfolioJson.optString("highestRiskMint", "")
        if (topMint == "null") topMint = ""
        if (tokensArr != null && tokenCount > 0) {
          val first = tokensArr.optJSONObject(0)
          if (first != null) {
            topSymbol = first.optString("symbol", "ALL SAFE")
            topLevel = first.optJSONObject("risk")?.optString("level", "LOW") ?: "LOW"
            if (topMint.isEmpty()) {
              topMint = first.optString("mint", "")
            }
          }
        }
        val criticalCount = if (portfolioJson.has("criticalCount") && !portfolioJson.isNull("criticalCount")) {
          portfolioJson.optInt("criticalCount", 0)
        } else {
          var count = 0
          if (tokensArr != null) {
            for (i in 0 until tokensArr.length()) {
              val score = tokensArr.optJSONObject(i)?.optJSONObject("risk")?.optInt("score", 0) ?: 0
              if (score >= 70) count++
            }
          }
          count
        }

        val widgetPrefs = applicationContext.getSharedPreferences(
          ExitAlarmWidgetProvider.PREFS_NAME,
          Context.MODE_PRIVATE,
        )
        widgetPrefs.edit()
          .putString(ExitAlarmWidgetProvider.KEY_TOTAL_USD, formatCompactUsd(totalUsd))
          .putInt(ExitAlarmWidgetProvider.KEY_RISK_SCORE, highestRiskScore)
          .putString(ExitAlarmWidgetProvider.KEY_RISK_SYMBOL, topSymbol)
          .putString(ExitAlarmWidgetProvider.KEY_RISK_LEVEL, topLevel)
          .putInt(ExitAlarmWidgetProvider.KEY_TOKEN_COUNT, tokenCount)
          .putString(ExitAlarmWidgetProvider.KEY_UPDATED_AT, nowLabel)
          .putString(ExitAlarmWidgetProvider.KEY_TOP_MINT, topMint)
          .putInt(ExitAlarmWidgetProvider.KEY_CRITICAL_COUNT, criticalCount)
          .putBoolean(ExitAlarmWidgetProvider.KEY_DEMO_MODE, effectiveDemoMode)
          .apply()

        ExitAlarmWidgetProvider.refreshAll(applicationContext)
        ExitAlarmPanicWidgetProvider.refreshAll(applicationContext)
      }

      prefs.edit()
        .putString(KEY_LAST_CHECK_AT, SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(Date()))
        .putString(KEY_LAST_CHECK_STATUS, statusNote)
        .apply()

      return Result.success()
    } catch (e: Exception) {
      prefs.edit()
        .putString(KEY_LAST_CHECK_AT, SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(Date()))
        .putString(KEY_LAST_CHECK_STATUS, "retry:${e.javaClass.simpleName}")
        .apply()
      return Result.retry()
    }
  }

  private fun httpGetJson(urlString: String, bearerToken: String? = null): JSONObject? {
    val conn = (URL(urlString).openConnection() as HttpURLConnection).apply {
      requestMethod = "GET"
      connectTimeout = 8000
      readTimeout = 8000
      setRequestProperty("Accept", "application/json")
      setRequestProperty("User-Agent", "ExitAlarm-Android-WorkManager/1.1.0")
      if (!bearerToken.isNullOrEmpty()) {
        setRequestProperty("Authorization", "Bearer $bearerToken")
      }
    }
    return try {
      val code = conn.responseCode
      if (code in 200..299) {
        val body = BufferedReader(InputStreamReader(conn.inputStream)).use { it.readText() }
        if (body.isNotBlank()) JSONObject(body) else null
      } else {
        null
      }
    } finally {
      conn.disconnect()
    }
  }

  private fun formatCompactUsd(value: Double): String {
    return when {
      value >= 1_000_000.0 -> String.format(Locale.US, "$%.2fM", value / 1_000_000.0)
      value >= 1_000.0 -> String.format(Locale.US, "$%.2fK", value / 1_000.0)
      else -> String.format(Locale.US, "$%.2f", value)
    }
  }

  private fun fireNativeRugNotification(
    context: Context,
    alertId: String,
    mint: String,
    symbol: String,
    title: String,
    body: String,
    riskScore: Int,
    priceUsd: Double,
    demoMode: Boolean,
  ) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val granted = ContextCompat.checkSelfPermission(
        context,
        Manifest.permission.POST_NOTIFICATIONS,
      ) == PackageManager.PERMISSION_GRANTED
      if (!granted) return
    }

    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(
        CHANNEL_ID,
        "Exit Alarm Rug Alerts",
        NotificationManager.IMPORTANCE_HIGH,
      ).apply {
        description = "High-priority background rug-pull alarms (Data by CoinGecko API)"
        enableVibration(true)
        vibrationPattern = longArrayOf(0, 350, 150, 350, 150, 500)
      }
      manager.createNotificationChannel(channel)
    }

    val safeMint = Uri.encode(mint)
    val safeSym = Uri.encode(symbol)
    val demoAmpSuffix = if (demoMode) "&programType=demo-watchlist" else ""
    val demoQuerySuffix = if (demoMode) "?programType=demo-watchlist" else ""
    val exitUri = Uri.parse(
      "exit-alarm://exit/$safeMint?symbol=$safeSym&priceUsd=$priceUsd&riskScore=$riskScore&pct=100$demoAmpSuffix",
    )
    val deepLink = if (mint.isNotEmpty()) {
      exitUri
    } else {
      Uri.parse("exit-alarm://alerts")
    }

    val intent = Intent(Intent.ACTION_VIEW, deepLink).apply {
      setPackage(context.packageName)
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }

    val pendingIntent = PendingIntent.getActivity(
      context,
      alertId.hashCode(),
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    val builder = NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(R.mipmap.ic_launcher)
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setCategory(NotificationCompat.CATEGORY_ALARM)
      .setAutoCancel(true)
      .setDefaults(NotificationCompat.DEFAULT_ALL)
      .setContentIntent(pendingIntent)

    if (mint.isNotEmpty()) {
      val exitActionIntent = Intent(Intent.ACTION_VIEW, exitUri).apply {
        setPackage(context.packageName)
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
      }
      val exitActionPending = PendingIntent.getActivity(
        context,
        alertId.hashCode() + 1,
        exitActionIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
      builder.addAction(0, "⚡ Exit 100% USDC", exitActionPending)

      val riskUri = Uri.parse("exit-alarm://token/$safeMint$demoQuerySuffix")
      val riskActionIntent = Intent(Intent.ACTION_VIEW, riskUri).apply {
        setPackage(context.packageName)
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
      }
      val riskActionPending = PendingIntent.getActivity(
        context,
        alertId.hashCode() + 2,
        riskActionIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
      builder.addAction(0, "📊 Risk Proof", riskActionPending)
    }

    manager.notify(alertId.hashCode(), builder.build())
  }

  companion object {
    const val PREFS_NAME = "exit_alarm_bg_prefs"
    const val KEY_API_BASE_URL = "api_base_url"
    const val KEY_OWNER = "owner"
    const val KEY_AUTH_TOKEN = "auth_token"
    const val KEY_DEMO_MODE = "demo_mode"
    const val KEY_ENABLED = "enabled"
    const val KEY_LAST_ALERT_ID = "last_seen_alert_id"
    const val KEY_LAST_CHECK_AT = "last_check_at"
    const val KEY_LAST_CHECK_STATUS = "last_check_status"
    const val DEFAULT_API_BASE = "https://exit-alarm-api.exit-alarm-eymen.workers.dev"
    const val CHANNEL_ID = "exit-alarm-rug-alerts"
    const val PERIODIC_WORK_NAME = "exit_alarm_periodic_monitor"
    const val ONESHOT_WORK_NAME = "exit_alarm_oneshot_wakeup"
  }
}
