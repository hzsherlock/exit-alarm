const fs = require('node:fs')
const path = require('node:path')
const { withAndroidManifest, withAppBuildGradle, withDangerousMod, withMainApplication } = require('expo/config-plugins')

function withExitAlarmWidget(config) {
  // 1. Copy native Kotlin widget & XML resources into android/app/src/main
  config = withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const projectRoot = modConfig.modRequest.projectRoot
      const androidMain = path.join(modConfig.modRequest.platformProjectRoot, 'app', 'src', 'main')
      const srcDir = path.join(projectRoot, 'plugins', 'widget-native')

      const copies = [
        ['ExitAlarmWidgetProvider.kt', path.join('java', 'com', 'exitalarm', 'app', 'ExitAlarmWidgetProvider.kt')],
        ['ExitAlarmWidgetModule.kt', path.join('java', 'com', 'exitalarm', 'app', 'ExitAlarmWidgetModule.kt')],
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

  // 3. Register AppWidgetProvider receiver in AndroidManifest.xml
  config = withAndroidManifest(config, (modConfig) => {
    const app = modConfig.modResults.manifest.application?.[0]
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

  // 4. Add Windows CMake 260-char path fix (-DCMAKE_OBJECT_PATH_MAX=240)
  config = withAppBuildGradle(config, (modConfig) => {
    if (!modConfig.modResults.contents.includes('CMAKE_OBJECT_PATH_MAX')) {
      modConfig.modResults.contents = modConfig.modResults.contents.replace(
        /versionName\s+"[^"]+"/,
        (match) => `${match}\n        externalNativeBuild {\n            cmake {\n                arguments "-DCMAKE_OBJECT_PATH_MAX=240"\n            }\n        }`,
      )
    }
    return modConfig
  })

  return config
}

module.exports = withExitAlarmWidget
