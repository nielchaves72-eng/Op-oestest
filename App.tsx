import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { RootNavigator } from './src/navigation/RootNavigator';
import { OnboardingScreen } from './src/screens/Onboarding/OnboardingScreen';
import { captureController } from './src/services/captureController';
import { notifier } from './src/services/monitor';
import { useHistoryStore } from './src/state/historyStore';
import { useSettingsStore } from './src/state/settingsStore';

export default function App() {
  const acknowledged = useSettingsStore((s) => s.settings.riskAcknowledgedAtMs !== null);
  const loadHistory = useHistoryStore((s) => s.load);

  useEffect(() => {
    notifier.init();
    void loadHistory();
    void captureController.init();
    return () => {
      notifier.dispose();
      captureController.dispose();
    };
  }, [loadHistory]);

  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      {acknowledged ? <RootNavigator /> : <OnboardingScreen />}
    </SafeAreaProvider>
  );
}
