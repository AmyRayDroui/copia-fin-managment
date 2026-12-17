import { SafeAreaView } from 'react-native-safe-area-context';
import { SignIn } from '../src/features/auth/components/sign-in';
import { useTheme } from '../src/providers/app';

export default function SignInScreen() {
  const colors = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <SignIn />
    </SafeAreaView>
  );
}
