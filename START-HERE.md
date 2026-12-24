# Bad Rebel Souls · Full handoff

This full copy includes every required media file. Both videos are already in place.

## Start here

1. Extract the ZIP into its own writable directory. Keep all files together. Open a terminal in the extracted folder containing `server.py`.
2. For the smaller package, copy the two original MP4s listed below next to `server.py`, preserving the names exactly. Refresh the browser after adding them. The source code is identical in both packages.
3. Run `python3 server.py` with Python 3.10+ including SQLite and IANA time zones. On Windows use `py -3 server.py` with those components available. No npm or pip installation is needed on the tested Mac.
4. Open [the local site](http://127.0.0.1:8731/) and keep the terminal running. Use Control-C to stop it. [Phone](http://127.0.0.1:8731/phone), [Watch](http://127.0.0.1:8731/watch), [comparison](http://127.0.0.1:8731/compare) and [admin](http://127.0.0.1:8731/admin) share that local server.
5. Run `python3 -m unittest -v` for booking tests. If Node.js 20+ is available, `node --test test_media.js` checks simulated media behavior. For real playback, test **Play music**, volume, pause, then **Watch video** and play the promo. Browser autoplay restrictions may require a click. On some devices the hardware handles volume.

## Media checklist

The Full package includes every row. The last column describes the Source package.

| File next to server.py | Bytes | Source ZIP |
| --- | ---: | --- |
| `Bad Rebel Souls logo.jpg` | 232,760 | Included |
| `Bad Rebel Souls cover.jpg` | 25,169 | Included |
| `hero-poster.jpg` | 194,890 | Included |
| `promo-poster.jpg` | 201,917 | Included |
| `MO.mp3` | 3,201,553 | Included |
| `Bad Rebel Souls - Website Background 4K.mp4` | 53,619,016 | Separate |
| `Bad Rebel Souls Promotional Video.mp4` | 102,552,611 | Separate |

## Continue building

For a ChatGPT handoff, attach the ZIP where attachments are supported. If necessary extract it first and supply the text source files, README and this guide. The media can stay on the recipient’s computer for local testing. An example request follows.

> Review START-HERE.md and README.md, then help me continue this local Bad Rebel Souls booking site. Preserve the combined sunset and silent performance hero, phone layout, music controls, Watch page, comparison views and booking workflow. Check the media inventory before testing. Keep the site local. Ask before installing anything, uploading, sending or publishing.

The main page uses index.html, site.css, art.js and sunset.js. Media behavior is in media.js. site.js and admin.js handle inquiries and the calendar. server.py serves an explicit file list and routes requests to bookings.py. See README.md for details. Local fonts can look different on other computers.

## Privacy and exclusions

First run creates a fresh bookings.sqlite3 with the publicly documented show in bookings.py. It drops from the public schedule after the event date. No private inquiries, admin records from the original database, runtime files, caches, credentials, installed libraries, unrelated calendar exports or draft contracts are included. Tests use synthetic data. Keep any new database private. This is a loopback-only draft with no admin sign-in. Do not expose this server publicly.
