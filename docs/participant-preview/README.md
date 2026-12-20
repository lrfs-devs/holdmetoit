# Participant preview

ADMIN and DEV can use the eye beside their profile to enter or exit participant view. Ctrl+Shift+U (Cmd+Shift+U on macOS) runs the same action. Use the button if the operating system captures the shortcut.

## Integration

Pass the real role separately from the effective view. For example, a server layout can render the client header with the state resolved by the auth domain.

```tsx
const state = getEffectiveAdminState({ userRole: user.role, previewCookie });
return (
   <AppHeader
      user={user}
      isActualAdmin={state.isActualAdmin}
      isPreviewActive={state.isPreviewActive}
   />
);
```

| Session              | Preview requested | Header                               |
| -------------------- | ----------------- | ------------------------------------ |
| Guest or participant | Either            | No toggle or shortcut                |
| ADMIN or DEV         | No                | Normal controls and eye button       |
| ADMIN or DEV         | Yes               | Participant controls and exit button |

The client calls `toggleParticipantPreviewAction(!isPreviewActive)`. While pending, duplicate input is ignored. A rejection shows a retry message. On success the header refreshes or removes `as=participant` while retaining other parameters and the fragment.

## Persistence and access

The action checks the authenticated role with `hasAdminPrivileges` before setting the seven-day `holdmetoit_preview_as_participant` cookie at / or deleting it. No database changes or new route handlers are needed. Preview affects presentation. Server actions and routes must authorize against the actual session. Feature flags still evaluate the real account.

## Rollout

Ships with the header without a new flag. Verify both privileged roles, a participant and a guest. Check entry, reload, exit and printing on desktop and the eye button at 360px. To retire these controls, remove the toggle and keyboard listener together. If retiring preview entirely, also remove cookie and URL handling from the auth domain and its callers.

## Regression tests

Run `npm run test:e2e:web -- participant-preview.spec.ts` against a disposable E2E database. The harness resets that database. Tests use seeded Auth.js sessions and exercise the server action. They wait for the button to become enabled before sending keyboard input after reload.
