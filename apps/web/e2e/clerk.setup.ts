import { clerkSetup } from '@clerk/testing/playwright';
import { test as setup } from '@playwright/test';
import { fullModeEnv } from './env';

// Only needed (and only possible) when the Clerk dev keys are present.
setup.skip(!fullModeEnv().ready, fullModeEnv().reason);

setup('fetch the Clerk testing token', async () => {
  await clerkSetup();
});
