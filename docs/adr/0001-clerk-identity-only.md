# ADR 0001: Clerk for identity only; households live in our database

Status: accepted

## Context

The app needs sign-in (email, social login), sessions, and a way to share one household between
several people. Building authentication ourselves is a liability, but Clerk also offers
Organizations, which would put the household model inside a vendor.

## Decision

- Clerk handles **identity only**: sign-in/up UI, sessions, session JWTs.
- `identity` defines an `AuthProvider` port. `ClerkAuthProvider` verifies the session JWT with
  `@clerk/backend` `verifyToken` using the instance's public key (`CLERK_JWT_KEY`, networkless) and
  `authorizedParties`. A locally signed `FakeAuthProvider` serves dev, tests and CI, is opt-in by
  name, and the API refuses to boot with it when `NODE_ENV=production`.
- Users, households, members and invites are tables in our Postgres. The first valid token for an
  unknown `sub` creates the `User` and a personal household (idempotent, no webhook).
- Resolvers take `householdId` from the auth context only, never from arguments.
- Financial data never goes to Clerk.

## Consequences

- Clerk is swappable: replace one provider class, no data migration.
- No dependency on Clerk Organizations or their pricing.
- Fails closed: production without Clerk configuration does not start.
- A Clerk outage blocks sign-in (accepted trade-off).
- A revoked session stays valid for already-open WebSockets until the socket drops (auth is checked at
  connect); a `session.revoked` webhook is the known upgrade.
