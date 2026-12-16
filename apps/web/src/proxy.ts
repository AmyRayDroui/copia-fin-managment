import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server';
import { NextResponse } from 'next/server';

const isPublic = createRouteMatcher(['/sign-in(.*)', '/sign-up(.*)']);

const clerk = clerkMiddleware(async (auth, req) => {
  if (!isPublic(req)) await auth.protect();
});

// Dev-only demo mode has no Clerk at all; the literal condition lets production builds drop it.
export default process.env.NODE_ENV !== 'production' &&
process.env.NEXT_PUBLIC_HL_DEMO === '1'
  ? () => NextResponse.next()
  : clerk;

export const config = {
  matcher: [
    // Skip Next internals and static files, always run for API routes.
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    '/(api|trpc)(.*)',
  ],
};
