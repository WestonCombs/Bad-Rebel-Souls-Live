# Bad Rebel Souls local handoff

Use this branch to review the current visual site and booking workflow on a second computer. Keep the demo on loopback, use fictional inputs, and leave intake closed at handoff. Preserve the existing visual style, booking history, and the distinction between an inquiry, a confirmed request, and a booked performance.

## Intended finished workflow

- **Watch** keeps the local full promo and presents four permitted official YouTube players inline. Every card retains its original link. Tie Your Mother Down uses its original link because embedding is restricted (Error 150). Closing a player removes it and restores focus and scroll.
- **Intake** starts closed. An authorized operator can open or close it from Band Admin. All booking entry points reflect the same state. The server rejects submissions while closed, including stale forms, and an unknown state fails closed.
- **Requests** collect the event, date, venue, time, set length, PA and lights answer, and requester name, phone and email. Band Admin can review and confirm a request. Once delivery is integrated, a saved inquiry should queue an overview for the band inbox. Identical retries should keep the original receipt. Changed details under the same request ID should conflict.
- **Agreements** follow confirmation. Each party should receive a separate invitation and signing view. The second verified signature should move the request to **Booked**. Booking alone should never publish a show. Preserve started and completed signing history. Live cancellation and amendment rules still need review.

## What runs here

The simulation has a closed-by-default switch, a disposable SQLite request and overview store, a separate local operator listener, and two mock signing views with preview-only invitations. Protected records have a read-only heading. Contracts say **DUMMY / NOT A REAL AGREEMENT** and leave all terms as placeholders. A button records a test marker for each role. Two markers move the synthetic record to Booked without listing it. The operator listener has no sign-in and is accessible to software or users on the same computer. There is no mail transport or signer identity verification.

## Run locally

Use Python 3.10 or newer with IANA time-zone data. Windows Python may need an existing `tzdata` package for `America/Indiana/Indianapolis`. Check with `python -c "from zoneinfo import ZoneInfo; ZoneInfo('America/Indiana/Indianapolis')"`. Node.js runs the media tests. The demo requires no build step, hosted service keys, or production database.

From the repository root, run `python -B handoff/bridge.py`. On Windows, use `py -3 -B handoff/bridge.py` if needed. Open `http://127.0.0.1:14516/` and `http://127.0.0.1:14518/admin/configuration`. Use `--port` and `--admin-port` if those ports are occupied. Local upstream ports are assigned automatically. Each launch creates a fresh system-temporary SQLite store, cleaned on normal shutdown with Ctrl+C.

Enable intake in Configuration to submit a fictional inquiry. To check stale forms, close intake with the form open. In Booking requests, open and confirm a fictional request, expand both invitation previews, and use each role’s link. Confirm the second marker moves the record to Booked and the public schedule stays empty. Confirmed mock signing links still work while intake is closed. Close intake before ending the review.

## Sources and assets

| Component | Source and packaging |
| --- | --- |
| Combined booking and signing | The disposable 14416 bridge and 14418 admin from `brs-watch-booking-30d44lle`. The portable launcher starts its own local upstreams and uses a fresh store. |
| 14393 visual preview | `Bad-Rebel-Souls-tribute-hero-preview/public`, including the current working changes past its detached commit. Differences from the base are in `visual/`. Identical pages, images, and media resolve from the tracked `public/` tree. |
| 14394 Watch preview | `continue-the-bad-rebel-souls-watch/outputs/preview.py` and `outputs/public`. The original launcher is retained as `watch/preview-source.py` for reference. The portable launcher uses matching Watch HTML, gallery JavaScript, stylesheet and headers in `watch/`. Identical files resolve from the visual overlay and base tree. |
| Media | Reuses tracked assets. The bridge now allows `.m4a` so the hero audio fallback can load. No media blobs were added. |

The base is `WestonCombs/Bad-Rebel-Souls-Live` main at `1c316d042101b9045c58e550aa9fa3adbfca20f7`. The repository is public. Exclude real data, databases and sidecars, credentials, private configuration, exports, logs, caches and saved invitation links. Earlier demo copies and the production integration are separate work.

## Checks and limitations

From `handoff/`, run `python -B -m unittest test_bookings test_workflow test_bridge` and `node --test test_media.js`. The Python suite exercises closure races, retries, history protection, invitation roles, revocation, duplicate and concurrent markers, and the packaged bridge’s routing, CSP, hero audio response and intake endpoints. The automated bridge test uses HTTP to check the iframe route, its image assets, and the iframe's Watch link to the combined gallery. Node tests use simulated player state. A prior manual browser check opened the Watch booking iframe, closed intake with the form open, and verified the disabled submit control. That manual check also verified an official embed URL, the restricted original-link fallback, and focus restoration with external playback blocked. This checkout contains no automated browser smoke test. Open `/watch.html?local_player_check=1` to check dialog behavior and official embed URLs with external media blocked. Live YouTube playback depends on network access and current player permissions.

## Next steps for live implementation

Review the demo on the second computer first. Then specify and verify real staff authentication and authorization, hosted storage and an atomic intake gate, delivery retries and handling, an approved contract, and a reviewed e-sign process with signer identity, consent and audit history. Keep booking status separate from publication and define cancellation and amendment rules. Verify the hosted path on authorized test infrastructure before opening intake. Keep this branch separate from the default branch and deployment unless separately approved.
