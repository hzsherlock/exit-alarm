package com.exitalarm.app

import android.app.Activity
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager
import java.util.concurrent.TimeUnit

class ExitAlarmWidgetModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext), ActivityEventListener {

  @Volatile
  private var pendingSharedText: String? = null

  init {
    reactContext.addActivityEventListener(this)
  }

  override fun getName(): String = "ExitAlarmWidget"

  override fun onActivityResult(
    activity: Activity,
    requestCode: Int,
    resultCode: Int,
    data: Intent?,
  ) {
    // No-op
  }

  override fun onNewIntent(intent: Intent) {
    if (Intent.ACTION_SEND == intent.action && intent.type?.startsWith("text/") == true) {
      val shared = intent.getStringExtra(Intent.EXTRA_TEXT)?.trim()
      if (!shared.isNullOrEmpty()) {
        pendingSharedText = shared
        intent.removeExtra(Intent.EXTRA_TEXT)
        try {
          reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("ExitAlarmSharedText", shared)
        } catch (_: Exception) {
          // JS runtime may not be ready yet; JS will read pendingSharedText on mount/resume
        }
      }
    }
  }

  @ReactMethod
  fun updateWidget(
    totalUsdFormatted: String,
    highestRiskScore: Int,
    highestRiskSymbol: String,
    highestRiskLevel: String,
    tokenCount: Int,
    updatedLabel: String,
    highestRiskMint: String,
    criticalCount: Int,
    demoMode: Boolean,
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
      .putString(ExitAlarmWidgetProvider.KEY_TOP_MINT, highestRiskMint)
      .putInt(ExitAlarmWidgetProvider.KEY_CRITICAL_COUNT, criticalCount)
      .putBoolean(ExitAlarmWidgetProvider.KEY_DEMO_MODE, demoMode)
      .apply()

    ExitAlarmWidgetProvider.refreshAll(reactContext)
    ExitAlarmPanicWidgetProvider.refreshAll(reactContext)
  }

  @ReactMethod
  fun getSharedIntentText(promise: Promise) {
    try {
      val pending = pendingSharedText
      if (!pending.isNullOrEmpty()) {
        promise.resolve(pending)
        return
      }
      val intent = reactContext.currentActivity?.intent
      if (intent != null && Intent.ACTION_SEND == intent.action) {
        val text = intent.getStringExtra(Intent.EXTRA_TEXT)?.trim()
        if (!text.isNullOrEmpty()) {
          pendingSharedText = text
          promise.resolve(text)
          return
        }
      }
      promise.resolve("")
    } catch (_: Exception) {
      promise.resolve("")
    }
  }

  @ReactMethod
  fun clearSharedIntentText() {
    pendingSharedText = null
    try {
      reactContext.currentActivity?.intent?.removeExtra(Intent.EXTRA_TEXT)
    } catch (_: Exception) {
      // Non-fatal
    }
  }

  @ReactMethod
  fun getClipboardText(promise: Promise) {
    try {
      val clipboard = reactContext.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
      if (clipboard == null || !clipboard.hasPrimaryClip()) {
        promise.resolve("")
        return
      }
      val desc = clipboard.primaryClipDescription
      val isText = desc?.hasMimeType(ClipDescription.MIMETYPE_TEXT_PLAIN) == true ||
        desc?.hasMimeType(ClipDescription.MIMETYPE_TEXT_HTML) == true
      if (!isText) {
        promise.resolve("")
        return
      }
      val item = clipboard.primaryClip?.getItemAt(0)
      val text = item?.coerceToText(reactContext)?.toString()?.trim() ?: ""
      promise.resolve(text)
    } catch (_: Exception) {
      promise.resolve("")
    }
  }

  @ReactMethod
  fun configureBackgroundMonitor(
    apiBaseUrl: String,
    owner: String,
    demoMode: Boolean,
    enabled: Boolean,
    authToken: String = "",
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
      .putString(ExitAlarmBackgroundWorker.KEY_AUTH_TOKEN, authToken)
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
