import type { ExpoConfig } from 'expo/config';

const config: ExpoConfig = {
  name: 'ChartLens',
  slug: 'chartlens',
  version: '0.4.0',
  orientation: 'default',
  icon: './assets/images/icon.png',
  userInterfaceStyle: 'automatic',
  scheme: 'chartlens',
  ios: {
    supportsTablet: true,
    // Necessário para assinar o app E a extensão. Defina APPLE_TEAM_ID no ambiente (ex.: eas.json ou .env).
    appleTeamId: process.env.APPLE_TEAM_ID,
    bundleIdentifier: 'com.chartlens.app',
    // App Group compartilhado com a Broadcast Upload Extension (mesmo valor em targets/broadcast-upload).
    // Precisa existir no Apple Developer e estar habilitado nos DOIS identificadores:
    // com.chartlens.app e com.chartlens.app.broadcastupload. Derivação em SharedConstants.swift: group.<bundle id>.
    entitlements: {
      'com.apple.security.application-groups': ['group.com.chartlens.app'],
    },
  },
  android: {
    package: 'com.chartlens.app',
    // Impede que o backup automático envie histórico e prints para a nuvem.
    allowBackup: false,
    permissions: ['POST_NOTIFICATIONS', 'VIBRATE', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_MEDIA_PROJECTION'],
    adaptiveIcon: {
      backgroundColor: '#0B1220',
      foregroundImage: './assets/images/android-icon-foreground.png',
      backgroundImage: './assets/images/android-icon-background.png',
      monochromeImage: './assets/images/android-icon-monochrome.png',
    },
  },
  plugins: [
    // Copia os .swift compartilhados para o target da extensão (precisa vir antes do apple-targets).
    './plugins/withSharedSwiftSync',
    '@bacons/apple-targets',
    'expo-sqlite',
    [
      'expo-notifications',
      {
        // Os arquivos são copiados para res/raw (Android) e para o bundle (iOS).
        sounds: ['./assets/sounds/alert_default.wav', './assets/sounds/alert_soft.wav'],
      },
    ],
  ],
};

export default config;
