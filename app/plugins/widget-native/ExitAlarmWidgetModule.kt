package com.exitalarm.app

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import java.util.concurrent.TimeUnit

class ExitAlarmWidgetModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "ExitAlarmWidget"

  @ReactMethod
  fun updateWidget(
    totalUsdFormatted: String,
    highestRiskScore: Int,
    highestRiskSymbol: String,
    highestRiskLevel: String,
    tokenCount: Int,
    updatedLabel: String,
  ) {
    val prefs = reactContext.getSharedPreferences(
      ExitAlarmWidgetProvider.PREFS_NAME,
      Context.MODE_PRIVATE,
    )
    prefs.edit()
      .putString(ExitAlarmWidgetProvider.KEY_TOTAL_USD, totalUsdFormatted)
      .putInt(ExitAlarmWidgetProvider.KEY_RISK_SCORE, highestRiskScore)
      .putString(ExitAlarmWidgetProvider.KEY_RISK_SYMBOL, highestRiskSymbol)
      .putString(ExitAlarmWidgetProvider.KEY_RISK_LEVEL, highestRiskLevel)
      .putInt(ExitAlarmWidgetProvider.KEY_TOKEN_COUNT, tokenCount)
      .putString(ExitAlarmWidgetProvider.KEY_UPDATED_AT, updatedLabel)
      .apply()

    ExitAlarmWidgetProvider.refreshAll(reactContext)
  }

  @ReactMethod
  fun configureBackgroundMonitor(
    apiBaseUrl: String,
    owner: String,
    demoMode: Boolean,
    enabled: Boolean,
  ) {
    val prefs = reactContext.getSharedPreferences(
      ExitAlarmBackgroundWorker.PREFS_NAME,
      Context.MODE_PRIVATE,
    )
    prefs.edit()
      .putString(ExitAlarmBackgroundWorker.KEY_API_BASE_URL, apiBaseUrl)
      .putString(ExitAlarmBackgroundWorker.KEY_OWNER, owner)
      .putBoolean(ExitAlarmBackgroundWorker.KEY_DEMO_MODE, demoMode)
      .putBoolean(ExitAlarmBackgroundWorker.KEY_ENABLED, enabled)
      .apply()

    val wm = WorkManager.getInstance(reactContext)
    if (enabled) {
      val constraints = Constraints.Builder()
        .setRequiredNetworkType(NetworkType.CONNECTED)
        .build()
      val periodic = PeriodicWorkRequestBuilder<ExitAlarmBackgroundWorker>(
        15,
        TimeUnit.MINUTES,
      )
        .setConstraints(constraints)
        .build()
      wm.enqueueUniquePeriodicWork(
        ExitAlarmBackgroundWorker.PERIODIC_WORK_NAME,
        ExistingPeriodicWorkPolicy.UPDATE,
        periodic,
      )
    } else {
      wm.cancelUniqueWork(ExitAlarmBackgroundWorker.PERIODIC_WORK_NAME)
    }
  }

  @ReactMethod
  fun scheduleBackgroundCheckNow(delaySeconds: Int) {
    val constraints = Constraints.Builder()
      .setRequiredNetworkType(NetworkType.CONNECTED)
      .build()
    val req = OneTimeWorkRequestBuilder<ExitAlarmBackgroundWorker>()
      .setConstraints(constraints)
      .setInitialDelay(delaySeconds.toLong().coerceAtLeast(1L), TimeUnit.SECONDS)
      .build()
    WorkManager.getInstance(reactContext).enqueueUniqueWork(
      ExitAlarmBackgroundWorker.ONESHOT_WORK_NAME,
      ExistingWorkPolicy.REPLACE,
      req,
    )
  }

  @ReactMethod
  fun getBackgroundMonitorStatus(promise: Promise) {
    try {
      val prefs = reactContext.getSharedPreferences(
        ExitAlarmBackgroundWorker.PREFS_NAME,
        Context.MODE_PRIVATE,
      )
      val map = Arguments.createMap().apply {
        putBoolean("enabled", prefs.getBoolean(ExitAlarmBackgroundWorker.KEY_ENABLED, false))
        putString("owner", prefs.getString(ExitAlarmBackgroundWorker.KEY_OWNER, "") ?: "")
        putString("lastCheckAt", prefs.getString(ExitAlarmBackgroundWorker.KEY_LAST_CHECK_AT, "") ?: "")
        putString("lastCheckStatus", prefs.getString(ExitAlarmBackgroundWorker.KEY_LAST_CHECK_STATUS, "idle") ?: "idle")
        putString("lastAlertId", prefs.getString(ExitAlarmBackgroundWorker.KEY_LAST_ALERT_ID, "") ?: "")
      }
      promise.resolve(map)
    } catch (e: Exception) {
      promise.reject("BG_STATUS_ERROR", e.message, e)
    }
  }
}

class ExitAlarmWidgetPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(ExitAlarmWidgetModule(reactContext))

  override fun createViewManagers(
    reactContext: ReactApplicationContext,
  ): List<ViewManager<*, *>> = emptyList()
}
