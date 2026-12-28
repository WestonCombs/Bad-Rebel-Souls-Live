# Bad Rebel Souls local site

For the current Watch and synthetic booking demo on this handoff branch, start with [handoff/README.md](handoff/README.md). The instructions below describe the older local server.

## Starting a local copy

Extract the entire ZIP into a new, writable folder. Read the included START-HERE.md for the media inventory and handoff instructions. Open a terminal in the folder that contains `server.py`. Use Python 3.10 or newer with SQLite and the IANA time zone database. On macOS or Linux run the command below. On Windows use `py -3 server.py` in an environment with time zone data.

```sh
python3 server.py
```

Open [the homepage](http://127.0.0.1:8731/) in a browser. Keep the terminal running. Press Control-C to stop. If the address is already in use, close the other local preview before starting this copy. Opening index.html directly bypasses the booking server. This site has no frontend build or package installation step.

| View | Local address |
| --- | --- |
| Combined sunset and performance homepage with music | [Home](http://127.0.0.1:8731/) |
| Original performance homepage | [Video](http://127.0.0.1:8731/?design=video) |
| Compare video and original sunset | [Comparison](http://127.0.0.1:8731/compare) |
| Earlier sunset homepage | [Sunset](http://127.0.0.1:8731/sunset) |
| Interactive phone-sized viewport | [Phone](http://127.0.0.1:8731/phone) |
| Full promotional video | [Watch](http://127.0.0.1:8731/watch) |
| Calendar and booking records | [Band Admin](http://127.0.0.1:8731/admin) |

All previews use the same live local database. Changing a record in any of these views changes it everywhere. There is no selection or publishing action in the comparison. The phone view is a scaled browser preview, not a connection to a separate phone.

## Booking workflow

1. **Book the Band** collects event and contact details in two steps. A successful save creates a **New** inquiry and shows the visitor a BRS reference. Search by that reference, name, venue, city, date or email in Band Admin.
2. Open the record to change status or date, add a budget or private notes, then save. New and In review allow competing inquiries. On hold, Confirmed and Blocked each reserve one calendar day exclusively. Declined and Cancelled release it. A hold remains active until manually changed. Saving a conflicting date or stale edit is rejected.
3. Use **Block date** for unavailable days. Reopen the block and choose **Unblock** to release it. Select a day in the calendar to filter records and prefill a new booking or block.
4. For a confirmed show, choose **List this show on the homepage** to display its venue, location, time and optional official event link locally. Contact data, budgets and notes stay outside the public schedule. A change away from Confirmed removes the listing. The schedule compares dates with Fort Wayne time and rolls past shows off after the calendar day ends. Set the show's time zone to the venue's local zone. Eastern is the default.
5. Visitors can open **Details** and download an iCalendar file. A calendar file needs to be imported by the visitor. The site cannot reserve admission, register an RSVP, take payment or issue tickets.

The server binds to 127.0.0.1 only. There is no admin password. Anyone with access to the running site on this computer can view and change its records. Keep this draft private. The SQLite file is unencrypted and there is no automatic backup, external calendar sync, messaging or remote submission. To back up the records, stop the server and copy `bookings.sqlite3` to a private location. Deleting a record in Admin is permanent.

## Sources and media

The local database starts with the single upcoming show I could verify on December 23, 2026. [Bad Rebel Souls' event](https://www.facebook.com/events/29669974636001763/) lists Sunday, December 27, 2026 at 8 PM EST at The Man Cave in Toledo, Ohio. [The venue's location page](https://mancave-jefflamb.com/index.php/where-is-the-man-cave/) corroborates 4743 N Summit St. Verify later changes manually. The site never fetches social media content on its own.

The two supplied JPEGs are the masthead and badge. The combined homepage and sunset preview share the landscape drawn by `sunset.js`. [The band's Facebook page](https://www.facebook.com/people/Bad-Rebel-Souls/61596831441635/) and [its December 11 post](https://www.facebook.com/permalink.php?story_fbid=pfbid0hXL85kg21W8z3A6QdEx4myRM7ahfjtFFGMe5o7hBjfJMTtekm2R8LyN8umf7VHxZl&id=61596831441635) identify the act and link to [BC on Tim Vargo's channel](https://www.youtube.com/watch?v=L3hHAagi648&t=34s). The band banner and full-stage footage match the [channel's promotional video](https://www.youtube.com/watch?v=u7S0ZHMIYeM).

The hero plays the supplied 30-second `Bad Rebel Souls - Website Background 4K.mp4` silently on a loop. Reduced motion starts with the poster. A visitor can pause or play it. The 4K file is about 51 MiB, so smaller devices can take longer to decode it. Watch uses `Bad Rebel Souls Promotional Video.mp4`. Only the poster loads until the visitor presses play. The two MP4s are included in the Full ZIP and listed separately for the Source ZIP.

The combined homepage plays the supplied `MO.mp3` from Tim Vargo on repeat, starting at 30% volume where audible autoplay is permitted. Otherwise choose **Play music**. The music controls, including mute and volume, are independent of video motion. Hiding or leaving the homepage pauses the song. Starting the full promo also pauses homepage music in other tabs of the same browser and origin that support BroadcastChannel. Both original comparison pages remain silent.

## Tests

```sh
python3 -m unittest -v
node --test test_media.js
```

The Python tests use temporary databases. Media tests simulate player controls and the reduced-motion preference. Node is only used for the tests.
