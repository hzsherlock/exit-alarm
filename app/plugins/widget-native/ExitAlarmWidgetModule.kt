package com.exitalarm.app

import android.content.Context
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager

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
}

class ExitAlarmWidgetPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(ExitAlarmWidgetModule(reactContext))

  override fun createViewManagers(
    reactContext: ReactApplicationContext,
  ): List<ViewManager<*, *>> = emptyList()
}
