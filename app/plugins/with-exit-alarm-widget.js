const fs = require('node:fs')
const path = require('node:path')
const { withAndroidManifest, withAppBuildGradle, withDangerousMod, withMainApplication } = require('expo/config-plugins')

function withExitAlarmWidget(config) {
  // 1. Copy native Kotlin widget, WorkManager background monitor & XML resources into android/app/src/main
  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const projectRoot = modConfig.modRequest.projectRoot
      const androidMain = path.join(modConfig.modRequest.platformProjectRoot, 'app', 'src', 'main')
      const srcDir = path.join(projectRoot, 'plugins', 'widget-native')

      const copies = [
        ['ExitAlarmWidgetProvider.kt', path.join('java', 'com', 'exitalarm', 'app', 'ExitAlarmWidgetProvider.kt')],
        ['ExitAlarmWidgetModule.kt', path.join('java', 'com', 'exitalarm', 'app', 'ExitAlarmWidgetModule.kt')],
        ['ExitAlarmBackgroundWorker.kt', path.join('java', 'com', 'exitalarm', 'app', 'ExitAlarmBackgroundWorker.kt')],
        ['widget_bg.xml', path.join('res', 'drawable', 'widget_bg.xml')],
        ['exit_alarm_widget.xml', path.join('res', 'layout', 'exit_alarm_widget.xml')],
        ['exit_alarm_widget_info.xml', path.join('res', 'xml', 'exit_alarm_widget_info.xml')],
      ]

      for (const [srcFile, relDest] of copies) {
        const from = path.join(srcDir, srcFile)
        const to = path.join(androidMain, relDest)
        if (fs.existsSync(from)) {
          fs.mkdirSync(path.dirname(to), { recursive: true })
          fs.copyFileSync(from, to)
        }
      }

      // Preserve native Kotlin widget & WorkManager classes under R8 minification
      const proguardPath = path.join(modConfig.modRequest.platformProjectRoot, 'app', 'proguard-rules.pro')
      if (fs.existsSync(proguardPath)) {
        const current = fs.readFileSync(proguardPath, 'utf8')
        if (!current.includes('ExitAlarmBackgroundWorker')) {
          const rules = [
            '',
            '# Exit Alarm native Kotlin widget & WorkManager background monitor',
            '-keep class com.exitalarm.app.ExitAlarmBackgroundWorker { *; }',
            '-keep class com.exitalarm.app.ExitAlarmWidgetModule { *; }',
            '-keep class com.exitalarm.app.ExitAlarmWidgetProvider { *; }',
            '',
          ].join('\n')
          fs.writeFileSync(proguardPath, current + rules, 'utf8')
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

  // 3. Register AppWidgetProvider receiver & background permissions in AndroidManifest.xml
  config = withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest
    manifest['uses-permission'] = manifest['uses-permission'] || []
    for (const perm of [
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.RECEIVE_BOOT_COMPLETED',
    ]) {
      if (!manifest['uses-permission'].some((p) => p.$?.['android:name'] === perm)) {
        manifest['uses-permission'].push({ $: { 'android:name': perm } })
      }
    }

    const app = manifest.application?.[0]
    if (!app) return modConfig
    app.receiver = app.receiver || []
    const exists = app.receiver.some(
      (r) => r.$?.['android:name'] === '.ExitAlarmWidgetProvider',
    )
    if (!exists) {
      app.receiver.push({
        $: {
          'android:name': '.ExitAlarmWidgetProvider',
          'android:exported': 'true',
          'android:label': 'Exit Alarm Shield',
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
              'android:resource': '@xml/exit_alarm_widget_info',
            },
          },
        ],
      })
    }
    return modConfig
  })

  // 4. Add WorkManager dependency + Windows CMake 260-char path fix (-DCMAKE_OBJECT_PATH_MAX=240)
  config = withAppBuildGradle(config, (modConfig) => {
    if (!modConfig.modResults.contents.includes('CMAKE_OBJECT_PATH_MAX')) {
      modConfig.modResults.contents = modConfig.modResults.contents.replace(
        /versionName\s+"[^"]+"/,
        (match) => `${match}\n        externalNativeBuild {\n            cmake {\n                arguments "-DCMAKE_OBJECT_PATH_MAX=240"\n            }\n        }`,
      )
    }
    if (!modConfig.modResults.contents.includes('androidx.work:work-runtime-ktx')) {
      modConfig.modResults.contents = modConfig.modResults.contents.replace(
        'implementation("com.facebook.react:react-android")',
        'implementation("com.facebook.react:react-android")\n    implementation("androidx.work:work-runtime-ktx:2.10.0")',
      )
    }
    return modConfig
  })

  return config
}

module.exports = withExitAlarmWidget
