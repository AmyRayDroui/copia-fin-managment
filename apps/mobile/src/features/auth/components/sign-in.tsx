import { useSignIn } from '@clerk/expo';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { AppText, Button, Card, MIN_TARGET } from '../../../components/ui';
import { useApp } from '../../../providers/app';

/**
 * Email + password sign-in with Clerk. A new device may ask for an emailed code (Clerk's device
 * trust / second factor); other second factors are not supported yet.
 */
export function SignIn() {
  const { t, colors } = useApp();
  const { signIn, fetchStatus } = useSignIn();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'password' | 'code'>('password');
  const [error, setError] = useState<string | null>(null);
  const busy = fetchStatus === 'fetching';

  const finish = async () => {
    if (signIn.status === 'complete') await signIn.finalize();
    else setError(t('mobile.signIn.unsupported'));
  };

  const submit = async () => {
    setError(null);
    const { error: failure } = await signIn.password({
      emailAddress: email.trim(),
      password,
    });
    if (failure) return setError(t('mobile.signIn.failed'));
    if (
      signIn.status === 'needs_client_trust' ||
      signIn.status === 'needs_second_factor'
    ) {
      const sent = await signIn.mfa.sendEmailCode();
      if (sent.error) return setError(t('mobile.signIn.unsupported'));
      return setStep('code');
    }
    await finish();
  };

  const verify = async () => {
    setError(null);
    const { error: failure } = await signIn.mfa.verifyEmailCode({
      code: code.trim(),
    });
    if (failure) return setError(t('mobile.signIn.failed'));
    await finish();
  };

  const input = [
    styles.input,
    {
      color: colors.ink,
      borderColor: colors.line,
      backgroundColor: colors.bg,
    },
  ];
  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <AppText accessibilityRole="header" weight="extrabold" size={30}>
          {t('common.app.name')}
        </AppText>
        <Card style={styles.card}>
          <AppText weight="extrabold" size={22}>
            {t('mobile.signIn.title')}
          </AppText>
          <AppText color={colors.muted}>{t('mobile.signIn.subtitle')}</AppText>
          {step === 'password' ? (
            <>
              <View>
                <AppText weight="bold" size={14}>
                  {t('mobile.signIn.email')}
                </AppText>
                <TextInput
                  accessibilityLabel={t('mobile.signIn.email')}
                  style={input}
                  value={email}
                  onChangeText={setEmail}
                  autoCapitalize="none"
                  autoComplete="email"
                  keyboardType="email-address"
                  textContentType="emailAddress"
                />
              </View>
              <View>
                <AppText weight="bold" size={14}>
                  {t('mobile.signIn.password')}
                </AppText>
                <TextInput
                  accessibilityLabel={t('mobile.signIn.password')}
                  style={input}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  autoComplete="current-password"
                  textContentType="password"
                />
              </View>
              <Button
                label={t('mobile.signIn.submit')}
                disabled={busy || !email || !password}
                onPress={() => void submit()}
              />
            </>
          ) : (
            <>
              <AppText color={colors.muted}>
                {t('mobile.signIn.codeHint')}
              </AppText>
              <TextInput
                accessibilityLabel={t('mobile.signIn.code')}
                style={input}
                value={code}
                onChangeText={setCode}
                keyboardType="number-pad"
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
              />
              <Button
                label={t('mobile.signIn.verify')}
                disabled={busy || !code}
                onPress={() => void verify()}
              />
            </>
          )}
          {error ? (
            <AppText accessibilityRole="alert" weight="bold" color={colors.exp}>
              {error}
            </AppText>
          ) : null}
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'center', padding: 20, gap: 20 },
  card: { gap: 14 },
  input: {
    minHeight: MIN_TARGET,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontSize: 16,
    marginTop: 4,
  },
});
