# Live visual website progress

The editable static release is in `public/`. Its 39 files match the visual candidate reviewed on the Cloudflare Pages preview branch `live-visual-client-2026`. The GitHub progress branch tracks the preview payload. Production continues to use the prior release. This is a progress snapshot with review still open.

## Verified

- The independent full-ZIP audit passed local routes, narrow layout, the synthetic event cutoff and 15 media tests.
- Local browser checks exercised the carousel, focus return, gallery and hero/promo interaction. Both bundled videos played and sought in the loopback fixture. Synthetic swipes passed.
- A read-only hosted preview comparison matched 36 public response bodies, both media ETags and the configured headers observed on a single homepage HEAD response. Broader edge-header behavior is still open.

## Known remaining work

- Restore the legacy homepage fragment targets `/#dates` and `/#shows-heading` so existing bookmarks jump to Shows. Recheck `/#shows` and the clean and HTML route aliases after any fix.
- Verify actual playback and seeking on the Cloudflare preview, physical-phone carousel gestures, and mobile autoplay, mute and recovery behavior. Check edge headers across HTML, legacy aliases, errors and media, and verify disabled routes under the hosted configuration.
- Review the final build and confirm the intended release scope. The event-only candidate is a separate option based on the prior public layout. Treat any anchor fix as a new bundle and recheck its fingerprint and behavior before publication. Record the active production deployment and a verified rollback target in the authorized release record. An authorized operator can then approve the preview and publish the verified artifact to the existing Pages project, check the apex and www, and roll back to the recorded deployment if needed.
- The Man Cave listing follows the confirmed local schedule for December 27, 2026. With no end time supplied, it expires after the 8:00 PM EST start instant. Recheck that it is still relevant at release time. A maintained source for future listings remains open.

## Disabled or deferred

- Booking, Band Admin, merchandise and ticket sales remain unavailable. Booking needs a disposable PostgreSQL rehearsal for migrations, permissions, identity and rollback, followed by an authorized staging review of Auth, the API and deployment/rollback behavior. Preserve data and keep intake closed while reconciling the backend. There is no validated production booking activation path yet.
- The covers expand to a preview with a YouTube link. Inline playback remains deferred. Any future inline player needs authorized source access and its own playback and audio-handoff checks.
- No scope or readiness has been established for commerce or a live events feed. Treat those as separate decisions from releasing the static visual site.
