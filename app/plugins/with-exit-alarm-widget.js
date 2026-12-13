const fs = require('node:fs')
const path = require('node:path')
const {
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withGradleProperties,
  withMainApplication,
} = require('expo/config-plugins')

function withExitAlarmWidget(config) {
  // 1. Copy native Kotlin widgets, WorkManager background monitor & XML resources into android/app/src/main
  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const projectRoot = modConfig.modRequest.projectRoot
      const androidMain = path.join(modConfig.modRequest.platformProjectRoot, 'app', 'src', 'main')
      const srcDir = path.join(projectRoot, 'plugins', 'widget-native')

      const copies = [
        ['ExitAlarmWidgetProvider.kt', path.join('java', 'com', 'exitalarm', 'app', 'ExitAlarmWidgetProvider.kt')],
        ['ExitAlarmPanicWidgetProvider.kt', path.join('java', 'com', 'exitalarm', 'app', 'ExitAlarmPanicWidgetProvider.kt')],
        ['ExitAlarmWidgetModule.kt', path.join('java', 'com', 'exitalarm', 'app', 'ExitAlarmWidgetModule.kt')],
        ['ExitAlarmBackgroundWorker.kt', path.join('java', 'com', 'exitalarm', 'app', 'ExitAlarmBackgroundWorker.kt')],
        ['widget_bg.xml', path.join('res', 'drawable', 'widget_bg.xml')],
        ['panic_widget_bg.xml', path.join('res', 'drawable', 'panic_widget_bg.xml')],
        ['exit_alarm_widget.xml', path.join('res', 'layout', 'exit_alarm_widget.xml')],
        ['exit_alarm_panic_widget.xml', path.join('res', 'layout', 'exit_alarm_panic_widget.xml')],
        ['exit_alarm_widget_info.xml', path.join('res', 'xml', 'exit_alarm_widget_info.xml')],
        ['exit_alarm_panic_widget_info.xml', path.join('res', 'xml', 'exit_alarm_panic_widget_info.xml')],
      ]

      for (const [srcFile, relDest] of copies) {
        const from = path.join(srcDir, srcFile)
        const to = path.join(androidMain, relDest)
        if (fs.existsSync(from)) {
          fs.mkdirSync(path.dirname(to), { recursive: true })
          fs.copyFileSync(from, to)
        }
      }

      // Preserve native Kotlin widget & WorkManager classes under R8 minification (check each rule individually)
      const proguardPath = path.join(modConfig.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro')
      if (fs.existsSync(proguardPath)) {
        const current = fs.readFileSync(proguardPath, 'utf8')
        const requiredRules = [
          '-keep class com.exitalarm.app.ExitAlarmBackgroundWorker { *; }',
          '-keep class com.exitalarm.app.ExitAlarmWidgetModule { *; }',
          '-keep class com.exitalarm.app.ExitAlarmWidgetProvider { *; }',
          '-keep class com.exitalarm.app.ExitAlarmPanicWidgetProvider { *; }',
          '-keep class com.exitalarm.app.ExitAlarmWidgetPackage { *; }',
          '-keep class androidx.work.** { *; }',
          '-keep class * extends androidx.work.Worker { *; }',
          '-keep class * extends androidx.work.ListenableWorker { *; }',
          '-keep class * extends androidx.work.InputMerger { *; }',
          '-keep class * extends androidx.room.RoomDatabase { *; }',
          '-keep class androidx.room.** { *; }',
          '-keep class * implements androidx.startup.Initializer { *; }',
          '-keep class androidx.startup.** { *; }',
          '-keep class com.solana.mobilewalletadapter.** { *; }',
        ]
        const missingRules = requiredRules.filter((rule) => !current.includes(rule))
        if (missingRules.length > 0) {
          const header = current.includes('# Exit Alarm native Kotlin widget')
            ? ''
            : '\n# Exit Alarm native Kotlin widget & WorkManager background monitor'
          const addition = `${header}\n${missingRules.join('\n')}\n`
          fs.writeFileSync(proguardPath, current.trimEnd() + '\n' + addition, 'utf8')
        }
      }

      return modConfig
    },
  ])

  // 2. Register ExitAlarmWidgetPackage in MainApplication.kt
  config = withMainApplication(config, (modConfig) => {
    if (!modConfig.modResults.contents.includes('ExitAlarmWidgetPackage()')) {
      modConfig.modResults.contents = modConfig.modResults.contents.replace(
        'PackageList(this).packages.apply {',
        'PackageList(this).packages.apply {\n          add(ExitAlarmWidgetPackage())',
      )
    }
    return modConfig
  })

  // 3. Register AppWidgetProvider receivers, Share-Sheet intent-filter & permissions in AndroidManifest.xml
  config = withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest
    manifest['uses-permission'] = manifest['uses-permission'] || []
    for (const perm of [
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.RECEIVE_BOOT_COMPLETED',
      'android.permission.VIBRATE',
    ]) {
      if (!manifest['uses-permission'].some((p) => p.$?.['android:name'] === perm)) {
        manifest['uses-permission'].push({ $: { 'android:name': perm } })
      }
    }

    const app = manifest.application?.[0]
    if (!app) return modConfig
    app.receiver = app.receiver || []

    const widgetReceivers = [
      {
        name: '.ExitAlarmWidgetProvider',
        label: 'Exit Alarm Shield',
        resource: '@xml/exit_alarm_widget_info',
      },
      {
        name: '.ExitAlarmPanicWidgetProvider',
        label: 'Exit Alarm Panic Pulse',
        resource: '@xml/exit_alarm_panic_widget_info',
      },
    ]

    for (const widget of widgetReceivers) {
      const exists = app.receiver.some((r) => r.$?.['android:name'] === widget.name)
      if (!exists) {
        app.receiver.push({
          $: {
            'android:name': widget.name,
            'android:exported': 'true',
            'android:label': widget.label,
          },
          'intent-filter': [
            {
              action: [{ $: { 'android:name': 'android.appwidget.action.APPWIDGET_UPDATE' } }],
            },
          ],
          'meta-data': [
            {
              $: {
                'android:name': 'android.appwidget.provider',
                'android:resource': widget.resource,
              },
            },
          ],
        })
      }
    }

    // Add idempotent ACTION_SEND text/plain Share-Sheet intent-filter to .MainActivity
    app.activity = app.activity || []
    const mainActivity = app.activity.find(
      (a) =>
        a.$?.['android:name'] === '.MainActivity' ||
        a.$?.['android:name'] === 'com.exitalarm.app.MainActivity',
    )
    if (mainActivity) {
      mainActivity['intent-filter'] = mainActivity['intent-filter'] || []
      const hasSendFilter = mainActivity['intent-filter'].some((f) =>
        (f.action || []).some((act) => act.$?.['android:name'] === 'android.intent.action.SEND'),
      )
      if (!hasSendFilter) {
        mainActivity['intent-filter'].push({
          action: [{ $: { 'android:name': 'android.intent.action.SEND' } }],
          category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }],
          data: [{ $: { 'android:mimeType': 'text/plain' } }],
        })
      }
    }

    return modConfig
  })

  // 4. Add WorkManager dependency, Windows CMake path fixes & env-var release signing config
  config = withAppBuildGradle(config, (modConfig) => {
    let contents = modConfig.modResults.contents

    if (!contents.includes('CMAKE_OBJECT_PATH_MAX')) {
      contents = contents.replace(
        /versionName\s+"[^"]+"/,
        (match) =>
          `${match}\n        externalNativeBuild {\n            cmake {\n                arguments "-DCMAKE_OBJECT_PATH_MAX=240"\n            }\n        }`,
      )
    }

    if (!contents.includes('buildStagingDirectory')) {
      contents = contents.replace(
        /\n(\s*)signingConfigs\s*\{/,
        '\n    externalNativeBuild {\n        cmake {\n            buildStagingDirectory file("../../../x")\n        }\n    }\n$1signingConfigs {',
      )
    }

    if (!contents.includes('EXIT_ALARM_RELEASE_STORE_FILE')) {
      contents = contents.replace(
        /(signingConfigs\s*\{\s*debug\s*\{[\s\S]*?\})\s*(\})/,
        `$1\n        release {\n            def releaseStoreFile = System.getenv("EXIT_ALARM_RELEASE_STORE_FILE")\n            if (releaseStoreFile != null && !releaseStoreFile.trim().isEmpty()) {\n                storeFile file(releaseStoreFile)\n                storePassword System.getenv("EXIT_ALARM_RELEASE_STORE_PASSWORD") ?: ""\n                keyAlias System.getenv("EXIT_ALARM_RELEASE_KEY_ALIAS") ?: ""\n                keyPassword System.getenv("EXIT_ALARM_RELEASE_KEY_PASSWORD") ?: ""\n            }\n        }\n    $2`,
      )
    }

    if (!contents.includes('hasReleaseKeystore')) {
      contents = contents.replace(
        /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/,
        `$1def hasReleaseKeystore = System.getenv("EXIT_ALARM_RELEASE_STORE_FILE") != null && file(System.getenv("EXIT_ALARM_RELEASE_STORE_FILE")).exists()\n            signingConfig hasReleaseKeystore ? signingConfigs.release : signingConfigs.debug`,
      )
    }

    if (!contents.includes('androidx.work:work-runtime-ktx')) {
      contents = contents.replace(
        'implementation("com.facebook.react:react-android")',
        'implementation("com.facebook.react:react-android")\n    implementation("androidx.work:work-runtime-ktx:2.10.0")',
      )
    }

    modConfig.modResults.contents = contents
    return modConfig
  })

  // 5. Ensure R8 minification stays enabled on fresh Expo prebuilds
  config = withGradleProperties(config, (modConfig) => {
    const existing = modConfig.modResults.find(
      (item) => item.type === 'property' && item.key === 'android.enableMinifyInReleaseBuilds',
    )
    if (existing) {
      existing.value = 'true'
    } else {
      modConfig.modResults.push({
        type: 'property',
        key: 'android.enableMinifyInReleaseBuilds',
        value: 'true',
      })
    }
    return modConfig
  })

  return config
}

module.exports = withExitAlarmWidget
